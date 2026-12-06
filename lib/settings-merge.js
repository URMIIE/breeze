// 설정 합치기: 실리태번은 설정을 통째로 저장해서 옛 설정을 든 다른 탭이 저장하면 여기서 바꾼 값이 사라짐.
// index.js 가 설정 파일(breeze-settings.json)에 쓸 때 그사이 다른 탭이 쓴 것과 합치는 데 씀. 실리태번 없이 돌아서 자동 시험(patches/tests)이 바로 부름.
export const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
export function merge3(base, local, remote) {
    if (same(local, remote) || same(remote, base)) return local;
    if (same(local, base)) return remote;
    if (!isObj(local) || !isObj(remote)) return local;   // 둘 다 바꿨으면 이 탭 것
    const out = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
        const v = merge3(isObj(base) ? base[k] : undefined, local[k], remote[k]);
        if (v !== undefined) out[k] = v;
    }
    return out;
}
// 기능들이 설정 객체(options[id])를 붙들고 쓰므로 객체를 갈아 끼우지 않고 안을 고침
export function applyInPlace(target, next) {
    for (const k of Object.keys(target)) if (!(k in next)) delete target[k];
    for (const [k, v] of Object.entries(next)) {
        if (isObj(target[k]) && isObj(v)) applyInPlace(target[k], v);
        else target[k] = clone(v);
    }
}
