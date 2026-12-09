// 확장 창 정리의 '설정 칸 없는 확장' 묶음: 켜져 있는데 확장 창에 접히는 칸(목록 줄)이 없는 확장.
// 겹침: 없음(확장 창 정리 extension_panel.js 의 일부)
//
// 목록 줄에는 어느 확장 것인지 적혀 있지 않아, 줄마다 주인을 찾고 주인이 아닌 확장만 남긴다.
//   1. 그 칸의 id 나 클래스를 '만드는' 줄(id="…", .id = '…', class="… …")이 든 확장 파일
//      다른 확장이 그 이름을 찾기만 하는 것(#id, getElementById)은 세지 않음: 꾸미기 확장이 남의 칸 id 를 많이 적어 둬서, 들어 있기만 보면 엉뚱한 확장이 주인이 됐음
//      둘 이상이면 줄 제목에 적힌 버전으로 고름(씬북과 씬북+ 처럼 갈라 만든 확장은 같은 id 를 씀)
//      실리태번 화면에 미리 있는 자리에 기본 확장이 넣는 칸은 그 자리 id 를 쓰는 기본 확장(빠른 답장의 qr_container)
//   2. 1로 못 찾은 줄은 이름 짝짓기(새 버전 표시와 같은 방식). 이름은 실리태번이 번역해 보여 주는 이름까지 견줌('빠른 답장' = Quick Replies)
// 확장 파일은 처음 한 번 읽어 둠(시작 파일, 그 파일이 부르는 파일 네 단계, 설정 화면 html).
import { matchInto, bare } from './extension_panel_updates.js';

const GENERIC = /^(inline-drawer.*|extension_container|extension_settings|extension-block|extensions_block|dark-mode|etk-.*|wide100p|flex-container|flexFlowColumn|menu_button|text_pole|checkbox_label|interactable|fa-.*)$/;
// 파일마다 '만드는' id 와 클래스를 한 번만 뽑아 둠(줄마다 큰 파일에 식을 돌리면 묶어 만든 확장에서 수십 초 걸렸음)
const ID_DEF = /\bid\s*[=:]\s*\\?["'`]([\w-]+)\\?["'`]/g;
const CLASS_DEF = /\bclass(?:Name)?\s*[=:]\s*\\?["'`]([^"'`]*)/g;
const EL_CLASS = /\(\s*["'][\w-]+["']\s*,\s*["']([\w\s-]+)["']/g;   // el('div', 'a b') 꼴
function defsOf(text) {
    const ids = new Set(), classes = new Set();
    for (const m of text.matchAll(ID_DEF)) ids.add(m[1]);
    for (const re of [CLASS_DEF, EL_CLASS]) for (const m of text.matchAll(re)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c);
    return { ids, classes, text };
}

let core = null, i18n = null;
const sources = new Map();   // 확장 이름 → 파일 글을 모은 것(Promise)
const owners = new Map();    // 줄 key → 주인 확장 이름들
let result = null, running = null;

async function read(name) {
    const m = core.getExtensionManifest(name) || {}, base = new URL(`/scripts/extensions/${name}/`, location.origin);
    const seen = new Set(), queue = [];
    if (m.js) queue.push([new URL(m.js, base).href, 0]);
    queue.push([new URL('settings.html', base).href, 9]);
    let all = '', count = 0;
    while (queue.length && count < 80) {
        const [url, depth] = queue.shift();
        if (seen.has(url)) continue;
        seen.add(url); count++;
        const text = await fetch(url, { cache: 'force-cache' }).then(r => (r.ok ? r.text() : '')).catch(() => '');
        all += '\n' + text;
        if (depth < 4) for (const x of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+\.(?:m?js|html))["']/g)) queue.push([new URL(x[1], url).href, depth + 1]);
        for (const x of text.matchAll(/renderExtensionTemplate(?:Async)?\(\s*[^,]+,\s*["'`]([\w-]+)["'`]/g)) queue.push([new URL(`${x[1]}.html`, base).href, 9]);
    }
    return all;
}
const textOf = (name) => { if (!sources.has(name)) sources.set(name, read(name).then(defsOf)); return sources.get(name); };

async function ownerOf(u, names) {
    const ids = [...new Set([u.holder.id, u.drawer.id, ...[...u.drawer.querySelectorAll('[id]')].slice(0, 15).map(e => e.id)].filter(Boolean))];
    if (ids.some(id => /^etk[_-]/i.test(id))) return ['third-party/breeze'];   // breeze 가 붙인 칸(프리셋 스탬프 등)
    const classes = [...new Set([...u.holder.classList, ...u.drawer.classList])].filter(c => !GENERIC.test(c));
    const hits = [];
    for (const n of names) { const d = await textOf(n); if (ids.some(id => d.ids.has(id)) || classes.some(c => d.classes.has(c))) hits.push(n); }
    if (!hits.length) {
        // 실리태번 화면에 미리 있는 자리(qr_container 등)에 기본 확장이 내용을 넣는 칸: 그 자리 id 를 쓰는 기본 확장이 하나면 그것
        const builtIn = [];
        for (const n of names.filter(x => !x.startsWith('third-party/'))) { const { text } = await textOf(n); if (ids.some(id => text.includes(id))) builtIn.push(n); }
        return builtIn.length === 1 ? builtIn : [];
    }
    if (hits.length < 2) return hits;
    // 줄 제목 칸 글 전체에서(확장 창 정리는 버전을 제목에서 떼어 둠)
    const head = `${u.title} ${u.ver || ''} ${u.drawer.querySelector('.inline-drawer-toggle, .inline-drawer-header')?.textContent || ''}`;
    const byVersion = hits.filter(n => { const v = core.getExtensionManifest(n)?.version; return v && head.includes(v); });
    return byVersion.length === 1 ? byVersion : hits;
}

/** 켜진 확장 가운데 목록 줄이 없는 것: [{ name, display }]. 다 찾기 전엔 null */
export const list = () => result;

/** 목록 줄(units)이 바뀌면 다시 셈. 끝나면 onDone() */
export function refresh(units, onDone) {
    const job = (async () => {
        core ??= await import('/scripts/extensions.js');
        i18n ??= await import('/scripts/i18n.js');
        const off = new Set(SillyTavern.getContext().extensionSettings.disabledExtensions || []);
        const names = core.extensionNames.filter(n => !off.has(n));
        await Promise.all(names.map(textOf));   // 확장 파일은 한꺼번에 받음(하나씩 받으면 10초 넘게 걸렸음)
        const listed = new Set(), left = [];
        for (const u of units) {
            if (!owners.has(u.key)) owners.set(u.key, await ownerOf(u, names));
            const own = owners.get(u.key);
            if (own.length) own.forEach(n => listed.add(n)); else left.push(u);
        }
        const displayOf = (n) => core.getExtensionManifest(n)?.display_name || bare(n);
        if (left.length) {
            // 번역된 이름으로 한 번, 남은 줄은 원래 이름으로 한 번
            const pairs = new Map();
            matchInto(pairs, left, names.filter(n => !listed.has(n)).map(n => ({ name: n, folder: bare(n), display: i18n.translate(displayOf(n)) })));
            for (const v of pairs.values()) if (v) listed.add(v);
            const still = left.filter(u => !pairs.get(u.key)), pairs2 = new Map();
            matchInto(pairs2, still, names.filter(n => !listed.has(n)).map(n => ({ name: n, folder: bare(n), display: displayOf(n) })));
            for (const v of pairs2.values()) if (v) listed.add(v);
        }
        result = names.filter(n => !listed.has(n)).map(n => ({ name: n, display: i18n.translate(displayOf(n)) }))
            .sort((a, b) => a.display.localeCompare(b.display, 'ko', { sensitivity: 'base' }));
    })();
    running = job;
    job.then(() => { if (running === job) onDone?.(); }, (err) => console.warn('[Breeze] 설정 칸 없는 확장 찾기', err));
}

export function reset() { result = null; running = null; owners.clear(); }
