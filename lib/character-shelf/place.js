// 캐릭터 목록 창의 자리 · 크기: 옮기기, 크기 바꾸기, 화면 너비(PC · 휴대폰)별로 기억.
// 저장은 손을 놓을 때 한 번만(끄는 동안 저장하면 실리태번 설정 저장이 프레임마다 걸림).
import { dragWith, fit } from '../wand-window/drag.js';
import { bucket } from '../wand-window/settings.js';

// 처음 크기(시안 크기): 휴대폰도 아래 판이 아니라 떠 있는 창. 화면이 더 작으면 fit 이 화면 안까지 줄임
const FIRST = { wide: { w: 480, h: 720 }, narrow: { w: 362, h: 680 } };
export const MIN = { w: 280, h: 320 };

const placeOf = (o) => ((o.place ??= {})[bucket()] ??= {});

/** 처음 자리: 맨 위 캐릭터 버튼 바로 아래, 버튼 가운데에 맞춤(휴대폰은 화면 가운데) */
function firstSpot(w) {
    const b = document.getElementById('unimportantYes')?.getBoundingClientRect();
    const top = b?.height ? b.bottom + 8 : 60;
    const left = bucket() === 'narrow' || !b?.width ? (innerWidth - w) / 2 : b.left + b.width / 2 - w / 2;
    return { left, top };
}

export function applyPlace(win, o) {
    const p = placeOf(o), first = FIRST[bucket()];
    const w = p.w || first.w, h = p.h || first.h;
    const spot = Number.isFinite(p.x) ? { left: p.x * innerWidth, top: p.y * innerHeight } : firstSpot(w);
    const r = fit(spot.left, spot.top, w, h, MIN);
    Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px`, transform: '' });
}

// 크기는 끌어서 바꿨을 때만 저장: 옮기기만 해도 크기를 적어 두면 처음 크기를 바꿔도 그 사람 창에는 안 맞음
function remember(win, o, save, sized) {
    const r = win.getBoundingClientRect(), p = placeOf(o);
    p.x = r.left / innerWidth; p.y = r.top / innerHeight;
    if (sized) { p.w = Math.round(r.width); p.h = Math.round(r.height); }
    save();
}

/** 머리 줄을 끌어 옮기기: 끄는 동안은 transform 만 한 프레임에 한 번, 놓으면 자리로 굳히고 저장 */
export function moveByHead(e, win, o, save) {
    if (e.button > 0 || e.target.closest('button')) return;
    e.preventDefault();
    const start = win.getBoundingClientRect();
    win.classList.add('bcs-moving');
    dragWith(e, (dx, dy) => {
        const r = fit(start.left + dx, start.top + dy, start.width, start.height, MIN);
        win.style.transform = `translate3d(${r.left - start.left}px, ${r.top - start.top}px, 0)`;
    }, (dx, dy) => {
        win.classList.remove('bcs-moving');
        const r = fit(start.left + dx, start.top + dy, start.width, start.height, MIN);
        Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, transform: '' });
        if (dx || dy) remember(win, o, save, false);
    });
}

/** 가장자리 · 모서리를 끌어 크기 바꾸기: 오른쪽은 폭만, 아래는 높이만, 모서리는 둘 다. 놓을 때 한 번 저장 */
export function resizeByGrip(e, win, o, save) {
    if (e.button > 0) return;
    e.preventDefault();
    const start = win.getBoundingClientRect();
    const axis = e.currentTarget.dataset.axis, wide = axis !== 'y', tall = axis !== 'x';
    dragWith(e, (dx, dy) => {
        const w = Math.min(Math.max(MIN.w, start.width + (wide ? dx : 0)), innerWidth - start.left - 8);
        const h = Math.min(Math.max(MIN.h, start.height + (tall ? dy : 0)), innerHeight - start.top - 8);
        Object.assign(win.style, { width: `${w}px`, height: `${h}px` });
    }, (dx, dy) => { if (dx || dy) remember(win, o, save, true); });
}
