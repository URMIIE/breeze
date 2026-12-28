// 테마 맞추기: 맞추기 열기 · 닫기(openFit · closeFit)와 키보드(되돌리기 · 방향키로 옮기기 · Esc).
import { api, opts, tidy } from './settings.js';
import { mode, setMode } from './session.js';
import { SIDE_PLAIN, styleEntry } from './element-style.js';
import { live, liveEnd, setMedia } from './area-css.js';
import { barPos, commit, follow, guides, keepPanels, paintBar, paintTint, placeBar, remember, snapshot, dropUiSheet } from './bar.js';
import { closeZapChip } from './hide.js';
import { closeCard, drawCard } from './card.js';
import { wireHandles } from './handles.js';
import { startPicking, stopPicking } from './picking.js';
import { toggleList } from './list-panel.js';
import { redo, toFirst, undo } from './history.js';
import { toggleArea } from './area-panel.js';

/** 화면 위 막대 */
function makeBar() {
    const bar = document.createElement('div');
    bar.className = 'etk-tf-bar';
    bar.innerHTML = `
        <span class="etk-tf-title" title="지금 테마에 맞추는 중이에요"><i class="fa-solid fa-wand-magic-sparkles"></i> <b class="etk-tf-name"></b></span>
        <div class="menu_button etk-tf-pickbtn" title="고르는 중이에요. 누르면 고르기를 멈춰요(Esc도 돼요)"><i class="fa-solid fa-crosshairs"></i> 고르는 중</div>
        <div class="menu_button etk-tf-zapbtn" title="숨기기: 켜 두면 누르는 곳마다 바로 숨겨져요. 안 쓰는 줄이나 버튼을 치울 때 써요"><i class="fa-solid fa-eye-slash"></i><span class="etk-tf-lbl"> 숨기기</span></div>
        <div class="etk-tf-hist">
            <div class="menu_button etk-tf-first" title="처음으로: 맞추기를 열었을 때 모습으로 되돌려요. ↻ 버튼(앞으로)을 누르면 다시 적용돼요"><i class="fa-solid fa-backward-step"></i></div>
            <div class="menu_button etk-tf-undo" title="이전으로 (Cmd+Z)"><i class="fa-solid fa-rotate-left"></i></div>
            <div class="menu_button etk-tf-redo" title="앞으로 (Cmd+Shift+Z)"><i class="fa-solid fa-rotate-right"></i></div>
        </div>
        <div class="menu_button etk-tf-snapbtn" title="자석: 옮길 때 가운데나 가장자리에 착 붙어요. 끄거나 Alt를 누른 채 드래그하면 자유롭게 옮길 수 있어요"><i class="fa-solid fa-magnet"></i></div>
        <div class="menu_button etk-tf-peekbtn" title="누르고 있는 동안 원래 테마 모습이 보여요"><i class="fa-solid fa-eye"></i></div>
        <div class="menu_button etk-tf-areabtn" title="레이아웃: 목록 줄 간격, 메시지 사이 간격, 사진 크기를 바꿀 수 있어요"><i class="fa-solid fa-table-columns"></i><span class="etk-tf-lbl"> 레이아웃</span></div>
        <div class="menu_button etk-tf-listbtn" title="이 테마에서 고친 것"><i class="fa-solid fa-list"></i> <span class="etk-tf-count">0</span></div>
        <div class="menu_button etk-tf-end" title="맞추기 끝">끝</div>`;
    return bar;
}
/** 고른 칸 테두리(공간 띠 · 옮기기 · 폭 · 높이 손잡이) */
function makeBox() {
    const box = Object.assign(document.createElement('div'), { className: 'etk-tf-box' });
    box.innerHTML = '<div class="etk-tf-mar"></div><div class="etk-tf-pad"></div>' + ['mt', 'mr', 'mb', 'ml', 'pt', 'pr', 'pb', 'pl'].map(k => `<div class="etk-tf-band etk-tf-band-${k[0]}" data-k="${k}" title="드래그해서 ${SIDE_PLAIN[k[1]]} 공간 바꾸기"></div>`).join('') + '<div class="etk-tf-h etk-tf-hmove" title="드래그해서 옮기기 (나란히 놓인 것끼리는 순서가 바뀌어요. 겹쳐 놓기를 켜거나 Alt를 누른 채 드래그하면 자유롭게 옮길 수 있어요)"><i class="fa-solid fa-up-down-left-right"></i></div><div class="etk-tf-h etk-tf-hw" title="드래그해서 폭 바꾸기"></div><div class="etk-tf-h etk-tf-hh" title="드래그해서 높이 바꾸기"></div>';
    return box;
}
/** 막대 버튼들 */
function wireBarButtons(bar) {
    bar.querySelector('.etk-tf-pickbtn').addEventListener('click', () => (mode.picking && !mode.zap ? stopPicking() : startPicking()));
    bar.querySelector('.etk-tf-zapbtn').addEventListener('click', () => (mode.picking && mode.zap ? stopPicking() : startPicking(true)));
    bar.querySelector('.etk-tf-undo').addEventListener('click', undo);
    bar.querySelector('.etk-tf-redo').addEventListener('click', redo);
    bar.querySelector('.etk-tf-first').addEventListener('click', toFirst);
    bar.querySelector('.etk-tf-snapbtn').addEventListener('click', () => { opts().noSnap = !opts().noSnap; commit(); paintBar(); });
    bar.querySelector('.etk-tf-listbtn').addEventListener('click', toggleList);
    bar.querySelector('.etk-tf-areabtn').addEventListener('click', toggleArea);
    bar.querySelector('.etk-tf-end').addEventListener('click', closeFit);
    // 누르고 있는 동안만 맞춤을 끔(손을 떼면 다시)
    const peekBtn = bar.querySelector('.etk-tf-peekbtn');
    const peekOn = (e) => { e.preventDefault(); setMedia('not all'); mode.box.style.visibility = 'hidden'; peekBtn.classList.add('etk-on'); };
    const peekOff = () => { setMedia(''); if (mode) mode.box.style.visibility = ''; peekBtn.classList.remove('etk-on'); };
    peekBtn.addEventListener('pointerdown', peekOn);
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) peekBtn.addEventListener(t, peekOff);
}
/** 막대 끌어 옮기기와 기억해 둔 자리 */
function wireBarDrag(bar) {
    // 막대가 고치려는 곳을 덮으면 이름 부분을 잡고 끌어 옮김
    // 막대 옮기기: 버튼이 아닌 곳 아무 데나 잡고 끌기(이름 부분만 잡히게 했더니 옮길 수 있는 줄 몰랐음). 자리는 기기마다 기억
    bar.addEventListener('pointerdown', (e) => {
        if (e.button > 0 || e.target.closest('.menu_button, select, input')) return;
        e.preventDefault();
        const r = bar.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const mv = (ev) => placeBar(ev.clientX - dx, ev.clientY - dy, r);
        const up = () => { document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', up, true);
            const q = bar.getBoundingClientRect(); barPos(q.left === r.left && q.top === r.top ? undefined : { x: Math.round(q.left / innerWidth * 1000) / 1000, y: Math.round(q.top / innerHeight * 1000) / 1000 }); };
        document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true);
    });
    { const saved = barPos(); if (saved) requestAnimationFrame(() => { const r = bar.getBoundingClientRect(); placeBar(saved.x * innerWidth, saved.y * innerHeight, r); }); }
}
export function openFit() {
    if (!api) return;
    if (mode) { closeFit(); return; }
    document.getElementById('etk_dialog')?.querySelector('.etk-close')?.click();
    const bar = makeBar();
    const box = makeBox();
    document.body.append(keepPanels(box), keepPanels(bar));
    wireHandles(box);
    setMode({ bar, box, card: null, list: null, el: null, hover: null, picking: false, undo: [], redo: [], start: snapshot(), raf: 0 });
    wireBarButtons(bar);
    wireBarDrag(bar);
    window.addEventListener('keydown', onKey, true);
    paintBar();
    paintTint();
    follow();
    // 결과만 고르는 레이아웃 창부터 엶. 화면에서 하나씩 고르는 것은 그 창 맨 아래(그걸로 안 되는 곳에만)
    toggleArea();
}
export function closeFit() {
    if (!mode) return;
    stopPicking(); closeCard();
    cancelAnimationFrame(mode.raf);
    window.removeEventListener('keydown', onKey, true);
    mode.bar.remove(); mode.box.remove(); mode.zapChip?.remove(); mode.list?.remove(); mode.area?.remove(); guides(null); liveEnd(); dropUiSheet();
    setMode(null);
}
// 글을 치는 곳(여기서는 Cmd+Z 를 그 글의 되돌리기로 둠). 드래그하는 막대, 체크, 색 고르기는 글이 아니라서 뺌: 막대를 움직인 뒤 Cmd+Z 가 듣지 않았음
const TYPING = 'input:not([type="range"], [type="checkbox"], [type="color"]), textarea, select, [contenteditable="true"]';
let keyT = 0, keyRemembered = false;
function onKey(e) {
    // 한글 조합 취소와 후보 이동은 입력기가 처리하도록 둠
    if (!mode || e.isComposing || e.keyCode === 229) return;
    // Cmd(Ctrl)+Z 이전으로 · +Shift 앞으로(Ctrl+Y 도). 글 입력 칸 안에선 그 칸의 되돌리기 그대로
    if ((e.metaKey || e.ctrlKey) && !e.altKey && /^[zy]$/i.test(e.key) && !(e.target instanceof Element && e.target.closest(TYPING))) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo();
        return;
    }
    // 고른 칸을 방향키로 1px(Shift 10px)씩 옮김. 글 입력 칸에 있을 땐 그대로
    if (e.key.startsWith('Arrow') && !mode.picking && mode.card && mode.el && !(e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]'))) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!keyRemembered) { remember(); keyRemembered = true; }
        const ent = styleEntry(mode.el, true), p = ent.props, step = e.shiftKey ? 10 : 1;
        if (e.key === 'ArrowLeft') p.moveX = (p.moveX || 0) - step;
        if (e.key === 'ArrowRight') p.moveX = (p.moveX || 0) + step;
        if (e.key === 'ArrowUp') p.moveY = (p.moveY || 0) - step;
        if (e.key === 'ArrowDown') p.moveY = (p.moveY || 0) + step;
        live(mode.el, ent);
        clearTimeout(keyT);
        keyT = setTimeout(() => { keyRemembered = false; tidy(); commit(); liveEnd(); paintBar(); if (mode?.card && mode.el) drawCard(mode.card, mode.el); }, 500);
        return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (mode.picking) stopPicking(); else if (mode.zapChip) closeZapChip(); else if (mode.card) closeCard(); else closeFit();
}
