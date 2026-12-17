// 책장 칸 순서와 누르기: 정렬, 순서 저장, 끌어 옮기기, 길게 누르기
import { S, save, shelfHooks } from './state.js';

const renderDrawer = () => shelfHooks.renderDrawer();
const renderFavStrip = () => shelfHooks.renderFavStrip();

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

export { sortCards, saveCardOrder, bindListTouch, bindCard };
