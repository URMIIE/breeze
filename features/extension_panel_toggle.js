// 확장 창 정리의 확장 켜고 끄기: 목록 줄의 스위치 · 쉬는 확장(꺼 둔 확장) 보기.
// 겹침: 없음(따로 켜는 기능이 아니라 확장 창 정리 extension_panel.js 의 일부. 겹침 판정은 그쪽에서 함)
// 실리태번은 확장 코드를 페이지를 열 때만 불러서, 켜고 끈 것은 새로고침해야 적용됨
//   → 누를 때마다 새로고침하지 않고, 바꾼 것을 모아 두었다가 '새로고침해서 적용' 한 번(확장 관리 창이 닫힐 때 한 번 하는 것과 같음).
// 켜고 끄기와 설정 저장은 실리태번 함수(enableExtension · disableExtension, 새로고침 없이)를 그대로 부름.
// 꺼진 확장은 설정 칸이 없어 목록 줄이 없음: 실리태번이 가진 확장 이름 목록과 꺼진 목록(disabledExtensions)으로 따로 보여 줌.
import { matchInto, bare } from './extension_panel_updates.js';

let core = null;                  // /scripts/extensions.js (불러온 뒤)
const pairs = new Map();          // 목록 줄 key → 실리태번 확장 이름(third-party/… 또는 기본 기능 이름) | ''
const before = new Map();         // 이번에 켜고 끈 확장 → 바꾸기 전에 켜져 있었는지(다시 원래대로 돌리면 지움)
let busy = false;

export async function load() { return (core ??= await import('/scripts/extensions.js')); }
export const ready = () => !!core;
const offList = () => SillyTavern.getContext().extensionSettings.disabledExtensions || [];
// 화면 이름은 manifest 의 display_name(실리태번이 페이지를 열 때 꺼진 확장 것까지 읽어 둠). 목록을 그릴 때마다 부르니 한 번만 읽어 둠
const names = new Map();
const displayOf = (n) => { if (!names.has(n) && core) names.set(n, core.getExtensionManifest(n)?.display_name || bare(n)); return names.get(n) || bare(n); };
export const isOn = (name) => !offList().includes(name);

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

// 쉬는 확장: 꺼진 것 + 이번에 켠 것(새로고침 전까진 여기 남겨 켬 표시). 화면 이름 가나다순
export function resting() {
    if (!core) return [];
    const off = new Set(offList());
    return core.extensionNames
        .filter(n => off.has(n) || before.get(n) === false)
        .map(n => ({ name: n, display: displayOf(n), on: !off.has(n) }))
        .sort((a, b) => a.display.localeCompare(b.display, 'ko', { sensitivity: 'base' }));
}
export const changed = () => before.size;
// 새로고침 줄에 켠 것과 끈 것을 따로 적으려고: before 값이 true(원래 켜짐)면 이번에 끈 것
export function changedCounts() {
    let on = 0, off = 0;
    for (const wasOn of before.values()) { if (wasOn) off++; else on++; }
    return { on, off };
}

export async function toggle(name) {
    if (busy || !name) return;
    busy = true;
    try {
        const c = await load(), on = isOn(name);
        if (!before.has(name)) before.set(name, on);
        if (on) await c.disableExtension(name, false); else await c.enableExtension(name, false);
        if (before.get(name) === !on) before.delete(name);   // 원래 상태로 되돌림: 새로고침할 것에서 뺌
    } catch (err) {
        toastr.error(String(err?.message || err), `${displayOf(name)} 켜고 끄기 실패`);
    } finally { busy = false; }
}

export function reset() { pairs.clear(); subRows.clear(); }
