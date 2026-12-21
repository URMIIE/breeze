// 메시지별 정규식 유지: 실리태번이 정규식 목록을 물을 때 메시지마다 바꿔 주기(provider), 옮겨 간 메시지 둘레 깊이 풀기, 답마다 그때 켜짐 기억, 채팅 밖 답 그리기.
import { chat, chat_metadata } from '../../../../../../script.js';
import { getStringHash } from '../../../../../utils.js';
import * as engine from '../../../../regex/engine.js';
import { nfc } from '../../lib/util.js';
import { AI_OUTPUT, manager, currentPreset, isAllowed, presetScripts, OUTSIDE, messageAt, noMessage, setOutside, featureOptions } from './common.js';
import { originOf, bareGreeting } from './guess.js';
import { withLooks, isLook } from './looks.js';
import { foreignRenders, foreignStripper, foreignTags, synthetic, blockRegex } from './foreign-blocks.js';
import { looseRenders, shownOn, mayMatch, rangesOf, overlaps } from './loose-chunks.js';

// ── 정규식 목록 바꾸기 ───────────────────────────────────────

let formattingId = null;
export const setFormattingId = (v) => { formattingId = v; };

function findByText(raw) {
    for (let i = chat.length - 1; i >= 0; i--) {
        if (chat[i]?.mes === raw) return i;
    }
    return null;
}

export function provider(list, raw, placement, { isMarkdown, isPrompt, isEdit, depth }) {
    if (pinned && isMarkdown && placement === AI_OUTPUT) return pinned;
    if (isEdit || !manager()) return null;
    const i = isMarkdown ? formattingId : isPrompt ? findByText(raw) : null;
    const base = scriptsFor(i);
    if (placement !== AI_OUTPUT) return base;
    // 한 답에 다른 프리셋의 상태창 · HUD 블록이 섞여 있으면(프리셋을 바꾼 뒤 AI 가 앞 답 형식을 따라 씀)
    // 화면에선 그 블록만 그 프리셋 정규식으로 그리고, 보낼 때는 지금 프리셋이 모르는 블록을 뺀다.
    if (isMarkdown) {
        const taken = [];
        const name = baseName(i);
        const snap = withSnapshot(i, base ?? list, raw, depth);
        const kept = withLooks(i, snap ?? base ?? list) ?? snap;
        const extra = [...foreignRenders(raw, name, taken), ...(bareGreeting(i) ? [] : looseRenders(raw, kept ?? base ?? list, name, depth, taken, i))];
        const result = extra.length ? [...extra, ...(kept ?? base ?? list)] : (kept ?? base);
        return inFocus(i) ? withoutDisplayDepth(result ?? list, i) : result;
    }
    if (isPrompt) {
        const strip = featureOptions().stripForeign === false ? null : foreignStripper(raw, currentPreset());
        return strip ? [...(base ?? list), strip] : base;
    }
    return base;
}

// ── 옮겨 간 메시지 둘레만 깊이 제한 없이 그리기 ─────────────────────
// 프리셋 정규식의 '끝에서 몇 번째 메시지까지만'(최대 깊이)은 무거운 상태창을 최근 메시지에만 그리려고 거는 것이다.
// 그런데 /chat-jump 로 옛 메시지로 옮겨 가면 사용자가 보는 그 메시지가 태그 글자 그대로 남는다.
// → 옮겨 간 메시지와 그 앞뒤 FOCUS_RADIUS 개만 제한 없이 그린다(안 보이는 메시지는 그대로 가볍게). 옮겨 갈 때마다 그 둘레를 새로 정한다.
// 보낼 때의 정규식은 건드리지 않는다.
const FOCUS_RADIUS = 3;
let focus = null;              // 마지막으로 옮겨 간 메시지 번호(없으면 깊이 제한 그대로)
const lifted = new Set();      // 깊이 제한 없이 그린 메시지 번호
export const resetFocus = () => { focus = null; lifted.clear(); };
const inFocus = (i) => focus !== null && i !== null && i !== undefined && Math.abs(Number(i) - focus) <= FOCUS_RADIUS;

function withoutDisplayDepth(scripts, i) {
    if (!Array.isArray(scripts)) return scripts;
    lifted.add(Number(i));
    return scripts.map(s => (s?.markdownOnly && s.maxDepth !== null && s.maxDepth !== undefined && s.maxDepth !== '' ? { ...s, maxDepth: null } : s));
}

/** 화면 정규식 가운데 깊이 제한이 이 메시지에 실제로 걸리는가: 끝에서 깊이가 가장 작은 최대 깊이보다 깊을 때만 */
function depthLimited(j) {
    const depth = chat.length - 1 - j;
    const list = scriptsFor(j) ?? engine.getRegexScripts({ allowedOnly: true });
    return list.some(s => !s?.disabled && s?.markdownOnly && s.maxDepth !== null && s.maxDepth !== undefined && s.maxDepth !== '' && depth > Number(s.maxDepth));
}

/** 둘레 메시지 가운데 이미 화면에 있었지만 제한대로 그려진 것을 다시 그린다(새로 불러온 메시지는 이미 제한 없이 그려졌다).
 *  2026-12-17 '이거 누르면 html 코드 블럭이 깨지는데': 깊이 제한에 안 걸린 메시지까지 다시 그려, 酒馆助手가 그린 html 화면(iframe)이 원문으로 돌아갔음
 *  → 제한에 실제로 걸린 메시지만 다시 그리고, 다시 그린 것엔 MESSAGE_UPDATED 를 보내 다른 확장(酒馆助手 등)이 다시 그리게 함 */
function redrawFocus() {
    const c = SillyTavern.getContext();
    for (let j = focus - FOCUS_RADIUS; j <= focus + FOCUS_RADIUS; j++) {
        if (j < 0 || j >= chat.length || lifted.has(j) || !depthLimited(j)) continue;
        if (!document.querySelector(`#chat > .mes[mesid="${j}"]`)) continue;
        c.updateMessageBlock(j, chat[j]);
        c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED, j);
    }
}

/** /chat-jump 를 감싸 옮겨 갈 메시지를 먼저 적어 둔다(옛 메시지를 불러와 그리기 전에 알아야 그 둘레를 제한 없이 그린다) */
export function watchJump() {
    const command = SillyTavern.getContext().SlashCommandParser?.commands?.['chat-jump'];
    if (!command || command.breezeFocus) return;
    const original = command.callback;
    command.callback = async (args, index) => {
        const n = Number(index);
        if (Number.isInteger(n) && n >= 0 && n < chat.length) focus = n;
        // 다시 그리기를 옮기기 전에: 옮긴 뒤에 하면 부드러운 스크롤 도중에 메시지 높이가 바뀌고 일이 겹쳐 버벅임
        if (focus !== null) redrawFocus();
        return original(args, index);
    };
    command.breezeFocus = true;
}

/** 이 메시지를 그리는 프리셋: 만든 프리셋(허용 목록에 있으면) 아니면 지금 프리셋 */
function baseName(i) {
    if (noMessage(i)) return currentPreset();
    const origin = originOf(Number(i));
    return origin && isAllowed(origin) && presetScripts(origin) ? origin : currentPreset();
}

/** 이 메시지에 쓸 정규식 목록(만든 프리셋이 지금과 다를 때만), 아니면 null: 다른 확장도 같은 목록을 보게 */
export function scriptsFor(i) {
    if (noMessage(i) || !manager()) return null;
    const origin = originOf(Number(i));
    if (!origin || nfc(origin) === nfc(currentPreset()) || !isAllowed(origin)) return null;
    const scripts = presetScripts(origin);
    if (!scripts) return null;
    const opts = { allowedOnly: true };
    return [
        ...engine.getScriptsByType(engine.SCRIPT_TYPES.GLOBAL, opts),
        ...scripts,
        ...engine.getScriptsByType(engine.SCRIPT_TYPES.SCOPED, opts),
    ];
}

// ── 답마다 그때 켜져 있던 정규식(화면에만) ───────────────────────
// 같은 켜짐 묶음은 채팅에 한 번만 적고(chat_metadata), 답에는 그 묶음 이름만 적음: 답마다 목록을 적으면 채팅 파일이 커짐.
// 그때 있던 정규식은 그때 켜짐대로, 그 뒤에 새로 생긴 정규식은 그 답에 쓰지 않음. 지운 정규식은 되살리지 못하고, 내용을 고친 건 고친 대로.
export const ON_KEY = 'regex_on_set';
export const SETS_KEY = 'breeze_regex_sets';
export const setCache = new Map();   // 묶음 이름 → { on: Set, off: Set }
export function snapshotNow() {
    const on = [], off = [], names = [];
    for (const s of allowedScripts()) if (s?.id) { (s.disabled ? off : on).push(s.id); if (!s.disabled && s.scriptName) names.push(s.scriptName); }
    on.sort(); off.sort(); names.sort();
    const key = getStringHash(JSON.stringify([on, off])).toString(36);
    chat_metadata[SETS_KEY] ??= {};
    // 켜져 있던 정규식 이름도 적어 둠: 정규식을 지웠다 다시 넣거나 다시 불러오면 id 가 바뀌어, id 만으로는 옛 메시지에서 꺼진 것으로 보였음
    chat_metadata[SETS_KEY][key] ??= { on, off, names };
    return key;
}
function snapshotOf(i) {
    const key = i === null || i === undefined ? null : messageAt(i)?.extra?.[ON_KEY];
    const raw = key && chat_metadata?.[SETS_KEY]?.[key];
    if (!raw) return null;
    let hit = setCache.get(key);
    if (!hit) setCache.set(key, hit = { on: new Set(raw.on || []), off: new Set(raw.off || []), names: new Set(raw.names || []) });
    return hit;
}
/**
 * 그 답이 만들어질 때의 켜짐대로 바꾼 목록, 기록이 없거나 바꿀 게 없으면 null.
 * raw(그 답의 글)와 depth 를 주면, 그때는 꺼져 있었지만 지금 켜 둔 꾸밈 가운데 그 답에서 아무 정규식도 맡지 않은 자리를 그리는 것은 켠 대로 쓴다:
 * 그 자리는 태그가 글자 그대로 보이는 곳이라 지킬 옛 모양이 없다(맞는 꾸밈을 다시 켜도 그 답만 안 그려졌다)
 */
function withSnapshot(i, list, raw = null, depth = null) {
    const snap = snapshotOf(i);
    if (!snap || !Array.isArray(list)) return null;
    let changed = false;
    const out = list.map(s => {
        if (!s?.id) return s;
        const known = snap.on.has(s.id) || snap.off.has(s.id);
        const disabled = known ? !snap.on.has(s.id) : !snap.names.has(s.scriptName);   // 모르는 id: 그때 같은 이름이 켜져 있었으면(다시 넣은 정규식) 켜고, 아니면 그 뒤에 새로 생긴 정규식이라 끔
        if (!!s.disabled === disabled) return s;
        changed = true;
        return { ...s, disabled };
    });
    if (changed && typeof raw === 'string' && raw) {
        let low = null, taken = null;
        const lower = () => (low ??= raw.toLowerCase());
        const ranged = s => (shownOn(s, depth) && mayMatch(s, raw, lower) ? rangesOf(s, raw) : []);
        out.forEach((s, idx) => {
            const now = list[idx];
            if (s === now || !s.disabled || now.disabled || !isLook(now)) return;   // 그때 꺼짐 → 지금 켜 둔 꾸밈만
            const mine = ranged(now);
            if (!mine.length) return;
            taken ??= out.flatMap(o => (o && !o.disabled ? ranged(o) : []));
            if (!mine.some(r => overlaps(r, taken))) out[idx] = now;
        });
        changed = out.some((s, idx) => s !== list[idx]);
    }
    return changed ? out : null;
}

// 켜진 정규식 목록: 실리태번이 줄 때마다 지금 프리셋 이름을 화면에서 찾아(jQuery) 느려서, 한 번에 이어지는 호출(채팅을 열 때 메시지마다)은 한 번만 받아 씀
let allowedCache = null;
export function allowedScripts() {
    if (!allowedCache) { allowedCache = engine.getRegexScripts({ allowedOnly: true }); setTimeout(() => { allowedCache = null; }, 0); }
    return allowedCache;
}

/** 다른 확장(번역기 문단 짝)용: 그 메시지를 실제로 그리는 목록 + 다른 프리셋 블록 자리 */
export function displayScriptsFor(i) {
    const base = scriptsFor(i);
    const m = chat[i];
    if (!m || m.is_user) return base;
    const name = baseName(i);
    const snap = withSnapshot(i, base ?? allowedScripts(), m.mes, chat.length - 1 - Number(i));
    const list = snap ?? base ?? allowedScripts();
    const tags = foreignTags(m.mes, name);
    const taken = [];
    if (tags.size) foreignRenders(m.mes, name, taken);
    // 번역기에는 빌려 온 원래 정규식을 그대로: 빈 상자로 넘기면 번역기가 그 칸의 글 자리(그룹)를 몰라 블록 전체를 번역 안 할 칸으로 두었다(머리줄 · 상태창이 원문 그대로)
    const loose = (bareGreeting(i) ? [] : looseRenders(m.mes, list, name, chat.length - 1 - Number(i), taken, i)).map(s => s.source ? { ...s.source, disabled: false, promptOnly: false, markdownOnly: true } : synthetic(s.findRegex, '<div></div>', { markdownOnly: true }));
    if (!tags.size && !loose.length) return snap ?? base;
    const all = [...tags.values()].flat();
    return [...list, ...(all.length ? [synthetic(blockRegex(all), '<div></div>', { markdownOnly: true })] : []), ...loose];
}

// ── 채팅 밖 답(QR 기록)을 그때 형식으로 그리기 ─────────────────────────
// QR 기록 창은 채팅 밖에서 messageFormatting(번호 -1)으로 그려서, 위 판단(만든 프리셋 · 그때 켜짐 · 그린 꾸밈)이 그 답을 못 찾고 지금 목록으로 그렸다.
// → 답 객체를 받아 채팅 화면이 그 답에 쓰는 것과 같은 목록을 주고(messageForList), 그 목록으로 그리게 한다(drawWith).
// 깊이 제한은 걸지 않는다: 사용자가 그 답을 보려고 연 것이다.
let pinned = null;   // drawWith 가 도는 동안 화면 그리기에 쓸 목록

const noDepth = list => list.map(s => (s && (s.maxDepth != null && s.maxDepth !== '' || s.minDepth != null && s.minDepth !== '') ? { ...s, maxDepth: null, minDepth: null } : s));

/** 채팅 밖 답 m 의 글 text 를 그릴 정규식 목록(채팅 화면의 provider 와 같은 판단, 깊이 제한 없음) */
export function messageForList(m, text = m?.mes) {
    if (!m) return noDepth(allowedScripts());
    setOutside(m);
    try {
        const base = scriptsFor(OUTSIDE);
        const snap = withSnapshot(OUTSIDE, base ?? allowedScripts());
        const list = snap ?? base ?? allowedScripts();
        const kept = withLooks(OUTSIDE, list) ?? list;
        const name = baseName(OUTSIDE), taken = [], raw = String(text ?? '');
        const extra = [...foreignRenders(raw, name, taken), ...looseRenders(raw, kept, name, undefined, taken, OUTSIDE)];
        return noDepth([...extra, ...kept]);
    } finally { setOutside(null); }
}

/** fn 이 도는 동안 화면 그리기(답 자리)를 list 로 한다. fn 은 바로 끝나는 일이어야 한다(그리는 동안 다른 메시지가 끼지 않게) */
export function drawWith(list, fn) {
    const before = pinned;
    pinned = Array.isArray(list) ? list : null;
    try { return fn(); } finally { pinned = before; }
}
