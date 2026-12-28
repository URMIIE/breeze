// 상태창 글 한 줄의 견줄 키와, 번호표 붙은 답을 조각별로 나누는 것. 글만 다룬다(상태창 화면 screen/lines.js 와 기록 store/status.js 가 같이 쓴다).

// 조각 번호표: 본문에 나올 일이 없는 괄호
const MARK = /⟪(\d+)⟫/g;

/** 견주는 키: 글자 · 숫자만. 빈칸 · 문장부호 · 따옴표 형식이 달라도 같은 글로 본다 */
export const keyOf = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// 태그 앞의 # (번호를 뜻하는 '#3' 은 아니다)
const TAG_HEAD = /^\s*[#＃](?=[\p{L}_])/u;
const hashes = text => (String(text).match(/[#＃]/g) ?? []).length;

/**
 * 번역 맨 앞에 모델이 덧붙인 # 를 뺀다. 꾸밈이 첫 태그의 # 를 따로 그리면 원문 줄은 # 없이 시작하는데, 뒤 태그들을 보고 앞에도 붙인다.
 * 번역의 # 가 원문보다 많을 때만 뺀다: 말의 차례가 바뀌어 # 가 앞으로 온 것은 덧붙인 것이 아니다
 */
export function dropAddedHash(src, reply) {
    if (Array.isArray(reply)) return Array.isArray(src) && hashes(reply.join('')) > hashes(src.join('')) ? reply.map((part, i) => dropAddedHash(src[i], part)) : reply;
    if (typeof reply !== 'string' || typeof src !== 'string' || !src.trim()) return reply;
    return !/^\s*[#＃]/.test(src) && hashes(reply) > hashes(src) ? reply.replace(TAG_HEAD, '') : reply;
}

/**
 * 답을 기록 형식으로. 조각이 하나면 글 그대로, 여럿이면 번호표마다의 글 배열.
 * 번호표가 1부터 조각 수까지 꼭 한 번씩 있어야 한다(차례는 바뀌어도 된다: 말의 차례가 달라지니까). 아니면 null.
 * @returns {string | string[] | null}
 */
export function answer(line, reply) {
    const text = String(reply ?? '').trim();
    if (!text) return null;
    if (line.nodes.length === 1) return /⟪\d+⟫/.test(text) ? null : text;
    const parts = new Array(line.nodes.length).fill(null);
    const marks = [...text.matchAll(MARK)];
    if (marks.length !== parts.length || text.slice(0, marks[0].index).trim()) return null;
    for (let i = 0; i < marks.length; i++) {
        const at = Number(marks[i][1]) - 1;
        if (at < 0 || at >= parts.length || parts[at] !== null) return null;
        parts[at] = text.slice(marks[i].index + marks[i][0].length, i + 1 < marks.length ? marks[i + 1].index : text.length);
    }
    return parts.every(p => p !== null && p.trim()) ? parts.map(p => p.trim()) : null;
}

// ── 원문의 한 문장을 화면 스크립트가 낱말마다, 글자마다 조각내 그린 줄 ──
// 조각마다 번호표를 붙여 물으면 번역할 수 없다(낱말 가운데가 잘려 있거나 글자 하나씩이다). 문장을 통째로 번역받아,
// 원문 낱말이 있던 자리에 번역 낱말을 차례로 담는다: 낱말 사이의 띄어쓰기와 조각마다의 꾸밈(크기, 움직임)은 화면에 그대로 남는다.

/** 글자를 앞의 빈칸과 함께 하나씩('가 나' → ['가', ' 나']): 조각 하나에 보이는 글자 하나를 담을 때 띄어쓰기를 잃지 않게 */
const glyphs = text => text.match(/\s*\S/gu) ?? [];
const lettersIn = text => Array.from(String(text ?? '').trim()).length;

/**
 * 문장의 낱말마다 그 낱말을 그린 조각들의 범위. 조각 하나가 두 낱말에 걸치면 그 낱말들을 한 묶음으로 본다.
 * @param {string[]} pieces 조각의 글(화면 차례)  @param {string} sentence 원문 문장
 * @returns {[number, number][] | null} 묶음마다 [첫 조각, 끝 조각 다음]. 조각들을 이은 글이 문장과 다르면 null
 */
export function wordGroups(pieces, sentence) {
    const keys = pieces.map(keyOf), words = String(sentence ?? '').split(/\s+/).filter(word => keyOf(word));
    if (keys.join('') !== words.map(keyOf).join('')) return null;
    const groups = [];
    let piece = 0, drawn = 0, spoken = 0, from = 0;
    for (const word of words) {
        spoken += keyOf(word).length;
        while (drawn < spoken && piece < keys.length) drawn += keys[piece++].length;
        if (drawn !== spoken) continue;   // 조각이 다음 낱말까지 걸쳐 있다: 그 낱말과 한 묶음
        // 낱말 끝에 붙은 문장부호를 따로 그린 조각(쉼표 하나)은 이 낱말의 묶음이다: 다음 묶음에 넘기면 번역 낱말이 한 조각씩 밀린다
        let tail = /[^\p{L}\p{N}]*$/u.exec(word)[0];
        for (let mark = pieces[piece]?.trim(); mark && !keys[piece] && tail.startsWith(mark); mark = pieces[piece]?.trim()) { tail = tail.slice(mark.length); piece++; }
        groups.push([from, piece]);
        from = piece;
    }
    if (!groups.length) return null;
    groups[groups.length - 1][1] = keys.length;   // 맨 끝의 문장부호만 든 조각은 마지막 묶음에
    return groups;
}

// 문장을 끝내는 부호(뒤에 닫는 따옴표나 괄호가 붙어도)
const SENTENCE_END = /[.!?…。！？]["'\p{Pe}\p{Pf}]*$/u;
const lettered = (pieces, [from, to]) => pieces.slice(from, to).filter(piece => keyOf(piece)).length;

/**
 * 한 문장을 조각낸 줄인가: 낱말이 조각 사이에서 잘렸거나(글자가 든 조각이 둘 이상인 묶음), 마침표로 끝나는 문장을 낱말마다 하나씩 그렸다.
 * 첫 글자를 크게 그리는 꾸밈은 첫 낱말이 한 글자('A', 'I')면 잘린 낱말이 없다. 이름표와 값을 나란히 그린 줄('HP 30')은 문장이 아니라 번호표로 묻는다
 */
export function isCutRun(pieces, groups, sentence = '') {
    if (groups.some(group => lettered(pieces, group) > 1)) return true;
    const oneWordEach = pieces.every(piece => !/\s/.test(piece.trim()));
    return groups.length > 2 && oneWordEach && SENTENCE_END.test(String(sentence).trim());
}

/** 묶음 하나의 조각들에 글을 나눠 담는다: 앞 조각들은 원래 든 글자 수만큼, 마지막 조각이 나머지를 받는다. 낱말 사이 빈칸은 뒤 글자 앞에 붙여 둔다 */
function fillGroup(out, pieces, [from, to], text) {
    const left = glyphs(text);
    for (let i = from; i < to; i++) out[i] = (i === to - 1 ? left.splice(0) : left.splice(0, lettersIn(pieces[i]))).join('');
}

/**
 * 통째로 받은 번역을 조각마다의 글로 나눈다. 번역 낱말이 묶음보다 많으면 마지막 묶음이 나머지를 받고, 적으면 남는 조각은 빈 글이다.
 * @returns {string[] | null} 조각 수와 같은 길이. 문장과 조각이 안 맞거나 번역이 비었으면 null
 */
export function spreadOver(pieces, sentence, reply) {
    const groups = wordGroups(pieces, sentence), text = String(reply ?? '').trim();
    if (!groups || !text || /⟪\d+⟫/.test(text)) return null;
    const words = text.split(/\s+/), out = pieces.map(() => ''), last = groups.length - 1;
    groups.forEach((group, i) => fillGroup(out, pieces, group, i < last ? words[i] ?? '' : words.slice(last).join(' ')));
    return out;
}

/** spreadOver 로 나눠 담은 글을 다시 한 문장으로: 묶음 안의 조각은 붙이고 묶음 사이는 띈다. 문장과 조각이 안 맞으면 빈칸으로만 잇는다 */
export function joinSpread(pieces, sentence, parts) {
    const groups = wordGroups(pieces, sentence) ?? pieces.map((_, i) => [i, i + 1]);
    return groups.map(([from, to]) => parts.slice(from, to).join('').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
}

/**
 * 줄의 답: 문장을 조각낸 구간(run)은 나눠 담고, 그 앞뒤 조각(이름표, 꼬리)은 원문 그대로 둔다.
 * @param {string[]} texts 줄의 조각 글 전부  @param {{ from: number, to: number, text: string }} run
 */
export function spreadLine(texts, run, reply) {
    const middle = spreadOver(texts.slice(run.from, run.to), run.text, reply), same = text => text.replace(/\s+/g, ' ').trim();
    return middle && [...texts.slice(0, run.from).map(same), ...middle, ...texts.slice(run.to).map(same)];
}
