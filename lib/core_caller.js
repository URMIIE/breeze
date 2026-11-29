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

const FILE_URL = /(https?:\/\/[^\s)]+?\.js)/;
const THIRD_PARTY = /\/scripts\/extensions\/third-party\//;

// 위에서부터 줄마다 파일 주소를 보고, 확장 파일(감싼 겹 · 부른 확장) 줄은 건너뛰어 처음 나오는 실리태번 파일 경로
export function firstCoreFile(stack) {
    for (const line of String(stack || '').split('\n')) {
        const url = line.match(FILE_URL)?.[1];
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
