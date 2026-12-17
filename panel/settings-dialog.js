// breeze 설정 창: 즐겨찾기 줄, 자리 메뉴(PC 는 왼쪽 화면 그림), 자리별 목록(묶음 제목 · 줄 · 그 자리 펼침 · 찾기), 맨 아래 네 줄, 창 열기와 다시 그리기, 누름 · 체크 처리.
import { koMatchPrepared, koPrepare } from '../lib/ko-match.js';
import { BUNDLES, PARTS, PART_PLAIN, PLACES } from '../features.js';
import { esc } from '../lib/util.js';
import { askServer, isOn, serverData, serverHasNews, serverNews, serverOf, setServerNames, usable, onServerSwitch, showServerStatus, tabIconHtml, toggleUse, wireTabIcon } from './server-plugin.js';
import { openReport, reportOn } from './problem-report-window.js';
import { placeWindow, wireMove, wireResize, wireSheet } from './window-frame.js';
import { showChangelog } from './changelog.js';
import { refreshLauncher } from './launcher.js';

// index.js 가 가진 것(설정 · 기능 켜고 끄기 · 상태 표시 · 요술봉): 순환 import 를 만들지 않게 index.js 가 읽힐 때 connect 로 넘겨 받음
let ALL, LOGO, SERVER_TAB, addWandCheck, dialog, featureInfo, isNewFeature, isServer, makeApi, markSeen, featureNoteHtml, pillHtml, quick, rememberUi, running, save, setBundle, setEnabled, settings, shownState, stateHtml, togglePause, ui;
export function connect(host) { ({ ALL, LOGO, SERVER_TAB, addWandCheck, dialog, featureInfo, isNewFeature, isServer, makeApi, markSeen, featureNoteHtml, pillHtml, quick, rememberUi, running, save, setBundle, setEnabled, settings, shownState, stateHtml, togglePause, ui } = host); }

// 세부 설정이 없는 기능도 쉬는 중 · 일부 쉼 · 물러남 · 오류면 눌러서 그 이유를 볼 수 있게(이유는 펼친 칸에만 나옴)
const onNow = (f) => pending.get(f.id)?.on ?? isOn(f);   // 화면에 보일 켜짐: 방금 누른 스위치는 아직 켜고 끄기 전이라도 누른 대로
const stateOf = (f) => (isServer(f) || onNow(f) ? shownState(f.id) : null) || null;
export const hasMore = (f) => (isServer(f) ? (!!f.hasOptions || !!stateOf(f)) && serverOf(f).have : !!(f.hasOptions || stateOf(f)));
export const sheet = () => matchMedia('(max-width: 700px)').matches;
// PC(아래에서 올라오는 창이 아니고, 넓힐 자리가 있을 때): 창을 넓게 열어 왼쪽에 화면 그림, 오른쪽에 목록
export const NARROW_W = 460;
export const WIDE_W = 780;   // 900 이면 설명 글 끝에서 스위치까지 183~259px 비었음
export const wide = () => !sheet() && innerWidth - 16 >= 760;

export const newBadge = (on) => (on ? '<span class="etk-new-badge" title="새 기능">N</span>' : '');
export const iconHtml = (name) => `<i class="fa-solid fa-${esc(name)} etk-row-icon" aria-hidden="true"></i>`;
const ic = (name, cls = '') => `<i class="fa-solid fa-${esc(name)} etk-ic${cls ? ` ${cls}` : ''}" aria-hidden="true"></i>`;
// 이름 옆 별: 켜짐은 꽉 찬 노랑, 꺼짐은 속이 빈 테두리(굵은 글꼴만 있어 SVG 로 그림). 누르는 범위 24x24
const starHtml = (on, name) => `<span class="etk-fstar${on ? ' etk-on' : ''}" role="button" tabindex="0" aria-pressed="${on}" aria-label="${esc(name)} 즐겨찾기" title="즐겨찾기"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.1l-5.7 3.2 1.2-6.4-4.7-4.4 6.4-.8z" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></span>`;
// 켜고 끄는 스위치: 보이는 건 44x22, 안의 체크칸은 투명하게 덮어 눌림을 받음
const switchHtml = (on, label, disabled, cls = 'etk-check') => `<label class="etk-sw"><input type="checkbox" class="${cls}"${on ? ' checked' : ''}${disabled ? ' disabled' : ''} aria-label="${esc(label)}"><i aria-hidden="true"></i></label>`;

// ── 자리: 기능이 어느 메뉴의 어느 자리에 보이는지(features.js PLACES · PARTS)
let partLists = null;
function parts() {
    if (partLists) return partLists;
    const list = ALL.filter(f => f.group), at = new Map(list.map(f => [f.id, f])), used = new Set();
    partLists = {};
    for (const [k, p] of Object.entries(PARTS)) { partLists[k] = p.ids.map(id => at.get(id)).filter(Boolean); for (const f of partLists[k]) used.add(f.id); }
    for (const f of list) if (!used.has(f.id)) partLists[f.group === '속도' ? 'speed' : 'etc'].push(f);
    return partLists;
}
const partKeyOf = (id) => Object.keys(parts()).find(k => parts()[k].some(f => f.id === id));
const placeOfPart = (k) => PLACES.find(p => p.parts.includes(k));
export const placeKeyOf = (id) => placeOfPart(partKeyOf(id))?.key || 'etc';
const placeName = (p) => PARTS[p.key].name;
const placeFeatures = (p) => p.parts.flatMap(k => parts()[k]);
// 찾기 결과 줄에 적는 자리 이름: 메뉴 이름, 그 안의 자리면 '그 밖에, 속도'
function placeText(f) { const k = partKeyOf(f.id), p = placeOfPart(k); return p.key === k ? PARTS[k].name : `${placeName(p)}, ${PARTS[k].name}`; }
// 켜 둔 수/전체 수. 덜 켠 자리는 etk-some(머리 숫자를 회색 바탕, 보통 글자색으로)
//   서버 플러그인이 없어 켤 수 없는 서버 기능은 세지 않음(다 켜도 '덜 켬'으로 남지 않게)
const missing = (f) => isServer(f) && serverOf(f).ready && !serverOf(f).have;
const countHtml = (all) => { const fs = all.filter(f => !missing(f)), on = fs.filter(onNow).length; return `<span class="etk-n${on < fs.length ? ' etk-some' : ''}">${on}/${fs.length}</span>`; };

// ── 목록 한 줄: 아이콘, 이름과 별, 설명, (세부 설정이 있으면) '설정', 스위치. '설정'을 누르면 그 자리에서 펼쳐짐
function rowDesc(f) {
    if (!isServer(f)) return (stateOf(f) === 'server' && featureInfo.get(f.id)?.short) || f.desc;
    const st = serverOf(f);
    if (!st.ready) return '서버 플러그인을 확인하고 있어요';
    if (!st.have) return f.desc;
    // 서버 기능을 모두 꺼 둔 동안은 켜 둔 값이 그대로여도 쉼(다시 켜면 돌아옴)
    if (serverData.paused) return '서버 기능을 모두 꺼 둬서 쉬고 있어요';
    return st.pending ? `서버를 다시 켜면 ${st.on ? '켜져요' : '꺼져요'}` : f.desc;
}
function openHtml(f) {
    if (isServer(f)) {
        const st = serverOf(f), tabOn = serverData?.features?.tab_icon === 'on';
        const tools = f.id !== 'srv:tab_icon' ? '' : tabOn ? tabIconHtml() : '<div class="etk-empty-line">켜고 실리태번 서버를 다시 켜면 그림을 고를 수 있어요</div>';
        return `${stateHtml(f.id)}${st.pending ? `<div class="etk-f-note">서버를 다시 켜면 ${st.on ? '켜져요' : '꺼져요'}</div>` : ''}${tools}`;
    }
    const on = !!settings().enabled[f.id] && onNow(f);
    return `${stateOf(f) ? stateHtml(f.id) : ''}${on ? featureNoteHtml(f.id) : ''}${f.hasOptions ? (on ? `<div class="etk-options" data-options="${esc(f.id)}" data-title="${esc(f.name)}"></div>` : '<div class="etk-empty-line">켜면 세부 설정을 바꿀 수 있어요</div>') : ''}`;
}
function rowHtml(f, place = '') {
    const on = onNow(f), dead = missing(f), more = !dead && hasMore(f), open = more && opened.has(f.id);
    const link = dead ? `<span class="etk-rs etk-go-server" role="button" tabindex="0">서버 플러그인을 설치하면 쓸 수 있어요${ic('chevron-right', 'etk-cv')}</span>`
        : more ? `<span class="etk-rs etk-rs-more" role="button" tabindex="0" aria-expanded="${open}">${f.hasOptions ? '설정' : '자세히'}${ic(open ? 'chevron-up' : 'chevron-down', 'etk-cv')}</span>` : '';
    return `<div class="etk-f${on ? '' : ' etk-off'}${dead ? ' etk-dead' : ''}" data-id="${esc(f.id)}">${ic(f.icon, 'etk-ri')}
        <div class="etk-rt"><div class="etk-rn"><b>${esc(f.name)}</b>${newBadge(isNewFeature(f))}${starHtml(quick().includes(f.id), f.name)}${stateOf(f) ? pillHtml(f.id) : ''}</div>${place ? `<div class="etk-rp">${esc(place)}</div>` : ''}<div class="etk-rd">${esc(rowDesc(f))}</div>${link}</div>
        ${dead ? '<span></span>' : switchHtml(on, f.name, !usable(f))}${open ? `<div class="etk-f-open etk-detail" data-id="${esc(f.id)}">${openHtml(f)}</div>` : ''}</div>`;
}
// 자리 하나: 머리(이름, 켜 둔 수/전체 수), 묶음 없는 줄, 그다음 묶음(그 자리에 둘 이상)마다 작은 제목과 모두 켜기 · 끄기
function partHtml(k, head) {
    const list = parts()[k], plain = PART_PLAIN[k] || [], n = {};
    for (const f of list) if (f.bundle && !plain.includes(f.bundle)) n[f.bundle] = (n[f.bundle] || 0) + 1;
    const grouped = (f) => f.bundle && n[f.bundle] > 1, isPlain = (f) => plain.includes(f.bundle);
    const solo = [...list.filter(f => !grouped(f) && !isPlain(f)), ...list.filter(isPlain)], bundles = [...new Set(list.filter(grouped).map(f => f.bundle))];
    const bundleHtml = (b) => {
        const m = list.filter(f => f.bundle === b), can = m.filter(usable), allOn = can.length > 0 && can.every(onNow);
        const all = can.length ? `<span class="etk-all" role="button" tabindex="0" data-part="${k}" data-bundle="${esc(b)}" data-on="${allOn ? '' : '1'}">${allOn ? '모두 끄기' : '모두 켜기'}</span>` : '';
        return `<div class="etk-bh"><b>${esc(b)}</b>${newBadge(m.some(isNewFeature))}${countHtml(m)}<span class="etk-grow"></span>${all}</div>${m.map(f => rowHtml(f)).join('')}`;
    };
    // 메뉴 첫 머리는 그 메뉴 전체 합(PC 그림 칸 숫자와 같음), 둘째 자리부터는 그 자리 숫자
    return `<div class="etk-sec" data-part="${k}"><div class="etk-sh"><b>${esc(PARTS[k].name)}</b>${countHtml(head || list)}</div>${solo.map(f => rowHtml(f)).join('')}${bundles.map(bundleHtml).join('')}</div>`;
}
// 맨 아래 네 줄(예전 … 메뉴의 것): 서버 플러그인 · 문제 보고 · 업데이트 내역 · 전부 잠시 끄기
function serverNote() {
    if (serverData === undefined) return '';
    if (!serverData) return '설치하는 법';
    const { restart, newer } = serverNews(serverData);
    if (restart) return '서버를 다시 켜면 바뀐 것이 적용돼요';
    if (newer) return '새 버전이 있어요';
    if (!serverData.paused) return '작동 중';
    return settings().paused?.length ? '잠시 꺼 뒀어요' : '꺼 뒀어요';
}
// 맨 아래 줄들: 전부 잠시 끄기, 문제 보고, 업데이트 내역, 서버 플러그인(전부 잠시 끄기가 맨 위, 서버 플러그인이 맨 아래).
//   서버 플러그인은 다른 화면으로 넘어가지 않고 줄 아래에 펼침. 펼친 칸은 줄의 형제: 줄 안에 두면 칸 안을 누를 때 줄이 접힘
const SRV = 'nav:server';
// 그 자리에서 펼쳐 둔 것들(기능 id, 서버 플러그인은 SRV). 여럿을 같이 열어 둘 수 있음. 메뉴를 옮기면 다 접음
const opened = new Set();
// 방금 누른 스위치(id → { on, at, timer }). 기능을 켜고 끄는 일과 목록 다시 그리기가 화면을 붙잡아 스위치가 버벅거렸음
//   → 스위치가 다 움직인 뒤(MOVE_MS)에 그 일을 함. 그사이 다른 일로 목록을 다시 그려도 누른 모습과 움직임이 이어짐(style.css .etk-move)
const pending = new Map(), MOVE_MS = 300;
let fresh = null;   // 방금 펼친 것(다음에 그릴 때 한 번만 부드럽게 열림)
function navHtml() {
    const paused = !!settings().paused?.length, open = opened.has(SRV);
    const row = (act, icon, name, note, isNew, cv = 'chevron-right', more = '') => `<div class="etk-f etk-nav" role="button" tabindex="0" data-act="${act}"${more}>${ic(icon, 'etk-ri')}<div class="etk-rt"><div class="etk-rn"><b>${esc(name)}</b>${newBadge(isNew)}</div>${note ? `<div class="etk-rd">${esc(note)}</div>` : ''}</div><span class="etk-go">${ic(cv, 'etk-cv')}</span></div>`;
    return `<div class="etk-sec etk-navs">
        <div class="etk-f etk-nav-pause">${ic('pause', 'etk-ri')}<div class="etk-rt"><div class="etk-rn"><b>전부 잠시 끄기</b></div><div class="etk-rd">문제가 breeze 때문인지 볼 때</div></div>${switchHtml(paused, '전부 잠시 끄기', false, 'etk-pause-check')}</div>
        ${row('report', 'bug', '문제 보고', reportOn() ? '기록 중이에요' : '문제가 생기는 순간을 기록해서 보낼 수 있어요')}${row('log', 'clock-rotate-left', '업데이트 내역')}${row('server', 'server', '서버 플러그인', serverNote(), serverHasNews(), open ? 'chevron-up' : 'chevron-down', ` data-id="${SRV}" aria-expanded="${open}"`)}
        ${open ? '<div class="etk-srv-open"><div class="etk-server">확인하고 있어요</div></div>' : ''}</div>`;
}
// 찾기: 메뉴 대신 결과만, 줄마다 이름 아래 어느 자리 것인지
// 찾을 글(기능 이름, 설명, 옛 이름, 묶음 글)은 바뀌지 않아 기능마다 한 번만 다듬어 둠
const hay = new Map();
function hayOf(f) {
    if (!hay.has(f.id)) { const b = f.bundle && BUNDLES[f.bundle]; hay.set(f.id, [koPrepare(`${f.name} ${f.desc} ${f.alias || ''}`), b ? koPrepare(`${f.bundle} ${b.desc} ${b.alias || ''}`) : '']); }
    return hay.get(f.id);
}
function foundHtml(query) {
    const q = koPrepare(query);
    const found = PLACES.flatMap(placeFeatures).filter(f => hayOf(f).some(t => t && koMatchPrepared(t, q)));
    if (!found.length) return '<div class="etk-none"><div>맞는 기능이 없어요</div><span class="etk-all etk-clear-find" role="button" tabindex="0">찾기 지우기</span></div>';
    return `<div class="etk-sec"><div class="etk-sh"><b>찾은 기능</b>${countHtml(found)}</div>${found.map(f => rowHtml(f, placeText(f))).join('')}</div>`;
}
function listHtml() {
    const q = ui.query.trim();
    if (q) return foundHtml(q);
    const p = PLACES.find(x => x.key === ui.place) || PLACES[0];
    return p.parts.map((k, i) => partHtml(k, i ? null : placeFeatures(p))).join('') + (p.key === 'etc' ? navHtml() : '');
}

// ── 목록 위: 즐겨찾기 줄, 잠시 꺼 둔 알림, 자리 메뉴(좁은 창), 화면 그림(넓은 창)
function favHtml() {
    const fs = quick().map(id => ALL.find(f => f.id === id && f.group)).filter(Boolean);
    if (!fs.length) return '';   // 즐겨찾기가 없으면 줄을 두지 않음
    return `<div class="etk-fav${ui.favOpen ? ' etk-open' : ''}">${ic('star', 'etk-fs')}<span class="etk-fn">즐겨찾기</span><div class="etk-fl">${fs.map(f => `<span class="etk-fi" role="button" tabindex="0" data-fav="${esc(f.id)}" aria-label="${esc(f.name)}">${ic(f.icon)}<span>${esc(f.name)}</span></span>`).join('')}</div>
        <span class="etk-fm" role="button" tabindex="0" aria-expanded="${!!ui.favOpen}" aria-label="즐겨찾기 ${ui.favOpen ? '접기' : '모두 보기'}"><span class="etk-fc"></span>${ic(ui.favOpen ? 'chevron-up' : 'chevron-down')}</span></div>`;
}
// 즐겨찾기 줄: 끝까지 다 들어가는 항목만 남기고 숨긴 수를 +n 으로. 다 들어가면 펼침 버튼도 숨김
function fitFav(root) {
    const fav = root.querySelector('.etk-fav');
    if (!fav) return;
    const fl = fav.querySelector('.etk-fl'), fm = fav.querySelector('.etk-fm'), items = [...fl.children];
    for (const x of items) x.hidden = false;
    fm.hidden = false;
    if (ui.favOpen) { fav.querySelector('.etk-fc').textContent = ''; return; }
    const right = fl.getBoundingClientRect().right;
    let hidden = 0;
    for (const x of items) if (hidden || x.getBoundingClientRect().right > right + .5) { x.hidden = true; hidden++; }
    fav.querySelector('.etk-fc').textContent = hidden ? `+${hidden}` : '';
    fm.hidden = !hidden;
}
function noteHtml() {
    const paused = settings().paused;
    return paused?.length ? `<div class="etk-pnote">${ic('pause')}<span>breeze 기능 ${paused.length}개를 잠시 꺼 뒀어요. 서버 플러그인 기능은 새로고침해야 꺼져요.</span><span class="etk-all etk-resume" role="button" tabindex="0">다시 켜기</span></div>` : '';
}
const placeNew = (p) => placeFeatures(p).some(isNewFeature) || (p.key === 'etc' && serverHasNews());
function menuHtml() {
    const q = ui.query.trim();
    return PLACES.map(p => `<div class="etk-mi${!q && p.key === ui.place ? ' etk-cur' : ''}" role="tab" tabindex="0" data-place="${p.key}" aria-selected="${!q && p.key === ui.place}">${ic(PARTS[p.key].icon)}<span>${esc(placeName(p))}${newBadge(placeNew(p))}</span></div>`).join('');
}
// PC 왼쪽: 실리태번 화면 그림. 자리마다 같은 형식의 머리(아이콘, 이름, 숫자, 화살표)를 달아 누르는 메뉴로 읽히게
function mapHtml() {
    const q = ui.query.trim(), by = Object.fromEntries(PLACES.map(p => [p.key, p]));
    const head = (k) => `<div class="etk-rl">${ic(PARTS[k].icon)}<b>${esc(PARTS[k].name)}${newBadge(placeNew(by[k]))}</b><span class="etk-grow"></span>${countHtml(placeFeatures(by[k]))}${ic('chevron-right', 'etk-cv')}</div>`;
    const card = (k, draw, solo) => `<div class="etk-rg${!q && k === ui.place ? ' etk-cur' : ''}${solo ? ' etk-solo' : ''}" role="tab" tabindex="0" data-place="${k}" aria-selected="${!q && k === ui.place}">${head(k)}${draw}</div>`;
    const bar = (w) => `<span class="etk-d-bar" style="width:${w}"></span>`;
    return `<div class="etk-mcap">메뉴</div>${card('speed', '', true)}<div class="etk-scr">
        ${card('top', `<div class="etk-dr etk-d-top">${['sliders', 'plug', 'font', 'book-atlas', 'user-gear', 'image', 'cubes', 'face-smile', 'address-card'].map(n => ic(n)).join('')}</div>`)}
        ${card('mes', `<div class="etk-dr etk-d-mes"><div class="etk-d-name"><span class="etk-d-av"></span>${bar('56px')}<span class="etk-grow"></span>${ic('ellipsis')}</div>${bar('92%')}${bar('76%')}${bar('40%')}</div>`)}
        ${card('in', `<div class="etk-dr etk-d-in">${ic('bars')}${ic('wand-magic-sparkles', onNow(ALL.find(f => f.id === 'wand_window')) ? 'etk-wd' : '')}<span class="etk-grow"></span>${ic('paper-plane')}</div>`)}
    </div>${card('toast', '', true)}${card('deco', '', true)}${card('etc', '', true)}`;
}

// ── 그리기
// 목록 칸. 펼쳐 둔 세부 설정 칸은 다시 그려도 그대로 끼움(글을 쓰던 칸이 날아가지 않게)
//   탭 그림 칸도 그대로 끼움(그릴 때마다 그림과 상태를 다시 받아 오지 않게). 빈 칸(기능을 불러오기 전에 그려진 것)은 다시 채움
let tailPad = 0;   // 즐겨찾기에서 고른 줄을 맨 위로 올리느라 목록 끝에 띄운 높이(자리를 옮기거나 찾기 전까지 유지)
function renderList(main) {
    if (ui.opt) { opened.add(ui.opt); ui.opt = null; }   // 밖에서 '이 기능의 설정을 펼쳐 달라'고 남긴 것(index.js openOptions)
    const kept = new Map([...main.querySelectorAll('.etk-options[data-options]')].map(k => [k.dataset.options, k])), keptTab = main.querySelector('.etk-tab-icon-tools'), keptSrv = main.querySelector('.etk-server'), act = document.activeElement;
    main.innerHTML = listHtml() + (tailPad ? `<div class="etk-tail" style="height:${tailPad}px"></div>` : '');
    for (const box of main.querySelectorAll('.etk-options[data-options]')) {
        const old = kept.get(box.dataset.options);
        if (old?.childElementCount) { box.replaceWith(old); if (old.contains(act)) act.focus({ preventScroll: true }); }
        else renderOptions(box.dataset.options);
    }
    for (const [id, { at }] of pending) {
        const since = Math.round(performance.now() - at);
        if (since < 250) for (const sw of main.querySelectorAll(`.etk-f[data-id="${CSS.escape(id)}"] .etk-sw`)) { sw.classList.add('etk-move'); sw.style.setProperty('--d', `${-since}ms`); }
    }
    // 방금 펼친 칸만 부드럽게 열림(다시 그릴 때마다 움직이면 열려 있던 칸까지 들썩임)
    const soft = fresh && (fresh === SRV ? main.querySelector('.etk-srv-open') : main.querySelector(`.etk-f[data-id="${CSS.escape(fresh)}"] .etk-f-open`));
    fresh = null;
    if (soft) { soft.classList.add('etk-opening'); soft.addEventListener('animationend', () => soft.classList.remove('etk-opening'), { once: true }); }
    // 펼친 서버 플러그인 칸: 그려 둔 것이 있으면 그대로 끼우고(다시 물으면 '확인하고 있어요'가 깜빡임), 처음 펼칠 때만 서버에 물음
    const srv = main.querySelector('.etk-server');
    if (srv && keptSrv) { srv.replaceWith(keptSrv); if (keptSrv.contains(act)) act.focus({ preventScroll: true }); }
    else if (srv) showServerStatus().then(() => srvTop && toServerRow(main));
    const tab = main.querySelector('.etk-tab-icon-tools');
    if (tab && keptTab) tab.replaceWith(keptTab);
    else if (tab) wireTabIcon(tab.parentElement).catch(e => console.warn('[Breeze] 탭 그림 칸', e));
}
// 다시 그리면 눌렀던 것이 새로 만들어져 키보드 초점이 사라짐 → 같은 줄의 같은 것에 돌려줌
const FOCUS_KINDS = ['etk-check', 'etk-pause-check', 'etk-fstar', 'etk-rs-more', 'etk-go-server', 'etk-resume', 'etk-clear-find', 'etk-all', 'etk-fm', 'etk-nav', 'etk-fi', 'etk-mi', 'etk-rg'];
const focusKey = (el) => `${el.closest('.etk-f')?.dataset.id || ''}|${el.dataset.place || el.dataset.fav || el.dataset.bundle || el.dataset.act || ''}`;
function focusMark(root) {
    const a = document.activeElement;
    if (!a || !root.contains(a) || a.closest('.etk-options')) return null;
    const kind = FOCUS_KINDS.find(c => a.classList.contains(c));
    return kind ? { kind, key: focusKey(a) } : null;
}
function focusBack(root, m) {
    if (m && !root.contains(document.activeElement)) [...root.querySelectorAll(`.${m.kind}`)].find(x => focusKey(x) === m.key)?.focus({ preventScroll: true });
}
// 목록과 그 위(즐겨찾기 · 알림 · 메뉴 · 그림)를 다시 그림, 보던 자리 유지
export function rerenderList() {
    const root = dialog();
    if (!root || ui.view) return;
    const main = root.querySelector('.etk-main'), top = main.scrollTop, mark = focusMark(root);
    renderAbove(root);
    renderList(main);
    main.scrollTop = top;
    focusBack(root, mark);
}
function renderAbove(root) {
    root.querySelector('.etk-favbox').innerHTML = favHtml() + noteHtml();
    const places = root.querySelector('.etk-places');
    places.innerHTML = menuHtml();
    root.querySelector('.etk-map').innerHTML = mapHtml();
    root.classList.toggle('etk-finding', !!ui.query.trim());
    // 휴대폰 메뉴 줄은 옆으로 스크롤: 고른 칸이 가려져 있으면 보이는 데까지만 옮김(메뉴 줄이 보일 때만 잼)
    const cur = places.offsetParent && places.querySelector('.etk-cur');
    if (cur) { const c = cur.getBoundingClientRect(), p = places.getBoundingClientRect(); if (c.left < p.left + 16) places.scrollLeft -= p.left + 16 - c.left; else if (c.right > p.right - 16) places.scrollLeft += c.right - p.right + 16; }
    fitFav(root);
}
export function renderDialog() {
    const root = dialog();
    if (!root) return;
    // 예전 버전이 기억해 둔 화면(기능 세부 화면, 서버 플러그인 화면)은 그 자리에서 펼친 것으로 바꿈
    if (ui.view) {
        const f = ui.view !== SERVER_TAB && ALL.find(x => x.id === ui.view && x.group);
        if (f) { ui.place = placeKeyOf(f.id); ui.opt = f.id; ui.jump = f.id; }
        else if (ui.view === SERVER_TAB) { ui.place = 'etc'; opened.add(SRV); srvTop = true; }
        ui.view = null;
    }
    placeWindow();
    const input = root.querySelector('.etk-search input');
    if (input.value !== ui.query) input.value = ui.query;
    const main = root.querySelector('.etk-main'), top = main.scrollTop || ui.scroll, mark = focusMark(root);
    renderAbove(root);
    renderList(main);
    main.scrollTop = top;
    focusBack(root, mark);
    if (ui.jump) { const row = main.querySelector(`.etk-f[data-id="${CSS.escape(ui.jump)}"]`); ui.jump = null; if (row) showAtTop(main, row); }
    rememberUi();
}
// 즐겨찾기에서 고른 줄을 목록 맨 위에 보여 주고 잠깐 바탕을 깔아 알림. 목록 끝 쪽 줄도 맨 위까지 올라오게 모자란 만큼 아래를 띄움(tailPad: 그 줄을 누르며 다시 그려도 줄이 내려앉지 않게 둠)
function showAtTop(main, row) {
    const need = row.getBoundingClientRect().top - main.getBoundingClientRect().top, room = main.scrollHeight - main.clientHeight - main.scrollTop;
    main.querySelector('.etk-tail')?.remove();
    tailPad = need > room ? Math.ceil(need - room) : 0;
    if (tailPad) main.insertAdjacentHTML('beforeend', `<div class="etk-tail" style="height:${tailPad}px"></div>`);
    main.scrollTop += need;
    row.classList.add('etk-flash');
    setTimeout(() => row.classList.remove('etk-flash'), 1200);
}
// 서버 플러그인 줄을 목록 맨 위로(칸이 그려진 뒤에 잼: 그리기 전엔 아래가 모자라 못 올라감)
let srvTop = false;
function toServerRow(main) {
    const row = main.querySelector(`.etk-nav[data-id="${SRV}"]`);
    srvTop = false;
    if (row) main.scrollTop += row.getBoundingClientRect().top - main.getBoundingClientRect().top;
}
// 서버 플러그인 칸을 펼침(줄을 누름), 또는 다른 자리에서 그리로 감('서버 플러그인을 설치하면 쓸 수 있어요')
function toggleServer() {
    srvTop = !opened.delete(SRV); if (srvTop) { opened.add(SRV); fresh = SRV; }
    tailPad = 0;
    if (srvTop) rerenderList(); else closeSoft(dialog()?.querySelector('.etk-main .etk-srv-open'), dialog()?.querySelector('.etk-main .etk-nav[data-act="server"]'));
}
function openServer() {
    ui.place = 'etc'; ui.query = ''; opened.add(SRV); srvTop = true; tailPad = 0;
    renderDialog();
}
function pickPlace(key) {
    ui.place = key; ui.query = ''; ui.scroll = 0; ui.opt = null; opened.clear(); tailPad = 0;
    const root = dialog(), main = root.querySelector('.etk-main');
    renderDialog();
    main.scrollTop = 0;
}
// 즐겨찾기 줄의 이름, 서버 화면의 줄에서: 그 기능이 있는 자리로 가서 그 줄을 보여 줌
function jumpToFeature(id) {
    const place = placeKeyOf(id);
    if (place !== ui.place) opened.clear();
    ui.place = place; ui.query = ''; ui.jump = id; ui.favOpen = false; tailPad = 0;
    renderDialog();
}
// 서버 화면의 줄: 그 서버 기능을 가진 줄이 목록에 있으면 그 줄로, 없으면 그 분류가 있는 자리만 열고 줄은 가리키지 않음(엉뚱한 줄에 바탕이 깔렸음)
function jumpTo(group, bundle, names) {
    const own = ALL.find(x => x.group && x.server?.some(k => names.includes(k)));
    if (own) return jumpToFeature(own.id);
    const f = ALL.find(x => x.group === group && (!bundle || x.bundle === bundle));
    if (f) { ui.place = placeKeyOf(f.id); ui.query = ''; ui.opt = null; opened.clear(); tailPad = 0; }
    renderDialog();
}

// 펼쳐 둔 기능의 세부 설정 칸을 그린다(그 기능 파일이 options(box, api) 를 내보냄).
function renderOptions(id) {
    const box = dialog()?.querySelector(`[data-options="${CSS.escape(id)}"]`);
    if (!box) return;
    box.replaceChildren();
    const mod = running.get(id);
    if (mod?.options && settings().enabled[id]) { mod.options(box, makeApi(id)); addWandCheck(box, id); }
}
function toggleOpen(id) {
    if (!opened.delete(id)) { opened.add(id); markSeen(id); fresh = id; return rerenderList(); }
    const row = dialog()?.querySelector(`.etk-main .etk-f[data-id="${CSS.escape(id)}"]`);
    closeSoft(row?.querySelector(':scope > .etk-f-open'), row?.querySelector('.etk-rs-more'));
}
// 접을 때도 펼칠 때처럼 줄어들며 닫힘(전에는 바로 사라졌음).
//   화살표는 누르는 순간 바꾸고, 다 줄어든 뒤 목록을 다시 그림. 줄이는 중에 다른 일로 다시 그리면 그때 바로 사라짐
function closeSoft(box, btn) {
    if (!box || box.classList.contains('etk-closing') || matchMedia('(prefers-reduced-motion: reduce)').matches) return rerenderList();
    if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.querySelector('.fa-chevron-up')?.classList.replace('fa-chevron-up', 'fa-chevron-down'); }
    box.classList.remove('etk-opening');
    box.classList.add('etk-closing');
    let done = false;
    const end = () => { if (done) return; done = true; if (box.isConnected) rerenderList(); };
    box.addEventListener('animationend', end, { once: true });
    setTimeout(end, 400);   // 움직임이 돌지 않을 때(창이 가려짐 등)에도 닫힘
}

function onCheck(box) {
    if (box.classList.contains('etk-pause-check')) { flushPending(); return togglePause(); }
    const f = ALL.find(x => x.id === box.closest('.etk-f')?.dataset.id);
    if (!f) return;
    clearTimeout(pending.get(f.id)?.timer);
    pending.set(f.id, { on: box.checked, at: performance.now(), timer: setTimeout(() => applyCheck(f), MOVE_MS) });
    paintCheck(f, box.closest('.etk-f'));
}
// 누르는 순간 이름의 회색, 숫자, '모두 끄기' 글, 화면 그림의 마법봉, 쉬는 중 표시를 같이 바꿈(늦게 바뀌어 느려 보이지 않게).
//   누른 스위치는 움직이는 중이라 건드리지 않음
function paintCheck(f, row) {
    const root = dialog(), main = root.querySelector('.etk-main'), next = document.createElement('template');
    next.innerHTML = listHtml();
    const heads = [...next.content.querySelectorAll('.etk-sh, .etk-bh')];
    main.querySelectorAll('.etk-sh, .etk-bh').forEach((h, i) => heads[i] && h.replaceWith(heads[i]));
    const to = next.content.querySelector(`.etk-f[data-id="${CSS.escape(f.id)}"]`);
    row.className = to.className;
    row.querySelector(':scope > .etk-rt').replaceWith(to.querySelector(':scope > .etk-rt'));
    const open = row.querySelector(':scope > .etk-f-open'), openTo = to.querySelector(':scope > .etk-f-open');
    if (open && !onNow(f) && !isServer(f)) { if (openTo) open.replaceWith(openTo); else open.remove(); }   // 켤 때의 세부 설정은 기능이 켜진 뒤에 그림
    root.querySelector('.etk-map').innerHTML = mapHtml();
}
async function applyCheck(f) {
    const { on, timer } = pending.get(f.id);
    clearTimeout(timer);
    pending.delete(f.id);
    if (on === isOn(f)) return rerenderList();   // 눌렀다가 바로 되돌림(끌 때 걷은 세부 설정을 다시 그림)
    if (isServer(f)) return setServerNames(serverOf(f).names, on);   // 답이 오면 setServer 가 목록을 다시 그림
    if (!(await setEnabled(f.id, on))) toastr.info(`‘${f.name}’ 기능은 새로고침해야 완전히 꺼져요.`, 'breeze');
}
// '모두 켜기'나 '전부 잠시 끄기'를 누르면 기다리던 것부터 먼저 함(나중에 되살아나지 않게)
const flushPending = () => { for (const id of [...pending.keys()]) applyCheck(ALL.find(x => x.id === id)); };
function onStar(star) {
    const id = star.closest('.etk-f')?.dataset.id;
    if (!id) return;
    const list = quick(), at = list.indexOf(id);
    if (at < 0) list.push(id); else list.splice(at, 1);
    save(); refreshLauncher(); rerenderList();
}
function navAction(act) {
    if (act === 'server') return toggleServer();
    if (act === 'report') return openReport();
    if (act === 'log') return showChangelog();
}
function clearFind() {
    ui.query = ''; ui.scroll = 0; tailPad = 0;
    renderDialog();
    dialog()?.querySelector('.etk-search input')?.focus();
}
async function onDialogClick(e, close) {
    const t = e.target;
    if (t.closest('.etk-close')) return close();
    if (t.closest('.etk-go-server')) return openServer();
    if (t.closest('.etk-resume')) return togglePause();
    if (t.closest('.etk-clear-find')) return clearFind();
    const place = t.closest('[data-place]');
    if (place) return pickPlace(place.dataset.place);
    const fav = t.closest('.etk-fi');
    if (fav) return jumpToFeature(fav.dataset.fav);
    if (t.closest('.etk-fm')) { ui.favOpen = !ui.favOpen; return rerenderList(); }
    // 상태 글 버튼은 줄(펼치기 · 자리로 가기)보다 먼저 받음: 같은 줄 안에 있어 줄 누르기로 새지 않게
    const stBtn = t.closest('.etk-st-btn');
    if (stBtn) return onServerSwitch(stBtn);
    const use = t.closest('.etk-use');
    if (use) return use.dataset.fold ? toggleUse(use.dataset.fold) : jumpTo(use.dataset.group, use.dataset.bundleTo, (use.dataset.names || '').split(',').filter(Boolean));
    if (t.closest('.etk-use-plain')) return;
    const star = t.closest('.etk-fstar');
    if (star) return onStar(star);
    const all = t.closest('.etk-all[data-bundle]');
    if (all) { flushPending(); return setBundle(all.dataset.bundle, !!all.dataset.on, parts()[all.dataset.part].filter(f => f.bundle === all.dataset.bundle)); }
    const nav = t.closest('.etk-nav');
    if (nav) return navAction(nav.dataset.act);
    const more = t.closest('.etk-rs-more');
    if (more) return toggleOpen(more.closest('.etk-f').dataset.id);
}

export function openDialog() {
    if (dialog()) return;
    const root = buildDialog(), win = root.querySelector('.etk-window');
    win.classList.add('etk-new');   // 처음 자리 잡을 때는 폭이 움직이며 늘어나지 않게(style.css)
    placeWindow();
    renderDialog();
    askServer();
    wireDialog(root);
    setTimeout(() => win.classList.remove('etk-new'), 100);
}
// 창의 프레임(위 줄 · 즐겨찾기 · 메뉴 · 그림과 목록 · 크기 손잡이)을 만들어 붙임
function buildDialog() {
    const root = document.createElement('div');
    root.id = 'etk_dialog';
    root.className = 'etk-settings';
    root.innerHTML = `
    <div class="etk-window" role="dialog" aria-label="breeze 설정">
        <div class="etk-top">
            <div class="etk-handle" aria-hidden="true"></div>
            <div class="etk-brand">${LOGO}<b class="etk-brand-name">breeze</b></div>
            <label class="etk-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" placeholder="기능 찾기 (번역, ㅂㅇ)" aria-label="기능 찾기"></label>
            <div class="etk-close fa-solid fa-xmark interactable" role="button" tabindex="0" title="닫기" aria-label="닫기"></div>
        </div>
        <div class="etk-favbox"></div>
        <div class="etk-places" role="tablist"></div>
        <div class="etk-two"><div class="etk-map" role="tablist"></div><div class="etk-main"></div></div>
        <div class="etk-rz etk-rz-w" data-rz="w"></div><div class="etk-rz etk-rz-e" data-rz="e"></div><div class="etk-rz etk-rz-s" data-rz="s"></div><div class="etk-rz etk-rz-sw" data-rz="sw"></div><div class="etk-rz etk-rz-se" data-rz="se" title="드래그해서 창 크기 바꾸기"></div>
    </div>`;
    document.body.append(root);
    return root;
}
// 창의 이벤트 잇기: 스크롤 자리 기억, 창 크기, 닫기 · Esc, 옮기기 · 크기, 찾기 칸, 누름 · 키 · 체크
function wireDialog(root) {
    const main = root.querySelector('.etk-main');
    main.addEventListener('scroll', () => { if (!ui.view) ui.scroll = main.scrollTop; }, { passive: true });
    // 창 폭이 바뀌면 즐겨찾기 줄에 들어가는 수가 달라짐
    let fitting = 0;
    const refit = () => { cancelAnimationFrame(fitting); fitting = requestAnimationFrame(() => fitFav(root)); };
    const watch = new ResizeObserver(refit);
    watch.observe(root.querySelector('.etk-favbox'));
    const onResize = () => placeWindow();
    let finding = 0;
    const close = () => { clearTimeout(finding); cancelAnimationFrame(fitting); if (!ui.view) ui.scroll = main.scrollTop; rememberUi(); watch.disconnect(); root.remove(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onResize); };
    const onKey = (e) => {
        if (e.key !== 'Escape' || e.target.closest?.('.popup') || document.querySelector('dialog[open]')) return;
        e.stopPropagation();
        close();
    };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    // 실리태번은 열린 패널(확장 · 설정 등) 바깥을 누르면 그 패널을 닫는데(html 의 mousedown · touchstart), 이 창은 화면을 덮지 않아
    //   창 안을 누르는 것도 바깥으로 잡혀 열어 둔 패널이 닫혔음 → 창 안에서 누른 건 html 까지 올라가지 않게
    for (const k of ['mousedown', 'touchstart']) root.addEventListener(k, (e) => e.stopPropagation());
    wireMove(root);
    wireSheet(root, close);
    wireResize(root);
    // 찾기: 글자마다 통째로 다시 그리지 않게 잠깐 모아서(한글은 자모마다 이벤트가 옴)
    root.querySelector('.etk-search input').addEventListener('input', (e) => {
        ui.query = e.target.value;
        clearTimeout(finding);
        finding = setTimeout(() => { ui.scroll = 0; tailPad = 0; renderDialog(); main.scrollTop = 0; }, 80);
    });
    root.addEventListener('click', (e) => onDialogClick(e, close));
    root.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const el = e.target.closest('.etk-st-btn, .etk-use, [data-place], .etk-fi, .etk-fm, .etk-fstar, .etk-rs, .etk-all, .etk-nav, .etk-close');
        if (!el || e.target !== el) return;
        // 직접 처리한 키는 위로 안 올려 보냄: 실리태번(keyboard.js handleGlobalKeyDown)도 .interactable 에서 Enter 를 클릭으로 바꿔 한 번 더 눌렀음(열자마자 닫힘)
        e.preventDefault(); e.stopPropagation();
        el.click();
    });
    root.addEventListener('change', (e) => { if (e.target.matches('.etk-check, .etk-pause-check')) onCheck(e.target); });
}
