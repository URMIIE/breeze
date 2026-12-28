// 사람(이름 · 한글 표기 · 말투). 글만 다룬다. 저장은 store 가 한다.
//
// 한 사람: { id, names: ['Alex', 'Al'], ko: '알렉스', gender: '', style: '말투 글', to: [{ who: 사람 id, style: '글' }] }
//   names 는 원문에 나오는 표기들. ko 는 번역에 쓰는 한글 표기(없으면 모델이 정한다). style 은 자유 글.

import { fold, plain, occurs } from './find.js';

/** 성까지 적은 라틴 이름(Alex Kim)의 앞 이름. 본문에는 이름만 나오는 일이 흔하다 */
const given = name => {
    const parts = String(name).trim().split(/\s+/);
    return parts.length > 1 && /^\p{Script=Latin}{3,}$/u.test(parts[0]) ? parts[0] : '';
};

/**
 * 표기 → 그 표기의 주인. 두 사람이 같이 쓰는 표기는 누구인지 알 수 없어 뺀다.
 * 앞 이름은 한 사람만 가질 때 그 사람의 표기로 본다.
 */
function owners(people) {
    const map = new Map();
    const add = (key, person) => { if (key) map.set(key, map.has(key) && map.get(key) !== person ? null : person); };
    for (const p of people) for (const name of [...(p.names || []), p.ko]) add(fold(name), p);
    const firsts = new Map();
    for (const p of people) for (const name of p.names || []) {
        const key = fold(given(name));
        if (key && !map.has(key)) firsts.set(key, firsts.has(key) && firsts.get(key) !== p ? null : p);
    }
    for (const [key, p] of firsts) map.set(key, p);
    return map;
}

// 짝 기록에 적는 사람: 사람 목록에 있는 사람은 '@' + 사람 id(이름을 바꿔도 기록을 고쳐 쓸 일이 없다), 없는 사람은 모델이 적은 이름 그대로.
// 옛 기록(이름 글자)도 그대로 읽는다: '@' 로 시작하지 않는 것은 이름이다
export const ID_MARK = '@';
/** 이름 → 기록에 적을 것(사람 목록에 있으면 '@id') */
export const recordOf = (people, name) => { const p = name ? resolve(people, name) : null; return p ? `${ID_MARK}${p.id}` : name; };
/** 기록에 적힌 것 → 화면 이름(사람 id 면 그 사람의 한글 표기, 없으면 첫 원문 이름. 지금 목록에 없는 id 는 '') */
export const shownOf = (people, who) => {
    const text = String(who ?? '');
    if (!text.startsWith(ID_MARK)) return text;
    const p = (people || []).find(x => x.id === text.slice(ID_MARK.length));
    return p ? (p.ko || p.names?.[0] || '') : '';
};

/** 이름(원문 표기든 한글 표기든)으로 사람을 찾는다. 없거나 둘 이상이면 null */
export function resolve(people, name) {
    return owners(people).get(fold(name)) || null;
}

/**
 * 이 요청에 넣을 사람들.
 * always(캐릭터 · 페르소나)는 글에 이름이 없어도 늘 넣는다(You 로만 쓰인 답에서도 누구인지 알게).
 * 그 밖은 texts(이 답 · 바로 앞 답)에 이름이 나올 때만(그래서 따로 수를 자르지 않는다), 넘겨준 차례대로.
 */
export function pick(people, { always = [], texts = [] } = {}) {
    const hay = texts.map(plain).join('\n'), byName = owners(people), named = new Set();
    for (const [key, person] of byName) if (person && occurs(hay, key, { strict: true })) named.add(person);
    const first = people.filter(p => always.includes(p.id));
    const rest = people.filter(p => !always.includes(p.id) && named.has(p));
    return [...first, ...rest];
}

// 사용자가 적은 말투 글은 줄이지 않는다(줄바꿈만 한 칸으로): 잘린 지시는 틀린 지시가 된다
const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();

/**
 * 사람 한 줄: Alex (Al) = 알렉스; female; 말투 글; to B: 말투 글
 * @param {(id: string) => string} [nameOf] 상대 사람 id → 줄에 적을 이름(요청의 사람 표에 있으면 그 글자)
 */
export function line(person, people = [], nameOf = id => { const p = people.find(x => x.id === id); return p ? (p.ko || p.names?.[0] || '') : String(id ?? ''); }) {
    const [main, ...aliases] = person.names?.length ? person.names : [person.ko];
    const parts = [`${main}${aliases.length ? ` (${aliases.join(', ')})` : ''}${person.ko && person.ko !== main ? ` = ${person.ko}` : ''}`];
    if (person.gender) parts.push(person.gender);
    if (person.style) parts.push(`speaks: ${oneLine(person.style)}`);
    for (const t of person.to || []) if (t?.style && nameOf(t.who)) parts.push(`to ${nameOf(t.who)}: ${oneLine(t.style)}`);
    return parts.join('; ');
}

// 사람 표의 글자: 이 요청에서만 쓰는 이름표. 답의 문단 머리 ¶n{A} 로 돌아온다(core/reply.js).
// 이름을 한글로 적게 하면 표기가 흔들려(호칭 · 조사가 붙거나 다른 표기) 누구인지 다시 찾다 놓쳤다. 글자는 흔들리지 않는다.
// I · O 는 뺀다: 영어 본문의 I, 숫자 0 과 헷갈린다.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const letterAt = i => LETTERS[i] ?? `P${i + 1}`;

export const BLOCK_HEAD = '[People]';
const PEOPLE_RULE = [
    'Names: write each person as given after "=", every time. A name that changes reads as a different person. Where no "=" is given, choose one Korean spelling and keep it.',
    'Speech: "speaks" is how that person talks in their own lines. "to X" is how they talk to X, and wins over "speaks". Keep it steady through the whole text; if the source shows the relationship has changed, follow the source.',
].join('\n');
// 위 마지막 문장: 적어 둔 말투 때문에 사이가 바뀐 뒤에도 옛 말투로 번역된 일이 있었다(연인이라 서로 반말 → 초면이 된 뒤에도 반말). 적어 둔 말투는 기본이고, 원문에서 사이가 분명히 바뀌었으면 원문을 따르게 한다
// 지난 번역에서 그 사람이 실제로 한 대사 한 줄(store/speech.js)을 실었을 때만 붙는 문장: 사용자가 적은 말투보다 약한 참고다
const HEARD_RULE = '"last line" is what that person actually said in the previous translation: keep the same speech level and way of address unless the source shows a change. "speaks" and "to X" win over it.';

/** 사용자가 말투(누구에게나 · 상대별)를 적은 사람인가 */
const ownSpeech = person => Boolean(String(person?.style ?? '').trim()) || (person?.to || []).some(t => String(t?.style ?? '').trim());

/** 사람 목록에서 뺀 사람: 이름 표기는 그대로 두고 말투(누구에게나 · 상대별 · 이어 가기)만 없는 사람으로 */
export const withoutSpeech = ({ carry, ...person }) => ({ ...person, style: '', to: [] });

/** 말투 이어 가기를 켠 사람인가(사람마다의 칸 carry, 없으면 꺼짐) */
export const carryOn = person => person?.carry === true;
/** 지난 대사를 뽑아 적고 싣는 사람: 켰고, 말투 칸을 적지 않은 사람 */
export const carries = person => carryOn(person) && !ownSpeech(person);

/** 지난 번역의 대사 한 칸: last line: "…"(따옴표째 적어 둔 것) */
const heardPart = entry => (oneLine(entry?.line) ? `last line: ${oneLine(entry.line)}` : '');

/**
 * 사람 묶음: 고른 사람마다 한 줄. withLetters 면 줄 앞에 글자(list 의 차례가 글자 차례다: letters 와 같은 차례), 상대도 표에 있으면 글자로.
 * heard: 사람 id → { line: 지난 번역에서 그 사람이 한 대사 한 줄 }. 말투 이어 가기를 켰고 말투를 적지 않은 사람(carries)의 줄 끝에만 붙인다. 번역 기억의 지문(line)에는 들지 않는다(job/engine.js paragraphMark):
 *   답마다 바뀌는 글이라, 지문에 들면 답마다 그 사람이 걸린 문단이 전부 다시 나간다
 */
export const block = (list, people = list, { withLetters = true, heard = null } = {}) => {
    if (!list.length) return '';
    const shown = id => { const p = people.find(x => x.id === id); return p ? (p.ko || p.names?.[0] || '') : String(id ?? ''); };
    const nameOf = id => { const at = list.findIndex(p => p.id === id); return withLetters && at >= 0 ? letterAt(at) : shown(id); };
    const heardOf = p => (heard && carries(p) ? heardPart(heard[p.id]) : '');
    const rows = list.map((p, i) => (withLetters ? `${letterAt(i)}: ` : '') + [line(p, people, nameOf), heardOf(p)].filter(Boolean).join('; '));
    const rule = list.some(heardOf) ? `${PEOPLE_RULE}\n${HEARD_RULE}` : PEOPLE_RULE;
    return `${BLOCK_HEAD}\n${rows.join('\n')}\n${rule}`;
};

/** 이 요청의 글자 → 사람(block 과 같은 차례) */
export const letters = list => new Map(list.map((p, i) => [letterAt(i), p]));

/**
 * 사람 묶음 글에서 글자 → 그 줄의 첫 원문 이름을 읽는다(사람 목록을 넘겨받지 못한 쪽이 답의 글자를 이름으로 풀 때).
 * block 이 쓴 형식만 읽는다.
 */
export function lettersOfBlock(text) {
    const out = new Map();
    const at = String(text ?? '').indexOf(`${BLOCK_HEAD}\n`);
    if (at < 0) return out;
    for (const row of String(text).slice(at + BLOCK_HEAD.length + 1).split('\n')) {
        const hit = /^([A-Z]|P\d+): ([^;(=]+?)(?: \(| = |;|$)/.exec(row);
        if (hit) out.set(hit[1], hit[2].trim());
        else break;
    }
    return out;
}

// ── 원문의 이름표 줄 ──  이름 | "대사"
const LABEL = /^[\t >*_]*([^\s|"“”「『][^|\n"“”「『]{0,39}?)[\t *_]*\|[\t *_]*["“「『]/;
const QUOTE = /["“「『]/;

// 이름 자리에 문장이 온 줄은 이름표가 아니다(설명 글 속의 `이름 | "대사"` 예시 · 번호 매긴 줄). 실제 이름표의 이름은 낱말 셋 이하이고 문장 부호가 없다
const NOT_A_NAME = /[`,，、。:：(（)）!?！？;；]|^\d+[.)]|^[-*#]/;
export const labelOf = text => {
    const name = LABEL.exec(String(text ?? ''))?.[1].trim() || '';
    return name && !NOT_A_NAME.test(name) && name.split(/\s+/).length <= 3 ? name : '';
};

/** 조각 원문의 이름표에서 읽은 말하는 이들(요청 없이 안다) */
export function labeled(src) {
    const out = new Set();
    for (const l of String(src ?? '').split('\n')) { const name = labelOf(l); if (name) out.add(name); }
    return [...out];
}

/** 모델에게 대사 주인을 적게 할 필요가 있나: 따옴표가 든 줄 가운데 이름표가 없는 줄이 하나라도 있으면 */
export function needsMarks(bodies) {
    return bodies.some(body => String(body ?? '').split('\n').some(l => QUOTE.test(l) && !labelOf(l)));
}

// ── 번역 뒤 표기 맞추기 ──
// 한글 표기(ko)를 적어 둔 사람인데 번역문에 다른 표기가 나온 것을 받은 뒤 바로 고친다(사람 줄의 '=' 를 모델이 가끔 어긴다).
//   원문 이름이 번역문에 그대로 남은 것(柳英 → 유영), 이름표 줄(이름 | "대사")에서 원문은 그 사람인데 번역 이름표가 다른 것(류잉 → 유영)과 그 답 안의 같은 표기.
//   이름표 없는 본문에서 다른 음역을 짐작하지는 않는다(잘못 바꿀 위험).
// 받침에 따라 바뀌는 조사 [받침 있음, 받침 없음](store/rename.js 와 같은 형식, core/banned.js 의 조사에 '아 · 야')
const SWAP_PARTICLES = [['이었', '였'], ['이에요', '예요'], ['이랑', '랑'], ['이나', '나'], ['이야', '야'], ['으로서', '로서'], ['으로써', '로써'], ['으로', '로'], ['이다', '다'], ['이', '가'], ['은', '는'], ['을', '를'], ['과', '와'], ['아', '야']];
// 받침과 상관없이 이름 뒤에 붙는 말
const FIXED_AFTER = ['에게서', '에게', '한테', '께서', '처럼', '보다', '부터', '까지', '하고', '마저', '조차', '의', '도', '만', '에', '께', '씨', '님'];
const AFTERS = [...new Set([...SWAP_PARTICLES.flat(), ...FIXED_AFTER])].sort((a, b) => b.length - a.length);
// 조사 뒤에 이어져도 조사로 보는 글자(유영은요, 유영에게는, 유영한테도)
const AFTER_PARTICLE = '요의도만은는서부써';
const HANGUL_ONE = /[가-힣]/;

/** 끝 글자의 받침 번호(없으면 0). 한글이 아니면 null */
function finalOf(word) {
    const code = word.charCodeAt(word.length - 1) - 0xAC00;
    return code >= 0 && code <= 11171 ? code % 28 : null;
}

/** 조사를 새 이름의 받침에 맞춘다 */
function fitParticle(particle, name) {
    const final = finalOf(name), pair = SWAP_PARTICLES.find(p => p.includes(particle));
    if (final === null || !pair) return particle;
    if (pair[0].startsWith('으로')) return final === 0 || final === 8 ? pair[1] : pair[0];
    return final === 0 ? pair[1] : pair[0];
}

/** 이름 바로 뒤 글이 조사인가: 조사(없으면 '')를 돌려주고, 이름 뒤에 낱말이 이어지면 null */
function particleAt(text, at) {
    if (!HANGUL_ONE.test(text[at] || '')) return '';
    for (const particle of AFTERS) {
        if (!text.startsWith(particle, at)) continue;
        const next = text[at + particle.length] || '';
        if (!HANGUL_ONE.test(next) || AFTER_PARTICLE.includes(next)) return particle;
    }
    return null;
}

// 이름 앞뒤에 붙으면 같은 낱말로 보는 글자: 이름이 한글이면 한글, 한자면 한자, 라틴 글자면 라틴 글자 · 숫자
const sameScript = name => (/\p{Script=Hangul}/u.test(name) ? /[가-힣]/ : /\p{Script=Han}/u.test(name) ? /\p{Script=Han}/u : /[\p{Script=Latin}\p{N}_]/u);
const escapedName = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 글에서 잘못 적힌 이름을 바른 표기로 바꾼다(뒤 조사는 바른 표기의 받침에 맞춘다).
 * 바꾸지 않는 곳: 태그 안(속성), keep 에 든 글(조각 안의 보호 글: 원문 그대로 둔 글)이 나온 자리, 이름 앞이 같은 글자(낱말 안), 이름 뒤에 조사 아닌 한글이 이어진 곳.
 * @param {string} text  @param {{ from: string[], to: string }[]} swaps  @param {string[]} [keep]
 */
export function respell(text, swaps, keep = []) {
    const whole = String(text ?? ''), to = new Map();
    for (const swap of swaps) for (const from of swap.from) if (from && from !== swap.to && !to.has(from) && whole.includes(from)) to.set(from, swap.to);
    if (!to.size) return whole;
    const fenced = [];
    for (const tag of whole.matchAll(/<[^<>]*>/g)) fenced.push([tag.index, tag.index + tag[0].length]);
    for (const held of keep) {
        if (!held) continue;
        for (let at = whole.indexOf(held); at >= 0; at = whole.indexOf(held, at + held.length)) fenced.push([at, at + held.length]);
    }
    const find = new RegExp([...to.keys()].sort((a, b) => b.length - a.length).map(escapedName).join('|'), 'gu');
    let out = '', last = 0;
    for (const hit of whole.matchAll(find)) {
        const name = hit[0], start = hit.index, end = start + name.length;
        if (start < last || fenced.some(([a, b]) => start < b && end > a)) continue;
        const edge = sameScript(name);
        if (edge.test(whole[start - 1] || '') || (!/\p{Script=Hangul}/u.test(name) && edge.test(whole[end] || ''))) continue;
        const particle = particleAt(whole, end);
        if (particle === null) continue;
        const right = to.get(name);
        out += whole.slice(last, start) + right + (particle ? fitParticle(particle, right) : '');
        last = end + particle.length;
    }
    return out + whole.slice(last);
}

/**
 * 이름표 줄에서 표기를 다르게 적은 것: 같은 조각의 원문 이름표와 번역 이름표를 차례대로 맞댄다(수가 다르면 그 조각은 보지 않는다).
 * 원문 이름표가 한글 표기를 적어 둔 사람인데 번역 이름표가 그 표기와 다른 한글 이름이면 잘못 적은 표기로 본다.
 * 번역 이름표가 다른 사람의 이름이거나 바른 표기를 품은 것(유영 씨 · 유영이)은 뺀다.
 * @param {{ src: string, out: string }[]} pieces 모델에게 받은 조각  @param {object[]} people
 * @returns {Map<object, Set<string>>} 사람 → 잘못 적은 표기들
 */
export function labelSpellings(pieces, people) {
    const out = new Map();
    for (const piece of pieces) {
        const src = String(piece.src ?? '').split('\n').map(labelOf).filter(Boolean);
        const got = String(piece.out ?? '').split('\n').map(labelOf).filter(Boolean);
        if (!src.length || src.length !== got.length) continue;
        src.forEach((name, i) => {
            const person = resolve(people, name), said = got[i];
            // 바른 표기의 한 부분(이름만, 성만)은 원문이 이름만 적은 줄을 맞게 옮긴 것이다. 잘못으로 보면 답 전체의 이름이 성까지 붙은 표기로 바뀐다
            if (!person?.ko || said.includes(person.ko) || person.ko.split(/\s+/).includes(said) || !/^[가-힣]{2,10}$/.test(said)) return;
            const other = resolve(people, said);
            if (other && other !== person) return;
            if (!out.has(person)) out.set(person, new Set());
            out.get(person).add(said);
        });
    }
    return out;
}

/**
 * 상태창 줄 하나의 번역에서 사람 표기를 맞춘다(상태창 줄에는 이름표가 드물다).
 *   원문 줄이 사람 이름 하나뿐인 줄(이름 칸: 柳英)인데 번역이 그 사람의 한글 표기와 다른 한글 이름(류잉)이면 그 표기로.
 *   그 밖에는 번역에 남은 원문 이름을 한글 표기로(respell).
 * 한글 표기가 없는 사람은 건드리지 않는다. 용어집 번역어(dsts)에 든 원문 이름도 그대로 둔다(사용자가 그 글자를 번역어로 정했다).
 * @param {string} src 물은 원문 줄  @param {string} value 받은 번역  @param {object[]} list 그 요청의 사람 표  @param {string[]} [dsts] 용어집 번역어
 */
export function respellStatus(src, value, list, dsts = []) {
    const named = (list || []).filter(x => x.ko);
    if (!named.length || typeof value !== 'string') return value;
    const line = String(src ?? '').trim(), said = value.trim();
    const owner = line ? resolve(list, line) : null;
    if (owner?.ko && (owner.names || []).some(n => fold(n) === fold(line)) && said !== owner.ko && !said.includes(owner.ko) && /^[가-힣]{2,10}$/.test(said)) {
        const other = resolve(list, said);
        if (!other || other === owner) return value.replace(said, owner.ko);
    }
    const swaps = named.map(x => ({ from: (x.names || []).filter(n => !HANGUL_ONE.test(n) && !dsts.some(dst => String(dst ?? '').includes(n))), to: x.ko }));
    return respell(value, swaps);
}
