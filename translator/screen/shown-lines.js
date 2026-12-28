// 상태창 번역이 메시지 화면에 입힌 줄을 원문과 번역으로 꺼내고, 손으로 고친 번역을 기록에 적는다(번역 수정 화면이 쓴다).
// 화면 글을 다시 맞춰 보지 않는다: 입힐 때 적어 둔 것(sides.js)을 화면 차례대로 읽는다.

import { keyOf, squash } from './lines.js';
import { sideOf, lineOf } from './sides.js';
import { joinSpread, spreadLine } from '../core/line-text.js';

const SHOW_TEXT = 4;
/** 글에 든 끼움 자리({0} 등). 스크립트가 이름이나 숫자를 넣는 자리라 빠지면 그 값이 사라진다 */
const slotsOf = text => (text.match(/\{\d\}/g) ?? []).sort().join();

/** 화면이 닫히거나 다시 그려져도 쓸 수 있게 줄의 원문과 번역을 베낀다 */
function copyLine({ nodes, spread }) {
    const src = nodes.map(node => sideOf(node)?.src ?? node.nodeValue), tr = nodes.map(node => sideOf(node)?.tr ?? node.nodeValue);
    const text = squash(src.join(''));
    return { line: { nodes: src.map(nodeValue => ({ nodeValue })), text, key: keyOf(text), spread }, src: src.map(squash), tr };
}

/** 줄 하나에서 따로 고칠 글들: 조각낸 문장은 문장 하나, 그 밖은 번역이 든 조각마다. at 은 조각 번호(문장이면 null) */
function textsOf({ line, src, tr }) {
    if (line.spread) return [{ at: null, src: line.spread.text, tr: joinSpread(src, line.spread.text, tr) }];
    return src.map((text, at) => ({ at, src: text, tr: squash(tr[at]) })).filter(each => each.src && each.tr && each.src !== each.tr);
}

/**
 * @param {object[]} roots 그 메시지의 화면들(본문 칸, iframe 문서 몸통)
 * @returns {{ src: string, tr: string, node: Node, spots: { copy: object, at: number | null }[] }[]} 화면 차례. 같은 원문과 번역은 하나로 묶고 나온 곳을 spots 에 모은다
 */
export function shownTexts(roots) {
    const out = new Map();
    for (const { copy, node } of shownLines(roots)) {
        for (const { at, src, tr } of textsOf(copy)) {
            const id = `${src}\u0000${tr}`;
            if (!out.has(id)) out.set(id, { src, tr, node, spots: [] });
            out.get(id).spots.push({ copy, at });
        }
    }
    return [...out.values()];
}

/** 번역을 입힌 줄을 화면 차례로 하나씩: 베낀 줄과 그 줄의 첫 글 조각 */
export function* shownLines(roots) {
    const done = new Set();
    for (const root of roots) {
        const walker = root.ownerDocument.createTreeWalker(root, SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const line = sideOf(node) && lineOf(node);
            if (!line || done.has(line)) continue;
            done.add(line);
            yield { copy: copyLine(line), node };
        }
    }
}

/** 줄 하나의 번역을 읽는 글로 */
export const lineText = ({ line, src, tr }) => (line.spread ? joinSpread(src, line.spread.text, tr) : squash(tr.map(squash).join(' ')));

/**
 * 고친 번역을 기록에 적는다. 줄째로 적는 것이 화면에서 가장 먼저 쓰이는 기록이라, 조각 하나를 고쳐도 그 줄 전체를 적는다.
 * @param {ReturnType<import('../store/status.js').open>} rec
 * @param {ReturnType<typeof shownTexts>} texts
 * @param {Record<number, string>} edits texts 의 번호 → 고친 번역. 빈 글은 넘긴다(원래 번역이 남는다).
 *   화면 줄이 아닌 글(spots 가 빈 것)은 글 기록만 고친다
 * @returns {number} 고친 글 수
 */
export function fixTexts(rec, texts, edits) {
    const records = new Map();   // 베낀 줄 → 적을 번역 조각들
    let count = 0;
    for (const [index, typed] of Object.entries(edits)) {
        const text = texts[index], value = squash(typed);
        if (!text || !value || value === text.tr) continue;
        if (!text.spots.length && slotsOf(value) !== slotsOf(text.src)) continue;
        count++;
        for (const { copy, at } of text.spots) {
            if (at === null) { records.set(copy, spreadLine(copy.src, copy.line.spread, value)); continue; }
            if (!records.has(copy)) records.set(copy, copy.tr.map(squash));
            records.get(copy)[at] = value;
        }
        rec.fixSame(text.src, text.tr, value);
    }
    for (const [{ line }, parts] of records) if (parts) rec.fix(line, parts.length === 1 ? parts[0] : parts);
    return count;
}
