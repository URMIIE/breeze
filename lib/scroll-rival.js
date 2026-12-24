// 채팅 칸을 한 자리에 붙잡는 동안(edit_scroll_hold, reply_jump_start) 다른 확장이 그 칸의 scrollTop 을 쓰는지 보는 공용 형식.
// 우리가 지키는 자리로 두 번 옮기면 같은 일(onSame), 다른 자리로 두 번 넘게 옮기면 되돌림 싸움(onClash). 판정은 한 번만.
// 두 기능에 같은 형식이 따로 있어, 한쪽에서 고친 것(아래 NUDGE)이 다른 쪽엔 빠져 있었음.
import { fromWrite, isOther } from './who.js';

// 이보다 적게 옮기는 남의 쓰기는 같은 일도 다툼도 아닌 제자리 맞추기(위 칸 높이가 바뀐 만큼 다시 맞추는 것, 잰 값 0, 22px).
// 이것을 같은 일로 봐서 쉬어 버리면, 그 뒤 맨 아래로 내려도 되돌리지 않았음(번역을 누르면 맨 아래로 갔음)
export const NUDGE = 100;

/**
 * el 의 scrollTop 쓰기를 ms 동안 봄.
 *   spot(): 우리가 지키는 자리(scrollTop 값). undefined 면 이 쓰기는 보지 않음(붙잡기가 끝났거나 쉬는 중)
 *   aim(value, spot): 그 쓰기가 옮기려는 scrollTop. undefined 면 보지 않음, NaN 이면 다른 자리로 침
 *   close(v, spot): 같은 자리로 볼지
 * 돌려주는 것: { stop() }
 */
export function watchScrollRival(el, { ms, spot, aim = (value) => value, close, onSame, onClash }) {
    let fights = 0, sames = 0, done = false;
    return fromWrite(el, 'scrollTop', { ms, onWrite: ({ value, who, was, max }) => {
        if (done || !isOther(who)) return;
        const want = spot();
        if (want === undefined) return;
        const v = aim(value, want);
        if (v === undefined) return;
        // 쓴 값이 아니라 화면이 실제로 움직일 거리로 봄. 맨 아래에서 scrollTop = scrollHeight 를 쓰면 0px 움직이는데,
        // 값끼리 빼면 화면 높이만큼 옮긴 것으로 보여 다툼으로 세고 쉬었음(8000 지켜보기 기록 2026-12-23 20:08:57)
        const land = Number.isFinite(max) ? Math.min(Math.max(0, v), max) : v;
        if (typeof was === 'number' && Math.abs(land - was) < NUDGE) return;
        // 우리 자리로 한 번 옮긴 것은 같은 일로 보지 않음(무엇을 끼우고 끼우기 전 자리로 한 번 되돌리는 확장을 같은 기능으로 알렸음)
        if (Number.isFinite(v) && close(v, want)) { if (++sames > 1) { done = true; onSame(who); } }
        else if (++fights > 2) { done = true; onClash(who); }
    } });
}
