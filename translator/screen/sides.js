// 상태창 번역이 글 조각(text node)에 써 넣은 번역과 써 넣기 전의 원문.
// 보기 방식(ui/message/view.js)이 이것으로 누른 줄의 다른 쪽 글을 띄우고, 원문 먼저 보기에서는 조각을 원문으로 둔다.
// 조각마다 원문과 번역을 그대로 들고 있어서, 화면 글을 다시 맞춰 볼 필요가 없다.

const sides = new WeakMap();   // 글 조각 → { src, tr }(앞뒤 빈칸까지 그 조각에 든 글 그대로)
const nodes = new Set();       // 보기를 바꿀 때 훑을 조각들. 화면에서 빠진 것은 훑을 때 덜어 낸다
const PRUNE_AT = 4000;
const lines = new WeakMap();   // 글 조각 → 번역을 입힌 줄 { nodes, spread }

/** 써 넣기 전의 글 → 써 넣은 글. 이미 번역이 든 조각에 다시 쓴 것이면 처음 원문을 그대로 둔다 */
export function remember(node, before, after) {
    if (before === after) return;
    const had = sides.get(node);
    const src = had && (had.tr === before || had.src === before) ? had.src : before;
    if (src === after) return;
    sides.set(node, { src, tr: after });
    nodes.add(node);
    if (nodes.size > PRUNE_AT) for (const each of nodes) if (!each.isConnected) nodes.delete(each);
}

/** 번역을 입힌 줄을 적는다. 조각낸 문장으로 알아본 줄은 그대로 둔다: 번역이 든 뒤에 다시 훑으면 원문과 글자가 달라 그 문장을 못 알아본다 */
export function rememberLine({ nodes: pieces, spread }) {
    if (pieces.some(node => lines.get(node)?.spread)) return;
    const line = { nodes: pieces, spread };
    for (const node of pieces) lines.set(node, line);
}

/** 그 조각이 든 줄(번역을 입힌 적 없으면 undefined) */
export const lineOf = node => lines.get(node);

/** 그 조각의 원문과 번역(상태창 번역이 써 넣지 않은 조각이면 undefined) */
export const sideOf = node => sides.get(node);

/** 원문 먼저 보기면 'src', 아니면 'tr' 쪽 글을 조각에 둔다. onWrite(조각, 글): 써 넣은 것을 알릴 곳(상태창 번역의 감시가 제 쓰기로 보게) */
export function showSide(side, onWrite) {
    for (const node of nodes) {
        if (!node.isConnected) { nodes.delete(node); continue; }
        const pair = sides.get(node), value = side === 'src' ? pair.src : pair.tr;
        onWrite?.(node, value);
        if (node.nodeValue !== value) node.nodeValue = value;
    }
}
