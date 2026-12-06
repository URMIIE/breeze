// 책장 화면: 입력창 위 손잡이 · 아이콘, 탭 · 검색 · 카드 그리기, 아무 QR 뽑기, 책장 크기, QR 보기 창, 카드 누르기 · 순서, 즐겨찾기 줄
import { sheetDrag } from '../lib/sheet_drag.js';
import { esc } from '../lib/util.js';
import { el, S, save, displayText, getTarget, ctx, hash, shelfState, shelfHooks } from './state.js';
import { categoryTops, categories, groupOfTab, cardName, currentAvatar, charNameByAvatar, collect } from './data.js';
import { findItemAnySection } from './messages.js';
import { acceptSetDrops, stopManaging, shelfItems, managePanelHtml, bindManagePanel } from './add-qr.js';
import { needsOrganize, organize } from './organize.js';
import { runQr, autoAside } from './run.js';

// ---------- UI: root, handle, icon ----------
export function buildRoot() {
    if (document.getElementById('qrs_root')) return;
    const form = document.getElementById('form_sheld');
    const sendForm = document.getElementById('send_form');
    if (!form || !sendForm) return;
    const root = el(`<div id="qrs_root" data-bl-native-ext-colors>
        <div id="qrs_drawer" class="qrs-hidden" aria-hidden="true"></div>
        <div id="qrs_handle" title="QR 책장 (탭해서 열기)"><span class="qrs-pill"></span></div>
        <div id="qrs_favstrip"></div>
    </div>`);
    form.insertBefore(root, sendForm);
    // re-check the handle spot when other extensions add or remove their own handles
    // (also when they are switched on/off: that only changes their style, so watch attributes too)
    const recheck = () => { const p = handlePos(); if (document.body.dataset.qrsHandlePos !== p) document.body.dataset.qrsHandlePos = p; };
    new MutationObserver(recheck).observe(form, { childList: true, subtree: false, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    for (const sel of OTHER_HANDLES) {
        const n = document.querySelector(sel);
        if (n && !n.dataset.qrsWatched) {
            n.dataset.qrsWatched = '1';
            new MutationObserver(recheck).observe(n, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
        }
    }
    // 이름을 모르는 손잡이: 입력 칸 둘레에 요소가 붙거나 입력 칸이 여닫힐 때(움직임이 끝난 뒤) 다시 잰다
    const later = () => setTimeout(recheck, 400);
    new MutationObserver(later).observe(form.parentElement, { childList: true });
    new MutationObserver(later).observe(form, { attributes: true, attributeFilter: ['inert'] });
    // the other player may be created after us
    new MutationObserver(() => {
        for (const sel of OTHER_HANDLES) {
            const n = document.querySelector(sel);
            if (n && !n.dataset.qrsWatched) {
                n.dataset.qrsWatched = '1';
                new MutationObserver(recheck).observe(n, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
            }
        }
        recheck();
    }).observe(form, { childList: true });
    root.querySelector('#qrs_handle').addEventListener('click', toggleDrawer);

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

/** Other extensions that also dock a centered handle above the input bar. */
const OTHER_HANDLES = ['#vc_player'];
function handlePos() {
    const pos = S().handlePos || 'auto';
    if (pos !== 'auto') return pos;
    // share the spot politely: if another extension shows a handle in the middle, move ours to the left
    return OTHER_HANDLES.some(sel => {
        const n = document.querySelector(sel);
        return n && getComputedStyle(n).display !== 'none';
    }) || centerTaken() ? 'left' : 'center';
}

/** 손잡이가 놓일 가운데 자리에 다른 작은 누르는 것이 있는지(이름을 모르는 손잡이도 자리로 알아본다) */
function centerTaken() {
    const root = document.getElementById('qrs_root'), handle = document.getElementById('qrs_handle'), chat = document.getElementById('chat');
    if (!root || !handle || !chat) return false;
    const r = handle.getBoundingClientRect(), box = root.getBoundingClientRect();
    if (!r.height) return false;
    return document.elementsFromPoint(box.left + box.width / 2, r.top + r.height / 2).some(n => !root.contains(n) && !n.contains(root) && !chat.contains(n) && !n.contains(chat)
        && n.getBoundingClientRect().height <= 60);
}

function toggleDrawer() {
    const d = document.getElementById('qrs_drawer');
    if (!d) return;
    if (d.classList.contains('qrs-hidden')) openDrawer(); else closeDrawer();
}
// 휴대폰: 책장 · 그 안의 아래 판 · QR 기록 · 흔적 정리 창은 머리를 아래로 확 내리면 닫힌다(lib/sheet_drag.js, 닫기는 원래 닫는 길)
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

// 다시 열 때 이어서 보기: 닫는 순간 한 번만 적고(굴릴 때마다 저장하지 않음), 열 때 같은 탭 · 같은 검색어면 그 자리로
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
      <div class="qrs-help">화살표로 순서를 바꾸고, 눈 버튼으로 안 쓰는 탭을 숨겨요. 비어 있는 탭은 원래 안 보여요.</div>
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
// 답 글처럼 긴 글은 초성으로 바꾼 것을 기억해 둠(글자를 칠 때마다 다시 바꾸지 않게). 글이 바뀌면 열쇠가 달라져 새로 만듦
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
        <button class="qrs-icon-btn qrs-sendmode ${s.sendMode ? 'on' : ''}" title="${s.sendMode ? 'send 모드: /send + /trigger로 실행 중 (눌러서 gen으로)' : 'gen 모드: 원래대로 실행 중 (눌러서 send로)'}"><i class="fa-solid ${s.sendMode ? 'fa-paper-plane' : 'fa-bolt'}"></i><span class="qrs-btn-name">${s.sendMode ? 'send' : 'gen'}</span></button>
        <button class="qrs-icon-btn" data-act="archive" title="QR 기록 (이 채팅에서 쓴 QR 답)"><i class="fa-solid fa-box-archive"></i><span class="qrs-btn-name">기록</span></button>
        <button class="qrs-icon-btn ${shelfState.editMode ? 'on' : ''}" data-act="editmode" title="${shelfState.editMode ? '고치기 끝내기' : 'QR 고치기'}"><i class="fa-solid fa-pen"></i><span class="qrs-btn-name">고치기</span></button>
        <button class="qrs-icon-btn ${shelfState.adding ? 'on' : ''}" data-act="manage" title="${shelfState.adding ? '넣기 끝내기' : 'QR 넣기'}"><i class="fa-solid fa-folder-plus"></i><span class="qrs-btn-name">넣기</span></button>
        <button class="qrs-icon-btn" data-act="settings" title="정리와 설정"><i class="fa-solid fa-gear"></i><span class="qrs-btn-name">설정</span></button>
      </div>
      ${shelfState.editMode ? '<div class="qrs-banner"><span>고칠 QR을 누르세요.</span><button class="qrs-mini" data-act="endedit">끝내기</button></div>' : ''}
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
    d.querySelector('.qrs-sendmode').addEventListener('click', () => { s.sendMode = !s.sendMode; save(); renderDrawer(); toastr.info(s.sendMode ? 'send 모드: /gen QR을 /send + /trigger로 보내요.' : 'gen 모드: 원래대로 실행해요.'); });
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
    excludeHelp: '체크를 끈 카테고리는 뽑지 않아요. 책장 목록에는 그대로 보여요.',
    allExcluded: '제외한 카테고리뿐이에요.',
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
/** 뽑은 QR 이 어느 세트 · 어느 카테고리인지(QR 보기 창 머리와 같은 꼴, '칸' 없이) */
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

// ---------- 책장 크기: 넓은 화면은 옆 · 위 가장자리를 끌어서, 휴대폰은 위 머리를 끌어서(기기마다 기억) ----------
const PC_SIZE_KEY = 'qrShelf.pcSize';
const PHONE_HEIGHT_KEY = 'qrShelf.phoneHeight';
export const PHONE = '(max-width: 768px)';
function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
function writeJson(key, v) {
    try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장소가 막혀 있으면 이번만 */ }
}
const maxShelfHeight = () => Math.round(window.innerHeight * 0.9);
// '책장 높이' CSS 가 max-height 로도 묶어 두어서, 높이만 바꾸면 그 값에 막혀 늘지 않았다 → 둘 다 같은 값으로
function setShelfPx(d, px) {
    d.style.height = px ? `${px}px` : '';
    d.style.maxHeight = px ? `${px}px` : '';
}
/** 기억해 둔 크기를 책장에 입힘(없으면 '책장 높이' 고르기 값대로 CSS 가 정함) */
function applySavedSize(d) {
    setShelfPx(d, 0); d.style.width = ''; d.style.bottom = '';
    d.classList.remove('qrs-sized');
    if (matchMedia(PHONE).matches) {
        const h = readJson(PHONE_HEIGHT_KEY);
        if (h > 0) setShelfPx(d, Math.min(h, maxShelfHeight()));
        return;
    }
    const sz = readJson(PC_SIZE_KEY);
    if (!sz) return;
    if (sz.h > 0) setShelfPx(d, Math.min(sz.h, maxShelfHeight()));
    if (Number.isFinite(sz.b)) d.style.bottom = `${sz.b}px`;
    if (sz.w > 0) { d.style.width = `${Math.min(sz.w, d.parentElement?.clientWidth || sz.w)}px`; d.classList.add('qrs-sized'); }
}
function clearSavedSize() {
    const sz = readJson(PC_SIZE_KEY);
    writeJson(PC_SIZE_KEY, sz?.w ? { w: sz.w, ...(Number.isFinite(sz.b) ? { b: sz.b } : {}) } : null);
    writeJson(PHONE_HEIGHT_KEY, null);
    const d = document.getElementById('qrs_drawer');
    if (d) applySavedSize(d);
}
/** 렌더가 책장 안을 통째로 다시 쓰므로 그릴 때마다 가장자리를 다시 붙인다. 네 면 · 네 모서리 어디를 잡아도 크기가 바뀜 */
const RESIZE_SIDES = ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
function addResizeEdges(d) {
    for (const side of RESIZE_SIDES) {
        const edge = el(`<div class="qrs-rz qrs-rz-${side}" data-side="${side}"></div>`);
        edge.addEventListener('pointerdown', e => startEdgeDrag(e, d, side));
        d.append(edge);
    }
}
const MIN_SHELF_H = 180, MIN_SHELF_W = 320;
/**
 * 책장은 입력창 위에 아래 끝을 대고 서 있다(bottom 기준).
 * 위 면: 아래 끝은 그대로, 높이만. 아래 면: 아래 끝(bottom)을 옮기고 위 끝은 그대로(높이도 같이). 화면 위 · 아래 밖으로는 안 나감.
 * 옆 면: 가운데 둔 채로 넓어지므로 한쪽을 끈 만큼 양쪽이 같이 움직인다.
 */
function startEdgeDrag(e, d, side) {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, w0 = d.offsetWidth, h0 = d.offsetHeight;
    const rect = d.getBoundingClientRect();
    const b0 = parseFloat(getComputedStyle(d).bottom) || 0;
    const maxW = d.parentElement?.clientWidth || window.innerWidth;
    const move = ev => {
        const dy = ev.clientY - y0;
        if (side.startsWith('top')) {
            const room = rect.bottom;   // 위 끝이 화면 위를 넘지 않게
            setShelfPx(d, Math.min(Math.max(h0 - dy, MIN_SHELF_H), maxShelfHeight(), room));
        } else if (side.startsWith('bottom')) {
            const down = Math.min(Math.max(dy, MIN_SHELF_H - h0), window.innerHeight - rect.bottom);
            setShelfPx(d, h0 + down);
            d.style.bottom = `${b0 - down}px`;
        }
        if (side.endsWith('left') || side.endsWith('right')) {
            const dx = side.endsWith('left') ? x0 - ev.clientX : ev.clientX - x0;
            d.style.width = `${Math.min(Math.max(w0 + dx * 2, MIN_SHELF_W), maxW)}px`;
            d.classList.add('qrs-sized');
        }
    };
    const up = () => {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
        const sz = readJson(PC_SIZE_KEY) || {};
        if (side !== 'left' && side !== 'right') sz.h = d.offsetHeight;
        if (side.startsWith('bottom')) sz.b = parseFloat(d.style.bottom) || 0;
        if (side !== 'top' && side !== 'bottom') sz.w = d.offsetWidth;
        writeJson(PC_SIZE_KEY, sz);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
}
/** 휴대폰: 머리를 조금 끌면 높이가 바뀌고, 확 내리거나 가장 낮은 높이 아래로 멀리 내리면 닫힘(sheetDrag) */
function phoneHeightDrag(d) {
    return {
        get: () => d.offsetHeight,
        set: px => setShelfPx(d, px),
        min: () => 200,
        max: maxShelfHeight,
        done: px => writeJson(PHONE_HEIGHT_KEY, Math.round(px)),
    };
}

const SIZE_KEY = 'qrShelf.cardSize';
/** Card size is per device (phone and PC usually want different sizes). */
export function getCardSize() {
    try { return localStorage.getItem(SIZE_KEY) || 'normal'; } catch { return 'normal'; }
}
export function setCardSize(v) {
    try { localStorage.setItem(SIZE_KEY, v); } catch { /* private mode etc. */ }
    applyCardSize();
}
function applyCardSize() {
    const root = document.getElementById('qrs_root');
    root?.setAttribute('data-card-size', getCardSize());
    root?.setAttribute('data-height', getShelfHeight());
}

const HEIGHT_KEY = 'qrShelf.height';
/** How tall the open shelf gets; per device like the card size. */
/** 가장자리를 끌어 맞춘 높이가 있는지(이 기기) */
export function hasSavedHeight() {
    return matchMedia(PHONE).matches ? readJson(PHONE_HEIGHT_KEY) > 0 : readJson(PC_SIZE_KEY)?.h > 0;
}
export function getShelfHeight() {
    try { return localStorage.getItem(HEIGHT_KEY) || 'half'; } catch { return 'half'; }
}
export function setShelfHeight(v) {
    if (v === 'custom') return;   // 끌어 맞춘 크기 그대로
    try { localStorage.setItem(HEIGHT_KEY, v); } catch { /* ignore */ }
    applyCardSize();
    clearSavedSize();   // 고른 높이가 끌어 둔 크기에 가려지지 않게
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

/** QR 제목 칸에 적힌 출처(주소)와 그 앞 글(링크 이름). 제목 칸은 실리태번 QR 의 것이라 읽기만 한다 */
function titleSource(qr) {
    const title = String(qr.title ?? '');
    const src = title.match(/https?:\/\/\S+/)?.[0] ?? '';
    const rest = title.replace(/https?:\/\/\S+/, '').replace(/^\s*출처\s*:\s*/, '').replace(/[「」]/g, '').trim();
    return { src, name: src ? rest : '', note: src ? '' : rest };
}
/** 출처: 책장에서 넣은 것(meta.src)이 먼저, 없으면 제목 칸의 주소 */
function sourceOf(item) {
    const meta = S().meta[item.key] ?? {};
    if (meta.src) return { src: meta.src, name: meta.srcName || '' };
    const t = titleSource(item.qr);
    return { src: t.src, name: t.name };
}
const hostOf = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };

/**
 * QR 하나를 보는 창: 무엇인지 · 출처 · 실행과 고치기 · 명령 전체 · 이름과 분류 바꾸기를 한 창에.
 * 예전엔 눈 모양(읽기)과 길게 누르기(상세) 두 창으로 나뉘어 같은 정보가 반씩 흩어져 있었다
 */
export function openView(item) {
    const s = S();
    const { set, qr, key } = item;
    const meta = s.meta[key] ?? {};
    const fav = s.favorites.includes(key);
    const info = s.setInfo[set.name] ?? {};
    const curAv = currentAvatar();
    const cats = categories();
    const source = sourceOf(item);
    const note = titleSource(qr).note;
    const sourceRow = source.src
        ? `<span class="qrs-src-k">출처</span><span class="qrs-src-v"><a href="${esc(source.src)}" target="_blank" rel="noopener noreferrer">${esc(source.name || source.src)}</a>${source.name ? `<small>${esc(hostOf(source.src))}</small>` : ''}</span>
           <button class="qrs-btn qrs-mini" data-act="srcedit"><i class="fa-solid fa-link"></i> 편집</button>`
        : `<span class="qrs-src-k">출처</span><span class="qrs-src-v qrs-muted">없음</span><button class="qrs-btn qrs-mini" data-act="srcedit"><i class="fa-solid fa-plus"></i> 출처 넣기</button>`;
    const sheet = shelfHooks.openSheet(viewSheetHtml({ s, set, qr, key, meta, fav, info, curAv, cats, source, note, sourceRow, item }), 'view');
    sheet.querySelector('.qrs-sheet-inner').classList.add('qrs-view-sheet');
    bindViewTabs(sheet);
    bindViewActions(sheet, { item, s, key, meta, set, qr, curAv });
}

/** QR 보기 창의 글: 머리, 설명, 출처, 실행 줄, 더 보기, 명령 전체 / 이름과 카테고리 탭 */
function viewSheetHtml({ s, set, qr, key, meta, fav, info, curAv, cats, source, note, sourceRow, item }) {
    return `
      <div class="qrs-detail-head">
        <div class="qrs-detail-emoji">${esc(qr.label || '?')}</div>
        <div>
          <div class="qrs-detail-name">${esc(displayText(meta.name) || qr.label || '이름 없음')}</div>
          <div class="qrs-detail-set"><span>${esc(set.name)} 세트</span>${meta.cat ? `<span class="qrs-detail-sep" aria-hidden="true">|</span><span>${esc(meta.cat)}</span>` : ''}</div>
        </div>
      </div>
      <div class="qrs-view-body">
      <div class="qrs-detail-desc">${esc(displayText(meta.desc) || note || '아직 설명이 없어요. 설정에서 한방 정리를 돌려보세요.')}</div>
      <div class="qrs-view-src">${sourceRow}</div>
      <div class="qrs-src-edit qrs-hidden" style="display:none">
        <label>주소 <input class="qrs-in" data-f="src" type="url" placeholder="https://" value="${esc(meta.src ?? source.src ?? '')}"></label>
        <label>링크 이름 <small>(비우면 주소 그대로 보여요)</small> <input class="qrs-in" data-f="srcName" value="${esc(meta.src ? meta.srcName ?? '' : source.name ?? '')}"></label>
        <div class="qrs-actions"><button class="qrs-btn" data-act="srccancel">취소</button><button class="qrs-btn qrs-btn-main" data-act="srcsave">저장</button></div>
      </div>
      <div class="qrs-actions qrs-view-acts">
        <button class="qrs-btn qrs-btn-main" data-act="run"><i class="fa-solid fa-play"></i> 실행</button>
        <button class="qrs-btn" data-act="fav"><i class="fa-${fav ? 'solid' : 'regular'} fa-star"></i> ${fav ? '즐겨찾기 해제' : '즐겨찾기'}</button>
        <button class="qrs-btn" data-act="edit"><i class="fa-solid fa-pen"></i> 고치기</button>
        <button class="qrs-btn" data-act="more" aria-expanded="false"><i class="fa-solid fa-ellipsis"></i> 더 보기</button>
      </div>
      <div class="qrs-actions qrs-view-more qrs-hidden" style="display:none">
        <button class="qrs-btn" data-act="hideqr"><i class="fa-solid fa-eye-slash"></i> 이 QR만 책장에서 빼기</button>
        <button class="qrs-btn" data-act="hideset"><i class="fa-solid fa-eye-slash"></i> 세트 통째로 빼기</button>
        <button class="qrs-btn qrs-btn-danger" data-act="delqr"><i class="fa-solid fa-trash-can"></i> QR 삭제</button>
        <small class="qrs-view-more-note">빼면 책장 목록에서만 빠지고, 설정의 책장에서 뺀 항목에서 다시 넣을 수 있어요. 삭제하면 QR이 아예 지워져요.</small>
      </div>
      <div class="qrs-view-tabs" role="tablist">
        <button type="button" class="on" data-vtab="cmd" role="tab" aria-selected="true">명령 전체</button>
        <button type="button" data-vtab="meta" role="tab" aria-selected="false">이름과 카테고리 바꾸기</button>
      </div>
      <div class="qrs-view-pane" data-vpane="cmd"><pre class="qrs-pre qrs-view-pre">${esc(qr.message)}</pre></div>
      <div class="qrs-view-pane qrs-view-meta" data-vpane="meta" style="display:none">
        <label>이름 <input class="qrs-in" data-f="name" value="${esc(meta.name ?? '')}"></label>
        <label>설명 <input class="qrs-in" data-f="desc" value="${esc(meta.desc ?? '')}"></label>
        <label>카테고리 <select class="qrs-in" data-f="cat">
          <option value="">미분류</option>
          ${cats.map(c => `<option ${c.label === meta.cat ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
        </select></label>
        <label>결과 처리 <select class="qrs-in" data-f="archive">
          <option value="auto">자동 (${autoAside(item) ? 'QR 기록으로' : '채팅에 남김'}${meta.result ? ', AI 판단' : ''})</option>
          <option value="always" ${s.qrOverride[key]?.archive === 'always' ? 'selected' : ''}>항상 QR 기록으로</option>
          <option value="never" ${s.qrOverride[key]?.archive === 'never' ? 'selected' : ''}>항상 채팅에 남기기 (이야기의 일부)</option>
        </select></label>
        <label>이 세트(${esc(set.name)})는 <select class="qrs-in" data-f="scope">
          <option value="general" ${!info.owner && info.scope !== 'world' ? 'selected' : ''}>공용 (카테고리로 정리)</option>
          <option value="world" ${!info.owner && info.scope === 'world' ? 'selected' : ''}>세계관 전용</option>
          ${curAv ? `<option value="owner" ${info.owner === curAv ? 'selected' : ''}>지금 봇(${esc(charNameByAvatar(curAv))}) 전용</option>` : ''}
        </select></label>
        <div class="qrs-actions"><button class="qrs-btn qrs-btn-main" data-act="savemeta">저장</button></div>
      </div>
      </div>`;
}

/** QR 보기 창: 두 탭 중 하나만 보이게 */
function bindViewTabs(sheet) {
    // 명령 전체 / 이름과 카테고리 바꾸기: 둘 중 하나만 보임(긴 명령을 다 내려가지 않아도 바로 옮겨 감)
    sheet.querySelectorAll('[data-vtab]').forEach(tab => tab.addEventListener('click', () => {
        sheet.querySelectorAll('[data-vtab]').forEach(x => { const on = x === tab; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
        sheet.querySelectorAll('[data-vpane]').forEach(x => { x.style.display = x.dataset.vpane === tab.dataset.vtab ? '' : 'none'; });
    }));
}

/** QR 보기 창: 버튼 눌림(실행, 즐겨찾기, 고치기, 출처, 빼기, 삭제, 저장) */
function bindViewActions(sheet, { item, s, key, meta, set, qr, curAv }) {
    // 접고 펴기는 스타일 파일에 기대지 않고 바로 건다(옛 스타일 파일이 남은 탭에서도 눌리게)
    const toggle = (sel, on) => { const box = sheet.querySelector(sel); box.classList.toggle('qrs-hidden', !on); box.style.display = on ? '' : 'none'; };
    sheet.addEventListener('click', async e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'run') { sheet.remove(); await runQr(item); }
        if (act === 'fav') {
            const i = s.favorites.indexOf(key);
            if (i >= 0) s.favorites.splice(i, 1); else s.favorites.push(key);
            save(); renderFavStrip(); renderDrawer(); openView(item);
        }
        if (act === 'edit') shelfHooks.openQuickEdit(item);
        if (act === 'more') {
            const btn = e.target.closest('[data-act]'), on = btn.getAttribute('aria-expanded') !== 'true';
            btn.setAttribute('aria-expanded', String(on));
            toggle('.qrs-view-more', on);
        }
        if (act === 'srcedit') { toggle('.qrs-src-edit', true); toggle('.qrs-view-src', false); sheet.querySelector('[data-f="src"]').focus(); }
        if (act === 'srccancel') { toggle('.qrs-src-edit', false); toggle('.qrs-view-src', true); }
        if (act === 'srcsave') {
            const v = f => sheet.querySelector(`[data-f="${f}"]`).value.trim();
            const src = v('src');
            if (src && !/^https?:\/\//i.test(src)) { toastr.warning('주소는 http:// 나 https:// 로 시작해야 해요.'); return; }
            const next = { ...(s.meta[key] ?? meta) };
            if (src) { next.src = src; next.srcName = v('srcName'); } else { delete next.src; delete next.srcName; }
            s.meta[key] = next;
            save(); openView(item);
            toastr.success(src ? '출처를 저장했어요.' : '책장에 넣은 출처를 지웠어요.');
        }
        if (act === 'delqr') { sheet.remove(); shelfHooks.deleteQr(item); }
        if (act === 'hideqr') {
            s.hiddenQrs = [...new Set([...(s.hiddenQrs ?? []), key])];
            save(); sheet.remove(); renderDrawer(); renderFavStrip();
            toastr.success(`'${qr.label}'을(를) 책장에서 뺐어요. 설정의 책장에서 뺀 항목에서 다시 넣을 수 있어요.`);
        }
        if (act === 'hideset') {
            const sample = esc(set.qrList.slice(0, 8).map(q => q.label).join(' '));
            const ok = await ctx().Popup.show.confirm(`'${esc(set.name)}' 세트를 통째로 책장에서 뺄까요?`, `이 세트 안의 QR ${set.qrList.length}개가 책장에서 안 보여요: ${sample}${set.qrList.length > 8 ? ' …' : ''}<br>다른 세트의 QR은 그대로 보여요. 원래 QR도 지워지지 않아요.`);
            if (!ok) return;
            s.hiddenSets = [...new Set([...(s.hiddenSets ?? []), set.name])];
            save(); sheet.remove(); renderDrawer(); renderFavStrip();
            toastr.success(`'${set.name}' 세트를 책장에서 뺐어요.`);
        }
        if (act === 'savemeta') {
            const v = f => sheet.querySelector(`[data-f="${f}"]`).value;
            s.meta[key] = { ...(s.meta[key] ?? meta), name: v('name').trim(), desc: v('desc').trim(), cat: v('cat'), hash: meta.hash ?? hash(qr.label + qr.message), manual: true };
            if (v('archive') !== 'auto') s.qrOverride[key] = { archive: v('archive') }; else delete s.qrOverride[key];
            const scope = v('scope');
            const ni = { ...(s.setInfo[set.name] ?? {}) };
            if (scope === 'owner') { ni.owner = curAv; } else { delete ni.owner; ni.scope = scope; }
            s.setInfo[set.name] = ni;
            save(); renderDrawer(); toastr.success('저장했어요.');
        }
    });
}

/** Favorites first, then the user's saved order, then the default order. */
function sortCards(arr, orderKey) {
    const s = S();
    const pos = new Map((s.cardOrder[orderKey] ?? []).map((k, i) => [k, i]));
    const fav = new Set(s.favorites);
    return arr
        .map((it, i) => ({ it, f: fav.has(it.key) ? 0 : 1, p: pos.has(it.key) ? pos.get(it.key) : 100000 + i }))
        .sort((a, b) => a.f - b.f || a.p - b.p)
        .map(x => x.it);
}

function saveCardOrder(grid) {
    const s = S();
    const keys = [...grid.querySelectorAll('.qrs-card')].map(c => c.dataset.key);
    const orderKey = grid.dataset.orderKey;
    if (orderKey.startsWith('fav|')) {
        // the favorites tab reorders the favorites list itself (also used by the pinned strip)
        s.favorites = [...keys, ...s.favorites.filter(k => !keys.includes(k))];
        renderFavStrip();
    } else {
        s.cardOrder[orderKey] = keys;
    }
    save();
    // re-render so favorites snap back to the front if a card was dropped among them
    const d = document.getElementById('qrs_drawer');
    const scroll = d?.querySelector('.qrs-list')?.scrollTop ?? 0;
    renderDrawer();
    const list = document.querySelector('#qrs_drawer .qrs-list');
    if (list) list.scrollTop = scroll;
}

/** 칸 끌기: 들어 올린 칸의 그림자가 손을 따라가고, 놓으면 차례를 바꾸거나(자리가 그대로면) 길게 누르기로 친다. st 는 bindCard 와 같이 보는 누르기 상태 */
function cardDrag(node, st, onLong, onReorder) {
    let ghost = null, startIndex = -1;
    const indexOf = () => [...(node.parentElement?.children ?? [])].indexOf(node);

    const startDrag = (e) => {
        if (!onReorder) return;
        st.dragging = true;
        startIndex = indexOf();
        clearTimeout(st.timer);
        const r = node.getBoundingClientRect();
        ghost = node.cloneNode(true);
        ghost.classList.add('qrs-ghost');
        ghost.setAttribute('data-bl-native-ext-colors', '');
        Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
        ghost.dataset.dx = String(e.clientX - r.left);
        ghost.dataset.dy = String(e.clientY - r.top);
        document.body.append(ghost);
        node.classList.add('qrs-placeholder');
        // moving the node in the DOM drops pointer capture, so follow the pointer on the document
        document.addEventListener('pointermove', docMove, true);
        document.addEventListener('pointerup', docUp, true);
        document.addEventListener('pointercancel', docUp, true);
        document.addEventListener('touchmove', docTouch, { capture: true, passive: false });
    };
    let lastMove = null, moveFrame = 0;
    const docMove = (e) => {
        if (e.pointerId !== st.pid || !st.dragging) return;
        e.preventDefault();
        // 휴대폰은 pointermove 가 화면 새로 그리는 것보다 자주 옴 → 한 화면에 한 번만 처리
        lastMove = { clientX: e.clientX, clientY: e.clientY };
        if (!moveFrame) moveFrame = requestAnimationFrame(() => { moveFrame = 0; if (st.dragging && lastMove) moveDrag(lastMove); });
    };
    const docUp = (e) => { if (e.pointerId === st.pid && st.dragging) { e.stopPropagation(); clearTimeout(st.timer); endDrag(); } };
    const docTouch = (e) => { if (st.dragging) e.preventDefault(); };
    // 재기(elementFromPoint · 칸과 목록의 자리)를 먼저 다 하고 바꾸기(그림자 · 칸 옮기기 · 스크롤)를 뒤에: 한 화면에 배치 계산이 한 번만 일어나게
    // (그림자는 pointer-events: none 이라 먼저 옮기지 않아도 elementFromPoint 에 걸리지 않음)
    const moveDrag = (e) => {
        const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.qrs-card');
        const grid = node.parentElement;
        const ur = under && under !== node && under.parentElement === grid ? under.getBoundingClientRect() : null;
        const list = node.closest('.qrs-list');
        const lr = list?.getBoundingClientRect();
        const edge = !lr ? 0 : e.clientY < lr.top + 30 ? -12 : e.clientY > lr.bottom - 30 ? 12 : 0;
        const top = edge ? list.scrollTop : 0;
        ghost.style.left = `${e.clientX - Number(ghost.dataset.dx)}px`;
        ghost.style.top = `${e.clientY - Number(ghost.dataset.dy)}px`;
        if (ur) grid.insertBefore(node, e.clientX > ur.left + ur.width / 2 ? under.nextSibling : under);
        // auto-scroll the list near its edges
        if (edge) list.scrollTop = top + edge;
    };
    const endDrag = () => {
        document.removeEventListener('pointermove', docMove, true);
        document.removeEventListener('pointerup', docUp, true);
        document.removeEventListener('pointercancel', docUp, true);
        document.removeEventListener('touchmove', docTouch, { capture: true });
        cancelAnimationFrame(moveFrame); moveFrame = 0; lastMove = null;
        ghost?.remove(); ghost = null;
        node.classList.remove('qrs-placeholder', 'qrs-lifted');
        st.dragging = false; st.armed = false; st.down = false;
        st.suppressClick = true;
        // a held finger that wobbled but never left its spot is a long press, not a reorder
        if (indexOf() === startIndex) {
            if (st.pointerType !== 'mouse') onLong();
            return;
        }
        onReorder();
    };
    return { startDrag, moveDrag };
}

/** 칸마다 단 누르기 상태(bindCard 의 st). 목록 칸의 touchmove 하나가 이것을 보고 스크롤을 막음 */
const cardPress = new WeakMap();
/**
 * 휴대폰: 칸을 들어 올렸거나 끄는 동안 손가락 움직임이 목록 스크롤이 되지 않게 막음.
 * 칸마다 passive:false 를 달지 않고 목록 칸에 하나만(터치가 시작될 때 이미 달려 있어야 막을 수 있어서 끌기 시작 때 붙이지 않음)
 */
function bindListTouch(list) {
    list?.addEventListener('touchmove', e => {
        const st = cardPress.get(e.target.closest?.('.qrs-card'));
        if (st && (st.armed || st.dragging)) e.preventDefault();
    }, { passive: false });
}
/**
 * Tap = run, drag = reorder, long press / right-click = onLong (책장 카드는 아무것도 안 함: QR 보기는 눈 모양 버튼 하나로 연다).
 * Mouse: drag starts after moving a few pixels with the button held.
 * Touch: hold to lift the card, then move to drag.
 */
function bindCard(node, onTap, onLong, onReorder) {
    // 누르기와 끌기가 같이 보는 상태
    const st = { timer: null, armed: false, dragging: false, suppressClick: false, down: false, pointerType: 'mouse', pid: null };
    let sx = 0, sy = 0;
    const { startDrag, moveDrag } = cardDrag(node, st, onLong, onReorder);

    node.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        st.pointerType = e.pointerType; st.pid = e.pointerId; st.down = true;
        st.armed = false; st.dragging = false; st.suppressClick = false;
        sx = e.clientX; sy = e.clientY;
        st.timer = setTimeout(() => {
            st.armed = true;
            navigator.vibrate?.(12);
            if (st.pointerType !== 'mouse' && onReorder) node.classList.add('qrs-lifted');
            else { st.suppressClick = true; onLong(); }
        }, 450);
    });
    node.addEventListener('pointermove', e => {
        if (st.dragging || !st.down || e.pointerId !== st.pid) return; // drag moves are handled on the document
        // fingers wobble while holding, so touch needs a bigger move before it counts as a drag
        const limit = st.pointerType === 'mouse' ? 6 : 14;
        const moved = Math.abs(e.clientX - sx) > limit || Math.abs(e.clientY - sy) > limit;
        if (!moved) return;
        if (st.pointerType === 'mouse' && e.buttons === 1 && !st.armed) { startDrag(e); moveDrag(e); return; }
        if (st.pointerType !== 'mouse' && st.armed) { startDrag(e); moveDrag(e); return; }
        clearTimeout(st.timer); // finger moved before the hold finished: it's a scroll
    });
    cardPress.set(node, st);   // 들어 올린 동안 스크롤 막기는 목록 칸 하나가 맡음(bindListTouch)
    node.addEventListener('pointerup', () => {
        clearTimeout(st.timer);
        if (!st.dragging) st.down = false;
        if (st.dragging) return; // handled on the document
        if (st.armed && st.pointerType !== 'mouse') {
            node.classList.remove('qrs-lifted');
            st.armed = false; st.suppressClick = true;
            onLong();
        }
    });
    node.addEventListener('pointercancel', () => {
        clearTimeout(st.timer);
        if (!st.dragging) st.down = false;
        if (st.dragging) return;
        node.classList.remove('qrs-lifted');
        // some phone browsers cancel the touch after a long hold: the hold still counts
        if (st.armed && st.pointerType !== 'mouse') { st.armed = false; st.suppressClick = true; onLong(); return; }
        st.armed = false;
    });
    node.addEventListener('click', e => {
        e.stopPropagation();
        if (st.suppressClick) { st.suppressClick = false; return; }
        onTap();
    });
    node.addEventListener('contextmenu', e => {
        e.preventDefault();
        if (st.pointerType === 'mouse') { clearTimeout(st.timer); st.suppressClick = true; onLong(); }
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


// ── 책장 안 판 · 정리 창 · 기록 창의 높이 ──
// 새 막대를 붙이지 않는다(위에 있는 막대와 겹쳐 보였다): 휴대폰은 창 머리를 위아래로 끌기(내려 닫기와 같은 손짓, sheetDrag 의 height),
// PC 는 창의 위 · 아래 가장자리를 끌기(가장자리에 가면 커서만 바뀜). 맞춘 높이는 창 종류마다 이 기기에 기억한다.
const panelHeightKey = kind => `qrShelf.panelH.${kind}.${matchMedia(PHONE).matches ? 'phone' : 'pc'}`;
const EDGE_PX = 6, MIN_PANEL_H = 160;
/** panel 의 높이 판(sheetDrag 의 height 꼴). room(): 늘릴 수 있는 가장 큰 높이 */
export function panelHeight(panel, kind, room) {
    const set = px => { panel.style.height = px ? `${px}px` : ''; panel.style.maxHeight = px ? `${px}px` : ''; };
    const saved = readJson(panelHeightKey(kind));
    if (saved > 0) set(Math.min(saved, room()));
    return { get: () => panel.offsetHeight, set, min: () => MIN_PANEL_H, max: room, done: px => writeJson(panelHeightKey(kind), Math.round(px)) };
}
/**
 * PC: 위 가장자리(centered 면 아래 가장자리도)를 끌어 높이를 바꾼다. 가운데 놓인 창은 위 · 아래가 같이 움직여 끈 만큼의 두 배.
 * 끌 자리를 따로 두지 않고 창 안에서 가장자리 몇 px 에 누른 것만 받는다(글을 고르거나 굴리는 것과 겹치지 않게)
 */
export function edgeHeight(panel, size, { centered = false } = {}) {
    if (matchMedia(PHONE).matches) return;
    const sideAt = e => {
        const r = panel.getBoundingClientRect();
        if (e.clientY - r.top < EDGE_PX) return 'top';
        if (centered && r.bottom - e.clientY < EDGE_PX) return 'bottom';
        return null;
    };
    panel.addEventListener('pointermove', e => { if (e.buttons) return; const side = sideAt(e); panel.style.cursor = side ? 'ns-resize' : ''; });
    panel.addEventListener('pointerleave', () => { panel.style.cursor = ''; });
    panel.addEventListener('pointerdown', e => {
        const side = e.button === 0 ? sideAt(e) : null;
        if (!side) return;
        e.preventDefault(); e.stopPropagation();
        const y0 = e.clientY, h0 = panel.offsetHeight, k = centered ? 2 : 1;
        const move = ev => {
            const dy = (side === 'top' ? y0 - ev.clientY : ev.clientY - y0) * k;
            size.set(Math.round(Math.min(Math.max(h0 + dy, size.min()), size.max())));
        };
        const up = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); size.done(panel.offsetHeight); };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
    });
}
