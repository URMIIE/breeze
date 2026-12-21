// 프리셋 폴더: 화면 없는 계산(이름별 폴더, 버전 견주기, 지난 버전 접기, 폴더 나무, 프롬 정리함 자료 바꾸기).
// DOM 과 실리태번을 부르지 않는다(patches/tests/preset-folders.test.mjs 가 node 로 바로 부른다).

export const nfc = (s) => String(s ?? '').normalize('NFC');
/** 같은 이름 판정용: 조합형과 대소문자, 앞뒤 빈칸 무시 */
export const sameKey = (s) => nfc(s).toLowerCase().replace(/\s+/g, ' ').trim();

// 이름별 폴더를 지을 때 폴더 이름으로 쓰지 않는 흔한 낱말: 버전, 언어, 모델 이름, '프리셋' 같은 말.
// 특정 프리셋 이름은 넣지 않는다(받는 사람 누구에게나 맞게)
const COMMON = new Set([
    'v', 'ver', 'version', 'beta', 'alpha', 'final', 'release', 'test', 'fix', 'fixed', 'new', 'old', 'copy', 'edit', 'edited', 'mod',
    'eng', 'en', 'kr', 'ko', 'kor', 'jp', 'ja', 'cn', 'zh', 'fr', 'translated', 'translate', 'multilang',
    'preset', 'presets', 'prompt', 'prompts', 'st', 'sillytavern', 'complete', 'edition', 'official', 'the', 'and', 'for', 'of',
    'it', 'is', 'my', 'you', 'me', 'to', 'in', 'on', 'at', 'by', 'with', 'not', 'no', 'or', 'an',
    'argon', 'carbon', 'neon',
    'gemini', 'claude', 'deepseek', 'glm', 'gpt', 'grok', 'kimi', 'mistral', 'llama', 'qwen', 'opus', 'sonnet', 'haiku', 'flash', 'pro',
    '프리셋', '프롬프트', '프롬', '한글', '한국어', '번역', '번역본', '공유용', '수정', '수정본', '토글', '범용', '베타', '최종', '버전', '판',
    '预设', '正式版', '版', '更新', '本体', '修复', '测试', '汉化',
]);
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[‍︎️⃣]/gu;

const useful = (w) => !COMMON.has(w) && (w.length > 1 || /[ㄱ-ㆎ가-힣一-鿿]/u.test(w));

// ───────── 버전 견주기 ─────────
// 이름 속 숫자 덩어리(6.82, 1.1.12)를 차례로 견준다. 처음 달라지는 덩어리가 둘 다 'a.b' 두 칸이고 a 가 같으면 b 는 소수로 본다
// (레모나 v6.9 가 v6.82 보다 새 버전). 세 칸 이상(1.1.12)은 칸마다 정수.
const numbers = (name) => nfc(name).normalize('NFKC').match(/\d+(?:\.\d+)*/g) || [];
function compareChunk(a, b) {
    const pa = a.split('.'), pb = b.split('.');
    if (pa.length === 2 && pb.length === 2 && pa[0] === pb[0]) return Number(`0.${pa[1]}`) - Number(`0.${pb[1]}`);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (Number(pa[i]) || 0) - (Number(pb[i]) || 0);
        if (d) return d;
    }
    return 0;
}
/** 새 버전이 앞으로 오는 정렬 함수 */
export function newerFirst(a, b) {
    const na = numbers(a), nb = numbers(b);
    for (let i = 0; i < Math.min(na.length, nb.length); i++) {
        const d = compareChunk(nb[i], na[i]);
        if (d) return d;
    }
    if (na.length !== nb.length) return nb.length - na.length;
    return nfc(a).localeCompare(nfc(b), undefined, { numeric: true });
}

/** 같은 계열 키: 버전 숫자, 'v', 끝의 '(1)' 같은 복사 표시를 뗀 이름. 계열이 같으면 지난 버전 접기에서 하나로 묶는다 */
export function familyKey(name) {
    return nfc(name).normalize('NFKC').toLowerCase()
        .replace(EMOJI, ' ')
        .replace(/\(\d+\)\s*$/, ' ')
        .replace(/\b(?:ver\.?|v)(?=\s*\d)/g, ' ')
        .replace(/\d+(?:\.\d+)*/g, ' ')
        .replace(/[^\p{L}]+/gu, ' ')
        .trim();
}

// ───────── 이름별 폴더 ─────────
const MAX_GRAM = 4;
/** 이름 속 쓸 만한 낱말들: { w: 쓰인 형식, k: 키(소문자) }. '@만든이' 표시는 뺀다(시리즈가 아니라 만든 사람이라) */
function tokens(name) {
    const plain = nfc(name).normalize('NFKC').replace(EMOJI, ' ').replace(/@\S+/g, ' ');
    return (plain.match(/\p{L}+/gu) || []).map(w => ({ w, k: w.toLowerCase() })).filter(t => useful(t.k));
}
const keyOf = (t, i, L) => t.slice(i, i + L).map(x => x.k).join(' ');
const hasRun = (t, run) => (` ${t.map(x => x.k).join(' ')} `).includes(` ${run} `);
/**
 * 이름만으로 폴더를 짓는다(시리즈 기준).
 * 1) 이름마다 붙은 낱말 묶음(연속 1~4개) 가운데 다른 이름에도 가장 많이 나오는 것을 고르고, 같으면 긴 것.
 * 2) 혼자 남은 이름은, 고른 묶음이 어떤 폴더 항목의 60% 넘게에 들어 있으면 그 폴더로(Frankenstein 3.6 → Freaky Frankenstein).
 * 3) 폴더 이름은 모든 항목에 함께 있는 가장 긴 연속 낱말 묶음, 낱말마다 가장 많이 쓰인 형식으로(RE Celia, DEUS EX MACHINA).
 * 두 개 이상 모인 것만 폴더, 나머지는 폴더 밖. 돌려주는 것: { groups: [{ key, label, items }], loose: [names] }
 */
export function autoGroups(names) {
    const tk = new Map(names.map(n => [n, tokens(n)]));
    const df = new Map();
    for (const t of tk.values()) {
        const seen = new Set();
        for (let i = 0; i < t.length; i++) for (let L = 1; L <= MAX_GRAM && i + L <= t.length; L++) seen.add(keyOf(t, i, L));
        for (const k of seen) df.set(k, (df.get(k) || 0) + 1);
    }
    const byKey = new Map();
    const loose = [];
    for (const [n, t] of tk) {
        let best = null;
        for (let i = 0; i < t.length; i++) for (let L = 1; L <= MAX_GRAM && i + L <= t.length; L++) {
            const k = keyOf(t, i, L), c = df.get(k);
            if (c < 2) continue;
            if (!best || c > best.c || (c === best.c && L > best.L)) best = { k, c, L };
        }
        if (!best) { loose.push(n); continue; }
        if (!byKey.has(best.k)) byKey.set(best.k, []);
        byKey.get(best.k).push(n);
    }
    for (const [k, items] of [...byKey]) {
        if (items.length !== 1) continue;
        let home = null;
        for (const [k2, it2] of byKey) {
            if (k2 === k || it2.length < 2) continue;
            const share = it2.filter(n => hasRun(tk.get(n), k)).length / it2.length;
            if (share > 0.6 && (!home || share > home.share)) home = { k2, share };
        }
        if (home) { byKey.get(home.k2).push(items[0]); byKey.delete(k); }
    }
    const casing = new Map();
    for (const t of tk.values()) for (const x of t) {
        const m = casing.get(x.k) || new Map();
        m.set(x.w, (m.get(x.w) || 0) + 1);
        casing.set(x.k, m);
    }
    const pretty = (k) => [...(casing.get(k) || new Map([[k, 1]]))].sort((a, b) => b[1] - a[1])[0][0];
    const groups = [];
    for (const [key, items] of byKey) {
        if (items.length < 2) { loose.push(...items); continue; }
        groups.push({ key, label: labelOf(key, items, tk, pretty), items: items.slice().sort(newerFirst) });
    }
    groups.sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label));
    return { groups, loose: loose.sort((a, b) => nfc(a).localeCompare(nfc(b))) };
}
// 폴더 이름: 모든 항목에 함께 있는 가장 긴 연속 낱말 묶음. 없으면 고른 묶음
function labelOf(key, items, tk, pretty) {
    const t0 = tk.get(items[0]);
    let best = key.split(' '), len = 0;
    for (let i = 0; i < t0.length; i++) for (let L = 1; i + L <= t0.length; L++) {
        const run = keyOf(t0, i, L);
        if (L > len && items.every(n => hasRun(tk.get(n), run))) { len = L; best = run.split(' '); }
    }
    const words = best.map(pretty);
    const first = scriptOf(words[0]);   // 이름은 한 가지 글자로: 맨 앞 낱말과 같은 글자 종류가 이어지는 데까지만
    const end = words.findIndex(w => scriptOf(w) !== first);
    return (end < 0 ? words : words.slice(0, end)).join(' ');
}
/** 낱말의 글자 종류. 한자와 가나는 한 종류로 본다(일본어 이름이 한자, 가나를 섞어 쓰므로) */
function scriptOf(w) {
    if (/\p{Script=Hangul}/u.test(w)) return 'ko';
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(w)) return 'cjk';
    if (/\p{Script=Latin}/u.test(w)) return 'latin';
    return 'other';
}

/** 이름별 보기: 자동 폴더에 사용자가 끌어 넣은 예외(fixed: 이름 → 키, '' 은 폴더 밖), 폴더 순서(order), 폴더 안 순서(itemOrder), 바꾼 이름(labels)을 입힌다 */
export function nameView(names, { fixed = {}, order = [], itemOrder = {}, labels = {} } = {}) {
    const { groups, loose } = autoGroups(names);
    const byKey = new Map(groups.map(g => [g.key, { ...g, items: g.items.slice() }]));
    let out = loose.slice();
    const present = new Set(names);
    for (const [name, key] of Object.entries(fixed)) {
        if (!present.has(name)) continue;
        for (const g of byKey.values()) g.items = g.items.filter(n => n !== name);
        out = out.filter(n => n !== name);
        if (key && !byKey.has(key)) byKey.set(key, { key, label: key, items: [] });
        if (key) byKey.get(key).items.push(name);
        else out.push(name);
    }
    for (const g of byKey.values()) {
        g.items = applyOrder(g.items, itemOrder[g.key]);
        if (labels[g.key]) g.label = labels[g.key];
    }
    const list = [...byKey.values()].filter(g => g.items.length);
    const at = new Map(order.map((k, i) => [k, i]));
    list.sort((a, b) => (at.has(a.key) ? at.get(a.key) : 1e6) - (at.has(b.key) ? at.get(b.key) : 1e6));
    return { groups: list, loose: out };
}
/**
 * 이름별 폴더 순서 기록(nameItems: 키 → 이름 목록)에서 지금 그 폴더에 없는 이름을 뺀다. 그 자리에서 고치고, 바뀌었으면 true.
 * 휴지통에 간 것처럼 지금 없는 프리셋은 되살렸을 때를 위해 자리를 남겨 둔다
 */
export function pruneNameItems(nameItems, names, fixed = {}) {
    if (!names.length) return false;
    const present = new Set(names);
    const member = new Map(nameView(names, { fixed }).groups.map(g => [g.key, new Set(g.items)]));
    let changed = false;
    for (const [key, list] of Object.entries(nameItems)) {
        const keep = Array.isArray(list) ? list.filter(n => !present.has(n) || member.get(key)?.has(n)) : [];
        if (Array.isArray(list) && keep.length === list.length) continue;
        changed = true;
        if (keep.length) nameItems[key] = keep; else delete nameItems[key];
    }
    return changed;
}
/** 저장해 둔 순서대로, 거기 없는 것은 원래 차례로 뒤에 */
export function applyOrder(items, saved) {
    if (!Array.isArray(saved) || !saved.length) return items;
    const at = new Map(saved.map((n, i) => [n, i]));
    return items.slice().sort((a, b) => (at.has(a) ? at.get(a) : 1e6 + items.indexOf(a)) - (at.has(b) ? at.get(b) : 1e6 + items.indexOf(b)));
}


// ───────── 폴더 색 ─────────
/** 폴더 색(파스텔, 회색 기운이 돌지 않게 조금 진하게): OKLCH 밝기 0.65, 채도 0.115 로 고르게 맞춘 14색. 즐겨찾기 금색은 넣지 않음 */
export const FOLDER_COLORS = ['#cc726b', '#c6794a', '#b78532', '#9d9132', '#7b9c4c', '#50a36e', '#15a691', '#00a3b0', '#309bc8', '#5f91d4', '#8586d3', '#a27bc5', '#b973ad', '#c7708d'];
/** 예전 색표(같은 자리끼리 짝): 기억해 둔 자동 색과 직접 고른 색을 지금 색표의 같은 자리 색으로 옮길 때 씀 */
const OLD_COLORS = [['#daa39e', '#daa88f', '#cca682', '#c2ae78', '#adaf7d', '#9eb886', '#90bb99', '#7db9a9', '#74b8b8', '#85b7d5', '#a9b2e0', '#b8aad9', '#c4a7d1', '#d4a2b9'], ['#e29c96', '#e4a585', '#d7a677', '#cdb36d', '#b4b676', '#9ebf7f', '#8ac195', '#74c2ad', '#6ac2c2', '#7abae0', '#a1ade8', '#b5a3e0', '#c6a1d7', '#db9bb9']];
/** 예전 색표의 색이면 지금 색표의 같은 자리 색, 아니면 그대로 */
export function currentColor(c) {
    for (const old of OLD_COLORS) { const k = old.indexOf(c); if (k >= 0) return FOLDER_COLORS[k]; }
    return c;
}
// 끝 글자만 다른 id(폴더 1, 폴더 2)도 흩어지게 마지막에 섞음(murmur3 마무리)
const nameHash = (s) => {
    let h = [...String(s)].reduce((a, c) => Math.imul(a ^ c.codePointAt(0), 16777619), 2166136261);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
};
/**
 * 색을 안 정한 폴더에 자동 색을 붙인다. folders: 보이는 차례의 [{ id, ownColor }], remembered: { id: 색 } (그 자리에서 고침).
 * 한 번 붙인 색은 기억해서 폴더가 늘거나 차례가 바뀌어도 그대로. 새로 붙일 때는 바로 위아래 폴더와 다르고 덜 쓰인 색 가운데,
 * 폴더 id 로 정한 자리부터 고른다(색표 차례대로 고르면 무지개 차례가 돼서). 바뀐 게 있으면 true
 */
export function assignAutoColors(folders, remembered) {
    const N = FOLDER_COLORS.length;
    const eff = (f) => f.ownColor || (FOLDER_COLORS.includes(remembered[f.id]) ? remembered[f.id] : '');
    const used = new Map(FOLDER_COLORS.map(c => [c, 0]));
    for (const f of folders) { const c = eff(f); if (used.has(c)) used.set(c, used.get(c) + 1); }
    let changed = false;
    folders.forEach((f, i) => {
        if (eff(f)) return;
        // 이웃과 같은 색은 물론 색표에서 바로 옆 색(보라와 연보라처럼 비슷한 색)도 피함
        const near = [folders[i - 1], folders[i + 1]].filter(Boolean).map(eff).map(c => FOLDER_COLORS.indexOf(c)).filter(k => k >= 0);
        const far = (c) => near.every(k => { const d = Math.abs(FOLDER_COLORS.indexOf(c) - k); return Math.min(d, N - d) >= 2; });
        const start = nameHash(f.id) % N;
        const turn = (c) => (FOLDER_COLORS.indexOf(c) - start + N) % N;
        const pick = FOLDER_COLORS.filter(far).sort((x, y) => used.get(x) - used.get(y) || turn(x) - turn(y))[0] || FOLDER_COLORS[0];
        remembered[f.id] = pick;
        used.set(pick, used.get(pick) + 1);
        changed = true;
    });
    return changed;
}
// ───────── 지난 버전 접기 ─────────
/**
 * 폴더 안 차례(items)에서 같은 계열의 지난 버전이 FOLD_MIN 개 이상이면 가장 새 것만 남기고 나머지는 접는다.
 * 그보다 적으면 접지 않고 새 것부터 차례로 다 보인다(지난 버전이 셋 이상일 때만 접음).
 * keep 에 든 이름(지금 프리셋, 찾는 중)은 접지 않는다. 돌려주는 것: [{ name } 또는 { older: [names], family }]
 */
export function foldVersions(items, keep = new Set()) {
    const fam = new Map();
    for (const n of items) {
        const k = familyKey(n);
        if (!k) continue;
        if (!fam.has(k)) fam.set(k, []);
        fam.get(k).push(n);
    }
    const out = [];
    const done = new Set();
    for (const n of items) {
        const k = familyKey(n);
        const members = k ? fam.get(k) : null;
        if (!members || members.length < 2) { out.push({ name: n }); continue; }
        if (done.has(k)) continue;
        done.add(k);
        const sorted = members.slice().sort(newerFirst);
        const shown = sorted.filter((m, i) => i === 0 || keep.has(m));
        const older = sorted.filter(m => !shown.includes(m));
        for (const m of shown) out.push({ name: m });
        if (older.length < FOLD_MIN) { for (const m of older) out.push({ name: m }); continue; }
        out.push({ older, family: k });
    }
    return out;
}
const FOLD_MIN = 3;

// ───────── 폴더 나무(내 폴더) ─────────
/** folders: [{ id, name, parentId }]. 돌려주는 것: { ordered, depth, children, path } (고리나 없는 부모는 맨 위로) */
export function folderTree(folders) {
    const byId = new Map(folders.map(f => [f.id, f]));
    const parentOf = new Map();
    for (const f of folders) {
        let p = f.parentId && byId.has(f.parentId) ? f.parentId : '';
        for (let cur = p, hops = 0; cur; cur = byId.get(cur)?.parentId || '', hops++) {
            if (cur === f.id || hops > folders.length) { p = ''; break; }
        }
        parentOf.set(f.id, p);
    }
    const children = new Map([['', []]]);
    for (const f of folders) children.set(f.id, []);
    for (const f of folders) children.get(parentOf.get(f.id)).push(f);
    const ordered = [], depth = new Map(), path = new Map();
    const visit = (pid, d, trail) => {
        for (const f of children.get(pid)) {
            const t = [...trail, f.name];
            ordered.push(f); depth.set(f.id, d); path.set(f.id, t.join(' › '));
            visit(f.id, d + 1, t);
        }
    };
    visit('', 0, []);
    return { ordered, depth, children, parentOf, path };
}

// ───────── 이름 정리(여러 개 이름 바꾸기) ─────────
/** 규칙: emoji 그림 글자 빼기, underscore 밑줄을 빈칸으로, copy 끝의 '(1)' 떼기, find/replace 글자 바꾸기 */
export function tidyName(name, { emoji = false, underscore = false, copy = false, find = '', replace = '' } = {}) {
    let s = String(name);
    // 한글 파일 이름은 NFD 로 올 때가 있어 찾을 글자와 비교는 NFC 로(찾는 글자가 없으면 이름 형식은 그대로 둬 바뀐 것으로 잡히지 않게)
    if (find) { const n = nfc(s), f = nfc(find); if (n.includes(f)) s = n.split(f).join(replace); }
    if (emoji) s = s.replace(EMOJI, '');
    if (underscore) s = s.replace(/_+/g, ' ');
    if (copy) s = s.replace(/\s*\(\d+\)\s*$/, '');
    return s.replace(/\s+/g, ' ').trim();
}
// 서버가 파일 이름으로 받는 형식과 같게(실리태번 sanitize-filename: 못 쓰는 글자, 제어 글자, 점만, 윈도 예약 이름, 끝 점 · 띄어쓰기, 255바이트).
// 좁으면 화면에선 통과하고 서버에서 막혀 알림에 'name' 이 그대로 떴음
const BAD_CHARS = /[\\/:*?"<>|\u0000-\u001f\u0080-\u009f]/;
const RESERVED = /^(\.+|(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?)$/i;
export const badName = (s) => BAD_CHARS.test(s) || RESERVED.test(s) || /[. ]$/.test(s) || new TextEncoder().encode(s).length > 255;
/**
 * 여러 개 이름 바꾸기 계획. names: 고른 이름, all: 지금 있는 이름 전부.
 * 돌려주는 것: [{ from, to, problem }] problem 은 'empty' 'bad' 'taken' 'clash' 또는 ''(바뀌지 않으면 to === from)
 */
export function renamePlan(names, all, rule) {
    const others = new Map(all.filter(n => !names.includes(n)).map(n => [sameKey(n), n]));
    const plan = names.map(from => ({ from, to: tidyName(from, rule), problem: '' }));
    const count = new Map();
    for (const p of plan) count.set(sameKey(p.to), (count.get(sameKey(p.to)) || 0) + 1);
    for (const p of plan) {
        if (!p.to) p.problem = 'empty';
        else if (badName(p.to)) p.problem = 'bad';
        else if (others.has(sameKey(p.to))) p.problem = 'taken';
        else if (count.get(sameKey(p.to)) > 1) p.problem = 'clash';
    }
    return plan;
}

/** 계열마다 가장 새 것 하나만 빼고 나머지(지난 버전 한 번에 고르기) */
export function olderVersions(names) {
    const fam = new Map();
    for (const n of names) {
        const k = familyKey(n);
        if (!k) continue;
        if (!fam.has(k)) fam.set(k, []);
        fam.get(k).push(n);
    }
    const out = [];
    for (const members of fam.values()) if (members.length > 1) out.push(...members.slice().sort(newerFirst).slice(1));
    return out;
}

// ───────── 다른 버전의 켜고 끈 토글 가져오기 ─────────
/** 같은 계열(familyKey 가 같은)의 다른 프리셋, 새 버전부터 */
export function familyMates(name, names) {
    const key = familyKey(name);
    if (!key) return [];
    return names.filter(n => n !== name && familyKey(n) === key).sort(newerFirst);
}
// 실리태번이 채팅 완성에서 쓰는 prompt_order 줄. 옛 프리셋에 같이 든 다른 줄은 화면에 나오지 않음
const USED_ROW = '100001';
// 프리셋의 토글: prompt_order 줄마다(character_id) 프롬프트 키 → 켜짐. 실리태번이 쓰는 줄이 있으면 그 줄만
function toggleRows(preset) {
    const rows = new Map();
    for (const row of preset?.prompt_order || []) {
        if (!Array.isArray(row?.order)) continue;
        rows.set(String(row.character_id), new Map(row.order.map(x => [x.identifier, !!x.enabled])));
    }
    const used = rows.get(USED_ROW);
    return used ? new Map([[USED_ROW, used]]) : rows;
}
/**
 * from 프리셋에서 켜고 끈 상태를 to 프리셋으로 가져올 때 바뀔 토글: [{ row, identifier, name, to: 켤지 }].
 * 두 프리셋에 다 있는 프롬프트만 짝짓는다: 키(identifier)가 같은 것, 키가 다르면 이름이 양쪽에서 하나씩뿐이고 같은 것.
 * 한쪽에만 있는 프롬프트는 건드리지 않는다
 */
export function toggleCarry(from, to) {
    const nameOf = (preset) => new Map((preset?.prompts || []).map(p => [p.identifier, String(p.name ?? '')]));
    const fromNames = nameOf(from), toNames = nameOf(to);
    const once = (names) => {
        const count = new Map();
        for (const n of names.values()) count.set(n, (count.get(n) || 0) + 1);
        return new Map([...names].filter(([, n]) => n && count.get(n) === 1).map(([id, n]) => [n, id]));
    };
    const fromByName = once(fromNames), toOnce = once(toNames);
    const fromRows = toggleRows(from);
    const out = [];
    for (const [rowId, toRow] of toggleRows(to)) {
        const fromRow = fromRows.get(rowId);
        if (!fromRow) continue;
        for (const [identifier, on] of toRow) {
            const name = toNames.get(identifier) || identifier;
            let was = fromRow.get(identifier);
            if (was === undefined && toOnce.get(name) === identifier) was = fromRow.get(fromByName.get(name));
            if (was !== undefined && was !== on) out.push({ row: rowId, identifier, name, to: was });
        }
    }
    return out;
}
/** 고른 토글(toggleCarry 의 줄들)을 프리셋의 prompt_order 에 넣는다(그 자리에서 고침). 바꾼 수 */
export function applyToggles(preset, changes) {
    const want = new Map(changes.map(c => [`${c.row}|${c.identifier}`, c.to]));
    let n = 0;
    for (const row of preset?.prompt_order || []) for (const x of row?.order || []) {
        const to = want.get(`${row.character_id}|${x.identifier}`);
        if (to !== undefined && !!x.enabled !== to) { x.enabled = to; n++; }
    }
    return n;
}

/** 메모 글을 화면에: 주소는 누르면 새 창(그 밖은 글 그대로) */
export function memoHtml(text, esc) {
    const parts = String(text ?? '').split(/(https?:\/\/[^\s<>"']+)/g);
    return parts.map((p, i) => (i % 2 ? `<a href="${esc(p)}" target="_blank" rel="noopener noreferrer">${esc(p)}</a>` : esc(p))).join('').replace(/\n/g, '<br>');
}
