// 문단 재생성: 답에서 고른 문단만 모델에게 다시 써 달라고 하고, 받은 글을 그 자리에 넣은 새 스와이프로 저장한다.
// 메시지 ⋯ 메뉴 버튼을 누르면 떠 있는 창이 열린다(PC, 휴대폰 모두 같은 창. 머리를 끌어 옮기고 오른쪽 아래 모서리로 크기를 바꾼다, 자리는 화면 너비별로 기억).
// 마지막 AI 답의 글을 고르면 고른 글 끝에도 버튼이 뜬다(드래그 메뉴 합치기가 켜져 있으면 그 기능이 ⋯ 메뉴로 모음). 누르면 고른 글이 걸친 문단이 체크된 채로 창이 열린다.
// 버튼은 마지막 AI 답에만 보인다: 실리태번은 기본 설정에서 마지막 답만 스와이프를 넘길 수 있어, 다른 답에 넣으면 원래 답으로 돌아갈 수 없다.
// 태번 헬퍼가 없으면 버튼을 띄우지 않는다(요청을 태번 헬퍼로 보내므로).
// 문단은 번역기와 같은 함수로 나눈다(translator/core/split.js). 번역된 답이면 문단마다 지금 번역을 같이 보인다.
// 받은 새 문단이 한국어가 아니고 번역기가 켜져 있으면 받자마자 번역해 보이고(translator/app.js translateDraft, 그대로인 문단은 지금 번역을 씀),
//   넣을 때 그 번역을 그대로 붙인다(다시 번역하지 않음). 번역을 받지 못했으면 넣은 뒤 번역기가 바뀐 문단만 다시 번역한다.
// 요청은 태번 헬퍼로 보낸다(paragraph_regen/request.js). 원래 스와이프는 그대로 둔다.
// 새 스와이프의 답 정보(모델, api, 프리셋 스탬프)는 이번 요청의 것으로 적고, 알 수 없는 토큰 수는 뺀다. 추론(reasoning)은 원래 답 것 그대로.
// 옵션 키: profile(연결 프로필 id 또는 'in_use'), preset(프리셋 이름 또는 'in_use'), translateProfile(번역 연결 프로필 id, ''면 번역기 설정대로), selButton(글을 드래그하면 버튼 띄우기, 기본 켬)
// 겹침: 없음(메시지 메뉴에 버튼 하나와 떠 있는 창 하나만 더함. 고른 문단만 다시 받아 새 스와이프로 넣는 확장은 아직 알려진 것이 없음, 스와이프 여러 개에서 문단을 골라 합치는 확장과는 하는 일이 다름)

import { readySwipes } from '../lib/swipes.js';
import { holdOf } from '../translator/api.js';
import { viewOf, detach, attach } from '../translator/store/message.js';
import { reusable, mark } from '../translator/store/pairs.js';
import { translateAgain, translateDraft, translatorOn } from './translator.js';
import * as req from './paragraph_regen/request.js';
import { readRows as rowsOf, merged, mostlyHangul, freshExtra, rowsInPick } from './paragraph_regen/text.js';
import { dragWith, fit, bucket } from '../lib/window-drag.js';
import * as stScript from '../../../../../script.js';   // isGenerating 은 버전마다 있을 수도 없을 수도 있어서 이름공간으로

const BTN = 'etk_para_regen';
const ROOT = 'etk-prg';
const PICK = 'etk-prg-selbtn';        // 글을 고르면 뜨는 버튼의 id 이자 클래스(selection_menu.js 가 이 id 로 알아봄)
const OFF = 'etk-prg-off';            // body 클래스: 태번 헬퍼가 없어 버튼을 숨김
const PLACE_KEY = 'breeze-paragraph-regen-place';
const MIN = { w: 300, h: 320 };
let api = null, active = false;
let open = null;   // 지금 열린 창의 상태(한 번에 하나)

const ctx = () => api.ctx();
const opts = () => { const o = api.options(); o.profile ??= req.IN_USE; o.preset ??= req.IN_USE; o.translateProfile ??= ''; o.selButton ??= true; return o; };
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const say = (kind, text) => { try { toastr[kind](text); } catch { /* 알림 없는 화면 */ } };

// ── 메시지 버튼 ──

function addButtons() {
    const make = () => {
        const b = document.createElement('div');
        b.className = `mes_button ${BTN} fa-solid fa-rotate interactable`;
        b.title = '문단 재생성';
        b.tabIndex = 0;
        return b;
    };
    for (const extra of document.querySelectorAll('#message_template .extraMesButtons, #chat .mes:not([is_user="true"]) .extraMesButtons')) {
        if (!extra.querySelector(`.${BTN}`)) extra.prepend(make());
    }
}

/** 태번 헬퍼가 있을 때만 버튼을 보인다(태번 헬퍼가 breeze 보다 늦게 켜질 수 있어 앱 준비 뒤, 채팅을 열 때도 다시 본다) */
function syncHelper() { document.body.classList.toggle(OFF, !req.helper()); }

function onClick(e) {
    const btn = e.target.closest?.(`.${BTN}`);
    if (!btn || !active) return;
    const id = Number(btn.closest('.mes')?.getAttribute('mesid'));
    if (Number.isInteger(id)) toggle(id);
}

// ── 문단 ──

const holdFor = message => { try { return holdOf(message); } catch { return []; } };

/** 그 답의 글, 조각, 고를 줄. 보내지 않을 글 규칙은 번역기의 것(번역기가 꺼져 있으면 없음) */
function readRows(message) {
    const text = message.mes ?? '';
    const hold = holdFor(message);
    const read = rowsOf(text, hold);
    // 번역된 답이면 문단마다 그 번역을 같이 보인다(번역기 짝 기록으로 지금 번역문에서 찾음, 못 찾은 문단은 원문만)
    let ko = new Map();
    try {
        if (viewOf(message) !== 'none') ko = reusable(message.extra?.llmt_pairs, message.extra?.display_text, hold);
    } catch { ko = new Map(); }
    for (const row of read.rows) row.ko = ko.get(mark(row.src))?.trim() || '';
    return { text, hold, ...read };
}

// ── 창 ──

const isLast = id => id === (ctx().chat?.length ?? 0) - 1;
const editing = id => Boolean(document.querySelector(`#chat .mes[mesid="${id}"] :is(.edit_textarea, .reasoning_edit_textarea)`));

function toggle(id) {
    if (open && open.id === id) { askClose(); return; }
    show(id);
}

/** 창을 연다. picks(문단 번호)가 있으면 그 문단을 체크해 둔다. 그 답의 창이 이미 열려 있으면 닫지 않고 체크만 바꾼다 */
function show(id, picks = []) {
    if (open && open.id === id && !stale(open)) {
        if (!picks.length) return;
        if (open.busy) { say('info', '문단을 받는 중이에요. 다 받은 뒤에 다시 골라 주세요.'); return; }
        open.picked = new Set(picks);
        paint();
        revealPicked();
        return;
    }
    close();
    const message = ctx().chat?.[id];
    if (!message || message.is_user) return;
    if (!isLast(id)) { say('info', '문단 재생성은 마지막 답에만 쓸 수 있어요.'); return; }
    if (editing(id)) { say('info', '메시지 수정을 먼저 끝내 주세요.'); return; }
    const host = document.createElement('div');
    host.className = `${ROOT} ${ROOT}-win`;
    host.setAttribute('role', 'dialog');
    host.setAttribute('aria-label', '문단 재생성');
    host.tabIndex = -1;
    document.body.append(host);
    const read = readRows(message);
    open = {
        id, message, host, ...read,
        swipe: message.swipe_id ?? 0,
        picked: new Set(picks),
        guidance: '',
        menu: null,             // 펼친 목록: 'profile' | 'preset' | null
        busy: null,             // 보내는 중: { gen, stopped }
        cands: [],              // 받은 후보 [{ texts: Map(n → 글), asked, meta, tr }]
        at: 0,                  // 보고 있는 후보
        error: '',
    };
    host.addEventListener('click', onPanelClick);
    host.addEventListener('input', onPanelInput);
    host.addEventListener('keydown', onPanelKey);
    host.addEventListener('pointerdown', onPointerDown);
    paint();
    place();
    host.focus({ preventScroll: true });
    revealPicked();
}

/** 체크된 첫 문단이 창 안에 보이게 */
function revealPicked() {
    // scrollIntoView 는 창 자체까지 밀어 올려서(창은 넘치는 것을 숨기는 칸) 문단 목록만 직접 옮긴다
    const rows = open?.host.querySelector(`.${ROOT}-rows`), row = rows?.querySelector(`.${ROOT}-row.on`);
    if (!row) return;
    const r = row.getBoundingClientRect(), box = rows.getBoundingClientRect();
    if (r.top < box.top || r.bottom > box.bottom) rows.scrollTop += r.top - box.top - 8;
}

function close() {
    if (!open) return;
    stopBusy();
    for (const cand of open.cands) cand.tr?.abort?.abort();
    open.host.remove();
    open = null;
}

// 자리와 크기: 화면 너비별로 기억(lib/window-drag.js bucket). 처음엔 가운데
function savedPlace() { try { return JSON.parse(localStorage.getItem(PLACE_KEY) || '{}')?.[bucket()] || {}; } catch { return {}; } }
function remember(r) {
    try {
        const all = JSON.parse(localStorage.getItem(PLACE_KEY) || '{}') || {};
        all[bucket()] = { left: r.left, top: r.top, w: r.w, h: r.h };
        localStorage.setItem(PLACE_KEY, JSON.stringify(all));
    } catch { /* 저장소 없음 */ }
}
const putPlace = r => Object.assign(open.host.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });

function place() {
    if (!open) return;
    const s = savedPlace(), narrow = bucket() === 'narrow';
    const w = s.w || (narrow ? innerWidth - 16 : Math.min(560, innerWidth - 48));
    const h = s.h || (narrow ? Math.min(620, innerHeight * 0.8) : Math.min(640, innerHeight - 48));
    putPlace(fit(s.left ?? (innerWidth - w) / 2, s.top ?? (innerHeight - h) / 2, w, h, MIN));
}

function onPointerDown(e) {
    if (!open || e.button !== 0) return;
    const rz = e.target.closest(`.${ROOT}-rz`);
    const head = e.target.closest(`.${ROOT}-head`);
    if (!rz && (!head || e.target.closest('button'))) return;
    e.preventDefault();
    const b = open.host.getBoundingClientRect();
    open.host.classList.add(`${ROOT}-moving`);
    const at = (dx, dy) => (rz ? fit(b.left, b.top, b.width + dx, b.height + dy, MIN) : fit(b.left + dx, b.top + dy, b.width, b.height));
    dragWith({ currentTarget: rz || head, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId },
        (dx, dy) => { if (open) putPlace(at(dx, dy)); },
        (dx, dy) => { if (!open) return; open.host.classList.remove(`${ROOT}-moving`); const r = at(dx, dy); putPlace(r); remember(r); });
}

const pickLine = (kind, icon, label, value) => `
    <button type="button" class="${ROOT}-pick${open.menu === kind ? ' open' : ''}" data-act="menu" data-kind="${kind}" aria-expanded="${open.menu === kind}">
        <i class="fa-solid ${icon} ${ROOT}-ic ${ROOT}-k"></i><span class="${ROOT}-k ${ROOT}-lab">${label}</span><span class="${ROOT}-v">${esc(value)}</span><i class="fa-solid fa-caret-${open.menu === kind ? 'up' : 'down'} ${ROOT}-ic ${ROOT}-k"></i>
    </button>`;

function menuList() {
    const o = opts();
    let items;
    if (open.menu === 'profile') {
        const now = req.currentProfileName();
        items = [{ v: req.IN_USE, t: now ? `지금 연결 (${now})` : '지금 연결' }, ...req.profileList().map(p => ({ v: p.id, t: p.name }))];
    } else {
        items = [{ v: req.IN_USE, t: '지금 프리셋' }, ...req.presetList().map(n => ({ v: n, t: n }))];
    }
    const cur = open.menu === 'profile' ? chosenProfile(o) : chosenPreset(o);
    return `<div class="${ROOT}-list" role="listbox">${items.map(x => `<button type="button" role="option" class="${ROOT}-opt${x.v === cur ? ' cur' : ''}" data-act="choose" data-v="${esc(x.v)}" aria-selected="${x.v === cur}">${esc(x.t)}</button>`).join('')}</div>`;
}

/** 고른 값이 없어졌으면 지금 것으로 */
const chosenProfile = o => (o.profile !== req.IN_USE && req.profileName(o.profile) ? o.profile : req.IN_USE);
const chosenPreset = o => (o.preset !== req.IN_USE && req.presetList().includes(o.preset) ? o.preset : req.IN_USE);

const koLine = text => (text ? `<div class="${ROOT}-ko">${esc(text)}</div>` : '');

function rowHtml(row) {
    const cand = open.cands[open.at];
    const on = open.picked.has(row.n);
    const fresh = cand?.texts.get(row.n);
    let body;
    if (cand && on && fresh !== undefined) {
        const tr = cand.tr;
        const newKo = tr?.state === 'busy' ? '번역하는 중이에요.' : tr?.state === 'done' ? (tr.ko.get(row.n) || '') : tr?.state === 'failed' ? '번역을 받지 못했어요. \'넣기\'를 누르면 다시 번역해요.' : '';
        body = `<div class="${ROOT}-old">${esc(row.src.trim())}${koLine(row.ko)}</div><div class="${ROOT}-new">${esc(fresh)}${koLine(newKo)}</div>`;
    } else if (cand && on && cand.asked.has(row.n)) body = `${esc(row.src.trim())}${koLine(row.ko)}<div class="${ROOT}-miss">이 문단은 받지 못했어요. '다시 받기'를 눌러 주세요.</div>`;
    else body = esc(row.src.trim()) + koLine(row.ko);
    const keep = cand && !on ? ' keep' : '';
    return `<div class="${ROOT}-row${on ? ' on' : ''}" data-act="row" data-n="${row.n}" role="checkbox" aria-checked="${on}" tabindex="0">
        <span class="${ROOT}-chk${on ? '' : ' off'}">${on ? '<i class="fa-solid fa-check"></i>' : ''}</span><div class="${ROOT}-t${keep}">${body}</div></div>`;
}

function paint() {
    if (!open) return;
    const { host } = open;
    const head = `<div class="${ROOT}-head"><div class="${ROOT}-title"><i class="fa-solid fa-rotate ${ROOT}-ic"></i>문단 재생성</div><button type="button" class="${ROOT}-x" data-act="close" title="닫기"><i class="fa-solid fa-xmark ${ROOT}-ic"></i></button></div>`;
    const rz = `<div class="${ROOT}-rz" aria-hidden="true"></div>`;
    if (!req.helper()) {
        host.innerHTML = `${head}<div class="${ROOT}-msg">태번 헬퍼가 있어야 쓸 수 있어요.</div><div class="${ROOT}-end"></div>${rz}`;
        return;
    }
    if (!open.rows.length) {
        host.innerHTML = `${head}<div class="${ROOT}-msg">이 답에는 다시 쓸 문단이 없어요.</div><div class="${ROOT}-end"></div>${rz}`;
        return;
    }
    const o = opts(), got = open.cands.length > 0, busy = Boolean(open.busy);
    const scroll = host.querySelector(`.${ROOT}-rows`)?.scrollTop ?? 0;
    let html = head;
    if (!got) {
        const prof = chosenProfile(o), pre = chosenPreset(o);
        html += `<div class="${ROOT}-use">${pickLine('profile', 'fa-plug', '연결', prof === req.IN_USE ? '지금 연결' : req.profileName(prof))}${pickLine('preset', 'fa-sliders', '프리셋', pre === req.IN_USE ? '지금 프리셋' : pre)}</div>`;
        if (open.menu) html += menuList();
    }
    html += `<div class="${ROOT}-rows${got ? ' got' : ''}">${open.rows.map(rowHtml).join('')}</div>`;
    if (open.error) html += `<div class="${ROOT}-msg err">${esc(open.error)}</div>`;
    // 바라는 점은 후보를 받은 뒤에도 고칠 수 있다('다시 받기'가 그때 적힌 글로 보냄)
    html += `<input type="text" class="${ROOT}-ask" data-act="ask" placeholder="더 바라는 점 (적지 않아도 괜찮아요)" value="${esc(open.guidance)}" ${busy ? 'disabled' : ''}>`;
    const count = open.picked.size;
    // 받는 동안은 받는 중이라는 글과 지난 시간(스트리밍 없이 한 번에 받아서 그동안 화면이 그대로였음)
    const wait = busy ? `<div class="${ROOT}-note ${ROOT}-wait">${waitText()}</div>` : '';
    if (open.askClose) {
        // 넣지 않은 후보가 있을 때 닫기를 누르면 그 자리에서 한 번 묻는다
        html += `<div class="${ROOT}-foot"><div class="${ROOT}-note">받은 문단을 넣지 않고 닫을까요?</div><div class="${ROOT}-btns"><button type="button" class="${ROOT}-btn" data-act="closeno">계속 보기</button><button type="button" class="${ROOT}-btn main" data-act="closeyes">닫기</button></div></div>`;
    } else if (!got) {
        html += `<div class="${ROOT}-foot">${wait || `<div class="${ROOT}-note">문단 ${count}/${open.rows.length} 선택</div>`}<div class="${ROOT}-btns">${busy
            ? `<button type="button" class="${ROOT}-btn" data-act="stop"><i class="fa-solid fa-stop ${ROOT}-ic"></i>멈추기</button>`
            : `<button type="button" class="${ROOT}-btn main" data-act="go" ${count ? '' : 'disabled'}><i class="fa-solid fa-rotate ${ROOT}-ic"></i>재생성</button>`}</div></div>`;
    } else {
        const cand = open.cands[open.at];
        const usable = [...open.picked].some(n => cand.texts.has(n)) && cand.tr?.state !== 'busy';
        html += `<div class="${ROOT}-foot">${wait || `<div class="${ROOT}-cand"><button type="button" class="${ROOT}-ar" data-act="prev" ${open.at > 0 ? '' : 'disabled'} title="이전 후보"><i class="fa-solid fa-chevron-left ${ROOT}-ic"></i></button><b>${open.at + 1}/${open.cands.length}</b><button type="button" class="${ROOT}-ar" data-act="next" ${open.at < open.cands.length - 1 ? '' : 'disabled'} title="다음 후보"><i class="fa-solid fa-chevron-right ${ROOT}-ic"></i></button></div>`}<div class="${ROOT}-btns">${busy
            ? `<button type="button" class="${ROOT}-btn" data-act="stop"><i class="fa-solid fa-stop ${ROOT}-ic"></i>멈추기</button>`
            : `<button type="button" class="${ROOT}-btn" data-act="go" ${count ? '' : 'disabled'}><i class="fa-solid fa-rotate ${ROOT}-ic"></i>다시 받기</button><button type="button" class="${ROOT}-btn main" data-act="apply" ${usable ? '' : 'disabled'}>넣기</button>`}</div></div>`;
    }
    const focused = host.contains(document.activeElement);
    host.innerHTML = html + rz;
    if (focused) host.focus({ preventScroll: true });
    const rows = host.querySelector(`.${ROOT}-rows`);
    if (rows) rows.scrollTop = scroll;
}

const waitText = () => `받는 중이에요 (${Math.max(0, Math.round((Date.now() - (open?.busy?.at || Date.now())) / 1000))}초)`;
/** 받는 동안 1초마다 지난 시간 글만 바꾼다(창을 통째로 다시 그리지 않음) */
function tickWait(state) {
    const timer = setInterval(() => {
        if (open !== state || !state.busy) { clearInterval(timer); return; }
        const el = state.host.querySelector(`.${ROOT}-wait`);
        if (el) el.textContent = waitText();
    }, 1000);
}

/** 사람이 닫을 때(닫기 버튼, Esc, 메시지 버튼을 다시 누름): 넣지 않은 후보가 있으면 먼저 묻는다 */
function askClose() {
    if (!open) return;
    if (!open.cands.length || open.askClose) { close(); return; }
    open.askClose = true;
    paint();
}

function onPanelInput(e) {
    if (open && e.target.matches?.(`.${ROOT}-ask`)) open.guidance = e.target.value;
}

function onPanelKey(e) {
    if (e.isComposing || e.keyCode === 229) {
        e.stopPropagation();
        return;
    }
    if (e.key === 'Escape') { e.stopPropagation(); if (open?.askClose) { open.askClose = false; paint(); } else askClose(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.(`.${ROOT}-row`)) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Enter' && e.target.matches?.(`.${ROOT}-ask`)) { e.preventDefault(); if (open?.picked.size && !open.busy) regenerate(); }
}

function onPanelClick(e) {
    if (!open) return;
    const el = e.target.closest('[data-act]');
    if (!el || !open.host.contains(el)) return;
    e.stopPropagation();
    const act = el.dataset.act;
    if (act === 'close') { askClose(); return; }
    if (act === 'closeyes') { close(); return; }
    if (act === 'closeno') { open.askClose = false; paint(); return; }
    if (act === 'menu') { if (!open.busy) open.menu = open.menu === el.dataset.kind ? null : el.dataset.kind; paint(); return; }
    if (act === 'choose') {
        const o = opts();
        if (open.menu === 'profile') o.profile = el.dataset.v; else o.preset = el.dataset.v;
        api.save();
        open.menu = null;
        paint();
        return;
    }
    if (act === 'row') {
        if (open.busy) return;
        const n = Number(el.dataset.n);
        if (open.picked.has(n)) open.picked.delete(n); else open.picked.add(n);
        paint();
        return;
    }
    if (act === 'go') { regenerate(); return; }
    if (act === 'stop') { stopBusy(); return; }
    if (act === 'prev' && open.at > 0) { open.at--; paint(); return; }
    if (act === 'next' && open.at < open.cands.length - 1) { open.at++; paint(); return; }
    if (act === 'apply') applyPicked();
}

// ── 글을 고르면 뜨는 버튼 ──

let pickBtn = null, lastPick = null, pickRaf = 0, pickWait = 0, pickHold = 0;

/** 마지막 AI 답의 글에서 고른 것. 쓸 수 없는 때(옵션 끔, 태번 헬퍼 없음, 답을 받는 중, 수정 중, 다른 메시지)는 null */
function livePick() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !opts().selButton || !req.helper() || generatingNow()) return null;
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const mes = (node.nodeType === 1 ? node : node.parentElement)?.closest?.('#chat .mes');
    const id = Number(mes?.getAttribute('mesid'));
    const message = mes && ctx().chat?.[id];
    if (!message || message.is_user || message.is_system || !isLast(id) || editing(id)) return null;
    const box = mes.querySelector('.mes_text');
    if (!box || !range.intersectsNode(box)) return null;
    return { id, box, range: range.cloneRange() };
}

/** 고른 글이 걸친 문단 번호(답 글 밖으로 나간 부분은 잘라 냄). 화면이 다시 그려져 고른 자리가 없어졌으면 빈 목록 */
function pickedRows({ id, box, range }) {
    const message = ctx().chat?.[id];
    if (!message || !box.isConnected) return [];
    try {
        const all = document.createRange();
        all.selectNodeContents(box);
        const lengthTo = (node, offset) => { const r = all.cloneRange(); r.setEnd(node, offset); return r.toString().length; };
        const from = range.compareBoundaryPoints(Range.START_TO_START, all) <= 0 ? 0 : lengthTo(range.startContainer, range.startOffset);
        const shown = box.textContent;
        const to = range.compareBoundaryPoints(Range.END_TO_END, all) >= 0 ? shown.length : lengthTo(range.endContainer, range.endOffset);
        return rowsInPick(shown, from, to, readRows(message).rows);
    } catch { return []; }
}

function dropPick() {
    clearTimeout(pickWait);
    pickBtn?.remove();
    pickBtn = null;
}

// 휴대폰은 버튼을 누르는 순간 브라우저가 고른 글을 먼저 풀어서, 누르기 시작한 뒤 잠깐은 마지막으로 고른 글을 쓴다
function holdPick(e) {
    pickHold = Date.now() + 1500;
    if (e.type !== 'touchstart') e.preventDefault();   // 고른 글이 풀리지 않게
    e.stopPropagation();
}

function onPickClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const pick = livePick() || lastPick;
    dropPick();
    lastPick = null;
    if (!pick || !active) return;
    const picks = pickedRows(pick);
    getSelection()?.removeAllRanges();
    show(pick.id, picks);
}

function syncPick() {
    pickRaf = 0;
    clearTimeout(pickWait);
    if (!active) { dropPick(); return; }
    const pick = livePick();
    if (!pick) {
        // 고른 글이 풀렸어도 버튼을 누르는 중이거나, 드래그 메뉴 합치기가 ⋯ 나 메뉴를 띄워 둔 동안은 버튼을 남겨 둔다(그 메뉴에서 이 버튼을 대신 눌러 줌)
        // 고른 글이 다른 데로 옮겨 갔거나 옵션을 껐으면 바로 치움
        const letGo = getSelection()?.isCollapsed === false || !opts().selButton;
        if (pickBtn && !letGo && (Date.now() < pickHold || document.querySelector('.etk-sel-chip, .etk-sel-menu'))) pickWait = setTimeout(syncPick, 300);
        else dropPick();
        return;
    }
    lastPick = pick;
    const rects = pick.range.getClientRects();
    const last = rects[rects.length - 1] || pick.range.getBoundingClientRect();
    const chat = document.getElementById('chat')?.getBoundingClientRect();
    // 고른 글 끝이 채팅 칸 밖으로 스크롤돼 나갔으면 치워 둠
    if (!last.width && !last.height || chat && (last.bottom <= chat.top || last.top >= chat.bottom)) { dropPick(); return; }
    if (!pickBtn) {
        pickBtn = document.createElement('button');
        pickBtn.type = 'button';
        pickBtn.id = PICK;
        pickBtn.className = PICK;
        pickBtn.innerHTML = '<i class="fa-solid fa-rotate"></i><span>문단 재생성</span>';
        for (const t of ['pointerdown', 'mousedown', 'touchstart']) pickBtn.addEventListener(t, holdPick, { passive: false });
        pickBtn.addEventListener('click', onPickClick);
        document.body.append(pickBtn);
    }
    // 고른 글 끝 아래(자리가 없으면 위). 손가락 기기는 고른 글 끝에 달리는 손잡이를 피해 더 아래
    const pad = 8, w = pickBtn.offsetWidth, h = pickBtn.offsetHeight, gap = matchMedia('(pointer: coarse)').matches ? 28 : 6;
    let top = last.bottom + gap;
    if (top + h > innerHeight - pad) top = last.top - h - gap;
    pickBtn.style.left = `${Math.round(Math.min(Math.max(pad, last.right - w / 2), innerWidth - w - pad))}px`;
    pickBtn.style.top = `${Math.round(Math.max(pad, top))}px`;
}
const queuePick = () => { if (active) pickRaf ||= requestAnimationFrame(syncPick); };
// 글자를 칠 때, 채팅이 스크롤될 때마다 오는 이벤트: 띄운 버튼도 고른 글도 없으면 할 일이 없음
function onPickSignal() { if (pickBtn || getSelection()?.isCollapsed === false) queuePick(); }

// ── 보내기 ──

// 실리태번이 답을 받는 중인가(chat_history/edit.js 와 같은 판정)
function generatingNow() {
    return Boolean(typeof stScript.isGenerating === 'function' ? stScript.isGenerating() : stScript.is_send_press);
}

/** 창을 연 뒤에 그 답이 바뀌었나(다른 스와이프로 넘김, 글 고침) */
function stale(state) {
    const message = ctx().chat?.[state.id];
    return message !== state.message || (message.swipe_id ?? 0) !== state.swipe || (message.mes ?? '') !== state.text;
}

/**
 * 재생성의 시작과 끝을 알린다(done_sound.js 가 듣고 알림음을 냄). state: 'start' 뒤에 'done', 'error', 'stopped' 가운데 하나가 꼭 한 번 온다.
 * 사용자가 멈추면 요청을 끊기 전에 'stopping' 을 먼저 보낸다
 */
const tellRegen = state => document.dispatchEvent(new CustomEvent('etk-para-regen', { detail: { state } }));

/** 받는 중이면 멈춘다(멈추기 버튼, 창 닫기) */
function stopBusy() {
    if (!open?.busy || open.busy.stopped) return;
    open.busy.stopped = true;
    tellRegen('stopping');
    req.stop(open.busy.gen);
}

async function regenerate() {
    const state = open;
    if (!state || state.busy || !state.picked.size) return;
    // 본 답을 받는 중이면 보내지 않는다: 다른 연결 프로필을 고르면 보내는 동안 실리태번 연결 자체가 바뀌어 받는 중인 답과 엉킨다
    if (generatingNow()) { say('info', '답을 받는 중에는 문단 재생성을 할 수 없어요. 다 받은 뒤에 눌러 주세요.'); return; }
    if (stale(state)) { say('info', '답이 바뀌어서 창을 닫았어요. 다시 열어 주세요.'); close(); return; }
    let end = 'error';
    tellRegen('start');
    try {
        const cand = await receive(state);
        end = cand.end ?? await translateCandidate(state, cand);
    } finally { tellRegen(end); }
}

/** 고른 문단의 새 글을 받아 후보에 넣는다 → 후보, 못 넣었으면 { end: 'stopped' | 'error' } */
async function receive(state) {
    const o = opts();
    const picked = new Set(state.picked);
    const input = req.buildInput(state.rows.map(r => ({ ...r, picked: picked.has(r.n) })), state.guidance);
    const history = req.historyBefore(ctx().chat, state.id);
    state.busy = { gen: `breeze-regen-${Date.now()}`, stopped: false, at: Date.now() };
    state.error = '';
    state.menu = null;
    state.askClose = false;
    paint();
    tickWait(state);
    try {
        const answer = await req.send({
            profile: chosenProfile(o), preset: chosenPreset(o), history, input,
            generationId: state.busy.gen, isStopped: () => state.busy?.stopped, warn: text => say('warning', text),
        });
        if (state.busy?.stopped || open !== state) return { end: 'stopped' };
        const texts = req.parseAnswer(answer.text, picked);
        if (!texts.size) { state.error = '받은 답에서 고른 문단을 찾지 못했어요. 다시 받아 주세요.'; return { end: 'error' }; }
        const cand = { texts, asked: picked, meta: answer.meta, tr: null };
        state.cands.push(cand);
        state.at = state.cands.length - 1;
        return cand;
    } catch (error) {
        if (state.busy?.stopped) return { end: 'stopped' };
        console.warn('[Breeze] 문단 재생성', error);
        state.error = `받지 못했어요: ${error?.message || error}`;
        return { end: 'error' };
    } finally {
        state.busy = null;
        if (open === state) paint();
    }
}

/**
 * 받은 새 문단이 한국어가 아니고 번역기가 켜져 있으면 바로 번역해 둔다(넣을 때 그대로 붙임).
 * 그 답을 새 글로 바꾼 모습 전체를 번역기에 넘기면, 글이 그대로인 문단은 지금 번역을 쓰고 바뀐 문단만 보낸다.
 * @returns {Promise<'done' | 'error' | 'stopped'>} done = 번역까지 받았거나 번역할 것이 없음
 */
async function translateCandidate(state, cand) {
    const fresh = [...cand.texts.values()].join('\n');
    if (!translatorOn() || !fresh.trim() || mostlyHangul(fresh)) return 'done';
    const { text } = merged(state.pieces, state.rows, cand.asked, cand.texts);
    const abort = new AbortController();
    cand.tr = { state: 'busy', abort };
    if (open === state) paint();
    try {
        const out = await translateDraft(state.message, text, { profileId: opts().translateProfile || '', signal: abort.signal });
        if (abort.signal.aborted) return 'stopped';
        if (!out || out.failed) { cand.tr = { state: 'failed' }; return 'error'; }
        cand.tr = { state: 'done', text, out, ko: newKo(state, cand, text, out) };
        return 'done';
    } catch (error) {
        if (abort.signal.aborted) return 'stopped';
        console.warn('[Breeze] 문단 재생성: 번역', error);
        cand.tr = { state: 'failed' };
        return 'error';
    } finally {
        if (open === state) paint();
    }
}

/**
 * 받은 번역에서 새 문단마다의 번역(새 문단 하나가 여러 문단으로 왔으면 이어 붙임).
 * 짝 기록의 지문은 합친 글에서 나눈 조각의 것이라(앞뒤 빈칸 포함), 합친 글을 다시 나눠 새 문단에 든 조각을 찾는다
 */
function newKo(state, cand, text, out) {
    const byMark = reusable(out.pairs, out.text, state.hold);
    const pieces = rowsOf(text, state.hold).rows;
    const ko = new Map();
    for (const [n, fresh] of cand.texts) {
        const body = fresh.trim();
        const parts = pieces.filter(r => r.src.trim() && body.includes(r.src.trim())).map(r => byMark.get(mark(r.src))?.trim()).filter(Boolean);
        if (parts.length) ko.set(n, parts.join('\n\n'));
    }
    return ko;
}

// ── 넣기: 새 스와이프 ──

async function applyPicked() {
    const state = open;
    if (!state || state.busy) return;
    const cand = state.cands[state.at];
    if (!cand || cand.tr?.state === 'busy') return;
    // 본 답을 받는 중이면 넣지 않는다: 넣기가 채팅을 저장하는데, 받기가 끝날 때의 저장과 겹친다
    if (generatingNow()) { say('info', '답을 받는 중에는 넣을 수 없어요. 다 받은 뒤에 눌러 주세요.'); return; }
    // 그 메시지를 고치는 중이면 넣지 않는다: 고치기 칸이 덮이고, 고치기를 마칠 때 화면 글이 원문으로 저장될 수 있다
    if (editing(state.id)) { say('info', '메시지 수정을 먼저 끝내 주세요.'); return; }
    if (stale(state)) { say('info', '답이 바뀌어서 넣지 못했어요. 창을 다시 열어 주세요.'); close(); return; }
    if (!isLast(state.id)) { say('info', '그사이 새 메시지가 생겨서 넣지 못했어요. 문단 재생성은 마지막 답에만 쓸 수 있어요.'); close(); return; }
    const { text, count } = merged(state.pieces, state.rows, state.picked, cand.texts);
    if (!count) return;
    const c = ctx(), m = state.message, id = state.id;
    const hadTranslation = viewOf(m) !== 'none';
    // 받아 둔 번역은 지금 고른 문단 그대로일 때만 쓴다(받은 뒤 문단을 더 빼거나 넣었으면 글이 달라 쓰지 않음)
    const ready = cand.tr?.state === 'done' && cand.tr.text === text ? cand.tr.out : null;

    readySwipes(m);
    const now = new Date().toISOString();
    const extra = freshExtra(m.extra, cand.meta);
    m.swipes.push(text);
    m.swipe_info.push({ send_date: m.send_date, gen_started: now, gen_finished: now, extra: structuredClone(extra) });
    m.swipe_id = m.swipes.length - 1;
    m.mes = text;
    m.extra = extra;

    // 번역: 받아 둔 번역이 있으면 그대로 붙인다. 없으면 번역기가 돌 때 옛 번역과 짝 기록을 두고 다시 번역(바뀐 문단만 보냄),
    // 번역기가 없거나 번역이 없던 답이면 옛 번역을 뗀다(새 글에 옛 번역이 보이지 않게)
    if (ready) attach(m, { text: ready.text, pairs: ready.pairs, hash: ready.hash });
    const retranslate = !ready && hadTranslation;
    if (!ready && !retranslate) detach(m);

    close();
    c.updateMessageBlock(id, m);
    try { c.swipe?.refresh?.(true, false); } catch { /* 스와이프 버튼 없는 버전 */ }
    await c.saveChat();
    const started = retranslate && translateAgain(m);
    if (retranslate && !started) {
        // 번역기가 꺼져 있었다: 옛 번역을 떼고 다시 그린다
        detach(m);
        c.updateMessageBlock(id, m);
        await c.saveChat();
    }
    if (!started) await c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED, id);
    say('success', `고친 문단 ${count}개를 넣어 새 스와이프(${m.swipe_id + 1}/${m.swipes.length})로 저장했어요.${started ? ' 바뀐 문단을 번역하고 있어요.' : ''}`);
}

// ── 옵션 ──

// 세부 설정: 설정 창 안에 그려짐. 고르는 목록은 줄 아래에 펼치고(창의 연결, 프리셋 줄과 같은 형식), 켜고 끄는 것은 다른 기능의 세부 설정처럼 왼쪽 체크칸(설정 창의 .etk-tick 모양. 체크칸에 etk-check 클래스를 붙이면 설정 창이 기능 자체를 끄는 스위치로 받으니 붙이지 않음)
export function options(box, a) {
    const o = a.options();
    o.translateProfile ??= '';
    o.selButton ??= true;
    const root = document.createElement('div');
    root.className = `${ROOT} ${ROOT}-opts`;
    let menu = false;
    const row = (name, desc, control) => `<div class="${ROOT}-orow"><div class="${ROOT}-otext"><div class="${ROOT}-oname">${name}</div><div class="${ROOT}-odesc">${desc}</div></div>${control}</div>`;
    const draw = () => {
        const list = req.profileList();
        const cur = list.some(p => p.id === o.translateProfile) ? o.translateProfile : '';
        const items = [{ v: '', t: '번역기 설정대로' }, ...list.map(p => ({ v: p.id, t: p.name }))];
        const pick = `<button type="button" class="${ROOT}-pick${menu ? ' open' : ''}" data-act="menu" aria-expanded="${menu}" aria-label="번역 연결"><span class="${ROOT}-v">${esc(items.find(x => x.v === cur).t)}</span><i class="fa-solid fa-caret-${menu ? 'up' : 'down'} ${ROOT}-ic ${ROOT}-k"></i></button>`;
        // 목록 높이: 줄 수만큼, 많으면 열 줄까지 보이고 그 안에서 스크롤(창의 목록은 네 줄 높이라 연결 프로필이 많으면 좁았음)
        const choices = menu ? `<div class="${ROOT}-list" role="listbox" style="height: min(${items.length * 34 + 2}px, 342px, 50vh)">${items.map(x => `<button type="button" role="option" class="${ROOT}-opt${x.v === cur ? ' cur' : ''}" data-act="choose" data-v="${esc(x.v)}" aria-selected="${x.v === cur}">${esc(x.t)}</button>`).join('')}</div>` : '';
        const check = `<label class="${ROOT}-orow ${ROOT}-ocheck"><span class="etk-tick"><input type="checkbox" data-k="selButton"${o.selButton ? ' checked' : ''}><span class="etk-tick-mark" aria-hidden="true"></span></span>
            <div class="${ROOT}-otext"><div class="${ROOT}-oname">글을 드래그하면 버튼 띄우기</div><div class="${ROOT}-odesc">마지막 답의 글을 드래그하면 문단 재생성 버튼이 떠요</div></div></label>`;
        root.innerHTML = row('번역 연결', '새로 받은 문단을 번역할 때 써요', pick) + choices
            + check;
    };
    root.addEventListener('click', e => {
        const el = e.target.closest('[data-act]');
        if (!el) return;
        if (el.dataset.act === 'choose') { o.translateProfile = el.dataset.v; a.save(); }
        menu = el.dataset.act === 'menu' && !menu;
        draw();
        root.querySelector(`.${ROOT}-pick`)?.focus();
    });
    root.addEventListener('change', e => {
        if (!e.target.matches?.('[data-k="selButton"]')) return;
        o.selButton = e.target.checked;
        a.save();
        queuePick();
    });
    draw();
    box.replaceChildren(root);
}

// ── 켜고 끄기 ──

// 채팅이 바뀌면 버튼을 치우고 다시 본다(화면은 그대로인데 이벤트만 다시 오는 때가 있어, 고른 글이 그대로면 버튼을 다시 띄움)
function onChatChanged() { close(); syncHelper(); dropPick(); lastPick = null; queuePick(); }
function onMessageGone() { if (open && stale(open) && !open.busy) close(); }
function onAppReady() { syncHelper(); }
function onResize() { if (open) place(); }

export function start(a) {
    api = a;
    active = true;
    addButtons();
    syncHelper();
    document.addEventListener('click', onClick);
    addEventListener('resize', onResize);
    document.addEventListener('selectionchange', onPickSignal);
    document.getElementById('chat')?.addEventListener('scroll', onPickSignal, { passive: true });
    document.dispatchEvent(new Event('etk-buttons-changed'));
    const { eventSource, eventTypes } = ctx();
    eventSource.on(eventTypes.CHAT_CHANGED, onChatChanged);
    eventSource.on(eventTypes.APP_READY, onAppReady);
    eventSource.on(eventTypes.GENERATION_STARTED, queuePick);
    for (const t of [eventTypes.MESSAGE_DELETED, eventTypes.MESSAGE_SWIPED, eventTypes.MESSAGE_EDITED]) eventSource.on(t, onMessageGone);
    req.restorePending();
}

export function stop() {
    active = false;
    close();
    document.removeEventListener('click', onClick);
    removeEventListener('resize', onResize);
    document.removeEventListener('selectionchange', onPickSignal);
    document.getElementById('chat')?.removeEventListener('scroll', onPickSignal);
    cancelAnimationFrame(pickRaf); pickRaf = 0;
    dropPick(); lastPick = null;
    document.querySelectorAll(`.${BTN}`).forEach(b => b.remove());
    document.body.classList.remove(OFF);
    document.dispatchEvent(new Event('etk-buttons-changed'));
    try {
        const { eventSource, eventTypes } = ctx();
        eventSource.removeListener(eventTypes.CHAT_CHANGED, onChatChanged);
        eventSource.removeListener(eventTypes.APP_READY, onAppReady);
        eventSource.removeListener(eventTypes.GENERATION_STARTED, queuePick);
        for (const t of [eventTypes.MESSAGE_DELETED, eventTypes.MESSAGE_SWIPED, eventTypes.MESSAGE_EDITED]) eventSource.removeListener(t, onMessageGone);
    } catch { /* 이미 뗌 */ }
}
