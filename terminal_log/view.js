// 터미널 기록 창: 탭(서버, 설정에 넣은 기록 파일), 기록 줄, 찾기, 맨 아래로, 테마.
// PC 와 휴대폰 모두 떠 있는 창(위 줄을 끌어 옮기고 오른쪽 아래 모서리로 크기). 자리와 크기는 둘을 따로 기억한다.
// 창이 열려 있고 탭이 보일 때만 1초마다 지금 탭의 새 줄을 서버 플러그인에 묻는다. 받은 줄은 창을 닫아도 기능을 끌 때까지 남는다.
// 줄 글은 textContent 로만 넣는다(기록에 HTML 이 섞여 있어도 그리지 않게). 서버 창 줄의 ANSI 색은 테마 색 번호(etk-tl-c0..15)로 바꾼다.
// 줄은 .etk-tl-log 의 그림자 영역(shadow root)에 넣는다: 페이지에 :has( 규칙이 많으면(8001 에서 497개) 1만 줄 옆에 20줄만 붙여도
//   0.4초씩 스타일을 다시 셈. 그림자 영역 안은 바깥 규칙이 안 닿아 12ms. 줄 꾸밈은 LINE_CSS 하나로 그 안에 붙인다(색 변수는 창에서 이어받음).
import { dragWith, fit, bucket } from '../lib/window-drag.js';
import { pluginPost, pluginStatus } from '../lib/plugin-api.js';
import { esc, readStore, writeStore } from '../lib/util.js';
import { themeOf, themePicker } from './themes.js';

const POS_KEY = 'breeze.terminalLog.window';
const TAB_KEY = 'breeze.terminalLog.tab';
const MIN_WIDE = { w: 420, h: 260 }, MIN_NARROW = { w: 240, h: 200 };
const minSize = () => (bucket() === 'narrow' ? MIN_NARROW : MIN_WIDE);
const KEEP = 10000;         // 탭마다 남기는 줄 수(서버 플러그인도 서버 창 기록을 이만큼 든다)
const FIRST_PAINT = 800;    // 탭을 열 때 먼저 그리는 끝 줄 수. 앞줄은 그 뒤 BACKFILL 씩 위에 붙인다(1만 줄을 한 번에 그리면 0.8초 멈춤)
const BACKFILL = 1500;
const POLL_MS = 1000;
const NEAR_BOTTOM = 24;     // 이만큼 안이면 맨 아래로 봄(새 줄을 따라 내려감)
const SERVER = 'srv';

const ERRORS = {
    path: '전체 경로를 넣어 주세요. 홈 폴더는 ~ 로 쓸 수 있어요.',
    ext: '끝이 .log 나 .txt 인 파일만 열 수 있어요.',
    missing: '파일을 찾을 수 없어요.',
    admin: '관리자 계정에서만 볼 수 있어요.',
    paused: '서버 기능을 잠시 꺼 둬서 기록을 가져오지 않아요.',
    noplugin: '서버 플러그인을 설치해야 볼 수 있어요. breeze 설정의 서버 플러그인 화면에서 설치할 수 있어요.',
    restart: '새 서버 플러그인을 받아 두었어요. 실리태번 서버를 다시 켜면 볼 수 있어요.',
    oldplugin: '지금 서버 플러그인에는 이 기능이 없어요. 서버 플러그인 화면에서 업데이트하면 볼 수 있어요.',
    net: '서버에 닿지 못했어요. 다시 닿으면 이어서 받아요.',
};

let api = null;
let win = null, logBox = null, offFrame = null, timer = 0, polling = false;
const states = new Map();   // 탭 열쇠 → { lines: [{ s, e, m }], error, loaded, since, boot, pos, ino }
let tabs = [], current = SERVER;
let follow = true, unseen = 0;
let logHeight = 0, sizeWatch = null;
let fillTimer = 0, filling = false;   // 앞줄 붙이는 중
let selfScroll = false;
let lines = null;                     // 줄이 들어가는 그림자 영역(logBox 의 shadowRoot)
const LINE_CSS = `
:host { display: block; }
.etk-tl-ln { min-height: 1.5em; padding: 0 4px; margin: 0 -4px; border-radius: 4px; content-visibility: auto; contain-intrinsic-size: auto 1.5em; }
.etk-tl-errln { color: var(--tl-c9); }
.etk-tl-mark { margin: 4px -4px; color: var(--tl-dim); text-align: center; font-family: var(--mainFontFamily, sans-serif); font-size: 12px; background: var(--tl-soft); }
.etk-tl-hit { background: var(--tl-hit); }
.etk-tl-cur { background: color-mix(in srgb, var(--tl-c3) 34%, transparent); }
.etk-tl-b { font-weight: 700; }
::selection { background: var(--tl-sel); }
${Array.from({ length: 16 }, (_, i) => `.etk-tl-c${i} { color: var(--tl-c${i}); }`).join('\n')}
`;
let lineSheet = null;
const find = { q: '', hits: [], at: -1 };

export function init(a) { api = a; }

function savedPos() { return readStore(POS_KEY, {})?.[bucket()] || {}; }
function remember(patch) {
    const all = readStore(POS_KEY, {}) || {};
    all[bucket()] = { ...(all[bucket()] || {}), ...patch };
    writeStore(POS_KEY, all);
}

/** 설정의 기록 파일 목록에서 탭을 만든다. 경로가 빈 줄은 뺀다 */
function readTabs() {
    const files = Array.isArray(api.options().files) ? api.options().files : [];
    const list = [{ key: SERVER, name: '서버' }];
    for (const f of files) {
        const p = String(f?.path || '').trim();
        if (!p || list.some(t => t.path === p)) continue;
        list.push({ key: `f:${p}`, name: String(f.name || '').trim() || nameFromPath(p), path: p });
    }
    return list;
}
const nameFromPath = (p) => { const parts = p.split(/[\\/]/).filter(Boolean); return parts.length > 1 ? parts.at(-2) : (parts[0] || p); };

function stateOf(key) {
    if (!states.has(key)) states.set(key, { lines: [], error: null, loaded: false });
    return states.get(key);
}

// ── ANSI 색: 글자색(30~37, 90~97)과 굵게만. 나머지 제어 글자는 지운다
const CSI = /\x1b\[[0-9;?]*([A-Za-z])/g;
const SGR = /\x1b\[([0-9;]*)m/;
function paint(node, text) {
    if (!text.includes('\x1b')) { node.textContent = text; return; }
    const clean = text.replace(CSI, (m, c) => (c === 'm' ? m : ''));
    let fg = -1, bold = false;
    for (const piece of clean.split(/(\x1b\[[0-9;]*m)/)) {
        const sgr = piece.match(SGR);
        if (sgr) { [fg, bold] = applySgr(sgr[1], fg, bold); continue; }
        if (!piece) continue;
        if (fg < 0 && !bold) { node.append(piece); continue; }
        const span = document.createElement('span');
        if (fg >= 0) span.className = `etk-tl-c${fg}`;
        if (bold) span.classList.add('etk-tl-b');
        span.textContent = piece;
        node.append(span);
    }
}
function applySgr(params, fg, bold) {
    const codes = params === '' ? [0] : params.split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
        const c = codes[i];
        if (c === 0) { fg = -1; bold = false; } else if (c === 1) bold = true;
        else if (c === 22) bold = false;
        else if (c === 39) fg = -1;
        else if (c >= 30 && c <= 37) fg = c - 30;
        else if (c >= 90 && c <= 97) fg = c - 90 + 8;
        else if (c === 38 || c === 48) i += codes[i + 1] === 5 ? 2 : 4;   // 256색, 트루컬러는 건너뜀
    }
    return [fg, bold];
}

function lineNode(l) {
    const div = document.createElement('div');
    div.className = 'etk-tl-ln';
    if (l.e) div.classList.add('etk-tl-errln');
    if (l.m) { div.classList.add('etk-tl-mark'); div.textContent = l.s; return div; }
    paint(div, l.s || ' ');
    return div;
}

// ── 그리기
const nodesOf = (list) => { const frag = document.createDocumentFragment(); for (const l of list) frag.append(lineNode(l)); return frag; };
function renderAll() {
    if (!logBox) return;
    clearTimeout(fillTimer);
    const st = stateOf(current);
    let left = Math.max(0, st.lines.length - FIRST_PAINT);
    const older = st.lines.slice(0, left);   // 지금 들고 있는 앞줄(붙이는 사이 st.lines 가 잘려도 이 목록으로)
    lines.replaceChildren(nodesOf(st.lines.slice(left)));
    renderNotice();
    follow = true; unseen = 0;
    logBox.scrollTop = logBox.scrollHeight;
    filling = left > 0;
    const done = () => { filling = false; trimTop(); refindAll(); };
    if (!filling) { refindAll(); renderBottom(); return; }
    renderBottom();
    const box = logBox;
    const step = () => {
        if (logBox !== box) return;
        const from = Math.max(0, left - BACKFILL);
        const h = box.scrollHeight, top = box.scrollTop;
        lines.prepend(nodesOf(older.slice(from, left)));
        left = from;
        // 보던 자리 지키기: 따라가는 중이면 맨 아래, 아니면 위에 붙은 높이만큼 내림
        // 내가 옮긴 스크롤은 사람이 올린 것으로 보지 않음(아래 줄이 실제 높이로 그려지며 맨 아래에서 잠깐 벗어나도 따라가기 유지)
        selfScroll = true;
        box.scrollTop = follow ? box.scrollHeight : top + (box.scrollHeight - h);
        if (left > 0) fillTimer = setTimeout(step, 0); else done();
    };
    fillTimer = setTimeout(step, 0);
}
function trimTop() {
    if (!logBox || filling || selectingInLog()) return false;
    let trimmed = false;
    while (lines.childElementCount > KEEP) { lines.firstElementChild.remove(); trimmed = true; }
    return trimmed;
}

/** 오류 줄은 기록 위에 붙고, 줄이 하나도 없으면 빈 상태 글 */
function renderNotice() {
    const st = stateOf(current);
    const box = win.querySelector('.etk-tl-notice');
    const tab = tabs.find(t => t.key === current);
    if (st.error) {
        box.hidden = false;
        box.className = 'etk-tl-notice etk-tl-bad';
        box.innerHTML = `<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>${esc(ERRORS[st.error] || ERRORS.net)}${tab?.path ? `<br><code>${esc(tab.path)}</code>` : ''}</span>`;
    } else if (st.loaded && !st.lines.length) {
        box.hidden = false;
        box.className = 'etk-tl-notice';
        box.innerHTML = `<i class="fa-solid fa-terminal" aria-hidden="true"></i><span>${current === SERVER ? '아직 기록이 없어요. 서버 플러그인이 켜진 뒤 서버 창에 찍힌 줄부터 보여요.' : '아직 기록이 없어요. 파일에 줄이 붙으면 여기에 보여요.'}</span>`;
    } else if (!st.loaded) {
        box.hidden = false;
        box.className = 'etk-tl-notice';
        box.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i><span>기록을 가져오는 중이에요</span>';
    } else box.hidden = true;
}

const selectingInLog = () => {
    const s = lines?.getSelection ? lines.getSelection() : getSelection();
    return !!(s && !s.isCollapsed && (lines?.contains(s.anchorNode) || logBox?.contains(s.anchorNode)));
};

function appendLines(added) {
    if (!logBox || !added.length) return;
    // 처음 받은 큰 묶음(창을 열 때 1만 줄)은 renderAll 로: 끝 줄부터 그리고 앞줄은 나눠 붙임(줄은 이미 states 에 있음)
    if (!lines.childElementCount && added.length > FIRST_PAINT) { renderAll(); return; }
    const frag = document.createDocumentFragment();
    const nodes = added.map(lineNode);
    frag.append(...nodes);
    lines.append(frag);
    // 앞쪽 줄 덜어내기: 글자를 고르는 중엔 고른 곳이 흔들리지 않게 미룬다
    const trimmed = trimTop();
    if (find.q && !filling) { if (trimmed) refindAll(); else for (const n of nodes) if (matches(n)) { n.classList.add('etk-tl-hit'); find.hits.push(n); } renderFindCount(); }
    if (follow) logBox.scrollTop = logBox.scrollHeight;
    else unseen += added.length;
    renderBottom();
}

function renderBottom() {
    const b = win?.querySelector('.etk-tl-bottom');
    if (!b) return;
    b.hidden = follow;
    b.querySelector('span').textContent = unseen ? `맨 아래로 (새 줄 ${unseen})` : '맨 아래로';
}

function onScroll() {
    if (selfScroll) { selfScroll = false; if (follow) logBox.scrollTop = logBox.scrollHeight; return; }
    // 창 높이가 바뀌며 생긴 스크롤(테마 줄 열기, 폰 칸 높이 바꾸기)은 사람이 올린 것이 아니라 따라가기를 끄지 않음
    if (logBox.clientHeight !== logHeight) { logHeight = logBox.clientHeight; if (follow) logBox.scrollTop = logBox.scrollHeight; return; }
    const atBottom = logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight < NEAR_BOTTOM;
    if (atBottom === follow) return;
    follow = atBottom;
    if (follow) unseen = 0;
    renderBottom();
}

// ── 받아 오기
function pushLines(st, list) {
    st.lines.push(...list);
    if (st.lines.length > KEEP) st.lines.splice(0, st.lines.length - KEEP);
}

// 주소가 없을 때(404) 까닭: 플러그인이 아예 없음 / 새 판을 받아 두고 아직 안 다시 켬 / 이 기능이 없는 옛 판
const verNum = (v) => String(v || '').split('.').slice(0, 3).reduce((a, n) => a * 1000 + (Number(n) || 0), 0);
async function whyMissing() {
    const d = await pluginStatus();
    if (!d) return 'noplugin';
    return verNum(d.updated) > verNum(d.plugin) ? 'restart' : 'oldplugin';
}

async function fetchServer(st) {
    const res = await pluginPost('terminal-log/server', { since: st.boot ? st.since : 0 });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || (res.status === 404 ? await whyMissing() : 'net') };
    const added = [];
    if (st.boot && data.boot !== st.boot) added.push({ s: '서버를 다시 켰어요', m: true });
    st.boot = data.boot;
    st.since = data.last;
    for (const l of data.lines || []) added.push({ s: l.s, e: l.e });
    return { added };
}

async function fetchFile(st, tab) {
    const res = await pluginPost('terminal-log/file', { path: tab.path, pos: st.pos, ino: st.ino });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || (res.status === 404 ? await whyMissing() : 'net') };
    if (data.error) { st.pos = undefined; st.ino = undefined; return { error: data.error }; }
    const added = [];
    if (st.loaded && data.fresh && st.pos !== undefined) added.push({ s: '파일이 새로 쓰여서 끝부분부터 다시 읽었어요', m: true });
    else if (st.loaded && data.skipped) added.push({ s: '안 보는 사이 많이 늘어서 앞부분은 건너뛰었어요', m: true });
    st.pos = data.pos;
    st.ino = data.ino;
    for (const s of data.lines || []) added.push({ s });
    return { added };
}

async function pollOnce() {
    const key = current, tab = tabs.find(t => t.key === key);
    if (!tab) return;
    const st = stateOf(key);
    let out;
    try { out = key === SERVER ? await fetchServer(st) : await fetchFile(st, tab); } catch { out = { error: 'net' }; }
    const wasError = st.error, wasLoaded = st.loaded;
    st.error = out.error || null;
    st.loaded = true;
    if (out.added?.length) pushLines(st, out.added);
    if (key !== current || !win) return;
    if (out.added?.length) appendLines(out.added);
    if (wasError !== st.error || !wasLoaded || (out.added?.length && st.lines.length === out.added.length)) renderNotice();
}

function schedule(ms = POLL_MS) {
    clearTimeout(timer);
    timer = setTimeout(tick, ms);
}
async function tick() {
    if (!win) return;
    if (document.hidden || polling) return schedule();
    polling = true;
    try { await pollOnce(); } finally { polling = false; }
    schedule();
}
const onVisible = () => { if (!document.hidden && win) schedule(0); };

// ── 찾기
const matches = (n) => n.classList.contains('etk-tl-ln') && n.textContent.toLowerCase().includes(find.q);
function refindAll() {
    for (const n of find.hits) n.classList.remove('etk-tl-hit', 'etk-tl-cur');
    find.hits = [];
    find.at = -1;
    if (find.q && lines) for (const n of lines.children) if (matches(n)) { n.classList.add('etk-tl-hit'); find.hits.push(n); }
    renderFindCount();
}
function renderFindCount() {
    const c = win?.querySelector('.etk-tl-count');
    if (!c) return;
    c.textContent = !find.q ? '' : find.hits.length ? `${find.at < 0 ? 0 : find.at + 1}/${find.hits.length}` : '없음';
}
function jump(step) {
    if (!find.hits.length) return;
    find.hits[find.at]?.classList.remove('etk-tl-cur');
    find.at = find.at < 0 ? (step > 0 ? 0 : find.hits.length - 1) : (find.at + step + find.hits.length) % find.hits.length;
    const n = find.hits[find.at];
    n.classList.add('etk-tl-cur');
    n.scrollIntoView({ block: 'center' });
    renderFindCount();
}
function setFindOpen(open) {
    const bar = win.querySelector('.etk-tl-findbar'), input = bar.querySelector('input');
    bar.hidden = !open;
    win.querySelector('[data-act="find"]').setAttribute('aria-pressed', String(open));
    if (open) { input.focus(); input.select(); return; }
    input.value = '';
    find.q = '';
    refindAll();
}

// ── 창 틀
function place() {
    if (!win) return;
    // 폰도 PC 처럼 떠 있는 창(2026-12-12 사용자 '아래에서올라오는거말고 pc처럼 새로운창으로'). 자리와 크기는 폰과 PC 를 따로 기억
    const narrow = bucket() === 'narrow';
    const s = savedPos();
    const w = s.w || (narrow ? innerWidth - 16 : Math.min(760, innerWidth - 48));
    const h = s.h || (narrow ? Math.round(innerHeight * 0.6) : Math.min(480, innerHeight - 48));
    const r = fit(s.left ?? (innerWidth - w) / 2, s.top ?? (innerHeight - h) / 2, w, h, minSize());
    Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
}

function onPointerDown(e) {
    if (e.button !== 0) return;
    const rz = e.target.closest('.etk-tl-rz');
    const top = e.target.closest('.etk-tl-top');
    if (!rz && (!top || e.target.closest('button, input') || (picking() && e.target.closest('.etk-tl-tabs')))) return;
    e.preventDefault();
    const b = win.getBoundingClientRect();
    win.classList.add('etk-tl-moving');
    const at = (dx, dy) => (rz ? fit(b.left, b.top, b.width + dx, b.height + dy, minSize()) : fit(b.left + dx, b.top + dy, b.width, b.height));
    const put = (r) => Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
    dragWith({ currentTarget: rz || top, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId },
        (dx, dy) => put(at(dx, dy)),
        (dx, dy) => { win?.classList.remove('etk-tl-moving'); const r = at(dx, dy); remember({ left: r.left, top: r.top, w: r.w, h: r.h }); });
}

function frame() {
    win.addEventListener('pointerdown', onPointerDown);
    addEventListener('resize', place);
    place();
    return () => { removeEventListener('resize', place); };
}

// ── 탭과 테마
function renderTabs() {
    const box = win.querySelector('.etk-tl-tabs');
    box.innerHTML = tabs.map(t => `<button type="button" class="etk-tl-tab" data-key="${esc(t.key)}" aria-pressed="${t.key === current}"${t.path ? ` title="${esc(t.path)}"` : ''}>${esc(t.name)}</button>`).join('');
    renderPick();
}
// 폰에서는 탭 줄 대신 지금 탭 이름 버튼 하나만 두고, 누르면 탭들이 그 아래 목록으로 펼쳐진다(탭이 늘어도 창을 잡고 옮길 자리가 남게)
const picking = () => !!win?.classList.contains('etk-tl-picking');
function renderPick() {
    const b = win.querySelector('.etk-tl-pick');
    b.querySelector('span').textContent = tabs.find(t => t.key === current)?.name || '';
    b.querySelector('i').hidden = tabs.length < 2;
    if (tabs.length < 2) setPicking(false);
}
function setPicking(on) {
    win.classList.toggle('etk-tl-picking', on);
    win.querySelector('.etk-tl-pick').setAttribute('aria-expanded', String(on));
    if (on) win.querySelector('.etk-tl-tab[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
}
const onOutside = (e) => { if (picking() && !e.target.closest?.('.etk-tl-tabs, .etk-tl-pick')) setPicking(false); };
const onEscape = (e) => { if (e.key === 'Escape' && picking()) { e.stopPropagation(); setPicking(false); } };
function choose(key) {
    setPicking(false);
    if (key === current) return;
    current = key;
    writeStore(TAB_KEY, key);
    for (const b of win.querySelectorAll('.etk-tl-tab')) b.setAttribute('aria-pressed', String(b.dataset.key === key));
    renderPick();
    renderAll();
    schedule(0);
}
function applyTheme() {
    if (!win) return;
    win.className = win.className.replace(/\betk-tl-t-\w+/g, '').trim();
    win.classList.add(`etk-tl-t-${themeOf(api.options().theme)}`);
}

/** 설정에서 파일 목록이나 테마를 바꾸면 열린 창에도 바로 */
export function refresh() {
    if (!win) return;
    applyTheme();
    tabs = readTabs();
    if (!tabs.some(t => t.key === current)) { current = SERVER; renderAll(); schedule(0); }
    renderTabs();
}

function onClick(e) {
    const tab = e.target.closest('.etk-tl-tab');
    if (tab) return choose(tab.dataset.key);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'pick') setPicking(tabs.length > 1 && !picking());
    else if (act === 'find') setFindOpen(win.querySelector('.etk-tl-findbar').hidden);
    else if (act === 'theme') {
        const row = win.querySelector('.etk-tl-themebar');
        row.hidden = !row.hidden;
        win.querySelector('[data-act="theme"]').setAttribute('aria-pressed', String(!row.hidden));
    } else if (act === 'prev') jump(-1);
    else if (act === 'next') jump(1);
    else if (act === 'bottom') { follow = true; unseen = 0; logBox.scrollTop = logBox.scrollHeight; renderBottom(); }
}

const HTML = `
<div class="etk-tl-top">
  <button type="button" class="etk-tl-pick" data-act="pick" aria-expanded="false" title="기록 고르기"><span></span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
  <div class="etk-tl-tabs" role="toolbar" aria-label="기록 고르기"></div>
  <div class="etk-tl-tools">
    <button type="button" class="etk-tl-icon" data-act="find" aria-pressed="false" aria-label="찾기" title="찾기"><i class="fa-solid fa-magnifying-glass"></i></button>
    <button type="button" class="etk-tl-icon" data-act="theme" aria-pressed="false" aria-label="테마" title="테마"><i class="fa-solid fa-palette"></i></button>
    <button type="button" class="etk-tl-icon" data-act="close" aria-label="닫기" title="닫기"><i class="fa-solid fa-xmark"></i></button>
  </div>
</div>
<div class="etk-tl-themebar" hidden></div>
<div class="etk-tl-findbar" hidden>
  <input type="search" placeholder="찾을 글" aria-label="찾을 글" enterkeyhint="search">
  <span class="etk-tl-count" aria-live="polite"></span>
  <button type="button" class="etk-tl-icon" data-act="prev" aria-label="이전" title="이전"><i class="fa-solid fa-chevron-up"></i></button>
  <button type="button" class="etk-tl-icon" data-act="next" aria-label="다음" title="다음"><i class="fa-solid fa-chevron-down"></i></button>
</div>
<div class="etk-tl-notice" hidden></div>
<div class="etk-tl-log" tabindex="0" aria-label="기록"></div>
<button type="button" class="etk-tl-bottom" data-act="bottom" hidden><i class="fa-solid fa-arrow-down" aria-hidden="true"></i><span>맨 아래로</span></button>
<span class="etk-tl-rz" aria-hidden="true"></span>`;

export function open() {
    if (win) { win.querySelector('.etk-tl-log')?.focus({ preventScroll: true }); return; }
    win = document.createElement('div');
    win.id = 'etk-terminal-log';
    win.className = 'etk-tl';
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', '터미널 기록');
    win.innerHTML = HTML;
    applyTheme();
    document.body.append(win);
    logBox = win.querySelector('.etk-tl-log');
    lines = logBox.attachShadow({ mode: 'open' });
    if (!lineSheet) { lineSheet = new CSSStyleSheet(); lineSheet.replaceSync(LINE_CSS); }
    lines.adoptedStyleSheets = [lineSheet];
    tabs = readTabs();
    const last = readStore(TAB_KEY, SERVER);
    current = tabs.some(t => t.key === last) ? last : SERVER;
    renderTabs();
    themePicker(win.querySelector('.etk-tl-themebar'), api.options().theme, (id) => { api.options().theme = id; api.save(); applyTheme(); });
    win.addEventListener('click', onClick);
    logBox.addEventListener('scroll', onScroll, { passive: true });
    logHeight = logBox.clientHeight;
    sizeWatch = new ResizeObserver(() => { if (!logBox || logBox.clientHeight === logHeight) return; logHeight = logBox.clientHeight; if (follow) logBox.scrollTop = logBox.scrollHeight; });
    sizeWatch.observe(logBox);
    const input = win.querySelector('.etk-tl-findbar input');
    let wait = 0;
    input.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => { find.q = input.value.trim().toLowerCase(); refindAll(); if (find.hits.length) jump(1); }, 150); });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); jump(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); setFindOpen(false); }
    });
    offFrame = frame();
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('pointerdown', onOutside, true);
    win.addEventListener('keydown', onEscape);
    renderAll();
    schedule(0);
}

export function close() {
    if (!win) return;
    clearTimeout(timer);
    clearTimeout(fillTimer);
    filling = false;
    offFrame?.();
    offFrame = null;
    sizeWatch?.disconnect();
    sizeWatch = null;
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('pointerdown', onOutside, true);
    win.remove();
    win = logBox = lines = null;
    find.q = ''; find.hits = []; find.at = -1;
}

/** 기능을 끌 때: 창을 닫고 받아 둔 줄도 버린다 */
export function stop() {
    close();
    states.clear();
}
