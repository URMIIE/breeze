// 그룹 편집 창(openGroupEditor): 그룹 나무 · 토글 목록 · 자동 그룹 · AI 다시 묶기를 한 창에서 고치고 저장
import { extension_settings } from '../../../../extensions.js';
import { saveSettingsDebounced } from '../../../../../script.js';
import { oai_settings, promptManager } from '../../../../openai.js';
import { POPUP_TYPE, callGenericPopup } from '../../../../popup.js';
import { popupDrag } from '../lib/sheet_drag.js';
import { koPrepare, koMatchPrepared } from '../lib/ko-match.js';
import { escapeHtml } from '../../../../utils.js';
import { getPresetManager } from '../../../../preset-manager.js';
import { tr, newId, presetKey, LOG, presetData, currentOrder, remapGroups, settings, makeTree, isCustomLayout, groupColor, hasEmo, splitName, ungroupNote, ungroupFrom, renderRemapStats, takeSnap, writeOrder, save, appHooks } from './core.js';
import { fitIntoGroups, findHeaders, planAutoGroups } from './auto-group.js';
import { activeSet, aiPickersHtml, MT_ENGINES, mtReady, aiTargetLabel, mtName, mtEngine, bindAiPickers, needsKo, translateNames, confirmAiSend, aiPlan } from './ai.js';

// 목록 다시 그리기 · 되돌리기 알림은 app.js 에 있다(app.js 가 이 파일을 부르므로 거꾸로 import 하지 않고 core 의 appHooks 로)
const apply = () => appHooks.apply();
const offerRestore = (snap, message) => appHooks.offerRestore(snap, message);

/** 이름 앞의 이모지 · 기호(국기 · 변형 선택자 · ZWJ 포함)와 그 뒤 공백을 뗌 — 다 떼면 비는 이름은 그대로 */
function plainName(name) {
    const out = String(name || '').replace(/^(?:[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}][\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]*)+\s*/u, '').trim();
    return out || String(name || '');
}

/**
 * 자동 그룹 계획(큰 그룹 → 작은 그룹, 최대 2단) → 편집기 초안 { groups, into }.
 * free 면 지금 그룹은 두고 그룹 없는 토글만 — 먼저 지금 그룹에 넣을 수 있는 것은 넣고(into: 토글 → 그룹 id) 남은 것만 새 그룹으로.
 * aiInto 가 있으면(AI 가 고른 기존 그룹) 그대로 씀
 */
function planToDraft(plan, mode, existing, nameOf, { order = [], dividers, aiInto = null } = {}) {
    let base = [], into = new Map();
    if (mode === 'free' && aiInto) {
        base = structuredClone(existing);
        const taken = new Set(base.flatMap(g => g.members));
        aiInto.forEach((gid, id) => { const g = base.find(x => x.id === gid); if (g && !taken.has(id)) { g.members.push(id); taken.add(id); into.set(id, { group: gid, why: 'ai' }); } });
        const at = new Map(order.map((e, i) => [e.identifier ?? e, i]));
        base.forEach(g => g.members.sort((x, y) => (at.get(x) ?? 1e9) - (at.get(y) ?? 1e9)));
    } else if (mode === 'free') ({ groups: base, into } = fitIntoGroups(order, existing, plan, nameOf, dividers));
    const taken = new Set(base.flatMap(g => g.members));
    const free = ids => ids.filter(id => !taken.has(id));
    const nameFor = (n, ids) => (n.name || '').trim() || String(nameOf(ids[1] ?? ids[0] ?? '') || '').trim() || tr`Group ${base.length + 1}`;
    // ‘그룹 없는 토글만’: 남은 토글이 1개뿐인 새 그룹 · 하위 그룹은 만들지 않음 (그 토글은 그룹 밖에 둠)
    const least = mode === 'free' ? 2 : 1;
    for (const n of plan) {
        const kidsIn = (n.children || []).map(c => ({ c, members: [...new Set(free(c.members))] })).filter(k => k.members.length >= least);
        const kidIds = new Set(kidsIn.flatMap(k => k.members));
        const topMembers = [...new Set(free(n.members))].filter(id => !kidIds.has(id));
        if (topMembers.length + kidIds.size < Math.max(least, 1)) continue;
        if (!topMembers.length && !kidsIn.length) continue;
        // ‘그룹 없는 토글만’에서 큰 그룹에 남은 게 거의 없고 하위가 하나뿐이면 2단으로 만들지 않고 한 그룹으로
        if (mode === 'free' && topMembers.length <= 1 && kidsIn.length === 1) {
            const ids = [...topMembers, ...kidsIn[0].members].sort((x, y) => order.findIndex(e => (e.identifier ?? e) === x) - order.findIndex(e => (e.identifier ?? e) === y));
            ids.forEach(id => taken.add(id));
            base.push({ id: newId(), name: nameFor(n, ids), members: ids, parent: null, collapsed: true, ...(n.exclusive ? { exclusive: true } : {}) });
            continue;
        }
        [...topMembers, ...kidIds].forEach(id => taken.add(id));
        const top = { id: newId(), name: '', members: topMembers, parent: null, collapsed: true, ...(n.exclusive ? { exclusive: true } : {}) };
        const kids = kidsIn.map(k => ({ id: newId(), name: activeSet()?.subEmoji ? nameFor(k.c, k.members) : plainName(nameFor(k.c, k.members)), members: k.members, parent: top.id, collapsed: true, ...(k.c.exclusive ? { exclusive: true } : {}) }));   // 2단계 폴더 이름엔 앞 이모지 없이(지시문 묶음이 남기라고 한 때 빼고)
        top.name = nameFor(n, top.members.length ? top.members : kids[0].members);
        base.push(top, ...kids);
    }
    return { groups: base, into };
}

/**
 * 그룹 편집기 (한 창): 왼쪽 그룹 목록(최대 2단 — 이름 고치기 · 하위 그룹 · 택1 · 지우기), 오른쪽 토글 목록(여러 개 골라 한 번에 넣기 · 빼기).
 * 그룹 만들기 · 그룹 편집 · 안에 새 그룹 · 자동으로 그룹 만들기가 모두 이 창을 씀. 저장(만들기)을 눌러야 반영, 반영 뒤 알림에서 되돌리기.
 */
/** 편집기 높이를 창 안에 들어오게 줄임 — 확인 · 취소 단추가 창 몸통(.popup-body, 테마가 넘치면 숨김으로 둠) · 창 · 화면 아래 끝 안에 있게 */
function fitEditorHeight(root) {
    const popup = root.closest('.popup');
    const body = popup?.querySelector('.popup-body');
    const controls = popup?.querySelector('.popup-controls');
    if (!popup || !controls) return;
    root.style.height = '';
    const bottomOf = (el) => { const cs = getComputedStyle(el); return el.getBoundingClientRect().bottom - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom); };
    for (let i = 0; i < 3; i++) {   // 줄이면 창도 같이 줄 수 있어 몇 번 다시 잼
        const limit = Math.min(bottomOf(popup), body ? bottomOf(body) : Infinity, window.innerHeight - 6);
        const over = controls.getBoundingClientRect().bottom - limit;
        if (over <= 0.5) break;
        root.style.height = Math.max(200, root.offsetHeight - over - 4) + 'px';
    }
}

// '이 그룹 편집' 창 크기 바꾸기(PC): 왼쪽 · 오른쪽 · 아래 가장자리와 아래 두 모서리를 끌어서, 크기는 브라우저에 기억(breeze 설정 창과 같은 방식).
//   실리태번 창은 화면 가운데에 놓이므로 가장자리를 끈 만큼 양쪽이 같이 늘어남 → 끈 거리의 두 배로 바꿔야 가장자리가 마우스를 따라옴.
//   좁은 화면(700px 아래)은 지금 그대로(크기 손잡이 없음, 기억한 크기도 안 씀)
const ED_SIZE_KEY = 'breeze.pg.editorSize';
const ED_MIN_W = 760, ED_MIN_H = 460;   // 이보다 좁으면 왼쪽 그룹 이름 칸이 버튼들에 밀려 안 보이고, 낮으면 아래 저장 버튼이 가려짐(640 폭에서 그룹 이름이 사라진 것을 그림으로 봄)
const edNarrow = () => matchMedia('(max-width: 700px)').matches;
const readEdSize = () => { try { return JSON.parse(localStorage.getItem(ED_SIZE_KEY) || 'null'); } catch { return null; } };
const writeEdSize = (size) => { try { localStorage.setItem(ED_SIZE_KEY, JSON.stringify(size)); } catch { /* 저장소가 막혀 있으면 이번만 */ } };
const edMax = () => ({ w: innerWidth - 32, h: innerHeight - 32 });   // 실리태번 창의 최대(화면 - 2em)와 같게
function applyEdSize(popup, size) {
    if (!size || edNarrow()) {
        ['width', 'max-width', 'height', 'max-height'].forEach(k => popup.style.removeProperty(k));
        popup.classList.remove('etk-pg-be-sized');
        return;
    }
    const m = edMax();
    const w = Math.max(Math.min(ED_MIN_W, m.w), Math.min(size.w, m.w));
    const h = Math.max(Math.min(ED_MIN_H, m.h), Math.min(size.h, m.h));
    // 이 창 폭은 CSS 가 !important 로 정해 둬서 같은 힘으로 덮음
    popup.style.setProperty('width', `${w}px`, 'important');
    popup.style.setProperty('max-width', 'none', 'important');
    popup.style.setProperty('height', `${h}px`, 'important');
    popup.style.setProperty('max-height', 'none', 'important');
    popup.classList.add('etk-pg-be-sized');
}
function wireEditorResize(root) {
    const popup = root.closest('.popup');
    if (!popup || popup.querySelector('.etk-pg-rz')) return;
    applyEdSize(popup, readEdSize());
    for (const edge of ['w', 'e', 's', 'sw', 'se']) {
        const grip = document.createElement('div');
        grip.className = `etk-pg-rz etk-pg-rz-${edge}`;
        if (edge === 'se') grip.title = tr`Drag to resize`;
        popup.append(grip);
        grip.addEventListener('pointerdown', ev => {
            if (ev.button !== 0 || edNarrow()) return;
            ev.preventDefault(); ev.stopPropagation();
            const r = popup.getBoundingClientRect(), x0 = ev.clientX, y0 = ev.clientY;
            // 가운데 놓인 쪽(가로 · 세로)은 두 배로
            const kx = Math.abs((r.left + r.right) / 2 - innerWidth / 2) < 4 ? 2 : 1;
            const ky = Math.abs((r.top + r.bottom) / 2 - innerHeight / 2) < 4 ? 2 : 1;
            grip.setPointerCapture?.(ev.pointerId);
            popup.classList.add('etk-pg-be-resizing');
            const move = e2 => {
                const dx = e2.clientX - x0, dy = e2.clientY - y0;
                const w = edge.includes('e') ? r.width + dx * kx : edge.includes('w') ? r.width - dx * kx : r.width;
                const h = edge.includes('s') ? r.height + dy * ky : r.height;
                applyEdSize(popup, { w, h });
            };
            const up = () => {
                grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
                popup.classList.remove('etk-pg-be-resizing');
                const b = popup.getBoundingClientRect();
                writeEdSize({ w: Math.round(b.width), h: Math.round(b.height) });
            };
            grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
        });
    }
}

// 토글 이름이 태번 헬퍼 스크립트 안의 사전으로 바뀌어 보이는지: 켜진 스크립트(전역 · 이 프리셋) 본문에 "원래 이름": 꼴이 있으면 그 스크립트 이름.
//   그런 사전은 스크립트 코드 속 글이고 그 스크립트를 만든 도구가 다시 넣을 때 통째로 새로 써서, 여기서 고치면 망가지거나 덮어써짐 → 고치지 않고 알려 줌
//   편집 창을 열 때 모든 줄을 한 번에 가려야 해서(연필을 흐리게 할지), 줄마다 스크립트 본문 전부(수 MB)를 훑지 않고
//   켜진 스크립트 본문을 한 번만 훑어 이 줄들의 "이름": 꼴이 있는지 모아 둠. 스크립트 본문 · 이름들이 그대로면 모은 것을 다시 씀
let scriptKeyCache = null;
// 본문의 ": 자리마다 앞쪽 따옴표까지를 후보로. 이름 안 따옴표는 \" 로 적히므로 \ 가 붙은 따옴표는 지나쳐 더 앞 것까지 보되,
//   가장 긴 이름보다 길어지면 멈춤(따옴표를 \" 로 적은 JSON 글이 통째로 든 스크립트에서 후보가 끝없이 길어져 창이 멈췄음)
function collectKeys(text, name, needles, maxLen, found) {
    for (let p = text.indexOf('":'); p !== -1; p = text.indexOf('":', p + 2)) {
        let q = text.lastIndexOf('"', p - 1);
        while (q !== -1 && p + 2 - q <= maxLen) {
            const key = text.slice(q, p + 2);
            if (needles.has(key) && !found.has(key)) found.set(key, name);
            if (text[q - 1] !== '\\') break;
            q = text.lastIndexOf('"', q - 1);
        }
    }
}
function scriptRenamer(names) {
    const th = extension_settings.tavern_helper?.script;
    if (!th) return () => null;
    const flat = (items, on) => (items || []).flatMap(x => x?.type === 'folder' ? flat(x.scripts, on && x.enabled !== false) : [{ name: x?.name, content: x?.content, on: on && x?.enabled !== false }]);
    const enabled = th.enabled || {};
    const pool = [];
    if (enabled.global !== false) pool.push(...flat(th.scripts, true));
    if ((enabled.presets || []).includes(presetKey())) pool.push(...flat(oai_settings.extensions?.tavern_helper?.scripts, true));
    const used = pool.filter(x => x.on && typeof x.content === 'string');
    const needleOf = raw => JSON.stringify(String(raw).trim()) + ':';
    const needles = new Set(names.filter(Boolean).map(needleOf));
    const sig = [...needles].join('\n');
    const same = scriptKeyCache && scriptKeyCache.sig === sig && scriptKeyCache.used.length === used.length
        && scriptKeyCache.used.every((x, i) => x.content === used[i].content && x.name === used[i].name);
    if (!same) {
        const found = new Map(), maxLen = Math.max(0, ...[...needles].map(x => x.length));
        for (const x of used) collectKeys(x.content, x.name, needles, maxLen, found);
        scriptKeyCache = { used, sig, found };
    }
    const { found } = scriptKeyCache;
    return raw => raw ? found.get(needleOf(raw)) ?? null : null;
}

// 실리태번 길(설정 저장)만으로는 프리셋 파일의 이름이 그대로라, 다른 프리셋을 골랐다 돌아오면 옛 이름으로 돌아감.
//   그룹을 프리셋 파일에 적을 때와 같은 길로 그 파일의 이 토글 이름 칸만 바꿈(저장 안 한 다른 프리셋 수정은 파일에 넣지 않음)
async function renameInPresetFile(id, name) {
    try {
        const pm = getPresetManager('openai'), preset = pm?.getCompletionPresetByName?.(presetKey());
        const entry = preset?.prompts?.find(x => x.identifier === id);
        if (!entry || entry.name === name) return;
        entry.name = name;
        await pm.savePreset(presetKey(), preset, { skipUpdate: true });
    } catch (err) {
        console.warn(LOG, 'rename in preset file failed', err);
    }
}

// 창 위로 터치 받기: 다른 스크립트가 문서(document)에 capture 로 건 처리기는 창 안 터치도 먼저 받음.
//   떠 있는 버튼을 좌표로만 가리는 처리기가 창 뒤 자기 자리의 touchstart 를 preventDefault 해서, 그 자리에 놓인 창 버튼이 눌리지 않았고(클릭이 안 생김)
//   창 뒤에서 그 버튼의 메뉴가 열렸음. → 창이 열린 동안, 창 안에서 시작한 누르기는 window(capture, 가장 먼저)에서
//   좌표를 화면 밖으로 가리고 preventDefault · 전파 멈추기를 빈 함수로 덮어 둠. 창 요소(dialog)의 capture 에서 덮은 것을 지워
//   창 안 우리 처리기(끌어 고르기 · 순서 바꾸기 · 버튼)는 원래 값으로 받음. 창을 닫으면 풂
const SHIELD_START = ['pointerdown', 'touchstart', 'mousedown'];
const SHIELD_GUARD = ['touchend'];   // 끝 터치를 preventDefault 해도 클릭이 사라짐(좌표는 그대로 둠: 창 끌어 닫기가 끝 좌표를 씀)
const SHIELD_KEYS = ['preventDefault', 'stopPropagation', 'stopImmediatePropagation', 'clientX', 'clientY', 'pageX', 'pageY', 'screenX', 'screenY', 'x', 'y', 'offsetX', 'offsetY', 'touches', 'targetTouches', 'changedTouches'];
/**
 * 그룹 편집 창이 열린 동안 창 위를 덮는 다른 떠 있는 것(다른 스크립트가 맨 위 층에 띄운 버튼 · 창)을 잠깐 숨긴다. 창을 닫으면 되돌림.
 * 실리태번이 띄운 창(이 창에서 연 확인 창)과 알림은 그대로 둔다.
 */
const TOP_CHECK_MS = 500, TOP_FIRST_MS = 50;   // 덮는 것 찾기: 창이 열린 동안 0.5초마다, 처음은 창이 자리 잡은 직후
function keepDialogOnTop(root) {
    const hidden = new Map();
    const hide = el => { if (hidden.has(el)) return; hidden.set(el, [el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')]); el.style.setProperty('visibility', 'hidden', 'important'); };
    const check = () => {
        const dlg = root.closest('dialog') || root.closest('.popup');
        if (!dlg) return;
        const r = dlg.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const ours = el => dlg.contains(el) || !!el.closest('dialog.popup, .popup, #toast-container');
        const over = el => { const b = el.getBoundingClientRect(); return b.width && b.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top; };
        // 맨 위 층에 뜬 것(popover)은 창보다 나중에 뜨면 창을 덮는다
        let pops = [];
        try { pops = [...document.querySelectorAll(':popover-open')]; } catch { pops = []; }
        for (const el of pops) if (!ours(el) && over(el)) hide(el);
        // 그 밖에 창 자리에서 실제로 맨 위에 잡히는 것
        const xs = [r.left + 12, r.left + r.width / 2, r.right - 12], ys = [r.top + 12, r.top + r.height / 2, r.bottom - 12];
        for (const x of xs) for (const y of ys) {
            let el = document.elementFromPoint(x, y);
            if (!el || ours(el) || el === document.documentElement || el === document.body) continue;
            while (el.parentElement && el.parentElement !== document.body && !ours(el.parentElement)) el = el.parentElement;
            hide(el);
        }
    };
    const timer = setInterval(check, TOP_CHECK_MS);
    setTimeout(check, TOP_FIRST_MS);
    return () => { clearInterval(timer); for (const [el, [v, pri]] of hidden) { if (v) el.style.setProperty('visibility', v, pri); else el.style.removeProperty('visibility'); } hidden.clear(); };
}
function shieldDialogInput(root) {
    const dlg = root.closest('dialog');
    if (!dlg) return () => {};
    const noop = () => {};
    const far = -1e5;
    const farTouches = ev => [...(ev.changedTouches || [])].map(t => ({ identifier: t.identifier, target: t.target, clientX: far, clientY: far, pageX: far, pageY: far, screenX: far, screenY: far }));
    const hide = ev => {
        const def = (k, value) => Object.defineProperty(ev, k, { value, configurable: true });
        ['preventDefault', 'stopPropagation', 'stopImmediatePropagation'].forEach(k => def(k, noop));
        if (!SHIELD_START.includes(ev.type)) return;
        ['clientX', 'clientY', 'pageX', 'pageY', 'screenX', 'screenY', 'x', 'y', 'offsetX', 'offsetY'].forEach(k => { if (k in ev) def(k, far); });
        if ('touches' in ev) { const ts = farTouches(ev); def('touches', ts); def('targetTouches', ts); def('changedTouches', ts); }
    };
    const inside = ev => ev.target instanceof Node && ev.target !== dlg && dlg.contains(ev.target);
    const onWindow = ev => { if (inside(ev)) hide(ev); };
    const onDialog = ev => { SHIELD_KEYS.forEach(k => { if (Object.prototype.hasOwnProperty.call(ev, k)) delete ev[k]; }); };
    const types = [...SHIELD_START, ...SHIELD_GUARD];
    types.forEach(t => {
        window.addEventListener(t, onWindow, { capture: true, passive: true });   // 우리는 막지 않으므로 스크롤을 기다리게 하지 않게
        dlg.addEventListener(t, onDialog, { capture: true, passive: true });
    });
    let on = true;
    const off = () => {
        if (!on) return;
        on = false;
        types.forEach(t => {
            window.removeEventListener(t, onWindow, { capture: true });
            dlg.removeEventListener(t, onDialog, { capture: true });
        });
    };
    dlg.addEventListener('close', off, { once: true });
    return off;
}

/** 그룹 편집 창의 뼈대: 제목, 설명, 가져오기 · 자동 · 번역 줄, 탭, 그룹 칸, 토글 칸 */
function editorShellHtml({ imp, auto, scopeId, scoped, impOptions }) {
    const e = escapeHtml;
    return `
        <h3 class="etk-pg-ed-title">${e(imp ? (imp.length === 1 && imp[0].key === '\u0000box' ? tr`Bring groups from 柏宝箱 (BaiBai Box)` : imp.length === 1 && imp[0].bundled ? tr`Use ready-made groups` : tr`Bring groups from another preset`) : auto ? tr`Auto-group` : scopeId ? tr`Edit this group` : tr`Edit groups`)}</h3>
        <button type="button" class="etk-pg-tb etk-pg-be-about" aria-expanded="false"><span>${e(tr`About`)}</span><i class="fa-solid fa-chevron-down"></i></button>
        ${scoped ? `<nav class="etk-pg-be-crumbs" aria-label="${e(tr`Group to edit`)}"></nav>` : ''}
        <div class="etk-pg-ed-summary"></div>
        ${imp ? `${imp.length > 1 ? `<select class="text_pole etk-pg-imp-from" aria-label="${e(tr`Bring from`)}">${impOptions()}</select>` : ''}
        <div class="etk-pg-imp-stats"></div>` : ''}
        ${auto ? `<div class="etk-pg-auto-ai"><button type="button" class="menu_button etk-pg-auto-ai-run"><i class="fa-solid fa-wand-magic-sparkles"></i><span>${e(tr`Regroup with AI`)}</span></button><small class="etk-pg-auto-ai-note">${e(tr`Sends only the toggle names (not their text) once to the chosen connection.`)}</small>${aiPickersHtml()}</div>
        <div class="etk-pg-ed-filter etk-pg-be-mode" role="radiogroup">
            <button type="button" class="etk-pg-ed-chip" data-m="free" role="radio">${e(tr`Only toggles not in a group`)}</button>
            <button type="button" class="etk-pg-ed-chip" data-m="all" role="radio">${e(tr`Regroup everything`)}</button>
        </div>` : ''}
        <div class="etk-pg-be-trans" hidden><button type="button" class="etk-pg-be-trans-run"><i class="fa-solid fa-language"></i><span>${e(tr`Group names in Korean`)}</span></button><div class="etk-pg-be-trans-how" role="radiogroup" aria-label="${e(tr`How to translate`)}"><button type="button" class="etk-pg-ed-chip" role="radio" data-how="machine">${e(tr`Machine translation`)}</button><button type="button" class="etk-pg-ed-chip" role="radio" data-how="ai">${e(tr`AI`)}</button></div><small class="etk-pg-be-trans-note"></small><div class="etk-pg-be-trans-eng" role="radiogroup" aria-label="${e(tr`Translator`)}" hidden>${MT_ENGINES.filter(([id]) => ['google', 'bing', 'yandex', 'deepl'].includes(id) || mtReady().some(x => x[0] === id)).map(([id, name]) => { const ok = mtReady().some(x => x[0] === id); return `<button type="button" class="etk-pg-ed-chip${ok ? '' : ' etk-pg-mt-off'}" role="radio" data-eng="${e(id)}"${ok ? '' : ` title="${e(tr`Add your ${name} key in SillyTavern's Translate extension to use it.`)}"`}>${e(name)}</button>`; }).join('')}</div><div class="etk-pg-be-trans-conn" hidden>${aiPickersHtml()}</div></div>
        <div class="etk-pg-be-tabs" role="tablist">
            <button type="button" class="etk-pg-be-tab" role="tab" data-tab="groups" aria-selected="true">${e(tr`Groups`)}</button>
            <button type="button" class="etk-pg-be-tab" role="tab" data-tab="items" aria-selected="false">${e(tr`Toggles`)}</button>
        </div>
        <div class="etk-pg-be-panes">
            <section class="etk-pg-be-groups">
                <div class="etk-pg-be-head"><b>${e(tr`Groups`)}</b><button type="button" class="etk-pg-tb etk-pg-be-add"><i class="fa-solid fa-plus"></i> ${e(tr`New group`)}</button></div>
                <ul class="etk-pg-be-tree" role="listbox" aria-label="${e(tr`Groups`)}"></ul>
            </section>
            <section class="etk-pg-be-items">
                <div class="etk-pg-ed-bar">
                    <label class="etk-pg-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="${e(tr`Search name, text, group`)}" aria-label="${e(tr`Search toggles`)}"></label>
                </div>
                <div class="etk-pg-ed-filter etk-pg-be-filter" role="radiogroup">
                    <button type="button" class="etk-pg-ed-chip" data-f="all" role="radio">${e(tr`All`)}</button>
                    <button type="button" class="etk-pg-ed-chip" data-f="mine" role="radio">${e(tr`Picked group`)}</button>
                    <button type="button" class="etk-pg-ed-chip" data-f="free" role="radio">${e(tr`Not in a group`)}</button>
                    ${auto ? `<button type="button" class="etk-pg-ed-chip" data-f="changed" role="radio">${e(tr`Changed this time`)}</button>` : ''}
                </div>
                <div class="etk-pg-be-actions">
                    <span class="etk-pg-be-hint">${e(matchMedia('(pointer: coarse)').matches ? tr`Pick many: long-press, then drag` : tr`Pick many: drag up or down · Shift+click for a range · Drag onto a group on the left to move`)}</span>
                    <span class="etk-pg-be-hint-m">${e(tr`Long-press and drag to pick many.`)}</span>
                    <span class="etk-pg-ed-count"></span>
                    <button type="button" class="menu_button etk-pg-be-pick" aria-expanded="false">${e(tr`Put in a group`)}</button>
                    <button type="button" class="menu_button etk-pg-be-put"></button>
                    <button type="button" class="menu_button etk-pg-be-out">${e(tr`Remove from group`)}</button>
                    <button type="button" class="etk-pg-tb etk-pg-be-clear">${e(tr`Clear`)}</button>
                </div>
                <div class="etk-pg-be-picker" hidden>
                    <div class="etk-pg-be-picker-head"><span>${e(tr`Pick a group to put them in`)}</span><button type="button" class="etk-pg-tb etk-pg-be-picker-close">${e(tr`Close`)}</button></div>
                    <ul class="etk-pg-be-picker-list" role="listbox" aria-label="${e(tr`Groups`)}"></ul>
                </div>
                <div class="etk-pg-be-griphint" hidden><i class="fa-solid fa-grip-lines"></i><span class="etk-pg-be-pc-only">${e(tr`Drag to change the order inside this group (for toggles in a sub-group, pick that group on the left)`)}</span><span class="etk-pg-be-m-only">${e(tr`Drag to change the order inside this group (for toggles in a sub-group, pick that group in the Groups tab)`)}</span></div>
                <ul class="etk-pg-ed-list" role="listbox" aria-multiselectable="true"></ul>
            </section>
        </div>`;
}

export async function openGroupEditor({ focusId = null, addNew = false, newParent = null, auto = false, sources = null, scopeId = null } = {}) {
    const pm = promptManager;
    if (!pm?.activeCharacter) return;
    const data = presetData();
    const rawOrder = currentOrder();
    const getPrompt = id => pm.getPromptById(id);
    const hdr = findHeaders(rawOrder, getPrompt);
    const order = rawOrder.filter(x => getPrompt(x.identifier)).map((x, i) => ({ id: x.identifier, pos: i + 1, name: String(getPrompt(x.identifier)?.name ?? x.identifier), on: !!x.enabled, divider: hdr.has(x.identifier) }));
    const at = new Map(order.map((x, i) => [x.id, i]));
    const nameOf = id => order[at.get(id)]?.name ?? id;
    const e = escapeHtml;

    let plan = auto ? planAutoGroups(rawOrder, getPrompt) : [];
    let mode = data.groups.length ? 'free' : 'all';
    // 가져오기: 고른 곳의 그룹을 이 프리셋에 맞춘 결과로 시작 — 어떻게 맞췄는지 토글마다 표시
    const imp = sources?.length ? sources : null;
    let impSrc = imp?.[0], impRes = null;
    // 기본 제공 그룹을 맨 위에, 같은 프리셋의 다른 버전(이름에서 버전 숫자만 다름)을 그다음에 따로 묶음
    const impOptions = () => {
        const opt = x => `<option value="${imp.indexOf(x)}">${e(x.label)}</option>`;
        const parts = [
            [tr`Ready-made`, imp.filter(x => x.bundled)],
            [tr`Other versions of this preset`, imp.filter(x => !x.bundled && x.near)],
            [tr`Other presets`, imp.filter(x => !x.bundled && !x.near)],
        ].filter(([, xs]) => xs.length);
        if (parts.length < 2) return imp.map(opt).join('');
        const head = t => `<option disabled>── ${e(t)} ──</option>`;   // optgroup 은 브라우저마다 글꼴이 달라서 보통 줄로
        return parts.map(([t, xs]) => head(t) + xs.map(opt).join('')).join('');
    };
    const runImport = () => { const s = impSrc.load(); impRes = remapGroups(s.groups, s.names); return impRes.groups; };
    // 자동 그룹 초안: ‘그룹 없는 토글만’이면 남은 토글을 먼저 기존 그룹에 (fitInto: 토글 → { group, why })
    const liveOrder = rawOrder.filter(x => getPrompt(x.identifier));
    let fitInto = new Map();
    const autoDraft = () => { const r = planToDraft(plan, mode, data.groups, nameOf, { order: liveOrder, dividers: new Set(hdr.keys()), aiInto: plan.into || null }); fitInto = r.into; return r.groups; };
    let draft = imp ? runImport() : auto ? autoDraft() : structuredClone(data.groups);
    // 이번에 바뀐 것 표시용: 원래 어느 그룹에 있었는지
    const origOf = new Map();
    data.groups.forEach(g => g.members.forEach(id => { if (!origOf.has(id)) origOf.set(id, g.id); }));
    const isOld = g => data.groups.some(x => x.id === g.id);
    // (‘전부 새로’에선 모두 새 것이라 표시하지 않음 — ‘그룹 없는 토글만’일 때만)
    const movedHere = id => auto && mode === 'free' && (groupOf(id)?.id ?? null) !== (origOf.get(id) ?? null) && !!groupOf(id);
    let sel = focusId;   // 고른 그룹 (토글을 넣을 곳)
    const addGroup = parent => { const g = { id: newId(), name: '', members: [], parent, collapsed: false }; draft.push(g); sel = g.id; return g; };
    if (addNew) addGroup(newParent);
    const selected = new Set();   // 고른 토글
    const custom = new Set();   // 안에서 순서를 직접 바꾼 그룹 id

    const root = document.createElement('div');
    const scoped = !!scopeId;   // '이 그룹 편집'으로 열었는지 (창 모양 · 크기 기억). 다루는 범위(scopeId)는 창 안에서 위 · 아래 그룹으로 바꿀 수 있음
    const scopeStart = scopeId;
    root.className = 'etk-pg-editor etk-pg-be' + (scopeId ? ' etk-pg-be-scope' : '');
    root.innerHTML = editorShellHtml({ imp, auto, scopeId, scoped, impOptions });
    const treeEl = root.querySelector('.etk-pg-be-tree'), list = root.querySelector('.etk-pg-ed-list');
    const crumbs = root.querySelector('.etk-pg-be-crumbs');
    const count = root.querySelector('.etk-pg-ed-count'), putBtn = root.querySelector('.etk-pg-be-put'), outBtn = root.querySelector('.etk-pg-be-out');
    const summary = root.querySelector('.etk-pg-ed-summary');
    // 휴대폰(600px 아래): 위 설명 글이 세 줄을 차지해 목록이 거의 안 보였음 → '설명' 버튼으로 그 자리에서 펼치고 접음(PC 는 늘 보임, 버튼 숨김)
    const aboutBtn = root.querySelector('.etk-pg-be-about');
    aboutBtn.addEventListener('click', () => {
        const open = aboutBtn.getAttribute('aria-expanded') !== 'true';
        aboutBtn.setAttribute('aria-expanded', String(open));
        root.classList.toggle('etk-pg-be-about-open', open);
    });
    // 휴대폰: 그룹 목록과 토글 목록이 위아래로 쌓여 둘 다 몇 줄만 보였음 → 탭으로 나눠 하나씩 창 높이를 다 씀.
    //   탭을 바꿀 땐 목록을 다시 그리지 않고 어느 쪽을 보일지만 바꿈(CSS 가 data-tab 으로 숨김). PC 는 탭을 숨기고 둘 다 보임
    const showTab = name => {
        root.dataset.tab = name;
        root.querySelectorAll('.etk-pg-be-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    };
    root.querySelectorAll('.etk-pg-be-tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
    showTab('groups');
    // 한자 · 가나 그룹 이름 → 한국어 (다른 도구에서 가져온 그룹, 중국어 프리셋에서 자동으로 지은 이름 등)
    const transBox = root.querySelector('.etk-pg-be-trans');
    const transNote = transBox.querySelector('.etk-pg-be-trans-note');
    const transRun = transBox.querySelector('.etk-pg-be-trans-run');
    let transWay = settings().transHow === 'ai' ? 'ai' : 'machine';
    const origName = new Map();   // 번역 전 원래 이름 — 다시 번역할 땐 늘 원래 이름에서
    const paintTrans = () => {
        transBox.querySelectorAll('.etk-pg-be-trans-how .etk-pg-ed-chip').forEach(b => b.setAttribute('aria-checked', String(b.dataset.how === transWay)));
        transNote.textContent = transWay === 'ai' ? tr`Sends only the group names to ${aiTargetLabel()}.` : tr`Sends only the group names to ${mtName(mtEngine())}.`;
        transRun.querySelector('span').textContent = origName.size ? tr`Translate again` : tr`Group names in Korean`;
        transConn.hidden = transWay !== 'ai';
        transEng.hidden = transWay === 'ai';
        transEng.querySelectorAll('.etk-pg-ed-chip').forEach(b => b.setAttribute('aria-checked', String(b.dataset.eng === mtEngine())));
    };
    // 기계 번역기 고르기 (키 · 주소가 필요한 번역기는 실리태번에 저장돼 있을 때만 보임)
    const transEng = transBox.querySelector('.etk-pg-be-trans-eng');
    transEng.querySelectorAll('.etk-pg-ed-chip').forEach(b => b.addEventListener('click', () => {
        if (b.classList.contains('etk-pg-mt-off')) return void toastr.info(b.title, tr`Prompt Folders`);   // 키가 없는 번역기(DeepL 등): 넣는 곳 안내
        settings().transEngine = b.dataset.eng; saveSettingsDebounced(); paintTrans();
    }));
    // AI 연결: 지금 채팅 연결 · 연결 프로필 · 공급자 직접 (‘AI로 묶기 연결’과 같은 설정)
    const transConn = transBox.querySelector('.etk-pg-be-trans-conn');
    bindAiPickers(transConn);
    ['click', 'change'].forEach(t => transConn.addEventListener(t, () => setTimeout(paintTrans)));
    paintTrans();
    transBox.querySelectorAll('.etk-pg-be-trans-how .etk-pg-ed-chip').forEach(b => b.addEventListener('click', () => { transWay = b.dataset.how; settings().transHow = transWay; saveSettingsDebounced(); paintTrans(); }));
    // 한 번 번역한 뒤에도 남김 (다른 방법으로 다시 번역할 수 있게)
    function updateTrans() { transBox.hidden = !origName.size && !draft.some(g => needsKo(g.name)); }
    transRun.addEventListener('click', async () => {
        if (transRun.classList.contains('etk-pg-busy')) return;
        const todo = draft.filter(g => origName.has(g.id) || needsKo(g.name));
        if (!todo.length) return;
        todo.forEach(g => { if (!origName.has(g.id)) origName.set(g.id, g.name); });
        transRun.classList.add('etk-pg-busy');
        try {
            const out = await translateNames(todo.map(g => origName.get(g.id)), transWay);
            let n = 0;
            todo.forEach((g, i) => { const t = String(out[i] || '').trim(); if (t && t !== g.name) { g.name = t.slice(0, 80); n++; } });
            renderTree(); refreshTags(); refilter();
            toastr.success(tr`Translated ${n} group names.`, tr`Prompt Folders`);
        } catch (err) {
            toastr.error(`${tr`Group names in Korean`}: ${String(err?.message || err)}`, tr`Prompt Folders`);
        } finally { transRun.classList.remove('etk-pg-busy'); paintTrans(); }
    });
    // 휴대폰은 탭 화면이라 '왼쪽 · 오른쪽' 말이 맞지 않음 → 그런 글은 휴대폰용 글을 같이 넣고 CSS 가 화면 폭에 맞는 쪽만 보임
    const setSummary = (text, phone = null) => {
        if (!phone) { summary.textContent = text; return; }
        summary.innerHTML = `<span class="etk-pg-be-pc-only">${e(text)}</span><span class="etk-pg-be-m-only">${e(phone)}</span>`;
    };
    // 기존 그룹에 넣은 것 · 새 그룹 수 안내
    const intoNote = () => { const fresh = draft.filter(g => !isOld(g)).length; return tr`${fitInto.size} leftover toggles go into existing groups and ${fresh} new groups are made. Changes are marked New — pick "Changed this time" to see only them. Fix anything, then create.`; };
    const ungroupedCount = () => { const g = new Set(data.groups.flatMap(x => x.members)); return order.filter(x => !g.has(x.id)).length; };
    const noneLeft = () => auto && mode === 'free' && !ungroupedCount();
    setSummary(imp && impSrc.key === '\u0000box' ? tr`These are the groups the preset maker saved in this preset file with 柏宝箱 (BaiBai Box). Fix anything here, then bring. The current groups of this preset are replaced.` : imp ? tr`Toggles are matched by the same id first, then by the same name. A toggle new in this preset joins a group when the toggles before and after it are in that group. Fix anything here, then bring. The current groups of this preset are replaced.` : noneLeft() ? tr`Every toggle is already in a group, so there is nothing to group. Pick "Regroup everything" to start over.` : auto ? (mode === 'free' && fitInto.size ? intoNote() : plan.length ? tr`Grouped by divider toggles and similar names. Fix names, move toggles, then create.` : tr`Couldn't find anything to group automatically in this preset. Try regrouping with AI.`) : tr`Pick a group on the left, pick toggles on the right, then put them in. Up to two levels.`, imp || auto || noneLeft() ? null : tr`Make groups in the Groups tab, then check toggles in the Toggles tab and put them in with Put in a group. Use Sub-group under ⋯ to make a group inside a group.`);

    const tree = () => makeTree(draft);
    const groupOf = id => draft.find(g => g.members.includes(id)) || null;
    const depthOf = g => (tree().parentOf(g) ? 1 : 0);
    const firstAt = g => Math.min(1e9, ...tree().allItems(g).map(id => at.get(id) ?? 1e9));
    // 그룹 순서: 처음엔 그룹 안 토글의 실제 위치 순 — 끌거나 위아래 단추로 바꾸면 그때부터 draft 배열 순서를 따름
    let reordered = isCustomLayout();   // ‘내가 정한 순서’ 배치는 처음부터 배열 순서
    const bySpot = (a, b) => reordered ? draft.indexOf(a) - draft.indexOf(b) : (firstAt(a) - firstAt(b) || draft.indexOf(a) - draft.indexOf(b));
    const sibsOf = g => { const t = tree(), p = t.parentOf(g); return draft.filter(x => t.parentOf(x) === p).sort(bySpot); };
    // 처음 순서를 바꿀 때: 지금 보이는 차례대로 draft 를 다시 늘어놓음 (그 뒤로는 배열 순서 = 보이는 순서)
    const freeze = () => {
        if (reordered) return;
        const t = tree(), out = [];
        const walk = g => { out.push(g); t.childrenOf(g).sort(bySpot).forEach(walk); };
        draft.filter(g => !t.parentOf(g)).sort(bySpot).forEach(walk);
        draft.forEach(g => { if (!out.includes(g)) out.push(g); });
        draft = out;
        reordered = true;
    };
    // g 를 같은 단계의 ref 앞(또는 뒤)으로
    const placeGroup = (g, ref, after) => {
        if (!g || !ref || g === ref) return;
        freeze();
        draft = draft.filter(x => x !== g);
        const i = draft.indexOf(ref);
        draft.splice(after ? i + 1 : i, 0, g);
        renderTree();
    };
    const stepDraft = (g, dir) => {
        const sibs = sibsOf(g), i = sibs.indexOf(g), j = i + dir;
        if (j < 0 || j >= sibs.length) return void toastr.info(dir < 0 ? tr`Already at the top.` : tr`Already at the bottom.`, tr`Prompt Folders`);
        placeGroup(g, sibs[j], dir > 0);
    };
    const colorOf = g => { const t = tree(); return groupColor(g, t.indexOf(g), t); };

    // 제목 아래 그룹 길(전체 › 위 그룹 › … › 지금 그룹): 이름을 누르면 그 그룹을 다루는 범위로 그 자리에서 바뀜.
    //   하위 그룹에서 연 창에서 위 그룹을 손보려고 창을 닫고 다시 열어야 했음. 초안(draft)은 늘 프리셋의 그룹 전부라 범위는 보이는 것만 바꿈
    function renderCrumbs() {
        if (!crumbs) return;
        const t = tree();
        const end = draft.find(x => x.id === scopeStart) || draft.find(x => x.id === scopeId) || null;
        const steps = [{ id: '', name: tr`All groups` }, ...(end ? t.path(end).map(g => ({ id: g.id, name: g.name || tr`(no name)` })) : [])];
        const cur = steps.findIndex(x => x.id === (scopeId || ''));
        crumbs.innerHTML = `<span class="etk-pg-be-crumbs-lead">${e(tr`Click a name to edit that group:`)}</span>`
            + steps.map((x, i) => {
                const sep = i ? '<span class="etk-pg-be-crumb-sep">›</span>' : '';
                if (i === cur) return `${sep}<span class="etk-pg-be-crumb etk-pg-be-crumb-now" aria-current="true">${e(x.name)}</span>`;
                const up = i === cur - 1 ? '<i class="fa-solid fa-arrow-turn-up"></i>' : '';
                return `${sep}<button type="button" class="etk-pg-be-crumb" data-scope="${e(x.id)}">${up}${e(x.name)}</button>`;
            }).join('');
    }
    function setScope(id) {
        scopeId = id || null;
        const t = tree(), top = draft.find(x => x.id === scopeId);
        const picked = draft.find(x => x.id === sel);
        // 범위를 좁혀서 고른 그룹이 범위 밖이 되면 그 범위의 맨 위 그룹을 고름 (넓힐 땐 그대로)
        if (top && picked && !t.path(picked).includes(top)) sel = top.id;
        renderTree(); refreshTags(); refilter();
    }
    crumbs?.addEventListener('click', ev => {
        const b = ev.target.closest('button[data-scope]');
        if (b) setScope(b.dataset.scope);
    });
    // 휴대폰(600px 아래): 그룹 줄 끝 버튼 다섯 개가 이름 칸을 밀어 이름이 잘렸음 → 줄엔 ⋯ 하나만 두고, 누르면 그 줄 아래에 이름 있는 버튼 줄을 펼침.
    //   버튼은 줄 끝 버튼과 같은 data-act 라 아래 누르기 처리를 그대로 씀. PC 에선 ⋯ 과 펼친 줄을 CSS 로 숨김
    let openActs = null;
    const actsHtml = (g, scopeRoot, depth) => {
        const btn = (act, label, extra = '') => `<button type="button" class="etk-pg-be-act${act === 'excl' && g.exclusive ? ' on' : ''}" data-act="${act}"${extra}>${e(label)}</button>`;
        const move = scopeRoot && g === scopeRoot ? '' : btn('up', tr`Up`) + btn('down', tr`Down`);
        return `<li class="etk-pg-be-acts" data-for="${e(g.id)}" style="--etk-pg-depth:${depth}">${move}${btn('sub', tr`Sub-group`)}${btn('excl', tr`Pick 1`, ` aria-pressed="${!!g.exclusive}"`)}${btn('del', tr`Delete`)}</li>`;
    };
    function toggleActs(id) {
        treeEl.querySelector('.etk-pg-be-acts')?.remove();
        treeEl.querySelectorAll('.etk-pg-be-more[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
        openActs = openActs === id ? null : id;
        const g = openActs && draft.find(x => x.id === openActs);
        const li = g && treeEl.querySelector(`.etk-pg-be-g[data-g="${CSS.escape(g.id)}"]`);
        if (!li) { openActs = null; return; }
        li.insertAdjacentHTML('afterend', actsHtml(g, scopeId ? draft.find(x => x.id === scopeId) : null, li.style.getPropertyValue('--etk-pg-depth') || 0));
        li.querySelector('.etk-pg-be-more').setAttribute('aria-expanded', 'true');
    }
    // 그림 문자 칸: 같은 부모 아래 줄끼리, 하나라도 그림 문자로 시작할 때만. 한 그룹만 볼 때 그 그룹 줄은 혼자라 자기 이름만 봄
    function paintEmoCells() {
        const t = tree();
        treeEl.querySelectorAll('.etk-pg-be-g[data-g]:not(.etk-pg-be-none)').forEach(li => {
            const g = t.byId.get(li.dataset.g);
            if (!g) return;   // 푼 그룹의 줄이 다시 그리기 전에 남아 있을 때
            const parent = t.parentOf(g);
            const row = g.id === scopeId ? [g] : parent ? t.childrenOf(parent) : t.tops;
            li.classList.toggle('etk-pg-be-emo-on', hasEmo(row));
        });
    }
    function renderTree() {
        updateTrans();
        const t = tree();
        const scopeRoot = scopeId ? draft.find(x => x.id === scopeId) : null;
        const tops = scopeRoot ? [scopeRoot] : draft.filter(g => !t.parentOf(g)).sort(bySpot);
        // 직접 편집은 단계 제한 없음 — 깊이만큼 들여 씀
        const row = (g, depth) => {
            const n = t.allItems(g).length, top = !depth;
            return `<li class="etk-pg-be-g${sel === g.id ? ' etk-pg-be-sel' : ''}${top ? '' : ' etk-pg-be-sub'}" data-g="${e(g.id)}" role="option" aria-selected="${sel === g.id}" style="--etk-pg-color:${colorOf(g)};--etk-pg-depth:${depth}">
                <span class="etk-pg-be-grip" title="${e(tr`Drag to reorder`)}"><i class="fa-solid fa-grip-lines"></i></span>
                <span class="etk-pg-be-dot"></span>
                <span class="etk-pg-be-namebox"><span class="etk-pg-be-emo" aria-hidden="true">${e(splitName(g.name).emo)}</span><input type="text" class="text_pole etk-pg-be-name" value="${e(splitName(g.name).rest)}" placeholder="${e(tr`Group name`)}" aria-label="${e(tr`Group name`)}"></span>
                <span class="etk-pg-be-n">${auto && mode === 'free' ? (isOld(g) ? (() => { const k = g.members.filter(id => origOf.get(id) !== g.id).length; return k ? `<span class="etk-pg-new-badge" title="${e(tr`Toggles added to this group this time`)}">+${k}</span>` : ''; })() : `<span class="etk-pg-new-badge etk-pg-new-word" title="${e(tr`A group made this time`)}">${e(tr`New`)}</span>`) : ''}${n}</span>
                ${scopeRoot && g === scopeRoot ? '<span class="etk-pg-be-mv"></span>' : `<span class="etk-pg-be-mv"><button type="button" class="etk-pg-be-ic" data-act="up" title="${e(tr`Move group up`)}" aria-label="${e(tr`Move group up`)}"><i class="fa-solid fa-chevron-up"></i></button><button type="button" class="etk-pg-be-ic" data-act="down" title="${e(tr`Move group down`)}" aria-label="${e(tr`Move group down`)}"><i class="fa-solid fa-chevron-down"></i></button></span>`}
                <button type="button" class="etk-pg-be-ic" data-act="sub" title="${e(tr`New group inside`)}" aria-label="${e(tr`New group inside`)}"><i class="fa-solid fa-folder-plus"></i></button>
                <button type="button" class="etk-pg-be-ic${g.exclusive ? ' on' : ''}" data-act="excl" title="${e(tr`Only one on`)}" aria-pressed="${!!g.exclusive}" aria-label="${e(tr`Only one on`)}">${e(tr`Pick 1`)}</button>
                <button type="button" class="etk-pg-be-ic" data-act="del" title="${e(tr`Ungroup`)}" aria-label="${e(tr`Ungroup`)}"><i class="fa-solid fa-xmark"></i></button>
                <button type="button" class="etk-pg-be-ic etk-pg-be-more" data-act="more" aria-expanded="${openActs === g.id}" aria-label="${e(tr`More for this group`)}"><i class="fa-solid fa-ellipsis"></i></button>
            </li>${openActs === g.id ? actsHtml(g, scopeRoot, depth) : ''}`;
        };
        const free = order.filter(x => !groupOf(x.id)).length;
        const branch = (g, depth, seen = new Set()) => seen.has(g) ? '' : (seen.add(g), row(g, depth) + t.childrenOf(g).sort(bySpot).map(k => branch(k, depth + 1, seen)).join(''));
        treeEl.innerHTML = tops.map(g => branch(g, 0)).join('')
            + `<li class="etk-pg-be-g etk-pg-be-none${sel === '' ? ' etk-pg-be-sel' : ''}" data-g="" role="option" aria-selected="${sel === ''}"><span class="etk-pg-be-grip etk-pg-be-grip-none"></span><span class="etk-pg-be-dot"></span><span class="etk-pg-be-label">${e(tr`Not in a group`)}</span><span class="etk-pg-be-n">${free}</span></li>`;
        if (!draft.length) treeEl.insertAdjacentHTML('afterbegin', `<li class="etk-pg-be-empty">${e(tr`No groups yet. Add one with + New group.`)}</li>`);
        paintEmoCells();
        updateActions();
    }
    // 그룹 끌기: ☰ 손잡이를 잡고 같은 단계의 다른 그룹 위 · 아래로 (마우스 · 터치)
    let gDrag = null;
    treeEl.addEventListener('pointerdown', ev => {
        const grip = ev.target.closest('.etk-pg-be-grip'); if (!grip || grip.classList.contains('etk-pg-be-grip-none')) return;
        const li = grip.closest('[data-g]'); const g = draft.find(x => x.id === li?.dataset.g); if (!g) return;
        ev.preventDefault();
        grip.setPointerCapture?.(ev.pointerId);
        gDrag = { g, li, target: null, after: false };
        li.classList.add('etk-pg-be-dragging');
    });
    treeEl.addEventListener('pointermove', ev => {
        if (!gDrag) return;
        treeEl.querySelectorAll('.etk-pg-be-drop-before, .etk-pg-be-drop-after').forEach(x => x.classList.remove('etk-pg-be-drop-before', 'etk-pg-be-drop-after'));
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.etk-pg-be-g[data-g]');
        const sibs = sibsOf(gDrag.g);
        const t = over && draft.find(x => x.id === over.dataset.g);
        gDrag.target = t && t !== gDrag.g && sibs.includes(t) ? t : null;
        if (!gDrag.target) return;
        const r = over.getBoundingClientRect();
        gDrag.after = ev.clientY > r.top + r.height / 2;
        over.classList.add(gDrag.after ? 'etk-pg-be-drop-after' : 'etk-pg-be-drop-before');
    });
    const endGDrag = () => {
        if (!gDrag) return;
        const { g, target, after, li } = gDrag;
        gDrag = null;
        li.classList.remove('etk-pg-be-dragging');
        treeEl.querySelectorAll('.etk-pg-be-drop-before, .etk-pg-be-drop-after').forEach(x => x.classList.remove('etk-pg-be-drop-before', 'etk-pg-be-drop-after'));
        if (target) placeGroup(g, target, after);
    };
    treeEl.addEventListener('pointerup', endGDrag);
    treeEl.addEventListener('pointercancel', endGDrag);
    const focusName = id => setTimeout(() => treeEl.querySelector(`[data-g="${CSS.escape(id)}"] .etk-pg-be-name`)?.focus(), 30);
    // 그림 문자는 따로 그려 두고, 이름을 고치는 동안만 칸에 이름 전체(그림 문자 포함)를 넣음 → 그림 문자도 고칠 수 있게
    treeEl.addEventListener('focusin', ev => {
        const inp = ev.target.closest('.etk-pg-be-name'), box = inp?.parentElement;
        const g = inp && draft.find(x => x.id === inp.closest('[data-g]').dataset.g);
        if (!g || box.classList.contains('etk-pg-be-editing')) return;
        box.classList.add('etk-pg-be-editing');
        inp.value = g.name;
    });
    treeEl.addEventListener('focusout', ev => {
        const inp = ev.target.closest('.etk-pg-be-name'), box = inp?.parentElement;
        const g = inp && draft.find(x => x.id === inp.closest('[data-g]').dataset.g);
        if (!g || !box.classList.contains('etk-pg-be-editing')) return;
        box.classList.remove('etk-pg-be-editing');
        const { emo, rest } = splitName(g.name);
        box.querySelector('.etk-pg-be-emo').textContent = emo;
        inp.value = rest;
        paintEmoCells();
    });
    treeEl.addEventListener('input', ev => {
        const inp = ev.target.closest('.etk-pg-be-name'); if (!inp) return;
        const g = draft.find(x => x.id === inp.closest('[data-g]').dataset.g); if (g) { g.name = inp.value; refreshTags(); updateActions(); }
    });
    treeEl.addEventListener('click', ev => {
        if (ev.target.closest('.etk-pg-be-grip')) return;   // 손잡이는 끌기 전용
        const acts = ev.target.closest('.etk-pg-be-acts');   // 휴대폰 ⋯ 로 펼친 버튼 줄: 그 위 그룹 줄의 버튼과 같게 처리
        const li = acts || ev.target.closest('[data-g]'); if (!li) return;
        const g = draft.find(x => x.id === (acts ? acts.dataset.for : li.dataset.g));
        const act = ev.target.closest('[data-act]')?.dataset.act;
        if (act === 'more' && g) { toggleActs(g.id); return; }
        if ((act === 'up' || act === 'down') && g) { stepDraft(g, act === 'up' ? -1 : 1); return; }
        if (act === 'sub' && g) { const k = addGroup(g.id); if (selected.size) putInto(k); renderTree(); refilter(); focusName(k.id); return; }
        if (act === 'excl' && g) {   // 다시 그리지 않음(깜빡임 없게). 줄 끝 버튼과 펼친 줄 버튼을 같이
            g.exclusive = !g.exclusive;
            treeEl.querySelectorAll(`[data-g="${CSS.escape(g.id)}"] [data-act="excl"], [data-for="${CSS.escape(g.id)}"] [data-act="excl"]`).forEach(b => { b.classList.toggle('on', !!g.exclusive); b.setAttribute('aria-pressed', String(!!g.exclusive)); });
            return;
        }
        if (act === 'del' && g) {
            // 확인 · 취소 창을 띄운 뒤 풂 (마우스 · 터치 똑같이)
            (async () => {
                const ok = await callGenericPopup(`${escapeHtml(tr`Ungroup "${g.name || tr`(no name)`}"?`)}<br><small>${escapeHtml(ungroupNote(g, draft))}</small>`, POPUP_TYPE.CONFIRM);
                if (!ok) return;
                draft = ungroupFrom(draft, g);
                if (sel === g.id) sel = null;
                if (openActs === g.id) openActs = null;
                renderTree(); refreshTags(); refilter();
            })();
            return;
        }
        if (acts) return;
        // 고르기는 표시만 바꿈(목록을 다시 그리지 않아 깜빡이지 않음) — 이름 칸을 누르면 바로 편집, 고른 그룹을 한 번 더 누르면 풀림
        const next = ev.target.closest('.etk-pg-be-name') ? li.dataset.g : (sel === li.dataset.g ? null : li.dataset.g);
        if (next !== sel) {
            sel = next;
            treeEl.querySelectorAll('[data-g]').forEach(x => { const on = x.dataset.g === sel; x.classList.toggle('etk-pg-be-sel', on); x.setAttribute('aria-selected', String(on)); });
            updateActions();
            if (filter === 'mine') refilter();
        }
    });
    root.querySelector('.etk-pg-be-add').addEventListener('click', () => { const g = addGroup(scopeId && draft.some(x => x.id === scopeId) ? scopeId : null); if (selected.size) putInto(g); renderTree(); refilter(); focusName(g.id); });

    // 토글 이름 바꾸기: 줄을 누르는 건 고르기(체크)라 이름 바꾸기는 줄 끝 연필 버튼으로만.
    //   예전엔 한 줄만 체크하면 그 줄에 연필 · 못 고치는 까닭이 생겨, 고르기만 하려 해도 누를 때마다 떴음.
    //   화면 이름이 스크립트 안 사전에서 온 것 등 못 고치는 줄은 연필을 흐리게 두고, 누르면 까닭을 그 줄 아래에 펼침
    const scripted = scriptRenamer(order.map(it => getPrompt(it.id)?.name));
    const blockWhy = new Map();
    const renameBlock = id => {
        if (!blockWhy.has(id)) {
            const p = getPrompt(id), from = p && !p.marker ? scripted(p.name) : null;
            blockWhy.set(id, !p ? tr`This toggle is not in the preset.` : p.marker ? tr`This is a SillyTavern slot, so its name can't be changed.` : from ? tr`This name is shown by the "${from}" script. Its names are written inside the script's code, so they can't be changed here.` : '');
        }
        return blockWhy.get(id);
    };
    const renameButton = id => {
        const why = renameBlock(id);
        return `<button type="button" class="etk-pg-ed-rename${why ? ' etk-pg-ed-rename-off' : ''}" title="${e(why || tr`Rename toggle`)}" aria-label="${e(why || tr`Rename toggle`)}"${why ? ' aria-expanded="false"' : ''}><i class="fa-solid fa-pencil"></i></button>`;
    };
    // 토글 목록 — 고르기는 예전 편집 창과 같음 (누르기 · Shift 범위 · 끌어 칠하기 · 폰은 길게 누른 뒤 끌기)
    for (const it of order) {
        const li = document.createElement('li');
        li.className = 'etk-pg-ed-row' + (it.divider ? ' etk-pg-ed-div' : '') + (it.on ? '' : ' etk-pg-ed-off');
        li.dataset.id = it.id;
        li.setAttribute('role', 'option');
        li.innerHTML = `<span class="etk-pg-ed-grip" title="${e(tr`Drag to reorder`)}"><i class="fa-solid fa-grip-lines"></i></span><input type="checkbox" tabindex="-1"><span class="etk-pg-ed-pos">#${it.pos}</span><span class="etk-pg-ed-name-text">${e(it.name)}</span><small class="etk-pg-ed-from" hidden></small><span class="etk-pg-ed-how" hidden></span><span class="etk-pg-new-badge etk-pg-new-word etk-pg-ed-new" hidden>${e(tr`New`)}</span><span class="etk-pg-ed-tag"></span>${renameButton(it.id)}`;
        list.append(li);
    }
    const rows = [...list.children];
    const rowOf = new Map(rows.map(li => [li.dataset.id, li]));
    // 그룹 길: 한 덩이 글로 두면 줄 끝에서 잘려 정작 토글이 든 마지막 그룹 이름이 안 보였음 → 위 그룹들과 마지막 이름을 나눠, 좁으면 위 그룹들만 줄임
    const fillTag = (tag, names) => {
        const up = document.createElement('span'), end = document.createElement('span');
        up.className = 'etk-pg-ed-tag-up';
        up.textContent = names.length > 1 ? names.slice(0, -1).join(' › ') + ' › ' : '';   // 끝 띄움까지 글로 둬서 조각 사이가 모두 같은 띄움
        up.hidden = names.length < 2;
        end.className = 'etk-pg-ed-tag-last';
        end.textContent = names.at(-1);
        tag.replaceChildren(up, end);
        tag.title = names.join(' › ');
    };
    function refreshTags() {
        const t = tree();
        renderCrumbs();
        rows.forEach(li => {
            const g = groupOf(li.dataset.id), tag = li.querySelector('.etk-pg-ed-tag');
            tag.hidden = !g;
            if (g) { tag.style.setProperty('--etk-pg-color', colorOf(g)); fillTag(tag, t.path(g).map(y => y.name || tr`(no name)`)); }
            const how = g && impRes?.how[li.dataset.id], hw = li.querySelector('.etk-pg-ed-how');
            hw.hidden = !how;
            hw.textContent = how === 'name' ? tr`by name` : how === 'placed' ? tr`new toggle` : '';
            // 자동 그룹: 이번에 그룹이 바뀐 토글 — 기존 그룹에 들어감 / 새 그룹
            const nw = li.querySelector('.etk-pg-ed-new'), moved = movedHere(li.dataset.id);
            nw.hidden = !moved;
            if (moved) nw.title = isOld(g) ? tr`Goes into an existing group` : tr`Goes into a new group`;
            li.classList.toggle('etk-pg-ed-changed', moved);
        });
    }
    const setRow = (li, on) => {
        li.querySelector('input').checked = on;
        li.classList.toggle('etk-pg-ed-sel', on);
        li.setAttribute('aria-selected', String(on));
        if (on) selected.add(li.dataset.id); else selected.delete(li.dataset.id);
    };
    function updateActions() {
        const g = draft.find(x => x.id === sel);
        count.textContent = tr`${selected.size} selected`;
        putBtn.textContent = g ? tr`Put in "${g.name || tr`(no name)`}"` : tr`Pick a group on the left`;
        putBtn.disabled = !g || !selected.size;
        outBtn.disabled = !selected.size;
        root.querySelector('.etk-pg-be-actions').classList.toggle('etk-pg-be-idle', !selected.size);
        if (!selected.size && picker && !picker.hidden) showPicker(false);
    }
    // 못 고치는 줄의 흐린 연필: 까닭을 그 줄 아래에 펼치고 한 번 더 누르면 접음 (휴대폰엔 마우스 올리기가 없어 title 만으론 안 보임)
    function toggleWhy(li) {
        const btn = li.querySelector('.etk-pg-ed-rename'), from = li.querySelector('.etk-pg-ed-from');
        const open = from.hidden;
        from.textContent = open ? renameBlock(li.dataset.id) : '';
        from.hidden = !open;
        li.classList.toggle('etk-pg-ed-why', open);
        btn.setAttribute('aria-expanded', String(open));
    }
    // 실리태번이 프롬프트 편집 창에서 저장할 때와 같은 길: 이름을 바꾸고 목록을 다시 그린 뒤 저장 (그룹은 id 로 묶여 그대로)
    function startRename(li) {
        const id = li.dataset.id, p = getPrompt(id), nameEl = li.querySelector('.etk-pg-ed-name-text');
        if (!p || renameBlock(id) || li.querySelector('.etk-pg-ed-name-input')) return;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'text_pole etk-pg-ed-name-input';
        input.value = p.name ?? '';
        input.setAttribute('aria-label', tr`Rename toggle`);
        nameEl.hidden = true;
        nameEl.after(input);
        input.focus(); input.select();
        let done = false;
        const finish = keep => {
            if (done) return; done = true;
            const v = input.value.trim();
            input.remove(); nameEl.hidden = false;
            if (!keep || !v || v === p.name) return;
            p.name = v;
            nameEl.textContent = v;
            const it = order[at.get(id)]; if (it) it.name = v;
            promptManager.render();
            promptManager.saveServiceSettings();
            renameInPresetFile(id, v);
        };
        input.addEventListener('keydown', ev => {
            if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(ev.key === 'Enter'); }
        });
        input.addEventListener('blur', () => finish(true));
    }
    list.addEventListener('click', ev => {
        const b = ev.target.closest('.etk-pg-ed-rename'); if (!b) return;
        const li = b.closest('.etk-pg-ed-row');
        if (b.classList.contains('etk-pg-ed-rename-off')) toggleWhy(li); else startRename(li);
    });
    let last = null, paint = null, press = null;
    const changed = () => updateActions();
    const rangeTo = (idx, on) => { const [a, b] = [Math.min(last, idx), Math.max(last, idx)]; for (let i = a; i <= b; i++) if (!rows[i].hidden) setRow(rows[i], on); };
    // 손잡이로 끌어 그룹 안 순서 바꾸기 (마우스 · 터치 같음)
    let grab = null;
    list.addEventListener('pointerdown', ev => {
        const grip = ev.target.closest('.etk-pg-ed-grip'); if (!grip) return;
        const li = grip.closest('.etk-pg-ed-direct'); if (!li || !list.classList.contains('etk-pg-be-reorder')) return;
        ev.preventDefault(); ev.stopImmediatePropagation();
        grip.setPointerCapture?.(ev.pointerId);
        grab = { li, g: draft.find(x => x.id === sel) };
        li.classList.add('etk-pg-ed-grab');
    }, true);
    list.addEventListener('pointermove', ev => {
        if (!grab) return;
        ev.preventDefault();
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.etk-pg-ed-direct');
        if (!over || over === grab.li || !list.contains(over)) return;
        const r = over.getBoundingClientRect();
        over[ev.clientY < r.top + r.height / 2 ? 'before' : 'after'](grab.li);
    }, true);
    const drop = () => {
        if (!grab) return;
        const { li, g } = grab; grab = null;
        li.classList.remove('etk-pg-ed-grab');
        if (!g) return;
        const next = [...list.querySelectorAll('.etk-pg-ed-direct')].map(x => x.dataset.id).filter(id => g.members.includes(id));
        if (next.join() !== g.members.join()) { g.members = next; custom.add(g.id); }
    };
    list.addEventListener('pointerup', drop, true);
    list.addEventListener('pointercancel', drop, true);
    list.addEventListener('pointerdown', ev => {
        const li = ev.target.closest('.etk-pg-ed-row');
        if (!li || ev.button !== 0) return;
        if (ev.target.closest('.etk-pg-ed-rename, .etk-pg-ed-name-input')) return;   // 이름 바꾸기는 줄 고르기 · 끌기와 따로
        const idx = rows.indexOf(li);
        if (ev.pointerType !== 'mouse') {
            press = { li, idx, x: ev.clientX, y: ev.clientY, long: false };
            press.timer = setTimeout(() => { if (!press) return; press.long = true; paint = !selected.has(li.dataset.id); setRow(li, paint); last = idx; changed(); navigator.vibrate?.(12); }, 450);
            return;
        }
        ev.preventDefault();
        const before = new Set(selected), on = !selected.has(li.dataset.id);
        if (ev.shiftKey && last != null) rangeTo(idx, on); else { setRow(li, on); paint = on; startCarry(li, before, ev); }
        last = idx; changed();
    });
    // 끌어서 옮기기(마우스만): 줄을 누른 채 위아래로 끌면 지금처럼 여러 줄 체크, 왼쪽 그룹 목록 쪽으로 목록을 벗어나면 옮기기로 바뀜.
    //   누른 줄이 체크돼 있었으면 체크한 줄 전부, 아니면 누른 줄 하나만 옮김. 그룹 줄이 아닌 곳에 놓으면 체크 상태까지 누르기 전으로 되돌림
    //   (휴대폰은 좌우가 좁아 위아래 칠하기와 구분이 안 되므로 넣지 않음. 터치는 위의 길게 누르기 길로만 감)
    let carry = null;
    function startCarry(li, before, ev) {
        carry = { li, before, wasOn: before.has(li.dataset.id), moving: false, ids: [], target: null, ghost: null, x: ev.clientX, y: ev.clientY, raf: 0 };
        document.addEventListener('pointermove', carryMove);
        document.addEventListener('pointerup', carryEnd);
        document.addEventListener('pointercancel', carryCancel);
    }
    const leftList = (x, y) => treeEl.contains(document.elementFromPoint(x, y)) || x < list.getBoundingClientRect().left;
    function beginCarry() {
        paint = null;   // 옮기는 동안엔 줄 칠하기 멈춤
        const { before, wasOn, li } = carry;
        // 비스듬히 끌면 왼쪽 목록에 닿기 전에 지나간 줄이 칠해짐 → 그 줄들은 빼고, 누른 줄 하나(체크된 줄을 눌렀으면 누르기 전에 체크돼 있던 줄 전부)만
        const ids = wasOn ? [...before] : [li.dataset.id];
        carry.ids = ids.sort((p, q) => (at.get(p) ?? 1e9) - (at.get(q) ?? 1e9));
        rows.forEach(row => setRow(row, before.has(row.dataset.id)));
        changed();
        carry.ids.forEach(id => rowOf.get(id)?.classList.add('etk-pg-ed-carried'));
        carry.moving = true;
        root.classList.add('etk-pg-be-carrying');
        const ghost = document.createElement('div');
        ghost.className = 'etk-pg-be-ghost';
        ghost.style.left = '0px'; ghost.style.top = '0px';
        // 창 안쪽 칸은 넘친 것을 잘라서 그 밖(왼쪽 그룹 목록 바깥)에서는 표시가 잘렸음 → 창(dialog)에 바로 붙임
        (root.closest('.popup') || root).append(ghost);
        // 창에 transform 이 걸리면 fixed 기준이 화면이 아니라 창이 됨 → 0,0 에 놓아 본 자리만큼 빼서 마우스 옆에 맞춤
        const r0 = ghost.getBoundingClientRect();
        carry.ghost = { el: ghost, dx: r0.left, dy: r0.top };
        carry.label = ids.length === 1 ? nameOf(ids[0]) : tr`${ids.length} toggles`;
        carryScroll();
    }
    function carryMove(ev) {
        if (!carry) return;
        carry.x = ev.clientX; carry.y = ev.clientY;
        if (!carry.moving) { if (!leftList(ev.clientX, ev.clientY)) return; beginCarry(); }
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.etk-pg-be-g[data-g]');
        const target = over && treeEl.contains(over) ? over : null;
        if (target !== carry.target) { carry.target?.classList.remove('etk-pg-be-drop-in'); target?.classList.add('etk-pg-be-drop-in'); carry.target = target; }
        const g = target && draft.find(x => x.id === target.dataset.g);
        const where = !target ? '' : target.dataset.g === '' ? tr`Not in a group` : (g?.name || tr`(no name)`);
        const { el, dx, dy } = carry.ghost;
        el.textContent = where ? `${carry.label} → ${where}` : carry.label;
        el.style.left = `${ev.clientX + 14 - dx}px`;
        el.style.top = `${ev.clientY + 12 - dy}px`;
    }
    // 그룹이 많아 목록이 스크롤될 때: 위 · 아래 끝 가까이 끌고 있으면 그쪽으로 굴림
    function carryScroll() {
        if (!carry?.moving) return;
        const r = treeEl.getBoundingClientRect(), edge = 28;
        if (carry.x >= r.left && carry.x <= r.right) {
            if (carry.y < r.top + edge) treeEl.scrollTop -= 10;
            else if (carry.y > r.bottom - edge) treeEl.scrollTop += 10;
        }
        carry.raf = requestAnimationFrame(carryScroll);
    }
    function stopCarry() {
        document.removeEventListener('pointermove', carryMove);
        document.removeEventListener('pointerup', carryEnd);
        document.removeEventListener('pointercancel', carryCancel);
        if (!carry) return null;
        const done = carry; carry = null;
        cancelAnimationFrame(done.raf);
        done.target?.classList.remove('etk-pg-be-drop-in');
        done.ghost?.el.remove();
        rows.forEach(row => row.classList.remove('etk-pg-ed-carried'));
        root.classList.remove('etk-pg-be-carrying');
        return done;
    }
    function carryEnd() {
        const done = stopCarry();
        if (done?.moving && done.target) dropInto(done.target.dataset.g, done.ids);
    }
    function carryCancel() { stopCarry(); }
    // 끌어 놓은 토글을 그 그룹에 (그룹 없음이면 그룹에서 뺌). 체크는 옮긴 줄만 풂(체크 안 된 줄 하나를 옮겼으면 다른 체크는 그대로)
    function dropInto(gid, ids) {
        if (!ids.length) return;
        if (gid === '') draft.forEach(x => { x.members = x.members.filter(id => !ids.includes(id)); });
        else {
            const g = draft.find(x => x.id === gid);
            const todo = new Set(ids.filter(id => g && !g.members.includes(id)));
            if (!todo.size) return;
            putInto(g, todo);
        }
        ids.forEach(id => setRow(rowOf.get(id), false));
        last = null;
        renderTree(); refreshTags(); refilter();
    }
    list.addEventListener('touchmove', ev => {
        if (!press?.long || paint === null) return;
        ev.preventDefault();
        const t = ev.touches[0], li = document.elementFromPoint(t.clientX, t.clientY)?.closest?.('.etk-pg-ed-row');
        if (li && list.contains(li) && !li.hidden) { setRow(li, paint); changed(); }
    }, { passive: false });
    list.addEventListener('pointermove', ev => { if (press && !press.long && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 8) { clearTimeout(press.timer); press = null; } });
    list.addEventListener('pointerup', () => { if (!press) return; clearTimeout(press.timer); if (!press.long) { setRow(press.li, !selected.has(press.li.dataset.id)); last = press.idx; changed(); } press = null; });
    list.addEventListener('pointercancel', () => { if (press && !press.long) { clearTimeout(press.timer); press = null; } });
    list.addEventListener('touchend', () => { if (press?.long) { press = null; paint = null; } });
    list.addEventListener('contextmenu', ev => { if (ev.target.closest('.etk-pg-ed-row')) ev.preventDefault(); });
    list.addEventListener('pointerover', ev => { if (paint === null) return; const li = ev.target.closest('.etk-pg-ed-row'); if (li) { setRow(li, paint); changed(); } });
    const stopPaint = () => { paint = null; };
    document.addEventListener('pointerup', stopPaint);
    list.addEventListener('click', ev => ev.preventDefault());

    // 넣기 · 빼기: 고른 토글을 다른 그룹에서 빼고 고른 그룹에 (실제 순서대로)
    function putInto(g, pick = selected) {
        const ids = [...pick].sort((p, q) => (at.get(p) ?? 1e9) - (at.get(q) ?? 1e9));
        draft.forEach(x => { x.members = x.members.filter(id => !pick.has(id)); });
        // 순서를 직접 바꾼 그룹은 그 순서 뒤에 붙이고, 아니면 실제 순서대로
        g.members = custom.has(g.id) ? [...g.members, ...ids] : [...g.members, ...ids].sort((p, q) => (at.get(p) ?? 1e9) - (at.get(q) ?? 1e9));
    }
    const afterMove = () => { rows.forEach(li => setRow(li, false)); last = null; renderTree(); refreshTags(); refilter(); };
    putBtn.addEventListener('click', () => { const g = draft.find(x => x.id === sel); if (!g || !selected.size) return; putInto(g); afterMove(); });
    outBtn.addEventListener('click', () => { if (!selected.size) return; draft.forEach(x => { x.members = x.members.filter(id => !selected.has(id)); }); afterMove(); });
    root.querySelector('.etk-pg-be-clear').addEventListener('click', () => { rows.forEach(li => setRow(li, false)); changed(); });
    // 휴대폰: 넣을 그룹은 다른 탭(그룹)에 있어 '고른 그룹에 넣기'만으론 탭을 오가야 했음 → 체크한 뒤 '그룹에 넣기'를 누르면
    //   동작 줄 바로 위에 그룹 목록을 펼쳐 거기서 고름. 맨 아래 '그룹 만들기'는 위 '+ 그룹 만들기'와 같이 체크한 토글을 넣은 새 그룹
    const pickBtn = root.querySelector('.etk-pg-be-pick'), picker = root.querySelector('.etk-pg-be-picker');
    const pickList = picker.querySelector('.etk-pg-be-picker-list');
    function pickerRows() {
        const t = tree(), scopeRoot = scopeId ? draft.find(x => x.id === scopeId) : null;
        const tops = scopeRoot ? [scopeRoot] : draft.filter(g => !t.parentOf(g)).sort(bySpot);
        const out = [], seen = new Set();
        const walk = (g, depth) => {
            if (seen.has(g)) return;
            seen.add(g); out.push([g, depth]);
            t.childrenOf(g).sort(bySpot).forEach(k => walk(k, depth + 1));
        };
        tops.forEach(g => walk(g, 0));
        return out.map(([g, depth]) => `<li><button type="button" class="etk-pg-be-pickg${g.id === sel ? ' etk-pg-be-sel' : ''}" data-pick="${e(g.id)}" style="--etk-pg-color:${colorOf(g)};--etk-pg-depth:${depth}"><span class="etk-pg-be-dot"></span><span class="etk-pg-be-pickname">${e(g.name || tr`(no name)`)}</span><span class="etk-pg-be-n">${t.allItems(g).length}</span></button></li>`).join('')
            + `<li><button type="button" class="etk-pg-be-pickg etk-pg-be-picknew" data-pick="+"><i class="fa-solid fa-plus"></i><span class="etk-pg-be-pickname">${e(tr`New group`)}</span></button></li>`;
    }
    function showPicker(open) {
        picker.hidden = !open;
        pickBtn.setAttribute('aria-expanded', String(open));
        if (open) pickList.innerHTML = pickerRows();
    }
    pickBtn.addEventListener('click', () => showPicker(picker.hidden));
    picker.querySelector('.etk-pg-be-picker-close').addEventListener('click', () => showPicker(false));
    pickList.addEventListener('click', ev => {
        const b = ev.target.closest('[data-pick]');
        if (!b || !selected.size) return;
        if (b.dataset.pick === '+') {
            const g = addGroup(scopeId && draft.some(x => x.id === scopeId) ? scopeId : null);
            putInto(g); showPicker(false); afterMove();
            showTab('groups'); focusName(g.id);
            return;
        }
        const g = draft.find(x => x.id === b.dataset.pick);
        if (!g) return;
        putInto(g); showPicker(false); afterMove();
    });

    const search = root.querySelector('.etk-pg-search input');
    const gripHint = root.querySelector('.etk-pg-be-griphint');
    // ‘이 그룹 편집’은 그 그룹 토글만 보이게 시작 (다른 토글을 넣으려면 ‘전체’)
    let filter = scopeId ? 'mine' : 'all';
    // 찾기: 토글 이름 · 내용 · 들어 있는 그룹(상위 그룹 포함) 이름, 한글은 초성 · 치는 중인 글자도
    // 이름 · 내용은 창이 열린 동안 안 바뀌니 처음 찾을 때 한 번만 다듬어 둠(그룹 이름은 고칠 수 있어 그때그때)
    const ownText = new Map();
    const searchText = (i, t) => {
        const id = order[i].id, gOf = groupOf(id);
        if (!ownText.has(id)) ownText.set(id, [koPrepare(order[i].name), koPrepare(promptManager.getPromptById(id)?.content)]);
        const groupNames = gOf ? t.path(gOf).map(x => koPrepare(x.name)) : [];
        return [...ownText.get(id), ...groupNames];
    };
    function refilter() {
        const q = koPrepare(search.value);
        const t = tree(), g = draft.find(x => x.id === sel), mine = new Set(g ? t.allItems(g) : []);
        rows.forEach((li, i) => {
            const id = order[i].id;
            const okF = filter === 'all' || (filter === 'changed' ? movedHere(id) : filter === 'mine' ? (sel === '' ? !groupOf(id) : mine.has(id)) : !groupOf(id));
            li.hidden = !okF || (!!q && !searchText(i, t).some(text => koMatchPrepared(text, q)));
        });
        // ‘고른 그룹’ 보기: 그 그룹 토글을 그룹 안 순서대로 · 끌어서 순서 바꾸기
        const reorder = filter === 'mine' && !!g && !q;
        list.classList.toggle('etk-pg-be-reorder', reorder);
        const direct = new Set(reorder ? g.members : []);
        const seq = reorder ? [...g.members.map(id => rowOf.get(id)).filter(Boolean), ...rows.filter(li => !direct.has(li.dataset.id))] : rows;
        if (seq.some((li, i) => list.children[i] !== li)) list.append(...seq);
        rows.forEach(li => li.classList.toggle('etk-pg-ed-direct', direct.has(li.dataset.id)));
        gripHint.hidden = !reorder || !g.members.length;
        root.querySelectorAll('.etk-pg-be-filter .etk-pg-ed-chip').forEach(c => c.setAttribute('aria-checked', String(c.dataset.f === filter)));
    }
    root.querySelectorAll('.etk-pg-be-filter .etk-pg-ed-chip').forEach(c => c.addEventListener('click', () => { filter = c.dataset.f; refilter(); }));
    search.addEventListener('input', refilter);

    // 자동 그룹: 그룹 없는 토글만 / 전부 새로 · AI로 다시 묶기 (결과는 이 편집기에 그대로)
    if (auto) {
        const paintMode = () => {
            root.querySelectorAll('.etk-pg-be-mode .etk-pg-ed-chip').forEach(c => c.setAttribute('aria-checked', String(c.dataset.m === mode)));
            // ‘이번에 바뀐 것’은 ‘그룹 없는 토글만’에서만
            const ch = root.querySelector('.etk-pg-be-filter .etk-pg-ed-chip[data-f="changed"]');
            if (ch) ch.hidden = mode !== 'free';
            if (mode !== 'free' && filter === 'changed') filter = 'all';
        };
        root.querySelectorAll('.etk-pg-be-mode .etk-pg-ed-chip').forEach(c => c.addEventListener('click', () => { mode = c.dataset.m; draft = autoDraft(); sel = null; paintMode(); setSummary(mode === 'free' && fitInto.size ? intoNote() : plan.length ? tr`Grouped by divider toggles and similar names. Fix names, move toggles, then create.` : tr`Couldn't find anything to group automatically in this preset. Try regrouping with AI.`); if (noneLeft()) setSummary(tr`Every toggle is already in a group, so there is nothing to group. Pick "Regroup everything" to start over.`); renderTree(); refreshTags(); refilter(); }));
        paintMode();
        bindAiPickers(root.querySelector('.etk-pg-auto-ai'));
        const aiBtn = root.querySelector('.etk-pg-auto-ai-run');
        let running = null;
        aiBtn.addEventListener('click', async () => {
            const label = aiBtn.querySelector('span');
            if (running) { running.abort(); return; }   // 다시 누르면 멈춤
            // ‘그룹 없는 토글만’이면 그룹에 없는 토글만 보내고 그것만 묶음 (기존 그룹은 그대로)
            const grouped = new Set(mode === 'free' ? data.groups.flatMap(g => g.members) : []);
            const sendOrder = rawOrder.filter(x => !grouped.has(x.identifier));
            if (sendOrder.filter(x => getPrompt(x.identifier)).length < 2) return void toastr.info(mode === 'free' ? tr`No toggles left outside groups to group.` : tr`AI found nothing to group.`, tr`Prompt Folders`);
            const known = mode === 'free' ? data.groups.filter(g => g.members.length) : [];
            if (!(await confirmAiSend(sendOrder.filter(x => getPrompt(x.identifier)).length, known.length))) return;
            running = new AbortController();
            const t0 = Date.now();
            const tick = () => { label.textContent = tr`AI is grouping… ${Math.round((Date.now() - t0) / 1000)}s (click to stop)`; };
            tick(); const timer = setInterval(tick, 1000);
            aiBtn.classList.add('etk-pg-busy');
            try {
                const next = await aiPlan(sendOrder, getPrompt, running.signal, mode === 'free' ? data.groups : null);
                if (!next.length && !next.into?.size) { toastr.info(tr`AI found nothing to group.`, tr`Prompt Folders`); return; }
                plan = next;   // 고른 방식(그룹 없는 토글만 / 전부 새로)은 그대로
                draft = autoDraft(); sel = null;
                setSummary(mode === 'free' && fitInto.size ? intoNote() : tr`Grouped by AI. Fix names, move toggles, then create.`);
                renderTree(); refreshTags(); refilter();
            } catch (err) {
                if (!running?.signal.aborted) toastr.error(`${tr`Regroup with AI`}: ${String(err?.message || err)}`, tr`Prompt Folders`);
            } finally { clearInterval(timer); running = null; aiBtn.classList.remove('etk-pg-busy'); label.textContent = tr`Regroup with AI`; }
        });
    }

    if (imp) {
        const stats = root.querySelector('.etk-pg-imp-stats');
        const showStats = () => renderRemapStats(stats, impRes);
        showStats();
        root.querySelector('.etk-pg-imp-from')?.addEventListener('change', ev => {
            impSrc = imp[Number(ev.target.value)]; draft = runImport(); sel = null;
            showStats(); renderTree(); refreshTags(); refilter();
        });
    }

    renderTree(); refreshTags(); refilter();
    if (addNew && sel) focusName(sel);
    // 창 위아래에 장식 여백이 큰 테마나 낮은 화면에서는 ‘화면의 78%’ 편집기가 창보다 커져 아래 단추가 창 테두리에 잘렸음 → 열린 뒤 남는 높이에 맞춤
    // '이 그룹 편집'은 끌어서 크기를 바꾸고 기억함(PC). 화면 크기가 바뀌면 기억한 크기를 화면 안에 다시 맞춤
    const sizeIt = () => { if (!scoped) return; const popup = root.closest('.popup'); if (!popup) return; if (popup.querySelector('.etk-pg-rz')) applyEdSize(popup, readEdSize()); else wireEditorResize(root); };
    const fit = () => { sizeIt(); fitEditorHeight(root); };
    setTimeout(fit, 0); setTimeout(fit, 250);
    window.addEventListener('resize', fit);
    const shown = callGenericPopup(root, POPUP_TYPE.CONFIRM, '', { okButton: imp ? tr`Bring groups` : auto ? tr`Create` : tr`Save`, cancelButton: tr`Cancel`, wide: true, large: !scoped, allowVerticalScrolling: true });
    const untop = keepDialogOnTop(root);
    const unshield = shieldDialogInput(root);   // 창 끌어 닫기(popupDrag)보다 먼저 걸어야 창 요소에서 덮은 것을 먼저 지움
    popupDrag(root);   // 휴대폰에서 제목을 아래로 확 내리면 닫힘(Esc 와 같은 '취소')
    const ok = await shown;
    unshield();
    untop();
    window.removeEventListener('resize', fit);
    document.removeEventListener('pointerup', stopPaint);
    stopCarry();
    if (!ok) return;

    // 빈 그룹(토글도 하위 그룹도 없음)은 버리고, 이름이 비면 안 토글 이름으로
    const t = tree();
    draft = draft.filter(g => t.allItems(g).length);
    const t2 = makeTree(draft);
    draft.forEach(g => { if (!String(g.name || '').trim()) { const ids = t2.allItems(g); g.name = nameOf(ids[1] ?? ids[0]) || tr`Group ${draft.indexOf(g) + 1}`; } });
    // 바뀐 게 하나도 없으면 저장하지 않음 (예: 모든 토글이 이미 그룹에 있는데 ‘그룹 없는 토글만’으로 만들기)
    if (!custom.size && JSON.stringify(draft) === JSON.stringify(data.groups)) {
        return void toastr.info(auto ? tr`No new groups to create, so nothing changed.` : tr`Nothing changed.`, tr`Prompt Folders`);
    }
    const madeNew = draft.filter(g => !data.groups.some(x => x.id === g.id)).length;
    // ‘그룹 없는 토글만’: 기존 그룹에 넣은 토글 수 · 새 그룹 수
    const intoOld = draft.filter(g => isOld(g)).reduce((n, g) => n + g.members.filter(id => origOf.get(id) !== g.id && !origOf.has(id)).length, 0);
    if (auto && mode === 'all' && data.groups.length) {
        const sure = await callGenericPopup(escapeHtml(tr`Remove the current ${data.groups.length} groups of this preset and regroup? The toggles themselves are not changed.`), POPUP_TYPE.CONFIRM);
        if (!sure) return;
    }
    const snap = takeSnap();
    // 그룹 안 순서를 바꿨으면 실제 순서도: 그 토글들이 있던 자리는 그대로 두고 그 안에서만 차례를 바꿈
    const moved = draft.filter(g => custom.has(g.id));
    if (moved.length) {
        const cur = currentOrder().slice();
        for (const g of moved) {
            const want = g.members.filter(id => cur.some(x => x.identifier === id));
            const slots = cur.map((x, i) => (want.includes(x.identifier) ? i : -1)).filter(i => i >= 0);
            const entries = want.map(id => cur.find(x => x.identifier === id));
            slots.forEach((slot, k) => { cur[slot] = entries[k]; });
        }
        writeOrder(cur);
        pm.render();
    }
    // 그룹 순서를 바꿨으면: ‘내가 정한 순서’ 배치는 배열 순서만, ‘실제 순서’ 배치는 프롬프트 순서에서도 그룹 덩어리 차례를 바꿈
    // (그룹이 아닌 토글 자리는 그대로 두고, 그룹들이 있던 자리에 새 차례대로 채움 — 하위 그룹도 같은 방식)
    if (reordered && !isCustomLayout()) {
        const tf = makeTree(draft);
        const arrange = (seq, gs) => {
            const owner = new Map();
            gs.forEach(g => tf.allItems(g).forEach(id => owner.set(id, g)));
            const rest = [], anchors = [], blocks = new Map(gs.map(g => [g, []]));
            for (const id of seq) {
                const g = owner.get(id);
                if (!g) { rest.push(id); continue; }
                if (!blocks.get(g).length) anchors.push(rest.length);
                blocks.get(g).push(id);
            }
            for (const g of gs) blocks.set(g, arrange(blocks.get(g), draft.filter(k => tf.parentOf(k) === g)));
            const present = gs.filter(g => blocks.get(g).length);
            const out = [];
            let k = 0;
            for (let i = 0; i <= rest.length; i++) {
                while (k < present.length && anchors[k] === i) out.push(...blocks.get(present[k++]));
                if (i < rest.length) out.push(rest[i]);
            }
            return out;
        };
        const cur = currentOrder().slice();
        const ids = arrange(cur.map(x => x.identifier), draft.filter(g => !tf.parentOf(g)));
        if (ids.join() !== cur.map(x => x.identifier).join()) {
            const byId = new Map(cur.map(x => [x.identifier, x]));
            writeOrder(ids.map(id => byId.get(id)));
            pm.render();
        }
    }
    data.groups = draft;
    settings().view = 'grouped';
    save();
    apply();
    offerRestore(snap, imp ? tr`Groups imported.` : auto && mode === 'free' ? tr`${intoOld} toggles went into existing groups · ${madeNew} new groups.` : auto ? tr`${madeNew} groups created.` : tr`Groups saved.`);
}
