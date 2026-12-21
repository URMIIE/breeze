// 본문의 HTML 칸(문단으로 세지 않는 곳: 표 칸, div 로 꾸민 칸, 정규식이 그린 상태창)의 글 조각마다 다른 쪽 글을 찾는다.
// 번역된 답은 HTML 꼴은 그대로 두고 글만 바뀌어 온다. 그래서 화면의 글 조각들과 원문으로 그린 같은 답의 글 조각들을
// 차례대로 맞춘다(편집 거리 정렬: 같은 글은 그대로 짝, 놓인 자리(태그 길)가 같으면 번역된 짝, 그 밖은 건너뜀).
// 눌린 곳은 줄 하나(screen/lines.js 의 줄: 블록 요소 안에서 <br> 과 블록 자식으로 끊긴 토막)로 다룬다.

import { scan, BLOCK } from '../../screen/lines.js';

const TEXT = 3;
const squash = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const hasLetter = text => /[\p{L}\p{N}]/u.test(text);

// 정렬 비용. 같은 글 0, 놓인 자리가 같은 다른 글(번역된 짝) 0.4, 자리가 다른 글 1.8(건너뛰기 둘보다 비싸게), 건너뛰기 1
const SAME_PLACE = 0.4, OTHER_PLACE = 1.8, GAP = 1;
// 자리가 같은 짝에 더하는 길이 비용(많아야 0.5). 두 글의 길이 비가 답 전체의 길이 비에서 4배 벗어나면 다 붙는다.
// 번역이 조각 몇 개를 하나로 합치면 짝짓기 길이 여럿 같은 점수가 되는데, 길이가 비슷한 조각끼리 짝짓는 쪽을 고르게 한다
const LENGTH = 0.5, LENGTH_SPAN = Math.log(4);
const lengthOf = text => [...text].length;
// 이보다 큰 표는 맞추지 않는다(글 조각이 아주 많은 답에서 누를 때 멈추지 않게)
const MAX_CELLS = 1_500_000;

/** 글 조각이 놓인 자리: 위로 네 단계까지 태그(와 첫 클래스). 번역이 바꾸지 않는 HTML 꼴이다 */
export function placeOfNode(node, root) {
    const parts = [];
    for (let el = node.parentElement, depth = 0; el && el !== root && depth < 4; el = el.parentElement, depth++) {
        parts.push(el.tagName.toLowerCase() + (el.classList?.[0] ? `.${el.classList[0]}` : ''));
    }
    return parts.join('<');
}

/** root 안의 글 조각들(빈칸만 있는 것, skip 안의 것은 뺀다) → [{ node, text, place }] */
export function piecesIn(root, skip) {
    const out = [], walker = root.ownerDocument.createTreeWalker(root, 4);   // 4: 글 조각만
    while (walker.nextNode()) {
        const node = walker.currentNode, text = squash(node.nodeValue);
        if (!text || (skip && node.parentElement?.closest(skip))) continue;
        out.push({ node, text, place: placeOfNode(node, root) });
    }
    return out;
}

/**
 * 두 글 조각 줄을 맞춘다 → shown 의 i 번째와 짝인 other 의 번호(없으면 -1).
 * @param {{ text: string, place: string }[]} shown
 * @param {{ text: string, place: string }[]} other
 */
export function alignPieces(shown, other) {
    const n = shown.length, m = other.length, out = new Array(n).fill(-1);
    if (!n || !m || n * m > MAX_CELLS) return out;
    const total = list => list.reduce((sum, piece) => sum + lengthOf(piece.text), 0);
    const ratio = total(shown) / Math.max(1, total(other)) || 1;
    const apart = (a, b) => Math.min(1, Math.abs(Math.log(lengthOf(a.text) / (lengthOf(b.text) * ratio))) / LENGTH_SPAN);
    const cost = (a, b) => (a.text === b.text ? 0 : a.place === b.place && hasLetter(a.text) && hasLetter(b.text) ? SAME_PLACE + LENGTH * apart(a, b) : OTHER_PLACE);
    const width = m + 1, dp = new Float64Array((n + 1) * width), step = new Uint8Array((n + 1) * width);   // 1 짝, 2 shown 건너뜀, 3 other 건너뜀
    for (let i = 1; i <= n; i++) { dp[i * width] = i * GAP; step[i * width] = 2; }
    for (let j = 1; j <= m; j++) { dp[j] = j * GAP; step[j] = 3; }
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const at = i * width + j;
            const pair = dp[at - width - 1] + cost(shown[i - 1], other[j - 1]);
            const skipShown = dp[at - width] + GAP, skipOther = dp[at - 1] + GAP;
            if (pair <= skipShown && pair <= skipOther) { dp[at] = pair; step[at] = 1; }
            else if (skipShown <= skipOther) { dp[at] = skipShown; step[at] = 2; }
            else { dp[at] = skipOther; step[at] = 3; }
        }
    }
    for (let i = n, j = m; i > 0 && j > 0;) {
        const s = step[i * width + j];
        if (s === 1) {
            if (cost(shown[i - 1], other[j - 1]) < OTHER_PLACE) out[i - 1] = j - 1;
            i--; j--;
        } else if (s === 2) i--;
        else j--;
    }
    return out;
}

/**
 * 화면 글 조각마다 다른 쪽 글. 글이 같은 짝(번역되지 않은 숫자, 기호)은 빼고, 다른 것만 돌려준다.
 * @returns {Map<object, { text: string, whole?: string }>} 화면 글 조각 → 짝인 조각의 글(앞뒤 빈칸은 화면 조각의 것을 따른다).
 *   whole: 여러 조각으로 쪼개져 있던 글의 전체. 다른 쪽 글을 한 조각에 몰아 넣었을 때만
 * known: 이미 아는 값 짝들 [화면 쪽, 다른 쪽][](스크립트 안의 글처럼 조각으로는 안 보이는 것)
 */
export function otherSides(shownRoot, otherRoot, skip, known = []) {
    const shown = piecesIn(shownRoot, skip), other = piecesIn(otherRoot, skip), map = alignPieces(shown, other), out = new Map();
    const spans = joinedSpans(other, map);
    const put = ({ node }, text, whole) => out.set(node, { text: node.nodeValue.match(/^\s*/)[0] + text + node.nodeValue.match(/\s*$/)[0], whole });
    shown.forEach((piece, i) => {
        const j = map[i];
        if (j < 0) return;
        const [from, to] = spans.get(j) ?? [j, j];
        const text = from === to ? other[j].text : textBetween(other[from].node, other[to].node);
        if (text !== piece.text) put(piece, text);
    });
    // 스크립트가 숨은 칸의 글을 읽어 빈자리에 넣은 값(상태창의 날짜, 장소): 두 그림엔 그 자리가 비어 짝이 없다.
    // 짝 있는 조각(숨은 칸)들의 값 가운데 글이 똑같은 것을 찾는다
    const values = new Map();
    shown.forEach((piece, i) => {
        if (map[i] < 0) return;
        for (const [mine, theirs] of valuePairs(piece.node.nodeValue, other[map[i]].node.nodeValue)) if (!values.has(compact(mine))) values.set(compact(mine), [mine, theirs]);
    });
    for (const [mine, theirs] of known) if (!values.has(compact(mine))) values.set(compact(mine), [mine, theirs]);
    if (!values.size) return out;
    for (let i = 0; i < shown.length; i++) {
        const run = map[i] < 0 && runOf(shown, map, i, values);
        if (!run) continue;
        const [mine, theirs] = values.get(run.key), pieces = shown.slice(i, run.end);
        i = run.end - 1;
        if (mine === theirs) continue;
        if (pieces.length === 1) { put(pieces[0], theirs); continue; }
        // 한 글자씩 쪼개 꾸민 줄: 가장 흔한 꼴의 첫 조각에 다 넣고 나머지는 비운다(첫 글자만 큰 줄에서 전체가 커지지 않게)
        const home = commonPiece(pieces);
        for (const piece of pieces) out.set(piece.node, piece === home ? { text: theirs, whole: mine } : { text: '' });
    }
    return out;
}

const compact = text => text.replace(/\s+/g, '');

/** i 번째부터 짝 없는 조각들을 이어 붙인 글이 값 하나와 똑같아지는 곳 → { key, end }(end 는 그다음 번호). 겹치면 긴 것 */
export function runOf(shown, map, i, values) {
    const keys = [...values.keys()];
    let text = '', found = null;
    for (let end = i; end < shown.length && map[end] < 0; end++) {
        text += compact(shown[end].text);
        if (values.has(text)) found = { key: text, end: end + 1 };
        if (!keys.some(key => key.length > text.length && key.startsWith(text))) break;
    }
    return found;
}

function commonPiece(pieces) {
    const counts = new Map();
    for (const { place } of pieces) counts.set(place, (counts.get(place) ?? 0) + 1);
    return pieces.reduce((best, piece) => (counts.get(piece.place) > counts.get(best.place) ? piece : best));
}

const KEY = /^(?:\[[^\]]{1,12}\]|[^：:=|｜]{1,12}?\s*[：:=])\s*/;
const fieldsOf = line => line.split(/\s*[|｜]\s*/);

/**
 * 두 글의 같은 자리 값들 → [mine 의 값, theirs 의 값][]. 줄은 줄바꿈, 칸은 | 로 나누고 앞의 '이름표: ' 는 뗀 것과 안 뗀 것 둘 다.
 * 줄 수나 칸 수가 달라 어느 것이 짝인지 모르는 곳은 뺀다
 */
export function valuePairs(mine, theirs) {
    const lines = text => String(text).split('\n').map(line => line.trim()).filter(Boolean);
    const a = lines(mine), b = lines(theirs), out = [];
    if (a.length !== b.length) return out;
    a.forEach((line, i) => {
        const left = fieldsOf(line), right = fieldsOf(b[i]);
        if (left.length !== right.length) return;
        left.forEach((field, k) => {
            const pairs = [[field, right[k]]];
            if (KEY.test(field)) pairs.unshift([field.replace(KEY, ''), right[k].replace(KEY, '')]);
            for (const [from, to] of pairs) if (hasLetter(from) && to) out.push([squash(from), squash(to)]);
        });
    });
    return out;
}

/** 두 코드의 줄을 맞춘다 → [화면 쪽 줄, 다른 쪽 줄][](서로 다른 줄만). 번역이 줄을 합치거나 나눠도 나머지 줄은 짝을 잃지 않는다 */
function codeLines(shownCode, otherCode) {
    const lines = code => String(code ?? '').split('\n').map(line => line.trim()).filter(Boolean);
    let a = lines(shownCode), b = lines(otherCode), from = 0, end = 0;
    const most = Math.min(a.length, b.length);
    while (from < most && a[from] === b[from]) from++;
    while (end < most - from && a.at(-1 - end) === b.at(-1 - end)) end++;
    a = a.slice(from, a.length - end);
    b = b.slice(from, b.length - end);
    const piece = text => ({ text, place: '' });
    const map = a.length === b.length ? a.map((_, i) => i) : alignPieces(a.map(piece), b.map(piece));
    return a.flatMap((line, i) => (map[i] >= 0 && line !== b[map[i]] ? [[line, b[map[i]]]] : []));
}

// 줄을 자르는 차례: 태그, 따옴표, 작은따옴표, 목록을 나누는 기호들. 두 쪽의 자른 수가 다른 기호(한쪽 글에만 있는 쉼표)는 건너뛴다
const QUOTES = '"`“”「-』«»';
const CUTS = [/[<>]/, new RegExp(`[${QUOTES}]`), /'/, /[;；]+/, /[|｜]/, /[/／→\p{Co}\p{Cf}]/u, /[,，、]/];
// 번역이 따옴표 꼴을 바꾸고 스크립트가 다시 바꾸거나 별표를 굵은 글로 바꾸기도 한다: 견줄 때는 빈칸과 함께 뺀다
const QUOTE_MARKS = new RegExp(`[${QUOTES}*'‘’]`, 'g');
const bare = text => compact(text).replace(QUOTE_MARKS, '');

/**
 * 두 쪽 문서 코드에서 서로 다른 글 → Map(빈칸과 따옴표를 뺀 화면 쪽 글 → [화면 쪽, 다른 쪽, 나온 다른 쪽 글 전부(Set)]). 스크립트 안의 글과 속성 값도 든다.
 * 맞춘 두 줄을 같은 기호로 잘라 같은 자리끼리 짝짓고, 짝마다 다음 기호로 더 자른다
 */
export function codeValues(shownCode, otherCode) {
    const out = new Map();
    const plain = text => text.replace(/(\*{1,3})(?=\S)(.+?)\1/g, '$2');   // 굵게, 기울임 표시
    const add = (from, to) => {
        const mine = plain(from), theirs = plain(to), key = bare(mine);
        if (!hasLetter(key) || !theirs || mine === theirs) return;
        const known = out.get(key);
        if (!known) out.set(key, [mine, theirs, new Set([bare(theirs)])]);
        else known[2].add(bare(theirs));
    };
    const cutFrom = (mine, theirs, level) => {
        if (mine === theirs) return;
        if (!/[<>]/.test(mine + theirs)) {
            add(squash(mine), squash(theirs));
            if (KEY.test(mine)) add(squash(mine.replace(KEY, '')), squash(theirs.replace(KEY, '')));
        }
        for (let at = level; at < CUTS.length; at++) {
            const left = mine.split(CUTS[at]), right = theirs.split(CUTS[at]);
            if (left.length < 2 || left.length !== right.length) continue;
            left.forEach((part, k) => cutFrom(part, right[k], at + 1));
            return;
        }
    };
    for (const [mine, theirs] of codeLines(shownCode, otherCode)) cutFrom(mine, theirs, 0);
    return out;
}

/**
 * 짝 없는 줄의 다른 쪽 글을 값에서 찾는다: 줄이 값과 같으면 그 값, 줄이 값 안에 들어 있으면(쪼개 그린 글) 그 값 전체,
 * 줄에 값이 들어 있으면 그 값만 바꾼 줄. 어느 것인지 모르면 null
 */
export function fromValues(text, values) {
    const line = squash(text), key = bare(line);
    if (!hasLetter(key)) return null;
    if (values.has(key)) return values.get(key)[1];
    const around = lengthOf(key) > 1 ? [...values.keys()].filter(whole => whole.includes(key)).sort((x, y) => x.length - y.length) : [];
    // 나머지가 모두 가장 짧은 값을 품은 더 긴 덩어리면 한 곳의 글이다
    if (around.length && around.every(whole => whole.includes(around[0]))) return values.get(around[0])[1];
    const inside = [...values.values()].filter(([mine]) => lengthOf(mine) > 1 && line.includes(mine)).sort((x, y) => lengthOf(y[0]) - lengthOf(x[0]));
    return inside.length ? swapAll(line, inside) : null;
}

/**
 * HTML 문서 칸(스크립트가 다 그린 뒤)의 글 조각마다 다른 쪽 글. 놓인 자리로 맞추고, 스크립트가 넣은 글은 두 쪽 코드의 값에서 찾는다
 * @returns {{ sides: Map<object, { text: string, whole?: string }>, values: Map<string, [string, string]> }} values 는 fromValues 에 준다
 */
export function frameSides(root, shownCode, otherCode, skip) {
    const bodyOf = code => new DOMParser().parseFromString(code, 'text/html').body;
    const values = codeValues(shownCode, otherCode), sides = otherSides(root, bodyOf(otherCode), skip, values.values());
    // 틀에 미리 적힌 글(스크립트가 진짜 값으로 바꿔 넣는 자리의 예시)은 두 쪽에 똑같이 있다: 번역된 짝이 아니다
    const fixed = new Set(piecesIn(bodyOf(shownCode), skip).map(piece => piece.text));
    const taken = new Set([...values.values()].flatMap(([, , all]) => [...all]));
    /** 자리로 맞춘 짝이 코드의 값과 어긋나나: 이 글의 다른 쪽 글이 따로 있거나, 그 글이 다른 글의 짝이다 */
    const clashes = (node, text) => {
        const known = values.get(bare(node.nodeValue));
        return known ? !known[2].has(bare(text)) : taken.has(bare(text));
    };
    for (const [node, { text, whole }] of sides) if (text && !whole && (fixed.has(squash(text)) || clashes(node, text))) sides.delete(node);
    for (const { node, text } of piecesIn(root, skip)) {
        const found = !sides.has(node) && values.get(bare(text));
        if (found) sides.set(node, { text: node.nodeValue.replace(/\S[\s\S]*\S|\S/, () => found[1]) });
    }
    return { sides, values };
}

/** 긴 값부터 바꾼다. 이미 바꾼 자리는 다시 바꾸지 않는다 */
function swapAll(line, pairs) {
    let parts = [{ text: line, done: false }];
    for (const [mine, theirs] of pairs) {
        parts = parts.flatMap(part => (part.done ? [part] : part.text.split(mine).flatMap((text, i) => (i ? [{ text: theirs, done: true }, { text, done: false }] : [{ text, done: false }]))));
    }
    return parts.map(part => part.text).join('');
}

/**
 * 번역이 조각 몇 개를 하나로 합친 곳: 짝이 없는 다른 쪽 조각을 같은 블록에 있는 이웃 짝에 붙인다(뒤 짝 먼저, 없으면 앞 짝).
 * 그래야 합쳐진 줄을 눌렀을 때와 원문 먼저 보기에서 원문 글이 빠지지 않는다
 * @returns {Map<number, [number, number]>} 짝인 다른 쪽 조각 번호 → 붙인 범위(처음, 끝)
 */
function joinedSpans(other, map) {
    const paired = [...new Set(map.filter(j => j >= 0))].sort((a, b) => a - b), spans = new Map();
    const block = j => blockOf(other[j].node);
    paired.forEach((j, k) => {
        let from = j, to = j;
        const before = k ? paired[k - 1] : -1, after = k + 1 < paired.length ? paired[k + 1] : other.length;
        while (from - 1 > before && block(from - 1) === block(j)) from--;
        // 뒤 짝과 같은 블록인 조각은 뒤 짝 몫이다
        while (to + 1 < after && block(to + 1) === block(j) && !(after < other.length && block(to + 1) === block(after))) to++;
        if (from !== j || to !== j) spans.set(j, [from, to]);
    });
    return spans;
}

/** 두 글 조각 사이(둘 다 포함)의 글. 사이 빈칸도 살린다 */
function textBetween(first, last) {
    const range = first.ownerDocument.createRange();
    range.setStart(first, 0);
    range.setEnd(last, last.nodeValue.length);
    return squash(range.toString());
}

/** 글 조각을 품은 가장 가까운 블록 요소 */
export function blockOf(node) {
    let el = node.nodeType === TEXT ? node.parentElement : node;
    while (el && !BLOCK.has(el.tagName)) el = el.parentElement;
    return el;
}

/** 글 조각이 든 줄과 그 줄의 블록. alone: 그 블록에 줄이 이것 하나. skip(el) 이 참인 요소 안은 줄로 보지 않는다 */
export function lineAt(node, skip) {
    const block = blockOf(node);
    if (!block) return null;
    const lines = scan(block, { skip });
    const line = lines.find(each => each.nodes.includes(node));
    return line ? { line, block, alone: lines.length === 1 } : null;
}
