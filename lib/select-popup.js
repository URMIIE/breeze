// 실리태번 고르기 칸(select)을 누르면 운영체제 목록 대신 breeze 목록을 칸 밑에 띄우는 공용 꼴(프리셋 폴더, 연결 프로필 목록).
// 누름은 창(window) 단계에서 먼저 받아 OS 고르기 목록이 안 뜨게 한다: 마우스는 pointerdown, 손가락은 움직이지 않고 뗄 때.

/**
 * isOurs(el): 그 칸인지, toggle(): 목록 열기 · 닫기, openByKey(): Enter, 스페이스, Alt+화살표로 열기.
 * 돌려주는 것: 떼기
 */
export function hookSelect({ isOurs, toggle, openByKey }) {
    let touch = null;
    const onPointerDown = (e) => {
        if (!isOurs(e.target)) return;
        e.stopPropagation(); e.preventDefault();
        if (e.pointerType !== 'touch') toggle();
    };
    const onTouchStart = (e) => {
        if (!isOurs(e.target)) return;
        e.stopPropagation();
        const t = e.touches?.[0];
        touch = t ? { x: t.clientX, y: t.clientY, el: e.target } : null;
    };
    const onTouchEnd = (e) => {
        if (!isOurs(e.target)) { touch = null; return; }
        e.stopPropagation();
        const t = e.changedTouches?.[0], start = touch;
        touch = null;
        if (!start || start.el !== e.target || (t && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10)) return;
        e.preventDefault();
        toggle();
    };
    const onSwallow = (e) => { if (isOurs(e.target)) { e.preventDefault(); e.stopPropagation(); } };
    const onSelectKey = (e) => {
        if (!isOurs(e.target)) return;
        if (e.key === 'Enter' || e.key === ' ' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
            e.preventDefault(); e.stopPropagation();
            openByKey();
        }
    };
    const hooks = [['pointerdown', onPointerDown], ['touchstart', onTouchStart], ['touchend', onTouchEnd], ['mousedown', onSwallow], ['click', onSwallow], ['keydown', onSelectKey]];
    for (const [type, fn] of hooks) window.addEventListener(type, fn, { capture: true, passive: type === 'touchstart' });
    return () => { for (const [type, fn] of hooks) window.removeEventListener(type, fn, { capture: true }); };
}

/**
 * 목록을 기준 칸(r = getBoundingClientRect) 밑에, 아래 자리가 모자라면 위에 둔다.
 * width: 목록 폭, alignRight: 기준 칸 오른쪽 끝에 맞춤, cap: 높이 상한
 */
export function placeBelow(panel, r, width, { alignRight = false, cap = Infinity } = {}) {
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const left = Math.max(8, Math.min(alignRight ? r.right - width : r.left, vw - width - 8));
    const below = vh - r.bottom - 8, above = r.top - 8;
    const up = below < 260 && above > below;
    Object.assign(panel.style, { left: `${left}px`, width: `${width}px` });
    if (up) { panel.style.top = ''; panel.style.bottom = `${vh - r.top + 2}px`; panel.style.maxHeight = `${Math.min(cap, above)}px`; }
    else { panel.style.bottom = ''; panel.style.top = `${r.bottom + 2}px`; panel.style.maxHeight = `${Math.min(cap, below)}px`; }
    // html 에 transform 을 건 테마(실리태번 style.css 의 html translateZ 와 html 높이 0 인 Dark V 1.0 등)에서는 fixed 가 화면 말고 html 상자를 기준으로 잡혀
    // bottom 이 html 바닥(높이 0 이면 맨 위)부터 재져 목록이 화면 위로 나갔음(2026-12-09, y -433). 놓인 자리를 재서 어긋난 만큼 옮김
    const got = panel.getBoundingClientRect(), off = up ? got.bottom - (r.top - 2) : got.top - (r.bottom + 2);
    if (Math.abs(off) > 1) {
        if (up) panel.style.bottom = `${parseFloat(panel.style.bottom) + off}px`;
        else panel.style.top = `${parseFloat(panel.style.top) - off}px`;
    }
    if (Math.abs(got.left - left) > 1) panel.style.left = `${2 * left - got.left}px`;   // 같은 까닭으로 옆으로 어긋난 것도
}

/** 화면 그리기 한 번에 한 번만 부르게(스크롤 신호마다 자리를 다시 재면 레이아웃을 계속 다시 계산함). cancel() 로 취소 */
export function onceAFrame(fn) {
    let id = 0;
    const run = () => { if (!id) id = requestAnimationFrame(() => { id = 0; fn(); }); };
    run.cancel = () => { cancelAnimationFrame(id); id = 0; };
    return run;
}

/**
 * 떠 있는 목록 창이 바깥 누름, Esc, 창 크기, 굴림을 듣게 한다(두 목록이 같은 코드를 복사해 쓰던 것을 모음, 2026-12-09 배포 전 점검).
 * isInside(el): 목록 창 밖이어도 닫지 않을 곳(연 칸, 입력창 버튼, 끌기 그림자), canEscape(): Esc 로 닫아도 되는 때(이름 고치는 중이면 아님),
 * back(): 닫은 뒤 초점을 돌려줄 곳, busy(): 끄는 중이라 자리를 다시 잡지 않을 때.
 * 돌려주는 것: 떼기
 */
export function listenWhileOpen({ panel, isInside, close, place, placeSoon, canEscape = () => true, back = () => null, busy = () => false }) {
    const onKey = (e) => {
        if (e.key !== 'Escape' || !canEscape()) return;
        e.preventDefault(); e.stopPropagation();
        const to = back();
        close();
        to?.focus?.({ preventScroll: true });
    };
    const onOutside = (e) => { if (!panel.contains(e.target) && !isInside(e.target)) close(); };
    // 폰 자판이 올라오며 창 크기가 바뀌는 건 닫지 않고 자리만 다시
    const onResize = () => { if (panel.contains(document.activeElement)) place(); else close(); };
    const onScroll = (e) => { if (!panel.contains(e.target) && !busy()) placeSoon(); };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('resize', onResize);
    document.addEventListener('scroll', onScroll, true);
    return () => {
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onOutside, true);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('scroll', onScroll, true);
        placeSoon.cancel?.();
    };
}
