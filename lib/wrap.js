// 실리태번이나 브라우저의 함수(window.fetch, toastr.info, 정규식 엔진 함수 등)를 감싸고 되돌리는 한 가지 꼴.
// 우리 뒤에 다른 확장이 또 감쌌으면, 되돌릴 때 그쪽 것까지 뜯어내지 않게 우리가 맨 바깥일 때만 원래 것으로 돌린다.
// 맨 바깥이 아니면 감싼 것은 남겨 두고, 감싼 함수 쪽에서 active() 가 거짓이면 원래 것만 부르게 짠다.

/**
 * obj[key] 를 make(original) 이 돌려준 함수로 바꾼다.
 * @param {object} obj
 * @param {string} key
 * @param {(original: Function) => Function} make
 * @returns {{ original: Function, active: () => boolean, unwrap: () => boolean }}
 *   unwrap(): 원래 것으로 되돌렸으면 true, 다른 쪽이 위에 감싸 있어 못 되돌렸으면 false(그때도 active() 는 거짓이 된다)
 */
export function wrapMethod(obj, key, make) {
    const original = obj[key];
    let on = true;
    const mine = make(original);
    obj[key] = mine;
    return {
        original,
        active: () => on,
        unwrap() {
            on = false;
            if (obj[key] !== mine) return false;
            obj[key] = original;
            return true;
        },
    };
}
