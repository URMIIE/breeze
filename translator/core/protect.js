// 조각 안에서 모델에게 보이지 않게 가릴 글을 자리표로 바꾸고, 답에서 되돌린다.
// 자리표 번호는 조각 안 차례(0부터)다. 메시지 전체 번호로 매기면 앞 문단이 바뀔 때 뒤 문단의 글이 전부 달라진다.

import { cutShort } from './reply.js';

const VAR = /\[\[__VAR_(\d+)__\]\]/g;
// 모델이 망가뜨린 형식: [__VAR_1__] · [[ __VAR_1__ ]] · [[_VAR_1_]] · [[__var_1__]] · [[/__VAR_1__]]
const VAR_VARIANT = /\[{1,2}[ \t]*\/?[ \t]*_{1,2}[ \t]*(?:VAR|VARIABLE|[Vv]ar|변수)[ \t]*_[ \t]*(\d+)[ \t]*_{1,2}[ \t]*\/?[ \t]*\]{1,2}/g;
const token = n => `[[__VAR_${n}__]]`;

/**
 * @param {{ src: string, kind?: string, holds?: {at: number, len: number}[] }} piece
 * @param {RegExp[]} [rules] 가릴 글의 규칙
 * @param {{ shared?: boolean }} [o] shared: 같은 글은 같은 번호로(원문과 기존 번역을 한 조각에 같이 보낼 때. 같은 블록이 두 번 나가도 답에는 한 번만 있으면 된다)
 * @returns {{ head: string, body: string, tail: string, vars: string[], tags: string[] }}
 *   head · tail 은 조각 앞뒤의 빈칸과 글 전체를 감싼 태그 짝(보내지 않고 그대로 붙인다)
 */
export function mask(piece, rules = [], { shared = false } = {}) {
    const src = piece.src, ranges = (piece.holds || []).map(h => ({ from: h.at, to: h.at + h.len }));
    for (const rule of rules) {
        const flags = rule.flags.includes('g') ? rule.flags : rule.flags + 'g';
        for (const m of src.matchAll(new RegExp(rule.source, flags))) if (m[0]) ranges.push({ from: m.index, to: m.index + m[0].length });
    }
    ranges.sort((a, b) => a.from - b.from || b.to - a.to);
    const vars = [];
    let out = '', at = 0;
    for (const r of ranges) {
        if (r.from < at) continue;
        const held = src.slice(r.from, r.to), same = shared ? vars.indexOf(held) : -1;
        out += src.slice(at, r.from) + token(same >= 0 ? same : vars.length);
        if (same < 0) vars.push(held);
        at = r.to;
    }
    out += src.slice(at);
    const [, lead, inside, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(out);
    // 구조 덩어리(상태창 같은 블록)는 태그까지가 그 덩어리의 형식이라 벗기지 않는다. 이야기 문단만
    const wrap = piece.kind === 'cell' ? { head: '', body: inside, tail: '' } : peelWraps(inside);
    const short = shortenTags(wrap.body);
    return { head: lead + wrap.head, body: short.body, tail: wrap.tail + trail, vars, tags: short.tags };
}

const OPEN_TAG = /<([A-Za-z][\w:-]*)(\s[^<>]*?)(\/?)>/g;
const alias = (name, n, self) => `<${name} a${n}${self}>`;

/**
 * 문장 가운데 태그의 속성(색 · 클래스 · 주소 같은, 번역에 쓰이지 않는 글)을 짧은 표시로 바꾼다: <span style="color:#e06c75"> → <span a1>.
 * 태그 자리는 모델이 번역문 안에 옮겨 놓아야 하므로 태그는 남기고, 속성 글자만 보내지 않는다. 같은 속성은 같은 번호.
 * 줄여도 짧아지지 않는 태그는 그대로 둔다.
 * @returns {{ body: string, tags: string[] }} tags[n - 1] = a{n} 의 원래 속성 글(앞의 빈칸 포함)
 */
function shortenTags(text) {
    const tags = [];
    const body = text.replace(OPEN_TAG, (whole, name, attrs, self) => {
        if (!attrs.trim() || /^\s+a\d+\s*$/.test(attrs)) return whole;   // 속성이 없거나, 원문이 이미 이 표시와 같은 형식이면 건드리지 않는다
        const n = tags.includes(attrs) ? tags.indexOf(attrs) + 1 : tags.length + 1;
        if (alias(name, n, self).length >= whole.length) return whole;
        if (n > tags.length) tags.push(attrs);
        return alias(name, n, self);
    });
    return { body, tags };
}

/**
 * 답의 짧은 표시를 원래 속성으로 되돌린다. 모델이 표시를 빠뜨려 맨 태그(<span>)로 돌려준 것은,
 * 보낸 글에 그 이름의 맨 태그가 없고 개수가 보낸 표시와 같을 때만 차례대로 채운다(못 채우면 맨 태그 그대로: 꾸밈만 빠진다).
 */
function restoreTags(answer, body, tags) {
    if (!tags?.length) return answer;
    const sent = [...body.matchAll(/<([A-Za-z][\w:-]*) a(\d+)(\/?)>/g)];
    let text = answer;
    for (const name of new Set(sent.map(tag => tag[1].toLowerCase()))) {
        const mine = sent.filter(tag => tag[1].toLowerCase() === name);
        const bare = new RegExp(`<${name}>`, 'gi');
        const marked = new RegExp(`<${name} a\\d+\\/?>`, 'gi');
        if (bare.test(body) || marked.test(text) || (text.match(bare) || []).length !== mine.length) continue;
        let at = 0;
        text = text.replace(bare, () => mine[at++][0]);
    }
    return text.replace(/<([A-Za-z][\w:-]*) a(\d+)(\/?)>/g, (whole, name, n, self) => (tags[Number(n) - 1] === undefined ? whole : `<${name}${tags[Number(n) - 1]}${self}>`));
}

/**
 * 글 전체를 감싼 태그 짝(여는 태그로 시작해 그 짝인 닫는 태그로 끝남)을 벗긴다. 여러 겹이면 겹마다.
 * 벗긴 태그는 보내지 않고 번역 앞뒤에 그대로 다시 붙인다: 모델이 볼 까닭이 없고(글 전체에 걸린 꾸밈), 안 보내면 모델이 망가뜨릴 일도 없다.
 * 문장 가운데에 낀 태그는 번역문의 어디에 둘지를 모델이 정해야 하므로 그대로 둔다.
 */
function peelWraps(text) {
    let head = '', tail = '', body = text;
    for (;;) {
        const open = /^<([A-Za-z][\w:-]*)(?:\s[^<>]*)?>/.exec(body);
        if (!open || /\/\s*>$/.test(open[0])) break;
        const close = new RegExp(`</${open[1]}\\s*>$`, 'i').exec(body);
        if (!close || close.index < open[0].length) break;
        const inner = body.slice(open[0].length, close.index);
        // 안쪽에서 같은 이름의 태그가 먼저 닫히면 처음 태그의 짝은 끝의 것이 아니다(<b>가</b> 나 <b>다</b>)
        let depth = 0;
        for (const tag of inner.matchAll(new RegExp(`<(/?)${open[1]}\\b[^<>]*>`, 'gi'))) { depth += tag[1] ? -1 : 1; if (depth < 0) break; }
        if (depth !== 0 || !inner.trim()) break;
        const before = /^\s*/.exec(inner)[0], after = /\s*$/.exec(inner)[0];
        head += open[0] + before;
        tail = after + close[0] + tail;
        body = inner.slice(before.length, inner.length - after.length);
    }
    return { head, body, tail };
}

/**
 * 답의 자리표를 원래 글로 되돌린다.
 * 빠진 자리표는 원문에서 조각 머리에 있었으면 앞에, 아니면 원문에서 있던 줄에 되돌리고(lineUp) patched 로 알린다(그림 · 블록이 사라지지 않게).
 * 원문에 없던 번호의 자리표는 지운다.
 * @returns {{ text: string, patched: boolean }}
 */
export function unmask(answer, masked) {
    const { body, vars } = masked;
    let text = restoreTags(String(answer ?? ''), body, masked.tags).replace(VAR_VARIANT, (m, n) => token(Number(n)));
    text = text.replace(VAR, (m, n) => (Number(n) < vars.length ? m : ''));
    const missing = absent(text, vars.length);
    const tailward = missing.filter(i => !atHead(body, i));
    if (tailward.length) text = lineUp(text, body, tailward);
    // 머리에 있던 자리표: 줄 맞추기가 원문 줄을 대신 넣으며 같이 돌아온 것은 빼고
    for (const i of absent(text, vars.length).reverse()) {
        const at = body.indexOf(token(i));
        const after = /^[ \t]*\n/.test(body.slice(at + token(i).length)) ? '\n' : ' ';
        text = `${token(i)}${/^\s/.test(text) ? '' : after}${text}`;
    }
    return { text: text.replace(VAR, (m, n) => vars[Number(n)]), patched: missing.length > 0 };
}

const tokensIn = text => [...String(text).matchAll(VAR)].map(m => Number(m[1]));
/** 글에 없는 자리표 번호(작은 것부터) */
const absent = (text, count) => {
    const seen = new Set(tokensIn(text));
    return Array.from({ length: count }, (_, i) => i).filter(i => !seen.has(i));
};
/** 원문에서 조각 머리(앞에 자리표뿐)에 있던 자리표인가 */
const atHead = (body, i) => !body.slice(0, body.indexOf(token(i))).replace(VAR, '').trim();
/** 원문에서 자리표가 있던 줄 번호 */
const lineOf = (body, i) => body.slice(0, body.indexOf(token(i))).split('\n').length - 1;
const hasLetters = line => /\p{L}/u.test(line.replace(VAR, '').replace(/<[^>]*>/g, ''));

/**
 * 빠진 자리표를 원문에서 있던 줄에 되돌린다. 여러 줄 조각(번호 목록을 대괄호 표시로 감싼 덩어리 같은)에서 빠진 자리표를
 * 글 끝에 몰아 붙이면, 가운데 줄에 있던 표시가 닫는 표시 뒤로 가고 닫는 표시가 마지막 줄 끝에 붙는다.
 * 모델이 줄을 차례대로 옮기므로 번역 줄 k 는 원문 줄 k 의 번역으로 본다(번역 줄이 모자라면 마지막 번역 줄까지로 줄인다).
 * 답이 조각 중간에서 끊긴 형식(cutAt)이면 못 온 줄을 원문 줄로 채운다: 번역된 줄은 번역, 못 온 줄은 원문, 닫는 표시는 제자리.
 * @param {string} text 답(자리표 형식)  @param {string} body 보낸 원문  @param {number[]} missing 되돌릴 자리표 번호(머리에 있던 것은 뺌)
 */
function lineUp(text, body, missing) {
    const source = body.split('\n');
    let lines = text.replace(/\s+$/, '').split('\n');
    if (cutAt(lines, source, missing, body)) {
        // 덜 쓴 마지막 번역 줄부터 원문 줄로
        lines = [...lines.slice(0, -1), ...source.slice(lines.length - 1)];
        // 끊긴 자리 앞 줄에서 빠진 것만 남는다(못 온 줄의 자리표는 원문 줄과 같이 돌아왔다)
        const back = new Set(tokensIn(lines.join('\n')));
        missing = missing.filter(i => !back.has(i));
    }
    return place(lines, source, missing, body).join('\n');
}

/**
 * 조각 중간에서 끊긴 답인가: 번역 줄이 원문 줄보다 적고, 빠진 자리표가 마지막 번역 줄 자리부터 뒤에 있고, 마지막 번역 줄이 덜 쓴 형식이다.
 * 줄 수만으로는 모자라다: 모델이 두 줄을 한 줄로 합쳐 옮기기도 한다(실제 답 저장본의 여러 줄 조각 12개 가운데 3개).
 * 합친 답을 끊긴 답으로 보면 이미 옮긴 줄의 원문이 한 번 더 붙는다. 그래서 마지막 번역 줄이 끊긴 형식(끝 모양 · 그 줄 원문의 자리표가 빠짐 ·
 * 원문 줄엔 글자가 있는데 번역 줄엔 없음)일 때만, 그리고 못 온 줄의 자리표가 앞 번역 줄에 없을 때만 끊긴 것으로 본다.
 */
function cutAt(lines, source, missing, body) {
    const last = lines.length - 1;
    if (lines.length >= source.length || !missing.some(i => lineOf(body, i) >= last)) return false;
    const lost = new Set(missing), earlier = new Set(tokensIn(lines.slice(0, last).join('\n')));
    if (tokensIn(source.slice(last).join('\n')).some(i => earlier.has(i))) return false;
    if (tokensIn(source.slice(last + 1).join('\n')).some(i => !lost.has(i))) return false;
    const ownLost = tokensIn(source[last]).some(i => lost.has(i));
    return cutShort(source[last], lines[last]) || ownLost || (hasLetters(source[last]) && !hasLetters(lines[last]));
}

/**
 * 빠진 자리표를 원문 줄 번호의 번역 줄에 넣는다. 원문 마지막 줄의 것은 번역 마지막 줄로(한 줄 조각은 전처럼 글 끝에).
 * 원문에서 제 줄에 홀로 있던 자리표(닫는 표시 · 그림 블록)는 그 자리에 줄로 넣고, 문장 안에 있던 것은 그 줄 끝에 붙인다.
 */
function place(lines, source, missing, body) {
    const out = [...lines], rows = [];
    const lost = new Set(missing), byLine = new Map();
    for (const i of missing) byLine.set(lineOf(body, i), [...(byLine.get(lineOf(body, i)) ?? []), i]);
    for (const [k, ids] of [...byLine].sort((a, b) => b[0] - a[0])) {
        const alone = !source[k].replace(VAR, '').trim() && tokensIn(source[k]).every(i => lost.has(i));
        const lastLine = k === source.length - 1;
        if (alone) { rows.push({ at: lastLine ? lines.length : Math.min(k, lines.length), row: source[k] }); continue; }
        const at = lastLine ? lines.length - 1 : Math.min(k, lines.length - 1);
        for (const i of [...ids].reverse()) out[at] = `${out[at].replace(/\s+$/, '')} ${token(i)}`;
    }
    // 아래 줄부터 넣어 위 줄 번호가 밀리지 않게(같은 자리면 원문 차례대로 남는다)
    for (const { at, row } of rows) out.splice(at, 0, row);
    return out;
}

/** 가린 뒤 보낼 글자가 남는가(자리표뿐이면 보낼 것이 없다) */
export const hasBody = masked => /\p{L}/u.test(masked.body.replace(VAR, ''));
