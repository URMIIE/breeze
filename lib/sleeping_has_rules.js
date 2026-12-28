// 지금 화면에 맞을 요소가 없는 :has() CSS 규칙을 재워 둔다.
// 까닭: '무엇이 안에 있으면 그 밑의 아무 요소' 같은 :has() 규칙이 하나라도 있으면, 브라우저는 어디에 요소가 하나 붙을 때마다
//       문서 전체에서 그 규칙이 가리킬 수 있는 요소를 모두 다시 계산한다(요소 3만 8천 개에서 한 번에 약 50ms).
//       채팅을 열 때는 요소가 수백 번 나눠 붙어서 이 계산만으로 몇 초씩 화면이 멈췄다. 규칙은 테마와 여러 확장에 흩어져 있고,
//       비싼 규칙 하나만 남아도 그대로라 파일마다 고쳐서는 줄지 않는다.
// 방법: 규칙이 맞으려면 꼭 있어야 하는 class, id 이름 가운데 문서에 하나도 없는 것이 있으면 그 규칙은 맞을 수 없다. 그런 규칙의 선택자를
//       아무것도 안 가리키는 것으로 바꿔 두고, 그 이름이 문서에 생기면 다음 화면이 그려지기 전에(MutationObserver) 원래 선택자로 돌린다.
// 설정 목록에 없는 고침: breeze 가 켜져 있으면 늘 돈다(index.js 가 start 를 부름).

const ASLEEP = 'etk-asleep';     // 이런 이름의 요소는 없다
const SETTLE_MS = 1500;          // 새 스타일이 붙은 뒤 이만큼 잠잠하면 훑는다(실리태번이 새 스타일을 읽어 초점용 사본을 만든 뒤)
const RESLEEP_MS = 10000;        // 깨운 규칙을 다시 재워 볼 때까지. 창을 열고 닫을 때마다 재우고 깨우지 않게

// ── 선택자 글 읽기(문서 없이 돎) ──

/** s[open] 의 여는 괄호와 짝이 되는 자리. 없으면 -1 */
function closing(s, open) {
    let depth = 0, quote = '';
    for (let i = open; i < s.length; i++) {
        const c = s[i];
        if (quote) { if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'") quote = c;
        else if (c === '(' || c === '[') depth++;
        else if ((c === ')' || c === ']') && --depth === 0) return i;
    }
    return -1;
}

/** 괄호와 따옴표 밖의 쉼표로 나눈 선택자들. 괄호 짝이 안 맞으면 null */
export function splitList(s) {
    const parts = [];
    let from = 0;
    for (let i = 0; i < s.length; i++) {
        if (s[i] === '(' || s[i] === '[') {
            i = closing(s, i);
            if (i < 0) return null;
        } else if (s[i] === ',') {
            parts.push(s.slice(from, i).trim());
            from = i + 1;
        }
    }
    parts.push(s.slice(from).trim());
    return parts;
}

// 안쪽 글도 꼭 맞아야 하는 함수. 고를 것이 여럿(쉼표)이면 어느 하나만 맞아도 되므로 꼭 필요한 이름이 없다
const MUST_MATCH = new Set(['has', 'is', 'where']);

/**
 * 선택자 하나(쉼표 없음)가 맞으려면 문서에 꼭 있어야 하는 이름들('.class' 또는 '#id').
 * 알 수 없는 글(역슬래시, 중첩 기호)이면 null: 그 규칙은 재우지 않는다
 */
export function requiredNames(sel) {
    if (/[\\&]/.test(sel)) return null;
    const names = new Set();
    for (let i = 0; i < sel.length;) {
        if (sel[i] === '[') {
            i = closing(sel, i) + 1;
            if (!i) return null;
            continue;
        }
        const name = /^[.#][\w\u0080-\uffff-]+/.exec(sel.slice(i, i + 200))?.[0];
        if (name) { names.add(name); i += name.length; continue; }
        const fn = /^::?([\w-]+)\(/.exec(sel.slice(i, i + 40));
        if (!fn) { i++; continue; }
        const open = i + fn[0].length - 1, end = closing(sel, open);
        if (end < 0) return null;
        const inner = MUST_MATCH.has(fn[1].toLowerCase()) ? splitList(sel.slice(open + 1, end)) : null;
        if (inner?.length === 1) {
            const more = requiredNames(inner[0]);
            if (!more) return null;
            for (const n of more) names.add(n);
        }
        i = end + 1;
    }
    return names;
}

/** 맨 끝이 이름(class, id) 없이 아무 요소나 태그만 가리키는가. 이런 규칙이 비싸다: 문서의 거의 모든 요소가 다시 계산할 대상이 된다 */
export function endsLoose(sel) {
    let tail = '';   // 마지막 결합자 뒤의 글. 괄호 안은 조건이라 뺀다
    for (let i = 0; i < sel.length; i++) {
        if (sel[i] === '(' || sel[i] === '[') {
            i = closing(sel, i);
            if (i < 0) return false;
        } else if (/[\s>+~]/.test(sel[i])) tail = '';
        else tail += sel[i];
    }
    return !/[.#]/.test(tail);
}

/** 이 규칙 선택자를 지금 있는 이름(has)으로 보아 깨어 있을 글과, 자는 선택자마다 기다리는 이름 하나 */
export function planRule(parts, has) {
    const awake = [], waits = [];
    for (const { text, names } of parts) {
        const missing = names && [...names].find(n => !has(n));
        if (missing) waits.push(missing); else awake.push(text);
    }
    return { text: awake.join(', ') || ASLEEP, waits };
}

// ── 화면 쪽 ──

const entries = new Set();       // 살펴보는 규칙 { rule, sheet, original, parts, loose: 비싼 규칙인가, wanted: 넣은 글, now: 넣은 뒤 브라우저가 돌려준 글 }
const waiting = new Map();       // 기다리는 이름 → 그 이름이 생기면 다시 볼 규칙들
const seenSheets = new WeakSet();
let settleTimer = 0, sleepTimer = 0, woken = false;

const namesOf = el => {
    const cls = el.getAttribute('class'), names = cls ? cls.split(/\s+/).filter(Boolean).map(c => `.${c}`) : [];
    if (el.id) names.push(`#${el.id}`);
    return names;
};
const inDocument = name => (name[0] === '#' ? !!document.getElementById(name.slice(1)) : document.getElementsByClassName(name.slice(1)).length > 0);

function* hasRules(rules) {
    for (const rule of rules) {
        if (rule instanceof CSSStyleRule) {
            // 안에 규칙이 든 것은 안쪽이 이 선택자를 물려받으므로 그대로 둔다
            if (!rule.cssRules?.length && rule.selectorText.includes(':has(')) yield rule;
        } else if (rule instanceof CSSImportRule) {
            try { if (rule.styleSheet) yield* hasRules(rule.styleSheet.cssRules); } catch { /* 다른 주소의 시트는 못 읽음 */ }
        } else if (rule.cssRules) yield* hasRules(rule.cssRules);
    }
}

function collect() {
    for (const e of entries) if (!e.sheet.ownerNode?.isConnected) entries.delete(e);
    for (const sheet of document.styleSheets) {
        if (seenSheets.has(sheet)) continue;
        let rules;
        try { rules = sheet.cssRules; } catch { continue; }   // 다른 주소의 시트는 못 읽음
        seenSheets.add(sheet);
        for (const rule of hasRules(rules)) {
            const original = rule.selectorText;
            const parts = splitList(original)?.map(text => ({ text, names: text.includes(':has(') ? requiredNames(text) : null }));
            if (parts?.some(p => p.names?.size)) entries.add({ rule, sheet, original, parts, loose: parts.some(p => p.names?.size && endsLoose(p.text)), wanted: original, now: original });
        }
    }
}

/** 규칙 하나를 지금 문서에 맞춘다 */
function fit(entry, has) {
    // 그사이 다른 코드가 이 선택자를 고쳤으면 손을 뗀다
    if (entry.rule.selectorText !== entry.now) { entries.delete(entry); return; }
    const { text, waits } = planRule(entry.parts, has);
    const next = waits.length ? text : entry.original;
    for (const name of waits) {
        if (!waiting.has(name)) waiting.set(name, new Set());
        waiting.get(name).add(entry);
    }
    if (next === entry.wanted) return;
    entry.rule.selectorText = next;
    entry.wanted = next;
    entry.now = entry.rule.selectorText;   // 브라우저가 다듬어 돌려준 글
}

function sleepAll() {
    clearTimeout(sleepTimer);
    woken = false;
    const present = new Set();
    for (const el of document.getElementsByTagName('*')) for (const n of namesOf(el)) present.add(n);
    waiting.clear();
    for (const entry of [...entries]) fit(entry, n => present.has(n));
}

function wake(names) {
    const again = new Set();
    for (const name of names) {
        for (const entry of waiting.get(name) ?? []) again.add(entry);
        waiting.delete(name);
    }
    let loose = false;
    for (const entry of again) {
        if (entry.loose) { loose = true; fit(entry, inDocument); continue; }
        // 비싸지 않은 규칙은 한 번 깨면 그대로 둔다: 규칙을 바꿀 때마다 문서 전체를 한 번 다시 계산하므로, 다시 재우는 쪽이 더 든다
        fit(entry, () => true);
        entries.delete(entry);
    }
    if (!loose) return;
    woken = true;
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(() => whenIdle(sleepAll), RESLEEP_MS);
}

const whenIdle = fn => (globalThis.requestIdleCallback ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 0));

function settle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => whenIdle(() => { collect(); sleepAll(); }), SETTLE_MS);
}

function onDocument(records) {
    const found = new Set();
    const look = el => { for (const n of namesOf(el)) if (waiting.has(n)) found.add(n); };
    for (const r of records) {
        if (r.type === 'attributes') { look(r.target); continue; }
        for (const node of r.addedNodes) {
            if (node.nodeType !== 1) continue;
            look(node);
            for (const el of node.getElementsByTagName('*')) look(el);
        }
    }
    if (found.size) wake(found);
    // 다른 채팅을 열려고 채팅을 비운 때: 메시지가 붙기 전에 다시 재운다
    if (woken && records.some(r => r.target.id === 'chat' && r.removedNodes.length) && !document.querySelector('#chat > .mes')) sleepAll();
}

export function start() {
    new MutationObserver(onDocument).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] });
    // 스타일이 붙거나 글이 바뀌면(테마를 바꿀 때) 다시 훑는다. 파일로 오는 것은 다 받은 뒤에
    new MutationObserver(settle).observe(document.head, { childList: true, subtree: true, characterData: true });
    document.head.addEventListener('load', settle, true);
    settle();
}
