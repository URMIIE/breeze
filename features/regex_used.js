// 답에 사용된 정규식을 채팅에서 바로 보기('들어간 월드인포'와 같은 자리 · 같은 모양).
// 어떤 정규식이 이 답에 걸렸는지 보려면 정규식 창에서 하나씩 대 봐야 했다 → 답마다 이름 줄(시각 옆)에 '정규식 n' 표시, 누르면 걸린 정규식 목록.
// 실리태번은 "이 정규식이 쓰였다"는 이벤트를 주지 않는다. 그래서 답의 원문에 켜져 있는 정규식(전역 · 캐릭터 · 프리셋)의 찾을 식을 하나씩 대 보고 맞은 것만 모은다.
//   - AI 답에 거는 정규식만(placement 2). 꺼 둔 것, 최소 · 최대 깊이 밖인 것은 세지 않는다.
//   - 실리태번처럼 차례대로 걸어 본다: 앞 정규식이 바꾼 글에 다음 정규식을 댄다(화면용과 보낼 때용은 따로).
//   - '메시지별 정규식 유지'가 켜져 있으면 그 답을 만든 때의 프리셋 정규식 목록으로 대 본다(그 기능이 내놓는 scriptsFor).
//   - 받은 글 자체를 바꿔 저장하는 정규식(화면 전용도 프롬프트 전용도 아닌 것)은 저장된 글에 다시 대도 안 맞는다. 그래서 실리태번이 답을 받아 그 정규식을 거는 순간을 지켜보고
//     글이 바뀐 것을 그 답에 적어 둔다(extra.breeze_rx, 스와이프 기록에도). 지켜보는 자리는 서버 플러그인이 엔진에 넣은 결과 알림(setRegexResultObserver).
//     정규식 엔진 함수(RegexProvider.instance.get)를 감싸면, 그 함수를 우리 바깥에서 또 감싸고 돌려받은 정규식을 새로 만드는 쪽이 있을 때 지켜보는 복사본이 버려져 기록이 빠졌다.
//     결과 알림이 없는 실리태번(서버 플러그인 없음, 그 자리가 바뀐 버전)에서만 예전처럼 get 이 내주는 정규식을 지켜보는 복사본으로 바꾼다.
//     이 기능을 켠 뒤에 받은 답 · 수정한 답만 알 수 있다. 화면용 · 보낼 때용 정규식은 건드리지 않는다(그릴 때 느려지지 않게).
// 계산은 화면에 그려진 답만, 그 답의 글 · 정규식 목록이 바뀌었을 때만 다시 한다. 목록의 항목을 누르면 정규식 창의 그 정규식 편집 칸을 연다.
import { getRegexScripts, getScriptsByType, RegexProvider, runRegexScript, SCRIPT_TYPES, regex_placement, substitute_find_regex } from '../../../regex/engine.js';
import * as regexEngine from '../../../regex/engine.js';   // 서버 플러그인이 넣는 함수는 없을 수도 있어 이름으로 가져오지 않음
import { regexFromString } from '../../../../utils.js';
import { loadPresetRegex, onPresetRegexLoaded, presetRegexOf, wouldBlock } from '../lib/preset-regex.js';
import { esc, idle, nfc } from '../lib/util.js';
import { wrapMethod } from '../lib/wrap.js';
import { eventGroup } from '../lib/events.js';
import { chipPopup } from '../lib/chip-pop.js';
import { PRESET_REGEX_KEEP } from '../lib/shared-keys.js';
import { chipPainted, chipText, useChips, rivalInNameLine } from '../lib/name-chips.js';
import { outerOf, fromSource, isOther } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지(둘 다일 때만 같은 일로 봄: 엔진 함수를 감싸는 것만으로는 다른 일일 수 있음):
//   ① 정규식 엔진 RegexProvider.instance.get 에 다른 확장이 겹을 씌웠으면 후보: 결과 알림을 받는 중이면 시작할 때와 실리태번이 다 켜진 뒤 그 함수의 주인(fromSource),
//      get 을 감싸는 예전 방식이면 우리 위는 lib/who.js outerOf(시작 뒤 첫 정규식 쓰임 때), 우리 아래는 감싸기 전에 원형 함수와 다르면 그 함수의 주인
//   ② 후보가 있을 때만, 답을 받은 뒤 그 답 이름 줄에 실리태번 프레임에도 breeze 것도 아닌 칸이 붙어 있으면(lib/name-chips.js) 같은 일 → 쉼
//   표에 있던 ③(저장형 정규식이 글을 바꿨는데 우리 기록이 없음 → 일부 쉼)은 못 함: 실리태번은 답 글을 정규식을 건 뒤에야 넘겨 원문을 볼 수 없음.
//   실리태번 자체, 실리태번 안 확장, breeze 것은 실리 기본으로 봄
// 자리 안 적음: get(결과 알림이 없을 때만 감쌈. 같은 함수를 감싸도 하는 일은 다를 수 있어 위 ①② 가 봄)

const AI_OUTPUT = regex_placement.AI_OUTPUT;
const KINDS = [[SCRIPT_TYPES.GLOBAL, '전역'], [SCRIPT_TYPES.SCOPED, '캐릭터']];
const KEEP_MADE = PRESET_REGEX_KEEP;   // features/preset_look_keep.js synthetic 의 id

let api = null, events = null, observer = null;
const pop = chipPopup();
const ctx = () => api.ctx();

// 찾을 식은 정규식마다 한 번만 만든다(같은 식을 답마다 다시 만들지 않게). 매크로가 든 식({{char}} 등)은 바꾼 글이 키라 값이 바뀌면 새로 만든다
const compiled = new Map();
function finderOf(script) {
    let find = String(script?.findRegex ?? '');
    if (!find) return null;
    if (script.substituteRegex && script.substituteRegex !== substitute_find_regex.NONE) { try { find = ctx().substituteParams(find); } catch { /* 매크로 그대로 */ } }
    if (!compiled.has(find)) {
        if (compiled.size > 2000) compiled.clear();
        let re = null;
        try { re = regexFromString(find) ?? null; } catch { re = null; }
        compiled.set(find, re);
    }
    return compiled.get(find);
}

/** 이 답에 대 볼 정규식 목록: '메시지별 정규식 유지'가 그 답의 것을 내놓으면 그것, 아니면 지금 켜져 있는 것 전부 */
function scriptsOf(id) {
    try {
        const kept = globalThis[Symbol.for(PRESET_REGEX_KEEP)]?.scriptsFor?.(id);
        if (Array.isArray(kept)) return kept;
    } catch { /* 그 기능이 없거나 못 내놓으면 지금 것으로 */ }
    try { return getRegexScripts({ allowedOnly: true }) ?? []; } catch { return []; }
}

// 프리셋 정규식은 어느 프리셋 것인지 이름까지 적는다: '메시지별 정규식 유지'를 쓰면 한 답에 지금 프리셋이 아닌 프리셋(그 답을 만든 프리셋, 꾸밈을 빌려 온 프리셋)의 정규식이 걸린다
let presetIds = null;   // 프리셋 이름 → 그 프리셋 정규식의 id 들(이어지는 계산 동안만 쥔다)
function idsOfPreset(name) {
    if (!presetIds) { presetIds = new Map(); setTimeout(() => { presetIds = null; }, 0); }
    const key = nfc(name);
    if (presetIds.has(key)) return presetIds.get(key);
    let list = [];
    try {
        const pm = ctx().getPresetManager?.();
        if (pm && nfc(pm.getSelectedPresetName?.()) === key) list = pm.readPresetExtensionField?.({ path: 'regex_scripts' }) ?? [];
        // 다른 프리셋은 lib/preset-regex.js 로만 읽는다: 프리셋을 '쓸 때만 받기'로 켜 두면 프리셋 목록에서 바로 읽을 때 화면이 멈춘다(그럴 프리셋은 건너뛰고 표가 오면 다시 그린다)
        else if (pm && !wouldBlock(pm, name)) list = presetRegexOf(pm, name) ?? [];
    } catch { list = []; }
    const ids = new Set((Array.isArray(list) ? list : []).map(script => script?.id).filter(Boolean));
    presetIds.set(key, ids);
    return ids;
}
/** 그 정규식이 든 프리셋 이름: 그 답을 만든 프리셋 → 지금 프리셋 → 프리셋 정규식을 허용해 둔 다른 프리셋 차례로 찾는다. 못 찾으면 '' */
function presetOf(script, id) {
    if (!script?.id) return '';
    const names = [];
    try { const origin = globalThis[Symbol.for(PRESET_REGEX_KEEP)]?.originOf?.(id); if (origin) names.push(origin); } catch { /* 그 기능이 없으면 지금 프리셋부터 */ }
    try { const now = ctx().getPresetManager?.()?.getSelectedPresetName?.(); if (now) names.push(now); } catch { /* 없음 */ }
    try { names.push(...(ctx().extensionSettings?.preset_allowed_regex?.[ctx().mainApi] ?? []).filter(Boolean)); } catch { /* 없음 */ }
    const seen = new Set();
    for (const name of names) {
        if (seen.has(nfc(name))) continue;
        seen.add(nfc(name));
        if (idsOfPreset(name).has(script.id)) return nfc(name);
    }
    return '';
}

/** 그 정규식의 묶음 이름: 전역 · 캐릭터 · '프리셋: 이름' */
function kindOf(script, id) {
    for (const [type, label] of KINDS) {
        try { if (getScriptsByType(type).some(s => s === script || (s.id && s.id === script.id))) return label; } catch { /* 다음 묶음 */ }
    }
    const preset = presetOf(script, id);
    return preset ? `프리셋: ${preset}` : '프리셋';
}

// 깊이: 실리태번과 같은 기준(숨긴 메시지를 뺀 것 중 뒤에서 몇 번째. script.js messageFormatting · Generate 의 depth). 이어지는 계산 동안만 쥔다
let depths = null, depthLimited = false;
function depthOf(id) {
    if (!depths) {
        const chat = ctx().chat ?? [];
        depths = new Array(chat.length);
        for (let i = chat.length - 1, after = 0; i >= 0; i--) { depths[i] = after; if (!chat[i]?.is_system) after++; }
        setTimeout(() => { depths = null; }, 0);
    }
    return depths[id];
}
const limitOf = (v, floor) => (v !== null && v !== undefined && v !== '' && !isNaN(v) && Number(v) >= floor ? Number(v) : null);
/** 그 깊이의 답에 이 정규식이 걸리는가(engine.js getRegexedString 의 최소 · 최대 깊이 기준 그대로) */
function inDepth(script, depth) {
    const min = limitOf(script.minDepth, -1), max = limitOf(script.maxDepth, 0);
    if (min === null && max === null) return true;
    depthLimited = true;
    if (typeof depth !== 'number') return true;
    return !(min !== null && depth < min) && !(max !== null && depth > max);
}

// ── 받을 때 글 자체를 바꿔 저장하는 정규식: 걸리는 순간을 지켜보고 그 답에 적어 둔다 ──
const REC = 'breeze_rx';
// 엔진이 찾을 식의 매크로를 바꾸는 방식 그대로(engine.js runRegexScript 의 getRegexString · sanitizeRegexMacro)
const sanitize = (x) => ((x && typeof x === 'string') ? x.replaceAll(/[\n\r\t\v\f\0.^$*+?{}[\]\\/|()]/gs, c => ({ '\n': '\\n', '\r': '\\r', '\t': '\\t', '\v': '\\v', '\f': '\\f', '\0': '\\0' }[c] ?? '\\' + c)) : x);
function keyOf(script) {
    const find = String(script.findRegex ?? '');
    switch (Number(script.substituteRegex)) {
        case substitute_find_regex.RAW: return ctx().substituteParamsExtended(find);
        case substitute_find_regex.ESCAPED: return ctx().substituteParamsExtended(find, {}, sanitize);
        default: return find;
    }
}
// 지켜볼 식(찾을 식 글자 → 그 정규식들). 1초에 한 번만 다시 만든다
let watch = null, watchAt = 0;
function watched() {
    const now = Date.now();
    if (watch && now - watchAt < 1000) return watch;
    watchAt = now; watch = new Map();
    let all = [];
    try { all = getRegexScripts({ allowedOnly: true }) ?? []; } catch { all = []; }
    for (const script of all) {
        if (!script || script.disabled || script.markdownOnly || script.promptOnly || !script.findRegex || !Array.isArray(script.placement) || !script.placement.includes(AI_OUTPUT)) continue;
        let key = '';
        try { key = keyOf(script); } catch { key = String(script.findRegex); }
        if (!watch.has(key)) watch.set(key, []);
        watch.get(key).push(script);
    }
    return watch;
}
const runs = new Map(), probes = new Map();   // 찾을 식 글자 → 마지막으로 걸린 때 · 글이 바뀌었는지 / 지켜보는 복사본
let genAt = 0, genQuiet = false, engineWrap = null, observing = false;   // engineWrap: RegexProvider.instance.get 을 감싼 것(lib/wrap.js), observing: 결과 알림을 받는 중
function probeOf(key, re) {
    let probe = probes.get(key);
    if (!probe || probe.source !== re.source || probe.flags !== re.flags) {
        probe = new RegExp(re.source, re.flags);
        // 스트리밍 중에는 받는 글마다 다시 걸린다: 마지막으로 걸린 결과(다 받은 글)가 남는다
        Object.defineProperty(probe, Symbol.replace, { value(str, by) { const out = RegExp.prototype[Symbol.replace].call(this, str, by); if (!genQuiet) runs.set(key, { at: Date.now(), changed: out !== str }); return out; } });
        if (probes.size > 200) probes.clear();
        probes.set(key, probe);
    }
    probe.lastIndex = 0;
    return probe;
}
let rivals = [];
const resting = restOnce(() => api);
const addRival = (w) => { if (isOther(w) && !rivals.some(r => r.folder === w.folder)) rivals.push(w); };
function checkRival(id) {
    if (resting.on || !rivals.length) return;
    rivalInNameLine(id, () => rivals).then((who) => {
        if (!who || !resting.rest('same', { saw: '이름 줄에 그 답에 쓰인 정규식이 이미 나와 있어요.', who })) return;
        document.querySelectorAll('.etk-rxu-chip').forEach(x => x.remove());
        pop.close();
    }).catch(() => {});
}
/** 저장되는 글에 정규식 하나가 돈 결과. 화면용 · 보낼 때용 그리기에서는 엔진이 부르지 않는다 */
function onResult(script, before, after, placement) {
    if (genQuiet || placement !== AI_OUTPUT) return;
    let key = '';
    try { key = keyOf(script); } catch { key = String(script?.findRegex ?? ''); }
    runs.set(key, { at: Date.now(), changed: after !== before });
}
/** 서버 플러그인이 엔진에 넣은 결과 알림을 받는다. 그 자리가 이 실리태번에 없으면 false */
function observeEngine() {
    const set = regexEngine.setRegexResultObserver;
    if (typeof set !== 'function') return false;
    if (set(onResult) !== true) { set(null); return false; }
    observing = true;
    return true;
}
/** 정규식 엔진 함수를 감싼 다른 쪽(같은 일을 하는 후보)의 주인 */
function noteEngineWrapper() {
    const inst = RegexProvider?.instance;
    if (inst && typeof inst.get === 'function' && inst.get !== Object.getPrototypeOf(inst)?.get) fromSource(inst.get).then(addRival).catch(() => {});
}
function hookEngine() {
    const inst = RegexProvider?.instance;
    if (!inst || typeof inst.get !== 'function') return;
    // 우리보다 먼저 감싼 쪽(아래 겹): 원형의 get 과 다르면 그 함수의 주인
    noteEngineWrapper();
    if (observeEngine()) return;
    // 끄고 다시 켜면 못 뗀 옛 층(다른 확장이 그 위에 덧씌움)은 그냥 지나가야 해서, 층마다 자기 것이 켜져 있는지 봄
    const w = engineWrap = wrapMethod(inst, 'get', (origGet) => function (str) {
        const re = origGet.call(this, str);
        try { return re && w.active() && watched().has(str) ? probeOf(str, re) : re; } catch { return re; }
    });
}
// 실리태번이 켜진 뒤 한 번: 우리 위에 씌운 겹이 있으면 그 주인(그 겹이 우리를 처음 부를 때 기록으로 봄)
// 결과 알림을 받는 중이면 감싸지 않으므로, 그때까지 정규식 엔진 함수를 감싼 쪽을 다시 본다
function findOuter() {
    if (observing) return noteEngineWrapper();
    if (engineWrap?.covered()) outerOf(engineWrap, 60000).then(addRival).catch(() => {});
}
/** 우리가 씌운 그대로일 때만 벗긴다. 다른 확장이 그 위에 덧씌웠으면 그대로 두고(그냥 지나감) false */
function unhookEngine() {
    if (observing) { regexEngine.setRegexResultObserver?.(null); observing = false; }
    const all = engineWrap?.unwrap() ?? true;
    engineWrap = null;
    probes.clear(); runs.clear(); watch = null;
    return all;
}
/** since 뒤에 걸려서 글을 바꾼 '저장하는 정규식'들 */
function takeRuns(since, id) {
    const out = [];
    for (const [key, scripts] of watched()) {
        const run = runs.get(key);
        if (!run || !run.changed || run.at < since) continue;
        for (const script of scripts) out.push({ i: String(script.id ?? ''), n: nfc(script.scriptName || '(이름 없음)'), k: kindOf(script, id) });
    }
    return out;
}
function record(id, add, merge) {
    const msg = ctx().chat?.[id];
    if (!msg || msg.is_user || msg.is_system) return;
    const mine = (x) => x.i || x.n;
    const had = merge && Array.isArray(msg.extra?.[REC]) ? msg.extra[REC] : [];   // 이어 쓰기 · 수정은 앞서 걸린 것에 더한다
    const list = [...had, ...add.filter(a => !had.some(h => mine(h) === mine(a)))];
    const put = (extra) => { if (list.length) extra[REC] = list; else delete extra[REC]; };
    msg.extra ??= {}; put(msg.extra);
    const sw = msg.swipe_info?.[msg.swipe_id];
    if (sw) { sw.extra ??= {}; put(sw.extra); }
}

const cache = new Map();   // 답 자리 → { sig, list }
function usedIn(id) {
    const msg = ctx().chat?.[id];
    if (!msg || msg.is_user || msg.is_system) return [];
    const text = String(msg.mes ?? ''), depth = depthOf(id), live = [], seen = new Set();
    const rec = Array.isArray(msg.extra?.[REC]) ? msg.extra[REC] : [];   // 받을 때 글 자체를 바꾼 정규식(적어 둔 것)
    for (const script of scriptsOf(id)) {
        if (!script || script.disabled || !Array.isArray(script.placement) || !script.placement.includes(AI_OUTPUT)) continue;
        // '메시지별 정규식 유지'가 그리려고 지어 넣은 것(KEEP_MADE)은 사용자의 정규식이 아니라 뺀다. 그 기능이 다른 프리셋에서 빌려 온 정규식은 같은 것이 두 번 올 수 있어 한 번만 센다
        const mark = script.id || script.scriptName;
        if (script.id === KEEP_MADE || seen.has(mark)) continue;
        seen.add(mark);
        if (!script.markdownOnly && !script.promptOnly) continue;   // 글 자체를 바꿔 저장하는 것은 받을 때 적어 둔 기록(rec)으로만 안다
        if (inDepth(script, depth)) live.push(script);   // 깊이 밖의 정규식은 그 답에 안 걸린다
    }
    // 키에 깊이 숫자를 넣지 않고 '깊이 안에 든 정규식 목록'을 넣는다: 새 답이 와서 깊이만 바뀐 답은 다시 계산하지 않는다
    const sig = `${msg.swipe_id ?? 0}|${text.length}|${text.slice(0, 40)}|${text.slice(-40)}|${live.map(s => `${s.id ?? s.scriptName}:${String(s.findRegex ?? '').length}:${String(s.replaceString ?? '').length}`).join(',')}|${rec.map(r => r.i || r.n).join(',')}`;
    const hit = cache.get(id);
    if (hit?.sig === sig) return hit.list;
    // 실리태번처럼 차례대로 건다: 앞 정규식이 바꾼 글에 다음 정규식을 댄다. 화면에 그릴 때(show)와 AI에게 보낼 때(send)는 따로 이어진다
    const list = [];
    let show = text, send = text;
    const hits = (re, s) => { re.lastIndex = 0; let ok = false; try { ok = re.test(s); } catch { ok = false; } re.lastIndex = 0; return ok; };
    // 맞기만 하고 글이 그대로인 것(빈 글에도 맞는 식 등)은 쓰인 것이 아니다: 걸어서 글이 바뀐 것만 센다. 안 맞는 식은 걸어 보지 않는다(대부분이 여기서 끝난다)
    const run = (script, re, s) => { if (!hits(re, s)) return s; try { const out = runRegexScript(script, s, { characterOverride: msg.name }); return typeof out === 'string' ? out : s; } catch { return s; } };
    for (const script of live) {
        const re = finderOf(script);
        if (!re) continue;
        let onShow = false, onSend = false;
        if (script.markdownOnly) { const out = run(script, re, show); onShow = out !== show; show = out; }
        if (script.promptOnly) { const out = run(script, re, send); onSend = out !== send; send = out; }
        // k: 묶음, n: 이름, i: 정규식 id(편집 칸을 열 때), p: 프롬프트로 보낼 때만 걸린 정규식
        if (onShow || onSend) list.push({ k: kindOf(script, id), n: nfc(script.scriptName || '(이름 없음)'), i: String(script.id ?? ''), p: !onShow });
    }
    const mine = (x) => x.i || x.n;
    const early = rec.filter(r => r && r.n && !list.some(x => mine(x) === mine(r))).map(r => ({ k: r.k || '프리셋', n: String(r.n), i: String(r.i || ''), p: false }));
    if (early.length) list.unshift(...early);   // 받을 때 먼저 걸린 것이라 앞에
    cache.set(id, { sig, list });
    return list;
}

function paint(mesEl) {
    if (resting.on) return;
    const id = Number(mesEl?.getAttribute?.('mesid'));
    const old = mesEl.querySelector('.etk-rxu-chip');
    const list = Number.isInteger(id) ? usedIn(id) : [];
    if (old && list.length && old._list === list) return;   // 바뀐 것이 없으면 그대로 둔다(새 답이 올 때마다 다시 보는 답들)
    old?.remove();
    if (pop.inside(mesEl)) pop.close();   // 스와이프 · 다시 그리면 그 답의 목록이 아니라서 닫음
    if (!list.length) return;
    const chip = document.createElement('span');
    chip.className = 'etk-rxu-chip interactable';
    chip.tabIndex = 0;
    chip._list = list;
    chip.textContent = chipText('rxu', list.length);
    // '월드인포 n' 표시가 있으면 그 뒤에, 없으면 그 표시가 놓이는 자리(시각 뒤의 모델 아이콘 뒤)에
    // 두 칸을 모은 상자가 있으면 그 안(월드인포 칸 뒤)에(lib/name-chips.js)
    const wif = mesEl.querySelector('.etk-wif-chip');
    const box = mesEl.querySelector('.etk-name-chips');
    const at = wif || box?.lastElementChild || mesEl.querySelector('.ch_name .timestamp + .timestamp-icon') || mesEl.querySelector('.ch_name .timestamp') || mesEl.querySelector('.ch_name .name_text');
    if (box && !at) box.append(chip); else at?.after(chip);
    chipPainted(mesEl);   // '월드인포 n' 과 한 상자에 모아 자리 잡기(lib/name-chips.js)
}
// 한꺼번에 다 계산하면 긴 채팅에서 멈춘다: 그려진 답을 아래(최근 답)부터 한가할 때 조금씩
let queue = [], working = false;
function work(deadline) {
    const until = Date.now() + 12;
    while (queue.length && (deadline?.timeRemaining?.() > 2 || Date.now() < until)) { const el = queue.pop(); try { if (el.isConnected) paint(el); } catch (e) { console.warn('[Breeze] 사용된 정규식 표시', e); } }   // 한 답에서 오류가 나도 나머지 답은 이어서 그린다(멈춘 채 남지 않게)
    if (queue.length) idle(work, { timeout: 1500 }); else working = false;
}
function paintSoon(els) {
    queue.push(...els);
    if (!working) { working = true; idle(work, { timeout: 1500 }); }
}
const paintAll = () => { queue = []; paintSoon([...document.querySelectorAll('#chat > .mes')]); };

/** 정규식 창의 그 정규식 편집 칸을 연다 → 열었으면 true. 지금 목록에 없는 정규식(예전 프리셋 것)은 열 수 없다 */
function openInEditor(scriptId) {
    const row = scriptId ? document.getElementById(scriptId) : null;
    const button = row?.querySelector?.('.edit_existing_regex');
    if (!button) return false;
    button.click();
    return true;
}

// 정규식 창에서 열 수 없는 정규식(그 답을 만든 프리셋의 것)은 같은 자리에 내용을 읽기 전용으로 보여 준다.
// 칸 이름은 실리태번 정규식 편집 칸의 이름 그대로. 맨 위 줄을 누르면 목록으로 돌아간다
function showScript(id, chip, script) {
    const code = (text) => `<pre class="etk-rxu-code">${esc(text)}</pre>`;
    const replace = String(script.replaceString ?? '');
    pop.toggle(chip, {
        className: 'etk-wif-pop etk-rxu-pop',
        html: `<div class="etk-wif-item interactable" tabindex="0" title="목록으로"><i class="fa-solid fa-chevron-left etk-rxu-back" aria-hidden="true"></i><span class="etk-rxu-name">${esc(nfc(script.scriptName || '(이름 없음)'))}</span></div>`
            + `<div class="etk-wif-book">정규식 찾기</div>${code(String(script.findRegex ?? ''))}`
            + `<div class="etk-wif-book">다음으로 바꾸기</div>${replace ? code(replace) : '<small class="etk-wif-note">비어 있어요. 찾은 글을 지우는 정규식이에요.</small>'}`
            + '<small class="etk-wif-note">지금 프리셋의 정규식이 아니라서 여기서는 볼 수만 있어요. 그 프리셋으로 바꾸면 정규식 창에서 고칠 수 있어요.</small>',
        pick: () => showList(id, chip),
        keys: true,
    });
}
/** 목록에서 고른 정규식: 정규식 창에서 열 수 있으면 열고, 없으면 그 답에 대 본 목록에서 찾아 내용을 보여 준다 */
function pickScript(id, chip, scriptId) {
    if (openInEditor(scriptId)) return;
    const script = scriptId ? scriptsOf(id).find(s => s?.id === scriptId) : null;
    if (script) showScript(id, chip, script);
    else toastr.info('지금 프리셋의 정규식이 아니라서 여기서 열 수 없어요. 그 프리셋으로 바꾸면 정규식 창에 보여요.');
}

// 목록: '들어간 월드인포'와 같은 작은 목록(lib/chip-pop.js, 같은 모양 규칙을 쓴다)
function showList(id, chip) {
    const list = usedIn(id);
    if (!list.length || !chip) return;
    const byKind = new Map();
    for (const it of list) { if (!byKind.has(it.k)) byKind.set(it.k, []); byKind.get(it.k).push(it); }
    pop.toggle(chip, {
        className: 'etk-wif-pop etk-rxu-pop',
        html: [...byKind].map(([kind, items]) => `<div class="etk-wif-book">${esc(kind)}</div>`
            + items.map(it => `<div class="etk-wif-item interactable" tabindex="0" title="정규식 창에서 열기" data-i="${esc(it.i)}"><span class="etk-rxu-dot${it.p ? ' etk-send' : ''}"></span><span class="etk-rxu-name">${esc(it.n)}</span></div>`).join('')).join('')
            // 점 색은 월드인포 목록(초록 · 파랑)과 다른 색을 쓴다: 같은 색인데 뜻이 달라 헷갈렸다
            + (list.some(x => x.p) ? '<small class="etk-wif-note">회색 점은 AI에게 보낼 때만 쓰는 정규식이에요.</small>' : ''),
        pick: (it) => pickScript(id, chip, it.dataset.i),
        keys: true,
    });
}

function onChatClick(e) {
    const chip = e.target.closest?.('.etk-rxu-chip');
    if (!chip) return;
    e.preventDefault(); e.stopPropagation();
    showList(Number(chip.closest('.mes')?.getAttribute('mesid')), chip);
}
function onChatKey(e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const chip = e.target.closest?.('.etk-rxu-chip');
    if (!chip) return;
    // 직접 처리한 키는 위로 안 올려 보냄: 실리태번(keyboard.js handleGlobalKeyDown)도 .interactable 에서 Enter 를 클릭으로 바꿔 한 번 더 눌렀음(열자마자 닫힘)
    e.preventDefault(); e.stopPropagation();
    showList(Number(chip.closest('.mes')?.getAttribute('mesid')), chip);
}

let running = false, hooked = false, releaseChips = null;
export function start(a) {
    api = a;
    running = true;
    releaseChips ??= useChips();
    // 다른 프리셋의 정규식 표(이름을 적는 데 쓴다)가 오면 묶음 이름이 달라질 수 있어 다시 그린다
    loadPresetRegex();
    if (!hooked) { hooked = true; onPresetRegexLoaded(() => { if (!running) return; presetIds = null; cache.clear(); setTimeout(paintAll, 0); }); }   // 껐다 켜도 한 번만 건다
    const ev = events = eventGroup(ctx());
    const onRendered = (id) => { const el = document.querySelector(`#chat > .mes[mesid="${id}"]`); if (el) paintSoon([el]); };
    ev.on('CHARACTER_MESSAGE_RENDERED', onRendered);
    ev.on('MESSAGE_SWIPED', onRendered);
    ev.on('MESSAGE_UPDATED', onRendered);
    // 받을 때 글 자체를 바꿔 저장하는 정규식: 생성을 시작한 뒤부터 답이 붙을 때까지 걸려서 글을 바꾼 것을 그 답에 적는다
    hookEngine();
    ev.on('GENERATION_STARTED', (type, _o, dryRun) => { if (dryRun) return; genQuiet = type === 'quiet' || type === 'impersonate'; if (!genQuiet) genAt = Date.now(); });
    ev.on('GENERATION_ENDED', () => { genQuiet = false; });
    ev.on('GENERATION_STOPPED', () => { genQuiet = false; });
    ev.on('MESSAGE_RECEIVED', (id, type) => {
        if (genQuiet) return;
        const now = Date.now(), since = genAt && now - genAt < 30 * 60000 ? genAt : now - 3000;   // 생성 없이 붙는 답(그리팅 등)은 방금 걸린 것만
        genAt = 0;
        try { record(id, takeRuns(since, id), type === 'continue'); } catch (e) { console.warn('[Breeze] 사용된 정규식 적기', e); }
        onRendered(id);
        checkRival(id);
    });
    ev.on('APP_READY', () => setTimeout(findOuter, 0));
    // 수정을 끝낼 때 걸리는 것(수정에도 실행)은 앞서 적은 것에 더한다
    ev.on('MESSAGE_EDITED', (id) => { try { const add = takeRuns(Date.now() - 3000, id); if (add.length) record(id, add, true); } catch { /* 적지 못하면 그대로 */ } onRendered(id); });
    ev.on('CHAT_CHANGED', () => { pop.close(); cache.clear(); setTimeout(paintAll, 0); });
    // 프리셋을 바꾸면 켜진 정규식이 달라진다
    ev.on('PRESET_CHANGED', () => setTimeout(paintAll, 0));
    ev.on('OAI_PRESET_CHANGED_AFTER', () => setTimeout(paintAll, 0));
    const chat = document.getElementById('chat');
    chat?.addEventListener('click', onChatClick, true);
    chat?.addEventListener('keydown', onChatKey, true);
    // 옛 메시지를 더 불러오면(위로 스크롤) 새로 붙은 메시지에도
    // 깊이 제한이 걸린 정규식이 있으면 답이 늘거나 줄 때 다른 답들도 다시 본다(깊이가 바뀐다. 바뀐 것이 없는 답은 paint 가 그대로 둔다)
    observer = new MutationObserver(ms => { const added = []; let gone = false; for (const m of ms) { m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.classList.contains('mes')) added.push(n); }); if (m.removedNodes.length) gone = true; } if (depthLimited && (added.length || gone)) paintAll(); else if (added.length) paintSoon(added); });
    if (chat) observer.observe(chat, { childList: true });
    paintAll();
}

export function stop() {
    running = false;
    events?.off(); events = null;
    observer?.disconnect(); observer = null;
    const chat = document.getElementById('chat');
    chat?.removeEventListener('click', onChatClick, true);
    chat?.removeEventListener('keydown', onChatKey, true);
    queue = []; working = false;
    document.querySelectorAll('.etk-rxu-chip').forEach(x => x.remove());
    pop.close();
    releaseChips?.(); releaseChips = null;
    rivals = []; resting.reset();
    const all = unhookEngine();
    cache.clear(); compiled.clear();
    return all;
}
