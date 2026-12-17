// 자동 그룹: 토글 이름만으로 구분선(머리)을 찾고 비슷한 이름을 묶어 그룹 안을 짓고, 기존 그룹에 맞춰 넣는다(특정 프리셋 글자 없이 일반 규칙만)

import { LEAD_EMOJI } from '../lib/emoji-color.js';

// ---------------- 자동 그룹 (특정 프리셋 글자 없이, 일반 규칙만) ----------------
// 장식 = 비ASCII 기호·이모지 (━ ═ ★ 🔹 같은 것. | [ ] : - 같은 보통 기호와 문장부호는 장식이 아님)
// 1) 구분선: 장식만 있는 이름 / 같은 장식 3번 이상 연속 / 내용이 비어 있고 장식이 있는 토글 / 글자가 같고 장식이 있는 내용 없는 짝
// 2) 비슷한 이름: 붙어 있는 토글 3개 이상이 낱말 단위로 같은 앞부분을 가지면 한 묶음
// 3) 단계: 장식이 눈에 띄게 많은 구분선이 큰 구역, 적은 구분선은 그 안의 하위 구역. 글자가 같은 두 번째 구분선은 그 구역을 닫음
const ST_MARKERS = new Set(['main', 'nsfw', 'jailbreak', 'chatHistory', 'worldInfoBefore', 'worldInfoAfter', 'dialogueExamples', 'charDescription', 'charPersonality', 'scenario', 'personaDescription', 'enhanceDefinitions']);
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
// 글자 나누기(Intl.Segmenter)가 자동 그룹 계산 시간의 대부분이라 같은 글은 한 번만 나눔 (돌려줄 땐 복사본, 받은 쪽이 뒤집어도 괜찮게)
const graphemeCache = new Map();
const graphemes = s => {
    s = String(s);
    let g = graphemeCache.get(s);
    if (!g) {
        if (graphemeCache.size > 20000) graphemeCache.clear();
        g = segmenter ? Array.from(segmenter.segment(s), x => x.segment) : Array.from(s);
        graphemeCache.set(s, g);
    }
    return g.slice();
};
const isWordG = g => /[\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{N}]/u.test(g);   // ﾟ 같은 수식 기호(Lm)는 글자가 아님
// 한자 · 가나는 낱말 사이 띄어쓰기가 없어 글자마다 끊을 수 있음 (①② 같은 동그라미 숫자도)
const isCJ = g => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{No}]/u.test(g);
const glued = (a, b) => isWordG(a) && isWordG(b) && !isCJ(a) && !isCJ(b);
// 끝 표시 말: end · 종료 · 结束 · 終了, ‘끝’은 글자 맨 끝에 올 때만 (끝맺음 · 끝없는 은 아님)
const END_WORD = /\bend\b|종료|结束|終了|끝(?=[^\p{L}\p{N}]*$)/iu;
const isDecoG = g => /\p{Extended_Pictographic}/u.test(g) || (/\p{S}/u.test(g) && /[^\x00-\x7F]/.test(g));
const lettersOnly = s => String(s || '').replace(/\{\{[^}]*\}\}/g, '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
const contentLen = p => String(p?.content || '').replace(/\{\{\/\/[\s\S]*?\}\}/g, '').trim().length;

function decoShape(name) {
    const gs = graphemes(String(name || '').trim());
    const deco = gs.filter(isDecoG);
    let run = 0, maxRun = 0;
    for (let i = 0; i < gs.length; i++) {
        run = isDecoG(gs[i]) && gs[i] === gs[i - 1] ? run + 1 : 1;
        if (isDecoG(gs[i])) maxRun = Math.max(maxRun, run);
    }
    return { words: gs.filter(isWordG).length, deco: deco.length, maxRun };
}

// 장식이 많거나 내용이 빈 항목을 구분선 후보로
function markDecoHeaders(headers, candidates, getPrompt) {
    for (const id of candidates) {
        const p = getPrompt(id);
        const s = decoShape(p.name);
        if ((s.words === 0 && s.deco >= 2) || s.maxRun >= 3 || (contentLen(p) === 0 && s.deco >= 1)) headers.set(id, s.deco);
    }
}
// 같은 이모지로 시작하는 빈 항목이 3개 넘게 이어지면 구분선에서 뺌
function dropBulletRuns(headers, candidates, getPrompt) {
    for (let i = 0; i < candidates.length;) {
        const lead = graphemes(String(getPrompt(candidates[i]).name || '').trim())[0];
        let j = i;
        const weak = id => { const sh = decoShape(getPrompt(id).name); return sh.words > 0 && sh.maxRun < 3 && contentLen(getPrompt(id)) === 0; };
        while (j < candidates.length && headers.has(candidates[j]) && weak(candidates[j]) && graphemes(String(getPrompt(candidates[j]).name || '').trim())[0] === lead) j++;
        if (j - i >= 3) candidates.slice(i, j).forEach(id => headers.delete(id));
        i = Math.max(j, i + 1);
    }
}
/** 구분선 id → 장식 양 */
export function findHeaders(order, getPrompt) {
    const headers = new Map();
    const candidates = order.map(e => e.identifier).filter(id => getPrompt(id) && !ST_MARKERS.has(id));
    markDecoHeaders(headers, candidates, getPrompt);
    // 글자가 같은 이름 둘(시작·끝 짝)이 둘 다 내용이 거의 없으면 구분선
    const byText = new Map(), twins = new Set();
    // 실리태번 기본 자리(카드 · 채팅 자리 표시는 빼고)를 이름만 바꿔 구역 머리로 쓰는 프리셋도 있어서 그것도 봄
    order.map(e => e.identifier).filter(id => getPrompt(id) && !getPrompt(id).marker).forEach(id => {
        const t = lettersOnly(getPrompt(id).name);
        if (t) byText.set(t, [...(byText.get(t) || []), id]);
    });
    byText.forEach(ids => {
        // 뒤의 것(끝 표시)은 거의 비고(40자 미만) 앞의 것(구역 머리)도 짧으면(300자 미만) 짝: ‘머리 + 같은 이름의 본문’은 짝이 아님
        const lens = ids.map(id => (headers.has(id) ? 0 : contentLen(getPrompt(id))));
        if (ids.length === 2 && ids.some(id => decoShape(getPrompt(id).name).deco > 0) && lens[1] < 40 && lens[0] < 300) ids.forEach(id => { headers.set(id, Math.max(1, decoShape(getPrompt(id).name).deco)); twins.add(id); });
    });
    // 같은 이모지로 시작하는 내용 없는 항목이 3개 넘게 이어지면(🚫 Never · 🚫 Gonna …) 구분선이 아니라 한 묶음
    dropBulletRuns(headers, candidates, getPrompt);
    // 이름 없는 빈 토글 = 구분선
    headers.blank = new Set();
    candidates.forEach(id => {
        const p = getPrompt(id);
        if (contentLen(p) === 0 && !graphemes(String(p.name || '')).some(g => isWordG(g) || isDecoG(g))) { headers.set(id, 0); headers.blank.add(id); }
    });
    // 시작 · 끝 짝: ⤵ … ⤴, <tag> … </tag>, start/시작 … end/끝. 짝이 맞는 것만
    headers.pairs = new Map(); headers.depth = new Map();
    const stack = [], wrapped = [];
    // 앞뒤를 같은 장식으로 감싼 이름(★…★): 장식 두 개
    const wrapOf = n => { const gs = graphemes(String(n || '').trim()); return gs.length > 2 && isDecoG(gs[0]) && isDecoG(gs.at(-1)) ? gs[0] + gs.at(-1) : ''; };
    const bare = n => String(n || '').replace(/[\u2934\u2935\uFE0F]/gu, '').trim();
    const pairKey = n => lettersOnly(bare(n).replace(/\b(?:start|begin|end)\b|시작|종료|끝|开始|结束|開始|終了/gi, ''));
    // 실리태번 기본 자리를 이름만 바꿔 끝 표시로 쓰는 프리셋도 있어서 짝은 목록 전체에서 찾음
    for (const id of order.map(e => e.identifier).filter(id => getPrompt(id))) {
        const n = String(getPrompt(id).name || ''), b = bare(n);
        const close = /\u2934/u.test(n) || /^<\/[A-Za-z][\w-]*\s*>$/.test(b) || /\bend\b|종료|끝|结束|終了/i.test(b);
        const open = !close && (/\u2935/u.test(n) || /^<[A-Za-z][\w-]*\b[^>]*>$/.test(b) || /\b(?:start|begin)\b|시작|开始|開始/i.test(b));
        if (open) { headers.depth.set(id, stack.length); stack.push(id); continue; }
        if (!close) { if (wrapOf(n) && !headers.has(id) && contentLen(getPrompt(id)) < 300) wrapped.push(id); continue; }
        let k = stack.length - 1;
        while (k >= 0 && pairKey(getPrompt(stack[k]).name) !== pairKey(n)) k--;
        if (k < 0 && stack.length && /\u2934/u.test(n) && /\u2935/u.test(getPrompt(stack[stack.length - 1]).name)) k = stack.length - 1;
        if (k >= 0) { headers.pairs.set(id, stack[k]); stack.splice(k); continue; }
        // 짝 말(시작)이 없는 끝 표시: 바로 위에서 같은 장식으로 감싼 항목이 시작 (★문체 고르기★ … ★문체 끝★)
        // (이미 구분선으로 보인 항목은 제 구역이 따로 있어서 빼고, 같은 말이 있는 것을 먼저)
        const w = wrapOf(n), same = x => wrapOf(getPrompt(x).name) === w;
        let m = w && contentLen(getPrompt(id)) < 40 ? wrapped.findLastIndex(x => same(x) && pairKey(getPrompt(x).name) === pairKey(n)) : -1;
        // 말이 달라도(★설정★ … ★세계 끝★) 바로 위의 것이면 짝: 그 사이에 다른 구분선이 있으면 아님
        if (m < 0 && w && contentLen(getPrompt(id)) < 40) {
            m = wrapped.findLastIndex(same);
            const ids = order.map(e => e.identifier), from = m >= 0 ? ids.indexOf(wrapped[m]) : -1;
            if (m >= 0 && ids.slice(from + 1, ids.indexOf(id)).some(x => headers.has(x))) m = -1;
        }
        if (m >= 0) { headers.pairs.set(id, wrapped[m]); wrapped.splice(m); }
    }
    // 짝 표시(시작 · 끝)에 쓰인 장식으로 시작하는 짧은 항목도 구역 머리 (예: ‘분위기🔻’ · ‘분위기🔺’ 짝이 있으면 ‘🔻 기본 규칙’도 머리)
    const marks = new Set([...twins, ...headers.pairs.keys(), ...headers.pairs.values()].flatMap(id => graphemes(String(getPrompt(id).name || '')).filter(isDecoG)));
    const leadOf = id => graphemes(String(getPrompt(id).name || '').trim())[0];
    const bullets = new Map();
    candidates.forEach(id => { if (!headers.has(id)) bullets.set(leadOf(id), (bullets.get(leadOf(id)) || 0) + 1); });
    candidates.forEach(id => {
        if (headers.has(id)) return;
        const p = getPrompt(id), sh = decoShape(p.name), lead = leadOf(id);
        if (marks.has(lead) && bullets.get(lead) <= 2 && sh.words > 0 && contentLen(p) < 120 && !END_WORD.test(bare(p.name))) headers.set(id, sh.deco);
    });
    // 깊이는 짝이 맞은 구역끼리만 셈 (끝이 없는 ‘시작’은 무시)
    const pos = new Map(order.map((e, i) => [e.identifier, i]));
    const spans = [...headers.pairs].map(([c, o]) => [pos.get(o), pos.get(c), o]);
    headers.depth.clear();
    spans.forEach(([a, b, o]) => headers.depth.set(o, spans.filter(([x, y]) => x < a && y > b).length));
    headers.depth.forEach((_, id) => headers.set(id, Math.max(headers.get(id) ?? 0, 1)));
    headers.pairs.forEach((_, id) => headers.set(id, Math.max(headers.get(id) ?? 0, 1)));
    return headers;
}

/** 구분선 이름 → 그룹 이름: 앞뒤 장식·기호를 떼되 글자 바로 앞 이모지 하나는 남김. 글자가 없으면 '' */
function headerTitle(name) {
    const gs = graphemes(String(name || '').replace(/\s+/g, ' ').trim());
    let a = 0, b = gs.length;
    while (a < b && !isWordG(gs[a]) && !/[([（【‘{]/.test(gs[a])) a++;
    while (b > a && !isWordG(gs[b - 1]) && !/[)\]）】’}]/.test(gs[b - 1])) b--;
    if (a >= b || !gs.slice(a, b).some(isWordG)) return '';
    let i = a - 1;
    while (i >= 0 && gs[i] === ' ') i--;
    const lead = i >= 0 && /\p{Extended_Pictographic}/u.test(gs[i]) && gs[i] !== gs[i - 1] ? gs[i] + ' ' : '';
    return balanced((lead + gs.slice(a, b).join('')).trim());
}

/** 괄호 짝이 맞지 않으면 짝 없는 괄호부터 잘라냄 (strict: 짝이 안 맞으면 '') */
function balanced(t, strict = false) {
    const open = '([{（【‘', close = ')]}）】’';
    const stack = [];
    const gs = graphemes(t);
    for (let i = 0; i < gs.length; i++) {
        if (open.includes(gs[i])) stack.push(i);
        else if (close.includes(gs[i])) { if (stack.length) stack.pop(); else return strict ? '' : gs.slice(0, i).join('').trim(); }
    }
    if (strict && stack.length) return '';
    return (stack.length ? gs.slice(0, stack[0]) : gs).join('').replace(/[\s:：|\-–—·,_/]+$/u, '').trim();
}

/** 낱말 단위 공통 앞부분: 두 이름 모두 그 뒤가 낱말 경계(공백·기호·끝)일 때만 */
function commonPrefix(a, b) {
    const x = graphemes(a), y = graphemes(b);
    let i = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++;
    while (i > 0 && ((i < x.length && glued(x[i - 1], x[i])) || (i < y.length && glued(y[i - 1], y[i])))) i--;
    return x.slice(0, i).join('');
}
const runName = p => { const t = balanced(p.replace(/\{\{[^}]*$/u, '').trim(), true); return t && balanced(t.replace(/^[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E\s]+/u, '').trim()); };
const strongName = n => graphemes(n).filter(isWordG).length >= 3;
const usefulName = n => graphemes(n).filter(isWordG).length >= 2 || (graphemes(n).length <= 2 && graphemes(n).some(g => /\p{Extended_Pictographic}/u.test(g)));

/** 낱말 단위 공통 끝부분 */
function commonSuffix(names) {
    const rev = n => graphemes(n).reverse();
    const xs = names.map(rev);
    if (!xs.length) return '';   // 빈 목록이면 아래 every 가 늘 참이라 끝나지 않음
    let i = 0;
    while (xs.every(x => i < x.length && x[i] === xs[0][i])) i++;
    while (i > 0 && xs.some(x => i < x.length && glued(x[i], x[i - 1]))) i--;
    return xs[0].slice(0, i).reverse().join('').trim();
}

/** 이모지만 남은 묶음 이름: 이름들의 공통 끝부분(감싼 괄호 벗김)을 붙임 */
function betterRunName(name, members, nameOf) {
    const words = graphemes(name).filter(isWordG).length;
    if (words >= 2) return name;
    let tail = commonSuffix(members.map(nameOf));
    const m = tail.match(/^[([{（【‘](.*)[)\]}）】’]$/u);
    if (m) tail = m[1].trim();
    tail = balanced(tail, true);
    if (!tail || graphemes(tail).filter(isWordG).length < 2) return name;
    return words ? `${graphemes(name).filter(g => !isWordG(g)).join('').trim()} ${tail}`.trim() : `${name} ${tail}`;
}

/** 이름 모양: 앞 장식·이모지를 떼고 ‘이름표:’ 의 이름표 (예: '⛓️ 선택: 강압' → '선택'). 이름표가 없으면 '' */
function labelKey(name) {
    const gs = graphemes(String(name || '').trim());
    let a = 0;
    while (a < gs.length && !isWordG(gs[a])) a++;
    const m = gs.slice(a).join('').match(/^([^:：]{1,20}?)\s*[:：]\s*\S/u);
    return m && graphemes(m[1]).some(isWordG) ? m[1].trim() : '';
}

/** 이름 앞부분이 같은 연속 묶음(3개 이상) · 앞 이모지만 다르고 이름표가 같은 연속 묶음(2개 이상) */
function nameRuns(ids, nameOf, minInSection = 0) {
    const runs = [];
    let i = 0;
    while (i < ids.length) {
        if (ST_MARKERS.has(ids[i])) { i++; continue; }
        let pre = nameOf(ids[i]), j = i + 1, cut = null;
        for (; j < ids.length; j++) {
            if (ST_MARKERS.has(ids[j])) break;
            const next = commonPrefix(pre, nameOf(ids[j]));
            if (!usefulName(runName(next))) break;
            // 뚜렷한 머리말(낱말 2개 이상)로 2개 이상 묶였는데 이모지만 남게 되는 자리
            if (!cut && j - i >= 2 && strongName(runName(pre)) && !graphemes(runName(next)).some(isWordG)) cut = { j, pre };
            pre = next;
        }
        // 뒤에 남는 것이 따로 묶일 만큼(3개) 되면 그 자리에서 끊고, 아니면 이모지 하나로 다 같이 (⭐ 기본 A · ⭐ 기본 B · ⭐ 대화 · ⭐ 짧은 문단)
        if (cut && j - cut.j >= 3) ({ j, pre } = cut);
        const name = runName(pre);
        const need = minInSection || (strongName(name) ? 2 : 3);
        if (j - i >= need && usefulName(name)) { runs.push({ name: betterRunName(name, ids.slice(i, j), nameOf), members: ids.slice(i, j) }); i = j; continue; }
        const key = labelKey(nameOf(ids[i]));
        let k = i + 1;
        while (key && k < ids.length && !ST_MARKERS.has(ids[k]) && labelKey(nameOf(ids[k])) === key) k++;
        if (k - i >= Math.max(2, minInSection)) { runs.push({ name: key, members: ids.slice(i, k) }); i = k; continue; }
        // 끝말이 같은 연속 묶음(3개 이상): {{char}}'s PoV · Everyone's PoV · Shift PoV → PoV
        const tailOf = names => runName(commonSuffix(names));
        let t = i + 1;
        while (t < ids.length && !ST_MARKERS.has(ids[t]) && graphemes(tailOf(ids.slice(i, t + 1).map(nameOf))).filter(isWordG).length >= 3) t++;
        if (t - i >= Math.max(3, minInSection)) { runs.push({ name: tailOf(ids.slice(i, t).map(nameOf)), members: ids.slice(i, t) }); i = t; } else i++;
    }
    return runs;
}

/** 묶음 계획: [{ name, members, children: [{ name, members }] }]. name 이 '' 이면 이름 없음 */
export function planAutoGroups(order, getPrompt) {
    const headers = findHeaders(order, getPrompt);
    // 이름 비교에선 {{char}} 같은 매크로를 뺌
    const nameOf = id => String(getPrompt(id)?.name ?? id).replace(/\{\{[^}]*\}\}/g, ' ').replace(/\s+/g, ' ').trim();
    const sections = splitSections(order, headers, nameOf);
    const out = nameSections(sections, order, headers, nameOf);
    dedupeGroupNames(out, nameOf);
    return out;
}

/** 자동 묶음 1단계: 구분선을 따라 목록을 큰 구역 · 하위 구역 · 구역 밖 토글로 나눔 */
function splitSections(order, headers, nameOf) {
    // 장식 양이 두 무리로 뚜렷이 갈리면 두 단계 (큰 구역이 2개 이상이고 작은 구역보다 적을 때)
    const vals = [...headers].filter(([id]) => !headers.blank.has(id) && !headers.depth.has(id) && !headers.pairs.has(id)).map(([, v]) => v).sort((a, b) => a - b);
    let cut = Infinity;
    if (vals.length >= 4) {
        let best = 0;
        for (let k = 1; k < vals.length; k++) if (vals[k] - vals[k - 1] > best) { best = vals[k] - vals[k - 1]; cut = vals[k]; }
        const big = vals.filter(v => v >= cut).length;
        if (best < 2 || big < 2 || big >= vals.length - big) cut = Infinity;
    }
    // 짝 구역: 바깥 짝은 큰 구역, 안쪽 짝 · 짝 구역 안의 다른 구분선은 하위 구역
    const isBig = id => headers.depth.has(id) ? headers.depth.get(id) === 0 : !top?.pair && (headers.blank.has(id) || cut === Infinity || headers.get(id) >= cut);

    let top = null, sub = null, loose = [];
    const sections = [];
    const flushLoose = () => { if (loose.length) sections.push({ loose }); loose = []; };
    const isEnd = id => END_WORD.test(nameOf(id));
    const sameText = (a, b) => { const t = lettersOnly(nameOf(a)); return !!t && t === lettersOnly(nameOf(b)); };
    for (const e of order) {
        const id = e.identifier;
        if (!headers.has(id)) {
            if (sub ?? top) (sub ?? top).members.push(id); else loose.push(id);
            continue;
        }
        if (headers.pairs.has(id)) {
            const opener = headers.pairs.get(id);
            if (sub?.header === opener) { sub.members.push(id); sub = null; continue; }
            if (top?.header === opener) { top.members.push(id); top = sub = null; continue; }
            if (sub ?? top) (sub ?? top).members.push(id); else loose.push(id);
            continue;
        }
        if (sub && sameText(id, sub.header)) { sub.members.push(id); sub = null; continue; }
        if (top && isEnd(id)) { top.members.push(id); top = sub = null; continue; }
        if (top && sameText(id, top.header)) { top.members.push(id); top = sub = null; continue; }
        if (isBig(id) || !top) {
            flushLoose();
            top = { header: id, members: [id], children: [], pair: headers.depth.has(id) };
            sections.push(top);
            sub = null;
        } else {
            sub = { header: id, members: [id] };
            top.children.push(sub);
        }
    }
    flushLoose();
    return sections;
}

/** 자동 묶음 2단계: 구역마다 그룹 이름을 정하고 하위 그룹을 만듦 */
function nameSections(sections, order, headers, nameOf) {
    // 이름 없는 구역(빈 구분선)은 안의 토글 이름으로: 절반 넘게 덮는 묶음 이름 → 공통 끝말 → 없음
    const real = ids => ids.filter(id => !headers.blank.has(id));
    const titleOf = (header, ids) => {
        const raw = headers.depth.has(header) ? nameOf(header).replace(/\b(?:start|begin)\b|시작|开始|開始/gi, ' ') : nameOf(header);
        const t = headers.blank.has(header) ? '' : headerTitle(raw);
        if (t) return t;
        const body = real(ids.filter(id => id !== header));
        const run = nameRuns(body, nameOf, 2).find(r => r.members.length * 2 > body.length);
        if (run) return run.name;
        const tail = runName(commonSuffix(body.map(nameOf)));
        return graphemes(tail).filter(isWordG).length >= 3 ? tail : '';
    };
    const out = [];
    for (const s of sections) {
        if (s.loose) {
            nameRuns(s.loose, nameOf).forEach(r => out.push({ name: r.name, members: r.members, children: [] }));
            continue;
        }
        const children = s.children.filter(c => real(c.members).length > 1).map(c => ({ name: titleOf(c.header, c.members), members: c.members }));
        s.children.filter(c => real(c.members).length <= 1).forEach(c => s.members.push(...c.members));
        // 구분선 하나가 목록 대부분(절반 넘게)을 덮으면 큰 그룹은 쓸모가 없음 → 그 안의 묶음을 맨 위 그룹으로
        const size = s.members.length + children.reduce((n, c) => n + c.members.length, 0);
        if (order.length >= 20 && size > order.length * 0.5) {
            const body = s.members.filter(id => id !== s.header);
            const inner = children.length ? children : [];
            const used = new Set(inner.flatMap(c => c.members));
            nameRuns(body.filter(id => !used.has(id)), nameOf).forEach(r => inner.push(r));
            inner.sort((a, b) => order.findIndex(e => e.identifier === a.members[0]) - order.findIndex(e => e.identifier === b.members[0]));
            inner.forEach(c => out.push({ name: c.name, members: c.members, children: [] }));
            continue;
        }
        if (!children.length) {
            const body = s.members.filter(id => id !== s.header);
            const lead = graphemes(headerTitle(nameOf(s.header)))[0] ?? '';
            nameRuns(body, nameOf, 3)
                .filter(r => r.members.length < body.length)
                // 구역 이름과 같은 이모지만 있는 묶음은 구역과 같은 말이라 하위 그룹으로 안 만듦
                .filter(r => graphemes(r.name).some(isWordG) || graphemes(r.name)[0] !== lead)
                .forEach(r => children.push({ name: r.name, members: r.members }));
        }
        const inChildren = new Set(children.flatMap(c => c.members));
        const direct = s.members.filter(id => !inChildren.has(id));
        if (real(direct).length + real([...inChildren]).length < 2) continue;
        out.push({ name: titleOf(s.header, s.members), members: direct, children });
    }
    return out;
}

/** 자동 묶음 3단계: 이름이 겹치는 뒤 그룹에 앞 이모지나 번호를 붙임 (out 을 그 자리에서 고침) */
function dedupeGroupNames(out, nameOf) {
    // 이름이 겹치면 뒤 그룹은 토글 앞 이모지(3가지 이하)를 붙이거나 번호를 붙임
    const seen = new Map();
    for (const n of out.flatMap(g => [g, ...g.children])) {
        if (!n.name) continue;
        const count = (seen.get(n.name) || 0) + 1;
        seen.set(n.name, count);
        if (count === 1) continue;
        const leads = [...new Set(n.members.map(id => graphemes(nameOf(id))[0]).filter(g => /\p{Extended_Pictographic}|\p{RI}/u.test(g)))];
        n.name = leads.length && leads.length <= 3 && !LEAD_EMOJI.test(n.name) ? `${leads.join('')} ${n.name}` : `${n.name} ${count}`;
    }
}

/** 이름이 닮았는지: 낱말 단위 공통 앞부분 · 끝부분 · 이름표가 뚜렷하면 그 글자 수 (아니면 0) */
function kinScore(a, b) {
    const words = t => graphemes(t).filter(isWordG).length;
    const cj = graphemes(a).some(isCJ);
    const raw = commonPrefix(a, b).replace(/[\s([{（【‘\-–—|｜:：·_/]+$/u, ''), pre = runName(raw), post = runName(commonSuffix([a, b])), key = labelKey(a);
    // 한자는 띄어쓰기가 없어서 앞부분 뒤에 끊는 자리(기호 · 숫자 · 끝 · 다른 글자)가 있어야 함: ‘设定|文风’ · ‘设定|角色’처럼 두 글자만 같고 바로 글자가 이어지면 아님
    const n = graphemes(raw).length;
    const edge = t => { const g = graphemes(t)[n], q = graphemes(t)[n - 1]; return !g || !isWordG(g) || /\p{N}/u.test(g) || isCJ(g) !== isCJ(q ?? ''); };
    // 띄어 쓰는 말(영어 · 한국어)은 낱말 두 개 이상이 같아야 (Anti-… · …Style 같은 한 낱말은 흔해서 아님)
    const tokens = t => t.split(/[\s\-–—_/|｜:：·]+/u).filter(x => graphemes(x).some(isWordG)).length;
    const p = cj ? (words(pre) >= 2 && (edge(a) || edge(b)) ? words(pre) : 0) : (tokens(pre) >= 2 ? words(pre) : 0);
    const s = cj && words(post) >= 3 && post !== a && post !== b ? words(post) : 0;
    const k = key && key === labelKey(b) ? words(key) : 0;
    return Math.max(p, s, k);
}

// 같은 토글은 한 번만 셈 (토글 id → 값)
const memoize = f => { const m = new Map(); return id => (m.has(id) ? m.get(id) : (m.set(id, f(id)), m.get(id))); };

/** 자동 묶음 계획에서 토글마다 하위 구역 키('i.j', 'i')와 큰 구역 번호 */
function planSections(plan) {
    const subOf = new Map(), topOf = new Map();
    plan.forEach((n, i) => {
        [...n.members, ...(n.children || []).flatMap(c => c.members)].forEach(id => topOf.set(id, i));
        (n.children || []).forEach((c, j) => c.members.forEach(id => subOf.set(id, `${i}.${j}`)));
        n.members.forEach(id => { if (!subOf.has(id)) subOf.set(id, `${i}`); });
    });
    return { subOf, topOf };
}

// 구역마다 토글 목록 (토글마다 목록 전체를 다시 훑지 않게)
const listOf = (ids, map) => { const m = new Map(); ids.forEach(y => { const k = map.get(y); if (k != null) { if (!m.has(k)) m.set(k, []); m.get(k).push(y); } }); return m; };

/** 이름이 가장 닮은(점수가 같으면 가까운) 처음부터 그룹에 든 토글의 그룹 */
function kinGroup(id, grouped0, { at, home, nameOf, dividers }) {
    if (dividers.has(id) || ST_MARKERS.has(id)) return null;
    let best = null;
    for (const y of grouped0) {
        const s = kinScore(nameOf(id), nameOf(y));
        if (!s) continue;
        const d = Math.abs(at.get(id) - at.get(y));
        if (!best || s > best.s || (s === best.s && d < best.d)) best = { s, d, g: home.get(y) };
    }
    return best?.g || null;
}

/** 이웃 점수: 앞, 뒤 이웃 그룹과 구역 끝 (점수는 add 로) → { P, N } */
function scoreNeighbors(id, i, { w, ids, home, dividers }, add) {
    let p = i - 1, q = i + 1;
    while (p >= 0 && !home.has(ids[p])) p--;
    while (q < ids.length && !home.has(ids[q])) q++;
    const P = p >= 0 ? home.get(ids[p]) : null, N = q < ids.length ? home.get(ids[q]) : null;
    // 이웃 그룹이 그 근처(앞 · 뒤 그룹 토글 몇 개)에서 대부분이 아니면(뜻으로 섞어 묶은 곳) 이웃 점수를 그만큼 낮춤
    // (앞 이웃은 앞쪽 그룹 토글 w.win 개, 뒤 이웃은 뒤쪽 w.win 개 가운데 그 그룹 비율)
    const side = (from, step) => { const got = []; for (let k = from; k >= 0 && k < ids.length && got.length < w.win; k += step) if (home.has(ids[k])) got.push(home.get(ids[k])); return got; };
    const purity = (g, got) => (got.length ? got.filter(x => x === g).length / got.length : 0);
    // 바로 뒤가 구분선이면 그건 다음 구역의 머리라 약하게
    if (P) add(P, (i - p <= 2 ? w.near : w.far) * Math.min(1, purity(P, side(p, -1)) * w.pf), 'near');
    if (N) add(N, (dividers.has(ids[q]) ? w.head : q - i <= 2 ? w.near : w.far) * Math.min(1, purity(N, side(q, 1)) * w.pf), 'near');
    // 구역 끝: 바로 뒤가 다음 구역 머리(구분선)이고 앞이 한 그룹으로 이어져 있으면 그 그룹의 끝에 붙은 토글
    if (P && N && P !== N && dividers.has(ids[q]) && !dividers.has(id) && i - p <= 2 && purity(P, side(p, -1)) >= 0.67) add(P, w.tail, 'near');
    return { P, N };
}

/** 같은 구역 점수: 자동 묶음 계획의 같은 하위 구역, 큰 구역 토글이 든 그룹 비율 (groupsSeen 에 그 그룹들을 더함) */
function scoreSections(id, { w, home, into, subOf, topOf, subIds, topIds }, groupsSeen, add) {
    const sub = subOf.get(id), top = topOf.get(id);
    const secCount = new Map(), secTotal = { sub: 0, top: 0 };
    const tally = (list, key) => {
        for (const y of list || []) {
            const g = home.get(y); if (!g || into.has(y)) continue;
            secTotal[key]++; groupsSeen.add(g);
            const c = secCount.get(g) || { sub: 0, top: 0 }; c[key]++; secCount.set(g, c);
        }
    };
    if (sub != null) tally(subIds.get(sub), 'sub');
    if (top != null) tally(topIds.get(top), 'top');
    for (const g of groupsSeen) {
        const c = secCount.get(g);
        if (c && secTotal.sub) add(g, w.sub * c.sub / secTotal.sub, 'section');
        if (c && secTotal.top) add(g, w.top * c.top / secTotal.top, 'section');
    }
}

/** 토글 하나의 후보 그룹 점수 → 뚜렷이 앞서는 그룹 { g, why } (없으면 null) */
function bestGroupFor(id, ctx) {
    const { w, at, into, kinOf, shapeOf } = ctx;
    const i = at.get(id), score = new Map(), why = new Map();
    const add = (g, v, k) => { if (!g || !v) return; score.set(g, (score.get(g) || 0) + v); if (!why.has(g) || v >= 1.5) why.set(g, k); };
    const { P, N } = scoreNeighbors(id, i, ctx, add);
    add(kinOf(id), w.kin, 'name');
    const shape = shapeOf(id);
    const groupsSeen = new Set([P, N, kinOf(id)].filter(Boolean));
    scoreSections(id, ctx, groupsSeen, add);
    // 이름 모양은 후보 가운데 한 그룹만 그 모양일 때만 (모두 🔹… 이면 가르는 힘이 없음)
    if (shape) {
        const frac = [...groupsSeen].map(g => { const ms = g.members.filter(x => !into.has(x)); return [g, ms.length ? ms.filter(x => shapeOf(x) === shape).length / ms.length : 0]; });
        const hit = frac.filter(([, f]) => f >= 0.5);
        if (hit.length === 1) add(hit[0][0], w.shape * hit[0][1], 'shape');
    }
    const ranked = [...score].sort((a, b) => b[1] - a[1]);
    const [g, s] = ranked[0] || [];
    if (!g || s < w.need || (ranked[1] && s - ranked[1][1] < w.gap)) return null;
    return { g, why: why.get(g) };
}

/**
 * ‘그룹 없는 토글만’: 남은 토글을 먼저 지금 그룹에 넣음 → { groups, into: Map(토글 → { group, why }), rest: [남은 토글] }
 * 토글마다 후보 그룹(앞 · 뒤 이웃 그룹, 이름이 닮은 토글의 그룹, 같은 구역 토글의 그룹)에 점수를 매겨 뚜렷이 앞서는 것만 넣음:
 * 앞 · 뒤 이웃, 이름 닮음, 이름 모양(‘ ’ · ! ! 같은 꾸밈) 같음, 자동 묶음 계획의 같은 구역. 넣은 것은 다음 토글의 이웃이 됨.
 */
export function fitIntoGroups(order, groups, plan, nameOf, dividers = new Set(), W = {}) {
    const w = { near: 1.5, far: 1, head: 0.3, kin: 3, shape: 2, sub: 1.5, top: 0.5, need: 3, gap: 1, win: 3, pf: 3, tail: 1, ...W };
    const out = structuredClone(groups);
    const ids = order.map(e => e.identifier ?? e);
    const at = new Map(ids.map((id, i) => [id, i]));
    const home = new Map();
    out.forEach(g => g.members.forEach(id => { if (!home.has(id)) home.set(id, g); }));
    const into = new Map();
    // 이름 모양: 글자를 빼고 남은 꾸밈 (‘ Lite ’ → ‘’, ! 영어 ! → !!)
    const shapeOf = memoize(id => graphemes(nameOf(id)).filter(g => !isWordG(g) && !/\s/u.test(g)).join(''));
    const { subOf, topOf } = planSections(plan);
    const subIds = listOf(ids, subOf), topIds = listOf(ids, topOf);
    const grouped0 = ids.filter(id => home.has(id));
    const kinOf = memoize(id => kinGroup(id, grouped0, { at, home, nameOf, dividers }));
    const ctx = { w, ids, at, home, into, dividers, kinOf, shapeOf, subOf, topOf, subIds, topIds };
    for (let again = true; again;) {
        again = false;
        for (const id of ids) {
            if (home.has(id)) continue;
            const r = bestGroupFor(id, ctx);
            if (r) { r.g.members.push(id); home.set(id, r.g); into.set(id, { group: r.g.id, why: r.why }); again = true; }
        }
    }
    out.forEach(g => g.members.sort((x, y) => (at.get(x) ?? 1e9) - (at.get(y) ?? 1e9)));
    return { groups: out, into, rest: ids.filter(id => !home.has(id)) };
}
