// 실리태번이나 브라우저의 함수(window.fetch, toastr.info, 정규식 엔진 함수 등)를 감싸고 되돌리는 한 가지 꼴.
// 우리 뒤에 다른 확장이 또 감쌌으면, 되돌릴 때 그쪽 것까지 뜯어내지 않게 우리가 맨 바깥일 때만 원래 것으로 돌린다.
// 맨 바깥이 아니면 감싼 것은 남겨 두고, 감싼 함수 쪽에서 active() 가 거짓이면 원래 것만 부르게 짠다.
// 남겨 둔 겹은 위 겹이 빠질 때 같이 걷는다(아래 swapIn). 전에는 breeze 감시 둘이 겹치면(잠깐 거는 감시를 두 번 이어 걸 때 등)
// 뒤 겹이 빠지면서 앞 겹을 다시 세워, 꺼진 앞 겹이 새로고침 전까지 남았음.
import { deepStack } from './core_caller.js';

// breeze 가 끼운 값 → { below: 그 아래 값, on: 아직 켜졌는지 }
const layers = new WeakMap();
// 맨 위가 꺼진 breeze 겹이면 걷어 냄(그 아래도 꺼진 breeze 겹이면 계속)
function unwind(obj, key) {
    for (let l = layers.get(obj[key]); l && !l.on; l = layers.get(obj[key])) obj[key] = l.below;
}

/**
 * obj[key] 자리에 value 를 끼운다(함수든 Proxy 든). 되돌리기는 맨 바깥일 때만, 아니면 꺼 두고 위 겹이 빠질 때 같이 걷힘.
 * @returns {{ below: any, active: () => boolean, covered: () => boolean, restore: () => boolean }}
 */
export function swapIn(obj, key, value) {
    const layer = { below: obj[key], on: true };
    if ((typeof value === 'function' || (value && typeof value === 'object'))) layers.set(value, layer);
    obj[key] = value;
    return {
        below: layer.below,
        active: () => layer.on,
        covered: () => obj[key] !== value,
        restore() {
            layer.on = false;
            if (obj[key] !== value) return false;
            obj[key] = layer.below;
            unwind(obj, key);
            return true;
        },
    };
}

/**
 * obj[key] 를 make(original) 이 돌려준 함수로 바꾼다.
 * @param {object} obj
 * @param {string} key
 * @param {(original: Function) => Function} make
 * @returns {{ original: Function, active: () => boolean, unwrap: () => boolean, covered: () => boolean, top: () => any, nextCall: () => Promise<string>, onEnter: (f: Function) => Function }}
 *   unwrap(): 원래 것으로 되돌렸으면 true, 다른 쪽이 위에 감싸 있어 못 되돌렸으면 false(그때도 active() 는 거짓이 된다)
 *   covered(): 우리 위에 다른 쪽이 또 씌웠는지(비교 한 번). top(): 지금 맨 위 함수
 *   nextCall(): 우리 함수가 다음에 불릴 때의 호출 기록(위 겹이 누구인지 볼 때, lib/who.js outerOf). 기다리는 쪽이 없으면 부를 때 비용 없음
 *   onEnter(f): 우리 함수가 불릴 때마다 f(인자 목록)(자리 장부 route 가 표를 둠). 떼는 함수를 돌려줌
 */
export function wrapMethod(obj, key, make) {
    const original = obj[key];
    const inner = make(original);
    let waiting = [];
    const entered = [];
    const mine = function (...args) {
        if (waiting.length) { const stack = deepStack(), list = waiting; waiting = []; for (const r of list) r(stack); }
        for (const f of entered) { try { f(args); } catch { /* 지켜보는 쪽 오류로 부르기를 막지 않음 */ } }
        return inner.apply(this, args);
    };
    const slot = swapIn(obj, key, mine);
    return {
        original,
        active: slot.active,
        covered: slot.covered,
        top: () => obj[key],
        nextCall: () => new Promise(r => waiting.push(r)),
        onEnter(f) { entered.push(f); return () => { const i = entered.indexOf(f); if (i >= 0) entered.splice(i, 1); }; },
        unwrap: () => slot.restore(),
    };
}
