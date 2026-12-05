// 화면 글자 번역 기록(캐릭터마다 하나). 글만 다룬다: 읽고 쓰는 곳은 넘겨받는다.
//
// { v: 1, lines: { 열쇠: 번역 | [조각 번역 …] }, strings: { 글: 번역 }, hand: [손으로 고친 열쇠], tried: [해 봤지만 그대로 온 열쇠] }
//   lines: 줄(열쇠 = 글자 · 숫자만 + '#조각 수'). strings: 글 조각 하나(스크립트가 만든 글 · "{0}" 틀).

import { keyOf } from './lines.js';

const lineKey = line => `${line.key}#${line.nodes.length}`;

export function open(data) {
    const d = data && typeof data === 'object' && data.v === 1 ? data : {};
    const lines = new Map(Object.entries(d.lines || {})), strings = new Map(Object.entries(d.strings || {}));
    const hand = new Set(d.hand || []), tried = new Set(d.tried || []);
    let dirty = false;
    return {
        strings,
        /** 이 줄의 번역(없으면 undefined) */
        line: line => lines.get(lineKey(line)),
        /** 모델이 준 번역을 적는다. 손으로 고친 것은 덮지 않는다 */
        learn(line, record) { const k = lineKey(line); if (hand.has(k)) return; lines.set(k, record); tried.delete(k); dirty = true; },
        learnString(text, value) { if (hand.has(`s:${text}`)) return; strings.set(text, value); tried.delete(`s:${text}`); dirty = true; },
        /** 손으로 고친 번역. 늘 이긴다 */
        fix(line, record) { const k = lineKey(line); lines.set(k, record); hand.add(k); dirty = true; },
        fixString(text, value) { strings.set(text, value); hand.add(`s:${text}`); dirty = true; },
        /** 보냈는데 원문 그대로 돌아온 것. 다시 보내지 않는다 */
        gaveUp(line) { tried.add(lineKey(line)); dirty = true; },
        gaveUpString(text) { tried.add(`s:${text}`); dirty = true; },
        /** 줄(piece 면 글 조각)의 기록을 지운다: 번역, 손으로 고침 표시, 그대로 온 표시까지. 다음에 나오면 새로 묻는다 */
        forget(line) {
            const piece = Boolean(line.piece), k = piece ? `s:${line.text}` : lineKey(line);
            (piece ? strings : lines).delete(piece ? line.text : k);
            hand.delete(k); tried.delete(k);
            dirty = true;
        },
        /** 번역을 요청해야 하는가 */
        wants: line => !lines.has(lineKey(line)) && !tried.has(lineKey(line)),
        wantsString: text => !strings.has(text) && !tried.has(`s:${text}`),
        /**
         * 줄(piece 가 붙은 것은 글 조각 하나)의 지금 기록을 꺼낸다. back 에 넘기면 그때로 되돌린다.
         * 받는 중에 입힌 답이 나중에 번호가 어긋난 답으로 밝혀지면 그 답으로 적은 것을 지워야 해서 둔다
         */
        saved(line) {
            const piece = Boolean(line.piece), k = piece ? `s:${line.text}` : lineKey(line), name = piece ? line.text : k;
            return { piece, k, name, value: (piece ? strings : lines).get(name), tried: tried.has(k) };
        },
        back({ piece, k, name, value, tried: was }) {
            if (hand.has(k)) return;   // 그사이 손으로 고친 것은 두고
            const map = piece ? strings : lines;
            if (value === undefined) map.delete(name); else map.set(name, value);
            if (was) tried.add(k); else tried.delete(k);
            dirty = true;
        },
        /** 옛 기록(글 조각 → 번역)을 처음 한 번 읽어 온다. 이미 있는 것은 두고, 조각 하나짜리 줄과 글 조각 양쪽에 넣는다 */
        adopt(old) {
            for (const [text, value] of Object.entries(old || {})) {
                if (typeof value !== 'string' || !value) continue;
                const k = `${keyOf(text)}#1`;
                if (keyOf(text) && !lines.has(k)) { lines.set(k, value); dirty = true; }
                if (!strings.has(text)) { strings.set(text, value); dirty = true; }
            }
        },
        get dirty() { return dirty; },
        /** 저장할 꼴 */
        data() { dirty = false; return { v: 1, lines: Object.fromEntries(lines), strings: Object.fromEntries(strings), hand: [...hand], tried: [...tried] }; },
        size: () => lines.size + strings.size,
    };
}
