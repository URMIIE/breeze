// 그룹 편집 창(openGroupEditor): 그룹 나무 · 토글 목록 · 자동 그룹 · AI 다시 묶기를 한 창에서 고치고 저장
// 칸마다 그리기와 처리기는 editor-draft.js(초안 도우미), editor-translate.js(이름 번역), editor-tree.js(그룹 칸), editor-toggles.js(토글 칸)
import { promptManager } from '../../../../openai.js';
import { POPUP_TYPE, POPUP_RESULT, callGenericPopup } from '../../../../popup.js';
import { popupDrag } from '../lib/sheet_drag.js';
import { escapeHtml } from '../../../../utils.js';
import { tr, newId, presetData, currentOrder, remapGroups, settings, makeTree, isCustomLayout, renderRemapStats, takeSnap, writeOrder, save, appHooks } from './core.js';
import { fitIntoGroups, findHeaders, planAutoGroups } from './auto-group.js';
import { activeSet, aiPickersHtml, MT_ENGINES, mtReady, bindAiPickers, confirmAiSend, aiPlan, promptPickHtml, bindPromptPick } from './ai.js';
import { attachDraftModel } from './editor-draft.js';
import { wireNameTranslate } from './editor-translate.js';
import { wireGroupTree } from './editor-tree.js';
import { wireToggleList } from './editor-toggles.js';

// 목록 다시 그리기 · 되돌리기 알림은 app.js 에 있다(app.js 가 이 파일을 부르므로 거꾸로 import 하지 않고 core 의 appHooks 로)
const apply = () => appHooks.apply();
const offerRestore = (snap, message) => appHooks.offerRestore(snap, message);

/** 이름 앞의 이모지 · 기호(국기 · 변형 선택자 · ZWJ 포함)와 그 뒤 공백을 뗌: 다 떼면 비는 이름은 그대로 */
function plainName(name) {
    const out = String(name || '').replace(/^(?:[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}][\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]*)+\s*/u, '').trim();
    return out || String(name || '');
}

/**
 * 자동 그룹 계획(큰 그룹 → 작은 그룹, 최대 2단) → 편집기 초안 { groups, into }.
 * free 면 지금 그룹은 두고 그룹 없는 토글만: 먼저 지금 그룹에 넣을 수 있는 것은 넣고(into: 토글 → 그룹 id) 남은 것만 새 그룹으로.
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
 * 그룹 편집기 (한 창): 왼쪽 그룹 목록(최대 2단, 이름 고치기 · 하위 그룹 · 택1 · 지우기), 오른쪽 토글 목록(여러 개 골라 한 번에 넣기 · 빼기).
 * 그룹 만들기 · 그룹 편집 · 안에 새 그룹 · 자동으로 그룹 만들기가 모두 이 창을 씀. 저장(만들기)을 눌러야 반영, 반영 뒤 알림에서 되돌리기.
 */
/** 편집기 높이를 창 안에 들어오게 줄임: 확인 · 취소 단추가 창 몸통(.popup-body, 테마가 넘치면 숨김으로 둠) · 창 · 화면 아래 끝 안에 있게 */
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
// 덮는 것 찾기: 처음은 창이 자리 잡은 직후, 그 뒤로는 창 밖이 바뀌었을 때만(요소가 붙거나 모양 · 열림이 바뀜, popover 가 열림, 창 크기) 0.5초에 한 번까지
// (예전엔 창이 열린 동안 0.5초마다 elementFromPoint 9번을 늘 돌렸음)
// CSS 움직임만으로 창 위로 오는 것(요소 · 속성 변화 없음)은 관찰자가 못 보므로 창이 열린 동안 2초에 한 번은 봄
const TOP_CHECK_MS = 500, TOP_FIRST_MS = 50, TOP_SLOW_MS = 2000;
const TOP_WATCH_ATTRS = ['style', 'class', 'hidden', 'open', 'popover'];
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
    let timer = 0, lastCheck = 0;
    const run = () => { timer = 0; lastCheck = performance.now(); check(); };
    const schedule = () => { if (!timer) timer = setTimeout(run, Math.max(0, lastCheck + TOP_CHECK_MS - performance.now())); };
    const watch = new MutationObserver(records => {
        const dlg = root.closest('dialog') || root.closest('.popup');
        if (records.some(r => !dlg || !dlg.contains(r.target))) schedule();   // 창 안의 변화(줄 끌기 등)는 덮는 것이 아님
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: TOP_WATCH_ATTRS });
    document.addEventListener('toggle', schedule, true);   // showPopover() 는 속성을 바꾸지 않음
    window.addEventListener('resize', schedule);
    timer = setTimeout(run, TOP_FIRST_MS);
    const slow = setInterval(schedule, TOP_SLOW_MS);
    return () => { clearTimeout(timer); clearInterval(slow); watch.disconnect(); document.removeEventListener('toggle', schedule, true); window.removeEventListener('resize', schedule); for (const [el, [v, pri]] of hidden) { if (v) el.style.setProperty('visibility', v, pri); else el.style.removeProperty('visibility'); } hidden.clear(); };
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
        ${auto ? `<div class="etk-pg-auto-ai"><button type="button" class="menu_button etk-pg-auto-ai-run"><i class="fa-solid fa-wand-magic-sparkles"></i><span>${e(tr`Regroup with AI`)}</span></button><small class="etk-pg-auto-ai-note">${e(tr`Sends only the toggle names (not their text) once to the chosen connection.`)}</small>${aiPickersHtml()}${promptPickHtml()}</div>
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


/** 창 머리: '설명' 접기 버튼, 휴대폰 탭, 위 안내 글 (ed.showTab, ed.setSummary) */
function wireHeader(ed) {
    const e = escapeHtml;
    // 휴대폰(600px 아래): 위 설명 글이 세 줄을 차지해 목록이 거의 안 보였음 → '설명' 버튼으로 그 자리에서 펼치고 접음(PC 는 늘 보임, 버튼 숨김)
    const aboutBtn = ed.root.querySelector('.etk-pg-be-about');
    aboutBtn.addEventListener('click', () => {
        const open = aboutBtn.getAttribute('aria-expanded') !== 'true';
        aboutBtn.setAttribute('aria-expanded', String(open));
        ed.root.classList.toggle('etk-pg-be-about-open', open);
    });
    // 휴대폰: 그룹 목록과 토글 목록이 위아래로 쌓여 둘 다 몇 줄만 보였음 → 탭으로 나눠 하나씩 창 높이를 다 씀.
    //   탭을 바꿀 땐 목록을 다시 그리지 않고 어느 쪽을 보일지만 바꿈(CSS 가 data-tab 으로 숨김). PC 는 탭을 숨기고 둘 다 보임
    const showTab = name => {
        ed.root.dataset.tab = name;
        ed.root.querySelectorAll('.etk-pg-be-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    };
    ed.root.querySelectorAll('.etk-pg-be-tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
    showTab('groups');
    // 휴대폰은 탭 화면이라 '왼쪽 · 오른쪽' 말이 맞지 않음 → 그런 글은 휴대폰용 글을 같이 넣고 CSS 가 화면 폭에 맞는 쪽만 보임
    const setSummary = (text, phone = null) => {
        if (!phone) { ed.summary.textContent = text; return; }
        ed.summary.innerHTML = `<span class="etk-pg-be-pc-only">${e(text)}</span><span class="etk-pg-be-m-only">${e(phone)}</span>`;
    };
    Object.assign(ed, { showTab, setSummary });
}

/** 창을 열 때 위 안내 글 (가져오기, 자동 그룹, 직접 편집마다 다름) */
function showStartSummary(ed) {
    ed.setSummary(ed.imp && ed.impSrc.key === '\u0000box' ? tr`These are the groups the preset maker saved in this preset file with 柏宝箱 (BaiBai Box). Fix anything here, then bring. The current groups of this preset are replaced.` : ed.imp ? tr`Toggles are matched by the same id first, then by the same name. A toggle new in this preset joins a group when the toggles before and after it are in that group. Fix anything here, then bring. The current groups of this preset are replaced.` : ed.noneLeft() ? tr`Every toggle is already in a group, so there is nothing to group. Pick "Regroup everything" to start over.` : ed.auto ? (ed.mode === 'free' && ed.fitInto.size ? ed.intoNote() : ed.plan.length ? tr`Grouped by divider toggles and similar names. Fix names, move toggles, then create.` : tr`Couldn't find anything to group automatically in this preset. Try regrouping with AI.`) : tr`Pick a group on the left, pick toggles on the right, then put them in. Up to two levels.`, ed.imp || ed.auto || ed.noneLeft() ? null : tr`Make groups in the Groups tab, then check toggles in the Toggles tab and put them in with Put in a group. Use Sub-group under ⋯ to make a group inside a group.`);
}

/** 자동 그룹: 그룹 없는 토글만 / 전부 새로, AI로 다시 묶기 (결과는 이 편집기에 그대로) */
function wireAutoMode(ed) {
    const paintMode = () => {
        ed.root.querySelectorAll('.etk-pg-be-mode .etk-pg-ed-chip').forEach(c => c.setAttribute('aria-checked', String(c.dataset.m === ed.mode)));
        // ‘이번에 바뀐 것’은 ‘그룹 없는 토글만’에서만
        const ch = ed.root.querySelector('.etk-pg-be-filter .etk-pg-ed-chip[data-f="changed"]');
        if (ch) ch.hidden = ed.mode !== 'free';
        if (ed.mode !== 'free' && ed.filter === 'changed') ed.filter = 'all';
    };
    ed.root.querySelectorAll('.etk-pg-be-mode .etk-pg-ed-chip').forEach(c => c.addEventListener('click', () => { ed.mode = c.dataset.m; ed.draft = ed.autoDraft(); ed.sel = null; paintMode(); ed.setSummary(ed.mode === 'free' && ed.fitInto.size ? ed.intoNote() : ed.plan.length ? tr`Grouped by divider toggles and similar names. Fix names, move toggles, then create.` : tr`Couldn't find anything to group automatically in this preset. Try regrouping with AI.`); if (ed.noneLeft()) ed.setSummary(tr`Every toggle is already in a group, so there is nothing to group. Pick "Regroup everything" to start over.`); ed.renderTree(); ed.refreshTags(); ed.refilter(); }));
    paintMode();
    bindAiPickers(ed.root.querySelector('.etk-pg-auto-ai'));
    bindPromptPick(ed.root.querySelector('.etk-pg-auto-ai'));
    const aiBtn = ed.root.querySelector('.etk-pg-auto-ai-run');
    let running = null;
    aiBtn.addEventListener('click', async () => {
        const label = aiBtn.querySelector('span');
        if (running) { running.abort(); return; }   // 다시 누르면 멈춤
        // ‘그룹 없는 토글만’이면 그룹에 없는 토글만 보내고 그것만 묶음 (기존 그룹은 그대로)
        const grouped = new Set(ed.mode === 'free' ? ed.data.groups.flatMap(g => g.members) : []);
        const sendOrder = ed.rawOrder.filter(x => !grouped.has(x.identifier));
        if (sendOrder.filter(x => ed.getPrompt(x.identifier)).length < 2) return void toastr.info(ed.mode === 'free' ? tr`No toggles left outside groups to group.` : tr`AI found nothing to group.`, tr`Prompt Folders`);
        const known = ed.mode === 'free' ? ed.data.groups.filter(g => g.members.length) : [];
        if (!(await confirmAiSend(sendOrder.filter(x => ed.getPrompt(x.identifier)).length, known.length))) return;
        running = new AbortController();
        const t0 = Date.now();
        const tick = () => { label.textContent = tr`AI is grouping… ${Math.round((Date.now() - t0) / 1000)}s (click to stop)`; };
        tick(); const timer = setInterval(tick, 1000);
        aiBtn.classList.add('etk-pg-busy');
        try {
            const next = await aiPlan(sendOrder, ed.getPrompt, running.signal, ed.mode === 'free' ? ed.data.groups : null);
            if (!next.length && !next.into?.size) { toastr.info(tr`AI found nothing to group.`, tr`Prompt Folders`); return; }
            ed.plan = next;   // 고른 방식(그룹 없는 토글만 / 전부 새로)은 그대로
            ed.draft = ed.autoDraft(); ed.sel = null;
            ed.setSummary(ed.mode === 'free' && ed.fitInto.size ? ed.intoNote() : tr`Grouped by AI. Fix names, move toggles, then create.`);
            ed.renderTree(); ed.refreshTags(); ed.refilter();
        } catch (err) {
            if (!running?.signal.aborted) toastr.error(`${tr`Regroup with AI`}: ${String(err?.message || err)}`, tr`Prompt Folders`);
        } finally { clearInterval(timer); running = null; aiBtn.classList.remove('etk-pg-busy'); label.textContent = tr`Regroup with AI`; }
    });
}

/** 가져오기: 가져올 곳 고르기와 맞춘 결과 수 */
function wireImport(ed) {
    const stats = ed.root.querySelector('.etk-pg-imp-stats');
    const showStats = () => renderRemapStats(stats, ed.impRes);
    showStats();
    ed.root.querySelector('.etk-pg-imp-from')?.addEventListener('change', ev => {
        ed.impSrc = ed.imp[Number(ev.target.value)]; ed.draft = ed.runImport(); ed.sel = null;
        showStats(); ed.renderTree(); ed.refreshTags(); ed.refilter();
    });
}

/** 그룹 안 순서를 바꾼 그룹이 있으면 실제 프롬프트 순서에도 */
function applyInnerOrder(ed) {
    // 그룹 안 순서를 바꿨으면 실제 순서도: 그 토글들이 있던 자리는 그대로 두고 그 안에서만 차례를 바꿈
    const moved = ed.draft.filter(g => ed.custom.has(g.id));
    if (moved.length) {
        const cur = currentOrder().slice();
        for (const g of moved) {
            const want = g.members.filter(id => cur.some(x => x.identifier === id));
            const slots = cur.map((x, i) => (want.includes(x.identifier) ? i : -1)).filter(i => i >= 0);
            const entries = want.map(id => cur.find(x => x.identifier === id));
            slots.forEach((slot, k) => { cur[slot] = entries[k]; });
        }
        writeOrder(cur);
        ed.pm.render();
    }
}

/** 그룹 순서를 바꿨으면 실제 프롬프트 순서에서도 그룹 덩어리 차례를 */
function applyGroupOrder(ed) {
    // 그룹 순서를 바꿨으면: ‘내가 정한 순서’ 배치는 배열 순서만, ‘실제 순서’ 배치는 프롬프트 순서에서도 그룹 덩어리 차례를 바꿈
    // (그룹이 아닌 토글 자리는 그대로 두고, 그룹들이 있던 자리에 새 차례대로 채움, 하위 그룹도 같은 방식)
    if (ed.reordered && !isCustomLayout()) {
        const tf = makeTree(ed.draft);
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
            for (const g of gs) blocks.set(g, arrange(blocks.get(g), ed.draft.filter(k => tf.parentOf(k) === g)));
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
        const ids = arrange(cur.map(x => x.identifier), ed.draft.filter(g => !tf.parentOf(g)));
        if (ids.join() !== cur.map(x => x.identifier).join()) {
            const byId = new Map(cur.map(x => [x.identifier, x]));
            writeOrder(ids.map(id => byId.get(id)));
            ed.pm.render();
        }
    }
}

/** 확인을 누른 뒤: 빈 그룹 정리, 바뀐 것 확인, 순서 반영, 저장과 되돌리기 알림 */
async function saveEditorDraft(ed) {
    // 빈 그룹(토글도 하위 그룹도 없음)은 버리고, 이름이 비면 안 토글 이름으로
    const t = ed.tree();
    ed.draft = ed.draft.filter(g => t.allItems(g).length);
    const t2 = makeTree(ed.draft);
    ed.draft.forEach(g => { if (!String(g.name || '').trim()) { const ids = t2.allItems(g); g.name = ed.nameOf(ids[1] ?? ids[0]) || tr`Group ${ed.draft.indexOf(g) + 1}`; } });
    // 바뀐 게 하나도 없으면 저장하지 않음 (예: 모든 토글이 이미 그룹에 있는데 ‘그룹 없는 토글만’으로 만들기)
    if (!ed.custom.size && JSON.stringify(ed.draft) === JSON.stringify(ed.data.groups)) {
        return void toastr.info(ed.auto ? tr`No new groups to create, so nothing changed.` : tr`Nothing changed.`, tr`Prompt Folders`);
    }
    const madeNew = ed.draft.filter(g => !ed.data.groups.some(x => x.id === g.id)).length;
    // ‘그룹 없는 토글만’: 기존 그룹에 넣은 토글 수 · 새 그룹 수
    const intoOld = ed.draft.filter(g => ed.isOld(g)).reduce((n, g) => n + g.members.filter(id => ed.origOf.get(id) !== g.id && !ed.origOf.has(id)).length, 0);
    if (ed.auto && ed.mode === 'all' && ed.data.groups.length) {
        const sure = await callGenericPopup(escapeHtml(tr`Remove the current ${ed.data.groups.length} groups of this preset and regroup? The toggles themselves are not changed.`), POPUP_TYPE.CONFIRM);
        if (!sure) return;
    }
    const snap = takeSnap();
    applyInnerOrder(ed);
    applyGroupOrder(ed);
    ed.data.groups = ed.draft;
    settings().view = 'grouped';
    save();
    apply();
    offerRestore(snap, ed.imp ? tr`Groups imported.` : ed.auto && ed.mode === 'free' ? tr`${intoOld} toggles went into existing groups · ${madeNew} new groups.` : ed.auto ? tr`${madeNew} groups created.` : tr`Groups saved.`);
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
    // 창 안 여러 칸(그룹, 토글, 번역, 자동 그룹)이 같이 읽고 바꾸는 값과 함수는 모두 ed 에 둠 (칸마다 다른 파일)
    const ed = { pm, data, rawOrder, getPrompt, order, at, nameOf, auto, scopeId };

    ed.plan = auto ? planAutoGroups(rawOrder, getPrompt) : [];
    ed.mode = data.groups.length ? 'free' : 'all';
    // 가져오기: 고른 곳의 그룹을 이 프리셋에 맞춘 결과로 시작. 어떻게 맞췄는지 토글마다 표시
    const imp = ed.imp = sources?.length ? sources : null;
    ed.impSrc = imp?.[0]; ed.impRes = null;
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
    ed.runImport = () => { const s = ed.impSrc.load(); ed.impRes = remapGroups(s.groups, s.names); return ed.impRes.groups; };
    // 자동 그룹 초안: ‘그룹 없는 토글만’이면 남은 토글을 먼저 기존 그룹에 (fitInto: 토글 → { group, why })
    const liveOrder = rawOrder.filter(x => getPrompt(x.identifier));
    ed.fitInto = new Map();
    ed.autoDraft = () => { const r = planToDraft(ed.plan, ed.mode, data.groups, nameOf, { order: liveOrder, dividers: new Set(hdr.keys()), aiInto: ed.plan.into || null }); ed.fitInto = r.into; return r.groups; };
    ed.draft = imp ? ed.runImport() : auto ? ed.autoDraft() : structuredClone(data.groups);
    // 이번에 바뀐 것 표시용: 원래 어느 그룹에 있었는지
    ed.origOf = new Map();
    data.groups.forEach(g => g.members.forEach(id => { if (!ed.origOf.has(id)) ed.origOf.set(id, g.id); }));
    ed.sel = focusId;   // 고른 그룹 (토글을 넣을 곳)
    attachDraftModel(ed);
    if (addNew) ed.addGroup(newParent);
    ed.selected = new Set();   // 고른 토글
    ed.custom = new Set();   // 안에서 순서를 직접 바꾼 그룹 id

    const root = ed.root = document.createElement('div');
    const scoped = ed.scoped = !!scopeId;   // '이 그룹 편집'으로 열었는지 (창 모양, 크기 기억). 다루는 범위(ed.scopeId)는 창 안에서 위, 아래 그룹으로 바꿀 수 있음
    ed.scopeStart = scopeId;
    root.className = 'etk-pg-editor etk-pg-be' + (scopeId ? ' etk-pg-be-scope' : '');
    root.innerHTML = editorShellHtml({ imp, auto, scopeId, scoped, impOptions });
    ed.treeEl = root.querySelector('.etk-pg-be-tree'); ed.list = root.querySelector('.etk-pg-ed-list');
    ed.crumbs = root.querySelector('.etk-pg-be-crumbs');
    ed.count = root.querySelector('.etk-pg-ed-count'); ed.putBtn = root.querySelector('.etk-pg-be-put'); ed.outBtn = root.querySelector('.etk-pg-be-out');
    ed.summary = root.querySelector('.etk-pg-ed-summary');
    wireHeader(ed);
    wireNameTranslate(ed);
    showStartSummary(ed);
    ed.reordered = isCustomLayout();   // 그룹 순서: ‘내가 정한 순서’ 배치는 처음부터 배열 순서 (ed.bySpot)
    wireGroupTree(ed);
    wireToggleList(ed);
    if (auto) wireAutoMode(ed);
    if (imp) wireImport(ed);

    ed.renderTree(); ed.refreshTags(); ed.refilter();
    if (addNew && ed.sel) ed.focusName(ed.sel);
    // 창 위아래에 장식 여백이 큰 테마나 낮은 화면에서는 ‘화면의 78%’ 편집기가 창보다 커져 아래 단추가 창 테두리에 잘렸음 → 열린 뒤 남는 높이에 맞춤
    // '이 그룹 편집'은 끌어서 크기를 바꾸고 기억함(PC). 화면 크기가 바뀌면 기억한 크기를 화면 안에 다시 맞춤
    const sizeIt = () => { if (!scoped) return; const popup = root.closest('.popup'); if (!popup) return; if (popup.querySelector('.etk-pg-rz')) applyEdSize(popup, readEdSize()); else wireEditorResize(root); };
    const fit = () => { sizeIt(); fitEditorHeight(root); };
    setTimeout(fit, 0); setTimeout(fit, 250);
    window.addEventListener('resize', fit);
    // 저장하지 않고 닫을 때(취소, Esc, 휴대폰에서 제목을 내려 닫기): 창을 연 뒤 고친 것이 있으면 닫기 전에 한 번 물음
    const opened = JSON.stringify(ed.draft);
    let asking = false;
    const onClosing = async popup => {
        if (popup.result === POPUP_RESULT.AFFIRMATIVE) return true;
        if (!ed.custom.size && JSON.stringify(ed.draft) === opened) return true;
        if (asking) return false;
        asking = true;
        try {
            return !!(await callGenericPopup(`<h3>${e(tr`Close without saving the groups?`)}</h3>${e(tr`What you changed in this window is not saved yet. If you close now, the changes are lost.`)}`, POPUP_TYPE.CONFIRM, '', { okButton: tr`Close`, cancelButton: tr`Keep editing` }));
        } finally { asking = false; }
    };
    const shown = callGenericPopup(root, POPUP_TYPE.CONFIRM, '', { okButton: imp ? tr`Bring groups` : auto ? tr`Create` : tr`Save`, cancelButton: tr`Cancel`, wide: true, large: !scoped, allowVerticalScrolling: true, onClosing });
    const untop = keepDialogOnTop(root);
    const unshield = shieldDialogInput(root);   // 창 끌어 닫기(popupDrag)보다 먼저 걸어야 창 요소에서 덮은 것을 먼저 지움
    popupDrag(root);   // 휴대폰에서 제목을 아래로 확 내리면 닫힘(Esc 와 같은 '취소')
    const ok = await shown;
    unshield();
    untop();
    window.removeEventListener('resize', fit);
    document.removeEventListener('pointerup', ed.stopPaint);
    ed.stopCarry();
    if (!ok) return;
    await saveEditorDraft(ed);
}
