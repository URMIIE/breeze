// 나온 사람들의 순서 바꾸기: 끌면 그 줄이 떠서 따라오고, 다른 줄은 비켜 선다. 놓으면 그 차례를 넘긴다.
// 마우스는 누른 채 5px 넘게 움직이면 바로 끌기(누르자마자 끄는 게 보통이다. 0.4초를 기다리게 했더니 PC 에서 끌리지 않고 그 사람 화면이 열렸다).
// 손가락은 꾹 누르고(0.4초) 끌기. 그 전에 움직이면 화면 굴리기로 두고 끌기를 시작하지 않는다(폰에서 목록을 굴리다 순서가 바뀌지 않게). drag-order.js 와 같은 규칙.
// 끄는 동안만 화면 굴리기를 막고, 목록 위아래 끝 가까이 가면 그쪽으로 굴린다. 저장하지 않은 새 이름(id 'new:이름')은 끌지 않는다.
//
// wireReorder(root, onDrop) → 떼어 내는 함수
//   onDrop(ids)  끈 줄이 든 목록의 사람 id 들(새 차례). 같은 자리에 놓으면 부르지 않는다

const HOLD_MS = 400;   // 이만큼 누르고 있어야 끌기가 시작된다
const SLOP = 8;        // 손가락: 누르는 동안 이만큼(px) 넘게 움직이면 굴리기로 보고 그만둔다
const MOUSE_SLOP = 5;  // 마우스: 누른 채 이만큼(px) 넘게 움직이면 끌기
const EDGE = 36;       // 굴리는 칸의 위아래 끝에서 이만큼 안이면 그쪽으로 굴린다
const ROW = '.person[data-person]';

function scrollerOf(el) {
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const { overflowY } = getComputedStyle(node);
        if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node;
    }
    return document.scrollingElement;
}

export function wireReorder(root, onDrop) {
    let press = null, drag = null, swallow = false, frame = 0;

    function clear() {
        if (press) clearTimeout(press.timer);
        press = null;
        cancelAnimationFrame(frame);
        frame = 0;
        if (!drag) return;
        for (const row of drag.rows) { row.style.transform = ''; row.classList.remove('btr-lift', 'btr-shift'); }
        drag = null;
    }

    function begin() {
        const { row, y, id, pointerId } = press;
        press = null;
        const rows = [...row.parentElement.querySelectorAll(`:scope > ${ROW}`)];
        if (rows.length < 2) return;
        const scroller = scrollerOf(row);
        const tops = rows.map(r => r.getBoundingClientRect().top), height = row.getBoundingClientRect().height;
        drag = { id, pointerId, row, rows, from: rows.indexOf(row), to: rows.indexOf(row), y, lastY: y, scroller, scroll0: scroller.scrollTop, mids: rows.map((r, i) => tops[i] + r.offsetHeight / 2), height };
        try { row.setPointerCapture(pointerId); } catch { /* 이미 사라진 포인터 */ }
        row.classList.add('btr-lift');
        for (const r of rows) if (r !== row) r.classList.add('btr-shift');
        follow();
    }

    /** 손가락 자리로 뜬 줄을 옮기고, 그 사이의 줄을 비켜 세운다 */
    function layout() {
        const { row, rows, from, scroller, scroll0, y, lastY, mids, height } = drag;
        const dy = lastY - y + (scroller.scrollTop - scroll0);
        row.style.transform = `translateY(${dy}px)`;
        const center = mids[from] + dy;
        let to = 0;
        for (let i = 0; i < rows.length; i++) if (i !== from && mids[i] < center) to++;
        drag.to = to;
        rows.forEach((r, i) => {
            if (i === from) return;
            const shift = from < to && i > from && i <= to ? -height : from > to && i >= to && i < from ? height : 0;
            r.style.transform = shift ? `translateY(${shift}px)` : '';
        });
    }

    /** 끄는 동안 매 프레임: 위아래 끝 가까이면 굴리고 다시 놓는다 */
    function follow() {
        if (!drag) return;
        const box = drag.scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : drag.scroller.getBoundingClientRect();
        const near = drag.lastY < box.top + EDGE ? -1 : drag.lastY > box.bottom - EDGE ? 1 : 0;
        if (near) drag.scroller.scrollTop += near * 6;
        layout();
        frame = requestAnimationFrame(follow);
    }

    function onDown(event) {
        if (event.button > 0 || drag) return;
        const row = event.target.closest(ROW);
        if (!row || !root.contains(row) || event.target.closest('[data-hide], [data-restore], input, button')) return;
        if (row.dataset.person.startsWith('new:')) return;   // 아직 저장하지 않은 새 이름은 끌지 않는다(저장하면 id 가 바뀐다)
        clear();
        const mouse = event.pointerType === 'mouse';
        press = { row, id: row.dataset.person, x: event.clientX, y: event.clientY, pointerId: event.pointerId, mouse, timer: mouse ? 0 : setTimeout(begin, HOLD_MS) };
    }
    function onMove(event) {
        if (press && event.pointerId === press.pointerId) {
            const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
            if (press.mouse) {
                if (moved <= MOUSE_SLOP) return;
                event.preventDefault();
                begin();
                if (drag) drag.lastY = event.clientY;
            } else if (moved > SLOP) clear();
            return;
        }
        if (!drag || event.pointerId !== drag.pointerId) return;
        event.preventDefault();
        drag.lastY = event.clientY;
    }
    function onUp(event) {
        if (press && event.pointerId === press.pointerId) { clear(); return; }
        if (!drag || event.pointerId !== drag.pointerId) return;
        // 뗀 자리로 한 번 더 놓아 본다(마지막 움직임 뒤 프레임이 아직 안 왔을 수 있다)
        if (event.type === 'pointerup') { drag.lastY = event.clientY; layout(); }
        const { rows, from, to } = drag, ids = rows.map(r => r.dataset.person);
        // 손을 뗀 뒤 오는 누름은 사람 화면을 열지 않는다
        swallow = true;
        setTimeout(() => { swallow = false; }, 400);
        clear();
        if (event.type !== 'pointerup' || from === to) return;
        const [moved] = ids.splice(from, 1);
        ids.splice(to, 0, moved);
        onDrop(ids);
    }
    function onClick(event) {
        if (!swallow) return;
        swallow = false;
        event.preventDefault();
        event.stopPropagation();
    }
    // 끄는 동안 폰의 화면 굴리기 · 꾹 누름 메뉴를 막는다(touchmove 는 passive 가 아니어야 막힌다)
    const onTouchMove = event => { if (drag) event.preventDefault(); };
    const onMenu = event => { if (press || drag) event.preventDefault(); };

    root.addEventListener('pointerdown', onDown);
    document.addEventListener('pointermove', onMove, { passive: false });
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
    root.addEventListener('click', onClick, true);
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('contextmenu', onMenu);
    return () => {
        clear();
        root.removeEventListener('pointerdown', onDown);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        root.removeEventListener('click', onClick, true);
        root.removeEventListener('touchmove', onTouchMove);
        root.removeEventListener('contextmenu', onMenu);
    };
}
