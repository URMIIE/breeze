// 책장 화면: 입력창 위 손잡이 · 아이콘, 탭 · 검색 · 카드 그리기, 아무 QR 뽑기, 책장 크기, QR 보기 창, 카드 누르기 · 순서, 즐겨찾기 줄
// 나눠 둔 파일: drawer-cards.js(QR 칸), drawer-view.js(보기 창), drawer-size.js(크기와 높이)
import { sheetDrag } from '../lib/sheet_drag.js';
import { esc } from '../lib/util.js';
import { el, S, save, displayText, getTarget, shelfState, shelfHooks } from './state.js';
import { categoryTops, categories, groupOfTab, cardName, collect } from './data.js';
import { findItemAnySection } from './messages.js';
import { acceptSetDrops, stopManaging, shelfItems, managePanelHtml, bindManagePanel } from './add-qr.js';
import { needsOrganize, organize } from './organize.js';
import { runQr } from './run.js';
import {
    PHONE, readJson, writeJson, applySavedSize, addResizeEdges, phoneHeightDrag, applyCardSize,
} from './drawer-size.js';
import { openView } from './drawer-view.js';
import { sortCards, saveCardOrder, bindListTouch, bindCard } from './drawer-cards.js';
export { PHONE, getCardSize, setCardSize, hasSavedHeight, getShelfHeight, setShelfHeight } from './drawer-size.js';
export { openView } from './drawer-view.js';

// ---------- UI: root, handle, icon ----------
export function buildRoot() {
    if (document.getElementById('qrs_root')) return;
    const form = document.getElementById('form_sheld');
    const sendForm = document.getElementById('send_form');
    if (!form || !sendForm) return;
    const root = el(`<div id="qrs_root" data-bl-native-ext-colors>
        <div id="qrs_drawer" class="qrs-hidden" aria-hidden="true"></div>
        <div id="qrs_handle" title="QR 책장 (눌러서 열기)"><span class="qrs-pill"></span></div>
        <div id="qrs_favstrip"></div>
    </div>`);
    form.insertBefore(root, sendForm);
    // 손잡이는 늘 입력칸 바로 위 가운데(원래 자리). 다른 확장이 입력칸 위에 띠를 끼우면 책장 칸을 다시 입력칸 바로 앞으로 옮기고,
    // 손잡이를 그 띠와 같은 줄 가운데에 둔다(dockRoot, 띠를 밀어 올려 자리를 더 차지하지 않음). 띠는 늦게 붙거나 나중에 보였다 숨었다 하므로 입력칸 둘레를 계속 본다
    new MutationObserver(dockRoot).observe(form, { childList: true });
    dockRoot();
    root.querySelector('#qrs_handle').addEventListener('click', toggleDrawer);
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
        const drawer = root.querySelector('#qrs_drawer');
        if (!root.isConnected || drawer.classList.contains('qrs-hidden')) return;
        if (document.querySelector('dialog[open], .qrs-modal, [role="dialog"][aria-modal="true"]:not([hidden])')) return;
        if (e.target !== document.body && !root.contains(e.target) && !e.target.closest?.('#qrs_icon')) return;
        if (e.target.matches?.('[data-gname]')) return;
        e.preventDefault();
        e.stopPropagation();
        const close = drawer.querySelector('.qrs-sheet-close');
        if (close) close.click();   // 시트의 저장 확인을 거친다.
        else closeDrawer();
    }, true);

    if (!document.getElementById('qrs_icon')) {
        const icon = el('<div id="qrs_icon" class="fa-solid fa-book interactable" tabindex="0" title="QR 책장"></div>');
        icon.addEventListener('click', toggleDrawer);
        document.getElementById('leftSendForm')?.append(icon);
        placeIcon();
        // the wand button and other extensions add their buttons later; keep ours right after ☰ and the wand
        const left = document.getElementById('leftSendForm');
        if (left && !left.dataset.qrsObserved) {
            left.dataset.qrsObserved = '1';
            new MutationObserver(() => placeIcon()).observe(left, { childList: true });
        }
    }

    document.addEventListener('pointerdown', e => {
        const d = document.getElementById('qrs_drawer');
        if (!d || d.classList.contains('qrs-hidden')) return;
        if (e.target.closest('#qrs_root, #qrs_icon, .popup, .qrs-modal')) return;
        // 어떤 테마는 <select> 목록을 책장 밖에 따로 그림: 거기서 고르는 탭에 책장이 닫히면 고른 값이 시트와 같이 사라짐
        if (d.querySelector('.qrs-sheet')) return;
        if (d.contains(document.activeElement) && document.activeElement !== d) return;
        if (e.target.closest('[role="listbox"], [role="option"], [role="menu"], [class*="select"], [id*="select"], [class*="picker"], [class*="dropdown"]')) return;
        closeDrawer();
    }, true);
    applyLayout();
}

/** Put the shelf icon directly after the hamburger (☰) and wand buttons. */
function placeIcon() {
    const icon = document.getElementById('qrs_icon');
    const left = document.getElementById('leftSendForm');
    if (!icon || !left) return;
    const anchors = ['options_button', 'extensionsMenuButton']
        .map(id => document.getElementById(id))
        .filter(n => n && n.parentElement === left);
    const last = anchors.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).pop();
    if (!last) return;
    const order = getComputedStyle(last).order;
    if (icon.style.order !== order) icon.style.order = order; // themes may reorder with CSS `order`
    if (last.nextElementSibling === icon) return; // already in place; also stops observer loops
    last.insertAdjacentElement('afterend', icon);
}

export function applyLayout() {
    const s = S();
    applyCardSize();
    document.body.classList.toggle('qrs-hide-qrbar', !!s.hideQrBar);
    document.body.classList.toggle('qrs-no-handle', s.openMode === 'icon');
    document.body.classList.toggle('qrs-no-icon', s.openMode === 'handle');
    document.body.dataset.qrsFavRows = String(s.favRows);
    document.body.dataset.qrsHandlePos = handlePos();
    renderFavStrip();
}

// 손잡이 자리: 설정에서 고른 쪽, 고르지 않았으면(예전 값 'auto' 포함) 가운데
function handlePos() {
    const pos = S().handlePos;
    return pos === 'left' || pos === 'right' ? pos : 'center';
}

// 입력칸 위 띠: 책장 칸 위에 붙어 화면에 자리를 차지하는 형제(다른 확장이 입력칸 위에 끼운 줄).
// 자리를 안 차지하는 형제(숨김, absolute, fixed: 떠 있는 다른 손잡이 등)는 건너뛰고 그 위를 본다
const takesRoom = (n) => { const cs = getComputedStyle(n); return cs.display !== 'none' && cs.position !== 'absolute' && cs.position !== 'fixed' && n.getBoundingClientRect().height > 0; };
function siblingsAbove(root) {
    const out = [];
    for (let n = root.previousElementSibling; n; n = n.previousElementSibling) { out.push(n); if (takesRoom(n)) break; }
    return out;
}
// 위 형제들이 보였다 숨었다 하는 것(속성 바뀜)만 본다: 입력칸 안까지 보면 글자를 칠 때마다 다시 재게 됨
let bandWatch = null, watched = [];
/** 책장 칸을 늘 입력칸 바로 앞에 두고, 위에 띠가 있으면 손잡이를 띠와 같은 줄 세로 가운데로(--qrs-band-h) */
function dockRoot() {
    const root = document.getElementById('qrs_root'), sendForm = document.getElementById('send_form');
    if (!root || !sendForm?.parentElement) return;
    if (root.nextElementSibling !== sendForm) sendForm.parentElement.insertBefore(root, sendForm);
    const above = siblingsAbove(root);
    if (above.length !== watched.length || above.some((n, i) => n !== watched[i])) {
        bandWatch ??= new MutationObserver(dockRoot);
        bandWatch.disconnect();
        for (const n of above) bandWatch.observe(n, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
        watched = above;
    }
    const top = above[above.length - 1];
    const band = !!top && takesRoom(top);
    if (root.classList.contains('qrs-under-band') !== band) root.classList.toggle('qrs-under-band', band);
    const h = band ? `${Math.round(top.getBoundingClientRect().height)}px` : '';
    if (root.style.getPropertyValue('--qrs-band-h') !== h) root.style.setProperty('--qrs-band-h', h);
}

function toggleDrawer() {
    const d = document.getElementById('qrs_drawer');
    if (!d) return;
    if (d.classList.contains('qrs-hidden')) openDrawer(); else closeDrawer();
}
// 휴대폰: 책장 · 그 안의 아래 패널 · QR 기록 · 흔적 정리 창은 머리를 아래로 확 내리면 닫힌다(lib/sheet_drag.js, 닫기는 원래 닫는 길)
const dragged = new WeakSet();
export function dragToClose(panel, zone, close, more = {}) {
    if (!panel || dragged.has(panel)) return;
    dragged.add(panel);
    sheetDrag(panel, { zone, close, ...more });
}

export function openDrawer() {
    const d = document.getElementById('qrs_drawer');
    dragToClose(d, '.qrs-top', closeDrawer, { height: phoneHeightDrag(d) });
    acceptSetDrops(d);
    clearTimeout(drawerParkTimer);
    d.classList.remove('qrs-parked');
    applySavedSize(d);
    renderDrawer();
    d.classList.remove('qrs-hidden');
    d.setAttribute('aria-hidden', 'false');
    document.getElementById('qrs_root')?.classList.add('qrs-open');
    restoreListScroll(d);
    updateChatPad();
}
export function closeDrawer() {
    const d = document.getElementById('qrs_drawer');
    if (!d) return;
    if (!d.classList.contains('qrs-hidden')) rememberListScroll(d);
    stopManaging();   // 다시 열 때 넣기 칸이 열린 채로 남지 않게
    shelfState.editMode = false;
    d.classList.add('qrs-hidden');
    d.setAttribute('aria-hidden', 'true');
    document.getElementById('qrs_root')?.classList.remove('qrs-open');
    d.querySelector('.qrs-sheet')?.remove();
    updateChatPad();
    // 숨긴 카드도 배치 계산엔 끼어 있음(자판이 뜨거나 입력칸이 늘 때마다) → 닫는 움직임이 끝나면 그리기에서 아예 뺌
    clearTimeout(drawerParkTimer);
    drawerParkTimer = setTimeout(() => { if (d.classList.contains('qrs-hidden')) d.classList.add('qrs-parked'); }, 250);
}
let drawerParkTimer = null;

// 다시 열 때 이어서 보기: 닫는 순간 한 번만 적고(스크롤할 때마다 저장하지 않음), 열 때 같은 탭 · 같은 검색어면 그 자리로
function rememberListScroll(d) {
    const top = Math.round(d.querySelector('.qrs-list')?.scrollTop ?? 0);
    const s = S();
    const prev = s.lastScroll;
    if (prev && prev.tab === shelfState.currentTab && prev.q === shelfState.searchText && prev.top === top) return;
    s.lastScroll = { tab: shelfState.currentTab, q: shelfState.searchText, top };
    save();
}
function restoreListScroll(d) {
    const last = S().lastScroll;
    if (!last || last.tab !== shelfState.currentTab || last.q !== shelfState.searchText) return;
    const list = d.querySelector('.qrs-list');
    if (list) list.scrollTop = last.top;
}

// ---------- long press ----------
export function bindPress(node, onTap, onLong) {
    let timer = null, long = false, sx = 0, sy = 0;
    node.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        long = false; sx = e.clientX; sy = e.clientY;
        timer = setTimeout(() => { long = true; navigator.vibrate?.(12); onLong(); }, 450);
    });
    node.addEventListener('pointermove', e => {
        if (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8) clearTimeout(timer);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(ev, () => clearTimeout(timer));
    node.addEventListener('click', e => { e.stopPropagation(); if (long) return; onTap(); });
    node.addEventListener('contextmenu', e => { e.preventDefault(); clearTimeout(timer); if (!long) { long = true; onLong(); } });
}

// ---------- drawer rendering ----------
export function tabsFor(items) {
    const s = S();
    const tabs = [];
    if (s.favorites.length) tabs.push({ id: 'fav', label: '즐겨찾기' });
    if (items.some(i => i.section === 'current')) tabs.push({ id: 'current', label: '이 봇' });
    for (const t of categoryTops()) tabs.push({ id: t.id, label: t.label });
    const catLabels = new Set(categories().map(c => c.label));
    if (items.some(i => i.section === 'general' && !(i.meta && catLabels.has(i.meta.cat)))) tabs.push({ id: 'uncat', label: '미분류' });
    if (items.some(i => i.section === 'world')) tabs.push({ id: 'world', label: '세계관' });
    if (s.recent?.length) tabs.push({ id: 'recent', label: '최근' });
    tabs.push({ id: 'all', label: '전체' });
    return orderTabs(tabs);
}

/** Apply the user's saved order; tabs not in the saved list keep their default spot at the end. */
function orderTabs(tabs, includeHidden = false) {
    const s = S();
    const pos = new Map(s.tabOrder.map((id, i) => [id, i]));
    const sorted = tabs.map((t, i) => ({ t, k: pos.has(t.id) ? pos.get(t.id) : 1000 + i })).sort((a, b) => a.k - b.k).map(x => x.t);
    return includeHidden ? sorted : sorted.filter(t => !s.hiddenTabs.includes(t.id) || t.id === 'all');
}

/** Every tab that can exist, for the order editor. */
function allTabDefs() {
    return [
        { id: 'fav', label: '즐겨찾기' },
        { id: 'current', label: '이 봇' },
        ...categoryTops().map(t => ({ id: t.id, label: t.label })),
        { id: 'uncat', label: '미분류' },
        { id: 'world', label: '세계관' },
        { id: 'recent', label: '최근' },
        { id: 'all', label: '전체' },
    ];
}

function openTabOrderSheet() {
    const s = S();
    const tabs = orderTabs(allTabDefs(), true);
    const sheet = shelfHooks.openSheet(`
      <div class="qrs-detail-name">탭 순서</div>
      <div class="qrs-help">화살표로 순서를 바꾸고, 눈 버튼으로 안 쓰는 탭을 숨길 수 있어요. 즐겨찾기, 최근처럼 카테고리가 아닌 탭은 비어 있으면 보이지 않아요.</div>
      <div class="qrs-order-list">${tabs.map((t, i) => {
        const hidden = s.hiddenTabs.includes(t.id) && t.id !== 'all';
        return `<div class="qrs-order-row ${hidden ? 'qrs-dim' : ''}" data-id="${esc(t.id)}">
          <span class="qrs-order-label">${esc(t.label)}</span>
          <button class="qrs-mini" data-mv="-1" ${i === 0 ? 'disabled' : ''} title="위로"><i class="fa-solid fa-chevron-up"></i></button>
          <button class="qrs-mini" data-mv="1" ${i === tabs.length - 1 ? 'disabled' : ''} title="아래로"><i class="fa-solid fa-chevron-down"></i></button>
          ${t.id === 'all' ? '<span class="qrs-mini qrs-mini-ghost">항상</span>' : `<button class="qrs-mini" data-hide title="${hidden ? '보이기' : '숨기기'}"><i class="fa-solid ${hidden ? 'fa-eye-slash' : 'fa-eye'}"></i></button>`}
        </div>`;
    }).join('')}</div>
      <div class="qrs-actions"><button class="qrs-btn" data-act="reset">기본 순서로</button></div>`);
    const ids = tabs.map(t => t.id);
    sheet.querySelectorAll('.qrs-order-row').forEach(row => {
        const id = row.dataset.id;
        row.querySelectorAll('[data-mv]').forEach(b => b.addEventListener('click', () => {
            const i = ids.indexOf(id), j = i + Number(b.dataset.mv);
            if (j < 0 || j >= ids.length) return;
            [ids[i], ids[j]] = [ids[j], ids[i]];
            s.tabOrder = ids; save(); renderDrawer(); openTabOrderSheet();
        }));
        row.querySelector('[data-hide]')?.addEventListener('click', () => {
            s.hiddenTabs = s.hiddenTabs.includes(id) ? s.hiddenTabs.filter(x => x !== id) : [...s.hiddenTabs, id];
            save(); renderDrawer(); openTabOrderSheet();
        });
    });
    sheet.querySelector('[data-act="reset"]').addEventListener('click', () => {
        s.tabOrder = []; s.hiddenTabs = []; save(); renderDrawer(); openTabOrderSheet();
    });
}

// 초성 찾기: 찾는 글이 자음(ㄱ~ㅎ)만이면 글의 한글 음절을 첫소리로 바꿔 견줌('ㅅㄹ' → '설렘')
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const choOf = t => t.replace(/[가-힣]/g, c => CHO[Math.floor((c.charCodeAt(0) - 0xAC00) / 588)]);
const onlyCho = q => /^[ㄱ-ㅎ\s]+$/.test(q);
/** 소문자로 바꾼 글 hay 에 q 가 있는지(q 가 자음만이면 초성으로) */
// 답 글처럼 긴 글은 초성으로 바꾼 것을 기억해 둠(글자를 칠 때마다 다시 바꾸지 않게). 글이 바뀌면 키가 달라져 새로 만듦
const choMemo = new Map();
function choCached(hay) {
    let c = choMemo.get(hay);
    if (c === undefined) { if (choMemo.size > 2000) choMemo.clear(); choMemo.set(hay, c = choOf(hay)); }
    return c;
}
export const textHas = (hay, q) => hay.includes(q) || (onlyCho(q) && choCached(hay).includes(q));

export function filterItems(items, tab) {
    const s = S();
    const q = shelfState.searchText.trim().toLowerCase();
    if (q) {
        // 찾을 글은 QR 마다 한 번만 만듦(글자 칠 때마다 다시 만들지 않게)
        const cho = onlyCho(q);
        return items.filter(i => {
            const hay = (i._hay ??= [i.qr.label, i.qr.title, i.meta?.name, i.meta?.desc, displayText(i.meta?.name), displayText(i.meta?.desc), i.set.name, i.meta?.cat]
                .map(v => String(v ?? '').toLowerCase()).join('\n'));
            return hay.includes(q) || (cho && (i._cho ??= choOf(hay)).includes(q));
        });
    }
    const catLabels = new Set(categories().map(c => c.label));
    const byKey = () => new Map(items.map(i => [i.key, i]));
    switch (true) {
        case tab === 'fav': { const m = byKey(); return s.favorites.map(k => m.get(k)).filter(Boolean); }
        case tab === 'recent': { const m = byKey(); return (s.recent ?? []).map(k => m.get(k)).filter(Boolean); }
        case tab === 'current': return items.filter(i => i.section === 'current');
        case tab === 'world': return items.filter(i => i.section === 'world');
        case tab === 'uncat': return items.filter(i => i.section === 'general' && !(i.meta && catLabels.has(i.meta.cat)));
        case tab === 'all': return items;
        case tab?.startsWith('cat:'): return items.filter(i => i.section === 'general' && i.meta?.cat === tab.slice(4));
        case tab?.startsWith('grp:'): {
            const inGroup = new Set(categories().filter(c => c.group === tab.slice(4)).map(c => c.label));
            return items.filter(i => i.section === 'general' && inGroup.has(i.meta?.cat));
        }
        default: return items;
    }
}

function groupKey(i, tab) {
    if (tab === 'world') return i.worldName;
    if (tab?.startsWith('grp:') && !shelfState.searchText) return i.meta?.cat;
    if (tab === 'all' || tab === 'current' || shelfState.searchText) return i.set.name;
    return null;
}

const SEARCH_WAIT_MS = 200;
let searchTimer = 0;
export function renderDrawer() {
    const d = document.getElementById('qrs_drawer');
    if (!d) return;
   
    const s = S();
    const items = shelfItems();
    const tabs = tabsFor(items);
    // a category inside a group is a valid tab too (it lives on the second row)
    const validTab = id => tabs.some(t => t.id === id) || (groupOfTab(id) && tabs.some(t => t.id === `grp:${groupOfTab(id)}`));
    if (!shelfState.currentTab || !validTab(shelfState.currentTab)) {
        shelfState.currentTab = validTab(s.lastTab) ? s.lastTab : (tabs.find(t => t.id === 'current') ?? tabs[0]).id;
    }
    const curGroup = groupOfTab(shelfState.currentTab);
    const subTabs = curGroup ? [{ id: `grp:${curGroup}`, label: '전체' }, ...categories().filter(c => c.group === curGroup).map(c => ({ id: `cat:${c.label}`, label: c.label }))] : [];
    const unorganized = items.filter(i => !i.hidden && needsOrganize(i)).length;

    d.innerHTML = `
      <div class="qrs-top">
        <div class="qrs-search"><i class="fa-solid fa-magnifying-glass"></i>
          <input type="search" placeholder="QR 검색 (이름, 설명, 세트)" value="${esc(shelfState.searchText)}"></div>
        <button class="qrs-icon-btn qrs-target ${getTarget() ? 'on' : ''}" title="QR 대상: ${esc(getTarget() || cardName() || '봇카드')} (눌러서 바꾸기)"><i class="fa-solid fa-masks-theater"></i>${getTarget() ? '<span class="qrs-dot"></span>' : ''}<span class="qrs-btn-name">대상</span></button>
        <button class="qrs-icon-btn qrs-sendmode ${s.sendMode ? 'on' : ''}" title="${s.sendMode ? 'send 모드: /gen을 /send와 /trigger로 바꿔서 실행해요 (누르면 gen 모드로 바뀌어요)' : 'gen 모드: QR을 원래대로 실행해요 (누르면 send 모드로 바뀌어요)'}"><i class="fa-solid ${s.sendMode ? 'fa-paper-plane' : 'fa-bolt'}"></i><span class="qrs-btn-name">${s.sendMode ? 'send' : 'gen'}</span></button>
        <button class="qrs-icon-btn" data-act="archive" title="QR 기록 (이 채팅에서 쓴 QR 답)"><i class="fa-solid fa-box-archive"></i><span class="qrs-btn-name">기록</span></button>
        <button class="qrs-icon-btn ${shelfState.editMode ? 'on' : ''}" data-act="editmode" title="${shelfState.editMode ? '고치기 끝내기' : 'QR 고치기'}"><i class="fa-solid fa-pen"></i><span class="qrs-btn-name">고치기</span></button>
        <button class="qrs-icon-btn ${shelfState.adding ? 'on' : ''}" data-act="manage" title="${shelfState.adding ? '넣기 끝내기' : 'QR 넣기'}"><i class="fa-solid fa-folder-plus"></i><span class="qrs-btn-name">넣기</span></button>
        <button class="qrs-icon-btn" data-act="settings" title="정리와 설정"><i class="fa-solid fa-gear"></i><span class="qrs-btn-name">설정</span></button>
      </div>
      ${shelfState.editMode ? '<div class="qrs-banner"><span>고칠 QR을 눌러 주세요.</span><button class="qrs-mini" data-act="endedit">끝내기</button></div>' : ''}
      ${shelfState.adding ? managePanelHtml() : ''}
      ${unorganized ? `<div class="qrs-banner"><span>아직 정리 안 된 QR <b>${unorganized}</b>개</span><button class="qrs-mini" data-act="organize"><i class="fa-solid fa-wand-magic-sparkles"></i> 한방 정리</button></div>` : ''}
      <div class="qrs-tabs">${pickButtonHtml()}${tabs.map(t => `<button class="qrs-tab ${(t.id === shelfState.currentTab || (curGroup && t.id === `grp:${curGroup}`)) && !shelfState.searchText ? 'on' : ''}" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('')}<button class="qrs-tab qrs-tab-edit" data-act="taborder" title="탭 순서 바꾸기"><i class="fa-solid fa-arrow-down-up-across-line"></i></button></div>
      ${subTabs.length ? `<div class="qrs-tabs qrs-subtabs">${subTabs.map(t => `<button class="qrs-tab ${t.id === shelfState.currentTab && !shelfState.searchText ? 'on' : ''}" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>` : ''}
      <div class="qrs-list"></div>`;

    const input = d.querySelector('.qrs-search input');
    // 글자마다 목록을 통째로 다시 만들지 않게 0.2초 묶음(QR 기록 검색과 같음). 그 사이 책장을 다시 그렸으면 옛 목록은 그리지 않음
    input.addEventListener('input', () => {
        shelfState.searchText = input.value;
        d.querySelectorAll('.qrs-tab').forEach(b => b.classList.toggle('on', !shelfState.searchText && b.dataset.tab === shelfState.currentTab));
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => { if (input.isConnected) renderList(d, items); }, SEARCH_WAIT_MS);
    });
    bindListTouch(d.querySelector('.qrs-list'));
    d.querySelector('.qrs-sendmode').addEventListener('click', () => { s.sendMode = !s.sendMode; save(); renderDrawer(); toastr.info(s.sendMode ? 'send 모드: QR 내용을 내 메시지로 보내서 답을 받아요. 그 메시지는 답이 오면 지워져요.' : 'gen 모드: QR 내용을 내 메시지로 보내지 않고 답만 받아요.'); });
    d.querySelector('.qrs-target').addEventListener('click', shelfHooks.openTargetSheet);
    d.querySelector('[data-act="archive"]').addEventListener('click', () => { closeDrawer(); void shelfHooks.openPanel(); });
    d.querySelector('[data-act="settings"]').addEventListener('click', shelfHooks.openSettingsSheet);
    d.querySelector('[data-act="manage"]').addEventListener('click', () => { if (shelfState.adding) stopManaging(); else { shelfState.adding = true; shelfState.editMode = false; } renderDrawer(); });
    d.querySelector('[data-act="editmode"]').addEventListener('click', () => { shelfState.editMode = !shelfState.editMode; stopManaging(); renderDrawer(); });
    d.querySelector('[data-act="endedit"]')?.addEventListener('click', () => { shelfState.editMode = false; renderDrawer(); });
    d.classList.toggle('qrs-editmode', shelfState.editMode);
    bindManagePanel(d);
    d.querySelector('[data-act="organize"]')?.addEventListener('click', () => organize(false));
    d.querySelector('[data-act="taborder"]').addEventListener('click', openTabOrderSheet);
    d.querySelector('[data-act="pick"]')?.addEventListener('click', () => pickQr(d, items));
    d.querySelectorAll('.qrs-tab[data-tab]').forEach(b => b.addEventListener('click', () => {
        const before = groupOfTab(shelfState.currentTab);
        shelfState.currentTab = b.dataset.tab; s.lastTab = shelfState.currentTab; save();
        shelfState.searchText = '';
        clearTimeout(searchTimer);

        // the second row depends on the group, so redraw when the group changes
        if (groupOfTab(shelfState.currentTab) !== before || before) { renderDrawer(); return; }
        input.value = '';
        d.querySelectorAll('.qrs-tab[data-tab]').forEach(x => x.classList.toggle('on', x === b));
        renderList(d, items);
    }));
    renderList(d, items);
    addResizeEdges(d);
}

// ---------- 아무 QR 하나 뽑기: 어느 탭에서 눌러도 책장 전체(검색 중이면 검색 결과)에서, 제외한 카테고리만 빼고 ----------
const PICK_TEXT = {
    button: '아무 QR 하나 뽑기',
    run: '돌리기',
    again: '다시 뽑기',
    close: '닫기',
    view: '보기',
    empty: '뽑을 QR이 없어요.',
    exclude: '제외',
    excludeHelp: '체크를 푼 카테고리에서는 뽑지 않아요. 책장 목록에는 그대로 보여요.',
    allExcluded: '체크한 카테고리에 뽑을 QR이 없어요.',
};
/** 고치기가 켜져 있으면 카드를 눌러도 실행되지 않으므로 주사위를 두지 않음 */
function pickButtonHtml() {
    if (shelfState.editMode) return '';
    return `<button class="qrs-tab qrs-tab-edit qrs-tab-pick" data-act="pick" title="${PICK_TEXT.button}" aria-label="${PICK_TEXT.button}"><i class="fa-solid fa-dice"></i></button>`;
}
/** 뽑기에서 그 QR 이 든 자리(탭을 나누는 기준과 같음) */
function pickSpot(item, catLabels) {
    if (item.section !== 'general') return item.section;
    return catLabels.has(item.meta?.cat) ? `cat:${item.meta.cat}` : 'uncat';
}
const catLabelSet = () => new Set(categories().map(c => c.label));
/** exceptKey 는 '다시 뽑기'에서 방금 것 */
function pickQr(d, items, exceptKey = null) {
    const found = filterItems(items, 'all');
    if (!found.length) { toastr.info(PICK_TEXT.empty); return; }
    const labels = catLabelSet(), excluded = new Set(S().pickExcluded);
    const pool = found.filter(i => !excluded.has(pickSpot(i, labels)));
    if (!pool.length) { showPick(d, items, null); return; }
    const rest = pool.length > 1 ? pool.filter(i => i.key !== exceptKey) : pool;
    showPick(d, items, rest[Math.floor(Math.random() * rest.length)]);
}
/** 뽑은 QR 이 어느 세트 · 어느 카테고리인지(QR 보기 창 머리와 같은 형식, '칸' 없이) */
function pickPlace(item) {
    const cat = item.meta?.cat;
    return `${esc(item.set.name)} 세트${cat ? `<span class="qrs-detail-sep" aria-hidden="true">|</span>${esc(cat)}` : ''}`;
}
/** 제외 목록의 줄 묶음: 카테고리 묶음, 묶음 없는 카테고리, 미분류 · 이 봇 · 세계관. QR 이 없는 자리는 뺌 */
function pickExcludeGroups(items) {
    const labels = catLabelSet(), counts = new Map();
    for (const i of items) {
        const spot = pickSpot(i, labels);
        counts.set(spot, (counts.get(spot) ?? 0) + 1);
    }
    const tops = [
        ...categoryTops().map(t => (t.cats
            ? { label: t.label, spots: t.cats.map(c => ({ id: `cat:${c}`, label: c })) }
            : { spots: [{ id: t.id, label: t.label }] })),
        { spots: [{ id: 'uncat', label: '미분류' }] },
        { spots: [{ id: 'current', label: '이 봇' }] },
        { spots: [{ id: 'world', label: '세계관' }] },
    ];
    return tops
        .map(t => ({ ...t, spots: t.spots.filter(x => counts.has(x.id)).map(x => ({ ...x, count: counts.get(x.id) })) }))
        .filter(t => t.spots.length);
}
/** 뽑힌 칸 아래에 펼치는 제외 목록. 체크를 바꾸면 바로 저장 */
function pickExcludeList(items) {
    const groups = pickExcludeGroups(items);
    const row = x => `<label class="qrs-pick-row"><input type="checkbox" data-spot="${esc(x.id)}"><span>${esc(x.label)}</span><small>${x.count}</small></label>`;
    const box = el(`<div class="qrs-pick-list">
        <div class="qrs-pick-help">${PICK_TEXT.excludeHelp}</div>
        <div class="qrs-pick-scroll">${groups.map(g => `<div class="qrs-pick-group ${g.label ? 'has-title' : ''}">
          ${g.label ? `<label class="qrs-pick-row qrs-pick-title"><input type="checkbox" data-all><span>${esc(g.label)}</span></label>` : ''}
          <div class="qrs-pick-spots">${g.spots.map(row).join('')}</div>
        </div>`).join('')}</div>
      </div>`);
    const paint = () => {
        const excluded = new Set(S().pickExcluded);
        for (const input of box.querySelectorAll('[data-spot]')) {
            input.checked = !excluded.has(input.dataset.spot);
            input.parentElement.classList.toggle('is-off', !input.checked);
        }
        for (const all of box.querySelectorAll('[data-all]')) {
            all.checked = [...all.closest('.qrs-pick-group').querySelectorAll('[data-spot]')].every(x => x.checked);
        }
    };
    box.addEventListener('change', e => {
        const all = e.target.closest('[data-all]');
        const changed = all ? [...all.closest('.qrs-pick-group').querySelectorAll('[data-spot]')] : [e.target];
        const ids = changed.map(x => x.dataset.spot), rest = S().pickExcluded.filter(id => !ids.includes(id));
        S().pickExcluded = e.target.checked ? rest : [...rest, ...ids];
        save();
        paint();
    });
    paint();
    return box;
}
/** 뽑은 QR 을 목록 위 한 칸으로. 돌리기는 카드를 누른 것과 같은 runQr. item 이 없으면(모두 제외) 제외 목록만 펼쳐 둠 */
function showPick(d, items, item) {
    const before = d.querySelector('.qrs-pick');
    const keepOpen = !item || !!before?.querySelector('.qrs-pick-list');
    before?.remove();
    const desc = item ? displayText(item.meta?.desc || item.meta?.name || '') : '';
    const name = item ? `${esc(item.qr.label || '(이름 없음)')}<span class="qrs-pick-set">${pickPlace(item)}</span>` : PICK_TEXT.allExcluded;
    const card = el(`<div class="qrs-pick">
        <div class="qrs-pick-text">
          <div class="qrs-pick-name">${name}</div>
          ${desc ? `<div class="qrs-pick-desc">${esc(desc)}</div>` : ''}
        </div>
        <div class="qrs-pick-acts">
          ${item ? `<button class="qrs-mini" data-act="pick-view"><i class="fa-solid fa-eye"></i> ${PICK_TEXT.view}</button>
          <button class="qrs-mini" data-act="pick-run"><i class="fa-solid fa-play"></i> ${PICK_TEXT.run}</button>` : ''}
          <button class="qrs-mini" data-act="pick-again"><i class="fa-solid fa-dice"></i> ${PICK_TEXT.again}</button>
          <button class="qrs-mini" data-act="pick-exclude" aria-expanded="false"><i class="fa-solid fa-filter"></i> ${PICK_TEXT.exclude}</button>
          <button class="qrs-mini qrs-pick-close" data-act="pick-close" title="${PICK_TEXT.close}" aria-label="${PICK_TEXT.close}"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>`);
    const closeButton = card.querySelector('[data-act="pick-close"]'), excludeButton = card.querySelector('[data-act="pick-exclude"]');
    const toggleExclude = () => {
        const open = !card.querySelector('.qrs-pick-list');
        // × 는 접힌 칸의 세로 가운데에 있으므로, 펼쳐도 그 자리에 머물게
        closeButton.style.top = open ? `${closeButton.offsetTop}px` : '';
        if (open) card.append(pickExcludeList(items)); else card.querySelector('.qrs-pick-list').remove();
        card.classList.toggle('qrs-pick-open', open);
        excludeButton.setAttribute('aria-expanded', String(open));
    };
    card.querySelector('[data-act="pick-view"]')?.addEventListener('click', () => openView(item));
    card.querySelector('[data-act="pick-run"]')?.addEventListener('click', () => runQr(item));
    card.querySelector('[data-act="pick-again"]').addEventListener('click', () => pickQr(d, items, item?.key));
    closeButton.addEventListener('click', () => card.remove());
    excludeButton.addEventListener('click', toggleExclude);
    d.querySelector('.qrs-list').before(card);
    if (keepOpen) toggleExclude();
}

export function cardHtml(i) {
    const fav = S().favorites.includes(i.key);
    const label = i.qr.label || '(이름 없음)';
    const name = i.meta?.name ? displayText(i.meta.name) : '';
    const desc = i.meta?.desc ? displayText(i.meta.desc) : '';
    // every card gets a subtitle. A label with words already names the button, so the line
    // under it says what it does; an emoji-only label gets the organized name there instead.
    const wordy = /[\p{L}\p{N}]/u.test(label.replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}/gu, ''));
    const sub = (wordy ? desc || name : name || desc) || i.qr.title || '아직 정리 전이에요';
    const extra = !wordy && name && desc ? desc : '';            // large cards only
    const tag = wordy ? (name.match(/\((한국어|영어|일본어|중국어|영\/한|중\/한|일\/한)\)\s*$/)?.[0] ?? '') : '';
    const showTag = tag && !label.includes(tag);
    return `<div class="qrs-card ${i.qr.isHidden ? 'qrs-dim' : ''} ${fav ? 'is-fav' : ''}" data-key="${esc(i.key)}" title="${esc(desc || i.qr.title || '')}">
        ${fav ? '<span class="qrs-fav-dot fa-solid fa-star"></span>' : ''}
        <button type="button" class="qrs-view" title="내용 보기" aria-label="내용 보기"><i class="fa-regular fa-eye"></i></button>
        <div class="qrs-card-label">${esc(label)}${showTag ? ` <span class="qrs-card-tag">${esc(tag)}</span>` : ''}</div>
        <div class="qrs-card-name qrs-card-sub ${i.meta ? '' : 'qrs-card-none'}">${esc(sub)}</div>
        ${extra ? `<div class="qrs-card-desc">${esc(extra)}</div>` : ''}
      </div>`;
}

export function renderList(d, items) {
    const list = d.querySelector('.qrs-list');
    const shown = filterItems(items, shelfState.currentTab);
    if (!shown.length) {
        list.innerHTML = `<div class="qrs-empty">${shelfState.searchText ? '검색 결과가 없어요.' : '여기는 아직 비어 있어요.'}</div>`;
        return;
    }
    const groups = new Map();
    for (const i of shown) {
        const g = groupKey(i, shelfState.currentTab) ?? '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(i);
    }
    const canSort = !shelfState.searchText && shelfState.currentTab !== 'recent'; // the recent tab is always newest-first
    list.innerHTML = [...groups].map(([g, arr]) => {
        const orderKey = `${shelfState.currentTab}|${g}`;
        const sorted = canSort && shelfState.currentTab !== 'fav' ? sortCards(arr, orderKey) : arr;
        return `${g ? `<div class="qrs-group-title">${esc(g)} <span>${sorted.length}</span></div>` : ''}
        <div class="qrs-grid" data-order-key="${esc(orderKey)}">${sorted.map(cardHtml).join('')}</div>`;
    }).join('');
    const byKey = new Map(shown.map(i => [i.key, i]));
    list.querySelectorAll('.qrs-card').forEach(card => {
        const item = byKey.get(card.dataset.key);
        const grid = card.parentElement;
        bindCard(card, () => (shelfState.editMode ? shelfHooks.openQuickEdit(item) : runQr(item)), () => {}, canSort && !shelfState.editMode ? () => saveCardOrder(grid) : null);
        const view = card.querySelector('.qrs-view');
        for (const ev of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart']) view.addEventListener(ev, e => e.stopPropagation());
        view.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); openView(item); });
    });
}

export function renderFavStrip() {
    const strip = document.getElementById('qrs_favstrip');
    if (!strip) return;
    const s = S();
    if (!s.favRows || !s.favorites.length || !shelfState.qrApi) { strip.innerHTML = ''; strip.classList.add('qrs-hidden'); updateChatPad(); return; }
    const items = collect();
    const all = new Map(items.map(i => [i.key, i]));
    const favs = s.favorites.map(k => all.get(k) ?? findItemAnySection(k)).filter(Boolean);
    strip.classList.toggle('qrs-hidden', !favs.length);
    strip.innerHTML = favs.map(i => `<button class="qrs-favchip" data-key="${esc(i.key)}">${esc(i.qr.label)}</button>`).join('');
    const byKey = new Map(favs.map(i => [i.key, i]));
    strip.querySelectorAll('.qrs-favchip').forEach(b => {
        const item = byKey.get(b.dataset.key);
        bindPress(b, () => runQr(item), () => {});
    });
    updateChatPad();
}
/**
 * 떠 있는 즐겨찾기 줄이 마지막 메시지를 가리지 않게 채팅 아래에 자리를 둠.
 * CSS :has() 로 하면 책장을 열고 닫을 때마다 페이지 전체 모양을 다시 계산해서(휴대폰에서 버벅임) #chat 의 class 로 함.
 */
function updateChatPad() {
    const strip = document.getElementById('qrs_favstrip');
    const open = document.getElementById('qrs_root')?.classList.contains('qrs-open');
    const on = !!strip && !open && !strip.classList.contains('qrs-hidden') && strip.childElementCount > 0 && S().favRows > 0;
    const chat = document.getElementById('chat');
    if (chat && chat.classList.contains('qrs-favpad') !== on) chat.classList.toggle('qrs-favpad', on);
}

// ── 책장 안 패널 · 정리 창 · 기록 창의 높이 ──
// 새 막대를 붙이지 않는다(위에 있는 막대와 겹쳐 보였다): 휴대폰은 창 머리를 위아래로 끌기(내려 닫기와 같은 손짓, sheetDrag 의 height),
// PC 는 창의 위 · 아래 가장자리를 끌기(가장자리에 가면 커서만 바뀜). 맞춘 높이는 창 종류마다 이 기기에 기억한다.
const panelHeightKey = kind => `qrShelf.panelH.${kind}.${matchMedia(PHONE).matches ? 'phone' : 'pc'}`;
const EDGE_PX = 6, MIN_PANEL_H = 160;
/** panel 의 높이 패널(sheetDrag 의 height 형식). room(): 늘릴 수 있는 가장 큰 높이 */
export function panelHeight(panel, kind, room) {
    const set = px => { panel.style.height = px ? `${px}px` : ''; panel.style.maxHeight = px ? `${px}px` : ''; };
    const saved = readJson(panelHeightKey(kind));
    if (saved > 0) set(Math.min(saved, room()));
    return { get: () => panel.offsetHeight, set, min: () => MIN_PANEL_H, max: room, done: px => writeJson(panelHeightKey(kind), Math.round(px)) };
}
/**
 * PC: 위 가장자리(centered 면 아래 가장자리도)를 끌어 높이를 바꾼다. 가운데 놓인 창은 위 · 아래가 같이 움직여 끈 만큼의 두 배.
 * 끌 자리를 따로 두지 않고 창 안에서 가장자리 몇 px 에 누른 것만 받는다(글을 고르거나 스크롤하는 것과 겹치지 않게)
 */
export function edgeHeight(panel, size, { centered = false } = {}) {
    if (matchMedia(PHONE).matches) return;
    const sideAt = e => {
        const r = panel.getBoundingClientRect();
        if (e.clientY - r.top < EDGE_PX) return 'top';
        if (centered && r.bottom - e.clientY < EDGE_PX) return 'bottom';
        return null;
    };
    const mark = side => {
        panel.style.cursor = side ? 'ns-resize' : '';
        panel.classList.toggle('qrs-at-top', side === 'top');
        panel.classList.toggle('qrs-at-bottom', side === 'bottom');
    };
    panel.addEventListener('pointermove', e => { if (!e.buttons) mark(sideAt(e)); });
    panel.addEventListener('pointerleave', e => { if (!e.buttons) mark(null); });
    panel.addEventListener('pointerdown', e => {
        const side = e.button === 0 ? sideAt(e) : null;
        if (!side) return;
        e.preventDefault(); e.stopPropagation();
        const y0 = e.clientY, h0 = panel.offsetHeight, k = centered ? 2 : 1;
        const move = ev => {
            const dy = (side === 'top' ? y0 - ev.clientY : ev.clientY - y0) * k;
            size.set(Math.round(Math.min(Math.max(h0 + dy, size.min()), size.max())));
        };
        const up = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); size.done(panel.offsetHeight); mark(null); };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
    });
}
