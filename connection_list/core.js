// 연결 프로필 목록 계산(브라우저 밖에서도 시험할 수 있게 실리태번을 부르지 않음).
// 저장값 order: [{ p: 프로필 id } | { s: 구분선 id, label }]. 사용자가 끌어 정한 순서와 직접 넣은 구분선.

/** 저장된 순서에 지금 있는 프로필을 맞춘다: 없어진 프로필은 빼고, 순서에 없는 새 프로필은 맨 아래에(이름순). 바뀌었으면 changed */
export function mergeOrder(order, profiles) {
    const ids = new Set(profiles.map(p => p.id));
    const seen = new Set();
    const out = [];
    for (const e of Array.isArray(order) ? order : []) {
        if (e && typeof e.s === 'string') out.push({ s: e.s, label: String(e.label ?? '') });
        else if (e && ids.has(e.p) && !seen.has(e.p)) { out.push({ p: e.p }); seen.add(e.p); }
    }
    const fresh = profiles.filter(p => !seen.has(p.id)).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    for (const p of fresh) out.push({ p: p.id });
    const changed = JSON.stringify(out) !== JSON.stringify(Array.isArray(order) ? order : []);
    return { order: out, changed };
}

export const keyOf = (e) => (e.s ? `s:${e.s}` : `p:${e.p}`);

/** from 을 to 의 앞이나 뒤로 옮긴 새 배열. 못 찾으면 그대로 */
export function moveEntry(order, fromKey, toKey, where) {
    const from = order.findIndex(e => keyOf(e) === fromKey);
    if (from < 0 || fromKey === toKey) return order;
    const out = order.slice();
    const [item] = out.splice(from, 1);
    let to = out.findIndex(e => keyOf(e) === toKey);
    if (to < 0) return order;
    if (where === 'after') to += 1;
    out.splice(to, 0, item);
    return out;
}

/** 새 구분선 id(같은 밀리초에 여럿이어도 겹치지 않게) */
export function newSepId(order, now = Date.now()) {
    let id = `sep${now.toString(36)}`;
    for (let i = 1; order.some(e => e.s === id); i++) id = `sep${now.toString(36)}-${i}`;
    return id;
}
