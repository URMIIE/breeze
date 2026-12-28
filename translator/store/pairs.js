// 번역할 때 알게 된 "이 원문 문단의 번역은 이 문단"을 메시지에 적어 두고, 나중에 그것으로 짝을 되찾는다.
//
// 적는 것: 문단마다 [원문에서의 자리, 그 번역 문단의 지문], 대사가 든 문단에는 누가 누구에게 말했는지도. 번역 글 자체는 적지 않는다(메시지에 이미 있다).
// 자리(몇 글자째)가 아니라 지문으로 번역 문단을 찾는다. 번역문은 번역이 붙은 뒤에도 바뀐다(문단을 손으로 고침, 딸려 온 원문 괄호 지우기,
// 자료 블록 값 채우기). 자리로 적으면 한 글자만 바뀌어도 그 뒤가 전부 어긋나지만, 지문으로 찾으면 바뀐 문단 하나만 못 찾고 나머지는 그대로 맞는다.
// 못 찾은 문단도 앞뒤로 찾은 문단 사이에 낀 개수가 같으면 차례대로 짝짓는다.
//
// 쓰는 곳 둘:
//   match    문단을 눌렀을 때 그 문단의 원문(원문 칸)
//   reusable 원문을 고친 뒤 다시 번역할 때, 글이 그대로인 문단의 번역(그 문단은 다시 보내지 않는다)

import { split, isSent } from '../core/split.js';
import { labeled } from '../core/people.js';
import { pictureEdits, replaceAt } from '../core/picture.js';

/** 글의 지문(길이 + 해시). 같은 글인지 가리는 데만 쓴다 */
export function mark(text) {
    let hash = 5381;
    for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
    return `${text.length}:${(hash >>> 0).toString(36)}`;
}

/** 문단의 지문: 태그 · 기호 · 빈칸을 뺀 글자만 본다(꾸밈이나 띄어쓰기만 바뀐 문단은 같은 문단). 글자가 없으면 '' */
function shape(text) {
    const letters = String(text).replace(/<[^>]*>/g, '').normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');
    return letters ? mark(letters) : '';
}

/** 글을 엔진과 같은 방식으로 문단(빈 줄 · 태그만 있는 줄에서 나뉜 덩어리)으로 자른다. 빈 줄 덩어리는 뺀다 */
export function paragraphs(text, hold = []) {
    const out = [];
    let at = 0;
    for (const piece of split(text, { hold })) {
        if (piece.kind !== 'gap' && piece.src.trim()) out.push({ start: at, end: at + piece.src.length, body: piece.src });
        at += piece.src.length;
    }
    return out;
}

/**
 * 번역 한 번의 결과로 메시지에 적어 둘 기록을 만든다.
 * @param {string} source 엔진에 준 원문
 * @param {{ kind: string, src: string, out?: string }[]} pieces 엔진의 조각(차례대로, 이으면 원문)
 * @param {(name: string) => string} [nameOf] 이름을 적어 둘 표기로 바꾼다(같은 사람의 원문 이름과 한글 이름을 하나로)
 * @param {(piece: object) => any} [dependsOf] 보낸 조각마다 그 조각에 걸린 것(job/engine.js: 말한 사람 · 사람 줄 · 용어 줄의 지문). 주면 pieces 넷째 칸에 적는다
 * @param {RegExp[]} [hold] 번역에 보내지 않는 블록의 규칙. 찾는 쪽(locate)과 같은 덩어리로 문단을 나누려고 준다
 *   (없이 나누면 보호한 블록에 빈 줄 없이 붙은 문단이 블록 속 문단 수만큼 쪼개져 적혀, 원문을 고친 뒤 그 번역을 못 찾았다)
 * @returns {{ v: 1, s: string, units: [number, number, string[], [string[], string[]]?][], pieces: [string, number, number, any?, string?][], doubt?: number[], edited?: 1 }}
 *   units: [원문 시작, 원문 끝, 번역 문단 지문들, [말한 사람들, 듣는 사람들(지금은 늘 빔), 사용자가 바로잡았으면 1]]. 넷째 칸은 누가 말했는지 아는 문단에만 있다(모델이 모른다고 한 대사는 '').
 *   보내지 않은 덩어리(태그 줄 · 보호한 블록)는 시작이 -1(자리 맞추는 닻으로만 쓴다)
 *   pieces: 보낸 조각마다 [원문 조각 지문, 첫 unit, 끝 unit, 걸린 것?] (다시 번역할 때 글이 같은 조각을 찾는다. 걸린 것은 원문을 고친 뒤 그대로 쓸지 견줄 때)
 */
export function record(source, pieces, nameOf = name => name, dependsOf = null, hold = []) {
    const units = [], sent = [], doubt = [];
    let at = 0;
    for (const piece of pieces) {
        const from = at;
        at += piece.src.length;
        if (piece.kind === 'gap' || !piece.src.trim()) continue;
        const done = isSent(piece) && typeof piece.out === 'string';
        if (!done) { units.push([-1, -1, [shape(piece.src)]]); continue; }
        const first = units.length, src = paragraphs(piece.src, hold), out = paragraphs(piece.out, hold);
        // 조각 하나에 문단이 여럿이고(태그로 감싸 한 덩어리로 보낸 본문) 원문과 번역의 문단 수가 같으면 문단마다 짝. 다르면 조각 통째로 한 짝
        const unit = (start, end, shapes, said) => units.push(said ? [start, end, shapes, said] : [start, end, shapes]);
        if (src.length === out.length) src.forEach((part, i) => unit(from + part.start, from + part.end, [shape(out[i].body)], saidIn(piece, part.body, nameOf, src.length === 1)));
        else unit(from, at, out.map(part => shape(part.body)), saidIn(piece, piece.src, nameOf, true));
        sent.push(dependsOf ? [mark(piece.src), first, units.length - 1, dependsOf(piece)] : [mark(piece.src), first, units.length - 1]);
        if (piece.doubt?.length) for (let u = first; u < units.length; u++) doubt.push(u);
    }
    // doubt: 받은 뒤 확인(core/checks.js)에 걸린 조각의 unit 번호. 다시 번역 패널이 이 문단들을 먼저 골라 둔다(없으면 칸째 없음)
    return doubt.length ? { v: 1, s: mark(source), units, pieces: sent, doubt } : { v: 1, s: mark(source), units, pieces: sent };
}

// 대사 따옴표(이름표 줄 · 상태창 글은 따로 읽는다)
const QUOTE = /["“”「」『』]/;

/**
 * 원문 문단 하나에서 누가 말했는지: 원문의 이름표(이름 | "대사")에서 읽은 이름 + 모델이 그 조각의 머리에 적은 사람.
 * 모델은 조각마다 한 번 적는다. 한 조각에 문단이 여럿이면(태그로 감싸 한 덩어리로 보낸 본문) 따옴표가 든 문단에만 그 사람들을 적는다.
 * 듣는 사람은 받지 않는다(읽어 쓰는 곳이 없다): 둘째 칸은 늘 빈 목록이다(기록의 형식은 그대로).
 * @param {{ speakers?: string[] }} piece  @param {string} sourceBody 그 문단의 원문  @param {boolean} whole 조각 통째로 한 문단인가
 * @returns {[string[], string[]] | null} 아는 것이 없으면 null
 */
function saidIn(piece, sourceBody, nameOf, whole) {
    const who = new Set(labeled(sourceBody).map(nameOf));
    if (whole || QUOTE.test(sourceBody)) for (const name of piece.speakers || []) who.add(name ? nameOf(name) : '');
    return who.size ? [[...who], []] : null;
}

const sameMark = (x, y) => Boolean(x) && x === y;

/** 가장 긴 공통 부분 차례(같은 지문끼리, 차례를 지키며). 빈 지문은 서로 같지 않다. same: 두 칸이 같은가 @returns {[number, number][]} */
function commonOrder(a, b, same = sameMark) {
    const n = a.length, m = b.length, width = m + 1, best = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            best[i * width + j] = same(a[i], b[j]) ? best[(i + 1) * width + j + 1] + 1 : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
        }
    }
    const out = [];
    for (let i = 0, j = 0; i < n && j < m;) {
        if (same(a[i], b[j])) { out.push([i, j]); i++; j++; }
        else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i++;
        else j++;
    }
    return out;
}

/**
 * 지금 번역문의 문단마다 기록의 어느 unit 인지 찾는다.
 * @returns {{ parts: {start: number, end: number, body: string}[], unitOf: number[] }} unitOf[문단 번호] = unit 번호(못 찾으면 -1)
 */
function locate(saved, translation, hold) {
    const parts = paragraphs(translation, hold);
    const keys = [], owner = [];   // 기록의 번역 문단 지문을 차례로 편 것과, 각 지문이 든 unit
    saved.units.forEach((unit, u) => unit[2].forEach(key => { keys.push(key); owner.push(u); }));
    const found = commonOrder(keys, parts.map(part => shape(part.body)));
    const unitOf = parts.map(() => -1);
    for (const [k, p] of found) unitOf[p] = owner[k];
    // 찾은 것들 사이에 낀 것: 양쪽 개수가 같으면 차례대로 같은 문단으로 본다(번역이 붙은 뒤 글이 바뀐 문단)
    const edges = [[-1, -1], ...found, [keys.length, parts.length]];
    for (let e = 0; e + 1 < edges.length; e++) {
        const [k0, p0] = edges[e], [k1, p1] = edges[e + 1];
        if (k1 - k0 !== p1 - p0) continue;
        for (let step = 1; k0 + step < k1; step++) unitOf[p0 + step] = owner[k0 + step];
    }
    return { parts, unitOf };
}

/**
 * 원문을 고친 뒤 아직 번역하지 않은 기록이라고 적는다. 원문 지문(s)은 고친 글의 것이라 지문만으로는 고친 답인지 알 수 없다.
 * 다음에 번역하면 기록을 새로 만들면서(record) 없어진다
 */
const markEdited = pairs => Object.assign(pairs, { edited: 1 });

const isPairRecord = saved => saved && saved.v === 1 && Array.isArray(saved.units) && Array.isArray(saved.pieces);

/**
 * 지금 원문에 맞는 짝 기록. 원문이 번역할 때와 같으면 그대로, 맨 앞 덩어리만 빠졌으면(본문 앞의 추론글을 실리태번이 추론 자리로 옮긴 답)
 * 원문 자리를 빠진 만큼 당긴 사본. 보낸 조각의 지문이 당긴 자리에서 맞을 때만 그렇게 본다. 아니면 null.
 * 빠진 자리에 걸친 조각은 남은 만큼만 짝으로 두고, 원문을 고친 적이 있는 기록(edited)은 고친 조각의 지문이 옛것일 수 있어 처음과 끝 조각만 맞으면 된다
 */
export function recordFor(saved, source) {
    if (!isPairRecord(saved)) return null;
    if (saved.s === mark(source)) return saved;
    const cut = Number.parseInt(saved.s, 10) - source.length;
    if (!(cut > 0)) return null;
    const left = saved.pieces.filter(([, first]) => saved.units[first]?.[0] >= cut);
    const same = ([key, first, last, , edited]) => mark(source.slice(saved.units[first][0] - cut, saved.units[last]?.[1] - cut)) === (edited ?? key);
    if (!left.length || !(saved.edited ? [left[0], left.at(-1)] : left).every(same)) return null;
    const units = saved.units.map(([start, end, ...rest]) => (end > cut ? [Math.max(0, start - cut), end - cut, ...rest] : [-1, -1, ...rest]));
    return { ...saved, s: mark(source), units };
}

/**
 * 원문 문단 ↔ 지금 번역문 문단의 짝. 기록이 없거나 원문이 번역할 때와 다르면 null(부르는 쪽이 두 글을 견줘 다시 맞춘다). 맨 앞 덩어리만 빠진 원문은 맞춘다(recordFor).
 * @param {RegExp[]} [hold] 번역에 보내지 않는 블록의 규칙(번역문을 번역할 때와 같은 덩어리로 자르려고)
 * @returns {{ source: {start: number, end: number, body: string}[], translation: {start: number, end: number, body: string}[], map: number[] } | null}
 *   map[번역 문단 번호] = 원문 문단 번호(짝이 없으면 -1)
 */
export function match(pairs, source, translation, hold = []) {
    const saved = recordFor(pairs, source);
    if (!saved) return null;
    const { parts, unitOf } = locate(saved, translation, hold);
    const sourceAt = new Map(), paras = [];
    saved.units.forEach(([from, to], u) => { if (from >= 0) { sourceAt.set(u, paras.length); paras.push({ start: from, end: to, body: source.slice(from, to) }); } });
    return { source: paras, translation: parts, map: unitOf.map(u => sourceAt.get(u) ?? -1) };
}

/**
 * 짝 기록이 없는 번역(기록을 남기기 전에 번역한 메시지)의 짝을 두 글만 보고 짐작한다.
 * 문단 수가 같으면 차례대로 짝짓고, 다르면 어느 문단끼리 짝인지 알 수 없어 모두 -1(엉뚱한 원문을 붙이지 않게).
 */
export function guess(source, translation, hold = []) {
    if (typeof source !== 'string' || typeof translation !== 'string') return null;
    const src = paragraphs(source, hold), parts = paragraphs(translation, hold);
    if (!src.length || !parts.length) return null;
    const same = src.length === parts.length;
    return { source: src, translation: parts, map: parts.map((_, i) => (same ? i : -1)) };
}

/**
 * 지금 번역문의 문단 가운데 누가 말했는지 적힌 것.
 * @returns {{ start: number, end: number, unit: number, who: string[], to: string[], fixed: boolean }[]} start · end 는 번역문에서의 자리, fixed 는 사용자가 바로잡은 것
 */
export function told(saved, translation, hold = []) {
    if (!isPairRecord(saved) || typeof translation !== 'string') return [];
    const { parts, unitOf } = locate(saved, translation, hold), out = [];
    parts.forEach((part, p) => {
        const said = saved.units[unitOf[p]]?.[3];
        if (said) out.push({ start: part.start, end: part.end, unit: unitOf[p], who: said[0] || [], to: said[1] || [], fixed: Boolean(said[2]) });
    });
    return out;
}

/** 사용자가 바로잡은 주인을 기록에 적는다(듣는 사람은 그대로 둔다). @returns {boolean} 적었으면 true */
/**
 * 짝 기록에 번역 없이 원문 그대로 적힌 덩어리(시작 -1)를 그 원문 문단 src 의 짝으로 바꾼다(다시 번역 창에서 그 문단을 번역했을 때).
 * 보낸 조각 줄도 더해, 뒤에 원문을 고쳐도 이 번역을 다시 찾게 한다. taken: 이번에 이미 바꾼 unit 번호(같은 글 문단이 둘일 때 겹치지 않게)
 * @returns {number} 바꾼 unit 번호(못 찾으면 -1)
 */
export function pairUnsent(saved, src, shapes, taken = new Set()) {
    if (!isPairRecord(saved)) return -1;
    const key = shape(src.body);
    const u = saved.units.findIndex((unit, i) => unit[0] < 0 && unit[2][0] === key && !taken.has(i));
    if (u < 0) return -1;
    saved.units[u] = [src.start, src.end, shapes];
    const at = saved.pieces.findIndex(row => row[1] > u);
    saved.pieces.splice(at < 0 ? saved.pieces.length : at, 0, [mark(src.body), u, u]);
    taken.add(u);
    return u;
}

export function setWho(saved, unit, who) {
    const row = isPairRecord(saved) ? saved.units[unit] : null;
    if (!row || !who) return false;
    row[3] = [[who], row[3]?.[1] || [], 1];
    return true;
}

/**
 * 보낸 조각 줄마다 지금 번역문에서 그 조각에 해당하는 글(차례는 기록 그대로).
 * 조각의 번역 문단을 지금 번역문에서 전부, 이어진 자리에서 찾았을 때만 글이 있다(하나라도 못 찾았으면 undefined).
 * @returns {{ key: string, first: number, last: number, depends: any, text: string | undefined }[]}
 */
function pieceTexts(saved, translation, hold) {
    if (!isPairRecord(saved) || typeof translation !== 'string' || !translation) return [];
    const { parts, unitOf } = locate(saved, translation, hold);
    return saved.pieces.map(([key, first, last, depends]) => {
        const mine = [];
        unitOf.forEach((u, p) => { if (u >= first && u <= last) mine.push(p); });
        const need = saved.units.slice(first, last + 1).reduce((sum, unit) => sum + unit[2].length, 0);
        const together = mine.every((p, i) => i === 0 || p === mine[i - 1] + 1);
        const text = mine.length && mine.length === need && together ? translation.slice(parts[mine[0]].start, parts[mine[mine.length - 1]].end) : undefined;
        return { key, first, last, depends, text };
    });
}

/**
 * 다시 번역할 때 그대로 쓸 번역: 원문 조각 지문 → 지금 번역문에서 그 조각에 해당하는 글.
 * 원문이 같은 조각이 여럿이면 마지막 것만 남는다. 조각마다의 번역이 필요하면 reusableInOrder
 * @returns {Map<string, string>}
 */
export function reusable(saved, translation, hold = []) {
    return new Map(pieceTexts(saved, translation, hold).filter(row => row.text !== undefined).map(row => [row.key, row.text]));
}

/**
 * 원문이 같은 조각이 한 답에 여럿이어도 저마다의 번역을 쓰도록, 원문 조각 지문 → 나온 차례대로의 번역과 걸린 것.
 * 번역을 못 찾은 조각도 자리를 지킨다(text 가 undefined).
 * 글이 바뀐 조각은 기록에 옛 원문 지문이 남아 있어(carry) 글이 그대로인 조각과 지문이 같을 수 있다. 원문(source)이 기록의 것이면 그런 조각은 차례에서 뺀다
 * @returns {Map<string, { text: string | undefined, depends: any }[]>}
 */
export function reusableInOrder(saved, translation, hold = [], source = '') {
    const groups = new Map();
    for (const row of pieceTexts(saved, translation, hold)) groups.set(row.key, [...(groups.get(row.key) ?? []), row]);
    const isNow = saved?.s === mark(source);
    const unchanged = row => mark(source.slice(saved.units[row.first][0], saved.units[row.last][1])) === row.key;
    for (const [key, rows] of groups) {
        const now = isNow && rows.length > 1 ? rows.filter(unchanged) : [];
        groups.set(key, (now.length ? now : rows).map(({ text, depends }) => ({ text, depends })));
    }
    return groups;
}

// ── 원문을 고친 뒤 번역을 남기기 ──

/** 기록에 적힌 옛 원문의 덩어리들(차례대로): 보낸 조각 { sent, key 조각 지문, first, last, depends } · 보내지 않은 덩어리 { key 문단 지문 } */
function oldBlocks(saved) {
    const startOf = new Map(saved.pieces.map(row => [row[1], row]));
    const out = [];
    saved.units.forEach((unit, u) => {
        if (unit[0] < 0) { out.push({ sent: false, key: unit[2][0] ?? '' }); return; }
        const row = startOf.get(u);
        if (row) out.push({ sent: true, key: row[0], first: row[1], last: row[2], depends: row[3], now: row[4] });
    });
    return out;
}

/** 옛 덩어리와 새 조각이 같은 글인가: 보낸 조각은 조각 지문(글을 고친 조각은 고친 글의 지문만: 옛 지문은 원문이 같은 다른 문단과 겹칠 수 있다), 보내지 않은 덩어리는 문단 지문으로 */
const sameBlock = (old, fresh) => (old.sent ? (old.now ?? old.key) === fresh.mark : Boolean(old.key) && old.key === fresh.shape);

/** 그 조각의 말한 사람(옛 기록의 첫 unit 에 적힌 것) */
const speakersOf = (saved, block) => saved.units[block.first]?.[3]?.[0] ?? [];

/**
 * 짝지은 것 사이에 낀 것: 옛 보낸 조각과 새 보낼 조각을 차례대로 짝(글이 바뀐 문단). 새 쪽이 남으면 더한 문단(번역 없음),
 * 옛 쪽이 남으면 지운 문단(그 번역은 버린다)
 */
function pairGap(oldGap, newGap, give) {
    const olds = oldGap.filter(block => block.sent), news = newGap.filter(item => isSent(item.piece));
    news.forEach((item, i) => { if (olds[i]) give(item, olds[i], true); });
}

/**
 * 원문을 고친 뒤에도 번역을 남긴다(원문을 고쳐도 번역은 그대로, 문단을 지우면 그 번역도 지운다).
 * 새 원문을 문단으로 자르고 옛 기록의 지문으로 옛 문단과 짝짓는다(자리로 맞추면 가운데 문단 하나만 지워도 뒤가 전부 어긋난다).
 *   글이 그대로인 문단 · 글이 바뀐 문단: 옛 번역 그대로. 바뀐 문단은 기록에 옛 원문 지문을 남겨, 다음 번역 때 그 문단만 다시 보낸다
 *   새로 더한 문단: 번역이 없어 원문 그대로 그 자리에 · 지운 문단: 그 번역도 뺀다
 * @param {object} saved 옛 기록  @param {string} translation 붙어 있던 번역문  @param {string} source 새 원문  @param {RegExp[]} [hold]
 * @returns {{ text: string, pairs: object, kept: number, changed: number, added: number } | null} 옛 번역을 하나도 찾지 못하면 null
 */
export function carry(saved, translation, source, hold = []) {
    if (!isPairRecord(saved) || typeof translation !== 'string' || !translation) return null;
    // 조각의 자리(첫 unit)로 찾는다: 원문 지문으로 찾으면 원문이 같은 문단들이 모두 마지막 문단의 번역이 된다
    const texts = new Map(pieceTexts(saved, translation, hold).filter(row => row.text !== undefined).map(row => [row.first, row.text]));
    const olds = oldBlocks(saved);
    if (!texts.size) return null;
    const pieces = split(source, { hold });
    const items = pieces.filter(piece => piece.kind !== 'gap' && piece.src.trim()).map(piece => ({ piece, mark: mark(piece.src), shape: shape(piece.src) }));
    const count = { kept: 0, changed: 0, added: 0 };
    const give = (item, block, changed) => {
        if (!block.sent || !texts.has(block.first)) return;
        Object.assign(item.piece, { out: texts.get(block.first), speakers: speakersOf(saved, block) });
        item.old = block; item.changed = changed;
        count[changed ? 'changed' : 'kept']++;
    };
    const found = commonOrder(olds, items, sameBlock);
    for (const [o, i] of found) give(items[i], olds[o], olds[o].sent && olds[o].key !== items[i].mark);
    const edges = [[-1, -1], ...found, [olds.length, items.length]];
    for (let e = 0; e + 1 < edges.length; e++) pairGap(olds.slice(edges[e][0] + 1, edges[e + 1][0]), items.slice(edges[e][1] + 1, edges[e + 1][1]), give);
    count.added = items.filter(item => isSent(item.piece) && typeof item.piece.out !== 'string').length;
    const pairs = record(source, pieces, undefined, null, hold);
    // 기록의 보낸 조각 줄은 out 이 있는 조각 차례 그대로다: 바뀐 문단은 옛 원문 지문으로(다음 번역 때 다시 보내게), 걸린 것은 옛 것 그대로
    const done = items.filter(item => isSent(item.piece) && typeof item.piece.out === 'string');
    done.forEach((item, i) => {
        const row = pairs.pieces[i];
        // 고친 글의 지문도 다섯째 칸에 적는다: 원문을 또 고칠 때 이 문단을 그 글로 찾는다(없으면 앞 문단을 지웠을 때 번역이 한 문단씩 밀린다)
        if (item.changed) row.splice(0, row.length, item.old.key, row[1], row[2], null, item.mark);
        else if (item.old.depends !== undefined) row[3] = item.old.depends;
    });
    const text = pieces.map(piece => (typeof piece.out === 'string' ? piece.out : piece.src)).join('');
    return { text, pairs: markEdited(pairs), ...count };
}

/**
 * 그림 표시만 바뀐 뒤의 짝 기록: 원문 자리, 그림이 든 조각의 원문 지문, 그림이 든 번역 문단의 지문을 새 글에 맞춘다.
 * @param {object | null} saved 옛 원문의 기록  @param {{ source: string, text: string }} was 바뀌기 전 원문과 번역문  @param {{ source: string, text: string }} now 바뀐 뒤
 * @returns {object | null} 기록이 없거나 옛 원문의 것이 아니면 null
 */
export function withNewPictures(saved, was, now, hold = []) {
    if (!isPairRecord(saved) || saved.s !== mark(was.source)) return null;
    const inSource = pictureEdits(was.source, was.source, now.source), inText = pictureEdits(was.text, was.source, now.source);
    if (!inSource || !inText) return null;
    const moveS = shifter(inSource), out = movedRecord(saved, was.text, inText, moveS, now.source, hold);
    let at = 0;
    const olds = split(was.source, { hold }).map(piece => { const start = at; at += piece.src.length; return { start, end: at, key: mark(piece.src) }; });
    for (const row of out.pieces) {
        const from = saved.units[row[1]][0], piece = olds.find(one => from >= one.start && from < one.end);
        // 지문이 다르면 원문을 고친 뒤 아직 번역하지 않은 조각이다(carry): 옛 지문을 그대로 둬야 다음 번역 때 다시 보낸다
        if (!piece) continue;
        for (const at of [0, 4]) if (row[at] === piece.key) row[at] = mark(now.source.slice(moveS(piece.start), moveS(piece.end)));
    }
    return out;
}

// ── 한꺼번에 보기에서 번역 문단을 통째로 지웠을 때 그 원문 문단도 지우기 ──

/** 두 글에 같이 든 글자 수(차례는 안 본다): 고친 문단이 옛 문단 가운데 어느 것인지 고를 때 */
function overlap(a, b) {
    const count = new Map();
    for (const ch of a) count.set(ch, (count.get(ch) ?? 0) + 1);
    let same = 0;
    for (const ch of b) { const left = count.get(ch); if (left) { same++; count.set(ch, left - 1); } }
    return same;
}

/**
 * 번역문을 before 에서 after 로 고쳤을 때 통째로 사라진 번역 문단의 짝 원문 문단을 원문에서 뺀다.
 * 글이 그대로인 문단끼리 먼저 잇고, 그 사이에서 남은 문단은 글자가 가장 많이 겹치는 옛 문단의 고친 형식으로 본다(일부만 지운 문단은 원문을 두려고).
 * 한 원문 문단에 번역 문단이 여럿이면 그 가운데 하나라도 남으면 원문은 둔다.
 * @returns {{ source: string, count: number } | null} 짝 기록이 없거나 원문이 번역할 때와 다르면 null(어느 원문이 짝인지 모른다)
 */
export function cutSource(saved, source, before, after, hold = []) {
    const found = match(saved, source, before, hold);
    if (!found) return null;
    const olds = found.translation.map(part => part.body.trim()), news = paragraphs(after, hold).map(part => part.body.trim());
    const gone = new Set(olds.map((_, i) => i));
    const anchors = commonOrder(olds, news, (x, y) => Boolean(x) && x === y);
    const edges = [[-1, -1], ...anchors, [olds.length, news.length]];
    for (const [o] of anchors) gone.delete(o);
    for (let e = 0; e + 1 < edges.length; e++) {
        let from = edges[e][0] + 1;
        const end = edges[e + 1][0];
        for (let j = edges[e][1] + 1; j < edges[e + 1][1] && from < end; j++) {
            // 남은 새 문단 수만큼은 옛 문단을 남겨 둔다: 고른 것 뒤에 남은 새 문단이 짝지을 옛 문단이 모자라지 않게
            const room = end - (edges[e + 1][1] - j - 1);
            let pick = from, most = -1;
            for (let i = from; i < room; i++) { const score = overlap(olds[i], news[j]); if (score > most) { most = score; pick = i; } }
            gone.delete(pick);
            from = pick + 1;
        }
    }
    const keep = new Set([...olds.keys()].filter(i => !gone.has(i)).map(i => found.map[i]));
    const cut = [...new Set([...gone].map(i => found.map[i]).filter(s => s >= 0 && !keep.has(s)))].map(s => found.source[s]).sort((a, b) => b.start - a.start);
    return { source: dropRanges(source, cut), count: cut.length, ranges: cut };
}

/**
 * 글에서 문단 자리들(start, end)을 뺀다. 문단과 그 앞의 빈 줄을 빼고, 앞이 빈 줄이 아니면(태그 줄 바로 아래 첫 문단) 뒤의 빈 줄을 뺀다
 * @param {string} text  @param {{ start: number, end: number }[]} ranges 겹치지 않는 문단 자리
 */
export function dropRanges(text, ranges) {
    const blank = gap => /\n[\t ]*\n/.test(gap);
    let out = text;
    for (const { start, end } of [...ranges].sort((a, b) => b.start - a.start)) {
        const before = out.slice(0, start).match(/\s*$/)[0], after = out.slice(end).match(/^\s*/)[0];
        if (blank(before) || !blank(after)) out = out.slice(0, start - before.length) + out.slice(end);
        else out = out.slice(0, start) + out.slice(end + after.length);
    }
    return out;
}

/**
 * 한꺼번에 보기의 줄: 원문과 번역문을 같은 규칙으로 문단으로 나눠, 상태창 같은 블록까지 모든 문단을 차례대로 잇는다.
 * 짝 기록이 있으면 그 짝을 먼저 잇고(원문 문단 안에 기록의 원문 자리가 든 것), 그 사이에 남은 문단은 양쪽 수가 같을 때 차례대로 잇는다.
 * 기록이 없으면 전체 문단 수가 같을 때만 차례대로. 잇지 못한 문단은 한쪽만 있는 줄(tr 또는 src 가 null)로 그 자리에 둔다.
 * @returns {{ tr: {start: number, end: number, body: string} | null, src: {start: number, end: number, body: string} | null }[]}
 */
export function wholeRows(saved, source, translation, hold = []) {
    const srcs = paragraphs(source, hold), trs = paragraphs(translation, hold);
    const found = match(saved, source, translation, hold);
    const anchors = [];
    if (found) {
        const inside = at => srcs.findIndex(p => at >= p.start && at < p.end);
        let last = -1;
        found.map.forEach((s, i) => {
            const j = s >= 0 ? inside(found.source[s].start) : -1;
            if (j > last) { anchors.push([i, j]); last = j; }
        });
    }
    const rows = [];
    const add = (gapT, gapS) => {
        if (gapT.length === gapS.length) { gapT.forEach((tr, k) => rows.push({ tr, src: gapS[k] })); return; }
        // 번역하지 않는 자료 글은 원문과 번역문이 똑같다: 그것끼리 먼저 잇고 그 앞뒤를 나눠 본다(따로 두면 같은 글이 두 번 나오고 차례도 섞인다)
        const t = gapT.findIndex(tr => gapS.some(src => src.body === tr.body)), k = t < 0 ? -1 : gapS.findIndex(src => src.body === gapT[t].body);
        if (t < 0) { gapS.forEach(src => rows.push({ tr: null, src })); gapT.forEach(tr => rows.push({ tr, src: null })); return; }
        add(gapT.slice(0, t), gapS.slice(0, k));
        rows.push({ tr: gapT[t], src: gapS[k] });
        add(gapT.slice(t + 1), gapS.slice(k + 1));
    };
    const edges = [[-1, -1], ...anchors, [trs.length, srcs.length]];
    for (let e = 0; e + 1 < edges.length; e++) {
        const [i0, j0] = edges[e], [i1, j1] = edges[e + 1];
        add(trs.slice(i0 + 1, i1), srcs.slice(j0 + 1, j1));
        if (e + 1 < edges.length - 1) rows.push({ tr: trs[i1], src: srcs[j1] });
    }
    // 태그만 있는 줄(<content> 같은 프레임)은 줄로 내놓지 않는다: 지우면 글의 프레임이 깨진다
    const tagOnly = part => !part || /^\s*(?:<\/?[A-Za-z][\w-]*(?:\s[^<>]*)?>\s*)+$/.test(part.body);
    return rows.filter(row => !(tagOnly(row.tr) && tagOnly(row.src)));
}

/**
 * 한꺼번에 보기에서 고친 것을 원문과 번역문에 넣는다: 글자를 고친 줄(src, tr: 줄 번호 → 새 문단 글)은 그 자리에 바꿔 넣고, 지운 줄(drop)은 뺀다.
 * 저장하는 쪽은 번역 옮겨 붙이기(carry)를 거치지 않고 이 짝 기록을 붙인다: carry 는 지금 번역 안 하는 블록으로 보는 것을 원문으로 채워, 번역해 둔 상태창 블록이 원문으로 돌아갔다
 * 짝 기록은 고친 만큼 자리만 옮기고(고친 번역 문단은 그 지문도 새로), 지운 원문 자리에 걸친 줄만 뺀다. 지운 줄에 고친 글이 있으면 지운 것이 이긴다.
 * 새 문단 글에 빈 줄이 있으면 한 줄로 줄인다(빈 줄은 문단을 나눠 짝이 틀어진다)
 * @param {{ drop?: number[], src?: Record<number, string>, tr?: Record<number, string> }} change
 * @returns {{ translation: string, source: string, count: number, pairs: object | null }} count: 뺀 원문 문단 수
 */
export function editParagraphs(pairs, source, translation, { drop = [], src = {}, tr = {} }, hold = []) {
    const saved = recordFor(pairs, source);   // 이 원문에 안 맞는 기록은 쓰지 않는다: 지금 원문의 지문을 붙여 돌려주면 틀린 짝이 맞는 기록으로 저장된다
    const rows = wholeRows(saved, source, translation, hold), gone = new Set(drop.map(Number));
    const flat = text => String(text).replace(/\n[ \t]*\n\s*/g, '\n');
    const edits = (side, typed) => Object.entries(typed).flatMap(([at, text]) => {
        const part = rows[at]?.[side];
        return part && !gone.has(Number(at)) && flat(text) !== part.body ? [{ start: part.start, end: part.end, text: flat(text) }] : [];
    });
    const srcEdits = edits('src', src), trEdits = edits('tr', tr);
    const source1 = replaceAt(source, srcEdits), translation1 = replaceAt(translation, trEdits);
    const moveS = shifter(srcEdits), moveT = shifter(trEdits);
    const picked = [...gone].map(at => rows[at]).filter(Boolean);
    const srcRanges = picked.map(row => row.src).filter(Boolean).map(r => ({ start: moveS(r.start), end: moveS(r.end) }));
    const trRanges = picked.map(row => row.tr).filter(Boolean).map(r => ({ start: moveT(r.start), end: moveT(r.end) }));
    const next = emptied(source1, dropRanges(source1, srcRanges));
    const moved = isPairRecord(saved) ? movedRecord(saved, translation, trEdits, moveS, source1, hold) : null;
    // 글을 고친 조각에는 고친 글의 지문도 적는다(carry 의 다섯째 칸과 같은 것)
    for (const row of moved?.pieces ?? []) {
        const from = saved.units[row[1]][0], to = saved.units[row[2]][1], now = mark(source1.slice(moveS(from), moveS(to)));
        if (now !== mark(source.slice(from, to))) row.splice(3, 2, row[3] ?? null, now);
    }
    const kept = moved && trimRecord(moved, source1, srcRanges, next);
    if (kept && (saved.edited || next !== source)) markEdited(kept);
    return {
        translation: emptied(translation1, dropRanges(translation1, trRanges)), source: next, count: srcRanges.length,
        pairs: kept,
    };
}

/** 바꿔 넣은 뒤의 자리: 그 앞에서 늘거나 준 만큼 옮긴다. 바꾼 글 안의 자리는 바꾼 글의 끝을 넘지 않게 */
function shifter(edits) {
    return pos => {
        let out = pos;
        for (const { start, end, text } of edits) {
            if (end <= pos) out += text.length - (end - start);
            else if (start < pos) out += Math.min(pos - start, text.length) - (pos - start);
        }
        return out;
    };
}

/** 짝 기록의 원문 자리를 고친 원문(source1)에 맞게 옮기고, 고친 번역 문단의 지문을 새 글의 것으로 바꾼다 */
function movedRecord(saved, translation, trEdits, moveS, source1, hold) {
    const units = saved.units.map(unit => (unit[0] >= 0 ? [moveS(unit[0]), moveS(unit[1]), ...structuredClone(unit.slice(2))] : structuredClone(unit)));
    if (trEdits.length) {
        const { parts, unitOf } = locate(saved, translation, hold), seen = new Map();
        parts.forEach((part, p) => {
            const u = unitOf[p];
            if (u < 0) return;
            const k = seen.get(u) ?? 0;
            seen.set(u, k + 1);
            const inside = trEdits.filter(e => e.start >= part.start && e.end <= part.end);
            if (!inside.length || units[u][2][k] === undefined) return;
            units[u][2][k] = shape(replaceAt(part.body, inside.map(e => ({ ...e, start: e.start - part.start, end: e.end - part.start }))));
        });
    }
    return { ...structuredClone(saved), s: mark(source1), units };
}

/**
 * 문단을 지워 속이 빈 태그 쌍(<status>\n</status>)을 그 앞의 빈 줄과 함께 치운다. 지우기 전에도 비어 있던 것은 둔다
 * @param {string} was 지우기 전 글  @param {string} text 지운 뒤 글
 */
function emptied(was, text) {
    const EMPTY = /(\s*)<([A-Za-z][\w-]*)\b[^<>]*>\s*<\/\2\s*>/g;
    const before = new Set([...was.matchAll(EMPTY)].map(m => m[0].trim()));
    let out = text, prev;
    do { prev = out; out = out.replace(EMPTY, (whole, lead) => (before.has(whole.trim()) ? whole : '')); } while (out !== prev);
    return orphans(was, out);
}

/** 여는 태그가 지워져 짝을 잃은 닫는 태그 줄(또는 그 반대)을 치운다. 지우기 전에 짝이 맞던 이름만 본다 */
function orphans(was, text) {
    const TAG = /<(\/?)([A-Za-z][\w-]*)\b[^<>]*>/g;
    const balanced = t => { const n = new Map(); for (const m of t.matchAll(TAG)) if (!/\/\s*>$/.test(m[0])) n.set(m[2], (n.get(m[2]) ?? 0) + (m[1] ? -1 : 1)); return n; };
    const was0 = balanced(was), now = balanced(text);
    const names = [...now].filter(([name, n]) => n !== 0 && was0.get(name) === 0).map(([name]) => name);
    if (!names.length) return text;
    const drop = [];
    for (const name of names) {
        const stack = [];
        for (const m of text.matchAll(TAG)) {
            if (m[2] !== name || /\/\s*>$/.test(m[0])) continue;
            if (!m[1]) stack.push(m);
            else if (stack.length) stack.pop();
            else drop.push(m);
        }
        drop.push(...stack);
    }
    // 태그만 있는 줄이면 그 줄과 앞의 빈 줄까지, 아니면 태그만 뺀다(뒤에서부터)
    let out = text;
    for (const m of drop.sort((a, b) => b.index - a.index)) {
        const lineStart = out.lastIndexOf('\n', m.index - 1) + 1, lineEnd = out.indexOf('\n', m.index);
        const end = lineEnd < 0 ? out.length : lineEnd, line = out.slice(lineStart, end);
        if (line.trim() === m[0].trim()) { const lead = out.slice(0, lineStart).match(/\s*$/)[0].length; out = out.slice(0, lineStart - lead) + out.slice(end); }
        else out = out.slice(0, m.index) + out.slice(m.index + m[0].length);
    }
    return out;
}

/** 짝 기록에서 뺀 원문 문단(ranges)에 걸친 줄을 지우고 남은 줄의 원문 자리를 새 원문(next)에 맞춘다. 남은 문단을 새 원문에서 못 찾으면 null */
function trimRecord(saved, source, ranges, next) {
    const gone = { has: key => { const [from, to] = key.split(':').map(Number); return ranges.some(r => from < r.end && to > r.start); } };
    const units = [], newIndex = [];
    let cursor = 0;
    for (const unit of saved.units) {
        const [from, to] = unit;
        if (from >= 0 && gone.has(`${from}:${to}`)) { newIndex.push(-1); continue; }
        if (from < 0) { newIndex.push(units.length); units.push(structuredClone(unit)); continue; }
        const body = source.slice(from, to), at = next.indexOf(body, cursor);
        if (at < 0) return null;
        newIndex.push(units.length);
        units.push([at, at + body.length, ...structuredClone(unit.slice(2))]);
        cursor = at + body.length;
    }
    const pieces = saved.pieces.flatMap(([key, first, last, ...rest]) => {
        const kept = newIndex.slice(first, last + 1).filter(i => i >= 0);
        return kept.length ? [[key, kept[0], kept[kept.length - 1], ...structuredClone(rest)]] : [];
    });
    const out = { v: 1, s: mark(next), units, pieces };
    const doubt = (saved.doubt || []).map(u => newIndex[u]).filter(i => i >= 0);
    if (doubt.length) out.doubt = doubt;
    return out;
}
