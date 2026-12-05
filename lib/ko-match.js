// 한글 찾기: 초성만(ㄹㄷ → 로딩), 치는 중인 글자(로디 → 로딩)도 맞게. 띄어쓰기 · 대소문자는 무시
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
function koCharMatch(qc, tc) {
    if (qc === tc) return true;
    const t = tc.charCodeAt(0) - 0xAC00;
    if (t < 0 || t > 11171) return false;
    if (CHO.includes(qc)) return CHO[Math.floor(t / 588)] === qc;
    const q = qc.charCodeAt(0) - 0xAC00;
    if (q < 0 || q > 11171 || q % 28) return false;   // 받침 없는 글자만: 쓰는 중(디 → 딩)
    return Math.floor(q / 28) === Math.floor(t / 28);
}
// 글자가 그대로 같아야만 맞는지(초성 · 받침 없는 완성 글자가 아니면 그대로 비교)
function exactOnly(c) {
    if (CHO.includes(c)) return false;
    const q = c.charCodeAt(0) - 0xAC00;
    return q < 0 || q > 11171 || q % 28 !== 0;
}
/** 찾을 글을 한 번만 다듬어 둠(같은 글을 여러 번 찾을 때 다시 쓰기) */
export function koPrepare(text) {
    return String(text ?? '').toLowerCase().replace(/\s+/g, '');
}
/** koPrepare 로 다듬은 글끼리 찾기. 모든 글자가 그대로 비교면 includes 한 번 */
export function koMatchPrepared(t, q) {
    if (!q) return true;
    if ([...q].every(exactOnly)) return t.includes(q);
    for (let i = 0; i + q.length <= t.length; i++) {
        let k = 0;
        while (k < q.length && koCharMatch(q[k], t[i + k])) k++;
        if (k === q.length) return true;
    }
    return false;
}
export function koMatch(text, query) {
    return koMatchPrepared(koPrepare(text), koPrepare(query));
}
