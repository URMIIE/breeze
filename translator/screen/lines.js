// 그려진 화면(또는 정규식 템플릿을 읽은 것)에서 번역 단위인 "줄"을 뽑고, 번역을 줄의 글 조각에 되담는다.
// 화면 요소를 직접 만들거나 찾지 않는다: 넘겨받은 나무의 nodeType · tagName · childNodes · nodeValue 만 읽고, 글 조각의 nodeValue 만 쓴다.
//
// 줄 = 글을 품은 블록 요소 안에서 <br> 과 블록 자식으로 끊긴 한 토막. 줄 안의 글 조각(text node)이 하나면 통째로,
// 여럿이면 조각마다 번호표를 붙여 번역받아 조각별로 되담는다. 번호표가 안 맞으면 그 줄은 손대지 않는다(한 칸에 몰아 담지 않는다).

const ELEMENT = 1, TEXT = 3;
// 블록으로 보는 태그. 템플릿에는 배치(CSS)가 없으므로 태그로만 가린다. 버튼 · 이름표(label)는 글줄 안에 놓이는 것이라 블록이 아니다
export const BLOCK = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'CAPTION', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT',
    'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LEGEND',
    'LI', 'MAIN', 'NAV', 'OL', 'OPTION', 'P', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
]);
// 글이 아닌 것: 안으로 들어가지 않는다
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'SVG', 'IFRAME', 'SELECT']);

/** 빈칸 여럿(줄바꿈 포함)을 하나로, 앞뒤 빈칸은 뗀다 */
export const squash = text => String(text ?? '').replace(/\s+/g, ' ').trim();
// 줄의 키와 답 나누기는 기록(store/status.js)도 써서 core 에 둔다
import { keyOf, answer as markedAnswer, wordGroups, isCutRun, spreadLine } from '../core/line-text.js';
export { keyOf };

/** 답을 기록 형식으로(core/line-text.js). 문장을 조각내 그린 줄은 통째로 받은 번역을 조각에 나눠 담는다 */
export const answer = (line, reply) => (line.spread ? spreadLine(line.nodes.map(n => n.nodeValue), line.spread, reply) : markedAnswer(line, reply));

// 한 줄에 두 언어를 '글 (다른 언어의 같은 글)'로 적은 값. 화면 스크립트는 둘을 갈라 따로 그린다
const BILINGUAL = /^(\S[^()（）]*?)\s*[(（]([^()（）]+)[)）]$/;

/**
 * 그 메시지 원문의 줄들(키 → 글). 화면 스크립트가 원문의 한 줄을 낱말마다, 글자마다 쪼개 그린 줄을 알아보는 데 쓴다.
 * 줄머리의 이름표('이름：')는 뗀 글과 안 뗀 글을 둘 다 둔다(스크립트가 이름표를 떼고 값만 그린다).
 * 괄호에 다른 언어를 함께 적은 값은 괄호 앞과 안도 따로 둔다: 한쪽만 조각내 그리면 줄 전체와 글자가 달라 한 문장인 줄 몰랐다
 */
export function sentencesIn(texts) {
    const out = new Map();
    const add = text => { const key = keyOf(text); if (key.length > 1 && !out.has(key)) out.set(key, squash(text)); };
    for (const text of texts) {
        for (const row of String(text ?? '').split('\n')) {
            const value = /^[^:：\n]{1,12}[:：]\s*(\S[\s\S]*)$/.exec(row.trim());
            if (value) add(value[1]);
            add(row);
            const both = BILINGUAL.exec((value?.[1] ?? row).trim());
            if (both) { add(both[1]); add(both[2]); }
        }
    }
    return out;
}

const runMemo = new WeakMap();   // 원문 줄들 → Map(줄의 키와 조각 경계 → 찾은 구간 | null): 같은 화면을 다시 훑을 때 다시 견주지 않는다
/**
 * 줄의 조각들 가운데 원문의 한 문장을 낱말 가운데에서 잘라 그린 구간. 없으면 null.
 * 조각들을 이은 글이 원문 한 줄과 글자까지 같고, 낱말이 조각 사이에서 잘려 있어야 한다(낱말마다 조각 하나인 줄은 번호표로 묻는다)
 * @returns {{ from: number, to: number, text: string } | null}
 */
function cutRunIn(nodes, sentences) {
    const keys = nodes.map(n => keyOf(n.nodeValue)), whole = keys.join(''), id = keys.join('\u0000');
    let memo = runMemo.get(sentences);
    if (!memo) runMemo.set(sentences, memo = new Map());
    if (!memo.has(id)) memo.set(id, findRun(nodes, keys, whole, sentences));
    return memo.get(id);
}

function findRun(nodes, keys, whole, sentences) {
    const starts = new Map(), ends = new Map();   // 글자 자리 → 그 자리에서 시작하는(끝나는) 글자 든 조각
    let at = 0;
    keys.forEach((key, i) => { if (key) { starts.set(at, i); at += key.length; ends.set(at, i + 1); } });
    let best = null;
    for (const [key, text] of sentences) {
        if (key.length > whole.length || best && key.length <= best.size) continue;
        for (let hit = whole.indexOf(key); hit >= 0; hit = whole.indexOf(key, hit + 1)) {
            const from = starts.get(hit);
            let to = ends.get(hit + key.length);
            if (from === undefined || to === undefined || to - from < 2) continue;
            // 문장 끝의 문장부호를 따로 그린 조각도 이 문장의 것이다(두면 번역의 마침표 뒤에 원문 마침표가 하나 더 남는다)
            let tail = /[^\p{L}\p{N}]*$/u.exec(text)[0].replace(/\s+/g, '');
            for (let mark = nodes[to]?.nodeValue.trim(); mark && !keys[to] && tail.startsWith(mark); mark = nodes[to]?.nodeValue.trim()) { tail = tail.slice(mark.length); to++; }
            const pieces = nodes.slice(from, to).map(n => n.nodeValue), groups = wordGroups(pieces, text);
            if (groups && isCutRun(pieces, groups, text)) { best = { from, to, text, size: key.length }; break; }
        }
    }
    return best && { from: best.from, to: best.to, text: best.text };
}

/**
 * @param {object} root 요소(또는 문서 몸통)
 * @param {{ skip?: (el: object) => boolean, sentences?: Map<string, string> }} [options] skip: 이 요소 안은 보지 않는다(편집 칸 · 숨긴 자료 칸 등, 부르는 쪽의 표).
 *   sentences: 그 메시지 원문의 줄들(sentencesIn). 주면 원문 한 줄을 조각내 그린 줄을 알아본다
 * @returns {{ nodes: object[], text: string, key: string, kind: 'one' | 'many' | 'chars' | 'spread', spread?: { from: number, to: number, text: string } }[]}
 *   kind chars: 한 글자짜리 조각이 잇달아 있는 줄(글자마다 따로 꾸민 문장, 또는 요일 줄 같은 한 글자 이름표)
 *   kind spread: 원문의 한 문장을 낱말 가운데에서 잘라 그린 줄(그 조각들만 한 줄로 뗀 것). spread 가 그 구간(조각 번호)과 원문 문장이다
 */
export function scan(root, { skip = () => false, sentences = null } = {}) {
    const lines = [];
    let nodes = [];
    const add = (nodes, spread = null) => {
        if (!nodes.length) return;
        const text = squash(nodes.map(n => n.nodeValue).join(''));
        if (spread) { lines.push({ nodes, text, key: keyOf(text), kind: 'spread', spread }); return; }
        // 한 글자짜리 조각이 둘 이상 잇달아 있으면 글자마다 따로 그린 줄이다(앞뒤에 보통 조각이 섞여 있어도).
        // 글자나 숫자일 때만 센다: 그림 글자나 기호 하나짜리 조각(표시 아이콘)이 늘어선 줄은 글자마다 그린 줄이 아니다
        const one = nodes.map(n => /^[\p{L}\p{N}]$/u.test(n.nodeValue.trim())), single = one.some((v, i) => v && one[i + 1]);
        lines.push({ nodes, text, key: keyOf(text), kind: nodes.length === 1 ? 'one' : single ? 'chars' : 'many' });
    };
    const flush = () => {
        const run = sentences?.size && nodes.length > 1 ? cutRunIn(nodes, sentences) : null;
        if (run) {
            // 문장 구간만 한 줄로 뗀다: 앞뒤 조각(꾸밈 이름표)은 그릴 때마다 달라질 수 있어, 같은 줄에 두면 줄의 키가 바뀌어 기록을 못 찾는다
            add(nodes.slice(0, run.from));
            add(nodes.slice(run.from, run.to), { from: 0, to: run.to - run.from, text: run.text });
            add(nodes.slice(run.to));
        } else add(nodes);
        nodes = [];
    };
    const walk = node => {
        for (const child of node.childNodes || []) {
            if (child.nodeType === TEXT) { if (child.nodeValue.trim()) nodes.push(child); continue; }
            if (child.nodeType !== ELEMENT) continue;
            const tag = String(child.tagName || '').toUpperCase();
            if (SKIP.has(tag) || skip(child)) continue;
            if (tag === 'BR') { flush(); continue; }
            if (BLOCK.has(tag)) { flush(); walk(child); flush(); } else walk(child);
        }
    };
    walk(root);
    flush();
    return lines;
}

/**
 * 바뀐 조각들이 든 블록만 고른다: 줄은 블록 요소 안에서 끝나므로, 그 블록만 scan 해도 root 를 통째로 scan 한 것과 같은 줄이 나온다.
 * 글이 많은 창은 조각 하나가 바뀔 때마다 통째로 훑으면 느렸음(3000줄 창에서 한 번에 15ms)
 * @param {object} root 지켜보는 요소
 * @param {object[]} nodes 바뀐 조각이나 요소(MutationRecord 의 target)
 * @param {(el: object) => boolean} [skip] scan 에 주는 것과 같은 표
 * @returns {object[]} scan 할 요소들. 블록 안이 아닌 조각이 있으면 [root]
 */
export function changedBlocks(root, nodes, skip = () => false) {
    const found = new Set();
    for (const node of nodes) {
        let block = null, hidden = false;
        for (let el = node.nodeType === ELEMENT ? node : node.parentElement; el && el !== root; el = el.parentElement) {
            const tag = String(el.tagName || '').toUpperCase();
            if (SKIP.has(tag) || skip(el)) { hidden = true; break; }
            if (!block && BLOCK.has(tag)) block = el;
        }
        if (hidden || !root.contains(node)) continue;
        if (!block) return [root];
        found.add(block);
    }
    return [...found].filter(el => ![...found].some(other => other !== el && other.contains(el)));
}

/**
 * 한 글자짜리 조각이 잇달아 있는 줄인가. 이런 줄은 번역하지 않고 그대로 둔다.
 * 글자마다 상자를 따로 둬 꾸민 제목인지, 요일 줄 같은 한 글자 이름표 줄인지는 구조로 가릴 수 없다:
 * 제목을 글자마다 번역하면 엉뚱한 글이 되므로, 이름표 줄이 원문으로 남는 쪽을 택한다. 조각 수로 가르던 옛 기준(8개 이상이면 문장)은 7글자 제목을 깨뜨렸다
 */
export const isLetterRun = line => line.kind === 'chars';

/** 번역 요청에 넣을 글. 조각이 여럿이면 조각마다 번호표를 앞에 붙인다. 문장을 조각내 그린 줄은 원문 문장 그대로 */
export function ask(line) {
    if (line.spread) return line.spread.text;
    if (line.nodes.length === 1) return line.text;
    return line.nodes.map((n, i) => `⟪${i + 1}⟫${squash(n.nodeValue)}`).join('');
}

/** 조각의 앞뒤 빈칸은 두고 가운데 글만 바꾼다 */
const swap = (node, value) => { const v = node.nodeValue; node.nodeValue = v.match(/^\s*/)[0] + value + v.match(/\s*$/)[0]; };

/**
 * 기록을 줄에 담는다. 기록의 형식이 줄과 안 맞으면(조각 수가 다름) 아무것도 바꾸지 않는다.
 * @returns {boolean} 담았는가
 */
export function put(line, record) {
    if (typeof record === 'string') {
        if (line.nodes.length !== 1) return false;
        swap(line.nodes[0], record);
        return true;
    }
    if (!Array.isArray(record) || record.length !== line.nodes.length) return false;
    line.nodes.forEach((n, i) => swap(n, record[i]));
    return true;
}

// ── 정규식 템플릿의 줄: 값이 들어가는 자리(구멍) ──
const HOLE = /(\$\d{1,2}|\$<[^>]+>|\{\{[\s\S]*?\}\})/;

/**
 * 템플릿의 줄 글을 고정 부분과 구멍으로 가른다. 구멍이 없으면 null(보통 줄이다).
 * @returns {{ fixed: string[], pattern: RegExp } | null}
 *   fixed: 번역할 고정 부분(글자가 든 것만). pattern: 화면 줄의 키가 이 템플릿에서 나온 것인지 보는 식(구멍은 아무 글)
 */
export function holes(text) {
    const parts = String(text ?? '').split(HOLE);
    if (parts.length < 2) return null;
    const fixed = parts.filter((_, i) => i % 2 === 0);
    const keys = fixed.map(keyOf);
    if (!keys.some(Boolean)) return null;
    const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 번역할 고정 부분은 글자가 든 것만('/ 300' 같은 숫자 · 기호뿐인 부분은 번역할 것이 없다)
    return { fixed: fixed.map(squash).filter(p => /\p{L}/u.test(p)), pattern: new RegExp(`^${keys.map(escape).join('[\\s\\S]*?')}$`, 'u') };
}

/**
 * 구멍이 든 템플릿에서 나온 화면 줄에 고정 부분의 번역만 담는다. 고정 부분이 글 조각 하나의 전부이거나 앞머리 · 꼬리일 때만 바꾼다.
 * @param {{ nodes: object[] }} line
 * @param {Map<string, string>} dict 고정 부분의 키 → 번역
 * @param {string[]} fixed
 * @returns {number} 바꾼 조각 수
 */
export function putFixed(line, dict, fixed) {
    let done = 0;
    for (const part of fixed) {
        const tr = dict.get(keyOf(part));
        if (!tr) continue;
        for (const node of line.nodes) {
            const value = node.nodeValue, at = value.indexOf(part);
            if (at < 0 || value.indexOf(part, at + 1) >= 0) continue;
            const before = value.slice(0, at), after = value.slice(at + part.length);
            if (before.trim() && after.trim()) continue;   // 글 한가운데에 낀 것은 값의 일부일 수 있다
            node.nodeValue = before + tr + after;
            done++;
            break;
        }
    }
    return done;
}

/**
 * 본문 조각 하나의 원문과 번역을 줄끼리 짝짓는다 → 원문 줄의 키 → 번역 줄.
 * 정규식이 본문 조각을 화면 프레임(iframe 등)에 옮겨 그리면 그 자리는 본문 문단이 아니라서 받는 중에 번역을 그릴 곳이 없다.
 * 그 줄들을 화면 글 기록에 바로 적어 입히려고 쓴다. 줄 수가 다르면 어느 줄이 어느 줄인지 알 수 없어 빈 것을 준다.
 * 두 줄에 똑같이 있는 앞머리 · 꼬리(줄 번호 같은 자리 표시)는 정규식이 떼고 그리므로 떼고 견준다
 * @returns {Map<string, string>}
 */
export function linePairs(src, out) {
    const from = String(src ?? '').split('\n'), to = String(out ?? '').split('\n'), pairs = new Map();
    if (from.length !== to.length) return pairs;
    from.forEach((line, i) => {
        const [a, b] = trimShared(line, to[i]), key = keyOf(a);
        if (key && /\p{L}/u.test(a) && squash(b) && keyOf(b) !== key && !pairs.has(key)) pairs.set(key, squash(b));
    });
    return pairs;
}

/** 두 글에 똑같이 있는 앞머리 · 꼬리 가운데 빈칸 · 기호 · 숫자만 뗀다. 문장부호(마침표 · 따옴표)는 번역의 일부라 남긴다 */
const KEEP = /[\p{L}\p{P}]/u;
function trimShared(a, b) {
    let head = 0, tail = 0;
    while (head < a.length && head < b.length && a[head] === b[head] && !KEEP.test(a[head])) head++;
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail] && !KEEP.test(a[a.length - 1 - tail])) tail++;
    return [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
}
