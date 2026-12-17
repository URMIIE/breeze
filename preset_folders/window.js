// 프리셋 폴더: 자세히 보기 창의 프레임. breeze 설정 창과 같은 형식으로 뒤를 어둡게 하지 않는다.
// PC 는 위 줄(.etk-pf-top)을 끌어 옮기고 오른쪽 아래 모서리(.etk-pf-rz)로 크기를 바꾼다. 휴대폰은 아래에서 올라오고 손잡이로 높이를 바꾼다.
// 자리와 크기는 화면 너비별(bucket)로 기억한다. 창 안의 내용은 detail.js 가 그린다.
import { dragWith, fit, bucket } from '../lib/window-drag.js';
import { sheetDrag } from '../lib/sheet_drag.js';

const POS_KEY = 'breeze.presetFolders.window';
const MIN = { w: 520, h: 360 };

export const narrow = () => bucket() === 'narrow';

function saved() { try { return JSON.parse(localStorage.getItem(POS_KEY) || '{}')[bucket()] || {}; } catch { return {}; } }
function remember(patch) {
    try {
        const all = JSON.parse(localStorage.getItem(POS_KEY) || '{}');
        all[bucket()] = { ...(all[bucket()] || {}), ...patch };
        localStorage.setItem(POS_KEY, JSON.stringify(all));
    } catch { /* 저장소가 막혀 있으면 이번만 */ }
}

/**
 * win 에 프레임을 붙인다: 처음 자리, 옮기기와 크기, 휴대폰 시트, 화면 크기가 바뀌면 다시 맞추기.
 * close: 휴대폰 시트를 아래로 끌어 닫을 때 부름. onMode: 시트와 창 사이를 오갈 때 부름. 돌려주는 것: 떼어 내는 함수
 */
export function frame(win, { close, onMode }) {
    const place = () => {
        const s = saved();
        const was = win.classList.contains('etk-pf-sheet');
        win.classList.toggle('etk-pf-sheet', narrow());
        if (was !== narrow()) onMode?.();   // 시트와 창 사이를 오가면 그 모양에만 있는 것(폰 폴더 패널)을 다시 그리게
        if (narrow()) {
            Object.assign(win.style, { left: '0px', top: '', width: '', height: `${Math.round(innerHeight * Math.min(0.94, Math.max(0.5, s.sheet || 0.86)))}px` });
            return;
        }
        const w = s.w || Math.min(880, innerWidth - 48), h = s.h || Math.min(620, innerHeight - 48);
        const r = fit(s.left ?? (innerWidth - w) / 2, s.top ?? (innerHeight - h) / 2, w, h, MIN);
        Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
    };
    // PC: 위 줄을 끌어 옮기기, 오른쪽 아래 모서리를 끌어 크기
    const onDown = (e) => {
        if (narrow() || e.button !== 0) return;
        const rz = e.target.closest('.etk-pf-rz');
        const top = e.target.closest('.etk-pf-top');
        if (!rz && (!top || e.target.closest('button, input, label'))) return;
        e.preventDefault();
        const b = win.getBoundingClientRect();
        win.classList.add('etk-pf-moving');
        const at = (dx, dy) => (rz ? fit(b.left, b.top, b.width + dx, b.height + dy, MIN) : fit(b.left + dx, b.top + dy, b.width, b.height));
        dragWith({ currentTarget: rz || top, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId },
            (dx, dy) => { const r = at(dx, dy); Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` }); },
            (dx, dy) => { win.classList.remove('etk-pf-moving'); const r = at(dx, dy); remember({ left: r.left, top: r.top, w: r.w, h: r.h }); });
    };
    win.addEventListener('pointerdown', onDown);
    const offSheet = sheetDrag(win, {
        zone: '.etk-pf-top', skip: '.etk-pf-tool, .etk-pf-chip, .etk-pf-search', close, active: narrow,
        height: { get: () => win.offsetHeight, set: (px) => { win.style.height = `${px}px`; }, min: () => Math.min(320, innerHeight * 0.5), max: () => innerHeight * 0.94, done: (px) => remember({ sheet: px / innerHeight }) },
    });
    window.addEventListener('resize', place);
    place();
    return () => {
        offSheet?.();
        win.removeEventListener('pointerdown', onDown);
        window.removeEventListener('resize', place);
    };
}
