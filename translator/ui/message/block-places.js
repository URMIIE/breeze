// 상태창 번역의 줄(코드 블록, 화면 스크립트가 그린 칸)이 메시지의 어느 문단 뒤에 오는지 찾는다.
// 번역 수정 화면과 재번역 창이 이것으로 그 줄들을 메시지에 나온 순서대로 놓는다.

import { proseIn, ownText, alignTo } from './paragraphs.js';

const FOLLOWING = 4, PRECEDING = 2;   // Node.DOCUMENT_POSITION_ 의 값
const flat = text => String(text ?? '').replace(/\s+/g, ' ').trim();

/** 그 글이 놓인 이 문서의 요소. iframe 안의 글은 그 iframe */
function anchorOf(node) {
    let el = node?.parentElement ?? null;
    while (el && el.ownerDocument !== document) el = el.ownerDocument.defaultView?.frameElement ?? null;
    return el;
}

/** 화면에 나온 차례로 줄 세우는 견줌({ node }) */
export function byScreen(a, b) {
    const same = a.node.ownerDocument === b.node.ownerDocument;
    const [x, y] = same ? [a.node, b.node] : [anchorOf(a.node), anchorOf(b.node)];
    if (!x || !y || x === y) return 0;
    const at = x.compareDocumentPosition(y);
    return at & FOLLOWING ? -1 : at & PRECEDING ? 1 : 0;
}

/** 그 줄이 든 덩어리: 메시지 문단이 섞이지 않는 가장 바깥 요소(코드 블록 하나, 상태창 하나) */
function blockOf(node, body, prose) {
    let el = anchorOf(node);
    for (let up = el?.parentElement; up && !up.contains(body) && !prose.some(p => up.contains(p)); up = up.parentElement) el = up;
    return el;
}

/** 덩어리 앞뒤에 그려진 문단 사이의 자리: from 은 앞 문단, to 는 뒤 문단의 번호(없으면 -1 과 문단 수) */
function gapOf(block, prose, rowOf, count) {
    let from = -1, to = count;
    prose.forEach((el, i) => {
        if (rowOf[i] < 0 || block.contains(el)) return;
        const at = block.compareDocumentPosition(el);
        if (at & PRECEDING) from = rowOf[i];
        else if (at & FOLLOWING && to === count) to = rowOf[i];
    });
    return { from: Math.min(from, to - 1), to };
}

/** 그 사이의 문단 가운데 덩어리의 원문이 가장 많이 든 것(코드 블록이 읽어 간 자료 글). 없으면 뒤 문단 바로 앞 */
function sourceRow({ from, to }, raws, sources) {
    let best = to - 1, most = 0;
    for (let at = from + 1; at < to; at++) {
        const hits = sources.filter(src => raws[at].includes(src)).length;
        if (hits && hits >= most) { best = at; most = hits; }
    }
    return best;
}

/** 화면의 문단마다 줄 번호. 본문에는 보기 방식에 따라 번역문이 그려지기도 원문이 그려지기도 해서, 둘 다 견줘 더 많이 맞는 쪽을 쓴다 */
function rowsOf(prose, rows) {
    const texts = prose.map(ownText), hits = found => found.filter(at => at >= 0).length;
    const byText = alignTo(texts, rows.map(row => row.text ?? '')), bySource = alignTo(texts, rows.map(row => row.src ?? ''));
    return hits(bySource) > hits(byText) ? bySource : byText;
}

/**
 * @param {Element} body 메시지 본문
 * @param {{ node: Node, src: string }[]} lines 상태창 번역의 줄
 * @param {{ text: string, src: string }[]} rows 문단의 번역문과 원문
 * @returns {number[]} 줄마다 바로 앞에 오는 문단의 번호(맨 앞이면 -1)
 */
export function placeLines(body, lines, rows) {
    const prose = proseIn(body), rowOf = rowsOf(prose, rows);
    const raws = rows.map(row => flat(`${row.src ?? ''}\n${row.text ?? ''}`)), groups = new Map();
    lines.forEach((line, i) => {
        const block = blockOf(line.node, body, prose);
        if (!groups.has(block)) groups.set(block, []);
        groups.get(block).push(i);
    });
    const out = lines.map(() => rows.length - 1);
    for (const [block, members] of groups) {
        if (!block) continue;
        const at = sourceRow(gapOf(block, prose, rowOf, rows.length), raws, members.map(i => flat(lines[i].src)).filter(Boolean));
        for (const i of members) out[i] = at;
    }
    return out;
}
