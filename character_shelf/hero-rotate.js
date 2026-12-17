// 선반 맨 위 배너 줄: 아래 점으로 몇째 배너인지 보이고, 가만히 두면 일정 간격으로 다음 배너로 넘어감(마지막 다음은 처음).
// 손이나 마우스가 배너 위에 있거나 방금 직접 넘겼으면 기다림. '동작 줄이기'를 켠 기기에서는 넘기지 않음.
// 타이머는 그 배너 줄이 문서에 있는 동안만: 창을 닫거나 목록을 다시 그려 줄이 빠지면 다음 확인 때 멈춤.
import { reduced } from './motion.js';

const STEP_MS = 4000;    // 한 배너를 보여 주는 시간(정한 값, 잰 값 아님)
const CHECK_MS = 500;    // 넘길 때가 됐는지 보는 간격(정한 값, 잰 값 아님)
const states = new WeakMap();

/** 배너 하나가 차지하는 폭(배너 폭 + 사이 간격) */
const stepOf = (box) => box.children[1].offsetLeft - box.children[0].offsetLeft;
const indexOf = (box) => Math.round(box.scrollLeft / stepOf(box));

function markDots(box, dots) {
    const at = indexOf(box);
    [...dots.children].forEach((dot, i) => {
        dot.classList.toggle('bcs-on', i === at);
        dot.setAttribute('aria-current', String(i === at));
    });
}

function scrollToIndex(box, i) {
    box.scrollTo({ left: i * stepOf(box), behavior: reduced() ? 'auto' : 'smooth' });
}

/** 목록을 그린 뒤 부름: 배너가 둘 이상이면 점 표시와 넘기기를 붙임 */
export function watch(root) {
    const box = root.querySelector('.bcs-heroes'), dots = root.querySelector('.bcs-hero-dots');
    if (!box || !dots || states.has(box) || box.children.length < 2) return;
    const state = { last: Date.now(), hover: false };
    states.set(box, state);
    const touched = () => { state.last = Date.now(); };
    box.addEventListener('scroll', () => markDots(box, dots), { passive: true });
    box.addEventListener('pointerdown', touched, { passive: true });
    box.addEventListener('wheel', touched, { passive: true });
    box.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') state.hover = true; });
    box.addEventListener('pointerleave', () => { state.hover = false; touched(); });
    markDots(box, dots);
    const timer = setInterval(() => {
        if (!box.isConnected) return clearInterval(timer);
        if (state.hover || document.hidden || reduced() || Date.now() - state.last < STEP_MS) return;
        state.last = Date.now();
        scrollToIndex(box, (indexOf(box) + 1) % box.children.length);
    }, CHECK_MS);
}

/** 점을 누름: 그 배너로 가고 넘기기 시간은 처음부터 다시 */
export function show(root, i) {
    const box = root.querySelector('.bcs-heroes');
    if (!box || !box.children[i]) return;
    const state = states.get(box);
    if (state) state.last = Date.now();
    scrollToIndex(box, i);
}
