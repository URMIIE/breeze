// 자리 지키기를 서버에서 미리: 파일로 오는 남의 CSS(확장 폴더 .css · css/user.css · 사용자 파일 .css)를 보낼 때
// 그 자리 선택자에 조건을 붙여 보낸다. 브라우저는 끝에 붙인 표시 규칙을 보고 그 시트를 다시 훑지 않는다(light-has.js).
// 선택자 고치기는 light-has.js 의 같은 함수(guardSelector)를 써서 브라우저에서 하던 것과 결과가 같다.
// 고친 글은 파일 자리 + 수정 시각 + 크기 + 켜진 자리로 기억해 두고, 그대로면 다시 고치지 않는다.
import fs from 'node:fs';
import vm from 'node:vm';

/** 고쳐 보낸 시트 끝에 붙이는 규칙(아무 요소에도 안 맞음). 브라우저가 이것을 보고 그 시트를 건너뜀 */
export const GUARDED_MARK = '#etk-guarded-sheet';

let api = null;
// light-has.js 를 문서 없는 곳에서 돌리면 글 바꾸기 함수만 돌려줌
function guardApi() {
    if (api) return api;
    const code = fs.readFileSync(new URL('./light-has.js', import.meta.url), 'utf8');
    api = vm.runInNewContext(code, {});
    return api;
}

// ───── CSS 글 읽기: 규칙 머리 글의 자리와 안쪽 규칙을 나무로 ─────

function skipComment(css, i) {
    const end = css.indexOf('*/', i + 2);
    return end < 0 ? css.length : end + 2;
}

function skipString(css, i) {
    const q = css[i];
    let j = i + 1;
    while (j < css.length && css[j] !== q) j += css[j] === '\\' ? 2 : 1;
    return j + 1;
}

// 머리 글 앞쪽의 빈칸 · 주석을 건너뛴 시작 자리
function contentStart(css, from, to) {
    let i = from;
    while (i < to) {
        if (/\s/.test(css[i])) { i++; continue; }
        if (css[i] === '/' && css[i + 1] === '*') { i = skipComment(css, i); continue; }
        break;
    }
    return i;
}

// from 부터 블록 끝('}' 또는 글 끝)까지 읽어 규칙 목록을 돌려줌. end: 닫는 '}' 자리
function readBlock(css, from) {
    const rules = [];
    let seg = from;
    for (let i = from; i < css.length;) {
        const c = css[i];
        if (c === '/' && css[i + 1] === '*') { i = skipComment(css, i); continue; }
        if (c === '"' || c === "'") { i = skipString(css, i); continue; }
        if (c === ';') { seg = ++i; continue; }
        if (c === '}') return { rules, end: i };
        if (c !== '{') { i++; continue; }
        const start = contentStart(css, seg, i);
        const head = css.slice(start, i);
        const inner = readBlock(css, i + 1);
        rules.push({ start, headEnd: i, head, children: inner.rules, at: head.startsWith('@') });
        i = inner.end + 1;
        seg = i;
    }
    return { rules, end: css.length };
}

const GROUPING = /^@(media|supports|layer|container|scope|document)\b/i;

// 고칠 자리 모으기. parent: 바깥 규칙 선택자를 풀어 쓴 글, keys: 지킬 자리
function collectEdits(rules, parent, keys, edits, stats) {
    for (const rule of rules) {
        if (rule.at) {
            if (GROUPING.test(rule.head)) collectEdits(rule.children, parent, keys, edits, stats);
            continue;   // @keyframes · @font-face 같은 것은 선택자가 아님
        }
        const raw = rule.head.trimEnd();
        // 선택자 사이에 든 주석은 빼고 읽음(브라우저가 읽는 선택자 글에도 주석은 없음). 고칠 때는 주석 없는 글로 바꿔 넣음
        const head = raw.includes('/*') ? raw.replace(/\/\*[\s\S]*?\*\//g, ' ').trim() : raw;
        const resolved = parent ? (api.splitTop(head) || [head]).map(p => api.resolveNested(p.trim(), parent)).join(', ') : head;
        const hasNestedStyle = rule.children.some(function nested(r) { return !r.at || r.children.some(nested); });
        const out = api.guardSelector(head, parent, keys);
        // 안에 CSS 규칙이 든 부모는 그대로(브라우저 쪽과 같은 까닭: 안쪽 & 까지 빠짐)
        if (out && !hasNestedStyle) { edits.push({ start: rule.start, end: rule.start + raw.length, text: out }); stats.changed++; }
        collectEdits(rule.children, resolved, keys, edits, stats);
    }
}

// 로딩 화면 조건에서 html 표시 쪽을 빼면 '그 자리 요소가 아닐 때만'이 되어, 표시와 상관없이 로딩 화면 요소에는 안 맞음
const SPLASH_GUARD = /:where\(:not\(html\.etk-own-splash (\*|:is\([^()]*\))\)\)/g;
const splashAlwaysOff = (selector) => selector.replace(SPLASH_GUARD, (_, self) => `:where(:not(${self}))`);

/** CSS 글 → 켜진 자리(keys: 'reasoning' · 'extensions' · 'splash')의 선택자에 조건을 붙이고 끝에 표시 규칙을 단 글.
 *  splashOff: 내 로딩 화면을 쓰는 중이라 로딩 화면 규칙은 표시를 기다리지 않고 바로 끔 */
export function guardCss(css, keys, splashOff = false) {
    guardApi();
    const stats = { changed: 0 };
    const edits = [];
    collectEdits(readBlock(css, 0).rules, '', keys, edits, stats);
    let out = css;
    for (const e of edits.reverse()) out = out.slice(0, e.start) + (splashOff ? splashAlwaysOff(e.text) : e.text) + out.slice(e.end);
    return { text: `${out}\n${GUARDED_MARK} {}\n`, stats };
}

const memo = new Map();   // 파일 자리 → { stamp, text }
/** 파일을 읽어 고친 글. 파일 · 켜진 자리 · splashOff 가 그대로면 기억해 둔 글 */
export function guardedFile(file, keys, splashOff = false) {
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st?.isFile()) return null;
    const stamp = `${st.mtimeMs}:${st.size}:${keys.join(',')}:${splashOff ? 'splash-off' : ''}`;
    const hit = memo.get(file);
    if (hit && hit.stamp === stamp) return hit.text;
    const text = guardCss(fs.readFileSync(file, 'utf8'), keys, splashOff).text;
    memo.set(file, { stamp, text });
    return text;
}
