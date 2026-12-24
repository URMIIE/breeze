// 번역기 패널 프레임(frame.js)의 창 모양: 휴대폰 아래 패널과 PC 떠 있는 창, 머리로 옮기기, 옆 가장자리로 폭, 모서리로 크기, 두 번 눌러 처음 크기.
import { savedHeight, saveHeight } from '../../../lib/sheet_drag.js';

const PC_MIN = { w: 340, h: 360 };
const PHONE_MAX = 768;
const CORNER = 18;              // 오른쪽 아래 모서리의 크기 바꾸는 곳(브라우저가 그리는 손잡이)의 한 변(px)
const PHONE_MIN_SHARE = 0.5;    // 휴대폰 패널을 끌어 낮출 수 있는 만큼: 화면의 절반(Material 아래 패널의 반쯤 펼친 높이 기본값 halfExpandedRatio 0.5)
const PHONE_GAP = 8;            // 휴대폰 패널을 끌어 올릴 수 있는 위 끝(frame.css 의 휴대폰 패널 top 과 같은 값)

/** 창이 화면 밖으로 나가지 않게 자리와 크기를 줄인다 */
function clampRect({ x, y, w, h }) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const width = Math.min(Math.max(w, PC_MIN.w), vw - 16);
    const height = Math.min(Math.max(h, PC_MIN.h), vh - 16);
    return { x: Math.min(Math.max(x, 8), vw - width - 8), y: Math.min(Math.max(y, 8), vh - height - 8), w: width, h: height };
}

function centerRect(size) {
    const { w, h } = size;
    return clampRect({ x: (window.innerWidth - w) / 2, y: (window.innerHeight - h) / 2, w, h });
}

/**
 * 패널 하나의 창 모양을 맡는다. 이벤트는 달지 않는다: 돌려준 손(onDown 등)을 패널 프레임이 제 차례에 단다.
 * @param {object} o
 * @param {HTMLElement} o.root 패널의 뿌리  @param {HTMLElement} o.panel 패널  @param {HTMLElement} o.head 패널 머리
 * @param {object} o.api frame.js mount 의 api  @param {{ w: number, h: number }} o.size PC 창의 처음 크기
 * @param {() => void} o.fitSplit 폭이 바뀐 뒤 부른다(두 칸으로 둘지 다시 가린다)
 */
export function frameWindow({ root, panel, head, api, size, fitSplit }) {
    let phone = false, rect = null, drag = null, rectTimer = 0;

    function setMode() {
        phone = api.phone ?? window.innerWidth <= PHONE_MAX;
        root.classList.toggle('btr-frame-phone', phone);
        root.classList.toggle('btr-frame-pc', !phone);
        root.classList.toggle('pcwrap', !phone);
        panel.classList.toggle('page', phone);
        panel.classList.toggle('pop', !phone);
        if (phone) {
            const kept = api.phoneHeightKey ? savedHeight(api.phoneHeightKey) : null;
            panel.style.cssText = kept ? `top: ${phoneTopFor(kept)}px` : api.phoneTop ? `top: ${api.phoneTop}px` : '';
            return;
        }
        rect = clampRect(rect ?? api.rect ?? centerRect(size));
        placePanel();
    }

    // 휴대폰 패널 높이: 위 끝(top)으로 정한다(패널은 화면 아래에 붙어 있다)
    const phoneMin = () => Math.round(window.innerHeight * PHONE_MIN_SHARE);
    const phoneMax = () => window.innerHeight - PHONE_GAP;
    function phoneTopFor(height) {
        return window.innerHeight - Math.min(Math.max(height, phoneMin()), phoneMax());
    }
    const phoneHeight = api.phoneHeightKey ? {
        get: () => panel.offsetHeight,
        set: px => { panel.style.top = `${window.innerHeight - px}px`; },
        min: phoneMin,
        max: phoneMax,
        done: px => saveHeight(api.phoneHeightKey, px),
    } : null;

    function placePanel() {
        Object.assign(panel.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
    }

    // PC 창을 머리로 옮긴다. 누르는 곳(버튼) 위에서는 시작하지 않는다.
    // 손을 뗄 때까지 머리가 포인터를 붙잡으므로 패널 바깥으로 나가도 이어진다
    function startDrag(event) {
        if (phone || event.button !== 0 || !event.target.closest('.btr-frame-head') || event.target.closest('button')) return;
        drag = { id: event.pointerId, dx: event.clientX - rect.x, dy: event.clientY - rect.y };
        head.setPointerCapture(event.pointerId);
        event.preventDefault();
    }
    // 옆 가장자리를 끌어 폭만 바꾼다. 왼쪽을 끌면 오른쪽 끝은 제자리에 두고 왼쪽 끝이 움직인다
    function startEdge(event) {
        const edge = event.target.closest('.btr-frame-edge');
        if (phone || event.button !== 0 || !edge) return false;
        const right = rect.x + rect.w;
        // off: 잡은 곳과 그 가장자리 사이의 틈(끌기 시작할 때 가장자리가 손가락 쪽으로 튀지 않게)
        const off = edge.dataset.edge === 'right' ? right - event.clientX : event.clientX - rect.x;
        drag = { id: event.pointerId, edge: edge.dataset.edge, right, off };
        edge.setPointerCapture(event.pointerId);
        event.preventDefault();
        return true;
    }
    /** 가장자리를 끄는 동안의 자리와 폭: 가장 좁은 폭 아래로, 화면 밖으로는 가지 않는다 */
    function widened(pointerX) {
        if (drag.edge === 'right') {
            const most = window.innerWidth - 8 - rect.x;
            return { ...rect, w: Math.min(Math.max(pointerX + drag.off - rect.x, PC_MIN.w), most) };
        }
        const x = Math.min(Math.max(pointerX - drag.off, 8), drag.right - PC_MIN.w);
        return { ...rect, x, w: drag.right - x };
    }
    function onDown(event) {
        if (!startEdge(event)) startDrag(event);
    }
    function moveDrag(event) {
        if (!drag) panel.classList.toggle('btr-at-corner', !phone && atCorner(event));   // 모서리는 브라우저가 크기를 바꾸는 곳이라 요소가 없다: 자리로 가린다
        if (!drag || event.pointerId !== drag.id) return;
        rect = drag.edge ? widened(event.clientX) : clampRect({ ...rect, x: event.clientX - drag.dx, y: event.clientY - drag.dy });
        placePanel();
        if (drag.edge) fitSplit();
    }
    function endDrag(event) {
        if (!drag || event.pointerId !== drag.id) return;
        drag = null;
        api.onRect?.({ ...rect });
    }

    const atCorner = event => {
        const box = panel.getBoundingClientRect();
        return box.right - event.clientX <= CORNER && box.bottom - event.clientY <= CORNER;
    };
    // 머리나 크기를 바꾸는 곳을 두 번 누르면 처음 크기로 돌아가고, 기억해 둔 자리와 크기를 지우게 알린다
    function onDouble(event) {
        if (phone || event.target.closest('button')) return;
        const grip = event.target.closest('.btr-frame-head, .btr-frame-edge') || atCorner(event);
        if (!grip) return;
        rect = clampRect({ ...rect, ...size });
        placePanel();
        fitSplit();
        clearTimeout(rectTimer);
        api.onRect?.(null);
    }

    // 모서리로 크기를 바꾸면 나란히 둘지 다시 가리고, 다 바꾼 뒤 한 번만 알린다
    const sizeWatch = new ResizeObserver(() => {
        if (phone) return;
        const w = panel.offsetWidth, h = panel.offsetHeight;
        if (Math.abs(w - rect.w) < 1 && Math.abs(h - rect.h) < 1) return;
        rect = { ...rect, w, h };
        fitSplit();
        clearTimeout(rectTimer);
        rectTimer = setTimeout(() => api.onRect?.({ ...rect }), 300);
    });

    return {
        isPhone: () => phone,
        setMode, phoneHeight, onDown, moveDrag, endDrag, onDouble, sizeWatch,
        /** 패널을 닫을 때: 기다리는 자리 알림을 거두고 크기 감시를 끊는다 */
        stop() { clearTimeout(rectTimer); sizeWatch.disconnect(); },
    };
}
