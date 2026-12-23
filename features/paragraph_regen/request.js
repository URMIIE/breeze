// 문단 재생성의 요청: 보낼 글 만들기, 태번 헬퍼로 보내기(고른 연결 프로필과 프리셋), 받은 글 읽기.
// 프롬프트는 고른 프리셋의 켜진 칸 차례 그대로 짜고, 문단 재생성 지시를 맨 끝 메시지로 붙인다(태번 헬퍼 getPreset + generateRaw).
//   태번 헬퍼 generate 에 user_input 으로 넘기면 지시가 사용자 입력 자리에 들어가고 프리셋의 뒤쪽 프롬프트가 그 뒤에 와서,
//   큰 롤플 프리셋에서는 모델이 지시를 무시하고 이야기를 새로 썼다(시험 두 번 모두).
//   칸을 차례로 바꾸는 방식은 태번 헬퍼가 generate(preset_name)에서 하는 것과 같다(JS-Slash-Runner src/function/generate/index.ts convertGenerateWithCustomPreset).
// 연결 프로필은 보내는 동안만 고른 것으로 바꾸고, 끝나거나 실패하거나 멈추면 원래 프로필로 되돌린다.

import { getRegexedString, regex_placement } from '../../../../regex/engine.js';

export const IN_USE = 'in_use';
const MARK = '¶';
const PICK = '★';
const HEAD = '[Paragraph regeneration]';   // 지시의 첫 줄. 보낸 요청이 문단 재생성의 것인지도 이것으로 알아본다

const ctx = () => SillyTavern.getContext();
export const helper = () => {
    const th = globalThis.TavernHelper;
    return th && ['generateRaw', 'getPreset', 'isPresetPlaceholderPrompt'].every(name => typeof th[name] === 'function') ? th : null;
};

// ── 고를 것 목록 ──

const cmSettings = () => ctx().extensionSettings?.connectionManager || {};
/** 채팅 완성 연결 프로필 [{ id, name }] */
export const profileList = () => (cmSettings().profiles || []).filter(p => p?.id && p?.name && (p.mode || 'cc') === 'cc');
export const profileName = id => profileList().find(p => p.id === id)?.name || '';
export const currentProfileName = () => profileName(cmSettings().selectedProfile);

/** 채팅 완성 프리셋 이름 목록 */
export function presetList() {
    try {
        const names = ctx().getPresetManager?.('openai')?.getPresetList()?.preset_names;
        if (!names) return [];
        return (Array.isArray(names) ? names : Object.keys(names)).filter(Boolean);
    } catch { return []; }
}

// ── 보낼 글 ──

/**
 * 그 답 바로 앞까지의 채팅 기록. 실리태번이 기록을 보낼 때처럼 숨긴 메시지는 빼고, 보낼 때 거는 정규식을 건다.
 * 깊이는 그 답 바로 앞 메시지를 0 으로 센다(모델이 보는 대화가 거기서 끝나므로).
 * 태번 헬퍼에 넘기는 형식은 오래된 것부터 [{ role, content }]
 */
export function historyBefore(chat, id) {
    const out = [];
    for (let i = 0; i < id; i++) {
        const m = chat[i];
        if (!m || m.is_system || typeof m.mes !== 'string' || !m.mes.trim()) continue;
        const placement = m.is_user ? regex_placement.USER_INPUT : regex_placement.AI_OUTPUT;
        let text = m.mes;
        try { text = getRegexedString(m.mes, placement, { isPrompt: true, depth: id - 1 - i }); } catch { /* 정규식 확장이 꺼짐 */ }
        if (!text.trim()) continue;
        out.push({ role: m.is_user ? 'user' : 'assistant', content: text });
    }
    return out;
}

/**
 * 모델에게 보내는 지시와 그 답. rows = 보낼 문단 [{ n 번호, src 글, picked }]
 */
export function buildInput(rows, guidance) {
    const lines = [
        HEAD,
        `The reply below comes right after the chat above. It is split into numbered passages. Write a new version of each passage marked ${PICK}.`,
        'Keep the events, characters, point of view, tense, language and writing style of the rest of the reply, and make each new passage connect naturally with the passages before and after it.',
        'Do not repeat or change the other passages, and do not continue the story past the reply.',
    ];
    if (guidance.trim()) lines.push('', '[Request from the user]', 'Follow this when writing the new passages.', guidance.trim());
    // 바라는 점이 없으면 왜 다시 쓰는지 모델이 몰라 살짝만 손본 글을 돌려줌 → 까닭과 달라질 폭을 알려 줌
    else lines.push('The user was not satisfied with the marked passages. Rewrite them so they read clearly differently from the originals: different wording, sentence flow and details, not a light edit.');
    lines.push('', '[Answer format]', `Answer with only the new passages, in order. Start each one on a new line with its marker, like:\n${MARK}2 new passage`);
    lines.push('', '[Reply]', ...rows.map(r => `${MARK}${r.n}${r.picked ? ` ${PICK}` : ''} ${r.src.trim()}`));
    return lines.join('\n');
}

/** 받은 글 → Map(번호 → 새 글). 추론 블록과 마크다운 코드 울타리는 떼고 읽는다 */
export function parseAnswer(text, wanted) {
    const out = new Map();
    if (typeof text !== 'string') return out;
    const body = text.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, '').replace(/^\s*```[^\n]*\n?|\n?```\s*$/g, '');
    const re = new RegExp(`^[\\t ]*${MARK}(\\d+)[\\t ]*${PICK}?[\\t ]*`, 'gm');
    const hits = [...body.matchAll(re)];
    hits.forEach((hit, i) => {
        const n = Number(hit[1]);
        if (!wanted.has(n) || out.has(n)) return;
        const end = i + 1 < hits.length ? hits[i + 1].index : body.length;
        const piece = body.slice(hit.index + hit[0].length, end).trim();
        if (piece) out.set(n, piece);
    });
    return out;
}

// ── 보내기 ──

async function useProfile(id) {
    const name = profileName(id);
    if (!name) return;
    await ctx().executeSlashCommandsWithOptions(`/profile await=true ${JSON.stringify(name)}`);
}

// 'chatHistory' → 'chat_history'(태번 헬퍼 generateRaw 의 자리표시 이름)
const snake = id => String(id).replace(/[A-Z]/g, ch => `_${ch.toLowerCase()}`);
const clamp = (v, lo, hi) => Math.min(hi ?? v, Math.max(lo ?? v, v));

/**
 * 프리셋 → generateRaw 의 칸 차례, 채팅 안 주입, 샘플러 값. 지시(input)는 맨 끝 user 메시지로 붙인다.
 * @param {object} th 태번 헬퍼  @param {string} presetName 프리셋 이름 또는 'in_use'  @param {string} input 문단 재생성 지시
 */
export function promptsFor(th, presetName, input) {
    const preset = th.getPreset(presetName);
    const macro = text => (typeof th.substitudeMacros === 'function' ? th.substitudeMacros(text) : text);
    const on = (preset.prompts || []).filter(p => p?.enabled);
    const inChat = on.filter(p => p.position?.type === 'in_chat');
    const ordered = on.filter(p => p.position?.type !== 'in_chat')
        .map(p => (th.isPresetPlaceholderPrompt(p) ? snake(p.id) : { role: p.role, content: macro(p.content ?? '') }))
        .filter(p => typeof p === 'string' || p.content.trim());
    ordered.push({ role: 'user', content: input });
    const injects = inChat
        .sort((a, b) => (a.position.depth - b.position.depth) || ((a.position.order ?? 0) - (b.position.order ?? 0)))
        .map(p => ({ position: 'in_chat', depth: p.position.depth, role: p.role, content: macro(p.content ?? '') }))
        .filter(p => p.content.trim());
    const custom = {};
    const set = (key, v, lo, hi) => { if (typeof v === 'number' && Number.isFinite(v)) custom[key] = clamp(v, lo, hi); };
    const st = preset.settings || {};
    set('max_tokens', st.max_completion_tokens);
    set('temperature', st.temperature, 0, 2);
    set('frequency_penalty', st.frequency_penalty, -2, 2);
    set('presence_penalty', st.presence_penalty, -2, 2);
    set('top_p', st.top_p, 0, 1);
    set('top_k', st.top_k, 0, 100);
    return { ordered, injects, custom };
}

const isOwn = data => Array.isArray(data?.messages) && data.messages.some(m => JSON.stringify(m?.content ?? '').includes(HEAD));

/**
 * 답을 뒤에서 이어 받는 확장이 문단 재생성 요청을 붙잡지 않게 한다 → 그만두는 함수.
 * 태번 헬퍼는 본문 생성과 같은 이벤트를 내서, 그런 확장이 요청에 꼬리표(__bgr)를 붙이고 본문의 답으로 다룬다.
 * 그런데 실리태번은 답을 받는 중이 아니므로 몇 초 뒤 끝난 것으로 보고 요청을 끊는다(6초쯤 넘는 재생성이 모두 실패).
 * 꼬리표가 붙은 뒤에 떼야 해서 맨 뒤에서 듣는다
 */
export function keepFromCapture() {
    const { eventSource, eventTypes } = ctx();
    const name = eventTypes.CHAT_COMPLETION_SETTINGS_READY;
    const untag = data => { if (isOwn(data)) delete data.__bgr; };
    eventSource.makeLast(name, untag);
    return () => eventSource.removeListener(name, untag);
}

/**
 * 태번 헬퍼로 보낸다. 고른 연결 프로필은 보내는 동안만 쓰고 되돌린다.
 * @param {{ profile: string, preset: string, history: object[], input: string, generationId: string, isStopped: () => boolean, warn: (text: string) => void }} o
 * @returns {Promise<{ text: string, meta: object }>} 받은 글과 이번 요청이 쓴 연결 정보
 */
export async function send(o) {
    const th = helper();
    if (!th) throw new Error('태번 헬퍼가 있어야 쓸 수 있어요.');
    let restore = null;
    try {
        const want = o.profile !== IN_USE && profileName(o.profile) ? o.profile : IN_USE;
        if (want !== IN_USE) {
            const now = cmSettings().selectedProfile;
            if (!now || !profileName(now)) o.warn('지금 연결이 저장된 프로필이 아니라서, 고른 프로필 대신 지금 연결로 보내요.');
            else if (now !== want) {
                restore = now;
                // 바꾸기 전에 되돌릴 프로필을 적어 둔다: 보내는 중에 새로고침해도 다음에 켤 때 되돌린다(restorePending)
                try { localStorage.setItem(RESTORE_KEY, now); } catch { /* 저장소 없음 */ }
                lockSending(true);
                await useProfile(want);
            }
        }
        if (o.isStopped()) return { text: '', meta: null };
        // 프로필을 바꾼 뒤에 읽는다: 프로필이 프리셋을 같이 바꾸면 '지금 프리셋'은 바뀐 것이다
        const preset = o.preset !== IN_USE && presetList().includes(o.preset) ? o.preset : IN_USE;
        const { ordered, injects, custom } = promptsFor(th, preset, o.input);
        const release = keepFromCapture();
        let out;
        try {
            out = await th.generateRaw({
                generation_id: o.generationId,
                should_stream: false,
                should_silence: true,
                ordered_prompts: ordered,
                injects,
                ...(preset !== IN_USE ? { custom_api: custom } : {}),
                overrides: { chat_history: { prompts: o.history } },
            });
        } finally { release(); }
        const text = typeof out === 'string' ? out : String(out?.content ?? out?.text ?? '');
        return { text, meta: sentWith(want, preset) };
    } finally {
        if (restore) {
            try { await useProfile(restore); try { localStorage.removeItem(RESTORE_KEY); } catch { /* 저장소 없음 */ } }
            catch { o.warn(`원래 연결 프로필(${profileName(restore)})로 되돌리지 못했어요. 연결 프로필을 직접 골라 주세요.`); }
            lockSending(false);
        }
    }
}

/** 이번 요청이 쓴 연결 · 모델 · 프리셋(새 스와이프의 답 정보로 적는다). 프로필을 되돌리기 전에 읽는다 */
function sentWith(profile, preset) {
    const c = ctx(), meta = { api: c.mainApi || '', model: '', preset: '', profile: '' };
    try { meta.model = c.getChatCompletionModel?.() || ''; } catch { /* 연결 전 */ }
    try { meta.preset = preset !== IN_USE ? preset : (c.getPresetManager?.('openai')?.getSelectedPresetName?.() || ''); } catch { /* 프리셋 칸 없음 */ }
    meta.profile = profile !== IN_USE ? profileName(profile) : currentProfileName();
    return meta;
}

// ── 연결 프로필을 바꾼 동안 ──

const RESTORE_KEY = 'breeze-paragraph-regen-restore';

// 바꾼 연결로 본 채팅이 나가지 않게 보내기 쪽 버튼과 입력창 Enter 를 막는다(실리태번이 답을 받는 중으로 치지 않는 동안이라 직접 막음)
const SEND_SEL = '#send_but, #mes_continue, #mes_impersonate, #option_regenerate, #option_continue, #option_impersonate, .last_mes .swipe_right, .last_mes .swipe_left';
let locked = false;
function blockSend(e) {
    if (!locked) return;
    const key = e.type === 'keydown' && e.key === 'Enter' && !e.shiftKey && e.target?.id === 'send_textarea';
    if (e.type === 'keydown' ? !key : !e.target?.closest?.(SEND_SEL)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    try { toastr.info('문단 재생성이 다른 연결로 보내는 중이에요. 끝난 뒤에 보내 주세요.'); } catch { /* 알림 없음 */ }
}
function lockSending(on) {
    locked = on;
    for (const t of ['click', 'keydown']) {
        if (on) document.addEventListener(t, blockSend, true); else document.removeEventListener(t, blockSend, true);
    }
}

/** 보내는 중에 새로고침해서 못 되돌린 연결 프로필이 있으면 되돌린다(기능을 켤 때 부른다) */
export async function restorePending() {
    let id = null;
    try { id = localStorage.getItem(RESTORE_KEY); } catch { return; }
    if (!id) return;
    try {
        if (profileName(id) && cmSettings().selectedProfile !== id) await useProfile(id);
        localStorage.removeItem(RESTORE_KEY);
    } catch (error) { console.warn('[Breeze] 문단 재생성: 연결 프로필을 되돌리지 못했어요', error); }
}

export function stop(generationId) {
    try { helper()?.stopGenerationById?.(generationId); } catch { /* 이미 끝남 */ }
}
