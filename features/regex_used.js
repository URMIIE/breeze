// 답에 사용된 정규식을 채팅에서 바로 보기('들어간 월드인포'와 같은 자리 · 같은 모양).
// 어떤 정규식이 이 답에 걸렸는지 보려면 정규식 창에서 하나씩 대 봐야 했다 → 답마다 이름 줄(시각 옆)에 '정규식 n' 표시, 누르면 걸린 정규식 목록.
// 실리태번은 "이 정규식이 쓰였다"는 신호를 주지 않는다. 그래서 답의 원문에 켜져 있는 정규식(전역 · 캐릭터 · 프리셋)의 찾을 식을 하나씩 대 보고 맞은 것만 모은다.
//   - AI 답에 거는 정규식만(placement 2). 꺼 둔 것, 최소 · 최대 깊이 밖인 것은 세지 않는다.
//   - 실리태번처럼 차례대로 걸어 본다: 앞 정규식이 바꾼 글에 다음 정규식을 댄다(화면용과 보낼 때용은 따로).
//   - '메시지별 정규식 유지'가 켜져 있으면 그 답을 만든 때의 프리셋 정규식 목록으로 대 본다(그 기능이 내놓는 scriptsFor).
//   - 받은 글 자체를 바꿔 저장하는 정규식(화면 전용도 프롬프트 전용도 아닌 것)은 저장된 글에 다시 대도 안 맞는다. 그래서 실리태번이 답을 받아 그 정규식을 거는 순간을 지켜보고
//     (엔진의 RegexProvider.instance.get 이 내주는 정규식을 그런 정규식에 한해 지켜보는 복사본으로 바꿈), 글이 바뀐 것을 그 답에 적어 둔다(extra.breeze_rx, 스와이프 기록에도).
//     이 기능을 켠 뒤에 받은 답 · 수정한 답만 알 수 있다. 화면용 · 보낼 때용 정규식은 건드리지 않는다(그릴 때 느려지지 않게).
// 계산은 화면에 그려진 답만, 그 답의 글 · 정규식 목록이 바뀌었을 때만 다시 한다. 목록의 항목을 누르면 정규식 창의 그 정규식 편집 칸을 연다.
import { getRegexScripts, getScriptsByType, RegexProvider, runRegexScript, SCRIPT_TYPES, regex_placement, substitute_find_regex } from '../../../../extensions/regex/engine.js';
import { regexFromString } from '../../../../utils.js';
import { loadPresetRegex, onPresetRegexLoaded, presetRegexOf, wouldBlock } from '../lib/preset-regex.js';

const AI_OUTPUT = regex_placement?.AI_OUTPUT ?? 2;
const KINDS = [[SCRIPT_TYPES.GLOBAL, '전역'], [SCRIPT_TYPES.SCOPED, '캐릭터']];
const KEEP_MADE = 'preset-regex-keep';   // features/preset_look_keep.js synthetic 의 id

let api = null, offs = [], observer = null, pop = null;
const ctx = () => api.ctx();
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 찾을 식은 정규식마다 한 번만 만든다(같은 식을 답마다 다시 만들지 않게). 매크로가 든 식({{char}} 등)은 바꾼 글이 열쇠라 값이 바뀌면 새로 만든다
const compiled = new Map();
function finderOf(script) {
    let find = String(script?.findRegex ?? '');
    if (!find) return null;
    if (script.substituteRegex && script.substituteRegex !== substitute_find_regex?.NONE) { try { find = ctx().substituteParams(find); } catch { /* 매크로 그대로 */ } }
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
        const kept = globalThis[Symbol.for('preset-regex-keep')]?.scriptsFor?.(id);
        if (Array.isArray(kept)) return kept;
    } catch { /* 그 기능이 없거나 못 내놓으면 지금 것으로 */ }
    try { return getRegexScripts({ allowedOnly: true }) ?? []; } catch { return []; }
}

// 프리셋 정규식은 어느 프리셋 것인지 이름까지 적는다: '메시지별 정규식 유지'를 쓰면 한 답에 지금 프리셋이 아닌 프리셋(그 답을 만든 프리셋, 꾸밈을 빌려 온 프리셋)의 정규식이 걸린다
const nfc = (v) => String(v ?? '').normalize('NFC');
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
    try { const origin = globalThis[Symbol.for('preset-regex-keep')]?.originOf?.(id); if (origin) names.push(origin); } catch { /* 그 기능이 없으면 지금 프리셋부터 */ }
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
        case substitute_find_regex?.RAW ?? 1: return ctx().substituteParamsExtended(find);
        case substitute_find_regex?.ESCAPED ?? 2: return ctx().substituteParamsExtended(find, {}, sanitize);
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
let genAt = 0, genQuiet = false, origGet = null, wrapGet = null;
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
function hookEngine() {
    const inst = RegexProvider?.instance;
    if (!inst || typeof inst.get !== 'function') return;
    if (wrapGet) return;   // 이미 씌웠다(다른 확장이 그 위에 덧씌웠어도 우리 것은 그 안에 살아 있다)
    origGet = inst.get;
    wrapGet = function (str) {
        const re = origGet.call(this, str);
        try { return re && running && watched().has(str) ? probeOf(str, re) : re; } catch { return re; }
    };
    inst.get = wrapGet;
}
function unhookEngine() {
    const inst = RegexProvider?.instance;
    // 우리가 씌운 그대로일 때만 벗긴다(다른 확장이 그 위에 덧씌웠으면 그대로 두고, running 이 꺼져 있어 그냥 지나간다)
    if (inst && wrapGet && inst.get === wrapGet) { delete inst.get; if (inst.get !== origGet) inst.get = origGet; wrapGet = null; origGet = null; }
    probes.clear(); runs.clear(); watch = null;
}
/** since 뒤에 걸려서 글을 바꾼 '저장하는 정규식'들 */
function takeRuns(since, id) {
    const out = [];
    for (const [key, scripts] of watched()) {
        const run = runs.get(key);
        if (!run || !run.changed || run.at < since) continue;
        for (const script of scripts) out.push({ i: String(script.id ?? ''), n: String(script.scriptName || '(이름 없음)').normalize('NFC'), k: kindOf(script, id) });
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
    // 열쇠에 깊이 숫자를 넣지 않고 '깊이 안에 든 정규식 목록'을 넣는다: 새 답이 와서 깊이만 바뀐 답은 다시 계산하지 않는다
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
        if (onShow || onSend) list.push({ k: kindOf(script, id), n: String(script.scriptName || '(이름 없음)').normalize('NFC'), i: String(script.id ?? ''), p: !onShow });
    }
    const mine = (x) => x.i || x.n;
    const early = rec.filter(r => r && r.n && !list.some(x => mine(x) === mine(r))).map(r => ({ k: r.k || '프리셋', n: String(r.n), i: String(r.i || ''), p: false }));
    if (early.length) list.unshift(...early);   // 받을 때 먼저 걸린 것이라 앞에
    cache.set(id, { sig, list });
    return list;
}

function paint(mesEl) {
    const id = Number(mesEl?.getAttribute?.('mesid'));
    const old = mesEl.querySelector('.etk-rxu-chip');
    const list = Number.isInteger(id) ? usedIn(id) : [];
    if (old && list.length && old._list === list) return;   // 바뀐 것이 없으면 그대로 둔다(새 답이 올 때마다 다시 보는 답들)
    old?.remove();
    if (pop && mesEl.contains(pop.chip)) closeList();   // 스와이프 · 다시 그리면 그 답의 목록이 아니라서 닫음
    if (!list.length) return;
    const chip = document.createElement('span');
    chip.className = 'etk-rxu-chip interactable';
    chip.tabIndex = 0;
    chip._list = list;
    chip.textContent = `정규식 ${list.length}`;
    // '월드인포 n' 표시가 있으면 그 뒤에, 없으면 그 표시가 놓이는 자리(시각 뒤의 모델 아이콘 뒤)에
    const at = mesEl.querySelector('.ch_name .etk-wif-chip') || mesEl.querySelector('.ch_name .timestamp + .timestamp-icon') || mesEl.querySelector('.ch_name .timestamp') || mesEl.querySelector('.ch_name .name_text');
    at?.after(chip);
}
// 한꺼번에 다 계산하면 긴 채팅에서 멈춘다: 그려진 답을 아래(최근 답)부터 한가할 때 조금씩
let queue = [], working = false;
const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 50));
function work(deadline) {
    const until = Date.now() + 12;
    while (queue.length && (deadline?.timeRemaining?.() > 2 || Date.now() < until)) { const el = queue.pop(); try { if (el.isConnected) paint(el); } catch (e) { console.warn('[Breeze] 사용된 정규식 표시', e); } }   // 한 답에서 오류가 나도 나머지 답은 이어서 그린다(멈춘 채 남지 않게)
    if (queue.length) idle(work); else working = false;
}
function paintSoon(els) {
    queue.push(...els);
    if (!working) { working = true; idle(work); }
}
const paintAll = () => { queue = []; paintSoon([...document.querySelectorAll('#chat > .mes')]); };

// 목록: '들어간 월드인포'와 같은 작은 목록(같은 모양 규칙을 쓴다). 표시를 다시 누르거나 · 바깥을 누르거나 · Esc · 채팅을 굴리면 닫힘
function closeList() {
    if (!pop) return;
    pop.chip?.classList.remove('etk-on');
    pop.el.remove(); pop = null;
    document.removeEventListener('pointerdown', onOutside, true); document.removeEventListener('keydown', onEsc, true);
    document.getElementById('chat')?.removeEventListener('scroll', closeList);
}
const onOutside = (e) => { if (pop && !pop.el.contains(e.target) && e.target !== pop.chip) closeList(); };
const onEsc = (e) => { if (e.key === 'Escape' && pop) { e.stopPropagation(); closeList(); } };

/** 정규식 창의 그 정규식 편집 칸을 연다. 지금 목록에 없는 정규식(예전 프리셋 것)은 열 수 없다 */
function openInEditor(scriptId) {
    const row = scriptId ? document.getElementById(scriptId) : null;
    const button = row?.querySelector?.('.edit_existing_regex');
    if (button) { button.click(); return; }
    globalThis.toastr?.info?.('지금 프리셋의 정규식이 아니라서 여기서 열 수 없어요. 그 프리셋으로 바꾸면 정규식 창에 보여요.');
}

function showList(id, chip) {
    const list = usedIn(id);
    if (!list.length || !chip) return;
    const same = pop?.chip === chip;
    closeList();
    if (same) return;
    const byKind = new Map();
    for (const it of list) { if (!byKind.has(it.k)) byKind.set(it.k, []); byKind.get(it.k).push(it); }
    const el = document.createElement('div');
    el.className = 'etk-wif-pop etk-rxu-pop';
    el.innerHTML = [...byKind].map(([kind, items]) => `<div class="etk-wif-book">${esc(kind)}</div>`
        + items.map(it => `<div class="etk-wif-item interactable" tabindex="0" title="정규식 창에서 열기" data-i="${esc(it.i)}"><span class="etk-rxu-dot${it.p ? ' etk-send' : ''}"></span><span class="etk-rxu-name">${esc(it.n)}</span></div>`).join('')).join('')
        // 점 색은 월드인포 목록(초록 · 파랑)과 다른 색을 쓴다: 같은 색인데 뜻이 달라 헷갈렸다
        + (list.some(x => x.p) ? '<small class="etk-wif-note">회색 점은 AI에게 보낼 때만 쓰는 정규식이에요.</small>' : '');
    el.addEventListener('click', (e) => { const it = e.target.closest('.etk-wif-item'); if (it) { closeList(); openInEditor(it.dataset.i); } });
    el.addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; const it = e.target.closest('.etk-wif-item'); if (it) { e.preventDefault(); closeList(); openInEditor(it.dataset.i); } });
    // 테마 바탕색이 반투명이면 뒤 글이 비쳐서 같은 색을 불투명하게
    const v = getComputedStyle(document.documentElement).getPropertyValue('--SmartThemeBlurTintColor').trim().match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
    if (v) el.style.setProperty('--wif-bg', `rgb(${v[1]}, ${v[2]}, ${v[3]})`);
    document.body.append(el);
    pop = { el, chip };
    chip.classList.add('etk-on');
    // 자리: 오른쪽 → 왼쪽 → 아래 → 위(화면 안으로)
    const c = chip.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, gap = 8, m = 8;
    let x, y;
    if (innerWidth - c.right - gap >= w + m) { x = c.right + gap; y = c.top - 6; }
    else if (c.left - gap >= w + m) { x = c.left - gap - w; y = c.top - 6; }
    else { x = c.left; y = innerHeight - c.bottom - 6 >= h + m || c.top < h + 6 + m ? c.bottom + 6 : c.top - 6 - h; }
    el.style.left = `${Math.max(m, Math.min(x, innerWidth - w - m))}px`;
    el.style.top = `${Math.max(m, Math.min(y, innerHeight - h - m))}px`;
    document.addEventListener('pointerdown', onOutside, true); document.addEventListener('keydown', onEsc, true);
    document.getElementById('chat')?.addEventListener('scroll', closeList, { passive: true });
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
    e.preventDefault();
    showList(Number(chip.closest('.mes')?.getAttribute('mesid')), chip);
}

let running = false, hooked = false;
export function start(a) {
    api = a;
    running = true;
    // 다른 프리셋의 정규식 표(이름을 적는 데 쓴다)가 오면 묶음 이름이 달라질 수 있어 다시 그린다
    loadPresetRegex();
    if (!hooked) { hooked = true; onPresetRegexLoaded(() => { if (!running) return; presetIds = null; cache.clear(); setTimeout(paintAll, 0); }); }   // 껐다 켜도 한 번만 건다
    const { eventSource, eventTypes } = ctx();
    const onRendered = (id) => { const el = document.querySelector(`#chat > .mes[mesid="${id}"]`); if (el) paintSoon([el]); };
    const on = (n, fn) => { if (!n) return; eventSource.on(n, fn); offs.push(() => eventSource.removeListener(n, fn)); };
    on(eventTypes.CHARACTER_MESSAGE_RENDERED, onRendered);
    on(eventTypes.MESSAGE_SWIPED, onRendered);
    on(eventTypes.MESSAGE_UPDATED, onRendered);
    // 받을 때 글 자체를 바꿔 저장하는 정규식: 생성을 시작한 뒤부터 답이 붙을 때까지 걸려서 글을 바꾼 것을 그 답에 적는다
    hookEngine();
    on(eventTypes.GENERATION_STARTED, (type, _o, dryRun) => { if (dryRun) return; genQuiet = type === 'quiet' || type === 'impersonate'; if (!genQuiet) genAt = Date.now(); });
    on(eventTypes.GENERATION_ENDED, () => { genQuiet = false; });
    on(eventTypes.GENERATION_STOPPED, () => { genQuiet = false; });
    on(eventTypes.MESSAGE_RECEIVED, (id, type) => {
        if (genQuiet) return;
        const now = Date.now(), since = genAt && now - genAt < 30 * 60000 ? genAt : now - 3000;   // 생성 없이 붙는 답(그리팅 등)은 방금 걸린 것만
        genAt = 0;
        try { record(id, takeRuns(since, id), type === 'continue'); } catch (e) { console.warn('[Breeze] 사용된 정규식 적기', e); }
        onRendered(id);
    });
    // 수정을 끝낼 때 걸리는 것(수정에도 실행)은 앞서 적은 것에 더한다
    on(eventTypes.MESSAGE_EDITED, (id) => { try { const add = takeRuns(Date.now() - 3000, id); if (add.length) record(id, add, true); } catch { /* 적지 못하면 그대로 */ } onRendered(id); });
    on(eventTypes.CHAT_CHANGED, () => { closeList(); cache.clear(); setTimeout(paintAll, 0); });
    // 프리셋을 바꾸면 켜진 정규식이 달라진다
    on(eventTypes.PRESET_CHANGED, () => setTimeout(paintAll, 0));
    on(eventTypes.OAI_PRESET_CHANGED_AFTER, () => setTimeout(paintAll, 0));
    const chat = document.getElementById('chat');
    chat?.addEventListener('click', onChatClick, true);
    chat?.addEventListener('keydown', onChatKey, true);
    // 옛 메시지를 더 불러오면(위로 굴림) 새로 붙은 메시지에도
    // 깊이 제한이 걸린 정규식이 있으면 답이 늘거나 줄 때 다른 답들도 다시 본다(깊이가 바뀐다. 바뀐 것이 없는 답은 paint 가 그대로 둔다)
    observer = new MutationObserver(ms => { const added = []; let gone = false; for (const m of ms) { m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.classList.contains('mes')) added.push(n); }); if (m.removedNodes.length) gone = true; } if (depthLimited && (added.length || gone)) paintAll(); else if (added.length) paintSoon(added); });
    if (chat) observer.observe(chat, { childList: true });
    paintAll();
}

export function stop() {
    running = false;
    offs.forEach(f => f()); offs = [];
    observer?.disconnect(); observer = null;
    const chat = document.getElementById('chat');
    chat?.removeEventListener('click', onChatClick, true);
    chat?.removeEventListener('keydown', onChatKey, true);
    queue = []; working = false;
    document.querySelectorAll('.etk-rxu-chip').forEach(x => x.remove());
    closeList();
    unhookEngine();
    cache.clear(); compiled.clear();
}
