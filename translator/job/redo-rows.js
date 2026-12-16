// 다시 번역 판에 줄 자료 만들기: 번역문의 문단마다 짝 원문 자리, 대사인지, 누가 말했는지.
//
// 짝은 번역할 때 메시지에 적어 둔 기록(store/pairs.js)으로 찾는다. 기록이 없거나 원문이 번역할 때와 다르면(예전 번역)
// 원문과 번역의 문단 수가 같을 때만 차례대로 짝짓고, 누가 말했는지는 이름으로 짐작한다(guessed).
// 문단 수도 다르면 고를 문단을 내놓지 않는다: 일부만 갈아 끼우다 엉뚱한 문단을 바꿀 수 있다(글 전체만 된다).

import { split } from '../core/split.js';
import { labelOf, labeled, needsMarks, resolve, ID_MARK, shownOf } from '../core/people.js';
import { fold, plain, occurs } from '../core/find.js';
import { match } from '../store/pairs.js';
import { withoutHeld } from '../rules/hold.js';

/** 글을 엔진 · 짝 기록과 같은 덩이(빈 줄 · 태그만 있는 줄에서 나뉜 것)로 자른다. 빈 줄 덩이는 뺀다 */
export function paragraphs(text, hold = []) {
    const out = [];
    let at = 0;
    for (const piece of split(text, { hold })) {
        if (piece.kind !== 'gap' && piece.src.trim()) out.push({ start: at, end: at + piece.src.length, body: piece.src });
        at += piece.src.length;
    }
    return out;
}

const QUOTE = /["“”„‟「」『』«»]/;
const STARTS = /^\s*(?:[^"“”„‟「」『』«»\n]{1,40}[|:：]\s*)?["“„「『«]/;
// 줄머리의 이름표 자리(따옴표 앞, 구분자까지)에 온 것이 이름이 아닌 줄: 번호 매긴 설명, 코드 글자, 괄호가 든 글
const NOT_NAMED = /^\s*(?:\d+[.)]|[-*#]\s)[^"“”\n]*[|:：]|^[^"“”|:：\n]*[`[\]][^"“”\n]*[|:：]/;
// 제목 줄, JSON 자료 줄("이름": 값, 앞에 괄호가 붙은 것까지)
const HEADING = /^\s*#{1,6}\s/;
// 낱말을 따옴표로 인용하며 시작한 서술: 따옴표 안이 문장 부호로 끝나지 않고 바로 뒤에 글자가 붙는다("…"던 사람, “叮”的一声). "가자"라고 말했다 꼴은 대사다
const CITED = /^\s*["“][^"“”\n]*[\p{L}\p{N}]["”](?!이?라고|이?라며|이?라는 말|하고|하며|고 )\p{L}/u;
const KEY_LINE = /^[\s[{,]*"[^"\n]{1,40}"\s*[:：]/;
const letters = text => (text.match(/[\p{L}\p{N}]/gu) || []).length;

/**
 * 대사 문단인가. 따옴표가 한 글자라도 있으면 대사로 치면 따옴표로 낱말을 인용한 설명 덩이나 "이름": "값" 꼴의 자료 줄까지 올라왔다.
 * 이 때문에 빼는 것: 제목 줄, JSON 자료 줄, 번호 매긴 설명, 낱말을 인용하며 시작한 서술(재번역 창에서 '누구 말인지 모름'이 붙었다).
 * 대사로 보는 것: 줄이 따옴표로 시작하거나(앞에 짧은 이름표 `이름 | ` · `이름: ` 는 됨), 따옴표 안의 글이 문단 글자의 30% 이상.
 */
function isSaid(text) {
    const lines = String(text ?? '').replace(/<[^>]*>/g, '').split('\n').filter(line => !KEY_LINE.test(line) && !HEADING.test(line));
    const body = lines.join('\n');
    if (!QUOTE.test(body)) return false;
    if (lines.some(line => STARTS.test(line) && !NOT_NAMED.test(line) && !CITED.test(line))) return true;
    const quoted = [...body.matchAll(/["“„「『«]([^"“”„‟「」『』«»\n]+)["”‟」』»]/g)].reduce((sum, m) => sum + letters(m[1]), 0);
    return quoted > 0 && quoted >= letters(body) * 0.3;
}

// 영어 항목 이름이 붙은 줄. 이름 바로 뒤가 따옴표면 대사 앞의 이름표라서 뺀다
const FIELD_LINE = /^\s*[A-Za-z_][\w ]{0,20}\s*[:：](?!\s*["“„「『«])/;

/**
 * 항목 이름과 값이 줄줄이 적힌 정보 칸인가. 빈 줄이 없어 통째로 한 문단이라, 값 하나에 인용한 말이 있으면 칸 전체가 대사로 잡혔다.
 * 항목 이름이 붙은 줄이 3줄 이상이고 전체 줄의 40% 이상이면 정보 칸.
 */
function isFields(text) {
    const lines = text.split('\n').filter(line => line.trim());
    const fields = lines.filter(line => FIELD_LINE.test(line)).length;
    return fields >= 3 && fields >= lines.length * 0.4;
}

/** 대사로 셀 문단인가. 정보 칸은 모델이 말한 사람을 적었어도 세지 않는다. sent = [원문, 번역] */
function countsAsSaid(sent, hasSpeaker = false) {
    if (sent.some(isFields)) return false;
    return hasSpeaker || sent.some(isSaid);
}

/** 기록의 이름(원문 표기일 수 있음) → 보여 줄 이름: 사람 목록의 한글 표기 → 그 문단 번역의 이름표 → 그대로 */
function shownName(name, people, label) {
    if (String(name).startsWith(ID_MARK)) return shownOf(people, name);
    const person = resolve(people, name);
    if (person?.ko) return person.ko;
    return label || person?.names?.[0] || name;
}

/** 이름이 낱말로 처음 나오는 자리(core/find.js occurs 와 같은 판정: Me 가 Come 에 걸리지 않게). 없으면 -1 */
function firstAt(hay, name) {
    const probe = fold(name);
    if (!probe) return -1;
    for (let at = hay.indexOf(probe); at >= 0; at = hay.indexOf(probe, at + 1)) {
        if (occurs(hay.slice(Math.max(0, at - 1), at + probe.length + 1), name, { strict: true })) return at;
    }
    return -1;
}

/** 글에서 가장 먼저 나오는 알려진 이름(기록 없는 예전 번역의 짐작: 이름 | "대사" 꼴이면 말하는 사람) */
function firstName(texts, names) {
    let best = '', bestAt = Infinity;
    for (const hay of texts.map(plain)) {
        for (const name of names) {
            const at = firstAt(hay, name);
            if (at >= 0 && at < bestAt) { bestAt = at; best = name; }
        }
    }
    return best;
}

/**
 * 짝이 없는 번역 문단 가운데 글이 원문 문단과 똑같은 것(번역 없이 원문 그대로 남은 문단: 원문을 고친 뒤 더한 문단 등)의 원문 자리.
 * 짝이 있는 원문 문단은 빼고, 차례대로 앞에서부터 찾는다. @returns {Map<number, object>} 번역 문단 번호 → 원문 문단
 */
function untranslated(found, ctx) {
    const paired = new Set(found.source.map(src => src.start));
    const free = paragraphs(ctx.source, ctx.hold).filter(src => !paired.has(src.start));
    const out = new Map();
    let from = 0;
    found.translation.forEach((part, at) => {
        if (found.map[at] >= 0) return;
        const i = free.findIndex((src, k) => k >= from && src.body.trim() === part.body.trim());
        if (i < 0) return;
        out.set(at, free[i]);
        from = i + 1;
    });
    return out;
}

/** 대사가 들 수 있는 글인가: 이름표나 따옴표(작은따옴표로 쓴 대사까지)가 있나 */
const mayBeSaid = text => labeled(text).length > 0 || needsMarks([text]) || /['‘]/.test(text);

/**
 * 그 문단에서 말한 사람의 이름들. 차례: 사용자가 바로잡은 사람 → 원문의 이름표(이름 | "대사") → 기록.
 * 기록에는 이름표와 다른 사람이 같이 저장된 것이 있다(run/translate.js 가 사람 목록을 밀린 채 보내던 때의 번역).
 * 이름표 없는 대사 줄이 섞인 문단은 이름표만으로 다 알 수 없어 기록을 쓴다
 */
function saidBy(info, body) {
    const names = (info?.[0] || []).filter(Boolean);
    const labels = info?.[2] || needsMarks([body]) ? [] : labeled(body);
    return labels.length ? labels : names;
}

/** 기록으로 짝을 찾은 문단들. 번역 없이 원문 그대로 남은 문단도 고를 수 있게 넣는다(unit -1, 다시 번역하면 짝이 생긴다) */
function fromRecord(saved, found, ctx) {
    const paraUnit = [];
    saved.units.forEach(([from], u) => { if (from >= 0) paraUnit.push(u); });
    const raw = untranslated(found, ctx);
    return found.translation.map((part, at) => {
        const s = found.map[at], unit = s >= 0 ? paraUnit[s] : -1;
        if (unit < 0) {
            const src = raw.get(at);
            if (!src) return null;
            const sent = [withoutHeld(src.body, ctx.hold), withoutHeld(part.body, ctx.hold)];
            return { at, unit: -1, part, src, said: countsAsSaid(sent), who: [], fixed: false, doubt: false, lead: sent[0].trim(), text: sent[1].trim() };
        }
        const src = found.source[s];
        const sent = [withoutHeld(src.body, ctx.hold), withoutHeld(part.body, ctx.hold)];
        // 대사가 들 수 없는 문단(원문에도 번역에도 이름표와 따옴표가 없음)에 적힌 사람은 쓰지 않는다: 사람 목록이 밀려 나가던 때 서술에도 이름이 적혔다
        const told = saved.units[unit][3], info = told?.[2] || sent.some(mayBeSaid) ? told : undefined;
        const fixed = Boolean(info?.[2]), names = saidBy(info, sent[0]);
        const label = names.length === 1 && !fixed ? labelOf(sent[1].split('\n').find(l => l.trim()) || '') : '';
        const who = [...new Set(names.map(name => (fixed ? name : shownName(name, ctx.people, label))))];
        return { at, unit, part, src, said: countsAsSaid(sent, Boolean(info)), who, fixed, doubt: Boolean(saved.doubt?.includes(unit)), lead: sent[0].trim(), text: sent[1].trim() };
    }).filter(Boolean);
}

/** 기록 없이: 문단 수가 같을 때만 차례대로 */
function fromCount(source, translation, ctx) {
    const src = paragraphs(source, ctx.hold), out = paragraphs(translation, ctx.hold);
    if (!src.length || src.length !== out.length) return null;
    return out.map((part, at) => {
        const sent = [withoutHeld(src[at].body, ctx.hold), withoutHeld(part.body, ctx.hold)];
        const said = countsAsSaid(sent), who = said ? firstName(sent, ctx.names) : '';
        return { at, unit: -1, part, src: src[at], said, who: who ? [who] : [], fixed: false, lead: sent[0].trim(), text: sent[1].trim() };
    });
}

/**
 * @param {object} message
 * @param {{ source: string, translation: string, hold: RegExp[], people: object[], names: string[] }} ctx
 *   source = 매크로를 푼 원문, people = core/people.js 의 사람들, names = 짐작에 쓸 이름(사람 표기 · 캐릭터 · 페르소나)
 * @returns {{ rows: object[], guessed: boolean, even: boolean }} even = 고를 문단을 내놓을 수 있나
 */
export function readRows(message, ctx) {
    const saved = message?.extra?.llmt_pairs;
    const found = ctx.translation ? match(saved, ctx.source, ctx.translation, ctx.hold) : null;
    if (found) return { rows: fromRecord(saved, found, ctx), guessed: false, even: true };
    const rows = ctx.translation ? fromCount(ctx.source, ctx.translation, ctx) : null;
    return rows ? { rows, guessed: true, even: true } : { rows: [], guessed: false, even: false };
}
