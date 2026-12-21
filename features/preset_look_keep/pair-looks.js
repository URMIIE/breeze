// 메시지별 정규식 유지: 프롬프트 토글을 켜고 끌 때 그 형식을 그리는 짝 꾸밈 정규식도 같이 켜고 끄기(pairLooks).
import * as engine from '../../../../regex/engine.js';
import { promptManager } from '../../../../../openai.js';
import { esc, nfc } from '../../lib/util.js';
import { AI_OUTPUT, COMMON_TAGS, manager, currentPreset, isAllowed, featureOptions } from './common.js';
import { isLook } from './looks.js';
import { mayMatch, rangesOf, looseCache } from './loose-chunks.js';
import { renderCache } from './foreign-blocks.js';

// ── 토글을 켜면 짝 꾸밈도 켜기 ───────────────────────────────
// 머리줄, 상태창, 선택지 토글은 모델에게 쓸 형식(태그)을 알려 주고, 그 형식을 그리는 꾸밈 정규식은 따로 켜야 해서 하나만 켜면 태그 글자 그대로 보였다.
// 짝 찾기: 토글 글 안의 형식 예시에 실제로 맞는 꾸밈(같은 프리셋 · 바꿀 글 있음). 이미 맞는 꾸밈이 켜져 있으면 그대로,
// 여럿이 맞으면 태그 모음이 토글과 가장 비슷한 것, 그래도 같으면(같은 형식의 다른 모양) 목록에서 앞의 것. 끄는 쪽은 건드리지 않음(예전 답 모양 유지).
const TAG_SET_RE = /<\\?\/?([A-Za-z_][\w-]*|[\u4e00-\u9fff]{1,8})/g;
const tagSet = (text) => new Set([...String(text ?? '').matchAll(TAG_SET_RE)].map(m => m[1]).filter(t => !COMMON_TAGS.has(t.toLowerCase())));
/** 이 정규식이 꾸밈 자리 대부분(절반 넘게)을 차지하나: 그 블록을 통째로 지우거나 그리는 것만 ‘이미 맡음’으로 봄.
 *  주석 지우기 · 표 구분선 지우기처럼 안쪽 일부만 건드리는 정규식은 아님 */
const covers = (rs, lookRanges) => rs.some(r => lookRanges.some(l => Math.min(r.end, l.end) - Math.max(r.start, l.start) >= (l.end - l.start) / 2));
function pairFor(content, scripts, others = [], declined = new Set()) {
    const text = String(content ?? '');
    if (!text.trim()) return null;   // 형식은 태그만이 아님(`:::이름 |…` 같은 줄 형식): 맞는지는 정규식으로만 봄
    let low = null;
    const lower = () => (low ??= text.toLowerCase());
    const ranged = (s) => (s?.findRegex && Array.isArray(s.placement) && s.placement.includes(AI_OUTPUT) && (s.markdownOnly || !s.promptOnly) && mayMatch(s, text, lower)) ? rangesOf(s, text) : [];
    const looks = [];
    for (const s of scripts) { if (!isLook(s)) continue; const rs = ranged(s); if (rs.length) looks.push([s, rs]); }
    if (!looks.length) return null;
    const lookRanges = looks.flatMap(([, rs]) => rs);
    // 그 자리를 이미 맡은 켜진 정규식(프리셋 · 전역 · 카드, 지우는 것 포함)이 있으면 그대로: 일부러 숨겨 둔 블록(추론 등)을 꾸밈으로 바꾸지 않게
    for (const s of [...scripts, ...others]) { if (!s || s.disabled) continue; const rs = ranged(s); if (rs.length && covers(rs, lookRanges)) return null; }
    const hits = looks.map(([s]) => s).filter(s => s.disabled && !declined.has(s.id));
    if (!hits.length) return null;
    const mine = tagSet(text);
    const score = (s) => { const q = tagSet(s.findRegex); let both = 0; for (const t of q) if (mine.has(t)) both++; return both / Math.max(1, new Set([...q, ...mine]).size); };
    let best = hits[0], top = score(best);
    for (const s of hits.slice(1)) { const v = score(s); if (v > top) { best = s; top = v; } }
    return best;
}
// 짝 켜기로 켠 꾸밈 · 그 뒤 사용자가 끈 꾸밈(다시 켜지 않음)을 프리셋별로 이 브라우저에 기억
const PAIR_STORE = 'ltp-pair-looks-v1';
function pairStore() { try { return JSON.parse(localStorage.getItem(PAIR_STORE) || '{}') || {}; } catch { return {}; } }
function savePairStore(v) { try { localStorage.setItem(PAIR_STORE, JSON.stringify(v)); } catch { /* 저장 못 함 */ } }
let pairing = false, pairSig = '';
export const resetPairSig = () => { pairSig = ''; };
// 토글을 눌러 껐을 때 짝 꾸밈도 끄려고, 프리셋마다 지난번에 켜져 있던 토글을 기억(이 탭에서만, 새로고침 뒤 첫 번엔 아무것도 안 끔)
const lastEnabled = new Map();
const fits = (s, text) => { let low = null; return mayMatch(s, text, () => (low ??= text.toLowerCase())) && rangesOf(s, text).length > 0; };
/** 화면의 최근 답 가운데 꾸밈 기록이 없는 것(기록 있는 답은 꺼진 꾸밈도 답마다 켜서 그림) */
function unrecordedTexts() {
    const chat = globalThis.SillyTavern?.getContext?.()?.chat || [];
    return chat.slice(-40).filter(m => m && !m.is_user && !Array.isArray(m.extra?.regex_looks) && typeof m.mes === 'string').map(m => m.mes);
}
// 토글을 켤 때 정규식을 같이 켜는 일을 다른 확장도 할 수 있다. 이름으로 찾지 않고 실제로 한 일을 본다:
// 토글을 누른 순간 지금 프리셋 정규식의 켜짐 상태를 떠 두고, 잠깐 기다렸다가 그사이 누가 바꿨으면 이번엔 손대지 않음(두 쪽이 서로 켜고 끄지 않게)
const regexState = () => {
    try { return (manager()?.readPresetExtensionField({ path: 'regex_scripts' }) || []).map(x => (x?.disabled ? 0 : 1)).join(''); } catch { return ''; }
};
// 누르고 아직 보지 않은 토글들: 잇달아 누르면 먼저 온 확인이 그사이 누른 것까지 같이 봄(하나만 보면 둘째 토글의 짝이 켜진 채 남았음)
const waiting = new Set();
export async function pairAfterClick(clicked = null) {
    if (clicked) waiting.add(clicked);
    const before = regexState();
    await new Promise(r => setTimeout(r, 400));
    if (regexState() !== before) {
        waiting.delete(clicked);
        pairSig = '';
        return;
    }
    pairLooks(true);
}

/** 짝 켜기로 켰던 것을 사용자가 끄면 거절로, 토글을 꺼서 같이 껐던 꾸밈을 사용자가 다시 켰으면 앞으로 끄지 않을 것으로 기억. 바뀌었으면 true */
function forgetUserChanges(mine, byId) {
    let changed = false;
    // 짝 켜기로 켰던 것을 사용자가 끄면 거절로 기억
    for (const id of [...mine.paired]) {
        const s = byId.get(id);
        if (!s || s.disabled) { mine.paired = mine.paired.filter(x => x !== id); if (s && !mine.declined.includes(id)) mine.declined.push(id); changed = true; }
    }
    // 토글을 꺼서 같이 껐던 꾸밈을 사용자가 다시 켰으면, 그 꾸밈은 앞으로 끄지 않음
    for (const id of [...mine.offed]) {
        const s = byId.get(id);
        if (!s || !s.disabled) { mine.offed = mine.offed.filter(x => x !== id); if (s && !mine.kept.includes(id)) mine.kept.push(id); changed = true; }
    }
    return changed;
}

/** 방금 눌러 끈 토글: 그 글의 형식을 그리는 켜진 꾸밈은, 같은 형식을 쓰는 다른 켜진 토글이 없고 화면에 기록 없는 그 형식 답도 없으면 같이 끔. 끈 [토글 이름, 정규식] 목록.
 *  사용자가 누른 토글(clicked)만 본다: 프리셋 스크립트가 알아서 켜고 끄는 토글이 그사이 꺼진 것까지 세면, 누른 토글과 상관없는 꾸밈이 꺼졌다 */
function dropForTurnedOff(order, before, enabled, scripts, mine, clicked) {
    const dropped = [];
    if (!clicked.size) return dropped;
    const justOff = order.filter(e => e && !e.enabled && clicked.has(e.identifier) && before.has(e.identifier)).map(e => promptManager.getPromptById(e.identifier)).filter(p => p?.content);
    if (!justOff.length) return dropped;
    const kept = new Set(mine.kept);
    let shown = null;
    for (const s of scripts) {
        if (!isLook(s) || s.disabled || kept.has(s.id)) continue;
        const owner = justOff.find(p => fits(s, p.content));
        if (!owner || enabled.some(p => fits(s, p.content))) continue;
        if ((shown ??= unrecordedTexts()).some(t => fits(s, t))) continue;
        s.disabled = true;
        dropped.push([owner.name || owner.identifier, s]);
        mine.paired = mine.paired.filter(x => x !== s.id);
        if (!mine.offed.includes(s.id)) mine.offed.push(s.id);
    }
    return dropped;
}

/** 켜진 토글마다 짝 꾸밈을 찾아 켬. 켠 [토글 이름, 정규식] 목록 */
function turnOnPairs(enabled, scripts, mine) {
    const others = [...engine.getScriptsByType(engine.SCRIPT_TYPES.GLOBAL, { allowedOnly: true }), ...engine.getScriptsByType(engine.SCRIPT_TYPES.SCOPED, { allowedOnly: true })];
    const declined = new Set(mine.declined);
    const turned = [];
    for (const prompt of enabled) {
        const pick = pairFor(prompt.content, scripts, others, declined);
        if (!pick || !pick.disabled) continue;
        pick.disabled = false;
        turned.push([prompt.name || prompt.identifier, pick]);
        if (!mine.paired.includes(pick.id)) mine.paired.push(pick.id);
        mine.offed = mine.offed.filter(x => x !== pick.id);
    }
    return turned;
}

/** 바꾼 켜짐을 프리셋에 적고, 열린 정규식 목록의 체크 칸 · 그린 덩어리 기억을 맞추고 알림 */
/** 알림을 눌러 되돌림: 방금 켠 짝은 끄고 끈 짝은 켠다. 다음 확인 때 forgetUserChanges 가 '사용자가 바꿈'으로 적어 그 짝은 다시 건드리지 않는다 */
async function undoPair(name, onIds, offIds) {
    const pm = manager();
    if (!pm || nfc(currentPreset()) !== nfc(name)) return void toastr.warning('프리셋이 바뀌어서 되돌릴 수 없어요.', 'breeze');
    const scripts = pm.readPresetExtensionField({ path: 'regex_scripts' });
    if (!Array.isArray(scripts)) return;
    let n = 0;
    for (const s of scripts) {
        const disabled = onIds.includes(s?.id) ? true : offIds.includes(s?.id) ? false : null;
        if (disabled === null || !!s.disabled === disabled) continue;
        s.disabled = disabled;
        n++;
        const box = document.querySelector(`#saved_preset_scripts [id="${CSS.escape(s.id)}"] .disable_regex`);
        if (box) box.checked = disabled;
    }
    if (!n) return;
    await pm.writePresetExtensionField({ path: 'regex_scripts', value: scripts });
    renderCache.clear(); looseCache.clear();
    pairSig = '';
    toastr.info('짝인 정규식을 원래대로 돌렸어요.', 'breeze', { timeOut: 2500 });
}

async function applyChanges(pm, scripts, turned, dropped, name) {
    await pm.writePresetExtensionField({ path: 'regex_scripts', value: scripts });
    for (const [list, off] of [[turned, false], [dropped, true]]) for (const [, s] of list) { const box = document.querySelector(`#saved_preset_scripts [id="${CSS.escape(s.id)}"] .disable_regex`); if (box) box.checked = off; }
    renderCache.clear(); looseCache.clear();
    const say = (list) => list.map(([p, s]) => `${esc(p)} → ${esc(s.scriptName)}`).join('<br>');
    const ids = (list) => list.map(([, s]) => s.id);
    const undo = '<br><u>되돌리기</u>';
    // 되돌린 짝은 다시 건드리지 않으므로, 알림을 닫으려고 누른 것은 빼고 '되돌리기' 글을 누른 때만 되돌림
    const tell = (list, title, back) => toastr.info(say(list) + undo, title, { escapeHtml: false, timeOut: 6000 })?.find('u').on('click', back);
    if (turned.length) tell(turned, '토글과 짝인 정규식도 켰어요', () => undoPair(name, ids(turned), []));
    if (dropped.length) tell(dropped, '토글과 짝인 정규식도 껐어요', () => undoPair(name, [], ids(dropped)));
}

export async function pairLooks(fromClick = false) {
    const pm = manager();
    if (pairing || !pm || !promptManager?.activeCharacter || featureOptions().pairLooks === false) return;
    const name = currentPreset();
    if (!name || !isAllowed(name)) return;
    pairing = true;
    try {
        const scripts = pm.readPresetExtensionField({ path: 'regex_scripts' });
        if (!Array.isArray(scripts) || !scripts.length) return;
        const order = promptManager.getPromptOrderForCharacter(promptManager.activeCharacter) || [];
        const store = pairStore();
        const mine = store[nfc(name)] ??= { paired: [], declined: [] };
        mine.offed ??= []; mine.kept ??= [];
        const byId = new Map(scripts.map(s => [s?.id, s]));
        let changed = forgetUserChanges(mine, byId);
        const enabled = order.filter(e => e?.enabled).map(e => promptManager.getPromptById(e.identifier)).filter(p => p?.content);
        const before = lastEnabled.get(nfc(name));
        lastEnabled.set(nfc(name), new Set(order.filter(e => e?.enabled).map(e => e.identifier)));
        const clicked = new Set(waiting);
        waiting.clear();
        const dropped = fromClick && before ? dropForTurnedOff(order, before, enabled, scripts, mine, clicked) : [];
        if (dropped.length) changed = true;
        // 켜진 토글 · 그 글 · 정규식 켜짐이 지난번과 같으면 다시 맞춰 보지 않음
        const sig = nfc(name) + '\u0001' + enabled.map(p => p.identifier + ':' + p.content.length).join(',') + '\u0001' + scripts.map(s => (s?.disabled ? 0 : 1)).join('') + '\u0001' + mine.declined.join(',');
        if (sig === pairSig && !dropped.length) { if (changed) savePairStore(store); return; }
        pairSig = sig;
        const turned = turnOnPairs(enabled, scripts, mine);
        if (turned.length) changed = true;
        if (changed) savePairStore(store);
        if (!turned.length && !dropped.length) return;
        pairSig = '';   // 켠 뒤 상태로 다음에 다시 잼
        await applyChanges(pm, scripts, turned, dropped, name);
    } catch (error) {
        console.warn('[Breeze] 짝 꾸밈 켜기 실패', error);
    } finally {
        pairing = false;
    }
}
