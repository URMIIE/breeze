// 확장 창 정리의 새 버전 표시 · 업데이트.
// 겹침: 없음(따로 켜는 기능이 아니라 확장 창 정리 extension_panel.js 의 일부. 겹침 판정은 그쪽에서 함)
// 새 버전 확인은 저장소마다 물어야 해서 시간이 걸림 → 확인 결과를 브라우저에 적어 두고 창을 열 땐 적어 둔 것으로 바로 표시.
//   · 실리태번이 스스로 물은 답(하루 한 번 알림 · '확장 프로그램 관리' 창)은 지나갈 때 받아 적음(따로 묻지 않음)
//   · 실리태번이 안 물은 확장만 하루 한 번, 확장 창을 연 뒤에 뒤에서 물음
// 자리 안 적음: fetch(여러 확장이 늘 감싸는 공용 길이라 겹쳐도 같은 일이 아님. 이 기능이 맡는 것은 주소 몇 개)
import { wrapMethod } from '../../lib/wrap.js';
import { esc, readStore, writeStore } from '../../lib/util.js';
import { pluginPost } from '../../lib/plugin-api.js';

const KEY = 'breeze.extUpdates', FRESH = 20 * 3600 * 1000;
let active = false, fetchHook = null, baseFetch = null, notify = null, exts = null, extsAsk = null, checking = false, checkTimer = 0;
let items = {};   // 폴더 이름 → { up: 최신인지, at: 확인한 때 }
const updating = new Set();
export const bare = (n) => String(n || '').replace(/^\/+/, '').replace(/^third-party\//, '');
const norm = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function read() { items = readStore(KEY, {}) || {}; }
function write() { writeStore(KEY, items); }
function note(name, up) {
    name = bare(name);
    if (!name) return;
    const was = items[name]?.up;
    items[name] = { up: !!up, at: Date.now() };
    write();
    if (was !== !!up) notify?.();
}

// 실리태번이 보내는 새 버전 확인 · 업데이트 요청의 답을 받아 적음(요청은 그대로 지나감)
function hook() {
    if (fetchHook?.active()) return;
    const mine = wrapMethod(window, 'fetch', (base) => { baseFetch = base; return function (input, init) {
        const p = base.apply(this, arguments);
        if (!mine.active()) return p;
        try {
            const url = typeof input === 'string' ? input : input?.url || '';
            const kind = !active ? '' : url.endsWith('/api/extensions/version') ? 'version' : url.endsWith('/api/extensions/update') ? 'update' : '';
            if (kind && typeof init?.body === 'string') {
                const name = JSON.parse(init.body).extensionName;
                p.then(res => (res.ok ? res.clone().json() : null)).then(d => { if (!d) return; if (kind === 'update') note(name, true); else if (typeof d.isUpToDate === 'boolean') note(name, d.isUpToDate); }).catch(() => { /* 답을 못 읽으면 적지 않음(다음 확인 때 다시) */ });
            }
        } catch { /* 우리 일로 요청을 막지 않음 */ }
        return p;
    }; });
    fetchHook = mine;
}

// 깔린 확장(남이 만든 것) 목록: 폴더 이름 · 화면 이름 · 모두가 쓰는 자리에 깔렸는지
async function loadExts() {
    if (exts) return exts;
    return (extsAsk ??= (async () => {
        const { extensionNames, extensionTypes } = await import('/scripts/extensions.js');
        const off = new Set(SillyTavern.getContext().extensionSettings.disabledExtensions || []);
        const list = await Promise.all(extensionNames.filter(n => n.startsWith('third-party/') && !off.has(n)).map(async (n) => {
            let display = '';
            try {
                const m = await (await baseFetch(`/scripts/extensions/${n}/manifest.json`)).json();
                display = m.display_name || '';
                // 영어 이름: 화면 이름이 중국어 등이고 목록 줄은 다른 말로 그리는 확장(화면 이름은 중국어, 칸 id 와 제목은 영어나 한국어)을 칸 id 로 짝짓게
                const en = m.i18n?.en || m.i18n?.['en-us'];
                if (display && en) { const word = (await (await baseFetch(`/scripts/extensions/${n}/${en}`)).json())?.[display]; if (typeof word === 'string') altNames.set(bare(n), word); }
            } catch { /* 이름 없이 */ }
            return { name: bare(n), full: n, display, global: extensionTypes[n] === 'global' };
        }));
        exts = list; extsAsk = null;
        return list;
    })());
}

// 목록 줄 ↔ 확장 폴더 짝짓기. 먼저 서버 플러그인이 페이지 맨 앞에서 적어 둔 칸 주인(그 칸을 넣은 확장, claims-early.js ③)으로.
// 주인을 모르는 칸(플러그인이 꺼졌거나 다시 켜기 전)만 이름으로: 같은 이름 → 한쪽이 다른 쪽을 품음 → 칸 id 에 폴더 이름 → 앞 네 글자가 같음.
// 이름으로 짝지을 땐 후보가 둘이면 짝짓지 않음(엉뚱한 확장을 업데이트하지 않게)
const pairs = new Map();   // 줄 key → 폴더 이름 | ''
const altNames = new Map();   // 폴더 이름 → manifest 영어 번역 이름(loadExts 가 채움, 켜고 끄기 스위치 짝짓기도 씀)
export async function pair(units) { matchInto(pairs, units, await loadExts()); }
const ownerOf = (el) => globalThis[Symbol.for('breeze.slotOwnerOf')]?.(el) || '';
// 짝짓기 본체(켜고 끄기 스위치도 씀): list 항목 = { name: 짝으로 적을 이름, full?: 실리태번 확장 이름(없으면 name), folder?: 견줄 폴더 이름(없으면 name), display }
export function matchInto(map, units, list) {
    // 칸 주인이 적혀 있으면 그대로(한 확장이 칸을 여럿 넣었으면 모두 그 확장)
    for (const u of units) {
        const owner = ownerOf(u.holder);
        const e = owner && list.find(x => (x.full ?? x.name) === owner);
        if (e) map.set(u.key, e.name);
    }
    const taken = new Set(), left = [];
    for (const u of units) { const had = map.get(u.key); if (had) taken.add(had); else left.push(u); }
    const only = (c) => (c.length === 1 ? c[0] : null);
    const free = () => list.filter(e => !taken.has(e.name));
    const folder = (e) => e.folder ?? e.name;
    const short = (n) => norm(n.replace(/^(sillytavern|extension|st)[-_.]/i, ''));
    const steps = [
        (u, t) => only(free().filter(e => norm(e.display) === t || norm(folder(e)) === t)),
        (u, t) => { if (t.length < 2) return null; const c = free().map(e => { const d = norm(e.display); return { e, n: d && (d.includes(t) || t.includes(d)) ? Math.min(d.length, t.length) : 0 }; }).filter(x => x.n >= 2).sort((a, b) => b.n - a.n); return c.length && (c.length === 1 || c[0].n > c[1].n) ? c[0].e : null; },
        (u) => { const ids = norm(`${u.holder.id} ${u.drawer.id}`); return ids ? only(free().filter(e => short(folder(e)).length >= 5 && ids.includes(short(folder(e))))) : null; },
        (u, t) => { const ids = norm(`${u.holder.id} ${u.drawer.id}`); return only(free().filter(e => { const a = norm(altNames.get(bare(folder(e)))); return a.length >= 5 && (a === t || ids.includes(a)); })); },
        (u, t) => (t.length < 4 ? null : only(free().filter(e => norm(e.display).startsWith(t.slice(0, 4))))),
    ];
    for (const step of steps) for (const u of left) {
        if (map.get(u.key)) continue;
        const e = step(u, norm(u.title));
        if (e) { map.set(u.key, e.name); taken.add(e.name); }
    }
    for (const u of left) if (!map.has(u.key)) map.set(u.key, '');
}
export const extOf = (u) => pairs.get(u.key) || '';
export const outdated = (u) => { const n = extOf(u); return !!n && items[n]?.up === false; };
export const isUpdating = (u) => updating.has(extOf(u));
export const isChecking = () => checking;
// 새 버전이 있는 확장 전부(목록에 줄이 없는 확장까지): 폴더 이름 · 화면 이름
export function pending() { return (exts || []).filter(e => items[e.name]?.up === false).map(e => ({ name: e.name, display: e.display || e.name, listed: [...pairs.values()].includes(e.name) })); }

const headers = () => SillyTavern.getContext().getRequestHeaders();
// 서버 플러그인에 한 번에 묻기. 플러그인이 없거나 옛 버전이면 false
async function checkTogether(list) {
    try {
        const res = await pluginPost('ext-versions', { extensions: list.map(e => ({ name: e.name, global: e.global })) });
        if (!res.ok) return false;
        const { versions } = await res.json();
        if (active) for (const v of versions) note(v.name, v.isUpToDate);
        return true;
    } catch { return false; }
}
// 실리태번에 확장마다 묻기. 한 번에 셋씩
async function checkOneByOne(list) {
    let i = 0;
    const worker = async () => {
        while (active && i < list.length) {
            const e = list[i++];
            try {
                const res = await baseFetch('/api/extensions/version', { method: 'POST', headers: headers(), body: JSON.stringify({ extensionName: e.name, global: e.global }) });
                if (res.ok) { const d = await res.json(); if (typeof d.isUpToDate === 'boolean') note(e.name, d.isUpToDate); }
            } catch { /* 이 확장은 다음에 */ }
        }
    };
    await Promise.all([worker(), worker(), worker()]);
}
// 새 버전 확인: force 가 아니면 최근에 확인한 확장은 건너뜀
export async function check(force = false) {
    if (checking || !active) return;
    checking = true; notify?.();
    try {
        const now = Date.now(), list = (await loadExts()).filter(e => force || !items[e.name] || now - items[e.name].at > FRESH);
        if (list.length && !await checkTogether(list)) await checkOneByOne(list);
    } finally { checking = false; notify?.(); }
}
// 확장 창을 연 뒤 조금 있다가(창 여는 일과 겹치지 않게) 하루 치 확인
export function checkSoon() { clearTimeout(checkTimer); checkTimer = setTimeout(() => check(false), 2500); }

// 까닭마다 할 일이 붙어 오는데, 할 일이 같은 까닭이 여럿이면 마지막 까닭 뒤에 한 번만 씀
function reasonLines(causes) {
    return causes.map(({ text, fix }, i) => {
        const saidLater = causes.slice(i + 1).some(next => next.fix === fix);
        return saidLater ? text : `${text} ${fix}`;
    });
}

// 업데이트가 실패하면 실리태번은 'Internal Server Error' 한 줄만 줌 → 서버 플러그인이 그 확장 폴더의 git 상태를 읽어 찾은 까닭과 할 일.
// 플러그인이 없거나 옛 버전이면 null(실리태번 글을 그대로 보임)
async function failReason(e) {
    try {
        const res = await pluginPost('ext-update-why', { extensionName: e.name, global: e.global });
        const causes = res.ok ? (await res.json())?.causes : null;
        return Array.isArray(causes) && causes.length ? reasonLines(causes).map(esc).join('<br>') : null;
    } catch { return null; }
}

// 실리태번 1.20 부터 사설 주소 차단이 켜져 있으면 저장소 주소가 https 가 아니거나 내부 주소인 확장의 업데이트를 403 으로 거절함(extensions.js sendGitError).
// git 상태와 상관없는 거절이라 서버 플러그인에 물으면 엉뚱한 까닭이 나옴 → 이때는 묻지 않고 바로 알림
const REMOTE_BLOCKED = '실리태번의 사설 주소 차단이 이 확장의 저장소 주소를 막았어요. 확장을 지우고 https 주소로 다시 깔아 주세요.';
const remoteBlocked = (status, said) => status === 403 && /private request filter/i.test(said);

async function updateOne(name) {
    const e = (exts || []).find(x => x.name === name);
    if (!e || updating.has(name)) return false;
    updating.add(name); notify?.();
    try {
        const res = await baseFetch('/api/extensions/update', { method: 'POST', headers: headers(), body: JSON.stringify({ extensionName: e.name, global: e.global }) });
        if (!res.ok) {
            const said = (await res.text()) || res.statusText;
            // 까닭이 길어 읽기 전에 사라지지 않게 오래 띄움(15초는 안 잰 값). 까닭이 두 줄일 수 있어 글은 esc 로 걸러내고 줄바꿈만 HTML 로
            const why = remoteBlocked(res.status, said) ? REMOTE_BLOCKED : (await failReason(e)) || esc(said);
            toastr.error(why, esc(`${e.display || e.name} 업데이트 실패`), { escapeHtml: false, timeOut: 15000, extendedTimeOut: 15000 });
            return false;
        }
        note(name, true);
        return true;
    } catch (err) { toastr.error(String(err?.message || err), `${e.display || e.name} 업데이트 실패`); return false; } finally { updating.delete(name); notify?.(); }
}
export async function update(names) {
    let done = 0;
    for (const n of names) if (await updateOne(n)) done++;
    if (done) toastr.success('새로고침하면 적용돼요.', `확장 ${done}개를 업데이트했어요`);
}

export function start(onChange) {
    active = true; notify = onChange;
    read(); hook();
}
// 다른 도구가 그 위에 덧씌웠으면 그대로 두고 쉼(false: 새로고침해야 완전히 꺼짐)
export function stop() {
    active = false; notify = null; clearTimeout(checkTimer);
    const restored = fetchHook ? fetchHook.unwrap() : true;
    fetchHook = null;
    pairs.clear(); exts = null; extsAsk = null;
    return restored;
}
