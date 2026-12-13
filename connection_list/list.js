// 연결 프로필 목록: 연결 프로필 칸(#connection_profiles)을 누르면 칸 밑에 펼쳐지는 목록.
// 평소엔 이름만. 머리의 '편집'을 누르면 줄을 끌어 순서를 바꾸고, 구분선을 넣고 옮기고, 이름을 눌러 바꾸고 휴지통으로 그 자리에서 지운다.
// 2026-12-09 사용자 '편집 버튼을 누르면 그냥 이름 눌러도 이름 바꿀수있게, 버튼이 휴지통만 남게': 연필 버튼 없음.
// 2026-12-09 사용자 '최대한 깔끔하게 만들고 군더더기 다 빼', ':: 이런것좀 넣지마': 손잡이 아이콘, 버튼 아이콘, 목록 제목 없음.
// 고르면 칸 값을 바꾸고 change 를 쏜다(실리태번 연결 관리자가 그대로 프로필을 불러옴). 실리태번 칸 자체는 이름순 그대로.
// 2026-12-09 사용자 '넣어'(입력창 옆에서 바로 바꾸기), '입력창 오른쪽에 뜨게해줘': 보내기 버튼 줄(#rightSendForm) 보내기 버튼 앞에 플러그 버튼, 누르면 같은 목록이 버튼 위로 열림.
// 칸 누름 가로채기와 자리 잡기는 프리셋 폴더 목록(preset_folders/list.js)과 같은 방식, 모양은 그 CSS(etk-pf-*)를 같이 씀.
import { pickedIcon } from '../lib/icon-pick.js';
import { esc } from '../lib/util.js';
import { floatHead } from '../lib/float-head.js';
import { makeDraggable } from '../preset_folders/drag.js';
import { mergeOrder, keyOf, moveEntry, newSepId } from './core.js';
import { quickButton, keepPlaced } from '../lib/quick-button.js';
import { hookSelect, placeBelow, onceAFrame, listenWhileOpen } from '../lib/select-popup.js';

const SELECT_ID = 'connection_profiles';
const QUICK_ID = 'etk-cp-quick';
// 입력창 버튼 아이콘 후보(설정에서 고름). 2026-12-09 사용자 '억지아이콘이나 못생긴건 넣지마', '메모리 모양이랑 연결프로필이랑 뭔상관?'(뇌),
// '간소화를 하랬어?', '내가 지적한것만 뺐네': 연결, 서버, API 와 뜻이 닿지 않는 억지 아이콘(연결망, 길, 연결도, 주고받기, 이은 점, 뇌, 칩, 저장소, 위성, 기지국, 바꾸기)만 빼고 나머지는 둠. '왜 빼기만하고 추가를안하냐고': 뜻이 닿는 것(원자, 대화, 전구, 도구 묶음)을 더함. '연결프로필도 프리셋폴더처럼 다양하게': 분위기 묶음
// 2026-12-09 사용자 '더 귀여운아이콘없어? 왕관 이런거 누가쓰는데', '고양이도 이상하게생김', '이것도 개못생겼는데'(신호, 랜선): 왕관, 보석, 고양이, 잎, 신호, 랜선 빼고 귀여운 것(얼굴, 간식, 동물, 날씨)을 분위기에 더함
// 2026-12-09 사용자 '강아지, 새 (둘다), 종, 케이크, 얼굴 다 빼고 하트펄스 넣으셈 당근사과레몬 넣어주고 더 찾아줘'
// 2026-12-09 사용자 '볼트라이트닝이랑 페인트브러쉬랑 넣어줘 놀거리는 다 빼줘'(파라솔, 돛단배, 퍼즐, 게임기, 헤드폰, 기타, 카메라, 벙어리장갑)
// 2026-12-09 사용자 '이거랑 우산 빼줘 선물이랑 우산이랑 이 전개지시아이콘이랑 겹치는것도 빼줘': 구름 해, 구름 달, 무지개, 우산, 선물, 지팡이 셋(요술봉, 마술봉, 반짝 지팡이: 전개지시 버튼과 겹침), 비('이것도 빼줘'), 주사위('주사위도 빼줘'), 원자('이거빼줘')
// 2026-12-09 사용자 '순서를 종류별로바꿔줘': 묶음 안을 종류끼리(분위기: 마음, 하늘과 날씨, 식물, 먹을 것, 동물, 그 밖)
export const ICONS = [
    { group: '연결', items: [['fa-plug', '플러그'], ['fa-plug-circle-bolt', '전기 플러그'], ['fa-link', '고리'], ['fa-server', '서버'], ['fa-cloud', '구름'], ['fa-satellite-dish', '안테나'], ['fa-tower-broadcast', '송신탑'], ['fa-wifi', '와이파이']] },
    { group: 'AI', items: [['fa-robot', '로봇'], ['fa-comment-dots', '말풍선'], ['fa-comments', '대화'], ['fa-lightbulb', '전구'], ['fa-bolt', '번개'], ['fa-rocket', '로켓'], ['fa-key', '열쇠'], ['fa-globe', '지구']] },
    { group: '도구', items: [['fa-terminal', '터미널'], ['fa-code', '코드'], ['fa-wrench', '스패너'], ['fa-screwdriver-wrench', '공구']] },
    { group: '분위기', items: [['fa-star', '별'], ['fa-heart', '하트'], ['fa-heart-pulse', '뛰는 하트'], ['fa-sun', '해'], ['fa-moon', '달'], ['fa-bolt-lightning', '번개 줄기'], ['fa-fire', '불꽃'], ['fa-droplet', '물방울'], ['fa-snowflake', '눈송이'], ['fa-snowman', '눈사람'], ['fa-seedling', '새싹'], ['fa-clover', '클로버'], ['fa-tree', '나무'], ['fa-apple-whole', '사과'], ['fa-lemon', '레몬'], ['fa-carrot', '당근'], ['fa-cheese', '치즈'], ['fa-egg', '달걀'], ['fa-pizza-slice', '피자'], ['fa-cookie', '쿠키'], ['fa-candy-cane', '사탕'], ['fa-ice-cream', '아이스크림'], ['fa-mug-hot', '찻잔'], ['fa-fish', '물고기'], ['fa-paw', '발자국'], ['fa-ghost', '유령'], ['fa-hat-wizard', '마법사 모자'], ['fa-music', '음표'], ['fa-paintbrush', '붓'], ['fa-feather', '깃털']] },
];   // 입력창 버튼 아이콘 후보(설정에서 고름)
let anchor = null, unPlace = null, mountTimer = 0, offOpen = null;     // 목록을 연 곳: 입력창 옆 버튼, 없으면 연결 프로필 칸
let api = null, panel = null, head = null, body = null, unfloat = null, dragger = null, bound = false, unhook = null, unwatch = null;
let fitWidth = 0;      // 입력창 버튼에서 연 목록의 잰 폭(다시 그릴 때만 다시 잼: 스크롤마다 재면 레이아웃을 매번 다시 계산함)
let ask = null;        // 지울까 묻는 프로필 id
let editing = null;    // 이름을 고치는 구분선 id
let renaming = null;   // 이름을 바꾸는 프로필 id
let edit = false;      // 편집 중(끌기, 이름 바꾸기, 지우기, 구분선)

const select = () => document.getElementById(SELECT_ID);
const cm = () => api.ctx().extensionSettings?.connectionManager;
const profiles = () => cm()?.profiles || [];
const isOurs = (el) => el instanceof Element && el.id === SELECT_ID && bound;

/** 저장된 순서를 지금 프로필에 맞춰 돌려준다(바뀌었으면 저장) */
function order() {
    const o = api.options();
    const { order: list, changed } = mergeOrder(o.order, profiles());
    if (changed) { o.order = list; api.save(); }
    return list;
}
function setOrder(list) { api.options().order = list; api.save(); render(); }

// ───────── 그리기 ─────────
function profileRow(p, cur) {
    const on = p.id === cur;
    if (renaming === p.id) {
        return `<div class="etk-pf-bk etk-cp-row etk-cp-renaming" data-id="${esc(p.id)}"><input class="text_pole etk-cp-nameinput" data-nodrag value="${esc(p.name)}" aria-label="새 프로필 이름"><button type="button" class="etk-pf-btn" data-act="noname" data-nodrag>그만두기</button><button type="button" class="etk-pf-btn" data-act="okname" data-nodrag>바꾸기</button></div>`;
    }
    if (!edit) {
        const check = on ? '<i class="fa-solid fa-check etk-cp-check" aria-hidden="true"></i>' : '';
        return `<div class="etk-pf-bk etk-cp-row${on ? ' etk-pf-cur' : ''}" role="option" aria-selected="${on}" tabindex="-1" data-id="${esc(p.id)}"><span class="etk-pf-name">${esc(p.name)}</span>${check}</div>`;
    }
    const tail = ask === p.id
        ? `<span class="etk-cp-ask">지울까요?</span><button type="button" class="etk-pf-btn" data-act="no" data-nodrag>그만두기</button><button type="button" class="etk-pf-btn etk-pf-danger-fill" data-act="yes" data-nodrag>지우기</button>`
        : `<button type="button" class="etk-cp-ico" data-act="copy" data-nodrag title="복사" aria-label="복사"><i class="fa-solid fa-copy" aria-hidden="true"></i></button><button type="button" class="etk-cp-ico etk-cp-del" data-act="del" data-nodrag title="지우기" aria-label="지우기"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>`;
    return `<div class="etk-pf-bk etk-cp-row etk-cp-editrow" data-drag="item" data-drop="row" data-key="${esc(keyOf({ p: p.id }))}" data-id="${esc(p.id)}"><span class="etk-pf-name">${esc(p.name)}</span>${tail}</div>`;
}
function sepRow(e) {
    if (!edit) return e.label ? `<div class="etk-cp-sep"><span class="etk-cp-label">${esc(e.label)}</span><span class="etk-cp-line"></span></div>` : '<div class="etk-cp-sep"><span class="etk-cp-line"></span></div>';
    const label = editing === e.s
        ? `<input class="text_pole etk-cp-sepinput" data-nodrag value="${esc(e.label)}" placeholder="구분선 이름(비우면 선만)" aria-label="구분선 이름">`
        : (e.label ? `<span class="etk-cp-label">${esc(e.label)}</span>` : '');
    return `<div class="etk-cp-sep etk-cp-editrow" data-drag="item" data-drop="row" data-key="${esc(keyOf(e))}" data-sep="${esc(e.s)}">${label}<span class="etk-cp-line"></span><button type="button" class="etk-cp-ico etk-cp-del" data-act="unsep" data-nodrag title="구분선 지우기" aria-label="구분선 지우기"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>`;
}
function render() {
    if (!panel) return;
    const byId = new Map(profiles().map(p => [p.id, p]));
    const cur = select()?.value || '';
    const keep = body.scrollTop;
    const rows = order().map(e => (e.s ? sepRow(e) : byId.has(e.p) ? profileRow(byId.get(e.p), cur) : '')).join('');
    const none = edit ? '' : `<div class="etk-pf-bk etk-cp-row${cur ? '' : ' etk-pf-cur'}" role="option" aria-selected="${!cur}" tabindex="-1" data-id=""><span class="etk-pf-name etk-cp-none">선택 안 함</span>${cur ? '' : '<i class="fa-solid fa-check etk-cp-check" aria-hidden="true"></i>'}</div>`;
    head.innerHTML = headHtml();
    fitWidth = 0;
    body.innerHTML = `<div class="etk-pf-tree">${none}${rows || '<div class="etk-pf-empty">연결 프로필이 없어요</div>'}</div>`;
    if (anchor) place();   // 편집을 켜고 끄면 줄 폭이 바뀜
    body.scrollTop = keep;
    const input = body.querySelector('.etk-cp-sepinput, .etk-cp-nameinput');
    if (input) { input.focus(); input.select(); }
}
function headHtml() {
    return edit
        ? '<button type="button" class="etk-cp-tbtn" data-act="addsep">구분선 넣기</button><span class="etk-pf-grow"></span><button type="button" class="etk-cp-tbtn etk-cp-done" data-act="done">완료</button>'
        : '<span class="etk-pf-grow"></span><button type="button" class="etk-cp-tbtn" data-act="edit">편집</button>';
}

// ───────── 열고 닫기 ─────────
function place() {
    const sel = anchor || select();
    if (!panel || !sel) return;
    const r = sel.getBoundingClientRect();
    if (!r.width) return close();
    const vw = document.documentElement.clientWidth;
    // 칸 폭에 맞춤(2026-12-09 다시 그린 판). 폰은 칸 옆 버튼 때문에 칸이 좁아 이름이 잘리므로 화면 폭으로
    let width = vw < 600 ? vw - 16 : Math.min(vw - 16, Math.max(240, r.width));
    if (anchor) {
        // 2026-12-09 사용자 '채팅에서 뜨는거 좀더 작게, 가로는 더 줄여, 쓸데없이 여백남아서': 가장 긴 이름에 맞춤(최대 320)
        if (!fitWidth) { panel.style.width = 'max-content'; fitWidth = Math.ceil(panel.getBoundingClientRect().width); }
        width = Math.max(180, Math.min(vw - 16, 320, fitWidth));
    }
    // 입력창 오른쪽 버튼이면 오른쪽 끝을 맞춤. 2026-12-09 사용자 '목록이 너무 커': 남은 높이를 다 쓰지 않음
    placeBelow(panel, r, width, { alignRight: !!anchor, cap: anchor ? 360 : 440 });
}
const placeSoon = onceAFrame(place);
function open(from = null) {
    close();
    if (!select()) return;
    anchor = from;
    panel = document.createElement('div');
    panel.className = `etk-pf-panel etk-cp-panel${from ? ' etk-cp-mini' : ''}`;   // 입력창 버튼에서 연 목록은 작게
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', '연결 프로필 고르기');
    panel.innerHTML = '<div class="etk-cp-head"></div><div class="etk-pf-body"></div>';
    head = panel.querySelector('.etk-cp-head');
    body = panel.querySelector('.etk-pf-body');
    document.body.append(panel);
    place();
    render();
    unfloat = floatHead(head, body);
    body.querySelector('.etk-pf-cur')?.scrollIntoView({ block: 'center' });
    // 실리태번은 서랍 밖 mousedown, touchstart 에 서랍을 닫음 → 목록 안 누름은 위로 안 올려 보냄
    for (const type of ['mousedown', 'touchstart']) panel.addEventListener(type, stopUp, { passive: true });
    panel.addEventListener('click', onClick);
    panel.addEventListener('keydown', onPanelKey);
    panel.addEventListener('focusout', onFocusOut);
    dragger = makeDraggable(panel, { onDrop: dropped, scrollers: () => [body] });
    offOpen = listenWhileOpen({
        panel, close, place, placeSoon,
        isInside: (t) => t === select() || (anchor && anchor.contains(t)) || t.closest?.('.etk-pf-ghost'),
        canEscape: () => !editing && !renaming,
        back: () => anchor || select(),
        busy: () => dragger?.dragging,
    });
}
export function close() {
    if (!panel) return;
    dragger?.stop(); dragger = null;
    unfloat?.(); unfloat = null;
    panel.remove(); panel = null; head = null; body = null; anchor = null;
    ask = null; editing = null; renaming = null; edit = false;
    offOpen?.(); offOpen = null;
    fitWidth = 0;
}
const stopUp = (e) => e.stopPropagation();

// ───────── 누름 ─────────
function dropped(row, target, where) {
    if (where !== 'before' && where !== 'after') return;
    setOrder(moveEntry(order(), row.dataset.key, target.dataset.key, where));
}
function choose(id) {
    const sel = select();
    if (!sel) return;
    close();
    if (sel.value === id) return;
    sel.value = id;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
}
async function remove(id) {
    const c = cm();
    const i = c?.profiles.findIndex(p => p.id === id) ?? -1;
    ask = null;
    if (i < 0) return render();
    const [profile] = c.profiles.splice(i, 1);
    const { saveSettingsDebounced, eventSource, eventTypes, event_types } = api.ctx();
    const sel = select();
    [...(sel?.options || [])].find(o => o.value === id)?.remove();
    const wasCur = c.selectedProfile === id;
    saveSettingsDebounced();
    await eventSource.emit((eventTypes || event_types).CONNECTION_PROFILE_DELETED, profile);
    // 쓰던 프로필이면 실리태번 지우기 버튼처럼 '선택 안 함'으로(세부 칸과 버튼도 실리태번이 맞춤)
    if (wasCur && sel) { sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    toastr.success(`'${profile.name}' 연결 프로필을 지웠어요`);
    render();
}
// 2026-12-09 사용자 '복사도 쉬우면 좋겠어': 편집 중 줄의 복사 버튼. 설정을 그대로 복사해 원래 줄 바로 밑에 넣고 이름 칸을 연다.
// 실리태번 만들기 버튼처럼 profiles 에 넣고 저장, CONNECTION_PROFILE_CREATED. 지금 쓰는 프로필은 바꾸지 않음.
async function copyProfile(id) {
    const c = cm();
    const src = c?.profiles.find(p => p.id === id);
    if (!src) return;
    const names = new Set(c.profiles.map(p => p.name));
    let name = `${src.name} 사본`;
    for (let n = 2; names.has(name); n++) name = `${src.name} 사본 ${n}`;
    const copy = { ...structuredClone(src), id: crypto.randomUUID(), name };
    const list = order();   // 넣기 전 순서(넣은 뒤에 부르면 mergeOrder 가 끝에 한 번 더 붙임)
    c.profiles.push(copy);
    const opt = document.createElement('option');
    opt.value = copy.id; opt.textContent = name;
    select()?.append(opt);
    const at = list.findIndex(e => e.p === id);
    list.splice(at + 1, 0, { p: copy.id });
    api.options().order = list; api.save();
    ask = null; renaming = copy.id;
    const { saveSettingsDebounced, eventSource, eventTypes, event_types } = api.ctx();
    saveSettingsDebounced();
    render();
    await eventSource.emit((eventTypes || event_types).CONNECTION_PROFILE_CREATED, copy);
}
// 프로필 이름 바꾸기: 실리태번 연결 관리자의 이름 바꾸기처럼 프로필 이름만 고치고 저장, 바뀜 알림(CONNECTION_PROFILE_UPDATED)
function renameProfile(input) {
    const id = renaming;
    const name = input.value.trim();
    const p = profiles().find(x => x.id === id);
    if (!p) { renaming = null; return render(); }
    if (!name) return toastr.warning('이름을 적어 주세요');
    if (name === p.name) { renaming = null; return render(); }
    if (profiles().some(x => x.id !== id && x.name === name)) return toastr.warning('같은 이름의 프로필이 이미 있어요');
    const old = structuredClone(p);
    p.name = name;
    renaming = null;
    const opt = [...(select()?.options || [])].find(o => o.value === id);
    if (opt) opt.textContent = name;
    const { saveSettingsDebounced, eventSource, eventTypes, event_types } = api.ctx();
    saveSettingsDebounced();
    eventSource.emit((eventTypes || event_types).CONNECTION_PROFILE_UPDATED, old, p);
    render();
}
function saveSep(input) {
    const id = editing;
    editing = null;
    if (!id) return;
    setOrder(order().map(e => (e.s === id ? { s: id, label: input.value.trim() } : e)));
}
function onClick(e) {
    const t = e.target;
    if (t.closest('.etk-cp-sepinput, .etk-cp-nameinput')) return;
    const act = t.closest('[data-act]')?.dataset.act;
    const row = t.closest('[data-id]');
    const sep = t.closest('[data-sep]')?.dataset.sep;
    switch (act) {
        case 'edit': edit = true; return render();
        case 'done': edit = false; ask = null; editing = null; renaming = null; return render();
        case 'addsep': {
            const list = order();
            const id = newSepId(list);
            editing = id;
            // 보고 있는 자리(목록 위쪽에 보이는 첫 줄 앞)에 넣음. 늘 맨 위에 넣어 굴려 내려 둔 자리에서 멀었음(2026-12-09 사용자 '보고있는데서 들어가게 계속 맨위에 뜨지않고')
            const top = body.getBoundingClientRect().top;
            const first = [...body.querySelectorAll('[data-key]')].find(el => el.getBoundingClientRect().bottom > top + 4);
            const at = Math.max(0, first ? list.findIndex(e => keyOf(e) === first.dataset.key) : 0);
            return setOrder([...list.slice(0, at), { s: id, label: '' }, ...list.slice(at)]);
        }
        case 'del': ask = row.dataset.id; renaming = null; return render();
        case 'copy': return copyProfile(row.dataset.id);
        case 'noname': renaming = null; return render();
        case 'okname': return renameProfile(body.querySelector('.etk-cp-nameinput'));
        case 'no': ask = null; return render();
        case 'yes': return remove(row.dataset.id);
        case 'unsep': editing = null; return setOrder(order().filter(x => x.s !== sep));
    }
    if (edit) {
        // 편집 중엔 줄을 누르면 이름 바꾸기(끈 뒤의 누름은 drag.js 가 삼킴)
        if (sep && editing !== sep) { editing = sep; return render(); }
        if (row?.dataset.id && !ask && renaming !== row.dataset.id) {
            // 다른 줄 이름을 고치던 중이면 그 이름부터 적용(빈 이름, 겹치는 이름이면 그대로 머묾)
            const open = body.querySelector('.etk-cp-nameinput');
            if (open) { renameProfile(open); if (renaming) return; }
            renaming = row.dataset.id; return render();
        }
        return;
    }
    if (row) choose(row.dataset.id);
}
function onFocusOut(e) {
    if (e.target.classList?.contains('etk-cp-sepinput') && editing) saveSep(e.target);
}
function onPanelKey(e) {
    if (e.target.classList?.contains('etk-cp-nameinput')) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); renameProfile(e.target); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renaming = null; render(); }
        return;
    }
    if (e.target.classList?.contains('etk-cp-sepinput')) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveSep(e.target); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editing = null; render(); }
        return;
    }
    const rows = [...body.querySelectorAll('.etk-cp-row')];
    const at = rows.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        rows[e.key === 'ArrowDown' ? Math.min(rows.length - 1, at + 1) : Math.max(0, at - 1)]?.focus();
    } else if (e.key === 'Enter' && !e.isComposing && at >= 0 && !edit) {
        e.preventDefault();
        choose(rows[at].dataset.id);
    }
}


// ───────── 입력창 옆 버튼 ─────────
function quickTitle() {
    const btn = document.getElementById(QUICK_ID);
    if (!btn) return;
    const sel = select();
    const name = sel?.value ? sel.selectedOptions?.[0]?.textContent?.trim() : '';
    btn.title = `연결 프로필: ${name || '선택 안 함'}`;
}
function onQuick(e) {
    if (panel && anchor) return close();
    open(e.currentTarget);
}
// 2026-12-09 사용자 '위치는 send 버튼의 항상 왼쪽에 오게': 보내기 버튼 바로 앞에 두고 order 도 보내기 버튼과 같게.
// 모양과 간격은 실리태번 #rightSendForm > div 규칙(테마가 고친 것 포함)을 다른 버튼처럼 그대로 받음.
// 답을 받는 동안엔 보내기 버튼이 숨고 멈춤 버튼(#mes_stop)이 그 자리에 나옴 → 그때는 멈춤 버튼 바로 왼쪽
// (QR 스크립트 멈춤 버튼들과 멈춤 버튼 사이. 전에는 숨은 보내기 버튼에만 맞춰 멈춤 버튼 오른쪽에 있었음)
// 실리태번 기본 버튼(명령 이어 하기, 일시정지, 멈춤, 대신 쓰기, 이어 쓰기, 생성 멈춤, 보내기). 플러그는 이 가운데 보이는 첫 버튼 앞에 둔다:
// 2026-12-09 사용자 '연결프로필 qr쓸땐 저 일시정지 왼쪽에 오게 (확장아이콘들이 다 왼쪽에 줄줄이오게, 실리태번 기본은 다 오른쪽)'
const NATIVE = ['stscript_continue', 'stscript_pause', 'stscript_stop', 'mes_impersonate', 'mes_continue', 'mes_stop', 'send_but'];
const shown = (el) => el && getComputedStyle(el).display !== 'none';
/** 보이는 실리태번 기본 버튼 가운데 화면에서 가장 왼쪽(flex order, 그다음 문서 차례). 없으면 보내기 버튼 */
function sendSpot() {
    const els = NATIVE.map(id => document.getElementById(id)).filter(Boolean);
    const vis = els.filter(shown).map((el, i) => ({ el, i, o: Number(getComputedStyle(el).order) || 0 }));
    vis.sort((a, b) => a.o - b.o || (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    return vis[0]?.el || document.getElementById('send_but');
}
function stickToSend() {
    const btn = document.getElementById(QUICK_ID), send = sendSpot();
    if (!btn || !send) return;
    if (btn.nextElementSibling !== send) send.before(btn);
    btn.style.order = getComputedStyle(send).order;
    // 잴 때의 보내기 자리로(앞서 잡아 둔 멈춤 버튼이 그새 숨었을 수 있음)
    requestAnimationFrame(() => evenGaps(btn, sendSpot()));
    clearTimeout(evenTimer); evenTimer = setTimeout(() => evenGaps(btn, sendSpot()), 600);   // 테마의 transition 이 끝난 뒤 한 번 더
}
// 기본 버튼(생성 멈춤, 명령 일시정지 등)이 나오고 들어갈 때(실리태번이 style 의 display 나 class 를 바꿈) 다시 맞춤
let stopWatch = null;
function watchStop() {
    stopWatch?.disconnect(); stopWatch = null;
    const els = NATIVE.map(id => document.getElementById(id)).filter(Boolean);
    if (!els.length) return;
    stopWatch = new MutationObserver(stickToSend);
    for (const el of els) stopWatch.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
    // 명령 일시정지, 멈춤 버튼은 #form_sheld 의 class(isExecutingCommandsFromChatInput, script_paused)로 나옴
    const form = document.getElementById('form_sheld');
    if (form) stopWatch.observe(form, { attributes: true, attributeFilter: ['class'] });
}
let evenTimer = 0;

// 2026-12-09 사용자 '간격 개 이상하잖아', '다른테마에서도 일정할까?': 아이콘 그림 폭이 칸 폭과 달라 테마마다 양옆 간격이 달랐음
// (테마 157묶음 중 109묶음에서 4px 넘게 차이, 고정 5px 옮김으로는 못 맞춤). 그림의 실제 잉크 폭을 재서 왼쪽 이웃과 보내기 버튼 사이 가운데로,
// 세로는 보내기 버튼 가운데로 옮긴다. 칸 크기와 흐름은 그대로(position: relative 의 left, top 만).
let inkCanvas = null;
function inkBox(el) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (cs.backgroundColor && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor)) return { left: r.left, right: r.right, cy: r.top + r.height / 2 };
    const before = getComputedStyle(el, '::before');
    const glyph = (before.content || '').replace(/^["']|["']$/g, '');
    if (!glyph || glyph === 'none') {
        const inner = el.querySelector('i, .fa-solid, [class*="fa-"]');
        return inner && inner !== el ? inkBox(inner) : { left: r.left, right: r.right, cy: r.top + r.height / 2 };
    }
    inkCanvas ??= document.createElement('canvas').getContext('2d');
    inkCanvas.font = `${before.fontStyle} ${before.fontWeight} ${before.fontSize} ${before.fontFamily}`;
    const m = inkCanvas.measureText(glyph);
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const left = r.left + (r.width - w) / 2;   // 실리태번 이 줄 버튼은 그림을 칸 가운데에 둠
    return { left, right: left + w, cy: r.top + r.height / 2 };
}
function leftNeighbor(btn) {
    const row = document.getElementById('send_form');
    const b = btn.getBoundingClientRect();
    let best = null, bestRight = -Infinity;
    for (const el of row?.querySelectorAll('#nonQRFormItems > *, #nonQRFormItems > * > *, #rightSendForm > *') || []) {
        if (el === btn || el.contains(btn)) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || r.width > 60 || r.right > b.left + 1 || r.bottom < b.top || r.top > b.bottom) continue;
        if (el.id === 'send_textarea' || el.tagName === 'TEXTAREA') continue;
        if (r.right > bestRight) { bestRight = r.right; best = el; }
    }
    return best;
}
// 2026-12-09 사용자 '왜 자꾸 연결프로필버튼이 보였다가 안보였다가': 숨은 버튼(크기 0)을 재면 자리 0 으로 읽혀
// left -479px, top -691px 처럼 화면 밖으로 옮겨 칸만 비어 보였음(8001 에서 재현). 숨은 것은 안 재고, 옮김은 버튼 크기 안쪽만
function evenGaps(btn, send) {
    if (!btn?.isConnected || !send) return;
    btn.style.left = ''; btn.style.top = '';
    const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    if (!seen(btn) || !seen(send)) return;
    const p = inkBox(btn), s = inkBox(send);
    let n = leftNeighbor(btn);
    if (n && p.left - inkBox(n).right > 40) n = null;   // 바로 옆에 버튼이 없으면(입력칸 왼쪽 버튼 줄 등) 가로는 두기
    const dx = n ? Math.round(((s.left - p.right) - (p.left - inkBox(n).right)) / 2 * 2) / 2 : 0;
    const dy = Math.round((s.cy - p.cy) * 2) / 2;
    const b = btn.getBoundingClientRect(), ok = (v, max) => v && Math.abs(v) <= max;
    if (ok(dx, b.width)) btn.style.left = `${dx}px`;
    if (ok(dy, b.height)) btn.style.top = `${dy}px`;
}
function mountQuick() {
    const bar = document.getElementById('rightSendForm');
    if (!bound || api.options().quick === false || barHidden || !bar || document.getElementById(QUICK_ID) || !select()) return;
    bar.append(quickButton({ id: QUICK_ID, icon: pickedIcon(api.options().icon, ICONS), onPress: onQuick }));
    stickToSend();
    // 테마가 보내기 버튼 순서를 바꾸거나, 창 폭이 바뀌거나(휴대폰 돌림 등), 옆 버튼(다른 확장)이 늦게 붙어도 따라감
    unPlace?.(); unPlace = keepPlaced(stickToSend);
    watchStop();
    quickTitle();
}

function unmountQuick() {
    unPlace?.(); unPlace = null;
    clearTimeout(evenTimer);
    stopWatch?.disconnect(); stopWatch = null;
    document.getElementById(QUICK_ID)?.remove();
}

/** 설정에서 입력창 버튼을 켜고 끔 */
/** 떠 있는 버튼, 입력창 위 줄(lib/quick-place.js)에서 엶 */
export function openFrom(el) { open(el); }
export function isOpenFrom(el) { return !!panel && anchor === el; }
export function closeIfFrom(el) { if (panel && anchor === el) close(); }
/** 고른 프로필이 바뀌거나 프로필 이름이 바뀌면 fn(입력창 위 줄 이름 칸). 돌려준 함수로 뗌 */
export function onNameChange(fn) {
    const { eventSource, eventTypes, event_types } = api.ctx();
    const T = eventTypes || event_types;
    const names = [T.CONNECTION_PROFILE_UPDATED, T.CONNECTION_PROFILE_DELETED, T.CONNECTION_PROFILE_LOADED].filter(Boolean);
    const onSel = (e) => { if (e.target?.id === SELECT_ID) fn(); };
    for (const n of names) eventSource.on(n, fn);
    window.addEventListener('change', onSel, true);
    return () => { for (const n of names) eventSource.removeListener(n, fn); window.removeEventListener('change', onSel, true); };
}
/** 지금 고른 프로필 이름(입력창 위 줄) */
export function currentName() { const sel = select(); return sel?.value ? sel.selectedOptions?.[0]?.textContent?.trim() || '' : ''; }
export function iconNow() { return pickedIcon(api?.options().icon, ICONS); }
export function setIcon(icon) { const b = document.getElementById(QUICK_ID); if (b) b.className = `fa-solid ${pickedIcon(icon, ICONS)} interactable`; }
// 버튼 자리가 입력창 버튼 줄이 아니면(lib/quick-place.js) 입력창 버튼을 붙이지 않음
let barHidden = false;
export function showBar(on) { barHidden = !on; setQuick(on && api?.options().quick !== false); }
export function setQuick(on) {
    if (on) return mountQuick();
    if (anchor) close();
    unmountQuick();
}

export function start(a) {
    api = a;
    if (bound) return;
    bound = true;
    // 칸 누름 가로채기(OS 고르기 목록이 안 뜨게, lib/select-popup.js)
    unhook = hookSelect({
        isOurs,
        toggle: () => { if (panel) close(); else open(); },
        openByKey: () => { open(); body?.querySelector('.etk-pf-cur')?.focus(); },
    });
    // 실리태번에서 프로필을 만들거나 고치거나 지우면 열린 목록도 다시
    const { eventSource, eventTypes, event_types } = api.ctx();
    const T = eventTypes || event_types;
    const redraw = () => { mountQuick(); quickTitle(); if (panel) render(); else order(); };
    const names = [T.CONNECTION_PROFILE_CREATED, T.CONNECTION_PROFILE_UPDATED, T.CONNECTION_PROFILE_DELETED, T.CONNECTION_PROFILE_LOADED].filter(Boolean);
    for (const n of names) eventSource.on(n, redraw);
    const onSel = (e) => { if (e.target?.id === SELECT_ID) quickTitle(); };
    window.addEventListener('change', onSel, true);
    mountQuick();
    if (!document.getElementById(QUICK_ID)) mountTimer = setTimeout(mountQuick, 1500);   // 연결 관리자 칸이 늦게 생길 때
    unwatch = () => { for (const n of names) eventSource.removeListener(n, redraw); window.removeEventListener('change', onSel, true); clearTimeout(mountTimer); unmountQuick(); };
}
export function stop() {
    if (!bound) return;
    bound = false;
    unhook?.(); unhook = null;
    unwatch?.(); unwatch = null;
    close();
}
