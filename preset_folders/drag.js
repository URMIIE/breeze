// 줄 끌기: 손잡이 없이 줄 자체를 끈다(사용자 "위아래 버튼은 번잡", "손잡이도 빼").
// 마우스: 누른 채 6px 넘게 움직이면 끌기. 손가락: 0.4초 길게 누르면 줄이 떠오르고 그때부터 끌기(그 전에 움직이면 그냥 스크롤).
// 끌 줄은 [data-drag], 놓을 자리는 [data-drop]. 놓으면 onDrop(끈 줄, 놓은 줄, 'before' | 'after' | 'into').
// 폴더 줄(data-drop="folder")에 프리셋을 놓으면 'into', 폴더를 놓으면 위아래 절반으로 'before' 'after'.
const MOUSE_SLOP = 6;
const TOUCH_SLOP = 8;
const HOLD_MS = 400;
const EDGE = 36;

export function makeDraggable(root, { onDrop, scrollers = () => [] }) {
    let press = null;   // { row, x, y, timer, touch }
    let drag = null;    // { row, ghost, dy, target, where }
    let swallow = false;

    const rowOf = (el) => {
        const row = el?.closest?.('[data-drag]');
        return row && root.contains(row) && !el.closest('[data-nodrag]') ? row : null;
    };

    function begin(x, y) {
        const row = press.row;
        const r = row.getBoundingClientRect();
        const ghost = row.cloneNode(true);
        ghost.classList.add('etk-pf-ghost');
        Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
        document.body.append(ghost);
        row.classList.add('etk-pf-dragging');
        drag = { row, ghost, dy: y - r.top, target: null, where: null, x, y, raf: 0 };
        navigator.vibrate?.(12);
        move(x, y);
    }
    function clearMark() {
        drag?.target?.classList.remove('etk-pf-into', 'etk-pf-before', 'etk-pf-after');
    }
    function move(x, y) {
        drag.x = x; drag.y = y;
        drag.ghost.style.top = `${y - drag.dy}px`;
        const el = document.elementFromPoint(x, y);
        const target = el?.closest?.('[data-drop]');
        clearMark();
        drag.target = null;
        if (target && root.contains(target) && target !== drag.row) {
            const r = target.getBoundingClientRect();
            const isFolder = target.dataset.drop === 'folder' || target.dataset.drop === 'zone';
            const draggingFolder = drag.row.dataset.drag === 'folder';
            let where = y < r.top + r.height / 2 ? 'before' : 'after';
            if (isFolder && !draggingFolder) where = 'into';
            if (draggingFolder && target.dataset.drop !== 'folder') where = null;   // 폴더는 폴더 줄 사이에만
            if (where) { drag.target = target; drag.where = where; target.classList.add(`etk-pf-${where}`); }
        }
        if (!drag.raf) drag.raf = requestAnimationFrame(autoScroll);
    }
    // 목록 위아래 가장자리에 손을 대면 그쪽으로 굴림
    function autoScroll() {
        if (!drag) return;
        drag.raf = 0;
        for (const sc of scrollers()) {
            const r = sc.getBoundingClientRect();
            if (drag.x < r.left || drag.x > r.right) continue;
            const step = drag.y < r.top + EDGE ? -8 : drag.y > r.bottom - EDGE ? 8 : 0;
            if (step) { sc.scrollTop += step; drag.raf = requestAnimationFrame(autoScroll); move(drag.x, drag.y); }
        }
    }
    function end(commit) {
        clearTimeout(press?.timer);
        press = null;
        if (!drag) return;
        const { row, ghost, target, where } = drag;
        cancelAnimationFrame(drag.raf);
        clearMark();
        ghost.remove();
        row.classList.remove('etk-pf-dragging');
        drag = null;
        swallow = true;
        setTimeout(() => { swallow = false; }, 0);
        if (commit && target && where) onDrop(row, target, where);
    }

    // 마우스
    const down = (e) => {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        const row = rowOf(e.target);
        if (!row) return;
        press = { row, x: e.clientX, y: e.clientY };
    };
    const pmove = (e) => {
        if (e.pointerType === 'touch') return;
        if (drag) { e.preventDefault(); move(e.clientX, e.clientY); return; }
        if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOUSE_SLOP) { e.preventDefault(); begin(e.clientX, e.clientY); }
    };
    const up = (e) => { if (e.pointerType !== 'touch') end(e.type === 'pointerup'); };

    // 손가락
    const tstart = (e) => {
        if (e.touches.length !== 1) { end(false); return; }
        const row = rowOf(e.target);
        if (!row) return;
        const t = e.touches[0];
        press = { row, x: t.clientX, y: t.clientY, touch: true };
        press.timer = setTimeout(() => { if (press) begin(press.x, press.y); }, HOLD_MS);
    };
    const tmove = (e) => {
        const t = e.touches[0];
        if (drag) { e.preventDefault(); move(t.clientX, t.clientY); return; }
        if (press && Math.hypot(t.clientX - press.x, t.clientY - press.y) > TOUCH_SLOP) { clearTimeout(press.timer); press = null; }
    };
    const tend = (e) => { if (drag) e.preventDefault(); end(e.type === 'touchend'); };
    // 길게 누르면 뜨는 메뉴(복사, 글 고르기)가 끌기를 가리지 않게
    const menu = (e) => { if (press?.touch || drag) e.preventDefault(); };
    const click = (e) => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } };

    root.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', pmove);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    root.addEventListener('touchstart', tstart, { passive: true });
    document.addEventListener('touchmove', tmove, { passive: false });
    document.addEventListener('touchend', tend, { passive: false });
    document.addEventListener('touchcancel', tend);
    root.addEventListener('contextmenu', menu);
    root.addEventListener('click', click, true);
    return {
        get dragging() { return !!drag; },
        stop() {
            end(false);
            root.removeEventListener('pointerdown', down);
            window.removeEventListener('pointermove', pmove);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            root.removeEventListener('touchstart', tstart);
            document.removeEventListener('touchmove', tmove);
            document.removeEventListener('touchend', tend);
            document.removeEventListener('touchcancel', tend);
            root.removeEventListener('contextmenu', menu);
            root.removeEventListener('click', click, true);
        },
    };
}
