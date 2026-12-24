// 설정 합치기: 실리태번은 설정을 통째로 저장해서 옛 설정을 든 다른 탭이 저장하면 여기서 바꾼 값이 사라짐.
// lib/settings-store.js 가 설정 파일(breeze-settings.json)에 쓸 때 그사이 다른 탭이 쓴 것과 합치는 데 씀. 실리태번 없이 돌아서 자동 시험(patches/tests)이 바로 부름.
export const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** 목록의 줄을 가리키는 값: 글 목록은 글, 줄이 모두 id 를 가진 목록은 id. 그 밖이거나 겹치는 줄이 있으면 null(줄을 짝지을 수 없어 통째로 견준다) */
function keysOf(list) {
    const keys = list.map(x => (typeof x === 'string' ? x : isObj(x) && (typeof x.id === 'string' || typeof x.id === 'number') ? x.id : null));
    return keys.includes(null) || new Set(keys).size !== keys.length ? null : keys;
}
/** 두 차례를 합친다: first 의 차례에, second 에만 있는 줄을 그 앞줄 뒤로 끼운다(양쪽이 같은 자리에 더한 줄은 first 의 것이 먼저) */
function mergeOrder(first, second) {
    const out = [...first], had = new Set(first), known = new Set(second);
    second.forEach((key, i) => {
        if (had.has(key)) return;
        let at = i ? out.indexOf(second[i - 1]) + 1 : 0;
        while (at < out.length && !known.has(out[at])) at++;
        out.splice(at, 0, key);
    });
    return out;
}
/** 양쪽이 같은 목록을 바꿨을 때: 한쪽에서 더한 줄은 넣고 뺀 줄은 뺀다. 줄 안의 값은 merge3. 차례는 저쪽만 바꿨을 때만 저쪽 것, 그 밖에는 이 탭 것 */
function mergeList(base, local, remote) {
    const [was, mine, theirs] = [base, local, remote].map(keysOf);
    if (!was || !mine || !theirs) return local;
    const [b, l, r] = [[was, base], [mine, local], [theirs, remote]].map(([keys, list]) => new Map(keys.map((key, i) => [key, list[i]])));
    const moved = (keys, rows) => !same(was.filter(key => rows.has(key)), keys.filter(key => b.has(key)));
    const order = moved(theirs, r) && !moved(mine, l) ? mergeOrder(theirs, mine) : mergeOrder(mine, theirs);
    return order.map(key => merge3(b.get(key), l.get(key), r.get(key))).filter(row => row !== undefined);
}
export function merge3(base, local, remote) {
    if (same(local, remote) || same(remote, base)) return local;
    if (same(local, base)) return remote;
    if (Array.isArray(local) && Array.isArray(remote)) return mergeList(Array.isArray(base) ? base : [], local, remote);
    if (!isObj(local) || !isObj(remote)) return local;   // 둘 다 바꿨으면 이 탭 것
    const out = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
        const v = merge3(isObj(base) ? base[k] : undefined, local[k], remote[k]);
        if (v !== undefined) out[k] = v;
    }
    return out;
}
/** 목록을 next 로 바꾸되, id 가 같은 줄은 쓰던 객체를 그대로 두고 안만 고친다(열려 있는 설정 화면이 그 줄 객체를 붙들고 있다) */
function rowsInPlace(rows, next) {
    if (!keysOf(rows) || !keysOf(next)) return clone(next);
    const held = new Map(rows.filter(isObj).map(row => [row.id, row]));
    return next.map(row => {
        const old = isObj(row) ? held.get(row.id) : null;
        if (!old) return clone(row);
        applyInPlace(old, row);
        return old;
    });
}
// 기능들이 설정 객체(options[id])를 붙들고 쓰므로 객체를 갈아 끼우지 않고 안을 고침
export function applyInPlace(target, next) {
    for (const k of Object.keys(target)) if (!(k in next)) delete target[k];
    for (const [k, v] of Object.entries(next)) {
        if (isObj(target[k]) && isObj(v)) applyInPlace(target[k], v);
        else if (Array.isArray(target[k]) && Array.isArray(v)) target[k] = rowsInPlace(target[k], v);
        else target[k] = clone(v);
    }
}
