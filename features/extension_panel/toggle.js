// 확장 창 정리의 확장 켜고 끄기와 지우기(휴지통): 목록 줄의 스위치, 쉬는 확장(꺼 둔 확장) 보기.
// 겹침: 없음(따로 켜는 기능이 아니라 확장 창 정리 extension_panel.js 의 일부. 겹침 판정은 그쪽에서 함)
// 실리태번은 확장 코드를 페이지를 열 때만 불러서, 켜고 끈 것은 새로고침해야 적용됨
//   → 누를 때마다 새로고침하지 않고, 바꾼 것을 모아 두었다가 '새로고침해서 적용' 한 번(확장 관리 창이 닫힐 때 한 번 하는 것과 같음).
// 누르면 화면은 바로 바꾸고, 저장은 잠깐 모아 한 번만 함: 저장 한 번이 설정 전체를 올리는 일이라, 하나 켤 때마다 끝나기를 기다리면
// 느린 접속(휴대폰 원격)에서는 표시가 한참 안 바뀌고 그사이 누른 것이 무시됐음. 새로고침은 저장이 끝난 뒤에 함(saveNow).
// 꺼진 확장은 설정 칸이 없어 목록 줄이 없음: 실리태번이 가진 확장 이름 목록과 꺼진 목록(disabledExtensions)으로 따로 보여 줌.
import { matchInto, bare } from './updates.js';
import { OWN_FOLDER } from '../../lib/core_caller.js';

let core = null;                  // /scripts/extensions.js (불러온 뒤)
let i18n = null;                  // /scripts/i18n.js (불러온 뒤)
let user = null;                  // /scripts/user.js (불러온 뒤)
const pairs = new Map();          // 목록 줄 key → 실리태번 확장 이름(third-party/… 또는 기본 기능 이름) | ''
const before = new Map();         // 이번에 켜고 끈 확장 → 바꾸기 전에 켜져 있었는지(다시 원래대로 돌리면 지움)
const want = new Map();           // 눌렀지만 아직 저장하지 않은 것 → 켤지(true) 끌지(false)
const SAVE_WAIT_MS = 1500;        // 마지막으로 누른 뒤 이만큼 기다렸다 저장
let timer = 0, saving = Promise.resolve(true);

export async function load() {
    i18n ??= await import('/scripts/i18n.js');
    user ??= await import('/scripts/user.js');
    return (core ??= await import('/scripts/extensions.js'));
}
export const ready = () => !!core;
const offList = () => SillyTavern.getContext().extensionSettings.disabledExtensions || [];
// 화면 이름은 manifest 의 display_name(실리태번이 페이지를 열 때 꺼진 확장 것까지 읽어 둠). 목록을 그릴 때마다 부르니 한 번만 읽어 둠
const names = new Map();
const displayOf = (n) => { if (!names.has(n) && core) names.set(n, core.getExtensionManifest(n)?.display_name || bare(n)); return names.get(n) || bare(n); };
const isOnNow = (name) => !offList().includes(name);   // 설정에 적힌 것
export const isOn = (name) => want.get(name) ?? isOnNow(name);

// 목록 줄 ↔ 확장 이름 짝짓기(새 버전 표시와 같은 방식, 후보가 둘이면 짝짓지 않아 스위치를 안 붙임).
// 후보는 지금 코드가 돌고 있는 확장 = 페이지를 열 때 켜져 있던 것(이번에 끈 것도 새로고침 전까진 칸이 남아 있고, 이번에 켠 것은 칸이 아직 없음)
const loadedNow = (n, off) => (before.has(n) ? before.get(n) : !off.has(n));
export async function pair(units) {
    const c = await load(), off = new Set(offList());
    const list = c.extensionNames.filter(n => loadedNow(n, off)).map(n => ({ name: n, folder: bare(n), display: displayOf(n) }));
    matchInto(pairs, units, list);
    markSubRows(units);
}

// 한 확장이 칸을 여럿 만들었으면 스위치는 대표 줄 하나에만: 어느 줄을 눌러도 확장 전체가 꺼져서, 하위 기능 줄 이름과 꺼지는 것이 달랐음.
// 대표 줄 = 이름이 그 확장 이름(manifest display_name)과 같은 줄, 없으면 그 확장이 가장 먼저 만든 칸(서버 플러그인이 적은 차례)
const subRows = new Set();   // 스위치를 안 붙일 목록 줄 key
const norm = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const orderOf = (el) => globalThis[Symbol.for('breeze.slotOrderOf')]?.(el) ?? Infinity;
function markSubRows(units) {
    subRows.clear();
    const groups = new Map();
    for (const u of units) {
        const n = pairs.get(u.key);
        if (!n) continue;
        if (!groups.has(n)) groups.set(n, []);
        groups.get(n).push(u);
    }
    for (const [n, list] of groups) {
        if (list.length < 2) continue;
        const want = norm(displayOf(n));
        const main = list.find(u => norm(u.title) === want) || list.reduce((a, b) => (orderOf(b.holder) < orderOf(a.holder) ? b : a));
        for (const u of list) if (u !== main) subRows.add(u.key);
    }
}
export const nameOf = (u) => (subRows.has(u.key) ? '' : pairs.get(u.key) || '');
// 줄이 속한 확장(하위 칸 줄도): 꺼 둔 확장의 줄을 흐리게 할 때
export const ownerOf = (u) => pairs.get(u.key) || '';

// 쉬는 확장: 꺼진 것 + 이번에 켠 것(새로고침 전까진 여기 남겨 켬 표시). display = 원래 이름(찾기에 씀), label = 실리태번이 번역한 이름
export function resting() {
    if (!core) return [];
    return core.extensionNames
        .filter(n => !isOn(n) || before.get(n) === false)
        .map(n => ({ name: n, display: displayOf(n), label: i18n.translate(displayOf(n)), on: isOn(n) }));
}
export const changed = () => before.size;
// 새로고침 줄에 켠 것과 끈 것을 따로 적으려고: before 값이 true(원래 켜짐)면 이번에 끈 것
export function changedCounts() {
    let on = 0, off = 0;
    for (const wasOn of before.values()) { if (wasOn) off++; else on++; }
    return { on, off };
}

/** 켜고 끄기. 표시는 바로 바뀌고(isOn), 저장은 모아서 */
export function toggle(name) {
    if (!name) return;
    const on = !isOn(name);
    if (!before.has(name)) before.set(name, !on);
    else if (before.get(name) === on) before.delete(name);   // 원래 상태로 되돌림: 새로고침할 것에서 뺌
    want.set(name, on);
    clearTimeout(timer);
    timer = setTimeout(saveNow, SAVE_WAIT_MS);
}

/** 모아 둔 것을 지금 저장한다. 앞선 저장이 있으면 끝난 뒤에. 다 저장됐으면 true */
export function saveNow() {
    clearTimeout(timer);
    return (saving = saving.then(store, store));
}

// 지울 수 있는 확장: 따로 설치한 것만. 실리태번에 들어 있는 기능과 breeze 자신은 빼고, 모든 사용자가 같이 쓰는 확장은 관리자만(서버도 막음)
export function canDelete(name) {
    if (!core || !name.startsWith('third-party/') || bare(name) === (OWN_FOLDER || 'breeze')) return false;
    return core.extensionTypes[name] !== 'global' || user.isAdmin();
}
/** 확장 폴더를 지운다. 지우면 실리태번이 1초 뒤 새로고침한다. 지우지 못했으면 false(까닭은 실리태번이 알림으로 띄움) */
export async function remove(name) {
    if (!canDelete(name)) return false;
    if (!await saveNow()) return false;   // 새로고침되므로 모아 둔 켜고 끄기를 먼저 저장
    // 앞에 / 를 붙여 넘김: 실리태번 확장 관리 창이 넘기는 이름과 같은 형식
    return await core.deleteExtension(`/${bare(name)}`) !== false;
}

async function store() {
    if (!want.size) return true;
    const c = await load(), { eventSource, eventTypes, extensionSettings } = SillyTavern.getContext();
    const batch = [...want], turned = batch.filter(([name, on]) => on !== isOnNow(name));
    // 켜거나 끌 때 할 일(manifest 의 hooks)을 적어 둔 확장은 실리태번 함수로만 그 일을 함. 나머지는 목록에 한꺼번에 적고 한 번 저장
    const hooked = turned.filter(([name, on]) => c.getExtensionManifest(name)?.hooks?.[on ? 'enable' : 'disable']);
    const off = new Set(offList());
    for (const [name, on] of turned) if (!hooked.some(h => h[0] === name)) { if (on) off.delete(name); else off.add(name); }
    extensionSettings.disabledExtensions = [...off];
    // 실리태번의 저장은 실패해도 오류를 던지지 않고 알림만 띄움: 저장됐을 때만 오는 신호로 앎
    let saved = false;
    const onSaved = () => { saved = true; };
    eventSource.on(eventTypes.SETTINGS_UPDATED, onSaved);
    try {
        for (const [name, on] of hooked) await (on ? c.enableExtension(name, false) : c.disableExtension(name, false));
        if (!hooked.length) await (await import('/script.js')).saveSettings();
    } catch (err) {
        console.warn('[Breeze] 확장 켜고 끄기 저장', err);
    } finally { eventSource.removeListener(eventTypes.SETTINGS_UPDATED, onSaved); }
    // 저장하는 사이 또 누른 것과 저장하지 못한 것은 남겨 다음에 다시
    if (saved) for (const [name, on] of batch) if (want.get(name) === on) want.delete(name);
    return saved && (!want.size || store());
}

export function reset() { if (want.size) saveNow(); pairs.clear(); subRows.clear(); }
