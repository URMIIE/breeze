// 기능이 다른 확장과 겹쳐 쉬거나 물러날 때 한 번만 알리는 공용 꼴.
// 전에는 기능마다 resting 변수, restSame 함수, 같은 되돌림 안내 글을 따로 들고 있었음(14곳에 같은 꼴).
import { isOther } from './who.js';

/** 'same'(쉬는 중)에 back 을 안 주면 쓰는 글 */
export const BACK_AFTER_RELOAD = '그쪽을 끄고 새로고침하면 breeze가 다시 맡아요.';

/**
 * apiOf(): 지금 기능 api(없으면 알리지 않고 쉬기만).
 * 돌려주는 것:
 *   on: 쉬는 중인지
 *   rest(state, info): 처음 한 번만 api.rest(state, info). 'same' 에 back 이 없으면 BACK_AFTER_RELOAD. 쉬었으면 true
 *   restIfOther(state, info): info.who 가 다른 확장, 테마일 때만 rest(실리태번 자체, 실리태번 안 확장, breeze 는 아님)
 *   reset(): 끌 때(stop) 다시 맡을 수 있게
 */
export function restOnce(apiOf) {
    let on = false;
    const rest = (state, info = {}) => {
        if (on) return false;
        on = true;
        apiOf()?.rest(state, state === 'same' && info.back === undefined ? { ...info, back: BACK_AFTER_RELOAD } : info);
        return true;
    };
    return {
        get on() { return on; },
        rest,
        restIfOther: (state, info = {}) => (isOther(info.who) ? rest(state, info) : false),
        reset() { on = false; },
    };
}
