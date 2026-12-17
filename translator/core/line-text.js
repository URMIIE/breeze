// 상태창 글 한 줄의 견줄 키와, 번호표 붙은 답을 조각별로 나누는 것. 글만 다룬다(상태창 화면 screen/lines.js 와 기록 store/status.js 가 같이 쓴다).

// 조각 번호표: 본문에 나올 일이 없는 괄호
const MARK = /⟪(\d+)⟫/g;

/** 견주는 키: 글자 · 숫자만. 빈칸 · 문장부호 · 따옴표 형식이 달라도 같은 글로 본다 */
export const keyOf = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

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
