// 메시지별 정규식 유지: 답마다 그 답을 실제로 그린 꾸밈 정규식을 알아내고(looksOf), 그릴 때 그 꾸밈을 먼저 가져가게 하기(withLooks).
import { AI_OUTPUT, messageAt } from './common.js';
import { shownOn, mayMatch, rangesOf, overlaps } from './loose-chunks.js';

// 같은 태그를 다른 모양으로 그리는 꾸밈 정규식(선택지 · 요약 · 머리줄 모양 여러 개)은 둘 다 켜면 앞 순서 것이 모든 답을 가져가고,
// 하나만 켜면 다른 모양으로 받은 예전 답까지 바뀐다. → 답을 받을 때 실제로 그 답을 그린 꾸밈을 적어 두고(extra.regex_looks),
// 그 답을 그릴 때는 적어 둔 꾸밈을 (지금 꺼져 있어도) 다른 꾸밈보다 앞에 둬 먼저 가져가게 한다. 기록 없는 예전 답은 그대로.
export const LOOKS_KEY = 'regex_looks';
export function isLook(s) {
    return !!s?.id && s.markdownOnly && !s.promptOnly && Array.isArray(s.placement) && s.placement.includes(AI_OUTPUT) && String(s.replaceString ?? '').trim() !== '';
}
/** 이 글을 실제로 그리는 꾸밈들(켜진 것, 앞 순서가 먼저 가져감) */
export function looksOf(text, scripts, depth) {
    const out = [], taken = [];
    let lower = null;
    const low = () => (lower ??= text.toLowerCase());
    for (const s of scripts || []) {
        if (!isLook(s) || !shownOn(s, depth) || !mayMatch(s, text, low)) continue;
        const ranges = rangesOf(s, text).filter(r => !overlaps(r, taken));
        if (!ranges.length) continue;
        out.push(s.id);
        taken.push(...ranges);
    }
    return out;
}
/** 적어 둔 꾸밈을 켜서 제자리에 두고, 그보다 앞에 있던 다른 꾸밈은 마지막 적어 둔 꾸밈 뒤로 미룬 목록, 바꿀 게 없으면 null.
 *  적어 둔 꾸밈을 통째로 앞당기면 그 앞의 지우기 정규식(생각 칸 지우기 등)보다 먼저 돌아,
 *  지워질 글 안의 같은 표시부터 잡아 칸이 부서졌음 — 지우기 순서는 그대로 두고 꾸밈끼리만 순서를 바꿈. */
export function withLooks(i, list) {
    const ids = i === null || i === undefined ? null : messageAt(i)?.extra?.[LOOKS_KEY];
    if (!Array.isArray(ids) || !ids.length || !Array.isArray(list)) return null;
    const want = new Set(ids);
    let last = -1;
    list.forEach((s, idx) => { if (want.has(s?.id)) last = idx; });
    if (last < 0) return null;
    const out = [], moved = [];
    list.forEach((s, idx) => {
        if (want.has(s?.id)) out.push(s.disabled ? { ...s, disabled: false } : s);
        else if (idx < last && isLook(s)) moved.push(s);
        else out.push(s);
        if (idx === last) out.push(...moved);
    });
    return out;
}
