// 알림음 고르기 줄(릴): 세부 설정 화면에서 알림마다 소리를 고르는 옆으로 늘어선 이름 줄.
import { esc } from '../../lib/util.js';

// 알림음 고르기: 이름이 옆으로 늘어선 한 줄에서 가운데에 온 이름이 고른 소리.
// 밀기 · 끌기 · 화살표 · 휠 · 글쇠 어느 것으로 움직여도 멈춘 자리에서 한 번만 고른다(지나가는 이름마다 소리가 나면 시끄러움).
// 사람이 움직였을 때만 고른다: 창 크기가 바뀌어 줄이 저절로 다시 맞춰질 때 고른 소리가 바뀌면 안 됨
const SETTLE_MS = 160;   // 마지막 움직임 뒤 이만큼 가만히 있으면 멈춘 것으로 봄
export function tonePicker(list, start, onPick, onShow) {
    const row = document.createElement('div');
    row.className = 'etk-snd-reelrow';
    const arrow = (by, label) => `<div class="etk-snd-step" role="button" tabindex="0" data-step="${by}" aria-label="${label}"><i class="fa-solid fa-chevron-${by < 0 ? 'left' : 'right'}"></i></div>`;
    row.innerHTML = `${arrow(-1, '이전 알림음')}<div class="etk-snd-reel" tabindex="0" role="listbox" aria-label="알림음">${list.map((x, i) => `<span role="option" data-i="${i}">${esc(x.name)}</span>`).join('')}</div>${arrow(1, '다음 알림음')}`;
    const reel = row.querySelector('.etk-snd-reel');
    const r = { reel, names: [...reel.children], list, shown: -1, picked: start, aim: start, byHand: false, down: false, timer: 0, onPick, onShow };
    showName(r, start);
    reel.addEventListener('scroll', () => { if (r.byHand) { showName(r, nearestName(r)); waitSettle(r); } }, { passive: true });
    wireReelTouch(r); wireReelMouse(r); wireReelKeys(r);
    for (const btn of row.querySelectorAll('.etk-snd-step')) wireStep(r, btn);
    // 줄의 폭이 정해질 때(숨은 칸에서 만들어졌다가 보일 때 포함)와 바뀔 때마다 고른 이름을 가운데로: 한 번만 맞추면 폭이 0일 때 만들어진 줄은 첫 이름이 오른쪽으로 치우친 채 남았음
    new ResizeObserver(() => { if (!r.byHand) centerOn(r, r.picked, false); }).observe(reel);
    return row;
}
const nameMid = (n) => n.offsetLeft + n.offsetWidth / 2;
function nearestName(r) {
    const mid = r.reel.scrollLeft + r.reel.clientWidth / 2;
    let best = 0;
    r.names.forEach((n, i) => { if (Math.abs(nameMid(n) - mid) < Math.abs(nameMid(r.names[best]) - mid)) best = i; });
    return best;
}
function showName(r, i) {
    if (i === r.shown) return;
    r.names[r.shown]?.classList.remove('etk-snd-cur');
    r.shown = i;
    r.names[i].classList.add('etk-snd-cur');
    r.onShow(i);
}
function centerOn(r, i, smooth = true) {
    if (r.reel.clientWidth) r.reel.scrollTo({ left: nameMid(r.names[i]) - r.reel.clientWidth / 2, behavior: smooth ? 'smooth' : 'auto' });
}
function waitSettle(r) { clearTimeout(r.timer); r.timer = setTimeout(() => settled(r), SETTLE_MS); }
// 멈춘 자리: 손가락 · 마우스를 아직 떼지 않았으면 기다리고, 아니면 가운데 이름을 고름(전과 같은 이름이면 아무 일도 없음)
function settled(r) {
    if (r.down || !r.reel.isConnected || !r.reel.clientWidth) return;
    const i = nearestName(r);
    r.byHand = false; r.aim = i;
    showName(r, i);
    if (i !== r.picked) { r.picked = i; r.onPick(r.list[i]); }
}
// 사람이 고른 이름으로 가기(화살표 · 글쇠 · 휠 · 이름 누르기 · 끌다 놓기)
function aimAt(r, i) {
    r.aim = Math.min(r.names.length - 1, Math.max(0, i));
    r.byHand = true;
    waitSettle(r);
    centerOn(r, r.aim);
}
// 손가락으로 밀기: 넘기는 것은 브라우저가 하고, 손을 뗀 뒤 멈추면 고름
function wireReelTouch(r) {
    r.reel.addEventListener('touchstart', () => { r.down = true; r.byHand = true; }, { passive: true });
    for (const t of ['touchend', 'touchcancel']) r.reel.addEventListener(t, () => { r.down = false; waitSettle(r); }, { passive: true });
}
// 마우스로 끌기, 옆 이름 누르기
function wireReelMouse(r) {
    const { reel } = r;
    let dragged = false;
    reel.addEventListener('pointerdown', (e) => {
        dragged = false;
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        const x0 = e.clientX, left0 = reel.scrollLeft;
        const move = (ev) => {
            if (!dragged && Math.abs(ev.clientX - x0) < 4) return;
            dragged = true; r.down = true; r.byHand = true;
            reel.classList.add('etk-snd-drag');
            reel.scrollLeft = left0 - (ev.clientX - x0);
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            if (!dragged) return;
            r.down = false;
            reel.classList.remove('etk-snd-drag');
            aimAt(r, nearestName(r));
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up, { once: true });
    });
    // 끌다 놓은 것은 누름이 아님
    reel.addEventListener('click', (e) => {
        const name = e.target.closest('[data-i]');
        if (!dragged && name) aimAt(r, Number(name.dataset.i));
        dragged = false;
    });
}
function wireReelKeys(r) {
    r.reel.addEventListener('keydown', (e) => {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (by) { e.preventDefault(); aimAt(r, r.aim + by); }
    });
    // 세로 휠은 이 줄을 눌러 둔 동안만 넘김: 설정 화면을 휠로 내리다 이 줄 위를 지날 때 알림음이 바뀌면 안 됨. 옆으로 스크롤하는 휠은 브라우저가 그대로 넘김
    let last = 0;
    r.reel.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { r.byHand = true; waitSettle(r); return; }
        if (document.activeElement !== r.reel) return;
        e.preventDefault();
        if (e.timeStamp - last < 90) return;
        last = e.timeStamp;
        aimAt(r, r.aim + Math.sign(e.deltaY));
    }, { passive: false });
}
// 양 끝 화살표: 누르면 한 칸, 길게 누르면 빠르게 이어서 넘김
function wireStep(r, btn) {
    const by = Number(btn.dataset.step);
    let hold = 0, repeat = 0, held = false;
    const end = () => { clearTimeout(hold); clearInterval(repeat); };
    const fast = () => { held = true; repeat = setInterval(() => (btn.isConnected ? aimAt(r, r.aim + by) : end()), 110); };
    btn.addEventListener('pointerdown', () => { end(); held = false; hold = setTimeout(fast, 400); });
    for (const t of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(t, end);
    btn.addEventListener('click', () => { if (!held) aimAt(r, r.aim + by); held = false; });
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aimAt(r, r.aim + by); } });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());   // 휴대폰에서 길게 누르면 뜨는 메뉴
}
