// 같은 일을 하는 쪽이 누구인지 찾기: 쉬는 중 표시에 '누가'를 채운다.
// 이름은 코드에 적지 않고 실행 중에 읽는다(확장은 그 폴더의 manifest.json display_name, 테마는 지금 테마 이름).
// 돌려주는 값: { kind: 'ext' | 'theme' | 'core' | 'unknown', name }. 못 찾으면 unknown(스크립트가 화면만 바꾼 경우 흔적이 안 남음).
import { deepStack, stackUrls, OWN_FOLDER, OWN_ROOT } from './core_caller.js';
import { swapIn } from './wrap.js';
const OWN = OWN_FOLDER || 'breeze';
const UNKNOWN = { kind: 'unknown', name: '' };

// 확장 폴더의 manifest.json: 폴더마다 한 번만 받는다(이름 찾기와 시작 파일 찾기가 같이 씀). 못 받으면 null
const manifests = new Map();
const extensionBase = (folder, builtIn) => `/scripts/extensions/${builtIn ? '' : 'third-party/'}${encodeURIComponent(folder)}/`;
function manifestOf(folder, builtIn = false) {
    const key = (builtIn ? 'core:' : '') + folder;
    if (!manifests.has(key)) manifests.set(key, fetch(`${extensionBase(folder, builtIn)}manifest.json`).then(r => (r.ok ? r.json() : null)).catch(() => null));
    return manifests.get(key);
}

export async function extensionName(folder, builtIn = false) {
    return (await manifestOf(folder, builtIn))?.display_name || folder;
}

// 확장(폴더)의 시작 파일(manifest 의 js)에 그 글이 있나: 그 확장이 그 설정을 가졌는지 볼 때. 묶어 만든 확장은 설정 화면 글도 시작 파일 안에 든다
export async function extensionHas(folder, text) {
    try {
        const base = extensionBase(folder, false);
        const m = await manifestOf(folder);
        if (!m?.js) return false;
        return (await (await fetch(new URL(m.js, location.origin + base), { cache: 'force-cache' })).text()).includes(text);
    } catch { return false; }
}

// 파일 주소 하나 → 누구 것인지. breeze 자신은 null(건너뜀).
// 실리태번 안에 든 확장(/scripts/extensions/<이름>/, 정규식, 빠른 답 등)은 kind 'ext' 그대로 두고 builtIn: true 를 붙인다(예전에 쓰던 곳은 그대로).
// 받는 사람 기준(실리태번 기본 + breeze 만)에선 이것도 실리 기본이라, 알릴지는 isOther(아래)로 가른다
export async function fromUrl(url) {
    const path = String(url || '').replace(/^https?:\/\/[^/]+/, '');
    const third = path.match(/\/scripts\/extensions\/third-party\/([^/]+)\//);
    if (third) {
        const folder = decodeURIComponent(third[1]);
        return folder === OWN ? null : { kind: 'ext', name: await extensionName(folder), folder };
    }
    const built = path.match(/\/scripts\/extensions\/([^/]+)\//);
    if (built) { const folder = decodeURIComponent(built[1]); return { kind: 'ext', name: await extensionName(folder, true), folder, builtIn: true }; }
    if (/^\/(css\/|style\.css|scripts\/|script\.js|lib\/)/.test(path)) return { kind: 'core', name: '' };
    return undefined;   // 주소로는 모름
}

// 알릴 상대인지: 따로 깐 확장이나 테마만. 실리태번 자체, 실리태번 안에 든 확장(builtIn), breeze(null), 모름은 아님
export const isOther = (w) => !!w && ((w.kind === 'ext' && !w.builtIn) || w.kind === 'theme');
// 따로 깐 확장(테마는 아님)인지
export const isThirdParty = (w) => !!w && w.kind === 'ext' && !w.builtIn && !!w.folder;
// 실리태번 자체거나 실리태번 안에 든 확장인지(알리지 않을 쪽). 예전엔 안에 든 확장에 folder 가 없어 '!folder' 로 가렸는데,
// fromUrl 이 안에 든 확장에도 folder 와 builtIn 을 붙이게 바뀐 뒤로 그 가림이 안 먹어 실리태번 안 확장을 다른 쪽으로 알렸음
export const isCoreOrBuiltIn = (w) => !!w && (w.kind === 'core' || (w.kind === 'ext' && (!!w.builtIn || !w.folder)));

// 부른 코드의 파일 주소(오류 스택)에서 breeze 가 아닌 가장 가까운 쪽
// 기록에서 누구인지(위가 가장 가까운 쪽). 규칙 시험(patches/tests/who-tools.test.mjs)으로 맞춘 것:
//  ① 실리태번이 들고 있는 라이브러리 줄(/lib/ jQuery, toastr)은 일한 쪽이 아니라 건너뜀(남의 확장이 jQuery 로 한 일을 core 로 답했음)
//  ② 맨 아래(처음 시작한) 확장 줄이 남의 확장이면 그 확장. 사이에 낀 감싸개(breeze 것이든 남의 것이든)를 짚지 않게
//  ③ 맨 아래 확장 줄이 breeze 면 예전처럼 breeze 를 뺀 가장 가까운 쪽(breeze 가 시작한 일 안에서 남의 확장이 한 일도 잡게)
//  breeze 가 혼자 한 일(breeze 줄과 라이브러리 줄만)은 unknown(쓰는 곳이 who.kind 를 바로 읽어 null 을 주지 않음)
export async function fromStack(stack) {
    const urls = stackUrls(stack);
    const who0 = await bottomExtension(urls);
    if (who0) return who0;
    let sawLib = false;
    for (const url of urls) {
        if (isVendor(url)) { sawLib = true; continue; }
        const who = await fromUrl(url);
        if (who) return who;
    }
    return sawLib && who0 !== null ? CORE : UNKNOWN;   // breeze 가 시작해 라이브러리만 거친 일은 core 가 아님
}

// 화면 요소에 남은 표시로 찾기(누가 바꿨는지는 바뀐 뒤엔 스택에 안 남지만, 붙여 둔 이름은 그쪽 것에만 있음).
//  ① 클래스: 그 요소 자신의 클래스 중 실리태번 CSS 에는 없고 확장 CSS 파일에만 있는 것 → 그 파일의 주인
//     (부모 클래스까지 보면 실리태번이 CSS 없이 쓰는 클래스 · body 에 붙은 클래스 때문에 엉뚱한 확장을 짚었음)
//  ② data-* 표시: 그 이름을 확장 스크립트(화면에 불러온 파일 + 그 파일이 바로 불러오는 파일)의 글에서 찾음
// 파일을 여럿 읽으므로 '누가'를 화면에 보여 줄 때 한 번만 부를 것(결과는 표시별로 기억)
const markHits = new Map();
const isCore = (sheet) => !!sheet.href && !/\/scripts\/extensions\//.test(sheet.href) && sheet.href.startsWith(location.origin);
function classOwner(el) {
    const classes = new Set();
    for (const c of el.classList || []) if (!c.startsWith('etk-')) classes.add(c);
    return sheetWithClass(classes);
}
// 실리태번 CSS 에는 없고 확장 CSS 파일에만 있는 클래스가 든 그 파일(시트)
// deep: @import 로 불러온 CSS 파일 안 규칙까지 봄(hiddenBy 만)
function sheetWithClass(classes, deep = false) {
    if (!classes.size) return null;
    const has = (text, c) => new RegExp(`\\.${CSS.escape(c)}(?![\\w-])`).test(text);
    const sheets = [...document.styleSheets].map(sheet => { try { return { sheet, text: [...rulesOf(sheet.cssRules, deep)].map(r => r.selectorText).join('\n') }; } catch { return null; } }).filter(Boolean);
    const core = sheets.filter(x => isCore(x.sheet)), ext = sheets.filter(x => /\/scripts\/extensions\//.test(x.sheet.href || '') && !ours(x.sheet));
    for (const c of classes) {
        if (core.some(x => has(x.text, c))) continue;
        const hit = ext.find(x => has(x.text, c));
        if (hit) return hit.sheet;
    }
    return null;
}
// words 가운데 하나라도 든 확장 스크립트의 주인. limit = 읽을 파일 수
// 켜 둔 확장과 그 파일은 새로고침해야 바뀌므로 같은 낱말의 답은 기억함: 기억하지 않아서 테마를 바꿀 때마다 같은 것을 다시 찾느라 확장 파일을 1,700번 읽었음
const ownerHits = new Map();
function scriptOwner(words, limit = 200) {
    const key = `${limit}|${words.join('|')}`;
    if (!ownerHits.has(key)) {
        const finding = new Promise((resolve, reject) => waiting.push({ words, limit, resolve, reject }));
        ownerHits.set(key, finding);
        finding.catch(() => ownerHits.delete(key));   // 읽다가 오류가 나면 다음에 다시 찾음
        if (!passing) passing = runPasses();
    }
    return ownerHits.get(key);
}
// 켠 직후에는 서로 다른 것을 찾는 일이 몰리는데, 저마다 확장 파일을 처음부터 다 읽었음.
// 그래서 한 번에 한 차례만 훑고, 훑는 동안 들어온 것은 모아서 다음 차례에 한꺼번에 찾음(읽은 글은 들고 있지 않음: 다 합치면 60MB 가 넘음)
const GATHER_MS = 50;
const waiting = [];
let passing = null;
async function runPasses() {
    await new Promise(r => setTimeout(r, GATHER_MS));
    while (waiting.length) {
        const asked = waiting.splice(0);
        try { await searchScripts(asked); } catch (e) { for (const q of asked) q.reject(e); }
    }
    passing = null;
}
async function searchScripts(asked) {
    // 켜 둔 확장의 시작 파일(manifest 의 js)부터
    const { extensionNames } = await import('/scripts/extensions.js');
    const off = new Set(SillyTavern.getContext().extensionSettings.disabledExtensions || []);
    const first = (await Promise.all(extensionNames.filter(n => !off.has(n) && n !== `third-party/${OWN}`).map(async (n) => {
        try { const m = await (await fetch(`/scripts/extensions/${n}/manifest.json`, { signal: AbortSignal.timeout(FILE_WAIT_MS) })).json(); return m.js ? new URL(`/scripts/extensions/${n}/${m.js}`, location.origin).href : null; } catch { return null; }
    }))).filter(Boolean);
    const open = new Set(asked);
    // 그 파일이 불러오는 파일도 두 단계까지(묶어 만든 확장은 본문이 조각 파일에 있음). 다 찾으면 그만 읽음
    await crawl(first, {
        limit: Math.max(...asked.map(q => q.limit)), batch: 12, depth: 2,
        match: async (text, url, count) => {
            for (const q of open) {
                const who = count <= q.limit && q.words.some(w => text.includes(w)) ? await fromUrl(url) : null;
                if (who) q.resolve(who);
                else if (count >= q.limit) q.resolve(UNKNOWN);   // 제 몫을 다 읽었으면 남의 몫을 기다리지 않음
                if (who || count >= q.limit) open.delete(q);
            }
            return open.size === 0;
        },
    });
    for (const q of asked) q.resolve(UNKNOWN);   // 이미 답한 것에는 아무 일도 없음
}
// 파일 주소들에서 시작해 그 파일이 불러오는 파일(상대 경로 import)까지 depth 단계 읽으며 match(글, 주소, 몇 번째 파일)가 값을 돌려주면 그 값.
// limit = 읽을 파일 수, batch = 한 번에 같이 받을 파일 수. 못 찾으면 null. 묶음 사이마다 화면에 차례를 넘김
// 답이 안 오는 파일 하나가 뒤에 줄 선 찾기를 모두 세우지 않게, 이만큼 기다리고 없는 파일로 침
const FILE_WAIT_MS = 30000;
async function crawl(first, { limit, batch, depth: maxDepth, match }) {
    const seen = new Set(first), queue = first.map(u => [u, 0]);
    let read = 0;
    while (queue.length && read < limit) {
        const part = queue.splice(0, batch);
        const texts = await Promise.all(part.map(([url]) => fetch(url, { cache: 'force-cache', signal: AbortSignal.timeout(FILE_WAIT_MS) }).then(r => (r.ok ? r.text() : null)).catch(() => null)));
        for (let i = 0; i < part.length; i++) {
            const [url, depth] = part[i], text = texts[i];
            if (text == null) continue;
            read++;
            const hit = await match(text, url, read);
            if (hit) return hit;
            if (depth < maxDepth) for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+\.js)["']/g)) { const next = new URL(m[1], url).href; if (!seen.has(next)) { seen.add(next); queue.push([next, depth + 1]); } }
        }
        await new Promise(r => setTimeout(r, 0));
    }
    return null;
}
export function fromMarks(el) {
    if (!el) return Promise.resolve(UNKNOWN);
    const marks = [...el.attributes].map(a => a.name).filter(n => n.startsWith('data-') && !n.startsWith('data-etk') && n.length >= 8).sort();
    const key = `${[...el.classList].join('.')}|${marks.join(' ')}|${el.parentElement?.className || ''}`;
    if (!markHits.has(key)) markHits.set(key, (async () => {
        const sheet = classOwner(el);
        if (sheet) return fromSheet(sheet);
        // data-ab-cd 는 코드에서 dataset.abCd 로도 쓰임
        return marks.length ? scriptOwner(marks.flatMap(n => [n, n.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())])) : UNKNOWN;
    })());
    return markHits.get(key);
}
// 클래스만 보고 주인 찾기: 표시(data-*)는 실리태번 요소에도 흔해(data-i18n 등) 엉뚱한 확장으로 짚일 수 있어서, 클래스만 같은 빈 요소로 물음
export const fromClasses = (el) => fromMarks(Object.assign(document.createElement('div'), { className: [...el.classList].join(' ') }));

// 화면 요소를 붙인 쪽을 스택으로 찾기: 그 요소는 이미 붙은 뒤라 흔적이 없으니, 요소를 붙이는 함수를 잠깐 한 겹 거치게 하고
// redraw() 로 다시 그리게 해서 match(요소)에 맞는 요소를 붙이는 순간의 기록을 본다. 확장이 붙인 것을 찾으면 바로, 못 찾으면 ms 뒤 끝냄.
// 감싸는 건 이 짧은 동안만(평소 화면 그리기엔 비용 없음). 그사이 다른 코드가 그 위에 또 씌웠으면 빼지 못하니 지나가게만 둔다
// 부를 때 만듦: 이 파일을 불러오는 모듈을 node 시험에서 열 때 Node, Element 가 없어도 불러오기는 되게
const insertSpots = () => [[Node.prototype, 'insertBefore'], [Node.prototype, 'appendChild'], [Node.prototype, 'replaceChild'], [Element.prototype, 'append'], [Element.prototype, 'prepend'], [Element.prototype, 'replaceWith'], [Element.prototype, 'replaceChildren'], [Element.prototype, 'insertAdjacentElement']];
// whoOf(stack): 기록에서 누구를 볼지(기본은 가장 가까운 쪽 fromStack. 실리태번 함수를 거쳐 붙이는 경우엔 outerCaller 처럼 아래쪽 확장을 볼 수 있음)
export async function fromInsert(match, redraw, ms = 2000, whoOf = fromStack) {
    let found = null, done = null, active = true;
    const over = new Promise(r => { done = r; });
    const check = (nodes) => {
        if (found || !nodes.some(n => n instanceof Element && match(n))) return;
        const stack = deepStack();
        // 확장 파일에서 붙인 것만(실리태번 자체가 다시 그린 줄은 건너뜀)
        whoOf(stack).then(w => { if (!found && w?.kind === 'ext') { found = w; done(); } });
    };
    // swapIn: 이 찾기가 겹쳐 걸려도(버튼을 빨리 두 번 누름 등) 뒤 것이 풀릴 때 앞 것을 되살리지 않음
    const hooks = insertSpots().map(([proto, name]) => {
        const under = proto[name];
        return swapIn(proto, name, function (...args) { if (active) check(args); return under.apply(this, args); });
    });
    try {
        await redraw();
        setTimeout(done, ms);
        await over;
    } catch (e) {
        console.warn('[Breeze] 붙인 쪽 찾기', e);
    } finally {
        active = false;
        for (const h of hooks) h.restore();
    }
    return found || UNKNOWN;
}

// 만든 응답(서버가 아닌 코드가 new Response 로 지은 답)을 누가 만들었나: request() 를 하는 동안만 Response 를 한 겹 거치게 해서
// 지은 응답마다 스택을 적어 두고, request() 가 돌려준 그 응답을 지은 쪽만 본다(그사이 다른 요청에 지어진 응답은 무시)
// out 을 주면 out.res 에 받은 응답, out.error 에 request() 가 던진 오류를 적어 줌(응답을 그대로 쓰는 곳: chat_reload_guard)
export async function fromMadeResponse(request, out = null) {
    const made = new WeakMap();
    let slot = null;
    const spy = new Proxy(window.Response, { construct(target, args, next) { const res = Reflect.construct(target, args, next === spy ? target : next); if (slot.active()) made.set(res, deepStack()); return res; } });
    // swapIn: 두 기능이 동시에 이 찾기를 걸어도 뒤 것이 풀릴 때 앞 것을 되살리지 않음
    slot = swapIn(window, 'Response', spy);
    let res = null;
    try { res = await request(); } catch (e) { if (out) out.error = e; else console.warn('[Breeze] 응답 만든 쪽 찾기', e); } finally { slot.restore(); }
    if (out) out.res = res;
    const stack = res && made.get(res);
    if (!stack) return UNKNOWN;
    const w = await fromStack(stack);
    return w.kind === 'ext' ? w : UNKNOWN;
}

export function theme() {
    const name = String(SillyTavern.getContext().powerUserSettings?.theme || '').normalize('NFC');
    return { kind: 'theme', name };
}

// 스타일시트 하나 → 누구 것인지: 테마 CSS(#custom-style) · 확장 파일(주소) · 실리태번 자체 · 그 밖(스크립트가 넣은 <style>)은 unknown
export async function fromSheet(sheet) {
    const node = sheet?.ownerNode;
    if (node?.id === 'custom-style') return theme();
    if (!sheet?.href) return UNKNOWN;
    const known = await fromUrl(sheet.href);
    if (known !== undefined) return known ?? UNKNOWN;
    // 사용자 파일(/user/files/…, css/user.css 로 함께 읽힘)은 주소로 주인을 모름: 그 파일 이름을 코드에 가진 확장(조각 파일까지)
    const file = decodeURIComponent(new URL(sheet.href, location.origin).pathname).match(/\/user\/files\/([^/]+)$/)?.[1];
    return file ? scriptOwner([file]) : UNKNOWN;
}

const ours = (sheet) => { const n = sheet?.ownerNode; return !!(n && ((n.id || '').startsWith('etk-') || (sheet.href || '').includes(`/third-party/${OWN}/`))); };
function* rulesOf(list, deep = false) {
    for (const r of list) {
        if (r instanceof CSSStyleRule) yield r;
        if (r.cssRules) yield* rulesOf(r.cssRules, deep);
        if (deep && r instanceof CSSImportRule && r.styleSheet) { try { yield* rulesOf(r.styleSheet.cssRules, deep); } catch { /* 못 읽는 시트 */ } }
    }
}

// el 에 prop 을 거는 CSS 규칙이 어느 스타일시트에 있는지(breeze 것은 뺌). 인라인 style 이면 스크립트가 건 것이라 unknown.
// test(값)을 주면 그 값일 때만. 창이 열릴 때처럼 가끔 한 번씩만 부를 것(시트를 다 훑음)
export async function styledBy(el, prop, test = (v) => !!v) {
    if (!el) return UNKNOWN;
    if (test(el.style?.getPropertyValue(prop))) return UNKNOWN;
    return (await styledRule(el, prop, test)) ?? UNKNOWN;
}
// styledBy 와 같되 그 값을 거는 규칙이 없으면 null(있는데 주인을 모르면 unknown). 떼어 낸 칸에도 씀(lib/overlap.js)
export async function styledRule(el, prop, test = (v) => !!v) {
    if (!el) return null;
    for (const sheet of [...document.styleSheets].reverse()) {
        if (ours(sheet)) continue;
        let list;
        try { list = sheet.cssRules; } catch { continue; }   // 다른 주소의 시트는 못 읽음
        for (const rule of rulesOf(list)) {
            if (!test(rule.style.getPropertyValue(prop))) continue;
            let hit = false;
            try { hit = el.matches(rule.selectorText); } catch { /* 브라우저가 모르는 선택자 */ }
            if (hit) return fromSheet(sheet);
        }
    }
    return null;
}

// 함수나 글 조각(감싸 바꾼 함수의 글 등)이 든 확장 스크립트의 주인. 짧은 조각은 엉뚱한 파일에도 들어 있어 앞 200자를 씀
// 함수를 넘기면(넓힌 형식): 그 함수 글 중 가장 긴 줄로 찾고, 다른 확장 파일에 없으면 breeze 파일에서(있으면 null), 거기도 없으면 실리태번 본체(core).
// 브라우저 함수(native code)도 core. 글을 넘기면 예전 그대로(다른 확장 파일에서만, 없으면 unknown)
const sourceHits = new Map();   // 조각 → 찾은 결과(Promise): 파일을 여럿 읽으므로 같은 조각은 한 번만
export function fromSource(text) {
    if (typeof text === 'function') return fromFunction(text);
    const piece = String(text || '').slice(0, 200);
    if (piece.length < 40) return Promise.resolve(UNKNOWN);
    if (!sourceHits.has(piece)) sourceHits.set(piece, scriptOwner([piece], 1500));
    return sourceHits.get(piece);
}
const CORE = { kind: 'core', name: '' };
function fromFunction(fn) {
    let text = '';
    try { text = Function.prototype.toString.call(fn); } catch { return Promise.resolve(UNKNOWN); }
    if (/\{\s*\[native code\]\s*\}\s*$/.test(text)) return Promise.resolve(CORE);
    const line = text.split('\n').map(l => l.trim()).sort((a, b) => b.length - a.length)[0] || '';
    const piece = line.slice(0, 200);
    if (piece.length < 24) return Promise.resolve(UNKNOWN);   // 너무 짧은 함수는 어느 파일에나 있을 수 있음
    const key = 'fn:' + piece;
    if (!sourceHits.has(key)) sourceHits.set(key, (async () => {
        const other = await scriptOwner([piece], 1500);
        if (other.kind !== 'unknown') return other;
        return (await ownHas(piece)) ? null : CORE;
    })());
    return sourceHits.get(key);
}
// breeze 파일(시작 파일 + 기능 파일 + 그 파일들이 불러오는 파일) 가운데 그 글이 든 것이 있나
// 기능 id 목록은 index.js 가 시작할 때 넣어 줌(lib 가 features.js 를 부르지 않게). 못 받았으면 시작 파일만
let featureIds = [];
export function knowFeatureIds(ids) { featureIds = ids; }
async function ownHas(piece) {
    const root = ownBase();
    const first = [`${root}index.js`, ...featureIds.map(id => `${root}features/${id}.js`)];
    return !!(await crawl(first, { limit: 600, batch: 12, depth: 3, match: (t) => t.includes(piece) }));
}

// 스택 줄에서 우리 도구(who.js, core_caller.js, wrap.js) 줄을 뺀 주소들
const TOOL_FILES = /\/lib\/(who|core_caller|wrap)\.js$/;
let ownBaseUrl = '';
const ownBase = () => (ownBaseUrl ||= new URL(`/scripts/extensions/third-party/${encodeURIComponent(OWN)}/`, location.origin).href);
const isOwnUrl = (u) => u.startsWith(ownBase());
const toolFree = (stack) => stackUrls(stack).filter(u => !(isOwnUrl(u) && TOOL_FILES.test(u)));
const isVendor = (u) => /^https?:\/\/[^/]+\/lib\//.test(u);   // 실리태번이 들고 있는 남의 라이브러리(jQuery 등): 그 줄은 건너뛰고 부른 쪽을 봄
// 바로 부른 쪽 하나: breeze 면 null, 확장이면 그 확장, 실리태번이면 core. 라이브러리 줄만 있으면 core
async function nearest(urls) {
    for (const u of urls) {
        if (isVendor(u)) continue;
        if (isOwnUrl(u)) return null;
        return (await fromUrl(u)) ?? UNKNOWN;
    }
    return urls.length ? CORE : UNKNOWN;
}

// 새1 outerOf(감싼 손잡이): wrapMethod 로 감싼 함수 위에 다른 쪽이 또 씌웠으면 누구인지.
//   위에 아무도 없으면 null. 있으면 그 위 겹이 우리 함수를 처음 부를 때 스택에서 우리 줄 바로 위 줄의 주인(breeze 면 null).
//   ms 동안 안 불리면(위 겹이 삼켰을 수 있음) 맨 위 함수의 글로 찾음(fromSource)
export async function outerOf(hook, ms = 10000) {
    if (!hook?.covered?.()) return null;
    const top = hook.top();
    const stack = await Promise.race([hook.nextCall(), new Promise(r => setTimeout(() => r(null), ms))]);
    if (stack) return nearest(toolFree(stack));
    return typeof top === 'function' ? fromSource(top) : UNKNOWN;
}

// 새3 listenersOf(이벤트 이름): 실리태번 eventSource 에서 그 이벤트를 듣는 함수마다 주인. breeze 것은 빠지고, 같은 주인은 한 번.
//   돌려주는 값: [{kind, name, folder?, builtIn?}] (실리태번 본체는 core 로 들어감: 알릴지는 isOther 로)
export async function listenersOf(type) {
    const list = SillyTavern.getContext().eventSource?.events?.[type];
    const out = [];
    for (const fn of Array.isArray(list) ? [...list] : []) {
        if (typeof fn !== 'function') continue;
        const w = await fromSource(fn);
        if (w && !out.some(o => o.kind === w.kind && o.name === w.name && o.folder === w.folder)) out.push(w);
    }
    return out;
}

// 새4 fromWrite(대상, 속성, { ms, onWrite }): 그 대상(요소 하나나 일반 객체)의 속성에 잠깐 설정자를 얹어, 쓰는 쪽마다 onWrite({ value, who }).
//   who = breeze 면 null(onWrite 를 안 부름), 확장이면 그 확장, 실리태번이면 core(Promise).
//   scrollTop 이나 scrollLeft 면 그동안 그 요소의 scrollTo, scrollBy 와, 그 안 요소의 scrollIntoView 도 한 겹(설정자를 안 거치는 길).
//   ms 가 지나거나 stop() 을 부르면 원래대로. ms 를 Infinity 로 주면 stop() 까지
//   onWritten(smooth): 누가 썼든(breeze 도) 쓴 바로 뒤에 부름. 누구인지 찾지 않아 가벼움. smooth 는 부드럽게 옮기라고 불렀나
//   같은 대상, 같은 속성을 두 기능이 함께 지켜봐도 설정자는 하나만 얹고 지켜보는 쪽을 셈(전에는 둘이 따로 얹어,
//   먼저 걸고 먼저 끝난 쪽이 뒤 것을 지우고 뒤 것은 끝날 때 앞 것의 설정자를 되살려 새로고침 전까지 남았음)
const writeWatches = new WeakMap();   // 대상 → Map(속성 → { list: Set<onWrite>, off() })
export function fromWrite(target, prop, { ms = 1500, onWrite = () => {}, onWritten = null } = {}) {
    if (!target || typeof target !== 'object') return { stop() {} };
    let byProp = writeWatches.get(target);
    if (!byProp) writeWatches.set(target, byProp = new Map());
    let watch = byProp.get(prop);
    if (!watch) {
        watch = watchWrites(target, prop);
        if (!watch) return { stop() {} };
        byProp.set(prop, watch);
    }
    const mine = { onWrite, onWritten };
    watch.list.add(mine);
    let off = false;
    const stop = () => {
        if (off) return;
        off = true;
        clearTimeout(timer);
        watch.list.delete(mine);
        if (watch.list.size) return;
        byProp.delete(prop);
        watch.off();
    };
    const timer = Number.isFinite(ms) ? setTimeout(stop, ms) : null;
    return { stop };
}
// 설정자를 실제로 얹고 떼는 일(fromWrite 가 대상, 속성마다 한 번). 못 얹는 속성이면 null
function watchWrites(target, prop) {
    const own = Object.getOwnPropertyDescriptor(target, prop);
    let proto = Object.getPrototypeOf(target), desc = own;
    while (!desc && proto) { desc = Object.getOwnPropertyDescriptor(proto, prop); proto = Object.getPrototypeOf(proto); }
    if (desc && desc.configurable === false) return null;
    let value = desc && 'value' in desc ? desc.value : undefined;
    const list = new Set();
    // was: 쓰기 직전 값(누가 알려 오는 건 나중이라 그때는 이미 바뀌어 있음). 제자리 맞추기(앵커 보정)를 가려낼 때 씀
    const seen = (v) => {
        const now = [...list].filter(l => l.onWrite);
        if (!now.length) return;
        const stack = deepStack(); const urls = toolFree(stack);
        if (urls.length && isOwnUrl(urls[0])) return;
        let was; try { was = desc?.get ? desc.get.call(target) : value; } catch { /* 읽기 실패 */ }
        // max: 쓰기 직전에 갈 수 있는 맨 아래(scrollTop 만). 그보다 큰 값을 써도 화면은 여기까지만 감
        const max = prop === 'scrollTop' ? target.scrollHeight - target.clientHeight : undefined;
        nearest(urls).then(w => { if (w) for (const l of now) l.onWrite({ value: v, who: w, was, max }); }).catch(() => {});
    };
    const written = (arg) => { for (const l of [...list]) l.onWritten?.(arg?.behavior === 'smooth'); };
    Object.defineProperty(target, prop, {
        configurable: true, enumerable: desc ? desc.enumerable : true,
        get() { return desc?.get ? desc.get.call(this) : value; },
        set(v) { seen(v); if (desc?.set) desc.set.call(this, v); else value = v; written(); },
    });
    const undo = [];
    if (/^scroll(Top|Left)$/.test(prop) && typeof Element !== 'undefined' && target instanceof Element) {
        for (const name of ['scrollTo', 'scrollBy']) {
            if (typeof target[name] !== 'function') continue;
            const had = Object.getOwnPropertyDescriptor(target, name), base = target[name];
            target[name] = function (...args) { seen(args[0]); const out = base.apply(this, args); written(args[0]); return out; };
            undo.push(() => { if (had) Object.defineProperty(target, name, had); else delete target[name]; });
        }
        const P = Element.prototype, base = P.scrollIntoView;
        const slot = swapIn(P, 'scrollIntoView', function (...args) { const mine = slot.active() && target.contains(this); if (mine) seen(this); const out = base.apply(this, args); if (mine) written(args[0]); return out; });
        undo.push(() => slot.restore());
    }
    return {
        list,
        off() {
            const now = target[prop];
            if (own) Object.defineProperty(target, prop, { ...own, ...('value' in own ? { value: now } : {}) });
            else if (desc && 'value' in desc) Object.defineProperty(target, prop, { ...desc, value: now });
            else delete target[prop];
            for (const u of undo) u();
        },
    };
}

// 새5 fromScripted(이벤트): 그 이벤트를 받는 처리기 안에서 불러, 사람 손이 아니라 스크립트가 일으켰으면(el.click(), jQuery trigger, focus(), blur()) 그 쪽.
//   사람 손이면 { kind: 'user' }. 그 밖은 breeze 면 null, 확장이면 그 확장, 실리태번이면 core.
//   스크립트가 부른 click 이나 focus 는 그 자리에서 처리기를 부르므로, 처리기(맨 위 breeze 파일 줄 묶음) 바로 밑 줄이 부른 쪽이다
export async function fromScripted(e) {
    // 사람 손은 기록이 필요 없어 먼저 거름(스택 뜨기는 비쌈)
    if (e?.isTrusted && !/^(focus|blur|focusin|focusout)$/.test(e.type)) return { kind: 'user', name: '' };
    const urls = toolFree(deepStack());
    let i = 0;
    const handler = urls[0];
    while (i < urls.length && (urls[i] === handler || isVendor(urls[i]))) i++;
    const rest = urls.slice(i);
    if (!rest.length) return { kind: 'user', name: '' };
    return nearest(rest);
}

// 스택 맨 아래(처음 일을 시작한 쪽)의 확장 파일 주인. 사이에 낀 감싸개(알림이나 요청을 감싼 breeze 것이든 남의 것이든)는 보지 않는다.
// 맨 아래 확장이 breeze 면 null(breeze 가 한 일). 확장 파일이 하나도 없으면 실리태번(core), 그것도 없으면 unknown.
// outerCaller 와 다른 점: breeze 가 시작한 일이면 그 위의 남의 감싸개를 짚지 않고 null
export async function fromStarter(stack) {
    // 맨 위의 breeze 줄들은 지금 지켜보는 breeze 자신(붙이기를 감싼 겹 등)이라 뺀다
    const all = stackUrls(stack), top = all.findIndex(u => !u.startsWith(OWN_ROOT));
    if (top < 0) return all.length ? null : UNKNOWN;   // 기록이 모두 breeze 줄이면 breeze 가 한 일
    const urls = all.slice(top);
    if (urls.some(isExtUrl)) return bottomExtension(urls);
    for (const url of urls) { const who = await fromUrl(url); if (who) return who; }
    return UNKNOWN;
}

// 스택에서 맨 처음 부른 쪽(가장 아래)의 breeze 아닌 확장. fetch 같은 함수를 감싼 확장은 기록 위쪽에 끼므로, 요청을 낸 확장은 아래쪽에서 찾는다
export async function outerCaller(stack) {
    return (await bottomExtension(stackUrls(stack), { skipOwn: true })) || UNKNOWN;
}

// 맨 아래(처음 시작한 쪽) 확장 파일의 주인. fromStack, fromStarter, outerCaller 가 같이 씀(셋은 맨 아래가 breeze 일 때 하는 일만 다름).
// skipOwn 이 거짓이면 맨 아래 확장 줄 하나만: breeze 면 null, 확장 줄이 없으면 undefined.
// skipOwn 이 참이면 breeze 줄을 건너뛰고 위로 올라가 처음 나오는 남의 확장(없으면 undefined)
const isExtUrl = (u) => /\/scripts\/extensions\//.test(u);
async function bottomExtension(urls, { skipOwn = false } = {}) {
    const exts = urls.filter(isExtUrl).reverse();
    if (!skipOwn) return exts.length ? fromUrl(exts[0]) : undefined;
    for (const url of exts) { const who = await fromUrl(url); if (who) return who; }
    return undefined;
}

// el 을 안 보이게 하는 CSS 규칙(display none, visibility hidden, opacity 0, 크기 0)이 누구 것인지. breeze 와 실리태번 자체 시트는 뺌.
// 스크립트가 만든 <style> 은 주소가 없어, 붙은 id 를 확장 스크립트 글에서 찾는다. 안 보일 때 한 번만 부를 것(시트를 다 훑음)
const zero = (v) => /^0(px|%|em|rem)?$/.test(v);
const HIDES = { display: v => v === 'none', visibility: v => v === 'hidden' || v === 'collapse', opacity: v => v !== '' && parseFloat(v) === 0, width: zero, height: zero, 'max-width': zero, 'max-height': zero };
// found.sheet 에 찾은 시트를 적어 줌(그 시트가 없어졌는지 나중에 볼 때). stopped() 가 참이면 그만둠
// 규칙이 수만 개면 한 번에 훑는 데 0.5초쯤 걸려, SLICE_MS 마다 화면에 차례를 넘긴다
const SLICE_MS = 8;
export async function hiddenBy(el, found = {}, stopped = () => false) {
    if (!el) return UNKNOWN;
    let began = performance.now(), seen = 0;
    for (const sheet of [...document.styleSheets].reverse()) {
        if (ours(sheet) || isCore(sheet)) continue;
        let list;
        try { list = sheet.cssRules; } catch { continue; }
        for (const rule of rulesOf(list, true)) {
            if (++seen % 100 === 0 && performance.now() - began > SLICE_MS) {
                await new Promise(r => setTimeout(r));
                if (stopped() || !el.isConnected) return UNKNOWN;
                began = performance.now();
            }
            if (!Object.entries(HIDES).some(([prop, hides]) => hides(rule.style.getPropertyValue(prop).trim()))) continue;
            let hit = false;
            try { hit = el.matches(rule.selectorText); } catch { /* 브라우저가 모르는 선택자 */ }
            if (!hit) continue;
            found.sheet = sheet;
            const who = await fromSheet(sheet);
            if (who.kind !== 'unknown') return who;
            // 스크립트가 만든 <style>: 그 규칙의 선택자에 든 클래스가 어느 확장 CSS 파일에 있는지(빠름) → 없으면 붙은 id 를 스크립트 글에서
            const named = sheetWithClass(new Set([...rule.selectorText.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(m => m[1]).filter(c => !c.startsWith('etk-'))), true);
            if (named) return fromSheet(named);
            const id = sheet.ownerNode?.id;
            return id ? scriptOwner([id], 1500) : UNKNOWN;
        }
    }
    return UNKNOWN;
}

// 확장이 등록한 슬래시 명령의 주인(실리태번이 등록할 때 적어 둔 폴더 이름)
export async function commandOwner(cmd) {
    const src = String(cmd?.source || '');
    if (!src) return UNKNOWN;
    if (src.endsWith('.js')) return { kind: 'core', name: '' };
    if (src === OWN) return null;
    return { kind: 'ext', name: await extensionName(src) };
}
