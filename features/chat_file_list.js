// 채팅 파일 관리 창 보기 쉽게(실리태번 창 그대로, 크기도 그대로).
// 실리태번 창은 채팅을 하나씩만 지우거나 내보낼 수 있고, 어떤 채팅인지는 열어서 읽어 봐야 안다.
// ① 줄마다 언제 · 메시지 몇 개 · (알면) 언제부터 며칠 한 채팅인지, 지금 열린 채팅 표시
// ② 줄의 ∨: 채팅을 열지 않고 처음 두 마디 · 끝 두 마디를 그 자리에(그때 한 번 그 채팅 파일을 읽음). 번역문(extra.display_text)이 있으면 번역문으로,
//    화면 표시용 정규식도 거쳐 채팅 화면에서 보이는 글로. 내보내기 · 지우기도 여기에(열기는 줄을 누르면 되므로 버튼을 두지 않음)(실리태번 버튼을 대신 눌러 줌, 지우기만 보관을 거치는 우리 흐름)
// ③ 정렬(최근 · 오래된 · 메시지 많은 · 이름) ④ '선택': 여러 개 골라 내보내기(zip) · 지우기. 지금 열린 채팅도 지울 수 있고, 지우면 실리태번처럼 다른 채팅으로 넘어감
// ⑤ 지우기 전에 채팅을 user/files 에 따로 보관(7일), 지운 직후 알림 · 이 창 위 줄의 보관함 · 세부 설정의 보관함에서 되돌리기. 보관에 실패한 채팅은 지우지 않음.
// 목록 자료(메시지 수 · 마지막 시각)는 실리태번이 받는 /api/chats/search 응답을 옆에서 읽기만 함(응답은 그대로).
// 언제 시작한 채팅인지는 목록 응답에 없어서: 한 번 펼쳐 본 채팅(브라우저에 기억) · 이름에 날짜가 든 채팅만 보임.
// 자리 안 적음: fetch(여러 확장이 늘 감싸는 공용 길이라 겹쳐도 같은 일이 아님. 이 기능이 맡는 것은 주소 몇 개)
import { saveUserFile } from '../lib/files.js';
import { toScreen } from '../lib/screen-text.js';
import { fromMadeResponse, extensionHas } from '../lib/who.js';
import { claimsFor } from '../lib/claims.js';
// 자리 장부(lib/claims.js): 숨기거나 대신 그리는 실리태번 채팅 목록 칸(목록, 줄의 정보 · 이름 바꾸기 · 내보내기 · 지우기 버튼, 줄 글)을 다른 쪽도 가로채면 겹침 알림
import { takePlannedRemoval, currentChat } from '../lib/planned_removal.js';
import { wrapMethod } from '../lib/wrap.js';
import { esc, urlPath, readStore, writeStore } from '../lib/util.js';
import { PLUGIN_BASE, pluginPost } from '../lib/plugin-api.js';

// 지운 채팅 보관 날수(사용자가 고름, 0 = 보관하지 않음). 묶음마다 지운 때 정한 날수로 비움(나중에 날수를 바꿔도 이미 보관한 것은 그대로)
const KEEP_CHOICES = [0, 1, 3, 7, 14, 30];
const keepDays = () => { const v = Number(opts().keepDays); return KEEP_CHOICES.includes(v) ? v : 7; };
const untilOf = (b) => b.until ?? b.at + 7 * 86400000;
// 보관할 것: 'all' 직접 지운 채팅 · 메시지도 남김, 'lost' 지우지 않았는데 사라진 것만 남김(기본은 처음부터 하던 'all')
const KEEP_SCOPES = {
    all: ['내가 지운 것도', '채팅이나 메시지를 지워도 지우기 전 채팅이 남아요'],
    lost: ['나도 모르게 사라진 것만', '불러오다 실패하거나 다른 기기에서 덮어써서 사라진 채팅만 남아요'],
};
const keepScope = () => (opts().keepScope in KEEP_SCOPES ? opts().keepScope : 'all');
const keepsMine = () => keepScope() === 'all';
const SPANS = 'breeze.chat-starts';
const SORTS = { recent: '최근 대화순', oldest: '오래된 대화순', count: '메시지 많은 순', name: '이름순' };
let api = null, orig = null, fetchHook = null, on = false, observer = null, closeWatch = null, claims = null;
let info = new Map();       // 파일 이름 → { count, last, size }
// 목록 요청을 다른 코드가 맡았나: 우리 fetch 를 거치지 않고 목록이 그려졌거나(missed), 서버가 아닌 코드가 만든 답이 왔거나(made: 주소 없는 응답)
let seenSearch = false, searchTaken = null;
const SEARCH_BACK = '{who}에서 \'管理聊天文件请求加速\'(채팅 파일 관리 요청 가속)를 끄고 새로고침하면 겹치는 부분도 breeze가 해요.';
const SEARCH_SAW = {
    missed: '채팅 파일 창의 목록을 이미 따로 불러오고 있어요',
    made: '채팅 파일 창의 목록을 이미 따로 불러오고 있어요',
};
let picked = new Set(), selecting = false, opened = new Set();
// 보관함 보기: 창을 따로 띄우지 않고 이 창의 목록 자리를 보관함으로 바꿔 보여 줌(창을 닫으면 목록으로)
let trashOpen = false;
const peeks = new Map();    // 범위|파일|마지막 시각 → { lines, total }
const ctx = () => api.ctx();
const list = () => document.getElementById('select_chat_div');
const popup = () => document.getElementById('select_chat_popup');
const opts = () => { const o = api.options(); o.sort ??= 'recent'; o.trash ??= []; return o; };

// 지금 창이 보여 주는 대상(캐릭터 또는 그룹)
function scope() {
    const c = ctx();
    if (c.groupId) return { group: String(c.groupId), name: c.groups.find(g => g.id == c.groupId)?.name || '' };
    const ch = c.characters[c.characterId];
    return ch ? { avatar: ch.avatar, name: ch.name } : null;
}
const scopeKey = (s) => (s?.group ? `g:${s.group}` : `c:${s?.avatar}`);
const post = (url, body) => fetch(url, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body) });

async function readChat(s, file) {
    ownRead++;
    let res;
    try { res = s.group ? await post('/api/chats/group/get', { id: file }) : await post('/api/chats/get', { ch_name: s.name, file_name: file, avatar_url: s.avatar }); }
    finally { ownRead--; }
    if (!res.ok) throw new Error(`채팅을 불러오지 못했어요 (${res.status})`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('채팅 내용을 읽지 못했어요.');
    return data;
}

// ── 언제 시작한 채팅인지(브라우저에 기억: 시작 시각은 안 바뀜)
let starts = null;
const loadStarts = () => { if (!starts) starts = readStore(SPANS, {}) || {}; return starts; };
function rememberStart(key, at) {
    const all = loadStarts();
    all[key] = at;
    const keys = Object.keys(all);
    if (keys.length > 600) for (const k of keys.slice(0, keys.length - 600)) delete all[k];
    writeStore(SPANS, all);
}
const stampOf = (v) => { try { const m = ctx().timestampToMoment(v); return m?.isValid?.() ? m.valueOf() : 0; } catch { return 0; } };
// 시작 날짜 = 첫 메시지 날짜: 서버 플러그인이 목록에 넣어 준 것 → 한 번 펼쳐 본 채팅(브라우저에 기억). 둘 다 없으면 안 보임.
// 채팅 이름의 날짜는 쓰지 않음: 분기 채팅은 원래 채팅 이름(날짜)을 물려받아서, 펼치기 전후로 시작 날짜가 달라졌음
function startOf(s, file) {
    return info.get(file)?.first || loadStarts()[`${scopeKey(s)}|${file}`] || 0;
}
// 모든 채팅을 같은 기준으로: 첫 메시지 날부터 마지막 메시지 날까지(지금 열린 채팅만 오늘까지 세면 기준이 둘이라 헷갈렸음)
function spanText(start, last) {
    if (!start || !last || last < start) return '';
    const day = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    const days = Math.round((day(last) - day(start)) / 86400000) + 1;
    const d = new Date(start), from = `${d.getMonth() + 1}월 ${d.getDate()}일`;
    return days <= 1 ? `${from} 하루` : `${from}부터 ${days}일`;
}

// ── 줄 꾸미기
const rows = () => [...list().querySelectorAll(':scope > .select_chat_block_wrapper')];
const fileOf = (row) => row.querySelector('.select_chat_block')?.getAttribute('file_name') || '';
const isCurrent = (row) => row.querySelector('.select_chat_block')?.getAttribute('highlight') === 'true';

// 마지막으로 대화한 때: 분기 채팅은 모채팅 메시지 시각을 그대로 물려받아 방금 만들어도 '한 달 전'이었음 → 만든 시각(서버가 분기 채팅에만 줌)과 둘 중 늦은 쪽
const lastAt = (d) => Math.max(stampOf(d?.last) || 0, d?.born || 0);
// 분기 채팅을 만든 시각: 파일 이름에 실리태번이 적어 둔 시각(…2026-03-12@22h35m56s…)을 읽는다.
// 서버가 주는 파일 만든 시각(branch_born)은 채팅을 저장할 때마다 파일이 새로 써져서 바뀌므로, 채팅을 열기만 해도 저장하는 확장이 있으면 '몇 초 전'이 되었다.
// 서버 값은 분기 채팅인지 알아보는 데만 쓴다
const NAME_STAMP = /(\d{4})-(\d{2})-(\d{2})@(\d{2})h(\d{2})m(\d{2})s/;
function bornOf(x) {
    if (!Number(x?.branch_born)) return 0;
    const m = NAME_STAMP.exec(String(x.file_name ?? ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0;
}
function infoText(s, file, current) {
    const d = info.get(file);
    if (!d) return '';
    const m = ctx().timestampToMoment(lastAt(d));
    const parts = [m?.isValid?.() ? m.fromNow() : '', `메시지 ${d.count}개`, spanText(startOf(s, file), stampOf(d.last)), d.size].filter(Boolean);
    return parts.join(' · ');
}

function decorateRow(row, s) {
    const block = row.querySelector('.select_chat_block'), file = fileOf(row);
    if (!block || !file) return;
    const current = isCurrent(row);
    let line = block.querySelector(':scope > .etk-cfl-info');
    if (!line) {
        line = document.createElement('div'); line.className = 'etk-cfl-info';
        const head = block.querySelector('[id="select_chat_name_wrapper"]');
        if (head) head.after(line); else block.prepend(line);
        const more = document.createElement('div');
        more.className = 'etk-cfl-more fa-solid fa-chevron-down interactable'; more.tabIndex = 0; more.title = '처음과 끝 대화 보기';
        (block.querySelector('.select_chat_actions') || block).after(more);
        // 이름 바꾸기는 줄에 바로(펼쳐야 나오는 버튼들 속에 있으면 이름 하나 바꾸려고 두 번 눌러야 했음)
        const ren = document.createElement('div');
        ren.className = 'etk-cfl-rename fa-solid fa-pencil interactable'; ren.tabIndex = 0; ren.title = '채팅 이름 바꾸기';
        more.before(ren);
        const check = document.createElement('input');
        check.type = 'checkbox'; check.className = 'etk-cfl-check'; check.tabIndex = -1;
        row.prepend(check);
    }
    line.innerHTML = `${current ? '<b class="etk-cfl-now">지금</b>' : ''}<span>${esc(infoText(s, file, current))}</span>`;
    const mes = block.querySelector('.select_chat_block_mes');
    if (mes) {
        const it = info.get(file), full = it?.full;
        if (it?.cut) fillCut(row, s, file, it);
        // 화면에 보일 글이 없는 답(태그 · 추론 글뿐)이면 빈 줄: 원문을 보이면 태그가 그대로 나왔음
        if (typeof full === 'string') { if (mes.textContent !== full) mes.textContent = full; }
        else if (mes.textContent.startsWith('...')) mes.textContent = mes.textContent.slice(3).trimStart();   // 앞 토막 표시는 빼고 보이는 글부터
    }
    const check = row.querySelector(':scope > .etk-cfl-check');
    check.checked = picked.has(file);
    row.classList.toggle('etk-cfl-picked', picked.has(file));
    row.classList.toggle('etk-cfl-current', current);
    row.classList.toggle('etk-cfl-open', opened.has(file));
    if (opened.has(file) && !block.querySelector(':scope > .etk-cfl-peek')) openPeek(row, s);
}

// 새 검색 결과는 실리태번이 최근 대화순으로 그린다. 줄을 옮기기 전에 그 순서를 기억한다.
const initialOrder = new WeakMap();
function sortRows() {
    const how = opts().sort;
    const current = rows();
    current.forEach((row, i) => { if (!initialOrder.has(row)) initialOrder.set(row, i); });
    if (how === 'recent' && ![...info.values()].some(d => d.born)) {
        if (current.some((row, i) => initialOrder.get(row) !== i)) {
            list().append(...current.sort((a, b) => initialOrder.get(a) - initialOrder.get(b)));
        }
        return;
    }
    const by = {
        recent: (a, b) => lastAt(info.get(b)) - lastAt(info.get(a)),
        oldest: (a, b) => lastAt(info.get(a)) - lastAt(info.get(b)),
        count: (a, b) => (info.get(b)?.count || 0) - (info.get(a)?.count || 0),
        name: (a, b) => a.localeCompare(b, undefined, { numeric: true }),
    }[how];
    const sorted = current.sort((a, b) => by(fileOf(a), fileOf(b)));
    list().append(...sorted);
}

function bulkChoice() {
    const files = rows().filter(r => !isCurrent(r)).map(fileOf);
    const clear = picked.size > 0 && files.every(f => picked.has(f));
    const label = clear ? '선택 해제' : '전체 선택';
    return { files, clear, label };
}
function bulkControl() {
    const { files, clear, label } = bulkChoice();
    if (!clear && !files.length) return '';   // 고를 것이 지금 열린 채팅뿐이면 눌러도 할 일이 없다
    return `<button type="button" class="menu_button etk-cfl-all">${label}</button>`;
}
function barHtml() {
    if (selecting) return `<span class="etk-cfl-count">${picked.size}개 선택</span><span class="etk-cfl-gap"></span>${bulkControl()}<div class="menu_button etk-cfl-done">끝내기</div>`;
    return `<select class="etk-cfl-sort text_pole" title="정렬">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${opts().sort === k ? ' selected' : ''}>${v}</option>`).join('')}</select><span class="etk-cfl-gap"></span>${trashButtonHtml()}<div class="menu_button etk-cfl-pick" title="여러 개 골라 내보내거나 지우기">선택</div>`;
}
// 보관함은 설정 창 깊은 곳에만 있어 찾아가기 번거로웠다 → '선택' 옆에 두고 든 묶음 수를 붙임(없으면 숫자 없이)
function trashButtonHtml() {
    const n = opts().trash.length;
    return `<div class="menu_button etk-cfl-trash-open"><i class="fa-solid fa-box-archive"></i>보관함${n ? `<b class="etk-cfl-badge">${n}</b>` : ''}</div>`;
}
function trashBarHtml() {
    return `<span class="interactable etk-cfl-back" tabindex="0"><i class="fa-solid fa-chevron-left"></i>채팅 목록</span><span class="etk-cfl-gap"></span>${trashCountHtml(opts().trash)}`;
}
let exporting = false;
function footHtml() {
    const total = [...picked].reduce((n, f) => n + (info.get(f)?.count || 0), 0);
    return `<span class="etk-cfl-count">메시지 ${total}개</span><span class="etk-cfl-gap"></span><div class="menu_button etk-cfl-export${picked.size && !exporting ? '' : ' disabled'}" aria-busy="${exporting}"><i class="fa-solid fa-file-export"></i> ${exporting ? '내보내는 중…' : '내보내기'}</div><div class="menu_button etk-cfl-delete${picked.size ? '' : ' disabled'}"><i class="fa-solid fa-trash-can"></i> 지우기</div>`;
}
function paintBars() {
    const p = popup(), l = list();
    if (!p || !l) return;
    let bar = p.querySelector(':scope > .etk-cfl-bar'), foot = p.querySelector(':scope > .etk-cfl-foot');
    if (!bar) { bar = document.createElement('div'); bar.className = 'etk-cfl-bar'; l.before(bar); bar.addEventListener('click', onBarClick); bar.addEventListener('change', onSortChange); }
    if (!foot) { foot = document.createElement('div'); foot.className = 'etk-cfl-foot'; l.after(foot); foot.addEventListener('click', onBarClick); }
    bar.innerHTML = trashOpen ? trashBarHtml() : barHtml();
    foot.innerHTML = footHtml();
    foot.hidden = !selecting;
    l.classList.toggle('etk-cfl-selecting', selecting);
    paintTrash(p, l);
}
// 보관함 보기는 목록 바로 아래 칸에 그리고 목록은 CSS 로 숨김(실리태번 목록 줄은 그대로 둬야 돌아왔을 때 다시 받지 않음)
function paintTrash(p, l) {
    let view = p.querySelector(':scope > .etk-cfl-trashview');
    p.classList.toggle('etk-cfl-trash-on', trashOpen);
    if (!trashOpen) { view?.remove(); return; }
    if (!view) { view = document.createElement('div'); view.className = 'etk-cfl-trashview'; l.after(view); view.addEventListener('click', trashAct); }
    // 되돌리거나 비운 뒤 다시 그려도 보던 자리 그대로
    const top = view.querySelector('.etk-cfl-trash')?.scrollTop ?? 0;
    view.innerHTML = `${TRASH_HINT}${trashListHtml(opts().trash)}`;
    view.querySelector('.etk-cfl-trash').scrollTop = top;
}

// 다른 쪽이 이미 줄에 체크칸을 넣어 두었으면(같은 '여러 개 고르기') 우리 '선택'은 쉼
const otherChecks = () => !!list()?.querySelector('.select_chat_block_wrapper input[type="checkbox"]:not(.etk-cfl-check)');

let painting = false;
function reportRest(taken) {
    const checks = taken && '채팅 줄에 체크칸이 이미 있어서 여러 개 고르기만 쉬어요.';
    const search = searchTaken && `${SEARCH_SAW[searchTaken]}. 그래서 미리보기 글과 메시지 수는 표시하지 못해요.`;
    if (!checks && !search) { if (rows().length) (claims ? claims.clear() : api.rest(null)); return; }   // 장부가 띄운 겹침은 남김
    const saw = [checks, search].filter(Boolean).join(' / ');
    if (!search) { api.rest('part', { saw, who: { kind: 'unknown' }, back: OTHER_BACK }); return; }
    // 답한 쪽을 이미 찾았으면 그대로(창을 다시 그릴 때마다 다시 찾지 않게)
    if (owner) { api.rest('part', { saw, who: owner.who, back: owner.back }); return; }
    lastSaw = saw;
    api.rest('part', { saw, who: { kind: 'unknown' }, whoLater: searchOwner, back: OTHER_BACK });
}
const OTHER_BACK = '{who}을 끄고 새로고침하면 겹치는 부분도 breeze가 해요.';
// 끌 설정 이름은 답한 쪽이 실제로 그 설정을 가졌을 때만(그 확장 파일에 그 설정 글이 있을 때) 알려 준다
const SEARCH_SETTING = '管理聊天文件请求加速';
// 목록 요청에 답한 쪽: 실리태번과 같은 목록 요청을 한 번 보내, 그 답을 서버 대신 지어 준 코드의 스택을 본다.
// 이유를 화면에 보여 줄 때 한 번만 불림(채팅 목록을 읽기만 하는 요청, 그 답은 버림)
let probing = false, owner = null, lastSaw = '';
async function searchOwner() {
    const s = scope();
    if (!s) return { kind: 'unknown', name: '' };
    probing = true;
    let who;
    try {
        who = await fromMadeResponse(() => fetch('/api/chats/search', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ query: '', avatar_url: s.avatar || null, group_id: s.group || null }) }).then(r => { void r.text(); return r; }));
    } finally { probing = false; }
    if (who.kind !== 'ext') return who;
    const back = who.folder && await extensionHas(who.folder, SEARCH_SETTING) ? SEARCH_BACK : OTHER_BACK;
    owner = { who, back };
    if (searchTaken) api.rest('part', { saw: lastSaw, who, back });
    return who;
}
// 목록 줄이 새로 그려질 때: 실리태번은 늘 목록 요청을 보낸 뒤 그 답으로 그리므로, 그 요청이 우리 쪽에 안 왔으면 다른 코드가 먼저 답한 것
let latestSearch = null;
function trackSearch(init) {
    let body;
    try { body = JSON.parse(init?.body); } catch { return null; }
    const target = scope();
    if (!target || typeof body?.query !== 'string' || body.query !== document.getElementById('select_chat_search')?.value) return null;
    if (target.group ? String(body.group_id) !== target.group : body.avatar_url !== target.avatar || body.group_id) return null;
    latestSearch = { query: body.query, scope: scopeKey(target), late: 0 };
    return latestSearch;
}
// 실리태번이 늦은 응답으로 목록을 덮었을 때만 직전 검색 결과를 되돌린다.
// fetch 응답과 보관함에서 별도로 읽는 파일 목록은 바꾸지 않는다.
function restoreSearchRows(records) {
    const search = latestSearch;
    if (!search?.late || !search.names || search.query !== document.getElementById('select_chat_search')?.value
        || search.scope !== scopeKey(scope())) return false;
    const matches = items => items.length === search.names.size && items.every(r => search.names.has(fileOf(r)));
    const prior = records.flatMap(r => [...r.removedNodes]).filter(n => n.classList?.contains('select_chat_block_wrapper'));
    if (!matches(prior) || matches(rows())) return false;
    search.late--;
    list().replaceChildren(...prior);
    return true;
}
function onListChange(records) {
    if (restoreSearchRows(records)) return;
    if (records.some(r => [...r.addedNodes].some(n => n.classList?.contains('select_chat_block_wrapper')))) {
        if (!seenSearch) searchTaken = 'missed';
        seenSearch = false;
    }
    requestAnimationFrame(decorate);
}
function decorate() {
    const l = list(), s = scope();
    if (!l || !s || painting) return;
    painting = true;
    observer?.disconnect();
    try {
        const names = new Set(rows().map(fileOf));
        for (const f of [...picked]) if (!names.has(f)) picked.delete(f);
        l.classList.add('etk-cfl');
        sortRows();
        for (const row of rows()) decorateRow(row, s);
        paintBars();
        const taken = otherChecks();
        popup()?.classList.toggle('etk-cfl-no-pick', taken);
        reportRest(taken);
    } finally {
        observer?.observe(l, { childList: true });
        painting = false;
    }
}

async function fillCut(row, s, file, it) {
    it.cut = false;
    try {
        // 마지막 글의 보일 글만 받음(스와이프 기록까지 받으면 한 번에 MB 단위였음)
        const res = await pluginPost('chat-peek', { group: !!s.group, avatar_url: s.avatar, file, lastOnly: true });
        if (!res.ok) return;
        const p = await res.json();
        if (!p.last || typeof p.last.text !== 'string') return;
        it.full = toScreen(p.last.text, s.avatar || null, !!p.last.is_user, p.last.preset || '').slice(0, 1500);
        if (row.isConnected) decorateRow(row, s);
    } catch { /* 빈 줄 그대로 */ }
}

// ── 펼쳐 보기
const clip = (t) => { const s = String(t || '').trim(); return s.length > 90 ? `${s.slice(0, 90)}…` : s; };
async function peekData(s, file) {
    const key = `${scopeKey(s)}|${file}|${info.get(file)?.last ?? ''}`;
    if (peeks.has(key)) return peeks.get(key);
    // 서버 플러그인이 있으면 처음 · 끝 두 마디만 받음(큰 채팅을 통째로 받아 읽으면 펼칠 때 화면이 멈춤), 없으면 통째로
    const isMsg = (m) => m && typeof m.mes === 'string' && !('chat_metadata' in m);
    let chat = null, msgs, total;
    try {
        const res = await pluginPost('chat-peek', { group: !!s.group, avatar_url: s.avatar, file });
        if (res.ok) {
            const p = await res.json();
            if (Array.isArray(p.all)) chat = p.all;
            else if (Array.isArray(p.head) && Array.isArray(p.tail)) {
                const head = p.head.filter(isMsg), tail = p.tail.filter(isMsg);
                total = Math.max(info.get(file)?.count ?? 0, head.length + tail.length);
                msgs = total <= head.length ? head : [...head.slice(0, 2), ...tail.slice(-2)];
                if (total > 4 && msgs.length === 4) msgs.total = total;
                chat = [p.head[0]];
            }
        }
    } catch { /* 플러그인 없음 */ }
    if (!msgs) { chat ??= await readChat(s, file); msgs = chat.filter(isMsg); }
    const first = stampOf(msgs[0]?.send_date) || stampOf(chat?.[0]?.create_date);
    if (first) rememberStart(`${scopeKey(s)}|${file}`, first);
    const count = msgs.total || msgs.length;
    const show = count <= 4 ? msgs.map((m, i) => [m, i < Math.ceil(msgs.length / 2) ? '처음' : '끝']) : [[msgs[0], '처음'], [msgs[1], '처음'], [msgs.at(-2), '끝'], [msgs.at(-1), '끝']];
    const lines = show.map(([m, where]) => ({
        where, name: m.name || '',
        // 번역문이 있으면 번역문(실리태번이 화면에 원문 대신 보여 주는 칸), 그다음 화면 표시용 정규식
        text: clip(toScreen(typeof m.extra?.display_text === 'string' && m.extra.display_text ? m.extra.display_text : m.mes, s.avatar || null, !!m.is_user, m.extra?.regex_preset || '')),
    }));
    const data = { lines, total: count };
    peeks.set(key, data);
    if (peeks.size > 40) peeks.delete(peeks.keys().next().value);
    return data;
}
async function openPeek(row, s) {
    const block = row.querySelector('.select_chat_block'), file = fileOf(row);
    let box = block.querySelector(':scope > .etk-cfl-peek');
    if (!box) { box = document.createElement('div'); box.className = 'etk-cfl-peek'; block.append(box); }
    box.innerHTML = '<div class="etk-cfl-wait">불러오는 중…</div>';
    let body;
    try {
        const d = await peekData(s, file);
        // '처음' · '끝'은 묶음 제목으로 한 번씩(줄마다 붙이면 '처음 처음 끝 끝'으로 되풀이돼 어수선했음), 줄에는 말한 사람만
        const line = (x) => `<div class="etk-cfl-line"><small>${esc(x.name)}</small><span>${esc(x.text) || '<i>(보이는 글 없음)</i>'}</span></div>`;
        const head = d.lines.filter(x => x.where === '처음'), tail = d.lines.filter(x => x.where === '끝');
        body = !d.total ? '<div class="etk-cfl-wait">메시지가 없어요</div>'
            : d.total <= 4 ? d.lines.map(line).join('')
                : `<div class="etk-cfl-sec">처음</div>${head.map(line).join('')}<div class="etk-cfl-sec">끝</div>${tail.map(line).join('')}`;
    } catch (e) { body = `<div class="etk-cfl-wait">${esc(e.message || '채팅을 불러오지 못했어요')}</div>`; }
    if (!box.isConnected) return;
    const current = isCurrent(row);
    box.innerHTML = `<div class="etk-cfl-lines">${body}</div><div class="etk-cfl-acts">
        <span class="interactable" tabindex="0" data-act="jsonl"><i class="fa-solid fa-file-export"></i> 내보내기</span>
        <span class="interactable" tabindex="0" data-act="txt"><i class="fa-solid fa-file-lines"></i> 글 파일로</span>
        <span class="interactable etk-cfl-danger" tabindex="0" data-act="delete"><i class="fa-solid fa-trash-can"></i> 지우기</span></div>`;
    const span = row.querySelector('.etk-cfl-info span');
    if (span) span.textContent = infoText(s, file, current);   // 방금 알게 된 시작 날짜
}

// ── 누르기
function onListClick(e) {
    const row = e.target.closest?.('.select_chat_block_wrapper');
    if (!row || !list().contains(row)) return;
    const file = fileOf(row), s = scope();
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (selecting) {
        // 체크칸을 직접 누르면 브라우저가 이미 체크를 바꿔 놓은 뒤라, 기본 동작을 막으면 아래에서 맞춘 체크가 다시 되돌려져 빈 동그라미로 남았다
        if (e.target.matches?.('.etk-cfl-check')) e.stopPropagation(); else stop();
        if (picked.has(file)) picked.delete(file); else picked.add(file);
        row.querySelector(':scope > .etk-cfl-check').checked = picked.has(file);
        row.classList.toggle('etk-cfl-picked', picked.has(file));
        paintBars();
        return;
    }
    if (e.target.closest('.etk-cfl-rename')) { stop(); row.querySelector('.renameChatButton')?.click(); fitRenameBox(file); return; }
    if (e.target.closest('.etk-cfl-more')) {
        stop();
        if (opened.has(file)) { opened.delete(file); row.classList.remove('etk-cfl-open'); row.querySelector('.etk-cfl-peek')?.remove(); }
        else { opened.add(file); row.classList.add('etk-cfl-open'); openPeek(row, s); }
        return;
    }
    const act = e.target.closest('.etk-cfl-acts [data-act]')?.dataset.act;
    if (act) {
        stop();
        const press = (sel) => row.querySelector(sel)?.click();
        if (act === 'rename') { press('.renameChatButton'); fitRenameBox(file); }
        else if (act === 'jsonl') press('.exportRawChatButton');
        else if (act === 'txt') press('.exportChatButton');
        else if (act === 'delete') removeChats([file]);
        return;
    }
    if (e.target.closest('.etk-cfl-peek')) stop();   // 펼친 글을 눌러도 채팅이 열리지 않게(글 고르기 · 복사)
}
// 실리태번 이름 바꾸기 창의 글 칸은 한 줄 높이라, 긴 채팅 이름이 접히면 커서가 있는 끝줄('… - Branch #1')만 보여 이름이 바뀐 것처럼 보였다
//   → 창이 뜨면 칸을 이름이 다 보이는 높이로(고치는 동안에도 맞춤)
function fitRenameBox(file) {
    const name = String(file).replace(/\.jsonl$/, '');
    const until = Date.now() + 2000;
    const look = () => {
        const box = [...document.querySelectorAll('dialog[open] textarea.popup-input')].find(t => t.value === name);
        if (!box) { if (Date.now() < until) requestAnimationFrame(look); return; }
        const fit = () => { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`; };
        fit(); box.scrollTop = 0;
        box.addEventListener('input', fit);
    };
    requestAnimationFrame(look);
}
// 직접 처리한 키는 위로 안 올려 보냄: 실리태번(keyboard.js handleGlobalKeyDown)도 .interactable 에서 Enter 를 클릭으로 바꿔 한 번 더 눌렀음(열자마자 닫힘)
function onListKey(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.etk-cfl-more, .etk-cfl-rename, .etk-cfl-acts [data-act]')) { e.preventDefault(); e.stopPropagation(); e.target.click(); }
}
function onSortChange(e) {
    if (!e.target.matches('.etk-cfl-sort')) return;
    opts().sort = e.target.value; api.save();
    // displayPastChats()는 검색어를 비우므로 현재 결과 안에서만 정렬한다.
    decorate();
}
function onBarClick(e) {
    const hit = (c) => e.target.closest(`.${c}`);
    if (hit('etk-cfl-trash-open')) { trashOpen = true; paintBars(); }
    else if (hit('etk-cfl-back')) { trashOpen = false; paintBars(); }
    else if (hit('etk-cfl-pick')) { selecting = true; opened.clear(); list().querySelectorAll('.etk-cfl-peek').forEach(x => x.remove()); decorate(); }
    else if (hit('etk-cfl-done')) { selecting = false; picked.clear(); decorate(); }
    else if (hit('etk-cfl-all')) {
        const { files, clear } = bulkChoice();
        if (clear) picked.clear(); else files.forEach(f => picked.add(f));
        decorate();
    } else if (hit('etk-cfl-export') && picked.size) exportChats([...picked]);
    else if (hit('etk-cfl-delete') && picked.size) removeChats([...picked]);
}

async function refresh() {
    try { const { displayPastChats } = await import('/script.js'); await displayPastChats(); } catch (e) { console.warn('[Breeze] 채팅 목록 다시 그리기', e); }
}

// ── 내보내기: 하나면 그 파일, 여럿이면 zip 하나
function download(blob, name) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function exportChats(files) {
    const s = scope();
    if (exporting || !s || !files.length) return;
    exporting = true;
    try {
        paintBars();
        await downloadChats(s, files);
    } catch (error) {
        console.warn('[Breeze] 채팅 파일 만들기', error);
        toastr.error('채팅 파일을 만들지 못했어요. 다시 시도해 주세요.');
    } finally {
        exporting = false;
        if (on && selecting) paintBars();
    }
}
async function downloadChats(s, files) {
    const got = [];
    for (const file of files) {
        try {
            const res = await post('/api/chats/export', { is_group: !!s.group, avatar_url: s.avatar, file: `${file}.jsonl`, exportfilename: `${file}.jsonl`, format: 'jsonl' });
            const data = await res.json();
            if (res.ok && typeof data.result === 'string') got.push([`${file}.jsonl`, data.result]);
        } catch (e) { console.warn('[Breeze] 채팅 내보내기', file, e); }
    }
    if (!got.length) { toastr.error('채팅을 내보내지 못했어요.'); return; }
    if (got.length === 1) download(new Blob([got[0][1]], { type: 'application/octet-stream' }), got[0][0]);
    else {
        if (!window.JSZip) await import('/lib/jszip.min.js');
        const zip = new window.JSZip();
        for (const [name, text] of got) zip.file(name, text);
        download(await zip.generateAsync({ type: 'blob' }), `${s.name || '채팅'} 채팅 ${got.length}개.zip`);
    }
    if (got.length < files.length) {
        const saved = new Set(got.map(([name]) => name));
        const missing = files.filter(file => !saved.has(`${file}.jsonl`));
        const names = missing.slice(0, 3).map(name => esc(name)).join(', ');
        const rest = missing.length > 3 ? ` 외 ${missing.length - 3}개` : '';
        toastr.warning(`${missing.length}개는 내보내지 못했어요. ${names}${rest}`);
    }
}

// ── 지우기(보관 → 지움) · 되돌리기
const trashPath = (name) => `user/files/${name}`;
/** 보관 파일을 지움. 못 지운 이름은 적어 두고 다음에 켤 때 다시 지움(purgeOld): 보관함 기록만 없어지면 파일이 user/files 에 영영 남음 */
async function dropTrashFile(name) {
    let gone = false;
    try { const res = await post('/api/files/delete', { path: trashPath(name) }); gone = res.ok || res.status === 404; } catch { /* 연결 끊김: 아래에서 적어 둠 */ }
    if (gone) return;
    const o = opts();
    o.dropLater = [...new Set([...(o.dropLater || []), name])];
    api.save();
}

async function deleteOne(s, file) {
    ownDelete++;
    try { return await deleteRaw(s, file); } finally { ownDelete--; }
}
async function deleteRaw(s, file) {
    if (s.group) {
        const mod = await import('/scripts/group-chats.js');
        const group = mod.groups.find(g => g.id == s.group);
        // 열린 채팅: 실리태번 그룹 채팅 지우기가 열린 채팅을 비우고 남은 채팅(없으면 새 채팅)으로 넘어감.
        //   파일만 지우면 열린 탭이 저장할 때 그 채팅을 다시 만듦
        if (isOpenChat(s, file)) { await mod.deleteGroupChat(group.id, file); return !group.chats.includes(file); }
        if (typeof mod.deleteGroupChatByName === 'function') { await mod.deleteGroupChatByName(group.id, file); return !group.chats.includes(file); }
        const res = await post('/api/chats/group/delete', { id: file });
        if (!res.ok) return false;
        group.chats.splice(group.chats.indexOf(file), 1);
        await mod.editGroup(group.id, true, false);
        return true;
    }
    const open = isOpenChat(s, file);
    const res = await post('/api/chats/delete', { chatfile: `${file}.jsonl`, avatar_url: s.avatar });
    if (res.ok && open) await leaveDeletedChat();
    if (res.ok) await ctx().eventSource.emit(ctx().eventTypes.CHAT_DELETED, file);
    return res.ok;
}

/** 지금 화면에 열린 채팅인지(그룹은 열린 그룹의 chat_id, 캐릭터는 고른 캐릭터의 chat) */
function isOpenChat(s, file) {
    const c = ctx();
    if (s.group) return String(c.groupId) === String(s.group) && c.groups.find(g => g.id == s.group)?.chat_id === file;
    const now = c.characters[c.characterId];
    return !c.groupId && !!now && now.avatar === s.avatar && now.chat === file;
}

/** 지운 채팅이 열려 있던 때: 실리태번 채팅 지우기(delChat)와 같은 차례로 메타데이터를 비우고 가장 최근의 다른 채팅(없으면 새 채팅)을 엶 */
async function leaveDeletedChat() {
    const { updateChatMetadata, replaceCurrentChat } = await import('/script.js');
    updateChatMetadata({}, true);
    await replaceCurrentChat();
}

// 목록에 메시지가 있는데 본문을 못 받은 경우 빈 사본으로 원본을 대체하지 않는다.
function checkArchive(chat, count) {
    if (!Array.isArray(chat) || !chat.length || (count > 0 && !chat.some(m => typeof m?.mes === 'string'))) {
        throw new Error('채팅 내용을 확인하지 못했어요.');
    }
}
async function removeChats(files) {
    const s = scope(); if (!s || !files.length) return;
    const c = ctx();
    const days = keepsMine() ? keepDays() : 0;
    const note = days ? `지운 채팅은 ${days}일 동안 보관돼요. 그동안은 '보관함'에서 되돌릴 수 있어요.`
        : keepDays() ? '직접 지운 채팅은 보관하지 않게 해 두어서, 지우면 되돌릴 수 없어요.' : '지운 채팅을 보관하지 않게 해 두어서, 지우면 되돌릴 수 없어요.';
    const leaving = files.some(f => isOpenChat(s, f)) ? ' 지금 열린 채팅을 지우면 가장 최근의 다른 채팅으로 넘어가요(없으면 새 채팅).' : '';
    const html = `<h3>채팅 ${files.length}개를 지울까요?</h3><div class="etk-cfl-confirm">${files.map(f => `<div>${esc(f)} <small>${info.get(f) ? `메시지 ${info.get(f).count}개` : ''}</small></div>`).join('')}</div><small>${note}${leaving}</small>`;
    const ok = await c.callGenericPopup(html, c.POPUP_TYPE.CONFIRM, '', { okButton: '지우기', cancelButton: '취소' });
    if (ok !== c.POPUP_RESULT.AFFIRMATIVE) return;
    const id = Date.now(), items = [], failed = [];
    for (const [i, file] of files.entries()) {
        try {
            if (!days) { if (await deleteOne(s, file)) items.push({ file }); else failed.push(file); continue; }
            const chat = await readChat(s, file);
            checkArchive(chat, info.get(file)?.count);
            const name = `breeze-trash-${id}-${i}.json`;
            await saveUserFile(name, JSON.stringify({ scope: s, file, chat }));
            if (await deleteOne(s, file)) items.push({ file, store: name, count: info.get(file)?.count ?? Math.max(0, chat.length - 1) });
            else { failed.push(file); await dropTrashFile(name); }
        } catch (e) { console.warn('[Breeze] 채팅 지우기', file, e); failed.push(file); }
    }
    if (items.length && days) { opts().trash.push({ id, at: id, until: id + days * 86400000, scope: s, items }); api.save(); }
    picked.clear(); selecting = false; files.forEach(f => opened.delete(f));
    if (list()?.isConnected && document.getElementById('shadow_select_chat_popup')?.style.display !== 'none') await refresh();
    const dismiss = { closeButton: true, closeHtml: '<button type="button" aria-label="알림 닫기">×</button>' };
    if (failed.length) toastr.error(`${failed.length}개는 지우지 못해서 그대로 뒀어요. ${failed.map(file => esc(file)).join(', ')}`, '', dismiss);
    if (items.length && days) toastr.info('되돌리려면 여기를 눌러 주세요.', `채팅 ${items.length}개를 지웠어요`, { ...dismiss, timeOut: 12000, extendedTimeOut: 6000, onclick: () => restore(id) });
    else if (items.length) toastr.info(`채팅 ${items.length}개를 지웠어요`);
}

/** 그 캐릭터(그룹)에 지금 있는 채팅 이름들. 못 받으면 던진다: 없는 것으로 보면 되돌리기가 같은 이름의 지금 채팅을 덮는다 */
async function existingNames(s) {
    const res = await post('/api/chats/search', { query: '', avatar_url: s.group ? null : s.avatar, group_id: s.group || null });
    if (!res.ok) throw new Error(`채팅 목록을 받지 못했어요 (${res.status})`);
    return new Set((await res.json()).map(x => x.file_name));
}
// 보관함과 삭제 알림이 같은 묶음을 동시에 처리하지 않도록 한다.
const busyBatches = new Set();
async function runBatch(id, job) {
    if (busyBatches.has(id)) return;
    busyBatches.add(id);
    try {
        if (trashOpen && on) paintBars();
        redrawOptions?.();
        await job(id);
    } finally {
        busyBatches.delete(id);
        if (trashOpen && on) paintBars();
        redrawOptions?.();
    }
}
const restore = id => runBatch(id, restoreBatch);
const emptyBatch = id => runBatch(id, dropBatch);
async function restoreBatch(id) {
    const batch = opts().trash.find(b => b.id === id);
    if (!batch) return;
    const s = batch.scope, c = ctx();
    const groupMod = s.group ? await import('/scripts/group-chats.js') : null;
    const group = groupMod?.groups.find(g => g.id == s.group);
    if (s.group ? !group : !c.characters.some(x => x.avatar === s.avatar)) { toastr.error(`${s.name || '그 캐릭터'}의 채팅은 되돌릴 수 없어요. 그 캐릭터나 그룹이 지금 없어요.`); return; }
    const taken = await existingNames(s).catch(e => { console.warn('[Breeze] 채팅 되돌리기', e); return null; });
    if (!taken) { toastr.error('채팅 목록을 받지 못해서 되돌리지 않았어요. 잠시 뒤에 다시 해 주세요.'); return; }
    const left = [];
    let done = 0;
    for (const it of batch.items) {
        try {
            const res = await fetch(`/${trashPath(it.store)}`, { cache: 'no-store' });
            if (!res.ok) throw new Error(`보관 파일이 없어요 (${res.status})`);
            const { chat } = await res.json();
            checkArchive(chat, it.count);
            let name = it.file;
            while (taken.has(name)) name += ' (되돌림)';
            const save = s.group ? await post('/api/chats/group/save', { id: name, chat, force: true }) : await post('/api/chats/save', { ch_name: s.name, file_name: name, chat, avatar_url: s.avatar, force: true });
            if (!save.ok) throw new Error(`저장 실패 (${save.status})`);
            if (group && !group.chats.includes(name)) { group.chats.push(name); await groupMod.editGroup(group.id, true, false); }
            taken.add(name); done++;
            await dropTrashFile(it.store);
        } catch (e) { console.warn('[Breeze] 채팅 되돌리기', it.file, e); left.push(it); }
    }
    const o = opts();
    const kept = o.trash.find(b => b.id === id);   // 기다리는 동안 다른 기기의 것과 합쳐지면 묶음이 새 객체로 바뀐다
    if (left.length) { if (kept) kept.items = left; } else o.trash = o.trash.filter(b => b.id !== id);
    api.save();
    if (done) toastr.success(`채팅 ${done}개를 되돌렸어요.`);
    if (left.length) toastr.error(`${left.length}개는 되돌리지 못했어요.`);
    if (document.getElementById('shadow_select_chat_popup')?.style.display !== 'none' && scopeKey(scope()) === scopeKey(s)) await refresh();
}
async function dropBatch(id) {
    const o = opts(), batch = o.trash.find(b => b.id === id);
    if (!batch) return;
    for (const it of batch.items) await dropTrashFile(it.store);
    o.trash = o.trash.filter(b => b.id !== id);
    api.save();
}
async function purgeOld() {
    const now = Date.now();
    const again = opts().dropLater || [];
    if (again.length) {
        delete opts().dropLater;
        api.save();
        for (const name of again) await dropTrashFile(name);
    }
    for (const b of opts().trash.filter(x => untilOf(x) < now)) await emptyBatch(b.id);
}

// ── 의도하지 않게 사라지는 채팅도 보관함에
// 보관함은 원래 이 창에서 지운 채팅만 받았다. 실리태번 자신의 지우기(⋯ 메뉴 채팅 삭제, 새 채팅 만들며 지우기)와
// 채팅을 크게 줄이는 저장(다시 읽기가 실패해 그리팅만 남은 채 저장되는 덮어쓰기 등)은 아무것도 안 남아 되돌릴 수 없었다.
// 그 요청이 나가기 전에 서버에 있는 채팅을 같은 보관함 형식으로 복사해 둔다. 보관이 실패해도 요청은 막지 않는다(저장을 막으면 채팅이 더 꼬인다).
const SHRINK_FROM = 4;     // 이만큼 넘던 채팅이
const SHRINK_TO = 0.5;     // 이 비율 이하로 줄면 줄기 전 채팅을 보관(짝 서버 플러그인이 없을 때만 쓰는 대신 잣대. 일부러 많이 지운 때도 걸리지만 보관함 날수가 지나면 비워짐)
const known = new Map();   // 채팅 키 → 서버에 있다고 아는 메시지 수(받기 응답 · 저장 요청에서)
let ownDelete = 0;         // 이 창의 지우기가 보내는 요청: removeChats 가 이미 보관함에 넣음
// 채팅 키 → 이 탭이 서버에 있다고 아는 마지막 메시지의 글들(받기 응답 · 이 탭이 보낸 저장에서).
// '사라진 것만' 보관할 때, 서버의 마지막 메시지가 이 탭도 알던 것이면 이 탭에서 지우거나 고친 것이고,
// 모르던 것이면 다른 기기 · 다른 화면이 쓴 것이거나 이 탭이 채팅을 제대로 못 받은 것이라 날아가는 것
const seenLast = new Map();
let ownRead = 0;           // 이 기능이 보관 · 미리보기를 위해 읽는 요청: 탭의 채팅 상태가 아니라서 seenLast 에 안 적음
const GUARDED = new Set(['/api/chats/delete', '/api/chats/group/delete', '/api/chats/save', '/api/chats/group/save']);
const chatKey = (s, file) => `${scopeKey(s)}|${file}`;

/** 요청 본문(압축된 것도)을 읽는다. 실리태번은 큰 저장 요청을 gzip 으로 보낸다(request-compression.js) */
async function bodyOf(init) {
    const b = init?.body;
    if (b == null) return null;
    if (typeof b === 'string') return JSON.parse(b);
    let stream = new Response(b).body;
    if (/gzip/i.test(new Headers(init.headers || {}).get('Content-Encoding') || '')) stream = stream.pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
}
/** 단체 채팅 이름(채팅 id) → 그 단체 */
function groupScope(id) {
    const g = ctx().groups?.find(x => x.chats?.includes(id));
    return g ? { group: String(g.id), name: g.name || '' } : null;
}
function charScope(avatar, name) {
    return avatar ? { avatar, name: name || ctx().characters.find(c => c.avatar === avatar)?.name || '' } : null;
}
/** 요청 → { s: 대상, file: 채팅 이름, count: 저장이면 저장할 메시지 수 } */
function targetOf(path, body) {
    if (!body) return null;
    if (path === '/api/chats/delete') return { s: charScope(body.avatar_url), file: String(body.chatfile || '').replace(/\.jsonl$/, '') };
    if (path === '/api/chats/group/delete') return { s: groupScope(body.id), file: body.id };
    if (path === '/api/chats/save') return { s: charScope(body.avatar_url, body.ch_name), file: body.file_name, count: Math.max(0, (body.chat?.length ?? 1) - 1) };
    if (path === '/api/chats/group/save') return { s: groupScope(body.id), file: body.id, count: Math.max(0, (body.chat?.length ?? 1) - 1) };
    return null;
}
/** 서버에 있는 그 채팅을 보관함에 한 묶음으로 넣는다. why: 'delete' 지움 · 'shrink' 크게 줄기 직전 */
async function keepCopy(s, file, why) {
    const days = keepDays();
    if (!days || !s || !file) return;
    const chat = await readChat(s, file);
    if (chat.length < 2) return;   // 머리 줄뿐인 빈 채팅
    const id = Date.now(), name = `breeze-trash-${id}-0.json`;
    await saveUserFile(name, JSON.stringify({ scope: s, file, chat }));
    opts().trash.push({ id, at: id, until: id + days * 86400000, scope: s, items: [{ file, store: name, count: chat.length - 1, why }] });
    api.save();
    redrawOptions?.();
}
/**
 * 서버 파일의 마지막 메시지(보이는 글)를 짝 서버 플러그인에 묻는다. 파일 끝 조각만 읽어 몇십 바이트만 온다.
 * 돌려줌: 글(문자열) · null(파일이 없거나 비었음) · undefined(플러그인이 없어 알 수 없음)
 */
let noPeek = false;
async function serverLast(s, file) {
    if (noPeek) return undefined;
    // 우리 fetch 감싸기를 다시 거치지 않게 감싸기 전 fetch 로(plugin-api 의 pluginPost 는 지금 window.fetch 를 부름)
    const res = await orig.call(window, `${PLUGIN_BASE}/chat-peek`, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(s.group ? { group: true, file, lastOnly: true } : { avatar_url: s.avatar, file, lastOnly: true }) });
    if (res.status === 404) {
        // 플러그인이 없을 때와 파일이 없을 때 둘 다 404: 플러그인은 JSON 이 아닌 빈 404 를, 실리태번은 플러그인 주소가 없으면 HTML 404 를 준다
        const type = res.headers.get('content-type') || '';
        if (/html/i.test(type)) { noPeek = true; return undefined; }
        return null;
    }
    if (!res.ok) return undefined;
    return (await res.json())?.last?.text ?? null;
}
/** 저장할 채팅 안에 그 글이 있나(본문 · 번역문 · 다른 스와이프까지) */
function keeps(chat, text) {
    for (const m of chat.slice(1)) {
        if (m?.mes === text || m?.extra?.display_text === text) return true;
        if (Array.isArray(m?.swipes) && m.swipes.includes(text)) return true;
        if (Array.isArray(m?.swipe_info) && m.swipe_info.some(x => x?.extra?.display_text === text)) return true;
    }
    return false;
}
/** 메시지 하나가 서버 파일 끝에 있을 때 짝 서버 플러그인이 돌려줄 수 있는 글들(본문 · 번역문 · 스와이프) */
function textsOf(m) {
    if (!m || typeof m !== 'object') return [];
    const swipes = Array.isArray(m.swipes) ? m.swipes : [];
    const shown = Array.isArray(m.swipe_info) ? m.swipe_info.map(x => x?.extra?.display_text) : [];
    return [m.mes, m.extra?.display_text, ...swipes, ...shown].filter(x => typeof x === 'string' && x);
}
/**
 * 메시지 자체를 가리키는 값: 실리태번이 메시지마다 적는 보낸 시각 + 누가 썼나.
 * 글은 받은 뒤에도 바뀐다(정규식 · 번역 · 표시 손질 · 고치기). 글로만 견주면 이미 저장된 답의 글이 바뀐 저장을 '마지막 메시지가 사라짐'으로 잘못 봄
 */
function idOf(m) {
    if (!m || typeof m !== 'object' || m.send_date == null || m.send_date === '') return null;
    return `${m.is_user ? 'u' : 'c'}|${m.send_date}`;
}
function rememberLast(key, chat) {
    if (Array.isArray(chat) && chat.length > 1) seenLast.set(key, { texts: textsOf(chat.at(-1)), id: idOf(chat.at(-1)) });
    else seenLast.delete(key);
}
/** 서버의 마지막 글이 이 탭이 알던 마지막 메시지의 것이고, 그 메시지가 저장본에 그대로 있나(글만 바뀜) */
function sameMessageKept(seen, chat, last) {
    if (!seen?.id || !seen.texts.includes(last)) return false;
    return (chat || []).some((m, i) => i > 0 && idOf(m) === seen.id);
}
/** 지금 열린 채팅: 이 기능이 켜지기 전에 받아 온 채팅이라 받기 응답을 못 봤음 → 탭이 들고 있는 마지막 메시지로 */
function rememberOpenChat() {
    const c = ctx();
    if (!scope() || !c.getCurrentChatId?.()) return;
    const key = currentChat();   // chatKey(scope(), 지금 채팅 이름)과 같은 형식
    if (!seenLast.has(key)) rememberLast(key, c.chat);
}
/** 지우기 · 저장 요청이 나가기 전에 필요하면 보관. 저장이면 나중에 이 탭이 아는 마지막 메시지로 적을 것을 돌려줌 */
async function keepBefore(path, init) {
    const body = await bodyOf(init);
    const t = targetOf(path, body);
    if (!t?.s || !t.file) return null;
    const key = chatKey(t.s, t.file);
    // 채팅 파일을 통째로 지우는 요청은 늘 누가 지우라고 한 것(실리태번 채팅 지우기 · 새 채팅 만들며 지우기 등)
    if (t.count === undefined) { known.delete(key); seenLast.delete(key); if (keepsMine()) await keepCopy(t.s, t.file, 'delete'); return null; }
    await keepIfLost(t, key, body);
    return { key, chat: body.chat };
}
async function keepIfLost(t, key, body) {
    const had = known.get(key);
    known.set(key, t.count);
    // 서버에 있던 마지막 메시지가 이번 저장에서 사라지면, 까닭이 무엇이든(다시 읽기 실패 · 오래 켜 둔 화면의 덮어쓰기 · 많이 지움) 날아가는 것
    const last = await serverLast(t.s, t.file).catch(() => undefined);
    if (typeof last === 'string' && last && !keeps(body.chat || [], last)) {
        // 다른 기능이 일부러 뺀 메시지(lib/planned_removal.js 로 알림)가 빠진 것이면 날아가는 것이 아님: 그 저장 한 번만 건너뜀
        if (takePlannedRemoval(key, removed => keeps([null, ...removed], last))) return;
        // 이 탭이 알던 그 마지막 메시지가 글만 바뀐 채 남아 있으면 사라진 것이 아님(두 보관 방식 모두)
        const seen = seenLast.get(key);
        if (sameMessageKept(seen, body.chat, last)) return;
        // 이 탭도 알던 마지막 메시지가 빠진 것 = 이 탭에서 지우거나 고친 것
        if (!keepsMine() && seen?.texts.includes(last)) return;
        await keepCopy(t.s, t.file, 'lost');
        return;
    }
    // 플러그인이 없으면 서버 쪽을 싸게 알 길이 없어, 이 탭이 아는 수보다 크게 주는 저장만 잡는다(누가 줄였는지는 가리지 못함)
    if (last === undefined && had > SHRINK_FROM && t.count <= had * SHRINK_TO) await keepCopy(t.s, t.file, 'shrink');
}
/** 채팅 받기 요청 → { key, own }. 받는 동안은 이 탭이 서버의 마지막 메시지를 모르는 것으로 둔다(받기가 실패하면 그대로 모름) */
function loadTargetOf(path, init) {
    let body; try { body = JSON.parse(init?.body || 'null'); } catch { return null; }
    const t = path === '/api/chats/get' ? { s: charScope(body?.avatar_url, body?.ch_name), file: body?.file_name } : { s: groupScope(body?.id), file: body?.id };
    if (!t.s || !t.file) return null;
    const key = chatKey(t.s, t.file), own = ownRead > 0;
    if (!own) seenLast.delete(key);
    return { key, own };
}
/** 채팅 받기 응답에서 서버의 메시지 수(줄어드는 저장을 알아보는 기준)와 마지막 메시지를 적어 둔다 */
function noteLoaded(t, res) {
    if (!res.ok) return;
    res.clone().json().then(data => {
        if (!Array.isArray(data)) return;
        known.set(t.key, Math.max(0, data.length - 1));
        if (!t.own) rememberLast(t.key, data);
    }).catch(() => { /* 응답이 JSON 이 아니면 적어 둘 것이 없음(실리태번 쪽이 오류를 보여 줌) */ });
}

// ── 목록 자료 받기(응답은 그대로 돌려줌)
function watchSearch() {
    if (fetchHook?.active()) return;
    const hook = wrapMethod(window, 'fetch', (base) => { orig = base; return function (input, init) {
        if (!hook.active()) return base.apply(this, arguments);
        const url = typeof input === 'string' ? input : input?.url || '';
        if (!url.includes('/api/chats/')) return base.apply(this, arguments);   // 아래에서 보는 주소는 모두 /api/chats/ 아래: 떼어 보기 전에 글자로 먼저 거름
        const path = urlPath(url);
        if (on && !ownDelete && GUARDED.has(path)) {
            const self = this, args = arguments;
            return keepBefore(path, init).catch(e => { console.warn('[Breeze] 채팅 보관', e); return null; }).then(saved => {
                const sent = base.apply(self, args);
                if (saved) sent.then(res => { if (res.ok) rememberLast(saved.key, saved.chat); }).catch(() => { /* 저장이 실패하면 적어 두지 않음(오류는 실리태번이 받음) */ });
                return sent;
            });
        }
        const p = base.apply(this, arguments);
        if (on && (path === '/api/chats/get' || path === '/api/chats/group/get')) {
            const t = loadTargetOf(path, init);
            if (t) p.then(res => noteLoaded(t, res)).catch(() => { /* 받기 실패는 실리태번이 받음 */ });
        }
        if (!on || probing || path !== '/api/chats/search') return p;
        const search = trackSearch(init);
        seenSearch = true;
        let made = false;
        p.then(res => {
            if (!res.ok) return null;
            if (search && latestSearch && search !== latestSearch) latestSearch.late++;
            made = !res.url;   // 서버에서 온 응답엔 늘 요청 주소가 붙는다
            return res.clone().json();
        }).then(data => {
            if (!on || !Array.isArray(data) || search !== latestSearch) return;
            if (search) search.names = new Set(data.map(x => x?.file_name));
            // 코드가 다시 지은 답이라도 서버 답을 그대로 옮긴 것이면(서버 플러그인이 붙이는 미리보기 칸이 남아 있음) 해가 없어 그대로 맡는다.
            // 그 칸이 빠진 답(서버를 거치지 않고 따로 만든 목록, 메시지 수 자리에 숫자 대신 글을 넣기도 함)일 때만 다른 쪽이 맡은 것
            const lost = made && data.some(x => x && x.message_count !== 0) && !data.some(x => typeof x?.preview_head === 'string');
            searchTaken = lost ? 'made' : null;
            if (!lost) owner = null;
            const s = scope();
            const memo = new Map();   // 이 응답 안에서 같은 (캐릭터, 내 말, 프리셋)의 정규식 목록을 한 번만 구함
            info = new Map(data.filter(x => x?.file_name).map(x => {
                // 실리태번 미리보기는 마지막 글의 끝 400자에 '...'를 붙인 것 → 두 줄만 보이면 글 중간 토막이 됨. 서버 플러그인이 준 전체 글(번역문 먼저)이 있으면 처음부터
                let src = x.preview_head || (x.display_mes || x.preview_source || String(x.preview_message || '').replace(/^\.\.\./, ''));
                // 서버가 뒤 조각(preview_after)을 줬으면 앞 조각은 맨 앞 태그 덩어리 도중에 잘린 것: 닫는 태그가 빠져 화면용 정규식(추론 지우기 등)이 안 걸리고
                // 추론글이 태그만 벗겨진 채 보였음 → 잘린 끝에 닫는 태그를 붙이고 뒤 조각을 이어 채팅 화면과 같은 정규식이 걸리게
                const open = x.preview_head && typeof x.preview_after === 'string' && x.preview_after ? /^\s*<([A-Za-z][\w-]*)[^>]*>/.exec(x.preview_head) : null;
                // 서버는 추론글 안에 백틱으로 적힌 닫는 태그(`</Think>`)에서도 잘라 뒤 조각이 아직 추론글 안일 수 있음 → 뒤 조각에 진짜 닫는 태그가 있으면 붙이지 않고 그대로 이음
                if (open) {
                    const closed = new RegExp(`(?<!\`)</${open[1]}>(?!\`)`, 'i').test(x.preview_after);
                    src = `${x.preview_head}\n${closed ? '' : `</${open[1]}>\n\n`}${x.preview_after}`;
                }
                let full = null;
                if (typeof src === 'string' && src) { try { full = toScreen(src, s?.avatar || null, !!x.mes_is_user, x.mes_preset || '', memo); } catch { full = null; } }
                // 답이 긴 추론 글로 시작하면 앞 조각이 통째로 숨겨져 빈 줄 → 서버가 함께 준 '그 덩어리 뒤' 조각으로. 그것도 비면(숨기는 덩어리가 연달아 길 때) 그 채팅만 마지막 글을 따로 받음
                if (full === '' && typeof x.preview_after === 'string' && x.preview_after) { try { full = toScreen(x.preview_after, s?.avatar || null, !!x.mes_is_user, x.mes_preset || '', memo); } catch { /* 빈 줄 */ } }
                const cut = full === '' && !!x.preview_head && x.preview_head !== x.preview_tail;
                return [x.file_name, { count: x.message_count ?? 0, last: x.last_mes, size: x.file_size || '', full, cut, first: x.first_date ? stampOf(x.first_date) : 0, born: bornOf(x) }];
            }));
            requestAnimationFrame(decorate);
        }).catch(() => { /* 목록 응답을 못 읽으면 줄 꾸미기만 건너뜀(목록은 실리태번이 그림) */ });
        return p;
    }; });
    fetchHook = hook;
    claims?.route(['/api/chats/search', ...GUARDED], { give: 'part', saw: '채팅 목록 불러오기, 저장, 지우기를 이미 따로 하고 있어요.' }).hook(hook);
}

export function start(a) {
    api = a; on = true;
    globalThis[Symbol.for('breeze.chatFileList')] = true;
    claims = claimsFor(a);
    claims.el(['#select_chat_div', '#select_chat_div .select_chat_info', '#select_chat_div .renameChatButton', '#select_chat_div .exportRawChatButton', '#select_chat_div .exportChatButton', '#select_chat_div .PastChat_cross', '#select_chat_div .select_chat_block_mes'], {
        give: 'part',
        saw: '채팅 파일 창의 줄이나 버튼이 이미 바뀌어 있어요.',
    });
    const l = list();
    if (!l) return;
    watchSearch();
    rememberOpenChat();
    l.addEventListener('click', onListClick, true);
    l.addEventListener('keydown', onListKey);
    seenSearch = false; searchTaken = null; owner = null;
    observer = new MutationObserver(onListChange);
    observer.observe(l, { childList: true });
    // 창을 닫으면 고르기 · 펼침 · 보관함 보기를 처음으로
    const shade = document.getElementById('shadow_select_chat_popup');
    closeWatch = new MutationObserver(() => {
        if (shade.style.display !== 'none') return;
        latestSearch = null;
        if (selecting || picked.size || opened.size) { selecting = false; picked.clear(); opened.clear(); }
        if (trashOpen) { trashOpen = false; paintBars(); }
    });
    if (shade) closeWatch.observe(shade, { attributes: true, attributeFilter: ['style'] });
    shade?.addEventListener('pointerdown', onShadeDown);
    shade?.addEventListener('pointerup', onShadeUp);
    shade?.addEventListener('click', onShadeClick);
    purgeOld().catch(e => console.warn('[Breeze] 보관함 비우기', e));
    if (l.firstElementChild) refresh();
}

// 창 바깥(어둡게 덮인 바탕)을 누르면 X 를 누른 것처럼 닫음. 바탕 자체에서 누르고 뗀 때만(창 안에서 끌어 바깥에서 뗀 것,
//   실리태번 팝업 · 알림처럼 바탕 위에 뜬 것을 누른 것은 아님). 바탕은 창이 열려 있을 때만 보여서 그때만 불림.
//   손을 뗄 때가 아니라 click 에서 닫음: 휴대폰은 뗀 뒤 click 이 따라오는데, 먼저 닫히면 그 click 이 아래 채팅 화면에 떨어짐
let downOnShade = false, upOnShade = false;
function onShadeDown(e) { downOnShade = e.target === e.currentTarget; upOnShade = false; }
function onShadeUp(e) { upOnShade = downOnShade && e.target === e.currentTarget; }
function onShadeClick(e) {
    const out = e.target === e.currentTarget && downOnShade && upOnShade;
    downOnShade = upOnShade = false;
    if (out) document.getElementById('select_chat_cross')?.click();
}

// 다른 확장이 그 뒤에 fetch 를 또 감쌌으면 우리 것만 빼낼 수 없어, 그땐 감싼 채로 두고 그냥 지나가게 한다(false: 새로고침해야 완전히 꺼짐)
export function stop() {
    on = false;
    claims?.stop(); claims = null;
    delete globalThis[Symbol.for('breeze.chatFileList')];
    const restored = fetchHook ? fetchHook.unwrap() : true;
    fetchHook = null;
    latestSearch = null;
    observer?.disconnect(); observer = null;
    closeWatch?.disconnect(); closeWatch = null;
    const shade = document.getElementById('shadow_select_chat_popup');
    shade?.removeEventListener('pointerdown', onShadeDown);
    shade?.removeEventListener('pointerup', onShadeUp);
    shade?.removeEventListener('click', onShadeClick);
    const l = list();
    if (!l) return restored;
    l.removeEventListener('click', onListClick, true);
    l.removeEventListener('keydown', onListKey);
    l.classList.remove('etk-cfl', 'etk-cfl-selecting');
    l.querySelectorAll('.etk-cfl-info, .etk-cfl-more, .etk-cfl-rename, .etk-cfl-check, .etk-cfl-peek').forEach(x => x.remove());
    l.querySelectorAll('.etk-cfl-open, .etk-cfl-current').forEach(x => x.classList.remove('etk-cfl-open', 'etk-cfl-current'));
    popup()?.querySelectorAll(':scope > .etk-cfl-bar, :scope > .etk-cfl-foot, :scope > .etk-cfl-trashview').forEach(x => x.remove());
    popup()?.classList.remove('etk-cfl-no-pick', 'etk-cfl-trash-on');
    selecting = false; picked.clear(); opened.clear(); trashOpen = false;
    if (opts().sort !== 'recent' && l.firstElementChild) refresh();
    return restored;
}

// 세부 설정: 지운 채팅 보관 · 보관함
let redrawOptions = null;
const stampText = (t) => { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const daysLeft = (b) => Math.max(0, Math.ceil((untilOf(b) - Date.now()) / 86400000));
// '어디에 남나요' 펼친 글: 무엇이 남는지는 고른 '보관할 것'에 따라 달라서 그 줄만 바꿈
const WHERE_TEXT = {
    all: '실리태번 사용자 파일 폴더(user/files)에 남아요. 채팅 파일 창 밖에서 지운 채팅도 남고, 보관 기간이 지나면 지워져요.',
    lost: '실리태번 사용자 파일 폴더(user/files)에 남아요. 직접 지운 채팅은 남지 않고, 보관 기간이 지나면 지워져요.',
};

function keepHtml(days, whereOpen) {
    const choices = KEEP_CHOICES.map(v => `<span tabindex="0" data-days="${v}"${v === days ? ' class="etk-cfl-on"' : ''}>${v ? `${v}일` : '끔'}</span>`).join('');
    let html = `<div class="etk-sub">지운 채팅 보관</div><div class="etk-cfl-label">보관 기간</div><div class="etk-cfl-days">${choices}</div>`;
    // 끔이면 고를 것도, 남는 곳도 없어 그 둘은 빼고 한 줄만
    if (!days) return `${html}<small class="etk-cfl-hint etk-cfl-off">지우면 바로 없어지고 되돌릴 수 없어요.</small>`;
    const scope = keepScope();
    const cards = Object.entries(KEEP_SCOPES).map(([k, [name, desc]]) => `<div class="etk-cfl-choice${k === scope ? ' etk-cfl-on' : ''}" tabindex="0" data-scope="${k}"><span class="etk-cfl-dot"></span><span><b>${name}</b><small>${desc}</small></span></div>`).join('');
    html += `<div class="etk-cfl-label">보관할 것</div><div class="etk-cfl-scopes">${cards}</div>`;
    return `${html}<details class="etk-cfl-where"${whereOpen ? ' open' : ''}><summary>어디에 남나요 <i class="fa-solid fa-chevron-down"></i></summary><div>${WHERE_TEXT[scope] || WHERE_TEXT.all}</div></details>`;
}
// 채팅 날아감 방지(features/chat_reload_guard.js)는 따로 된 기능이라 켜고 끄기 · 켜짐 저장은 breeze 기능 그대로(enabled.chat_reload_guard).
// 이 창을 꺼도 그 기능은 따로 돈다(채팅 받기 요청만 지켜서 이 창과 함께 쓰는 것이 없음). 줄만 여기 둠
const GUARD_ID = 'chat_reload_guard';
const breezeApi = () => globalThis[Symbol.for('breeze.api')];
function guardHtml() {
    const on = !!breezeApi()?.isOn(GUARD_ID);
    return `<label class="etk-cfl-guard"><span><b>채팅 날아감 방지</b><small>채팅을 다시 불러오다 실패해도 그리팅만 남지 않고 원래 채팅으로 되돌려요</small></span>
        <span class="etk-tick"><input type="checkbox" class="etk-check etk-cfl-guard-check"${on ? ' checked' : ''} aria-label="채팅 날아감 방지"><span class="etk-tick-mark" aria-hidden="true"></span></span></label>`;
}
// 보관함 줄: 묶음 하나를 두 줄로(윗줄 보관한 때 · 표시 · 메시지 수, 아랫줄 파일 이름). 묶음마다 파일 줄을 다 펼치고 버튼 줄을 따로 두면
//   지운 채팅이 많을 때 목록이 길어져 보기 어려웠다. 설정 창 보관함과 채팅 파일 창 보관함이 같이 씀
const TRASH_HINT = `<small class="etk-cfl-hint">되돌리면 원래 캐릭터의 채팅 목록에 원래 이름으로 돌아가요. 같은 이름이 있으면 뒤에 '(되돌림)'이 붙어요.</small>`;
function trashCountHtml(trash) {
    const chats = trash.reduce((n, b) => n + b.items.length, 0);
    return trash.length ? `<span class="etk-cfl-trash-count">${trash.length}묶음, 채팅 ${chats}개</span>` : '';
}
function batchHtml(b) {
    const first = b.items[0], more = b.items.length - 1;
    const over = b.items.some(it => it.why === 'shrink' || it.why === 'lost') ? '<em class="etk-cfl-tag">덮어쓰기 전</em>' : '';
    const count = b.items.reduce((n, it) => n + (Number(it.count) || 0), 0);
    const rest = more > 0 ? `<span class="etk-cfl-rest">외 ${more}개</span>` : '';
    return `<div class="etk-cfl-batch" data-id="${b.id}">
        <span class="etk-cfl-text"><span class="etk-cfl-l1">${stampText(b.at)}${over}<span class="etk-cfl-n">메시지 ${count}개</span></span><span class="etk-cfl-l2"><span class="etk-cfl-name">${esc(first?.file)}</span>${rest}</span></span>
        <span class="etk-cfl-left">${daysLeft(b)}일</span>
        ${busyBatches.has(b.id) ? '<span role="status">처리 중…</span>' : `
        <span class="interactable etk-cfl-btn etk-cfl-restore" tabindex="0"><i class="fa-solid fa-rotate-left"></i>되돌리기</span>
        <span class="interactable etk-cfl-btn etk-cfl-empty" tabindex="0"><i class="fa-solid fa-trash-can"></i>비우기</span>`}
    </div>`;
}
// 캐릭터(그룹)별로 모으고, 모음 순서와 모음 안 순서 모두 최근 보관한 것이 위
function trashListHtml(trash) {
    if (!trash.length) return '<div class="etk-cfl-trash etk-cfl-trash-none"><div class="etk-empty-line">비어 있어요</div></div>';
    const groups = new Map();
    for (const b of trash.slice().sort((x, y) => y.at - x.at)) {
        const key = scopeKey(b.scope);
        if (!groups.has(key)) groups.set(key, { name: b.scope?.name || '', batches: [] });
        groups.get(key).batches.push(b);
    }
    const body = [...groups.values()].map(g => `<div class="etk-cfl-who">${esc(g.name)}<span>${g.batches.length}</span></div>${g.batches.map(batchHtml).join('')}`).join('');
    return `<div class="etk-cfl-trash">${body}</div>`;
}
function trashHtml(trash) {
    return `<div class="etk-cfl-trash-head"><div class="etk-sub">보관함</div>${trashCountHtml(trash)}</div>
        ${TRASH_HINT}
        ${trashListHtml(trash)}`;
}
// 보관함 줄의 되돌리기 · 비우기(설정 창과 채팅 파일 창 보관함이 같이 씀). 묶음 줄을 누른 게 아니면 false
async function trashAct(e) {
    const id = Number(e.target.closest('.etk-cfl-batch')?.dataset.id);
    if (!id || busyBatches.has(id)) return false;
    if (e.target.closest('.etk-cfl-restore')) await restore(id);
    else if (e.target.closest('.etk-cfl-empty')) {
        const c = ctx();
        const ok = await c.callGenericPopup('<h3>보관한 채팅을 비울까요?</h3><small>비우면 되돌릴 수 없어요.</small>', c.POPUP_TYPE.CONFIRM, '', { okButton: '비우기', cancelButton: '취소' });
        if (ok === c.POPUP_RESULT.AFFIRMATIVE) await emptyBatch(id);
    }
    return true;
}

export function options(box, a) {
    api ??= a;
    const render = () => {
        if (!box.isConnected) { redrawOptions = null; return; }
        // 다시 그려도 펼쳐 둔 '어디에 남나요'는 그대로
        const whereOpen = !!box.querySelector('.etk-cfl-where')?.open;
        box.innerHTML = `<div class="etk-cfl-opts">${keepHtml(keepDays(), whereOpen)}${guardHtml()}${trashHtml(opts().trash)}</div>`;
    };
    redrawOptions = render;
    box.onchange = (e) => {
        if (!e.target.matches?.('.etk-cfl-guard-check')) return;
        // 체크 모양(etk-check)을 같이 쓰므로, 설정 창이 이 변경을 '채팅 파일 창 정리' 자체의 켜고 끄기로 받지 않게 여기서 멈춤
        e.stopPropagation();
        breezeApi()?.set(GUARD_ID, e.target.checked);
    };
    const pick = (e) => {
        const day = e.target.closest('.etk-cfl-days [data-days]'), scope = e.target.closest('.etk-cfl-choice');
        if (day) opts().keepDays = Number(day.dataset.days);
        else if (scope) opts().keepScope = scope.dataset.scope;
        else return false;
        api.save(); render();
        return true;
    };
    box.onkeydown = (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-days], .etk-cfl-choice') && pick(e)) { e.preventDefault(); e.stopPropagation(); }
    };
    box.onclick = async (e) => {
        if (pick(e)) return;
        await trashAct(e);
    };
    render();
}
