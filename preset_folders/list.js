// 프리셋 폴더: 채팅 완성 프리셋 칸을 누르면 그 밑에 펼쳐지는 목록.
// 칸 자체와 프리셋 파일은 건드리지 않고, 고르면 칸 값을 바꾸고 change 를 쏜다(실리태번 프리셋 바꾸기가 그대로 돈다).
// 누름은 창(window) 단계에서 먼저 받아 OS 고르기 목록이 안 뜨게 한다: 마우스는 pointerdown, 손가락은 움직이지 않고 뗄 때.
import { esc } from '../lib/util.js';
import * as M from './model.js';
import { treeRows, presetRow, pathTo, dropped, tintNames } from './rows.js';
import { makeDraggable } from '../lib/row-drag.js';
import { watchOtherList } from '../lib/other-list.js';
import { hookSelect, placeBelow, onceAFrame, listenWhileOpen } from '../lib/select-popup.js';
import { floatHead } from '../lib/float-head.js';

let panel = null, body = null, dragger = null, unlisten = null, offOpen = null, unfloat = null;
let query = '';
const olderOpen = new Set();    // 펼친 지난 버전(목록을 닫으면 다시 접힘)
let forceOpen = new Set();      // 지금 프리셋까지 가는 폴더(이번에 연 동안만)
let bound = false, unhook = null, openDetail = null, onLayout = null, onOther = null;
let anchor = null;               // 입력창의 프리셋 버튼에서 열었으면 그 버튼(quick.js)

const isOurs = (el) => el instanceof Element && el.id === M.SELECT_ID && bound;

export function close() {
    if (!panel) return;
    dragger?.stop(); dragger = null;
    unlisten?.(); unlisten = null;
    unfloat?.(); unfloat = null;
    panel.remove(); panel = null; body = null; anchor = null;
    olderOpen.clear();
    query = '';
    offOpen?.(); offOpen = null;
}

function place() {
    const sel = anchor || M.select();
    if (!panel || !sel) return;
    const r = sel.getBoundingClientRect();
    if (!r.width) return close();   // 칸이 가려짐(서랍이 닫힘)
    const vw = document.documentElement.clientWidth;
    if (anchor) return placeBelow(panel, r, Math.min(vw - 16, 300), { alignRight: true, cap: 360 });   // 입력창 버튼: 오른쪽 끝 맞춤, 작게
    placeBelow(panel, r, Math.min(vw - 16, Math.max(r.width, M.state().two ? 460 : 320)));   // 두 단은 반 칸에 이름이 들어가게 넓게
}
const placeSoon = onceAFrame(place);

// 머리: 보기 버튼(내 폴더, 이름별), 두 단, 자세히 보기 한 줄과 찾기 칸 한 줄(그룹 편집 창의 둥근 버튼, breeze 찾기 칸 형식)
export const viewChips = (S) => `<div class="etk-pf-chips" role="group" aria-label="보기">
    <button type="button" class="etk-pf-chip" data-view="mine" aria-pressed="${S.view === 'mine'}">내 폴더</button>
    <button type="button" class="etk-pf-chip" data-view="name" aria-pressed="${S.view === 'name'}">이름별</button></div>`;
export const searchBox = (value) => `<label class="etk-pf-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" placeholder="프리셋 찾기" value="${esc(value)}" aria-label="프리셋 찾기"></label>`;
function headHtml() {
    const S = M.state();
    return `<div class="etk-pf-head">
        <div class="etk-pf-hrow">${viewChips(S)}<span class="etk-pf-grow"></span>
            <button type="button" class="etk-pf-tool fa-solid fa-angles-up" data-collapse title="모두 접기" aria-label="모두 접기"></button>
            <button type="button" class="etk-pf-tool fa-solid fa-table-columns" data-two aria-pressed="${S.two}" title="두 단으로 보기"></button>
            <button type="button" class="etk-pf-tool fa-solid fa-folder-tree" data-detail title="자세히 보기"></button></div>
        ${searchBox(query)}
    </div>`;
}

// data: 막 만든 목록이 있으면 넘겨받음(목록을 열 때 같은 목록을 두 번 만들었음)
function render(data = M.build()) {
    if (!panel) return;
    const S = M.state();
    const cur = M.current();
    const keep = body?.scrollTop || 0;
    if (query) {
        const hits = M.names().filter(M.matcher(query));
        const where = (n) => (data.favorites.includes(n) ? '' : data.folders.find(f => f.items.includes(n))?.label || '');
        body.innerHTML = hits.length
            ? `<div class="etk-pf-tree">${hits.map(n => presetRow(n, { folder: M.folderOf(n, data), cur, hint: where(n) })).join('')}</div>`
            : '<div class="etk-pf-empty">맞는 프리셋이 없어요</div>';
    } else {
        const rows = treeRows(data, { cur, isOpen: M.isOpen, olderOpen, forceOpen });
        body.innerHTML = rows ? `<div class="etk-pf-tree${S.two && !anchor ? ' etk-pf-two' : ''}">${rows}</div>` : '<div class="etk-pf-empty">프리셋이 없어요</div>';
    }
    tintNames(body);
    body.scrollTop = keep;
}
function open(from = null) {
    close();
    const sel = M.select();
    if (!sel) return;
    anchor = from;
    M.placeNew();
    panel = document.createElement('div');
    // 입력창 버튼에서 연 목록은 간소화: 찾기 칸과 목록만, 한 단
    panel.className = from ? 'etk-pf-panel etk-pf-compact' : 'etk-pf-panel';
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', '프리셋 고르기');
    panel.innerHTML = `${headHtml()}<div class="etk-pf-body"></div>`;
    body = panel.querySelector('.etk-pf-body');
    document.body.append(panel);
    // 겹침 보기: 같은 누름에 다른 쪽도 프리셋 목록 창을 띄우는지(알리기만, 한 번 알리면 feature 쪽이 onOther 를 뗌)
    if (onOther) { const mine = panel; watchOtherList(M.names(), el => mine.contains(el) || el.contains(mine), el => onOther?.(el), 1500, [sel]); }
    const data = M.build();
    forceOpen = pathTo(data, M.current());
    place();
    render(data);
    unfloat = floatHead(panel.querySelector('.etk-pf-head'), body);
    // 지금 프리셋이 보이게
    const curRow = body.querySelector('.etk-pf-cur');
    if (curRow) curRow.scrollIntoView({ block: 'center' });
    // 실리태번은 서랍 밖에서 mousedown, touchstart 가 나면 서랍을 닫음(script.js 의 html 듣기). 목록은 body 에 붙어 서랍 밖으로 잡혀서 위로 안 올려 보냄
    for (const type of ['mousedown', 'touchstart']) panel.addEventListener(type, stopUp, { passive: true });
    panel.addEventListener('click', onClick);
    panel.addEventListener('keydown', onPanelKey);
    panel.querySelector('.etk-pf-search input').addEventListener('input', (e) => { query = e.target.value; body.scrollTop = 0; render(); });
    dragger = makeDraggable(panel, { onDrop: dropped, scrollers: () => [body] });
    unlisten = M.onChange(() => { if (!dragger?.dragging) render(); });
    // Esc 로 닫으면 연 곳으로 초점: 입력창 버튼에서 열었으면 그 버튼(전에는 늘 프리셋 칸으로 갔음)
    offOpen = listenWhileOpen({
        panel, close, place, placeSoon,
        isInside: (t) => t === M.select() || (anchor && anchor.contains(t)) || t.closest?.('.etk-pf-ghost'),
        back: () => anchor || M.select(),
        busy: () => dragger?.dragging,
    });
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) panel.querySelector('.etk-pf-search input').focus({ preventScroll: true });
}

const stopUp = (e) => e.stopPropagation();

function onClick(e) {
    const t = e.target;
    const view = t.closest('[data-view]');
    if (view) { M.setView(view.dataset.view); const data = M.build(); forceOpen = pathTo(data, M.current()); render(data); syncHead(); return; }
    if (t.closest('[data-collapse]')) { forceOpen.clear(); olderOpen.clear(); M.closeAll(); return; }
    if (t.closest('[data-two]')) { M.setTwo(!M.state().two); syncHead(); place(); render(); return; }
    if (t.closest('[data-detail]')) { close(); openDetail?.(); return; }
    const note = t.closest('.etk-pf-notebtn');
    if (note) { const name = note.closest('[data-name]').dataset.name; close(); openDetail?.({ name }); return; }
    const star = t.closest('.etk-pf-star');
    if (star) { M.toggleFav(star.closest('[data-name]').dataset.name); return; }
    const older = t.closest('[data-older]');
    if (older) { const k = older.dataset.older; if (olderOpen.has(k)) olderOpen.delete(k); else olderOpen.add(k); render(); return; }
    const row = t.closest('.etk-pf-bk, .etk-pf-fh');
    if (!row) return;
    if (row.dataset.name) { M.choose(row.dataset.name); close(); return; }
    const id = row.dataset.id;
    const opened = row.getAttribute('aria-expanded') === 'true';
    forceOpen.delete(id);
    M.setOpen(id, !opened);
}
function syncHead() {
    const S = M.state();
    panel?.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === S.view)));
    panel?.querySelector('[data-two]')?.setAttribute('aria-pressed', String(S.two));
}
// 위아래 화살표로 줄 옮겨 다니기, Enter 로 고르기
function onPanelKey(e) {
    if (e.isComposing || e.keyCode === 229) return;
    const rows = [...body.querySelectorAll('.etk-pf-bk, .etk-pf-fh, .etk-pf-old')];
    const at = rows.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = rows[e.key === 'ArrowDown' ? Math.min(rows.length - 1, at + 1) : Math.max(0, at - 1)];
        next?.focus();
    } else if (e.key === 'Enter' && !e.isComposing) {
        // 첫 결과 선택은 검색 칸에서만. 별과 메모 등은 버튼 자체가 Enter를 처리한다.
        if (at < 0 && !e.target.matches('.etk-pf-search input')) return;
        e.preventDefault();
        const row = at >= 0 ? rows[at] : body.querySelector('[data-name]');
        row?.click();
    }
}
/** 입력창 프리셋 버튼(quick.js): 그 버튼에서 연 목록이면 닫고, 아니면 버튼 옆에 엶 */
export function toggleFrom(btn) { if (panel && anchor === btn) close(); else open(btn); }
export function closeIfFrom(btn) { if (panel && anchor && anchor === btn) close(); }
/** 떠 있는 버튼, 입력창 위 줄(lib/quick-place.js)에서 엶 */
export function openFrom(el) { open(el); }
export function isOpenFrom(el) { return !!panel && anchor === el; }
/** 다른 쪽 목록 창을 한 번 알린 뒤엔 그만 봄(열 때마다 body 전체를 1.5초씩 지켜봤음) */
export function quietOther() { onOther = null; }


export function start({ detail, other = null }) {
    openDetail = detail;
    onOther = other;
    if (bound) return;
    bound = true;
    // 칸 누름 가로채기(OS 고르기 목록이 안 뜨게, lib/select-popup.js)
    unhook = hookSelect({
        isOurs,
        toggle: () => { if (panel) close(); else open(); },
        openByKey: () => { open(); body?.querySelector('.etk-pf-cur, [data-name]')?.focus(); },
    });
    // 프리셋을 다른 곳에서 바꾸면(이 채팅 기억 등) 열린 목록의 표시도
    onLayout = () => { if (panel) render(); };
    M.select()?.addEventListener('change', onLayout);
}
export function stop() {
    onOther = null;
    if (!bound) return;
    bound = false;
    unhook?.(); unhook = null;
    M.select()?.removeEventListener('change', onLayout);
    close();
}
