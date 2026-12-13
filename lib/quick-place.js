// 프리셋 폴더와 연결 프로필 목록을 어디서 여는지(버튼 자리): 입력창 버튼 줄(bar, 기본), 떠 있는 버튼(float), 입력창 위 줄(strip).
// 2026-12-11 사용자 '둘 다, 설정에서 고름', '새 자리로 대신', 시안 patches/perf-check/out/design/breeze-quick-place-mock.html
// ('떠있는건 오른쪽정렬로', '플로팅버튼은 너무 커' → 줄은 오른쪽 맞춤, 버튼 30px).
// 2026-12-12 사용자 '각각 다른기능인데 왜 둘다 같이 떠있게만들음', '바로 위에뜨게만들어야지', 시안 breeze-quick-place-mock2.html 'a로':
// 자리는 기능마다 따로 고름. 떠 있는 버튼도 기능마다 하나(그 기능 아이콘, 그 목록만), 입력창 위 줄은 입력창(#send_form) 바로 앞.
// 두 기능이 register 로 자기 목록을 맡기고, 저장은 둘이 같이 쓰는 설정(options.quick_place) 안에 기능 이름별로 둔다.
// 저장값: { preset: { place, fx, fy }, cp: { place, fx, fy } }(fx, fy = 떠 있는 버튼의 오른쪽, 아래 여백 px. 없으면 입력창 오른쪽 위)
import { dragWith, MARGIN } from './window-drag.js';
import { keepPlaced } from './quick-button.js';
import { onceAFrame } from './select-popup.js';

export const PLACES = [
    ['bar', '입력창 버튼', '입력창 옆'],
    ['float', '플로팅 버튼', '끌어 옮기기'],
    ['strip', '입력창 위 줄', '이름 표시'],
];
const FLOAT_ID = (k) => `etk-qp-float-${k}`, STRIP_ID = 'etk-qp-strip';
const ORDER = ['preset', 'cp'];   // 칸 차례, 처음 놓는 떠 있는 버튼 차례: 프리셋, 연결 프로필

let api = null;
const parts = new Map();   // key → { label, icon(), name(), openFrom(el), closeIfFrom(el), isOpenFrom(el), onChange(fn) → 떼기, showBar(on) }
const offs = new Map();    // key → 이름이 바뀔 때 듣기 떼기
let unPlace = null, stripWatch = null;

/** 기능 key 의 저장 칸. 12-11 판의 한 값({ place, fx, fy })이 남아 있으면 두 기능에 나눠 넣고 지움 */
function store(key) {
    const all = api?.shared('quick_place') ?? {};
    if (typeof all.place === 'string') {
        for (const k of ORDER) all[k] ??= { place: all.place };
        if (Number.isFinite(all.fx)) Object.assign(all.preset, { fx: all.fx, fy: all.fy });
        delete all.place; delete all.fx; delete all.fy;
    }
    return (all[key] ??= {});
}
export const placeOf = (key) => { const v = store(key).place; return PLACES.some(([k]) => k === v) ? v : 'bar'; };
const keysAt = (where) => ORDER.filter(k => parts.has(k) && placeOf(k) === where);

/** 기능이 켜질 때. a: 그 기능의 api(같이 쓰는 설정을 읽으려고) */
export function register(key, part, a) {
    api ??= a;
    parts.set(key, part);
    offs.get(key)?.();
    offs.set(key, part.onChange(() => paintNames()));
    apply();
}
export function unregister(key) {
    const p = parts.get(key);
    if (!p) return;
    for (const el of anchorsOf(key)) p.closeIfFrom(el);
    offs.get(key)?.(); offs.delete(key);
    parts.delete(key);
    apply();
}
/** 설정에서 key 기능의 자리를 바꿈 */
export function setPlace(key, v, a) {
    api ??= a;
    store(key).place = v;
    api.save();
    apply();
}

const anchorsOf = (key) => [document.getElementById(FLOAT_ID(key))?.querySelector('button'), document.querySelector(`#${STRIP_ID} [data-k="${key}"]`)].filter(Boolean);

function apply() {
    for (const [k, p] of parts) p.showBar(placeOf(k) === 'bar');
    for (const k of ORDER) removeFloat(k);
    removeStrip();
    unPlace?.(); unPlace = null;
    const floats = keysAt('float'), strip = keysAt('strip');
    for (const k of floats) makeFloat(k);
    if (strip.length) makeStrip(strip);
    if (floats.length || strip.length) unPlace = keepPlaced(placeAll, { themeDelay: 600 });
}
function placeAll() {
    for (const k of keysAt('float')) placeFloat(k);
    placeStrip();
}

// ───────── 떠 있는 버튼(기능마다 하나) ─────────
function makeFloat(key) {
    const p = parts.get(key);
    const box = document.createElement('div');
    box.id = FLOAT_ID(key);
    box.className = 'etk-qp-float';
    box.innerHTML = `<button type="button" aria-label="${p.label} 목록"><i class="fa-solid ${p.icon()}" aria-hidden="true"></i></button>`;
    const btn = box.querySelector('button');
    let moved = false;
    btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        moved = false;
        const r = box.getBoundingClientRect();
        const right0 = innerWidth - r.right, bottom0 = innerHeight - r.bottom;
        dragWith(e, (dx, dy) => {
            if (!moved && Math.hypot(dx, dy) < 6) return;   // 6px 안쪽은 누름
            if (!moved) { moved = true; p.closeIfFrom(btn); }
            setFloat(box, right0 - dx, bottom0 - dy);
        }, () => {
            if (!moved) return;
            const s = store(key), now = box.getBoundingClientRect();
            s.fx = Math.round(innerWidth - now.right); s.fy = Math.round(innerHeight - now.bottom);
            api.save();
        });
    });
    btn.addEventListener('click', (e) => {
        if (moved) { moved = false; e.preventDefault(); return; }
        if (p.isOpenFrom(btn)) p.closeIfFrom(btn); else p.openFrom(btn);
    });
    // 실리태번은 서랍 밖 mousedown, touchstart 에 서랍을 닫음: 버튼 누름은 목록과 같이 위로 올려 보내지 않음
    for (const type of ['mousedown', 'touchstart']) box.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    document.body.append(box);
    placeFloat(key);
}
function setFloat(box, right, bottom) {
    const w = box.offsetWidth || 30, h = box.offsetHeight || 30;
    right = Math.min(Math.max(MARGIN, right), innerWidth - w - MARGIN);
    bottom = Math.min(Math.max(MARGIN, bottom), innerHeight - h - MARGIN);
    Object.assign(box.style, { right: `${right}px`, bottom: `${bottom}px` });
    // html 에 transform 을 건 테마에서 html 높이가 0 이면(Dark V 1.0, Classic Page - Dark) fixed 가 화면 말고 html 상자를 기준으로 잡혀
    // 버튼이 화면 위로 나갔음(2026-12-11 8001, top -213). 목록 창(select-popup.js placeBelow)과 같이, 놓인 자리를 재서 어긋난 만큼 옮김
    const got = box.getBoundingClientRect();
    const offY = got.bottom - (innerHeight - bottom), offX = got.right - (innerWidth - right);
    if (Math.abs(offY) > 1) box.style.bottom = `${bottom + offY}px`;
    if (Math.abs(offX) > 1) box.style.right = `${right + offX}px`;
}
function placeFloat(key) {
    const box = document.getElementById(FLOAT_ID(key));
    if (!box) return;
    const s = store(key);
    if (Number.isFinite(s.fx) && Number.isFinite(s.fy)) return setFloat(box, s.fx, s.fy);
    // 처음 자리: 입력창 오른쪽 위. 둘 다 떠 있으면 왼쪽으로 하나씩 비켜 나란히
    const nth = keysAt('float').indexOf(key);
    const form = document.getElementById('send_form')?.getBoundingClientRect();
    const right = (form?.width ? innerWidth - form.right + 6 : 14) + Math.max(0, nth) * ((box.offsetWidth || 30) + 8);   // PC 폭은 40px 라 버튼 폭만큼 비킴
    setFloat(box, right, form?.height ? innerHeight - form.top + 8 : 70);
}
function removeFloat(key) {
    const box = document.getElementById(FLOAT_ID(key));
    if (!box) return;
    parts.get(key)?.closeIfFrom(box.querySelector('button'));
    box.remove();
}

// ───────── 입력창 위 줄 ─────────
function makeStrip(keys) {
    const sheld = document.getElementById('form_sheld');
    if (!sheld) return;
    const strip = document.createElement('div');
    strip.id = STRIP_ID;
    strip.innerHTML = keys.map(k => `<button type="button" class="etk-qp-chip" data-k="${k}"><i class="fa-solid" aria-hidden="true"></i><span></span></button>`).join('');
    strip.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-k]');
        const p = chip && parts.get(chip.dataset.k);
        if (!p) return;
        if (p.isOpenFrom(chip)) return p.closeIfFrom(chip);
        for (const c of strip.querySelectorAll('[data-k]')) parts.get(c.dataset.k)?.closeIfFrom(c);
        p.openFrom(chip);
    });
    for (const type of ['mousedown', 'touchstart']) strip.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    document.body.append(strip);   // 자리는 placeStrip 이 잡음
    paintNames();
    placeStrip();
    // 다른 확장이 입력창 묶음에 줄을 늦게 넣거나 다시 넣으면 자리를 다시(바로 밑 칸만 봄)
    stripWatch = new MutationObserver(placeStripSoon);   // 한 번에 여러 줄이 바뀌어도 한 프레임에 한 번
    stripWatch.observe(sheld, { childList: true });
}
// 자리: 입력창(#send_form) 바로 앞. 딸깍 바처럼 입력창에 붙던 다른 줄은 이 줄 위로 올라감(2026-12-12 사용자 '바로 위에뜨게').
// 그래도 absolute 로 튀어나와 줄에 겹치는 것(QR 시트 손잡이 등)이 있으면 그만큼 아래 여백을 둠
function placeStrip() {
    const strip = document.getElementById(STRIP_ID), form = document.getElementById('send_form');
    const sheld = form?.parentElement;
    if (!strip || !sheld) return;
    // 사이에 높이 0인 것(QR 시트 #qrs_root 처럼 늘 입력창 바로 앞에 붙는 것)만 있으면 바로 위로 침. 둘 다 '바로 앞'을 고집하면
    // 서로 자리를 뺏어 끝없이 옮겨졌음(2026-12-12 8001, 3초에 24번)
    let ok = false;
    for (let n = strip.nextElementSibling; n; n = n.nextElementSibling) { if (n === form) { ok = true; break; } if (n.offsetHeight) break; }
    if (!ok) form.before(strip);
    strip.style.paddingBottom = '';
    const top = strip.getBoundingClientRect().top;
    const chips = [...strip.children].map(c => c.getBoundingClientRect());   // 줄 전체 말고 칸과 겹칠 때만(가운데 QR 손잡이는 오른쪽 칸과 안 겹침)
    let over = 0;
    for (const el of sheld.querySelectorAll('*')) {
        if (strip.contains(el)) continue;
        const cs = getComputedStyle(el);
        if (cs.position !== 'absolute' || cs.visibility === 'hidden' || cs.opacity === '0') continue;   // 숨겨 둔 서랍(QR 시트 서랍 등)은 빼고
        const e = el.getBoundingClientRect();
        if (!e.height || !e.width || !chips.some(r => e.bottom > r.top && e.top < r.bottom && e.right > r.left && e.left < r.right)) continue;
        over = Math.max(over, e.bottom - top);   // 줄 아래쪽에서 올라온 것: 줄을 그 위로
    }
    if (over) strip.style.paddingBottom = `${Math.ceil(over) + 4}px`;
}
const placeStripSoon = onceAFrame(placeStrip);
/** 아이콘을 바꿨을 때 떠 있는 버튼과 입력창 위 줄 칸도 */
export const refresh = () => paintNames();
function paintNames() {
    for (const [k, p] of parts) {
        const i = document.getElementById(FLOAT_ID(k))?.querySelector('i');
        if (i) i.className = `fa-solid ${p.icon()}`;
    }
    const strip = document.getElementById(STRIP_ID);
    if (!strip) return;
    for (const chip of strip.querySelectorAll('[data-k]')) {
        const p = parts.get(chip.dataset.k);
        if (!p) continue;
        const name = p.name() || '없음';
        chip.querySelector('i').className = `fa-solid ${p.icon()}`;
        chip.querySelector('span').textContent = name;
        chip.setAttribute('aria-label', `${p.label}: ${name}`);
    }
}
function removeStrip() {
    stripWatch?.disconnect(); stripWatch = null;
    placeStripSoon.cancel();
    const strip = document.getElementById(STRIP_ID);
    if (!strip) return;
    for (const chip of strip.querySelectorAll('[data-k]')) parts.get(chip.dataset.k)?.closeIfFrom(chip);
    strip.remove();
}

/** 기능 key 설정 창의 '버튼 자리' 고르기: 그림 칸 셋(작은 입력창 그림에 버튼 자리를 점으로). onPick(v): 고른 값이 바뀔 때 */
export function placeOptions(box, a, key, onPick) {
    api ??= a;
    const wrap = document.createElement('div');
    wrap.className = 'etk-qp-opt';
    wrap.innerHTML = `<div class="etk-qp-opt-title">버튼 자리</div>
        <div class="etk-qp-tiles" role="radiogroup" aria-label="버튼 자리">${PLACES.map(([k, label, hint]) => `
            <button type="button" class="etk-qp-tile" role="radio" data-v="${k}">
                <span class="etk-qp-mini" aria-hidden="true"><span class="etk-qp-mini-bar"></span><span class="etk-qp-mini-dot is-${k}"></span></span>
                <span class="etk-qp-tile-name">${label}</span><small>${hint}</small>
            </button>`).join('')}</div>`;
    const tiles = wrap.querySelectorAll('[data-v]');
    const show = () => { const v = placeOf(key); for (const t of tiles) t.setAttribute('aria-checked', String(t.dataset.v === v)); onPick?.(v); };
    show();
    wrap.addEventListener('click', (e) => {
        const v = e.target.closest('[data-v]')?.dataset.v;
        if (!v || v === placeOf(key)) return;
        setPlace(key, v, a);
        show();
    });
    box.append(wrap);
    return wrap;
}
