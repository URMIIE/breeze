// 요청 · 함수를 누가 불렀는지 호출 기록(오류 스택)으로 보기.
// 브라우저 기본 기록 길이는 10줄이라, fetch 같은 함수를 감싼 확장이 여러 겹 끼면 정작 부른 쪽 줄이 잘려 나간다.
// 그래서 볼 때만 길이를 늘려 뜨고 곧바로 되돌린다(다른 코드의 오류 기록 길이는 그대로).
const DEEP = 100;

export function deepStack() {
    const keep = Error.stackTraceLimit;
    try {
        Error.stackTraceLimit = DEEP;
        return new Error().stack || '';
    } finally {
        Error.stackTraceLimit = keep;
    }
}

const THIRD_PARTY = /\/scripts\/extensions\/third-party\//;

/** 스택 글에 든 .js 파일 주소들(위에서부터). 누가 불렀나를 보는 곳(who.js, stopped.js, 여기)이 같이 쓴다 */
export const stackUrls = (stack) => [...String(stack || '').matchAll(/(https?:\/\/[^\s)]+?\.js)/g)].map(m => m[1]);

// breeze 자기 폴더: 스택 · 스타일시트에서 breeze 자신의 것을 건너뛸 때 쓴다(폴더 이름을 바꿔 깔아도 맞게 실행 중 주소에서 읽음)
/** breeze 맨 위 폴더 주소(끝에 /) */
export const OWN_ROOT = new URL('../', import.meta.url).href;
/** breeze 폴더 이름(third-party 아래가 아니면 null) */
export const OWN_FOLDER = (() => {
    const raw = import.meta.url.match(/\/third-party\/([^/]+)\//)?.[1];
    if (!raw) return null;
    try { return decodeURIComponent(raw); } catch { return raw; }
})();

// 위에서부터 줄마다 파일 주소를 보고, 확장 파일(감싼 겹 · 부른 확장) 줄은 건너뛰어 처음 나오는 실리태번 파일 경로
export function firstCoreFile(stack) {
    for (const line of String(stack || '').split('\n')) {
        const url = stackUrls(line)[0];
        if (!url || THIRD_PARTY.test(url)) continue;
        return url.replace(/^https?:\/\/[^/]+/, '');
    }
    return '';
}

// 처음 나오는 실리태번 파일이 files(예: ['welcome-screen.js', 'script.js']) 중 하나일 때만 실리태번이 직접 부른 것.
// 다른 확장이 실리태번 이벤트 안에서 부른 것은 처음 나오는 실리태번 파일이 events.js 같은 다른 파일이라 걸러짐
export function calledByCore(files, stack = deepStack()) {
    const path = firstCoreFile(stack);
    return !!path && files.some(name => path.endsWith('/' + name));
}
