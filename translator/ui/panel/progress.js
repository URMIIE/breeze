// 아래 한 줄: 번역하는 동안 "번역 중 21/38" + 멈추기, 끊겼을 때 "8문단을 못 받았어요" + 이어서.
// 글을 가리지 않게 입력 칸 바로 위에 내용만큼의 작은 알 모양으로 뜬다. 휴대폰은 채팅 칸 가운데, PC 는 채팅 칸 오른쪽 안쪽(시안 가).
// 다른 답을 읽으러 올라가도 그 자리에 있고, 알을 누르면 번역 중인 답으로 간다. 끊겼을 때는 누르면 닫힌다.
// 자리는 글이 바뀔 때와 창 크기가 바뀔 때만 잰다(잦은 이벤트에 걸지 않는다).

const STORE_KEY = 'breeze.translator.progressPos';
const SLOTS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'];
const DRAG_START = 6;
const EDGE = 12;
const SNAP_RANGE = 56;   // 정해진 자리에서 이만큼(px) 안에 놓으면 그 자리에 붙인다. 표시 높이(약 36)보다 조금 넓게

let bar = null, onJump = null, onAction = null, measuring = false;
let corr = { x: 0, y: 0 };   // 테마가 fixed 의 기준을 옮겼을 때 화면 기준 좌표에 더해 줄 값
let drag = null, dragged = false;

const isPhone = () => window.innerWidth <= 768;

function readSlots() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) ?? {}; } catch { return {}; }
}

/**
 * 지금 화면 종류(휴대폰 · PC)에 기억된 자리. 붙은 자리면 그 이름, 아무 데나 놓았으면 { fx, fy }(놓을 수 있는 범위 안의 비율 0~1).
 * 비율로 두는 까닭: 창 크기가 바뀌어도 채팅 칸 안의 비슷한 곳에 남게.
 */
function currentSpot() {
    const saved = readSlots()[isPhone() ? 'phone' : 'pc'];
    if (SLOTS.includes(saved)) return saved;
    if (Number.isFinite(saved?.fx) && Number.isFinite(saved?.fy)) return saved;
    return isPhone() ? 'bottom-center' : 'bottom-right';
}

function saveSpot(spot) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...readSlots(), [isPhone() ? 'phone' : 'pc']: spot })); } catch { /* 저장소를 못 쓰면 이번만 기억 안 함 */ }
}

function build() {
    bar = document.createElement('div');
    bar.className = 'btr-bar';
    bar.hidden = true;
    bar.innerHTML = '<i class="btr-bar-dot"></i><span class="btr-bar-label"><i class="btr-bar-icon fa-solid fa-triangle-exclamation"></i><span class="btr-bar-text"></span></span>'
        + '<button type="button" class="btr-bar-action"></button>';
    bar.addEventListener('click', event => {
        if (dragged) { dragged = false; return; }   // 끌고 난 뒤의 손 뗌은 누름이 아니다
        if (event.target.closest('.btr-bar-action')) { event.stopPropagation(); onAction?.(); return; }
        onJump?.();
    });
    document.body.append(bar);
    window.addEventListener('resize', () => { if (!bar.hidden) measure(); });
}

/** 자리 이름의 왼쪽 위 좌표(화면 기준). 위는 위쪽 메뉴 줄 아래, 아래는 입력 칸 위, 좌우는 채팅 칸 안쪽 가장자리. */
function slotPoint(slot, size) {
    const chat = document.getElementById('chat')?.getBoundingClientRect();
    const form = document.getElementById('send_form')?.getBoundingClientRect();
    if (!chat || !form) return null;
    // 위쪽 끝: 채팅 칸 위쪽과 위쪽 메뉴 줄 아래 중 아래쪽. 테마가 메뉴 줄을 숨기면(높이 0) 채팅 칸 위쪽만 본다(숨긴 줄은 0으로 재져 화면 맨 위로 나갔다)
    const topBar = document.getElementById('top-bar')?.getBoundingClientRect();
    const top = topBar?.height > 0 ? Math.max(chat.top, topBar.bottom) : chat.top;
    const [v, h] = slot.split('-');
    const x = h === 'left' ? chat.left + EDGE : h === 'right' ? chat.right - EDGE - size.w : chat.left + (chat.width - size.w) / 2;
    const y = v === 'top' ? top + 8 : form.top - 8 - size.h;
    return { x, y };
}

/** 표시를 놓을 수 있는 범위(왼쪽 위 좌표 기준): 좌우는 채팅 칸 안쪽 가장자리, 위는 위쪽 메뉴 줄 아래, 아래는 입력 칸 위. */
function freeRange(size) {
    const top = slotPoint('top-left', size), bottom = slotPoint('bottom-right', size);
    if (!top || !bottom) return null;
    return { x0: top.x, x1: Math.max(top.x, bottom.x), y0: top.y, y1: Math.max(top.y, bottom.y) };
}

/** 놓을 자리가 채팅 밖의 작은 누르는 것(입력 칸을 여닫는 손잡이 등)의 가운데를 덮으면 그 위로 올린 좌표 */
function clearOf(point, size) {
    if (!point) return point;
    const chat = document.getElementById('chat');
    for (const part of [.1, .5, .9]) {
        for (const el of document.elementsFromPoint(point.x + size.w / 2, point.y + size.h * part)) {
            if (bar.contains(el) || chat.contains(el) || el.contains(chat)) continue;
            const r = el.getBoundingClientRect(), mid = r.top + r.height / 2;
            if (r.height > 60 || mid < point.y || mid > point.y + size.h) continue;
            return { x: point.x, y: r.top - 8 - size.h };
        }
    }
    return point;
}

function spotPoint(spot, size) {
    if (typeof spot === 'string') return spot.startsWith('bottom') ? clearOf(slotPoint(spot, size), size) : slotPoint(spot, size);
    const r = freeRange(size);
    if (!r) return null;
    return { x: r.x0 + (r.x1 - r.x0) * spot.fx, y: r.y0 + (r.y1 - r.y0) * spot.fy };
}

function place(x, y) {
    bar.style.left = `${x + corr.x}px`;
    bar.style.top = `${y + corr.y}px`;
}

/**
 * 기억된 자리에 놓는다. 테마가 html · body 에 transform 을 걸면 position: fixed 의 기준이 화면이 아니라 그 상자가 된다(휴대폰 테마에서 표시가 화면 위로 나갔다).
 * 그래서 0,0 에 놓아 실제로 어디 놓이는지 재고, 그 차이를 corr 로 두어 화면 기준 좌표에 더한다.
 */
function measureNow() {
    if (drag?.active) return;
    const chat = document.getElementById('chat')?.getBoundingClientRect();
    if (!chat) return;
    // 붙는 움직임(0.18초)이 남아 있으면 끈다: 0,0 에서 재는 순간이 움직임의 시작점이 되어 구석에서 날아왔다
    bar.style.transition = 'none';
    // 내용만큼의 폭: 먼저 맨 왼쪽에 두고 크기를 잰다. 같은 차례 안에서 재고 놓으므로 0,0 은 화면에 그려지지 않는다
    Object.assign(bar.style, { maxWidth: `${chat.width - 2 * EDGE}px`, left: '0px', top: '0px', bottom: 'auto', right: 'auto' });
    const placed = bar.getBoundingClientRect();
    corr = { x: -placed.left, y: -placed.top };
    const size = { w: bar.offsetWidth, h: bar.offsetHeight };
    const point = spotPoint(currentSpot(), size);
    if (point) place(point.x, point.y);
}

/** 창 크기가 바뀔 때: 잦게 오므로 한 프레임에 한 번만 잰다 */
function measure() {
    if (measuring) return;
    measuring = true;
    requestAnimationFrame(() => { measuring = false; measureNow(); });
}

/** 표시를 눌러 6px 넘게 끌면 손가락을 따라 움직이고, 놓으면 정해진 자리 가까이일 때만 그 자리에 붙는다. 멈춤 · 이어서 버튼은 끌기에서 뺀다. */
function onPointerDown(event) {
    if (event.button > 0 || event.target.closest('.btr-bar-action')) return;
    const rect = bar.getBoundingClientRect();
    drag = { id: event.pointerId, sx: event.clientX, sy: event.clientY, ox: rect.left - corr.x, oy: rect.top - corr.y, active: false };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerEnd);
    document.addEventListener('pointercancel', onPointerEnd);
}

function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.sx, dy = event.clientY - drag.sy;
    if (!drag.active) {
        if (Math.hypot(dx, dy) <= DRAG_START) return;
        drag.active = true;
        bar.classList.add('btr-bar-dragging');
        bar.style.transition = 'none';
        try { bar.setPointerCapture(drag.id); } catch { /* 이미 사라진 포인터 */ }
    }
    event.preventDefault();
    place(drag.ox + dx, drag.oy + dy);
}

function onPointerEnd(event) {
    if (!drag || event.pointerId !== drag.id) return;
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerEnd);
    document.removeEventListener('pointercancel', onPointerEnd);
    const wasDrag = drag.active;
    const { ox, oy, sx, sy } = drag;
    drag = null;
    bar.classList.remove('btr-bar-dragging');
    if (!wasDrag) return;
    dragged = event.type === 'pointerup';
    snap(ox + event.clientX - sx, oy + event.clientY - sy);
}

/** 정해진 자리 가까이 놓았으면 그 자리에 붙이고 이름을, 아니면 놓은 곳(채팅 칸 안으로 맞춤)에 두고 비율을 기억한다. */
function snap(x, y) {
    const size = { w: bar.offsetWidth, h: bar.offsetHeight };
    let best = null, bestDist = Infinity;
    for (const slot of SLOTS) {
        const point = slotPoint(slot, size);
        if (!point) continue;
        const dist = Math.hypot(point.x - x, point.y - y);
        if (dist < bestDist) { best = { slot, point }; bestDist = dist; }
    }
    if (!best) return;
    let target = best.point;
    if (bestDist <= SNAP_RANGE) saveSpot(best.slot);
    else {
        const r = freeRange(size);
        const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
        target = { x: clamp(x, r.x0, r.x1), y: clamp(y, r.y0, r.y1) };
        const ratio = (v, a, b) => (b > a ? (v - a) / (b - a) : 0);
        saveSpot({ fx: ratio(target.x, r.x0, r.x1), fy: ratio(target.y, r.y0, r.y1) });
    }
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    bar.style.transition = smooth ? 'left 0.18s ease, top 0.18s ease' : 'none';
    place(target.x, target.y);
    if (smooth) setTimeout(() => { if (!drag) bar.style.transition = ''; }, 220);
}

function paint({ text, count = '', action, warn, jump, act }) {
    if (!bar) build();
    bar.classList.toggle('btr-bar-warn', Boolean(warn));
    const label = bar.querySelector('.btr-bar-text');
    label.textContent = text;
    if (count) {
        const span = document.createElement('span');
        span.className = 'btr-bar-count';
        span.textContent = count;
        label.append(span);
    }
    // 번역 중에는 동그란 멈춤 버튼(글자 없이 아이콘 + 이름), 끊겼을 때는 글자 버튼
    const button = bar.querySelector('.btr-bar-action');
    button.classList.toggle('btr-bar-stop', !warn);
    button.replaceChildren();
    if (warn) button.textContent = action;
    else {
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-stop';
        button.append(icon);
    }
    button.setAttribute('aria-label', action);
    onJump = jump ?? null;
    onAction = act ?? null;
    if (bar.hidden) {
        bar.hidden = false;
        bar.addEventListener('pointerdown', onPointerDown);
    }
    measureNow();   // 글이 바뀌면 폭이 달라지므로 바꾼 자리에서 바로 다시 놓는다(다음 프레임에 놓으면 한 프레임은 넓어진 채 옛 자리에 그려져 튀었다)
}

/**
 * 번역하는 동안. 답 하나면 "번역 중 12/56"(받은 문단 / 전체 문단), 채팅 전부 번역이면 "번역 중 답 2/5 문단 12/56".
 * @param {{ done?: number, total?: number, answers?: { at: number, total: number }, onStop: () => void, onJump?: () => void }} o
 *   done · total 문단 수(아직 모르면 비움), answers 채팅 전부 번역에서 지금 답이 몇 번째인지
 */
export function showRunning({ done, total, answers, onStop, onJump: jump }) {
    const parts = [];
    if (answers?.total > 0) parts.push(`답 ${answers.at}/${answers.total}`);
    if (Number.isFinite(total) && total > 0) parts.push(`${answers ? '문단 ' : ''}${done ?? 0}/${total}`);
    paint({ text: '번역 중', count: parts.join(' '), action: '멈추기', act: onStop, jump });
}

/**
 * 끊겼거나 일부를 못 받았을 때. 표시를 누르면 닫힌다. requests 가 있으면 '이어서', 없으면 '다시 번역'.
 * @param {{ text: string, requests?: number, onAction: () => void }} o
 */
export function showProblem({ text, requests = 0, onAction: act }) {
    paint({ text, action: requests > 0 ? '이어서' : '재번역', warn: true, act, jump: hide });
}

export function hide() {
    if (!bar) return;
    bar.hidden = true;
    bar.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerEnd);
    document.removeEventListener('pointercancel', onPointerEnd);
    drag = null;
    onJump = onAction = null;
}
