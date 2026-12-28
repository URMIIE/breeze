// 사용자가 넣은 CSS 글을 규칙과 선언으로 나누고, 파일 맨 앞이나 감싼 자리 밖에 있어야 하는 것을 골라내는 함수들.
// 로딩 화면 꾸미기와 추론 칸 꾸미기가 같이 쓴다.

/** 맨 바깥 규칙(또는 @import 같은 한 줄)마다 나눔. 따옴표와 괄호 안의 ; 는 주소의 일부라 거기서 자르지 않음 */
export function splitTop(css) {
    const out = [];
    let i = 0;
    while (i < css.length) {
        const from = i;
        let depth = 0, paren = 0;
        for (; i < css.length; i++) {
            const c = css[i];
            if (c === '/' && css[i + 1] === '*') {
                const end = css.indexOf('*/', i + 2);
                i = end < 0 ? css.length : end + 1;
                continue;
            }
            if (c === '"' || c === "'") {
                for (i++; i < css.length && css[i] !== c; i++) if (css[i] === '\\') i++;
                continue;
            }
            if (c === '(') paren++;
            else if (c === ')') paren = Math.max(0, paren - 1);
            else if (c === '{') { depth++; paren = 0; }
            else if (c === '}') {
                depth--;
                paren = 0;
                if (depth <= 0) { i++; break; }
            } else if (c === ';' && depth === 0 && !paren) { i++; break; }
        }
        const part = css.slice(from, i).trim();
        if (part) out.push(part);
    }
    return out;
}

/** 선언 나누기: 따옴표와 괄호 안의 ; 는 건너뜀(그림을 글로 넣은 변수 값 url("data:…;base64,…")을 ; 로 잘라 파일이 그 뒤로 통째로 깨졌음) */
export function splitDecls(body) {
    const out = [];
    let cur = '', depth = 0, quote = '';
    for (let i = 0; i < body.length; i++) {
        const c = body[i];
        if (quote) {
            cur += c;
            if (c === '\\') cur += body[++i] ?? '';
            else if (c === quote) quote = '';
            continue;
        }
        if (c === '"' || c === "'") { quote = c; cur += c; continue; }
        if (c === '(') depth++;
        else if (c === ')') depth = Math.max(0, depth - 1);
        if (c === ';' && !depth) {
            if (cur.trim()) out.push(cur.trim());
            cur = '';
            continue;
        }
        cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

// 주소는 통째로 읽음: 굵기를 여럿 고른 글꼴 주소(wght@400;700)에는 ; 가 들어 있음
const IMPORT = /^[ \t]*@import\s+(?:url\(\s*(?:"[^"\n]*"|'[^'\n]*'|[^)\n]*)\s*\)|"[^"\n]*"|'[^'\n]*')[^;]*;[ \t]*$/gm;

/** @import 는 파일 맨 앞에만 쓸 수 있어서(다른 규칙이나 @media 뒤에 있으면 무시됨) 맨 앞으로 모음 */
export function hoistImports(text) {
    const imports = [];
    const rest = text.replace(IMPORT, (line) => { imports.push(line.trim()); return ''; });
    return imports.length ? `${[...new Set(imports)].join('\n')}\n${rest}` : text;
}

// 글(따옴표) 안의 /* 는 주석이 아님
const withoutComments = (css) => css.replace(/("(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')|\/\*[\s\S]*?(?:\*\/|$)/g, (_, text) => text || '');

/** 닫지 않고 끝난 괄호를 닫음: 맨 끝이면 브라우저가 닫아 주지만, 뒤에 다른 규칙을 이어 붙이면 그 규칙까지 안으로 들어감 */
function closeOpen(css) {
    let depth = 0;
    for (const [c] of css.matchAll(/"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|[{}]/g)) depth = c === '{' ? depth + 1 : c === '}' ? Math.max(0, depth - 1) : depth;
    return css + '}'.repeat(depth);
}

const GROUP = /^@(media|supports|container|layer)\b/i;
const STANDALONE = /^@(import|font-face|keyframes|-webkit-keyframes|property)\b/i;
const FROM_ROOT = /^(:root|html|body)(?![\w-])/i;
const ONLY_ROOT = /^(:root|html|body)$/i;

/**
 * CSS 를 다른 선택자 안에 넣어 감쌀 때 그 안에서는 먹지 않아 밖에 둬야 하는 규칙들.
 * 움직임(@keyframes)과 글꼴은 규칙 안에 들어가면 버려지고, :root 나 body 로 시작하는 선택자는 앞에 감싼 선택자가 붙어 맞는 곳이 없어짐.
 * 화면 전체를 바꾸지 않게 :root, html, body 만 적은 규칙은 변수 선언만, 이어지는 선택자가 있으면 about 이 든 것만 고름
 * @param {string} css
 * @param {string} about 선택자에 이 글이 있어야 고름(예: 'mes_reasoning')
 */
export function outsideRules(css, about) {
    return splitTop(closeOpen(withoutComments(css))).map((part) => {
        if (STANDALONE.test(part)) return part;
        const brace = part.indexOf('{');
        if (brace < 0) return '';
        const head = part.slice(0, brace).trim(), body = part.slice(brace + 1, part.lastIndexOf('}'));
        if (GROUP.test(head)) {
            const inner = outsideRules(body, about);
            return inner && `${head} {\n${inner}\n}`;
        }
        if (head.split(',').every(one => ONLY_ROOT.test(one.trim()))) {
            const vars = splitDecls(body).filter(d => d.startsWith('--'));
            return vars.length ? `${head} { ${vars.join('; ')}; }` : '';
        }
        return FROM_ROOT.test(head) && head.includes(about) ? part : '';
    }).filter(Boolean).join('\n');
}
