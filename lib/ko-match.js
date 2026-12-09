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
// 두벌식 자판은 자음만 이어 치면 ㄹ+ㅁ 을 ㄻ 한 글자로 합침 → 두 초성으로 나눠 맞춤(2026-12-09 사용자 '초성검색 왜안돼')
const SPLIT = { 'ㄳ': 'ㄱㅅ', 'ㄵ': 'ㄴㅈ', 'ㄶ': 'ㄴㅎ', 'ㄺ': 'ㄹㄱ', 'ㄻ': 'ㄹㅁ', 'ㄼ': 'ㄹㅂ', 'ㄽ': 'ㄹㅅ', 'ㄾ': 'ㄹㅌ', 'ㄿ': 'ㄹㅍ', 'ㅀ': 'ㄹㅎ', 'ㅄ': 'ㅂㅅ' };
/** 찾을 글을 한 번만 다듬어 둠(같은 글을 여러 번 찾을 때 다시 쓰기) */
export function koPrepare(text) {
    return String(text ?? '').toLowerCase().replace(/\s+/g, '').replace(/[ㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ]/g, c => SPLIT[c]);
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
// 목록 이름 찾기: 이름 다듬기(koPrepare)는 항목마다 한 번만 해 두고, 글자를 칠 때마다 목록 전체를 다시 다듬지 않는다.
// 실리태번 태그처럼 우리 것이 아닌 객체도 있어 항목에 칸을 더하지 않고 따로 둔다(이름이 바뀌면 다시 다듬음)
const preparedNames = new WeakMap();
/** item.name 이 q(koPrepare 로 다듬은 글)에 맞는지 */
export function koNameHit(item, q) {
    const name = item.name ?? '';
    let cached = preparedNames.get(item);
    if (!cached || cached.name !== name) preparedNames.set(item, cached = { name, text: koPrepare(name) });
    return koMatchPrepared(cached.text, q);
}
