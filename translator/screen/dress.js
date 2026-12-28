// 화면에 번역을 입힌다: 줄 길(줄의 글이 기록과 같음 · 구멍 든 템플릿의 고정 부분) → 문자열 길(글 조각 하나가 기록이나 "{0}" 템플릿과 맞음).
// 맞는 것이 없으면 그대로 두고, 아직 번역이 없는 줄을 돌려준다(부르는 쪽이 번역을 요청할지 정한다).

import { scan, isLetterRun, put, putFixed, keyOf } from './lines.js';
import { fill, readable, isLabel } from './strings.js';
import { remember, rememberLine } from './sides.js';

/**
 * @param {object} root 입힐 화면(요소)
 * @param {ReturnType<import('../store/status.js').open>} records
 * @param {{ skip?: (el: object) => boolean, frames?: { fixed: string[], pattern: RegExp }[], seen?: WeakMap<object, string>,
 *   leave?: (lines: object[]) => Set<object>, onLine?: (line: object) => void }} [options]
 *   frames: 이 화면에 걸린 정규식 템플릿의 구멍 든 줄들. seen: 조각 → 우리가 써 넣은 글(같은 글이면 다시 보지 않는다)
 *   leave: 원문 그대로 둘 줄을 고른다. onLine: 저장된 번역이 있는 줄(번역을 입히기 전이라 원문이 들어 있다)
 *   again: 보냈지만 못 받은 줄도 번역이 없는 줄로 돌려준다(사용자가 골라서 다시 물을 때)
 *   sentences: 그 메시지 원문의 줄들(lines.js sentencesIn). 원문 한 줄을 조각내 그린 줄을 알아보는 데 쓴다
 *   leaveTexts: 건드리지 않을 원문 글들(화면 스크립트가 번역을 곧바로 되돌리는 글), onWrite(원문): 조각에 번역을 써 넣을 때마다 알릴 곳
 *   plain(조각): 낱말 조각 기록을 입히지 않을 글 조각인가(꾸밈 없는 이야기 문단)
 *   side: 'src' 면 번역을 써 넣은 조각을 바로 원문으로 되돌려 둔다(원문 먼저 보기). 원문과 번역은 sides.js 에 남아 누르면 번역이 뜬다
 * @returns {{ put: number, missing: object[] }} missing: 번역이 없어 그대로 둔 줄(piece 가 붙은 것은 줄이 아니라 글 조각 하나: 글 기록에 적는다)
 */
export function dress(root, records, { skip, frames = [], seen = new WeakMap(), leave, onLine, again = false, side = 'tr', sentences = null, leaveTexts = null, onWrite, plain } = {}) {
    let count = 0;
    const missing = [];
    // 써 넣은 조각마다 원문과 번역을 적고, 원문 먼저 보기면 원문으로 되돌린다. seen 에는 지금 조각에 든 글을 둔다(이미 입힌 줄로 보게)
    const settle = (nodes, before) => nodes.forEach((n, i) => {
        if (n.nodeValue !== before[i]) {
            remember(n, before[i], n.nodeValue);
            onWrite?.(before[i]);
            if (side === 'src') n.nodeValue = before[i];
        }
        seen.set(n, n.nodeValue);
    });
    const mark = (line, before) => { settle(line.nodes, before); rememberLine(line); };
    const lines = scan(root, { skip, sentences }), left = leave?.(lines);
    for (const line of lines) {
        if (left?.has(line)) continue;
        if (leaveTexts?.size && line.nodes.some(n => leaveTexts.has(n.nodeValue.trim()))) continue;   // 화면 스크립트가 되돌리는 글이 든 줄
        if (line.nodes.every(n => seen.get(n) === n.nodeValue)) continue;   // 이미 입힌 줄
        if (isLetterRun(line)) continue;
        const before = line.nodes.map(n => n.nodeValue);
        const record = records.line(line);
        if (record !== undefined) onLine?.(line);
        if (record !== undefined && put(line, record)) {
            // 이름표 조각은 원문 그대로. 조각낸 문장은 뺀다: 크게 그린 첫 글자('F')가 이름표로 보여 번역 첫 글자 자리에 영어가 남았다
            if (!line.spread) line.nodes.forEach((n, i) => { if (isLabel(before[i], line.text)) n.nodeValue = before[i]; });
            mark(line, before); count++; continue;
        }
        // 문장을 조각내 그린 줄은 문장째로만 묻는다: 조각 하나씩 글 기록에 맞추면 낱말 토막이 따로 번역된다
        if (line.spread) {
            if (readable(line.spread.text) && (again ? record === undefined : records.wants(line))) missing.push(line);
            continue;
        }
        const frame = frames.find(f => f.pattern.test(line.key));
        if (frame) {
            const dict = new Map(frame.fixed.map(p => [keyOf(p), records.strings.get(p)]).filter(([, v]) => v));
            // 템플릿의 고정 부분을 실제로 바꿨을 때만 이 줄을 끝낸다. 바꾼 것이 없으면 아래 길로 넘긴다:
            //   구멍이 큰 템플릿('$1的$2')의 식은 아무 줄에나 맞아서, 여기서 끝내면 상관없는 줄이 번역 대상에서 통째로 빠진다
            if (putFixed(line, dict, frame.fixed)) { mark(line, before); count++; continue; }
        }
        // 문자열 길: 조각마다
        // 조각 일부가 이미 번역된 글인 줄도 여기서 끝낸다(앞서 조각만 바꿔 둔 줄, 또는 화면이 번역된 본문으로 그려져 값만 한국어인 줄).
        //   그런 줄을 줄째로 물으면 값이 달라질 때마다 처음 보는 줄이 되어, 그 한 줄 때문에 요청이 따로 나갔다. 아직 원문인 조각만 하나씩 본다
        const filled = fillPieces(line, records, seen, settle, plain);
        if (filled || partlyDone(line, seen)) {
            // 남은 조각은 똑같은 글이 줄로 저장돼 있으면 그 번역을 쓴다. 줄째로 물을 줄에는 쓰지 않는다: 낱말마다 나뉜 문장에서 낱말 하나가 맞으면 문장이 조각으로 쪼개진다
            const same = fillPieces(line, records, seen, settle, plain, text => records.sameLine(text));
            if (filled || same) { count++; rememberLine(line); }
            missing.push(...unfilledPieces(line, records, seen, again));
            continue;
        }
        if (readable(line.text) && (again ? record === undefined : records.wants(line))) missing.push(line);
    }
    return { put: count, missing };
}

/** 조각이 여럿인 줄에서, 우리가 이미 써 넣은 조각이나 이미 한국어인 조각이 하나라도 있는가 */
function partlyDone(line, seen) {
    const korean = text => /\p{Script=Hangul}/u.test(text) && !readable(text);
    return line.nodes.length > 1 && line.nodes.some(n => seen.get(n) === n.nodeValue || korean(n.nodeValue));
}

/** 줄의 조각마다 글 기록("{0}" 템플릿 포함)에 맞는 것을 바꾼다 → 하나라도 바꿨나. find: 글 → 번역(없으면 null) */
function fillPieces(line, records, seen, settle, plain, find = text => fill(text, records.strings)) {
    let any = false;
    for (const node of line.nodes) {
        if (line.nodes.length > 1 && plain?.(node)) continue;
        if (seen.get(node) === node.nodeValue || isLabel(node.nodeValue, line.text)) continue;
        const translated = find(node.nodeValue);
        if (translated === null) continue;
        const value = node.nodeValue;
        node.nodeValue = value.match(/^\s*/)[0] + translated + value.match(/\s*$/)[0];
        settle([node], [value]);
        any = true;
    }
    return any;
}

/**
 * 조각 일부만 맞은 줄에서 아직 원문인 조각들. 줄째로는 다시 맞출 수 없어서(이미 일부가 바뀌었다) 하나씩 따로 달라고 한다.
 * piece 가 붙은 것은 줄이 아니라 글 조각 하나라는 표시다(글 기록에 적는다)
 */
function unfilledPieces(line, records, seen, again = false) {
    const out = [];
    for (const node of line.nodes) {
        const text = node.nodeValue.replace(/\s+/g, ' ').trim();
        const untouched = seen.get(node) !== node.nodeValue;
        if (untouched && !isLabel(text, line.text) && readable(text) && (again ? !records.strings.has(text) : records.wantsString(text))) out.push({ nodes: [node], text, key: keyOf(text), kind: 'one', piece: true });
    }
    return out;
}
