// 누른 일(click)을 다른 코드가 breeze 보다 먼저 받아 멈췄는지 보기.
// 문서(document) 단계에 먼저 등록된 처리기가 멈추면 breeze 처리기는 아예 안 불려서, breeze 쪽에선 아무 흔적이 없다.
// 그래서 그보다 앞 단계(창, window)에서 먼저 받아, 그 이벤트 하나의 멈춤 함수만 덮어써 멈춘 쪽의 스택(스택)을 남긴다.
// 멈춘 곳이 breeze 파일이면 남기지 않는다. 돌려주는 값: { stack } (다른 쪽이 멈췄을 때만 stack 이 채워짐)
import { stackUrls, OWN_ROOT } from './core_caller.js';
import { swapIn } from './wrap.js';

export function catchStop(e) {
    const seen = { stack: null };
    for (const name of ['stopImmediatePropagation', 'stopPropagation']) {
        const real = e[name];
        e[name] = function () {
            const stack = String(new Error().stack || '');
            // 첫 주소는 이 파일, 그다음이 멈춘 쪽
            const caller = stackUrls(stack)[1] || '';
            if (!seen.stack && !caller.startsWith(OWN_ROOT)) seen.stack = stack;
            return real.call(this);
        };
    }
    return seen;
}

// 우리 처리기가 창(window) capture 라 더 앞에서 catchStop 을 걸 수 없을 때: 그 누름 바로 앞(pointerdown)부터 ms 동안만
// Event.prototype 의 멈춤 함수 둘을 한 겹 거쳐, test(이벤트)에 맞는 이벤트를 breeze 아닌 쪽이 멈추면 그 기록을 남긴다.
// 돌려주는 값: { stack }(멈춘 쪽이 있을 때만 채워짐). 그 기능이 그 버튼을 누를 때만 부를 것
export function stopsDuring(test, ms = 500) {
    const seen = { stack: null };
    const P = Event.prototype, slots = [];
    for (const name of ['stopImmediatePropagation', 'stopPropagation']) {
        let slot = null;
        const real = P[name];
        const mine = function () {
            if (slot.active() && !seen.stack && test(this)) {
                const stack = String(new Error().stack || '');
                const caller = stackUrls(stack)[1] || '';
                if (!caller.startsWith(OWN_ROOT)) seen.stack = stack;
            }
            return real.call(this);
        };
        // swapIn: 버튼을 빨리 두 번 눌러 이 감시가 겹쳐도, 뒤 감시가 풀릴 때 앞 감시를 되살리지 않음
        slots.push(slot = swapIn(P, name, mine));
    }
    setTimeout(() => slots.forEach(s => s.restore()), ms);
    return seen;
}

// 같은 쪽이 이어서 두 번 했을 때만 참. 바깥을 누르면 닫히는 창이 그 누름을 한 번 삼키거나 그때 마침 알림이 뜬 것처럼
// 우연히 한 번 겹친 것으로 기능이 쉬지 않게(2026-12-17). 사이에 아무 일이 없었으면 clear()
export function twice() {
    let last = '';
    return {
        hit(who) { const key = who?.folder || who?.name || ''; const again = !!key && key === last; last = key; return again; },
        clear() { last = ''; },
    };
}
