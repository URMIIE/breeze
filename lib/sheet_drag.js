// 휴대폰에서 아래 패널 · 떠 있는 창을 손가락으로 끌어 높이를 바꾸거나, 아래로 확 내려 닫는다.
// 끌기는 손잡이 막대 · 창 머리(zone)에서만 시작한다: 목록 · 글 칸을 끌어 스크롤하는 것과 부딪히지 않게.
// 그 안의 버튼 · 글 칸 · 고르는 칸을 누른 것은 끌기로 치지 않는다(누르기는 그대로).
// 닫을 때는 창이 이미 가진 닫는 함수(close)를 부른다. 이 파일은 닫는 길을 따로 만들지 않는다.
//
// 닫는 기준(아래 패널 끌어 닫기에서 흔히 쓰는 값):
//   빠르게 튕김: 손을 떼기 직전 아래로 0.4px/ms 넘게 움직였으면 닫는다(vaul VELOCITY_THRESHOLD 0.4,
//     Android Material BottomSheetBehavior 의 significantVelocityThreshold 500dp/s 와 비슷한 값)
//   멀리 끌어 내림: 패널 높이의 25% 넘게 내렸으면 닫는다(vaul CLOSE_THRESHOLD 0.25).
//     높이를 바꾸는 패널은 가장 낮은 높이 아래로 더 내린 거리를 그 가장 낮은 높이에 견준다
//   둘 다 아니면 높이를 바꾸는 패널은 놓은 높이로, 아닌 패널은 제자리로 돌아간다.
// 패널을 끌어 내리는 모습은 CSS translate 로만 그린다: 창들이 열고 닫는 움직임에 transform 을 써서 그것과 겹치지 않게.
//
// sheetDrag(panel, o) → 떼는 함수
//   panel: 끌면 내려가는 것(패널 · 창). pointerdown 은 이 안에서 받는다(머리를 다시 그려도 이어지게)
//   o.zone: 끌기를 시작하는 곳의 CSS 고르개(panel 안에서 찾음)
//   o.close(): 창의 닫는 함수
//   o.active?(): 지금 끌기를 받을지(휴대폰에서만). 없으면 화면 폭 768px 이하
//   o.height?: { get(), set(px), min(), max(), done(px) }  높이를 바꾸는 패널. set 은 끄는 동안 프레임마다, done 은 놓은 뒤 한 번(기억)
//   o.skip?: 끌기로 치지 않을 것을 더(이 파일의 SKIP 에 더해서)
//   o.mover?: 끌어 내리는 모습을 그릴 것. 없으면 panel(손잡이가 칸 밖에 있는 창은 panel 을 창으로, mover 를 칸으로)
//   o.fade?: 내려가는 동안 흐려지게(창 안의 칸처럼 내려가면 창 밖으로 삐져나오는 것)

const SKIP = 'button, input, textarea, select, option, a[href], label, summary, [contenteditable=""], [contenteditable="true"], [role="button"], [role="switch"], .interactable, .menu_button';
const SLOP = 6;           // 이만큼 움직이기 전엔 누름으로 둔다(손가락 떨림)
const FLING = 0.4;        // px/ms
const FAR = 0.25;         // 패널 높이에 견준 거리
const RECENT_MS = 100;    // 손 떼기 직전 이만큼의 움직임으로 빠르기를 잰다
const BACK_MS = 180;      // 제자리로 돌아가는 움직임
const NARROW = '(max-width: 768px)';

const narrow = () => matchMedia(NARROW).matches;

/**
 * 손 떼기 직전의 아래 방향 빠르기(px/ms): 마지막 움직임에서 RECENT_MS 앞까지의 움직임으로 잰다.
 * 움직임을 멈추고 RECENT_MS 넘게 있다가 떼면 0(멈췄다 놓은 것). 손 뗀 이벤트의 자리는 쓰지 않는다:
 * 화면이 바쁘면 움직임 이벤트가 몰려 늦게 오는데, 그때 손 뗀 이벤트까지 넣으면 마지막 구간이 0 으로 잡혔다
 */
function speedOf(moves, upAt) {
    const last = moves.at(-1);
    if (!last || upAt - last.t > RECENT_MS) return 0;
    const first = moves.find(s => last.t - s.t <= RECENT_MS) ?? last;
    const from = first === last ? moves[0] : first;
    const dt = last.t - from.t;
    return dt > 0 ? (last.y - from.y) / dt : 0;
}

function slideBack(panel) {
    panel.style.transition = `translate ${BACK_MS}ms ease, opacity ${BACK_MS}ms ease`;
    panel.style.translate = '';
    panel.style.opacity = '';
    setTimeout(() => { panel.style.transition = ''; }, BACK_MS);
}

// 닫힌 뒤에도 같은 패널을 다시 쓰는 창(숨겼다 다시 보이는 패널)이 있어, 닫는 움직임이 끝난 뒤 끌어 내린 자리를 지운다
function clearAfterClose(panel) {
    setTimeout(() => {
        panel.style.transition = '';
        panel.style.translate = '';
        panel.style.opacity = '';
    }, 300);
}

// 끌고 난 뒤 따라오는 click 이 머리에 놓인 다른 일을 하지 않게 한 번 삼킨다
function swallowNextClick() {
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, true), 400);
}

// ── 그리기 ──
/** 끌어 내린 거리만큼 내려 보이고, fade 면 흐리게 */
function paintPull(mover, pull, fade) {
    mover.style.translate = pull ? `0 ${pull}px` : '';
    if (fade) mover.style.opacity = pull ? String(Math.max(0.3, 1 - pull / 200)) : '';
}
/** 높이를 바꾸고, 가장 낮은 높이 아래로 내린 만큼(끌어 내리는 거리)을 돌려준다 */
function resizeSheet(h, h0, dy) {
    const want = h0 - dy, min = h.min(), max = h.max();
    h.set(Math.min(Math.max(want, min), max));
    return Math.max(0, min - want);
}

// ── 처리 ──
/** 놓을 때 닫을지: 아래로 빠르게 튕겼거나, 기준 높이의 FAR 만큼 넘게 끌어 내렸으면 */
const wantsClose = (done, e, base) => (speedOf(done.samples, e.timeStamp) > FLING && e.clientY > done.y0) || done.pull >= base * FAR;

export function sheetDrag(panel, o) {
    const active = o.active ?? narrow;
    const mover = o.mover ?? panel;
    let g = null;   // 지금 끄는 손가락: { id, y0, h0, moving, samples, pull }

    function begin(e) {
        if (g || (e.pointerType === 'mouse' && e.button !== 0) || !active()) return;
        const zone = e.target.closest?.(o.zone);
        if (!zone || !panel.contains(zone) || e.target.closest(SKIP) || (o.skip && e.target.closest(o.skip))) return;
        g = { id: e.pointerId, y0: e.clientY, h0: o.height?.get() ?? 0, moving: false, samples: [{ t: e.timeStamp, y: e.clientY }], pull: 0 };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', end, true);
        window.addEventListener('pointercancel', cancel, true);
    }

    function move(e) {
        if (e.pointerId !== g.id) return;
        const dy = e.clientY - g.y0;
        if (!g.moving) {
            if (Math.abs(dy) < SLOP) return;
            g.moving = true;
            mover.style.transition = 'none';
        }
        e.preventDefault();
        // 화면이 바빠 한 이벤트에 몰려 온 움직임도 제 시각으로 넣는다
        for (const c of e.getCoalescedEvents?.() ?? [e]) g.samples.push({ t: c.timeStamp, y: c.clientY });
        while (g.samples.length > 30) g.samples.shift();
        g.pull = o.height ? resizeSheet(o.height, g.h0, dy) : Math.max(0, dy);
        paintPull(mover, g.pull, o.fade);
    }

    function stopListening() {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', end, true);
        window.removeEventListener('pointercancel', cancel, true);
    }

    function end(e) {
        if (e.pointerId !== g.id) return;
        stopListening();
        const done = g;
        g = null;
        if (!done.moving) return;
        swallowNextClick();
        const base = o.height ? o.height.min() : mover.offsetHeight;
        if (wantsClose(done, e, base)) {
            clearAfterClose(mover);
            o.close();
            return;
        }
        slideBack(mover);
        o.height?.done(o.height.get());
    }

    // 브라우저가 손가락을 가져가면(전화가 오는 등) 놓은 것으로 치되 닫지는 않는다
    function cancel(e) {
        if (e.pointerId !== g.id) return;
        stopListening();
        const was = g;
        g = null;
        if (!was.moving) return;
        slideBack(mover);
        o.height?.done(o.height.get());
    }

    panel.addEventListener('pointerdown', begin);
    return () => {
        panel.removeEventListener('pointerdown', begin);
        if (g) stopListening();
        g = null;
    };
}

/**
 * 실리태번 창(callGenericPopup)으로 뜨는 breeze 창. 머리 = 창 내용 맨 위 제목(h3).
 * 닫기는 Esc 와 같은 길: 창(dialog)의 cancel 이벤트를 실리태번 창이 받아 '취소'로 닫는다.
 * 창을 띄우는 부름 바로 뒤(창이 문서에 붙은 뒤)에 내용 요소로 부른다
 */
export function popupDrag(content) {
    const dlg = content?.closest?.('dialog');
    if (!dlg) return () => {};
    // 머리에서 끄는 동안 브라우저가 창 안을 스크롤하지 않게(스크롤은 머리 아래 내용에서 그대로)
    const head = content.querySelector(':scope > h3:first-child') ?? (content.matches('h3') ? content : null);
    if (head) head.style.touchAction = 'none';
    const off = sheetDrag(dlg, {
        zone: '.popup-content > h3:first-child, .popup-content > :first-child > h3:first-child',
        close: () => dlg.dispatchEvent(new Event('cancel', { cancelable: true })),
    });
    dlg.addEventListener('close', off, { once: true });
    return off;
}

/** 기억해 둔 높이(px). 없거나 못 읽으면 null */
export function savedHeight(key) {
    try {
        const v = Number(localStorage.getItem(key));
        return Number.isFinite(v) && v > 0 ? v : null;
    } catch { return null; }
}

export function saveHeight(key, px) {
    try { localStorage.setItem(key, String(Math.round(px))); } catch { /* 저장소가 막혀 있으면 이번만 */ }
}
