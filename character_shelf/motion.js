// 캐릭터 목록 창의 움직임. 화면은 누른 즉시 바뀌어 있고 움직임만 그 위에 얹음(transform, opacity 만 써서 움직이는 동안에도 누를 수 있음).
// '동작 줄이기'를 켠 기기에서는 아무것도 움직이지 않음.

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const EASE = 'cubic-bezier(.2, .8, .2, 1)';

// 화면의 깊이: 더 깊은 곳으로 가면 오른쪽에서, 돌아오면 왼쪽에서 들어옴
const DEPTH = { library: 0, folder: 1, manage: 1, add: 1, info: 2, editor: 3 };
const SHIFT_PX = 18;

/**
 * 화면이 바뀐 뒤 부름. before 와 now = { view, layout }, before 가 없으면(창을 막 연 때) 창이 열리는 움직임만.
 * 화면이 같고 보기(선반, 목록, 격자)만 바뀌면 겹쳐 나타남, 둘 다 같으면(같은 화면을 다시 그림) 그대로
 */
export function enterBody(body, before, now) {
    // 앞 화면의 움직임이 출발 전에 멈춰 있으면 본문이 흐린 채 남으니 먼저 지움
    body.getAnimations().forEach(a => a.cancel());
    if (!before || now.view === 'editor' || reduced()) return;
    const way = Math.sign(DEPTH[now.view] - DEPTH[before.view]);
    if (!way && (now.view !== 'library' || now.layout === before.layout)) return;
    const run = body.animate(
        [{ opacity: .35, transform: way ? `translateX(${way * SHIFT_PX}px)` : 'none' }, { opacity: 1, transform: 'none' }],
        { duration: 200, easing: EASE },
    );
    // 사진이 많은 선반은 휴대폰에서 첫 장면을 그리는 데 움직임 시간보다 오래 걸려, 보일 때는 이미 끝나 있었음:
    //   첫 장면은 출발 자리로 그리고, 그 장면이 그려진 다음 프레임부터 움직임
    run.pause();
    requestAnimationFrame(() => requestAnimationFrame(() => run.play()));
}

/** 창이 제자리에서 서서히 나타남 */
export function fadeIn(win) {
    if (reduced()) return;
    // 사라지는 중에 다시 열면 그 움직임부터 멈춤
    win.getAnimations().forEach(a => a.cancel());
    win.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90, easing: 'ease-out' });
}

/** 창이 제자리에서 서서히 사라짐. 다 사라진 뒤 done */
export function fadeOut(win, done) {
    if (reduced()) return done();
    win.getAnimations().forEach(a => a.cancel());
    win.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-in' }).finished.then(done, done);
}

/** 높이가 바뀐 칸을 앞 높이에서 새 높이까지 펼치거나 접음 */
export function growFrom(el, from) {
    const to = el?.offsetHeight;
    if (!el || from === to || reduced()) return;
    el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 200, easing: EASE });
}
