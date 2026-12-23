// 플로팅 메시지 버튼: 채팅 화면에 늘 떠 있는 버튼 하나. 누르면 고른 메시지 버튼만 펼쳐지고, 그중 하나를 누르면 화면 가운데쯤 보이는 메시지의 진짜 버튼을 눌러 준다.
// 까닭: 메시지 버튼(⋯ 메뉴 등)은 메시지 위쪽에만 있어서, 긴 답은 맨 위로 올라가야 누를 수 있었음.
// 버튼을 복제하지 않고 그 메시지 안의 버튼을 click() 하므로 실리태번, 확장이 건 처리가 그대로 돈다. 메시지 DOM 은 건드리지 않고, 목록을 연 동안 고른 메시지에 표시 클래스 하나만 붙인다.
// 옵션 키: list(펼칠 버튼 종류 이름 차례), known({ 종류: { label, icon, html } } 본 버튼 이름표), place({ narrow|wide: { fx, fy } } 버튼 오른쪽, 아래 여백 px), icon(떠 있는 버튼 아이콘)
// 겹침: 없음(떠 있는 버튼 하나와 그 목록만 더함. 버튼 숨기고 꺼내기의 이름표 기억은 읽기만 함)
import { shareStyle, unshareStyle } from '../lib/util.js';
import { eventGroup } from '../lib/events.js';
import { dragWith, MARGIN, bucket } from '../lib/window-drag.js';
import { keepPlaced } from '../lib/quick-button.js';
import { keyFrom, validKey, pairOf, leadOf, GENERIC, pickCenter, menuPlace, addKey, removeKey, moveKey, cleanList, FIRST_LIST, ICONS, iconOf } from './float_mes_buttons/logic.js';

const STYLE_ID = 'etk-fmb-style';
const STYLE_URL = new URL('./float_mes_buttons/style.css', import.meta.url).href;
const FLOAT_ID = 'etk-fmb', MENU_ID = 'etk-fmb-menu', MARK = 'etk-fmb-target';
const BUTTONS = '.mes_buttons .mes_button, .mes_buttons .extraMesButtons > div[title]';

let api = null, events = null, unPlace = null, view = null;   // view: 열린 목록의 상태 { mode: 'list'|'edit', target }
let scrollRaf = 0;

const opts = () => api.options();
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

// ── 펼칠 목록과 이름표 ──

/** 펼칠 버튼 차례. 처음이면 FIRST_LIST 중 이름을 아는 것으로 채움 */
function list() {
    const o = opts();
    const got = cleanList(o.list);
    if (got) return got;
    const names = known();
    const first = FIRST_LIST.filter(k => names[k]?.label);
    if (first.length) { o.list = first; api.save(); }   // 하나도 모르면 적지 않고 다음에 다시(이름표를 본 뒤 채움)
    return first;
}
/** 버튼 이름표: 버튼 숨기고 꺼내기가 적어 둔 것(읽기만) 위에 이 기능이 본 것 */
function known() {
    const pins = api.ctx().extensionSettings?.breeze?.options?.message_pins?.known;
    return { ...(pins && typeof pins === 'object' ? pins : {}), ...(opts().known ??= {}) };
}
function keyOf(btn) {
    const classes = [...btn.classList];
    const base = classes.find(c => !GENERIC.has(c) && !c.startsWith('fa-')) || '';
    const scope = btn.closest('.mes, #message_template') || btn.parentElement;
    const same = base && scope ? scope.querySelectorAll(`.${CSS.escape(base)}`).length : 0;
    return keyFrom(classes, same, [...btn.attributes].map(a => [a.name, a.value]));
}
// 이름은 실리태번, 그 확장이 버튼에 붙인 이름만 씀(버튼 숨기고 꺼내기와 같은 이름)
function labelOf(btn) {
    let t = (btn.getAttribute('title') || btn.getAttribute('aria-label') || '').split('\n')[0].trim();
    if (t.length > 28) t = t.replace(/\s*\(.*\)\s*$/, '');
    return t;
}
const iconClasses = btn => [...btn.classList].filter(c => c.startsWith('fa-')).join(' ');
const htmlIcon = btn => (iconClasses(btn) ? '' : (btn.querySelector('svg, img, i[class*="fa-"]')?.outerHTML || ''));

/** 고를 메시지, 끝 메시지 몇 개, 견본(#message_template)의 버튼을 보고 이름표 기억을 고침 */
function collect(target) {
    const o = opts(), seen = new Map();
    o.known ??= {};   // 처음 켠 설정엔 없음(없는 채 o.known[k] 를 읽어 목록이 열리지 않았음)
    const roots = [target, ...document.querySelectorAll('#chat > .mes:nth-last-child(-n+3)'), document.getElementById('message_template')];
    for (const root of roots) {
        if (!root) continue;
        for (const btn of root.querySelectorAll(BUTTONS)) {
            const key = keyOf(btn), label = labelOf(btn);
            if (!validKey(key) || !label || seen.has(key)) continue;
            seen.set(key, { label, icon: iconClasses(btn), html: htmlIcon(btn) });
        }
    }
    let changed = false;
    for (const [k, v] of seen) {
        const old = o.known[k];
        if (old && old.label === v.label && old.icon === v.icon && (old.html || '') === v.html) continue;
        o.known[k] = v; changed = true;
    }
    if (changed) api.save();
    return seen;
}

// ── 고를 메시지 ──

/** #chat 의 보이는 부분 가운데에 걸친 메시지 */
function centerMes() {
    const chat = document.getElementById('chat');
    if (!chat) return null;
    const r = chat.getBoundingClientRect();
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
    if (bottom <= top) return null;
    const x = r.left + r.width / 2, y = (top + bottom) / 2;
    // 그 점에 있는 것부터(메시지 수와 상관없이 바로 찾음). 떠 있는 목록이 그 점을 덮어도 아래 메시지를 찾게 전부 봄
    for (const el of document.elementsFromPoint(x, y)) { const m = el.closest?.('#chat > .mes'); if (m) return m; }
    // 메시지 사이 틈이면 가장 가까운 것
    const all = [...chat.querySelectorAll(':scope > .mes')];
    return all[pickCenter(all.map(m => m.getBoundingClientRect()), y)] || null;
}
/** 그 메시지 안의 진짜 버튼. 짝 버튼은 지금 보이는 쪽 */
function buttonIn(mes, key) {
    const btn = mes?.querySelector(`.mes_buttons .${key}`);
    const pair = pairOf(key) && mes?.querySelector(`.mes_buttons .${pairOf(key)}`);
    if (btn && getComputedStyle(btn).display !== 'none') return btn;
    if (pair && getComputedStyle(pair).display !== 'none') return pair;
    return btn || pair || null;
}
function markTarget(mes) {
    for (const el of document.querySelectorAll(`#chat > .mes.${MARK}`)) if (el !== mes) el.classList.remove(MARK);
    mes?.classList.add(MARK);
}
const titleOf = (mes) => {
    if (!mes) return '화면에 메시지가 없어요';
    const name = mes.querySelector('.name_text')?.textContent?.trim() || mes.getAttribute('ch_name') || '';
    return `#${mes.getAttribute('mesid') ?? ''} ${name}`.trim();
};

// ── 떠 있는 버튼 ──

function makeFloat() {
    const box = document.createElement('div');
    box.id = FLOAT_ID;
    box.innerHTML = '<button type="button" aria-label="메시지 버튼 펼치기"><i aria-hidden="true"></i></button>';
    const btn = box.querySelector('button');
    let moved = false;
    btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        moved = false;
        const r = box.getBoundingClientRect();
        const right0 = innerWidth - r.right, bottom0 = innerHeight - r.bottom;
        dragWith(e, (dx, dy) => {
            if (!moved && Math.hypot(dx, dy) < 6) return;   // 6px 안쪽은 누름
            if (!moved) { moved = true; close(); }
            setFloat(right0 - dx, bottom0 - dy);
        }, () => { if (moved) savePlace(); });
    });
    btn.addEventListener('click', (e) => {
        if (moved) { moved = false; e.preventDefault(); return; }
        if (view) close(); else open();
    });
    // 실리태번은 서랍 밖 mousedown, touchstart 에 서랍을 닫음: 버튼 누름을 위로 올려 보내지 않음
    for (const type of ['mousedown', 'touchstart']) box.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    document.body.append(box);
    paintIcon();
    placeFloat();
    showIfChat();
}
function paintIcon() {
    const i = document.querySelector(`#${FLOAT_ID} i`);
    if (i) i.className = `fa-solid fa-${view ? 'xmark' : iconOf(opts().icon)}`;
}
function setFloat(right, bottom) {
    const box = document.getElementById(FLOAT_ID);
    if (!box) return;
    const w = box.offsetWidth || 30, h = box.offsetHeight || 30;
    right = Math.min(Math.max(MARGIN, right), innerWidth - w - MARGIN);
    bottom = Math.min(Math.max(MARGIN, bottom), innerHeight - h - MARGIN);
    Object.assign(box.style, { right: `${right}px`, bottom: `${bottom}px` });
    // html 에 transform 을 건 테마는 fixed 의 기준이 화면이 아니게 됨(프리셋 폴더 떠 있는 버튼과 같은 문제): 놓인 자리를 재서 어긋난 만큼 옮김
    const got = box.getBoundingClientRect();
    if (!got.width) return;   // 숨긴 동안(채팅이 없을 때)은 잴 수 없음: 잰 0 으로 옮기면 화면 밖으로 나갔음. 보일 때 showIfChat 이 다시 놓음
    const offY = got.bottom - (innerHeight - bottom), offX = got.right - (innerWidth - right);
    if (Math.abs(offY) > 1) box.style.bottom = `${bottom + offY}px`;
    if (Math.abs(offX) > 1) box.style.right = `${right + offX}px`;
}
/** 자리는 휴대폰 폭과 PC 폭을 따로 기억. 없으면 입력창 오른쪽 위 */
function placeFloat() {
    const s = (opts().place ??= {})[bucket()];
    if (Number.isFinite(s?.fx) && Number.isFinite(s?.fy)) return setFloat(s.fx, s.fy);
    const form = document.getElementById('send_form')?.getBoundingClientRect();
    setFloat(form?.width ? innerWidth - form.right + 6 : 14, form?.height ? innerHeight - form.top + 8 : 70);
}
function savePlace() {
    const box = document.getElementById(FLOAT_ID);
    if (!box) return;
    const r = box.getBoundingClientRect();
    (opts().place ??= {})[bucket()] = { fx: Math.round(innerWidth - r.right), fy: Math.round(innerHeight - r.bottom) };
    api.save();
}
/** 채팅이 열려 있을 때만 보임 */
function showIfChat() {
    const box = document.getElementById(FLOAT_ID);
    if (!box) return;
    const on = Boolean(api.ctx().getCurrentChatId?.());
    const was = box.hidden;
    box.hidden = !on;
    if (!on) close();
    else if (was) placeFloat();
}

// ── 목록 상자 ──

function open() {
    view = { mode: 'list', target: centerMes() };
    collect(view.target);
    draw();
    paintIcon();
    document.getElementById('chat')?.addEventListener('scroll', onChatScroll, { passive: true });
}
function close() {
    if (!view) return;
    view = null;
    cancelAnimationFrame(scrollRaf); scrollRaf = 0;
    document.getElementById('chat')?.removeEventListener('scroll', onChatScroll);
    document.getElementById(MENU_ID)?.remove();
    markTarget(null);
    paintIcon();
}
// 열어 둔 채 스크롤하면 표시도 가운데 메시지로 따라감(고르는 중엔 메시지 표시를 끔)
function onChatScroll() {
    if (!view || view.mode !== 'list' || scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        if (!view || view.mode !== 'list') return;
        const next = centerMes();
        if (next === view.target) return;
        view.target = next;
        draw();
    });
}

function draw() {
    let menu = document.getElementById(MENU_ID);
    if (!menu) {
        menu = document.createElement('div');
        menu.id = MENU_ID;
        menu.addEventListener('click', onMenuClick);
        menu.addEventListener('pointerdown', onRowPointer);
        for (const type of ['mousedown', 'touchstart']) menu.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
        document.body.append(menu);
    }
    const keep = menu.querySelector('.etk-fmb-list')?.scrollTop || 0;
    menu.className = view.mode === 'edit' ? 'is-edit' : 'is-list';
    menu.innerHTML = view.mode === 'edit' ? editHtml() : listHtml();
    const scroller = menu.querySelector('.etk-fmb-list');
    if (scroller) scroller.scrollTop = keep;
    // 자리를 먼저 재고 메시지 표시는 그 뒤에: 메시지에 클래스를 먼저 붙이면 자리를 잴 때 채팅 전체 모양을 다시 계산해(긴 채팅에서 한 번 25~37ms) 열 때마다 기다렸음
    placeMenu();
    markTarget(view.mode === 'list' ? view.target : null);
}
function placeMenu() {
    const menu = document.getElementById(MENU_ID), btn = document.querySelector(`#${FLOAT_ID} button`);
    if (!menu || !btn) return;
    const b = btn.getBoundingClientRect();
    const at = menuPlace(b, { w: menu.offsetWidth, h: menu.offsetHeight }, { w: innerWidth, h: innerHeight });
    Object.assign(menu.style, { left: `${at.left}px`, top: `${at.top}px` });
}

const iconHtml = (info) => (info?.icon ? `<i class="${esc(info.icon)}" aria-hidden="true"></i>` : info?.html ? `<span class="etk-fmb-svg" aria-hidden="true">${info.html}</span>` : '<i class="fa-solid fa-circle-dot" aria-hidden="true"></i>');

function listHtml() {
    const names = known(), target = view.target;
    const rows = list().map((key) => {
        const btn = buttonIn(target, key);
        const info = btn ? { label: labelOf(btn) || names[key]?.label, icon: iconClasses(btn), html: htmlIcon(btn) } : names[key];
        if (!info?.label) return '';
        const off = !btn;
        return `<button type="button" class="etk-fmb-item" data-key="${esc(key)}"${off ? ' disabled' : ''}>${iconHtml(info)}<span>${esc(info.label)}</span>${off ? '<small>이 메시지엔 없음</small>' : ''}</button>`;
    }).join('');
    return `<div class="etk-fmb-head"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i><span>${esc(titleOf(target))}</span><button type="button" class="etk-fmb-go">고르기</button></div>`
        + (rows || '<p class="etk-fmb-empty">펼칠 버튼이 없어요. \'고르기\'에서 넣을 수 있어요.</p>');
}

function editHtml() {
    const names = known(), mine = list();
    const row = (key, info, ctl) => `<div class="etk-fmb-row" data-key="${esc(key)}">${iconHtml(info)}<span>${esc(info.label)}</span><div class="etk-fmb-ctl">${ctl}</div></div>`;
    const ctlOf = i => `<button type="button" data-do="up" aria-label="한 칸 위로"${i === 0 ? ' disabled' : ''}><i class="fa-solid fa-chevron-up"></i></button>`
        + `<button type="button" data-do="down" aria-label="한 칸 아래로"${i === mine.length - 1 ? ' disabled' : ''}><i class="fa-solid fa-chevron-down"></i></button>`
        + '<button type="button" data-do="remove" aria-label="빼기"><i class="fa-solid fa-minus"></i></button>';
    const inList = mine.map((k, i) => (names[k]?.label ? row(k, names[k], ctlOf(i)) : '')).join('');
    // 짝 버튼은 앞 이름 하나로만(leadOf), 이미 펼칠 목록에 있는 것은 빼고
    const rest = Object.keys(names).filter(k => validKey(k) && names[k]?.label && leadOf(k) === k && !mine.includes(k));
    const restHtml = rest.map(k => row(k, names[k], '<button type="button" data-do="add" class="is-add" aria-label="넣기"><i class="fa-solid fa-plus"></i></button>')).join('');
    return '<div class="etk-fmb-top"><span>펼칠 버튼 고르기</span><button type="button" class="etk-fmb-done">완료</button></div>'
        + `<div class="etk-fmb-list"><div class="etk-fmb-sec"><span>펼칠 버튼</span><small>${mine.length}</small></div>${inList || '<p class="etk-fmb-empty">아래에서 넣을 수 있어요</p>'}`
        + `<div class="etk-fmb-sec"><span>더 넣을 수 있는 버튼</span><small>${rest.length}</small></div>${restHtml || '<p class="etk-fmb-empty">더 넣을 버튼이 없어요</p>'}</div>`;
}

function onMenuClick(e) {
    const go = e.target.closest('.etk-fmb-go, .etk-fmb-done');
    if (go) { view.mode = go.classList.contains('etk-fmb-go') ? 'edit' : 'list'; if (view.mode === 'list') view.target = centerMes(); draw(); return; }
    const item = e.target.closest('.etk-fmb-item');
    if (item && !item.disabled) return press(item.dataset.key);
    const act = e.target.closest('[data-do]');
    if (!act || act.disabled) return;
    const key = act.closest('.etk-fmb-row')?.dataset.key, mine = list(), i = mine.indexOf(key);
    const next = { add: () => addKey(mine, key), remove: () => removeKey(mine, key), up: () => moveKey(mine, i, i - 1), down: () => moveKey(mine, i, i + 1) }[act.dataset.do]?.();
    if (next) saveList(next);
}
function saveList(next) {
    opts().list = next;
    api.save();
    draw();
}
/** 그 메시지의 진짜 버튼을 누름. 목록을 먼저 닫아 버튼이 여는 칸, 창이 목록에 가리지 않게 */
function press(key) {
    const btn = buttonIn(view?.target, key);
    close();
    if (!btn) return;
    // 실리태번의 복사, 프롬프트 보기는 click 이 아니라 pointerup 을 받아 움직임: 손으로 누를 때처럼 pointerup 다음에 click
    btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0 }));
    btn.click();
}

// ── 고르는 칸에서 줄 끌어 순서 바꾸기: 마우스는 누른 채 6px 움직이면, 손가락은 0.35초 눌렀다가(버튼 숨기고 꺼내기 목록과 같은 방식) ──
function onRowPointer(e) {
    const row = e.target.closest('.etk-fmb-row');
    if (!row || e.target.closest('button') || e.button > 0 || !list().includes(row.dataset.key)) return;
    const scroller = row.parentElement, sx = e.clientX, sy = e.clientY, touch = e.pointerType !== 'mouse';
    let started = false, timer = 0, lastY = sy, raf = 0;
    const begin = () => { started = true; row.classList.add('is-dragging'); navigator.vibrate?.(10); };
    const noScroll = (te) => { if (started) te.preventDefault(); };
    const rows = () => [...scroller.querySelectorAll('.etk-fmb-row')].filter(r => list().includes(r.dataset.key));
    const place = () => {
        const others = rows().filter(r => r !== row);
        const before = others.find(r => { const b = r.getBoundingClientRect(); return lastY < b.top + b.height / 2; });
        if (before) { if (row.nextElementSibling !== before) scroller.insertBefore(row, before); } else { const last = others[others.length - 1]; if (last && last.nextElementSibling !== row) last.after(row); }
    };
    const move = (ev) => {
        if (!started) {
            const d = Math.hypot(ev.clientX - sx, ev.clientY - sy);
            if (touch) { if (d > 8) quit(); return; }
            if (d < 6) return;
            begin();
        }
        ev.preventDefault();
        lastY = ev.clientY;
        const lr = scroller.getBoundingClientRect();
        if (lastY < lr.top + 20) scroller.scrollTop -= 6; else if (lastY > lr.bottom - 20) scroller.scrollTop += 6;
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; place(); });
    };
    // 이벤트는 문서에서 받음: 끄는 줄을 옮기면(insertBefore) 브라우저가 포인터 붙잡기를 풀어 줄 밖에서 움직임, 놓기가 안 왔음(버튼 숨기고 꺼내기에서 겪은 것)
    const quit = () => { clearTimeout(timer); document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', end, true); document.removeEventListener('pointercancel', end, true); document.removeEventListener('touchmove', noScroll, true); };
    const end = () => {
        quit();
        cancelAnimationFrame(raf);
        if (!started || !row.isConnected) return;
        place();
        row.classList.remove('is-dragging');
        const order = rows().map(r => r.dataset.key);
        if (order.join(' ') !== list().join(' ')) saveList(order); else draw();
    };
    if (touch) { timer = setTimeout(begin, 350); document.addEventListener('touchmove', noScroll, { passive: false, capture: true }); }
    else e.preventDefault();   // 마우스로 끌 때 글자가 골라지지 않게
    document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', end, true); document.addEventListener('pointercancel', end, true);
}

// 바깥을 누르거나 Esc 면 닫음
function onOutside(e) {
    if (!view || e.target.closest?.(`#${MENU_ID}, #${FLOAT_ID}`)) return;
    close();
}
function onKey(e) { if (view && e.key === 'Escape') close(); }
function onChatChanged() { close(); showIfChat(); }

export function start(a) {
    api = a;
    shareStyle(STYLE_ID, STYLE_URL, 'fmb');
    makeFloat();
    events = eventGroup(a.ctx());
    events.on('CHAT_CHANGED', onChatChanged);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey);
    unPlace = keepPlaced(() => { placeFloat(); if (view) placeMenu(); }, { themeDelay: 600 });
}
export function stop() {
    close();
    unPlace?.(); unPlace = null;
    events?.off(); events = null;
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey);
    document.getElementById(FLOAT_ID)?.remove();
    unshareStyle(STYLE_ID, 'fmb');
    api = null;
}

// 세부 설정: 떠 있는 버튼 아이콘 고르기. 펼칠 버튼은 목록 머리의 '고르기'에서
export function options(box, a) {
    const draw = () => {
        const now = iconOf(a.options().icon);
        box.innerHTML = '<div class="etk-fmb-opt-title">플로팅 버튼 아이콘</div><div class="etk-fmb-icons" role="radiogroup" aria-label="플로팅 버튼 아이콘">'
            + ICONS.map(n => `<button type="button" role="radio" aria-checked="${n === now}" data-icon="${n}" aria-label="${n}"><i class="fa-solid fa-${n}" aria-hidden="true"></i></button>`).join('')
            + '</div><small class="etk-fmb-opt-note">펼칠 버튼은 플로팅 버튼을 누르고 목록 위의 \'고르기\'에서 넣고 뺄 수 있어요.</small>';
    };
    shareStyle(STYLE_ID, STYLE_URL, 'fmbopt');
    draw();
    box.addEventListener('click', (e) => {
        const pick = e.target.closest('[data-icon]');
        if (!pick) return;
        a.options().icon = pick.dataset.icon;
        a.save();
        draw();
        if (api) paintIcon();
    });
}
