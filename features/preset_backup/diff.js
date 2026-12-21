// 프리셋 파일 둘(앞 것 a, 뒤 것 b)에서 바뀐 것을 이름으로 뽑는다: 켜고 끈 프롬프트 토글, 정규식, 태번 헬퍼 스크립트와 내용이 바뀐 것.
// 전에는 '값이 다른 설정: extensions, prompt_order' 한 줄뿐이라, 무엇이 꺼졌는지 알려면 사본 파일을 손으로 견줘야 했음.
// 실리태번 코드를 부르지 않는 계산만 둠(patches/tests/preset-diff.test.mjs 가 그대로 불러 시험).

const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const promptKey = (p) => p?.identifier ?? p?.name;

/** 목록 둘을 키로 짝지어: 켜진 것, 꺼진 것, 내용이 바뀐 것, 없어진 것, 새로 생긴 것의 이름 */
function listChanges(was, now) {
    const a = new Map(was.map(x => [x.key, x])), b = new Map(now.map(x => [x.key, x]));
    const out = { on: [], off: [], edited: [], gone: [], added: [] };
    for (const [k, x] of a) {
        const y = b.get(k);
        if (!y) { out.gone.push(x.name); continue; }
        if (x.on !== y.on) (y.on ? out.on : out.off).push(y.name);
        if (!same(x.body, y.body)) out.edited.push(y.name);
    }
    for (const [k, y] of b) if (!a.has(k)) out.added.push(y.name);
    return out;
}

// 프롬프트 토글: prompt_order 의 캐릭터 줄마다 { identifier, enabled }. 이름은 prompts 에서
function toggles(preset) {
    const names = new Map((preset?.prompts || []).map(p => [p.identifier, p.name || p.identifier]));
    const out = [], seen = new Set();
    for (const row of preset?.prompt_order || []) for (const x of row?.order || []) {
        const key = `${row.character_id}|${x.identifier}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, name: names.get(x.identifier) || x.identifier, on: !!x.enabled, body: null });
    }
    return out;
}
const orderOf = (preset) => (preset?.prompt_order || []).map(row => `${row.character_id}:${(row?.order || []).map(x => x.identifier).join(',')}`);
function regexes(preset) {
    return (preset?.extensions?.regex_scripts || []).map(s => {
        const { disabled, ...body } = s || {};
        return { key: s?.id || s?.scriptName, name: s?.scriptName || '이름 없음', on: !disabled, body };
    });
}
// 태번 헬퍼 스크립트: 폴더 안까지 펴고, 폴더를 켜고 끈 것도 같은 줄에('이름 (폴더)')
function scripts(preset) {
    const out = [];
    const walk = (list) => {
        for (const x of list || []) {
            if (x?.type === 'folder') {
                out.push({ key: `folder:${x.id || x.name}`, name: `${x.name || '이름 없음'} (폴더)`, on: x.enabled !== false, body: null });
                walk(x.scripts);
            } else {
                const { enabled, ...body } = x || {};
                out.push({ key: x?.id || x?.name, name: x?.name || '이름 없음', on: !!enabled, body });
            }
        }
    };
    walk(preset?.extensions?.tavern_helper?.scripts);
    return out;
}

/** a → b 사이에 바뀐 것. 둘 다 풀어 놓은 프리셋 */
export function presetChanges(a, b) {
    const detailed = new Set(['prompts', 'prompt_order', 'extensions']);
    const keys = [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter(k => !detailed.has(k) && !same(a?.[k], b?.[k]));
    const ea = a?.extensions || {}, eb = b?.extensions || {};
    for (const k of new Set([...Object.keys(ea), ...Object.keys(eb)])) {
        if (k !== 'regex_scripts' && k !== 'tavern_helper' && !same(ea[k], eb[k])) keys.push(`extensions.${k}`);
    }
    const pa = (a?.prompts || []).map(p => ({ key: promptKey(p), name: p?.name || p?.identifier || '이름 없음', on: true, body: p }));
    const pb = (b?.prompts || []).map(p => ({ key: promptKey(p), name: p?.name || p?.identifier || '이름 없음', on: true, body: p }));
    const toggle = listChanges(toggles(a), toggles(b));
    return {
        keys,
        prompts: listChanges(pa, pb),
        toggles: toggle,
        // 순서: 넣거나 뺀 것 없이 같은 프롬프트의 차례만 달라졌을 때
        order: !toggle.gone.length && !toggle.added.length && !same(orderOf(a), orderOf(b)),
        regex: listChanges(regexes(a), regexes(b)),
        scripts: listChanges(scripts(a), scripts(b)),
    };
}

const SHOWN = 12;
const names = (list) => (list.length > SHOWN ? `${list.slice(0, SHOWN).join(', ')} 외 ${list.length - SHOWN}개` : list.join(', '));

/**
 * 화면에 보일 글 줄들.
 * mode 'now': 사본(a)과 지금 파일(b)을 견줌, 'saved': 사본(a)과 그 바로 뒤 저장(b)을 견줌
 */
export function changeLines(ch, mode = 'now') {
    const now = mode === 'now';
    const lines = [];
    const add = (list, text) => { if (list.length) lines.push(`${text}: ${names(list)}`); };
    if (ch.keys.length) lines.push(`${now ? '값이 다른 설정' : '값이 바뀐 설정'}: ${ch.keys.join(', ')}`);
    const turned = (kind, c) => {
        add(c.off, now ? `그 뒤 꺼진 ${kind}` : `꺼진 ${kind}`);
        add(c.on, now ? `그 뒤 켜진 ${kind}` : `켜진 ${kind}`);
    };
    const rest = (kind, c) => {
        add(c.edited, now ? `내용이 다른 ${kind}` : `내용이 바뀐 ${kind}`);
        add(c.gone, now ? `사본에만 있는 ${kind}` : `없어진 ${kind}`);
        add(c.added, now ? `지금 파일에만 있는 ${kind}` : `새로 생긴 ${kind}`);
    };
    turned('프롬프트', ch.toggles);
    if (ch.order) lines.push(now ? '프롬프트 순서가 달라요.' : '프롬프트 순서가 바뀌었어요.');
    rest('프롬프트', ch.prompts);
    turned('정규식', ch.regex); rest('정규식', ch.regex);
    turned('태번 헬퍼 스크립트', ch.scripts); rest('태번 헬퍼 스크립트', ch.scripts);
    return lines;
}

// ───────── 글 둘에서 달라진 곳만 ─────────
// 프롬프트 글은 수만 자라, 사본 글과 지금 글을 통째로 나란히 두면 어디가 다른지 찾을 수 없었음.
// 글을 낱말, 띄어쓰기, 문장 부호로 잘라 견줌: 줄바꿈이 없는 긴 한 줄(JSON 한 줄 등)에서도 달라진 낱말만 집어냄
const CONTEXT = 40;     // 달라진 곳 앞뒤로 같이 보여 줄 글자 수
const LONGEST = 600;    // 달라진 글 한 덩어리에서 보여 줄 글자 수
const MAX_EDITS = 1000; // 넣고 뺀 조각이 이보다 많으면 따지지 않고 가운데를 한 덩어리로(거의 다른 글)
const JOIN = 3;         // 달라진 곳 사이에 같은 조각이 이만큼도 없으면 한 덩어리로 합침

const pieces = (text) => String(text ?? '').match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];

// 앞 목록에서 빠진 조각(del), 뒤 목록에 들어온 조각(ins)의 표시. 너무 많이 다르면 null
function edits(a, b) {
    const n = a.length, m = b.length, max = Math.min(MAX_EDITS, n + m), off = max + 1;
    const v = new Int32Array(2 * max + 3), trace = [];
    let found = -1;
    for (let d = 0; d <= max && found < 0; d++) {
        trace.push(v.slice());
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
            let y = x - k;
            while (x < n && y < m && a[x] === b[y]) { x++; y++; }
            v[off + k] = x;
            if (x >= n && y >= m) { found = d; break; }
        }
    }
    if (found < 0) return null;
    const del = new Uint8Array(n), ins = new Uint8Array(m);
    let x = n, y = m;
    for (let d = found; d > 0; d--) {
        const w = trace[d], k = x - y;
        const pk = k === -d || (k !== d && w[off + k - 1] < w[off + k + 1]) ? k + 1 : k - 1;
        const px = w[off + pk], py = px - pk;
        while (x > px && y > py) { x--; y--; }
        if (x === px) ins[--y] = 1; else del[--x] = 1;
    }
    return { del, ins };
}
const clip = (t) => (t.length > LONGEST ? `${t.slice(0, LONGEST)}…` : t);

/**
 * 글 둘에서 달라진 곳들: [{ before, was, now, after }]
 * was: 앞 글에만 있는 글, now: 뒤 글에만 있는 글(한쪽은 빈 글일 수 있음), before/after: 그 앞뒤에 둘 다 있는 글 조금
 */
export function textChanges(textA, textB) {
    const a = pieces(textA), b = pieces(textB);
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head++;
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail);
    if (!x.length && !y.length) return [];
    const e = edits(x, y);
    // 덩어리: a 의 [from, to) 조각이 b 의 [bFrom, bTo) 조각으로
    const spans = [];
    if (!e) spans.push({ from: 0, to: x.length, bFrom: 0, bTo: y.length });
    else {
        let i = 0, j = 0, open = null, same = 0;
        while (i < x.length || j < y.length) {
            const d = i < x.length && e.del[i], n = j < y.length && e.ins[j];
            if (!d && !n) { i++; j++; same++; if (same >= JOIN) open = null; continue; }
            if (!open) { open = { from: i, to: i, bFrom: j, bTo: j }; spans.push(open); }
            same = 0;
            if (d) i++; else j++;
            open.to = i; open.bTo = j;
        }
    }
    const around = (from, to) => {
        let before = '', after = '';
        for (let i = head + from - 1; i >= 0 && before.length < CONTEXT; i--) before = a[i] + before;
        for (let i = head + to; i < a.length && after.length < CONTEXT; i++) after += a[i];
        return [before.slice(-CONTEXT), after.slice(0, CONTEXT)];
    };
    return spans.map(sp => {
        const [before, after] = around(sp.from, sp.to);
        return { before, was: clip(x.slice(sp.from, sp.to).join('')), now: clip(y.slice(sp.bFrom, sp.bTo).join('')), after };
    });
}

// ───────── 글이 설정 묶음(JSON)일 때: 달라진 값만 이름으로 ─────────
// 스크립트 설정을 통째로 담은 프롬프트는 글이 JSON 한 줄이라, 달라진 곳 앞뒤 글을 보여 줘도 읽을 수 없었음
const VALUE = 80;   // 값 하나에서 보여 줄 글자 수
const valueText = (v) => {
    if (v === undefined) return '없음';
    const t = typeof v === 'string' ? v : JSON.stringify(v);
    return t.length > VALUE ? `${t.slice(0, VALUE)}…` : t;
};
const isBag = (v) => !!v && typeof v === 'object';
function walkJson(a, b, path, out) {
    if (isBag(a) && isBag(b) && Array.isArray(a) === Array.isArray(b)) {
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walkJson(a[k], b[k], [...path, k], out);
        return;
    }
    if (!same(a, b)) out.push({ path, was: valueText(a), now: valueText(b) });
}
/** 글 둘이 다 JSON 묶음이면 달라진 값들: [{ path: [이름…], was, now }]. 아니면 null */
export function jsonChanges(textA, textB) {
    let a, b;
    try { a = JSON.parse(textA); b = JSON.parse(textB); } catch { return null; }
    if (!isBag(a) || !isBag(b)) return null;
    const out = [];
    walkJson(a, b, [], out);
    return out;
}
