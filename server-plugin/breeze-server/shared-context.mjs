// 실리태번의 getContext()(지금 상태를 묶어 주는 함수)는 부를 때마다 항목 약 200개를 새로 만든다.
// 확장은 대부분 필요한 값 하나를 읽으려고 이것을 부르고, 메시지나 버튼마다 되풀이해 부르는 확장도 있어 같은 묶음을 수천 번 만들었다.
// → 한 번에 이어서 실행되는 코드 안에서는 묶음의 값이 모두 지금 값과 같을 때 앞에서 만든 묶음을 다시 준다.
//   값이 하나라도 다르면(채팅을 옮김, 누가 묶음에 다른 값을 써 넣음) 새로 만든다: 앞서 받아 둔 묶음은 받은 때의 값을 그대로 지닌다.
//   이어서 실행되는 코드가 끝나면 버린다: 묶음에 새로 붙인 이름이 다음 일에 남지 않는다.
// 견줄 값은 이 파일에 적어 두지 않고 실리태번 코드의 묶음에서 읽는다: 버전마다 항목이 달라도 빠지지 않는다. 읽지 못하면 원본 그대로 보낸다.

const HEAD = 'export function getContext() {\n    return {\n', TAIL = '\n    };\n}\n';

/** 묶음 안쪽 글 → 맨 바깥 항목들의 글(주석은 뺀다) */
export function entriesOf(body) {
    const out = [];
    let depth = 0, entry = '';
    // 문자열, 주석, 그 밖의 한 글자
    for (const [token] of body.matchAll(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*|[\s\S]/g)) {
        if (/^\/[*/]/.test(token)) continue;
        if (/^[({[]$/.test(token)) depth++;
        else if (/^[)}\]]$/.test(token)) depth--;
        if (token === ',' && !depth) { out.push(entry.trim()); entry = ''; } else entry += token;
    }
    out.push(entry.trim());
    return depth ? null : out.filter(Boolean);
}

/**
 * 항목 글 → { key, now }. now 는 지금 값을 읽는 식이고, 부를 때마다 새로 만드는 것(묶음, 화살표 함수, bind)은 견줄 지금 값이 없어 null.
 * 이름과 값으로 읽히지 않으면 null
 */
function readEntry(entry) {
    const [, key, value = key] = entry.match(/^([A-Za-z_$][\w$]*)(?:\s*:\s*([\s\S]+))?$/) ?? [];
    if (!key) return null;
    const made = /^(?:\{|(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>)|\.bind\([\w$.]*\)$/.test(value);
    return { key, now: made ? null : value };
}

export function shareContext(text) {
    const start = text.indexOf(HEAD), end = text.indexOf(TAIL, start);
    if (start < 0 || end < 0) return null;
    const entries = entriesOf(text.slice(start + HEAD.length, end))?.map(readEntry);
    if (!entries?.length || entries.includes(null)) return null;
    const live = entries.filter(e => e.now), made = entries.filter(e => !e.now);
    // var: 다른 파일이 이 파일보다 먼저 실행되며 getContext 를 부를 수 있다
    const shared = `
/* breeze shared-context */
var breezeContext, breezeMade;
function breezeSameContext(c) {
    return ${[...live.map(e => `Object.is(c.${e.key}, (${e.now}))`), ...made.map((e, i) => `c.${e.key} === breezeMade[${i}]`)].join('\n        && ')};
}
export function getContext() {
    if (breezeContext && breezeSameContext(breezeContext)) return breezeContext;
    if (!breezeContext) queueMicrotask(() => { breezeContext = breezeMade = undefined; });
    const c = breezeContext = breezeNewContext();
    breezeMade = [${made.map(e => `c.${e.key}`).join(', ')}];
    return c;
}
`;
    const close = end + TAIL.length;
    return text.slice(0, start) + text.slice(start, close).replace('export function getContext()', 'function breezeNewContext()') + shared + text.slice(close);
}

export const SHARED_CONTEXT_PATCH = {
    feature: 'shared_context',
    url: '/scripts/st-context.js',
    steps: [{ apply: shareContext }],
};
