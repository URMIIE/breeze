// 책장 크기: 가장자리 끌기, 휴대폰 높이 끌기, 칸 크기와 책장 높이 기억
import { el } from './state.js';

// ---------- 책장 크기: 넓은 화면은 옆 · 위 가장자리를 끌어서, 휴대폰은 위 머리를 끌어서(기기마다 기억) ----------
const PC_SIZE_KEY = 'qrShelf.pcSize';
const PHONE_HEIGHT_KEY = 'qrShelf.phoneHeight';
export const PHONE = '(max-width: 768px)';
function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
function writeJson(key, v) {
    try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장소가 막혀 있으면 이번만 */ }
}
const maxShelfHeight = () => Math.round(window.innerHeight * 0.9);
// '책장 높이' CSS 가 max-height 로도 묶어 두어서, 높이만 바꾸면 그 값에 막혀 늘지 않았다 → 둘 다 같은 값으로
function setShelfPx(d, px) {
    d.style.height = px ? `${px}px` : '';
    d.style.maxHeight = px ? `${px}px` : '';
}
/** 기억해 둔 크기를 책장에 입힘(없으면 '책장 높이' 고르기 값대로 CSS 가 정함) */
function applySavedSize(d) {
    setShelfPx(d, 0); d.style.width = ''; d.style.bottom = '';
    d.classList.remove('qrs-sized');
    if (matchMedia(PHONE).matches) {
        const h = readJson(PHONE_HEIGHT_KEY);
        if (h > 0) setShelfPx(d, Math.min(h, maxShelfHeight()));
        return;
    }
    const sz = readJson(PC_SIZE_KEY);
    if (!sz) return;
    if (sz.h > 0) setShelfPx(d, Math.min(sz.h, maxShelfHeight()));
    if (Number.isFinite(sz.b)) d.style.bottom = `${sz.b}px`;
    if (sz.w > 0) { d.style.width = `${Math.min(sz.w, d.parentElement?.clientWidth || sz.w)}px`; d.classList.add('qrs-sized'); }
}
function clearSavedSize() {
    const sz = readJson(PC_SIZE_KEY);
    writeJson(PC_SIZE_KEY, sz?.w ? { w: sz.w, ...(Number.isFinite(sz.b) ? { b: sz.b } : {}) } : null);
    writeJson(PHONE_HEIGHT_KEY, null);
    const d = document.getElementById('qrs_drawer');
    if (d) applySavedSize(d);
}
/** 렌더가 책장 안을 통째로 다시 쓰므로 그릴 때마다 가장자리를 다시 붙인다. 네 면 · 네 모서리 어디를 잡아도 크기가 바뀜 */
const RESIZE_SIDES = ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
function addResizeEdges(d) {
    for (const side of RESIZE_SIDES) {
        const edge = el(`<div class="qrs-rz qrs-rz-${side}" data-side="${side}"></div>`);
        edge.addEventListener('pointerdown', e => startEdgeDrag(e, d, side));
        d.append(edge);
    }
}
const MIN_SHELF_H = 180, MIN_SHELF_W = 320;
/**
 * 책장은 입력창 위에 아래 끝을 대고 서 있다(bottom 기준).
 * 위 면: 아래 끝은 그대로, 높이만. 아래 면: 아래 끝(bottom)을 옮기고 위 끝은 그대로(높이도 같이). 화면 위 · 아래 밖으로는 안 나감.
 * 옆 면: 가운데 둔 채로 넓어지므로 한쪽을 끈 만큼 양쪽이 같이 움직인다.
 */
function startEdgeDrag(e, d, side) {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, w0 = d.offsetWidth, h0 = d.offsetHeight;
    const rect = d.getBoundingClientRect();
    const b0 = parseFloat(getComputedStyle(d).bottom) || 0;
    const maxW = d.parentElement?.clientWidth || window.innerWidth;
    const move = ev => {
        const dy = ev.clientY - y0;
        if (side.startsWith('top')) {
            const room = rect.bottom;   // 위 끝이 화면 위를 넘지 않게
            setShelfPx(d, Math.min(Math.max(h0 - dy, MIN_SHELF_H), maxShelfHeight(), room));
        } else if (side.startsWith('bottom')) {
            const down = Math.min(Math.max(dy, MIN_SHELF_H - h0), window.innerHeight - rect.bottom);
            setShelfPx(d, h0 + down);
            d.style.bottom = `${b0 - down}px`;
        }
        if (side.endsWith('left') || side.endsWith('right')) {
            const dx = side.endsWith('left') ? x0 - ev.clientX : ev.clientX - x0;
            d.style.width = `${Math.min(Math.max(w0 + dx * 2, MIN_SHELF_W), maxW)}px`;
            d.classList.add('qrs-sized');
        }
    };
    const up = () => {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
        const sz = readJson(PC_SIZE_KEY) || {};
        if (side !== 'left' && side !== 'right') sz.h = d.offsetHeight;
        if (side.startsWith('bottom')) sz.b = parseFloat(d.style.bottom) || 0;
        if (side !== 'top' && side !== 'bottom') sz.w = d.offsetWidth;
        writeJson(PC_SIZE_KEY, sz);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
}
/** 휴대폰: 머리를 조금 끌면 높이가 바뀌고, 확 내리거나 가장 낮은 높이 아래로 멀리 내리면 닫힘(sheetDrag) */
function phoneHeightDrag(d) {
    return {
        get: () => d.offsetHeight,
        set: px => setShelfPx(d, px),
        min: () => 200,
        max: maxShelfHeight,
        done: px => writeJson(PHONE_HEIGHT_KEY, Math.round(px)),
    };
}

const SIZE_KEY = 'qrShelf.cardSize';
/** Card size is per device (phone and PC usually want different sizes). */
export function getCardSize() {
    try { return localStorage.getItem(SIZE_KEY) || 'normal'; } catch { return 'normal'; }
}
export function setCardSize(v) {
    try { localStorage.setItem(SIZE_KEY, v); } catch { /* private mode etc. */ }
    applyCardSize();
}
function applyCardSize() {
    const root = document.getElementById('qrs_root');
    root?.setAttribute('data-card-size', getCardSize());
    root?.setAttribute('data-height', getShelfHeight());
}

const HEIGHT_KEY = 'qrShelf.height';
/** How tall the open shelf gets; per device like the card size. */
/** 가장자리를 끌어 맞춘 높이가 있는지(이 기기) */
export function hasSavedHeight() {
    return matchMedia(PHONE).matches ? readJson(PHONE_HEIGHT_KEY) > 0 : readJson(PC_SIZE_KEY)?.h > 0;
}
export function getShelfHeight() {
    try { return localStorage.getItem(HEIGHT_KEY) || 'half'; } catch { return 'half'; }
}
export function setShelfHeight(v) {
    if (v === 'custom') return;   // 끌어 맞춘 크기 그대로
    try { localStorage.setItem(HEIGHT_KEY, v); } catch { /* ignore */ }
    applyCardSize();
    clearSavedSize();   // 고른 높이가 끌어 둔 크기에 가려지지 않게
}

export { readJson, writeJson, applySavedSize, addResizeEdges, phoneHeightDrag, applyCardSize };
