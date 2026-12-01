// 알림 보내기(emit)에 끼우는 조각. 디스크의 파일은 고치지 않고, 브라우저로 보낼 때 메모리에서만 끼운다.
// 본체는 메시지를 문서에 넣은 바로 뒤에 알림을 보내고, emit 은 처리기를 쉬지 않고 이어 돌려서
// 처리기들이 처음 쉴 때까지 브라우저가 새 메시지를 그리지 못함.
// 아래 여섯 알림만 첫 처리기 전에 화면 한 장을 기다리고, 처리기 사이에는 8ms 넘게 돌았을 때만 한 박자 쉰다.
// 처리기 순서 · 하나씩 기다리는 방식은 그대로(같은 for 고리 안에서 기다림만 더함).

const HELPERS = `
// 본체가 화면을 고친 바로 뒤에 보내는 알림. 처리기 전에 화면이 그려질 틈을 줌
const PAINT_FIRST_EVENTS = new Set(['chat_id_changed', 'message_swiped', 'user_message_rendered', 'character_message_rendered', 'message_updated', 'more_messages_loaded']);
const PAINT_FIRST_SLICE_MS = 8;
let paintFirstRestedAt = 0;

// 화면 한 장이 그려진 뒤 한 박자. 탭이 안 보이면 requestAnimationFrame 이 안 돌아서 50ms 타이머와 먼저 끝나는 쪽
function waitForPaint() {
    return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(fallback);
            resolve();
        };
        const fallback = setTimeout(finish, 50);
        requestAnimationFrame(() => setTimeout(finish, 0));
    });
}

// 첫 처리기 앞에서는 화면 한 장, 그 뒤로는 마지막으로 쉰 뒤 오래 돌았을 때만 한 박자. 쉴 일이 없으면 null(첫 처리기가 원래처럼 그 자리에서 돎).
// 안 보이는 탭은 타이머가 늦게 돌아 알림이 밀리므로 기다리지 않음
function restBeforeListener(index) {
    if (document.hidden) return null;
    if (index > 0 && performance.now() - paintFirstRestedAt <= PAINT_FIRST_SLICE_MS) return null;
    const rest = index === 0 ? waitForPaint() : new Promise((resolve) => setTimeout(resolve, 0));
    return rest.then(() => { paintFirstRestedAt = performance.now(); });
}
`;

export const PAINT_FIRST_PATCH = {
    feature: 'paint_first',
    url: '/lib/eventemitter.js',
    steps: [
        {
            find: '\nEventEmitter.prototype.emit = async function (event) {\n',
            replace: `${HELPERS}\nEventEmitter.prototype.emit = async function (event) {\n    const paintFirst = PAINT_FIRST_EVENTS.has(event);\n`,
        },
        {
            find: '            try {\n                await listeners[i].apply(this, args);\n',
            replace: '            const rest = paintFirst ? restBeforeListener(i) : null;\n            if (rest) await rest;\n            try {\n                await listeners[i].apply(this, args);\n',
        },
    ],
};
