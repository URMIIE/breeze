// 테마 맞추기: 화면에서 고르기(누른 곳 칸 찾기, 고르는 동안 누름 삼키기).
import { mode, ours } from './session.js';
import { SKIP } from './element-style.js';
import { looksEmpty, under } from './element-walk.js';
import { paintBar } from './bar.js';
import { closeZapChip, hideEl, zapTarget } from './hide.js';
import { closeCard, openCard } from './card.js';

export function startPicking(zap) {
    if (!mode) return;
    closeCard(); mode.list?.remove(); mode.list = null; mode.area?.remove(); mode.area = null;
    if (!zap) closeZapChip();
    mode.picking = true; mode.zap = !!zap; mode.hover = null;
    window.addEventListener('pointerdown', onPickDown, true);
    clearTimeout(swallowT);
    for (const t of SWALLOW) window.addEventListener(t, swallow, { capture: true, passive: false });
    window.addEventListener('pointermove', onPickMove, true);
    mode.bar.querySelector('.etk-tf-title').title = zap ? '숨길 곳을 눌러 주세요. Esc를 누르면 멈춰요' : '고칠 곳을 눌러 주세요. Esc를 누르면 멈춰요';
    paintBar();
}
// 고른 바로 그 누름의 손 뗌(mouseup · click)까지 실리태번에 안 가게: 고르자마자 막기를 풀면 그 click 이 들어가 메뉴 항목이 실행됐음 → 잠깐 뒤에 풂
const SWALLOW = ['click', 'mousedown', 'mouseup', 'pointerup', 'touchstart', 'touchend', 'dblclick', 'contextmenu'];
let swallowT = 0;
const unswallow = () => { for (const t of SWALLOW) window.removeEventListener(t, swallow, { capture: true }); };
export function stopPicking(soon) {
    if (!mode) return;
    mode.picking = false; mode.zap = false; mode.hover = null;
    window.removeEventListener('pointerdown', onPickDown, true);
    clearTimeout(swallowT);
    if (soon) swallowT = setTimeout(unswallow, 700); else unswallow();
    window.removeEventListener('pointermove', onPickMove, true);
    paintBar();
}
const swallow = (e) => { if (!ours(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } };
let moveT = 0;
function onPickMove(e) {
    if (!mode?.picking || moveT) return;
    const { clientX: x, clientY: y } = e;
    moveT = requestAnimationFrame(() => { moveT = 0; if (mode?.picking) mode.hover = mode.zap ? zapTarget(under(x, y)) : under(x, y)[0] || null; });
}
function onPickDown(e) {
    if (ours(e.target)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const stack = under(e.clientX, e.clientY);
    if (mode.zap) { hideEl(zapTarget(stack), e.clientX, e.clientY); return; }
    let el = stack[0];
    // 그림 위에 투명한 칸(메시지 안쪽 등)이 덮여 있으면 그 칸이 먼저 잡혀 그림을 못 골랐음 → 덮은 칸이 비어 보이면(바탕 · 테두리 · 바로 든 글 없음) 밑의 그림을 먼저
    const media = stack.find(x => /^(IMG|VIDEO|CANVAS|IFRAME)$/.test(x.tagName));
    if (el && media && el !== media && !el.contains(media) && looksEmpty(el)) el = media;
    // 줄 앞 아이콘(i · svg · 글꼴 아이콘)을 누르면 아이콘이 잡혀 줄의 여백 · 크기를 못 고쳤음 → 아이콘이 든 줄을 먼저(아이콘은 ↓로)
    if (el && el.matches('i, svg, svg *, [class*="fa-"]') && el.parentElement && !SKIP.has(el.parentElement.tagName)) el = el.closest('svg')?.parentElement || el.parentElement;
    stopPicking(true);
    if (!el) return;
    mode.trail = el; mode.point = [e.clientX, e.clientY]; mode.stack = stack.slice(0, 10);
    openCard(el, e.clientX, e.clientY);
}
