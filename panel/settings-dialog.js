// breeze 설정 창: 목록(갈래 · 줄 · 묶음 · 찾기), 기능 세부 설정, … 메뉴, 창 열기와 다시 그리기, 누름 · 체크 처리.
import { koMatch } from '../lib/ko-match.js';
import { FEATURES, GROUPS, BUNDLES } from '../features.js';
import { esc } from '../lib/util.js';
import { askServer, isOn, serverData, serverHasNews, serverNews, serverOf, setServerNames, usable, onServerSwitch, showServerStatus, tabIconHtml, toggleUse, wireTabIcon } from './server-plugin.js';
import { openReport, reportOn } from './problem-report-window.js';
import { applySplit, placeWindow, wireMove, wireResize, wireSheet, wireSplit } from './window-frame.js';
import { showChangelog } from './changelog.js';
import { refreshLauncher } from './launcher.js';

// index.js 가 가진 것(설정 · 기능 켜고 끄기 · 상태 표시 · 요술봉): 순환 import 를 만들지 않게 index.js 가 읽힐 때 connect 로 넘겨 받음
let ALL, LOGO, SERVER_TAB, addWandCheck, dialog, featureInfo, isNewFeature, isServer, makeApi, markSeen, onCount, pillHtml, quick, rememberUi, running, save, setBundle, setEnabled, setManyEnabled, settings, shownState, stateHtml, togglePause, ui;
export function connect(host) { ({ ALL, LOGO, SERVER_TAB, addWandCheck, dialog, featureInfo, isNewFeature, isServer, makeApi, markSeen, onCount, pillHtml, quick, rememberUi, running, save, setBundle, setEnabled, setManyEnabled, settings, shownState, stateHtml, togglePause, ui } = host); }

// 세부 설정이 없는 기능도 쉬는 중 · 일부 쉼 · 물러남 · 오류면 눌러서 그 이유를 볼 수 있게(이유는 세부 설정 화면에만 나옴)
const stateOf = (f) => shownState(f.id) || null;
export const hasMore = (f) => (isServer(f) ? (!!f.hasOptions || !!stateOf(f)) && serverOf(f).have : !!(f.hasOptions || f.hasAction || stateOf(f)));
export const sheet = () => matchMedia('(max-width: 700px)').matches;
// PC(아래에서 올라오는 창이 아니고, 넓힐 자리가 있을 때): 세부 설정 · 서버 화면을 열면 창을 넓혀 왼쪽 목록 · 오른쪽 칸 두 칸으로
export const NARROW_W = 460;
export const WIDE_W = 900;
const twoPane = () => !sheet() && innerWidth - 16 >= 760;
export const wide = () => twoPane() && !!ui.view;
const viewOf = (id) => ALL.find(x => x.id === id) || null;

export const newBadge = (on) => (on ? '<span class="etk-new-badge" title="새 기능">N</span>' : '');
export const iconHtml = (name) => `<i class="fa-solid fa-${esc(name)} etk-row-icon" aria-hidden="true"></i>`;
// 오른쪽 작은 동그라미 체크: 보이는 건 18px, 누르는 곳은 둘레 칸 전체(40px 넘게). 안의 체크칸은 투명하게 덮어 눌림을 받음
const tickHtml = (on, label, disabled) => `<label class="etk-tick"><input type="checkbox" class="etk-check"${on ? ' checked' : ''}${disabled ? ' disabled' : ''} aria-label="${esc(label)}"><span class="etk-tick-mark" aria-hidden="true"></span></label>`;
const moreHtml = (text, icon) => `<span class="etk-row-more">${esc(text)}<i class="fa-solid fa-chevron-${icon}"></i></span>`;

// 목록 한 줄: 아이콘 · 이름 · 설명 한 줄 · (세부 설정이 있으면) '설정 ›' · 체크
function rowDesc(f) {
    if (!isServer(f)) return (shownState(f.id) === 'server' && featureInfo.get(f.id)?.short) || f.desc;
    const st = serverOf(f);
    if (!st.ready) return '서버 플러그인을 확인하고 있어요';
    if (!st.have) return '서버 플러그인을 넣으면 쓸 수 있어요';
    // 서버 기능을 모두 꺼 둔 동안은 체크가 켜져 있어도 쉼(켜 둔 값은 그대로라 다시 켜면 돌아옴)
    if (serverData.paused) return '서버 기능을 모두 꺼 둬서 쉬고 있어요';
    return st.pending ? `서버를 다시 켜면 ${st.on ? '켜져요' : '꺼져요'}` : f.desc;
}
export function rowHtml(f, sub = false) {
    const on = isOn(f), missing = isServer(f) && serverOf(f).ready && !serverOf(f).have;
    const cls = ['etk-row', on ? '' : 'etk-row-off', sub ? 'etk-row-sub' : '', missing ? 'etk-row-missing' : '', wide() && ui.view === f.id ? 'etk-row-current' : ''].filter(Boolean).join(' ');
    const tail = hasMore(f) ? moreHtml(f.hasOptions || f.hasAction ? '설정' : '자세히', 'right') : '';
    return `<div class="${cls}" data-id="${esc(f.id)}" tabindex="0">${iconHtml(f.icon)}
        <div class="etk-row-text"><div class="etk-row-name">${esc(f.name)}${newBadge(isNewFeature(f))}</div><div class="etk-row-desc">${esc(rowDesc(f))}</div></div>
        ${pillHtml(f.id)}${tail}${tickHtml(on, f.name, !usable(f))}</div>`;
}
export const bundleMembers = (name) => ALL.filter(x => x.bundle === name);
// 묶음이 켜짐 = 켜고 끌 수 있는 안쪽 기능이 전부 켜짐
const bundleOn = (members) => { const can = members.filter(usable); return can.length > 0 && can.every(isOn); };
export function bundleRowHtml(name, open) {
    const b = BUNDLES[name], members = bundleMembers(name), on = bundleOn(members), part = !on && members.some(isOn);
    return `<div class="etk-row etk-bundle${on ? '' : ' etk-row-off'}${open ? ' etk-opened' : ''}" data-bundle="${esc(name)}" tabindex="0" aria-expanded="${open}">${iconHtml(b.icon)}
        <div class="etk-row-text"><div class="etk-row-name">${esc(name)}${newBadge(members.some(isNewFeature))}${part ? '<small class="etk-row-part">일부만 켜짐</small>' : ''}</div><div class="etk-row-desc">${esc(b.desc)}</div></div>
        ${members.map(m => pillHtml(m.id)).find(Boolean) || ''}${moreHtml(`${members.length}개`, open ? 'up' : 'down')}${tickHtml(on, name, !members.some(usable))}</div>`;
}
// 묶음 덩어리: 묶음 줄 + (펼쳤으면) 안쪽 줄. shown = 찾는 중에 맞은 안쪽 기능만 보일 때
function bundleHtml(name, open, shown) {
    const inner = open ? `<div class="etk-inner">${(shown || bundleMembers(name)).map(m => rowHtml(m, true)).join('')}</div>` : '';
    return `<div class="etk-unit" data-unit="${esc(name)}">${bundleRowHtml(name, open)}${inner}</div>`;
}
// 한 갈래의 줄들(묶음은 첫 기능 자리에). 찾는 중이면 맞는 것만, 안쪽 기능만 맞은 묶음은 펼쳐서 그것만
const hit = (text, q) => koMatch(text, q);
function unitsHtml(list, q) {
    const out = [], seen = new Set();
    for (const f of list) {
        if (!f.bundle) { if (!q || hit(`${f.name} ${f.desc} ${f.alias || ''}`, q)) out.push(rowHtml(f)); continue; }
        if (seen.has(f.bundle)) continue;
        seen.add(f.bundle);
        const b = BUNDLES[f.bundle];
        if (!q || hit(`${f.bundle} ${b.desc} ${b.alias || ''}`, q)) { out.push(bundleHtml(f.bundle, ui.open.has(f.bundle))); continue; }
        const found = bundleMembers(f.bundle).filter(m => hit(`${m.name} ${m.desc} ${m.alias || ''}`, q));
        if (found.length) out.push(bundleHtml(f.bundle, true, found));
    }
    return out.join('');
}
// 찾는 중이 아니면 고른 갈래만, 찾는 중이면 갈래와 상관없이 전부에서(갈래 이름을 머리로)
function listHtml() {
    const q = ui.query.trim();
    if (!q) return unitsHtml(ALL.filter(f => f.group === ui.tab), '');
    const parts = GROUPS.map((g) => {
        const html = unitsHtml(ALL.filter(f => f.group === g.name), q);
        return html && `<div class="etk-find-group">${iconHtml(g.icon)}${esc(g.name)}</div>${html}`;
    }).join('');
    return parts || '<div class="etk-empty">맞는 기능이 없어요</div>';
}
function tabsHtml() {
    const q = ui.query.trim();
    return GROUPS.map(g => `<div class="etk-tab interactable${!q && g.name === ui.tab ? ' etk-on' : ''}" role="tab" tabindex="0" data-tab="${esc(g.name)}" aria-selected="${!q && g.name === ui.tab}">
        ${iconHtml(g.icon)}<span>${esc(g.name)}${newBadge(ALL.some(f => f.group === g.name && isNewFeature(f)))}</span></div>`).join('');
}
function renderList(body) {
    const paused = settings().paused;
    const note = paused?.length ? `<div class="etk-paused-note">breeze 기능 ${paused.length}개를 잠시 꺼 뒀어요. 서버 플러그인 기능은 새로고침해야 꺼져요.</div>` : '';
    // 안쪽 칸: 두 단은 높이가 정해지지 않은 칸에서만 위아래로 고르게 나뉨(굴리는 칸에 바로 걸면 옆으로 단이 계속 생겼음)
    body.innerHTML = `${note}<div class="etk-list-cols">${listHtml()}</div>`;
    dialog().querySelector('.etk-tabs').innerHTML = tabsHtml();
}
// 목록이 그려진 칸(두 칸이면 왼쪽, 한 칸이면 목록 화면일 때만)
function listBox() {
    const root = dialog();
    if (!root) return null;
    return root.querySelector('.etk-pane-list') || (!ui.view ? root.querySelector('.etk-main') : null);
}
// 목록만 다시 그림(창 머리 · 오른쪽 칸은 그대로), 보던 자리 유지
export function rerenderList() {
    const box = listBox();
    if (!box) return;
    const top = box.scrollTop;
    renderList(box);
    box.scrollTop = top;
}
function pickTab(name) {
    ui.tab = name; ui.query = ''; ui.scroll = 0;
    const input = dialog()?.querySelector('.etk-search input');
    if (input) input.value = '';
    const box = listBox();
    if (box) { renderList(box); box.scrollTop = 0; }
    rememberUi();
}
function toggleBundle(name) {
    if (ui.open.has(name)) ui.open.delete(name);
    else { ui.open.add(name); for (const m of bundleMembers(name)) markSeen(m.id); }
    rerenderList();
}
// 서버 화면의 줄에서: 그 기능이 있는 갈래로(묶음이면 펼쳐서)
function jumpTo(group, bundle) {
    ui.tab = group; ui.query = ''; ui.scroll = 0;
    if (bundle) ui.open.add(bundle);
    go(null);
}

function renderDetail(body, f) {
    if (isServer(f)) return renderServerDetail(body, f);
    const on = !!settings().enabled[f.id];
    body.innerHTML = `<div class="etk-detail" data-id="${f.id}">
        <label class="etk-detail-on"><input type="checkbox" class="etk-check" ${on ? 'checked' : ''} aria-label="${esc(f.name)}"><span>${on ? '켜짐' : '꺼짐'}</span></label>
        ${f.desc ? `<div class="etk-detail-desc">${esc(f.desc)}</div>` : ''}${stateHtml(f.id)}
        ${f.hasOptions ? (on ? `<div class="etk-options" data-options="${f.id}" data-title="${esc(f.name)}"></div>` : '<div class="etk-empty-line">켜면 세부 설정을 바꿀 수 있어요</div>') : ''}
    </div>`;
    if (on && f.hasOptions) renderOptions(f.id);
}
// 서버 기능의 세부 설정(지금은 브라우저 탭 그림만): 켜고 끄기 + 그림 고르기 칸. 그림은 서버 쪽 기능이 켜져 돌 때만 바꿀 수 있음
function renderServerDetail(body, f) {
    const st = serverOf(f), on = !!st.on, running = serverData?.features?.tab_icon === 'on';
    const tools = f.id !== 'srv:tab_icon' ? '' : running ? tabIconHtml() : '<div class="etk-empty-line">켜고 실리태번 서버를 다시 켜면 그림을 고를 수 있어요</div>';
    body.innerHTML = `<div class="etk-detail" data-id="${esc(f.id)}">
        <label class="etk-detail-on"><input type="checkbox" class="etk-check" ${on ? 'checked' : ''}${st.can ? '' : ' disabled'} aria-label="${esc(f.name)}"><span>${on ? '켜짐' : '꺼짐'}</span></label>
        <div class="etk-detail-desc">${esc(f.desc)}</div>${stateHtml(f.id)}${st.pending ? `<div class="etk-detail-desc etk-server-pending">서버를 다시 켜면 ${on ? '켜져요' : '꺼져요'}</div>` : ''}${tools}
    </div>`;
    wireTabIcon(body);
}

// … 버튼 목록: 전부 잠시 끄기(또는 다시 켜기) · 문제 보고 · 모두 켜기 · 서버 플러그인 · 업데이트 내역
function serverMenuNote() {
    if (serverData === undefined) return '';
    if (!serverData) return '설치하는 법';
    const { restart, newer } = serverNews(serverData);
    if (restart) return '서버를 다시 켜야 바뀐 게 적용돼요';
    if (newer) return '새 버전이 있어요';
    if (!serverData.paused) return '작동 중';
    return settings().paused?.length ? '잠시 꺼 뒀어요' : '꺼 뒀어요';
}
function menuHtml() {
    const paused = settings().paused?.length;
    const items = [
        paused ? { act: 'pause', icon: 'play', name: '다시 켜기' } : { act: 'pause', icon: 'pause', name: '전부 잠시 끄기', note: '문제가 breeze 때문인지 볼 때' },
        { act: 'report', icon: 'bug', name: '문제 보고', note: reportOn() ? '기록 중이에요' : '문제를 기록해서 복사해 보낼 수 있어요' },
        !paused && onCount() < FEATURES.length && { act: 'all-on', icon: 'check-double', name: '모두 켜기' },
        { act: 'server', icon: 'server', name: '서버 플러그인', note: serverMenuNote(), isNew: serverHasNews() },
        { act: 'log', icon: 'clock-rotate-left', name: '업데이트 내역' },
    ].filter(Boolean);
    return items.map(x => `<div class="etk-menu-item interactable" role="menuitem" tabindex="0" data-act="${x.act}"><i class="fa-solid fa-${x.icon}"></i>
        <span class="etk-menu-text"><span>${esc(x.name)}${newBadge(x.isNew)}</span>${x.note ? `<small>${esc(x.note)}</small>` : ''}</span></div>`).join('');
}
function toggleMenu() {
    const menu = dialog()?.querySelector('.etk-menu');
    if (!menu) return;
    if (!menu.hidden) return closeMenu();
    menu.innerHTML = menuHtml();
    menu.style.top = `${dialog().querySelector('.etk-top').offsetHeight - 4}px`;
    menu.hidden = false;
}
function closeMenu() {
    const menu = dialog()?.querySelector('.etk-menu');
    if (menu) menu.hidden = true;
}
async function menuAction(act) {
    closeMenu();
    if (act === 'pause') return togglePause();
    if (act === 'report') return openReport();
    if (act === 'all-on') { await setManyEnabled(FEATURES.filter(f => !settings().enabled[f.id]).map(f => f.id), true); return renderDialog(); }
    if (act === 'server') return go(SERVER_TAB);
    if (act === 'log') return showChangelog();
}

export function renderDialog({ keepList = false } = {}) {
    const root = dialog();
    if (!root) return;
    takeListScroll();
    if (ui.view && ui.view !== SERVER_TAB && !viewOf(ui.view)) ui.view = null;
    const { f, body, list } = renderFrame(root);
    renderBody({ f, body, list, keepList });
    rememberUi();
}
// 창 틀을 지금 보기에 맞춤: 한 칸 · 두 칸, 제목, 위 줄 도구(실행 · ☆), … 버튼의 새 소식 점. 돌려줌: 고른 기능, 본문 칸, (두 칸이면) 왼쪽 목록 칸
function renderFrame(root) {
    const f = viewOf(ui.view), main = root.querySelector('.etk-main');
    const two = wide();
    root.classList.toggle('etk-in-detail', !!ui.view && !two);
    root.classList.toggle('etk-two', two);
    placeWindow();
    const input = root.querySelector('.etk-search input');
    if (input.value !== ui.query) input.value = ui.query;
    // 두 칸: 왼쪽 목록(보던 자리 그대로) · 오른쪽 세부 설정(맨 위에 이름 · 도구 · 닫기)
    let body = main, list = null;
    if (two) {
        if (!main.querySelector(':scope > .etk-pane-list')) main.innerHTML = '<div class="etk-pane-list"></div><div class="etk-split"></div><div class="etk-pane-detail"><div class="etk-pane-head"><b class="etk-pane-title"></b><div class="etk-top-tools"></div><div class="etk-pane-close fa-solid fa-xmark interactable" tabindex="0" title="오른쪽 칸 닫기"></div></div><div class="etk-pane-body"></div></div>';
        list = main.querySelector('.etk-pane-list'); body = main.querySelector('.etk-pane-body');
        applySplit(main);
        main.querySelector('.etk-pane-title').textContent = ui.view === SERVER_TAB ? SERVER_TAB : f?.name || '';
    } else if (main.querySelector(':scope > .etk-pane-list')) main.innerHTML = '';
    root.querySelector('.etk-title').textContent = ui.view === SERVER_TAB ? SERVER_TAB : f?.name || '';
    root.querySelector('.etk-top > .etk-top-tools').innerHTML = '';
    const tools = (two ? main : root).querySelector(two ? '.etk-pane-head .etk-top-tools' : '.etk-top > .etk-top-tools');
    tools.innerHTML = f && !isServer(f) ? `${f.hasAction ? `<div class="menu_button etk-run"${settings().enabled[f.id] ? '' : ' disabled'} title="${settings().enabled[f.id] ? '지금 실행' : '켜면 실행할 수 있어요'}"><i class="fa-solid fa-play"></i>실행</div>` : ''}<div class="etk-tool etk-star fa-star ${quick().includes(f.id) ? 'fa-solid etk-on' : 'fa-regular'}" tabindex="0" title="확장 설정 목록의 breeze 칸에 꺼내 두기"></div>` : '';
    root.querySelector('.etk-more').classList.toggle('etk-has-new', serverHasNews());
    return { f, body, list };
}
// 본문 칸 채우기: 목록 · 서버 플러그인 화면 · 기능 세부 설정
function renderBody({ f, body, list, keepList }) {
    // 두 칸에서 다른 기능만 고른 거면 왼쪽 목록은 다시 그리지 않고 고른 줄 표시만 옮김(목록을 통째로 다시 그려 바꿀 때마다 더 걸렸음)
    if (list && keepList && list.firstElementChild) list.querySelectorAll('.etk-row').forEach(r => r.classList.toggle('etk-row-current', r.dataset.id === ui.view));
    else if (list) { renderList(list); list.scrollTop = ui.scroll; }
    if (!ui.view) { renderList(body); body.scrollTop = ui.scroll; }
    else if (ui.view === SERVER_TAB) {
        const fresh = body.cloneNode(false);
        fresh.innerHTML = '<div class="etk-server">확인하고 있어요</div>';
        body.replaceWith(fresh);
        showServerStatus();
    } else {
        // 굴림 자리를 0 으로 쓰면 그 자리에서 화면 전체 계산을 한 번 치러서(12~19ms), 새 칸으로 바꿔 끼움(새 칸은 처음부터 맨 위)
        const fresh = body.cloneNode(false); body.replaceWith(fresh); renderDetail(fresh, f);
    }
}
let listScrolled = null;
function takeListScroll() { if (listScrolled) { if (listScrolled.isConnected) ui.scroll = listScrolled.scrollTop; listScrolled = null; } }
function go(view) {
    if (view) markSeen(view);
    const body = dialog()?.querySelector('.etk-main');
    if (!ui.view && body) ui.scroll = body.scrollTop;   // 목록에서 떠날 때 보던 자리(두 칸일 땐 왼쪽 목록을 굴릴 때마다 적어 둠)
    const keep = wide() && !!view;   // 두 칸 그대로 오른쪽만 바뀜
    ui.view = view;
    renderDialog({ keepList: keep && wide() });
}

// 펼쳐 둔 기능의 세부 설정 칸을 그린다(그 기능 파일이 options(box, api) 를 내보냄).
function renderOptions(id) {
    const box = dialog()?.querySelector(`[data-options="${id}"]`);
    if (!box) return;
    box.replaceChildren();
    const mod = running.get(id);
    if (mod?.options && settings().enabled[id]) { mod.options(box, makeApi(id)); addWandCheck(box, id); }
}

async function onCheck(box) {
    const holder = box.closest('.etk-row, .etk-detail');
    if (holder?.dataset.bundle) return setBundle(holder.dataset.bundle, box.checked);
    const f = viewOf(holder?.dataset.id);
    if (!f) return;
    if (isServer(f)) { await setServerNames(serverOf(f).names, box.checked); return renderDialog(); }
    if (!(await setEnabled(f.id, box.checked))) toastr.info(`‘${f.name}’은(는) 새로고침해야 완전히 꺼져요.`, 'breeze');
}
// 목록 줄을 눌렀을 때: 체크는 켜고 끄기(change 에서), 묶음은 펼치기, 세부 설정이 있으면 그 화면, 없으면 켜고 끄기.
// 서버 플러그인이 없어 못 쓰는 줄은 어디를 눌러도 서버 플러그인 화면(넣는 법)
function onRowClick(row, target) {
    const f = viewOf(row.dataset.id);
    if (row.classList.contains('etk-row-missing')) return go(SERVER_TAB);
    if (target.closest('.etk-tick')) return;
    if (row.dataset.bundle) return toggleBundle(row.dataset.bundle);
    if (!f) return;
    // 세부 설정은 '설정 ›' 을 눌렀을 때만 연다: 줄 아무 데나 눌러도 넘어가면 이름을 읽다가 잘못 들어가게 된다. 줄의 나머지는 눌러도 그대로
    // 두 칸일 때 이미 오른쪽에 열린 기능의 '설정 ›' 을 다시 누르면 오른쪽을 닫음
    if (hasMore(f)) { if (target.closest('.etk-row-more')) go(wide() && ui.view === f.id ? null : f.id); return; }
    const box = row.querySelector('.etk-check');
    if (!box.disabled) box.click();
}
function onStar(star) {
    const f = FEATURES.find(x => x.id === ui.view);
    if (!f) return;
    const list = quick(), at = list.indexOf(f.id), pinned = at < 0;
    pinned ? list.push(f.id) : list.splice(at, 1);
    star.classList.toggle('fa-solid', pinned); star.classList.toggle('fa-regular', !pinned); star.classList.toggle('etk-on', pinned);
    save(); refreshLauncher();
}
async function onDialogClick(e, close) {
    const t = e.target;
    if (!t.closest('.etk-menu, .etk-more')) closeMenu();
    if (t.closest('.etk-close')) return close();
    if (t.closest('.etk-back, .etk-pane-close')) return go(null);
    if (t.closest('.etk-more')) return toggleMenu();
    if (t.closest('.etk-go-server')) return go(SERVER_TAB);
    const item = t.closest('.etk-menu-item');
    if (item) return menuAction(item.dataset.act);
    const tab = t.closest('.etk-tab');
    if (tab) return pickTab(tab.dataset.tab);
    // 상태 글 버튼은 줄(펼치기 · 갈래로 가기)보다 먼저 받음: 같은 줄 안에 있어 줄 누르기로 새지 않게
    const stBtn = t.closest('.etk-st-btn');
    if (stBtn) return onServerSwitch(stBtn);
    const use = t.closest('.etk-use');
    if (use) return use.dataset.fold ? toggleUse(use.dataset.fold) : jumpTo(use.dataset.group, use.dataset.bundleTo);
    if (t.closest('.etk-use-plain')) return;
    const star = t.closest('.etk-star');
    if (star) return onStar(star);
    const f = FEATURES.find(x => x.id === ui.view);
    if (f && t.closest('.etk-run')) { if (settings().enabled[f.id]) running.get(f.id)?.open?.(); return; }
    const row = t.closest('.etk-row');
    if (row) onRowClick(row, t);
}

export function openDialog() {
    if (dialog()) return;
    const root = buildDialog();
    placeWindow();
    renderDialog();
    askServer();
    wireDialog(root);
}
// 창의 틀(위 줄 · 갈래 · 본문 · 메뉴 · 크기 손잡이)을 만들어 붙임
function buildDialog() {
    const root = document.createElement('div');
    root.id = 'etk_dialog';
    root.className = 'etk-settings';
    root.innerHTML = `
    <div class="etk-window" role="dialog" aria-label="breeze 설정">
        <div class="etk-top">
            <div class="etk-handle" aria-hidden="true"></div>
            <i class="fa-solid fa-grip-vertical etk-grip" title="끌어서 옮기기" aria-hidden="true"></i>
            <div class="etk-back fa-solid fa-arrow-left interactable" tabindex="0" title="목록으로"></div>
            <div class="etk-brand">${LOGO}<b class="etk-brand-name">breeze</b></div>
            <b class="etk-title"></b>
            <div class="etk-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" placeholder="기능 찾기 (번역, ㅂㅇ)"></div>
            <div class="etk-top-tools"></div>
            <div class="etk-more fa-solid fa-ellipsis interactable" tabindex="0" title="더 보기" aria-haspopup="menu"></div>
            <div class="etk-close fa-solid fa-xmark interactable" tabindex="0" title="닫기"></div>
        </div>
        <div class="etk-tabs" role="tablist"></div>
        <div class="etk-main"></div>
        <div class="etk-menu" role="menu" hidden></div>
        <div class="etk-rz etk-rz-w" data-rz="w"></div><div class="etk-rz etk-rz-e" data-rz="e"></div><div class="etk-rz etk-rz-s" data-rz="s"></div><div class="etk-rz etk-rz-sw" data-rz="sw"></div><div class="etk-rz etk-rz-se" data-rz="se" title="끌어서 창 크기 바꾸기"></div>
    </div>`;
    document.body.append(root);
    return root;
}
// 창의 신호 잇기: 굴림 자리 기억, 창 크기, 닫기 · Esc, 옮기기 · 크기 · 나눔, 찾기 칸, 누름 · 글쇠 · 체크
function wireDialog(root) {
    const main = root.querySelector('.etk-main');
    main.addEventListener('scroll', () => { if (!ui.view) ui.scroll = main.scrollTop; }, { passive: true });
    // 두 칸의 왼쪽 목록 굴림(굴림 신호는 위로 안 올라와서 먼저 받기로)
    //   굴릴 때 바로 읽으면 화면 계산을 그 자리에서 치르는 때가 있어서, 굴렸다는 것만 적고 다음에 그리기 전에 읽음
    main.addEventListener('scroll', (e) => { if (e.target.classList?.contains('etk-pane-list')) listScrolled = e.target; }, { passive: true, capture: true });
    // 창 크기가 바뀌어 두 칸이 되거나 풀리면 그에 맞게 다시 그림
    let wasTwo = wide();
    const onResize = () => { if (wide() !== wasTwo) { wasTwo = wide(); renderDialog(); } else placeWindow(); };
    const close = () => { takeListScroll(); rememberUi(); root.remove(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onResize); };
    // Esc: … 목록이 열려 있으면 그것만 닫고, 아니면 창을 닫음
    const onKey = (e) => {
        if (e.key !== 'Escape' || e.target.closest?.('.popup') || document.querySelector('dialog[open]')) return;
        e.stopPropagation();
        const menu = root.querySelector('.etk-menu');
        if (!menu.hidden) closeMenu(); else close();
    };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    // 실리태번은 열린 패널(확장 · 설정 등) 바깥을 누르면 그 패널을 닫는데(html 의 mousedown · touchstart), 이 창은 화면을 덮지 않아
    //   창 안을 누르는 것도 바깥으로 잡혀 열어 둔 패널이 닫혔음 → 창 안에서 누른 건 html 까지 올라가지 않게
    for (const k of ['mousedown', 'touchstart']) root.addEventListener(k, (e) => e.stopPropagation());
    wireMove(root);
    wireSheet(root, close);
    wireResize(root);
    wireSplit(root);
    root.querySelector('.etk-search input').addEventListener('input', (e) => { ui.query = e.target.value; ui.scroll = 0; renderDialog(); });
    root.addEventListener('click', (e) => onDialogClick(e, close));
    root.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const el = e.target.closest('.etk-st-btn, .etk-row, .etk-tab, .etk-menu-item, .etk-back, .etk-pane-close, .etk-close, .etk-more, .etk-star');
        if (!el || e.target !== el) return;
        // 직접 처리한 키는 위로 안 올려 보냄: 실리태번(keyboard.js handleGlobalKeyDown)도 .interactable 에서 Enter 를 클릭으로 바꿔 한 번 더 눌렀음(열자마자 닫힘, 2026-12-09)
        e.preventDefault(); e.stopPropagation();
        // 줄에서 Enter: 세부 설정은 '설정 ›' 을 눌러야만 열리므로, 키보드로는 그 줄의 '설정 ›' 을 대신 누른다(없으면 줄 그대로)
        (el.classList.contains('etk-row') ? el.querySelector('.etk-row-more') || el : el).click();
    });
    root.addEventListener('change', (e) => { if (e.target.classList.contains('etk-check')) onCheck(e.target); });
}
