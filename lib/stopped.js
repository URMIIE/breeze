// 누른 일(click)을 다른 코드가 breeze 보다 먼저 받아 멈췄는지 보기.
// 문서(document) 단계에 먼저 등록된 처리기가 멈추면 breeze 처리기는 아예 안 불려서, breeze 쪽에선 아무 흔적이 없다.
// 그래서 그보다 앞 단계(창, window)에서 먼저 받아, 그 이벤트 하나의 멈춤 함수만 덮어써 멈춘 쪽의 호출 기록(스택)을 남긴다.
// 멈춘 곳이 breeze 파일이면 남기지 않는다. 돌려주는 값: { stack } (다른 쪽이 멈췄을 때만 stack 이 채워짐)
const OWN = new URL('../', import.meta.url).href;
const JS_URL = /(https?:\/\/[^\s)]+?\.js)/g;

export function catchStop(e) {
    const seen = { stack: null };
    for (const name of ['stopImmediatePropagation', 'stopPropagation']) {
        const real = e[name];
        e[name] = function () {
            const stack = String(new Error().stack || '');
            // 첫 주소는 이 파일, 그다음이 멈춘 쪽
            const caller = [...stack.matchAll(JS_URL)].map(m => m[1])[1] || '';
            if (!seen.stack && !caller.startsWith(OWN)) seen.stack = stack;
            return real.call(this);
        };
    }
    return seen;
}
