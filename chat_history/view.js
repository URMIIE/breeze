// 채팅 기록 관리 창: 지금 채팅의 메시지 목록에서 골라 숨기기, 보이기, 옮기기, 지우기(되돌리기), 새 메시지 넣기.
// PC 는 떠 있는 창(위 줄을 끌어 옮기고 오른쪽 아래 모서리로 크기), 휴대폰은 가운데 창. 터미널 기록 창과 같은 프레임.
// 목록은 채팅과 같은 차례(위가 옛 메시지)이고 열면 맨 아래(최근)가 보인다. 화면을 어둡게 덮지 않는다.
// 메시지 하나: 프로필 그림(귀퉁이에 고르기 표시), 이름과 번호와 시각, 답 안의 제목 줄, 본문 두 줄(더 펼치지 않음, 다 보려면 채팅에서).
// 메시지를 누르면 고르고, 이름 줄 끝의 화살표나 #번호를 누르면 채팅의 그 메시지로 간다.
// 고른 뒤 버튼 줄은 PC 는 위(전체, 반전 줄 자리), 휴대폰은 손가락 닿는 아래.
// 고르기: 누르면 하나씩, Shift 를 누른 채 누르거나(PC) 길게 누르면(휴대폰) 마지막으로 고른 칸부터 그 칸까지.
// 미리보기 글은 화면에 보이는 글(breeze 화면 글 변환: 추론 칸과 화면에서 지우는 정규식을 뺀 글). 줄은 보이는 곳 가까이만 만든다(parts.js, fillNear).
// 자료 고치기는 ./edit.js. 이 파일은 고르기와 그리기만.
import { dragWith, fit, bucket, windowPos } from '../lib/window-drag.js';
import { holdAt } from '../lib/chat_jump_resume.js';
import { eventGroup } from '../lib/events.js';
import { toScreen, dropReasoning } from '../lib/screen-text.js';
import { loadPresetRegex } from '../lib/preset-regex.js';
import { esc, readStore, writeStore } from '../lib/util.js';
import { getThumbnailUrl, characters, this_chid, default_avatar, system_avatar } from '../../../../../script.js';
import { user_avatar } from '../../../../personas.js';
import { timestampToMoment } from '../../../../utils.js';
import { copyText } from '../lib/copy-text.js';
import { translationText, textReader } from '../lib/translation-text.js';
import { splitParts, partHeight, isNear, joinTranslations } from './parts.js';
import { busyReason, cleanIds, removeMessages, restoreMessages, moveMessages, moveChangesNothing, insertMessage, setHidden, isNarrator } from './edit.js';

const POS_KEY = 'breeze.chatHistory.window5';   // 기본 자리와 크기를 바꿀 때마다 새 이름(옛 자리를 기억해 두지 않게). 지금: 가운데, 760 x 540 까지
const MIN = { w: 360, h: 360 };
const LONG_PRESS_MS = 450;
const PRESS_SLOP = 8;          // 길게 누르는 동안 이만큼 넘게 움직이면 스크롤로 봄
const NO_ASK_KEY = 'breeze.chatHistory.deleteNoAsk';   // 삭제 확인 창에서 '다시 묻지 않기'를 골랐는지
const UNDO_MS = 10000;         // 지운 뒤 되돌리기를 보여 주는 시간
const PREVIEW_LEN = 240;       // 본문 두 줄
const ROLE_NAMES = { user: '나', char: '캐릭터', narrator: '시스템' };

let api = null;
let avatarNow = null;          // 지금 캐릭터 그림(화면 글 변환의 카드 정규식): 목록을 그릴 때마다 새로
let win = null, listEl = null, offFrame = null, events = null;
let waiting = [];              // 아직 줄을 안 만든 묶음 [{ el, from, to }](parts.js)
const picked = new Set();
let anchor = null;             // 범위 고르기의 시작(마지막으로 하나 고른 줄)
let mode = 'pick';             // pick | move | insert
let insertAt = null, insertRole = 'char';
let undo = null, undoTimer = 0;    // { removed, chatId, order }
let working = false;
let press = null;              // 길게 누르기 { id, x, y, timer, fired }
let screenMemo = new WeakMap();    // 메시지 → { title, body }(목록을 다시 열 때까지)

export function init(a) { api = a; loadPresetRegex(); }

const { savedPos, remember } = windowPos(POS_KEY);

// getContext() 는 부른 때의 값을 담은 새 객체라(characterId 같은 값은 담긴 그대로 남음) 쓸 때마다 새로 받는다
const ctx = () => api.ctx();
const chatNow = () => ctx().chat || [];
const chatIdNow = () => ctx().getCurrentChatId?.() ?? null;
const touchFirst = () => matchMedia('(pointer: coarse)').matches;

// ── 화면 글
// 대괄호 묶음([CHAPTER_HEADER]…[/CHAPTER_HEADER] 같은 상태창 머리말)은 미리보기에서 건너뛴다. 메시지마다 똑같이 시작해 구분이 안 되므로
const BLOCK = /\[([A-Za-z][\w -]{0,40})\][\s\S]*?\[\/\1\]/g;
const HEADING = /^[ \t]*#{1,6}[ \t]+(.+)$/m;
const sourceOf = (m) => m.extra?.display_text || m.mes || '';
function screen(text, m) {
    try { return String(toScreen(text, avatarNow, !!m.is_user, m.extra?.regex_preset) ?? text); } catch { return String(text); }   // 화면 글을 못 만들면 원문
}
/** { title: 답 안의 첫 제목 줄, body: 머리말과 제목을 뺀 본문 } */
function piecesOf(m) {
    if (screenMemo.has(m)) return screenMemo.get(m);
    const raw = sourceOf(m);
    let rest = dropReasoning(raw).replace(BLOCK, '\n');
    let title = '';
    const h = rest.match(HEADING);
    if (h) { title = h[1].replace(/[*_`]/g, '').trim(); rest = rest.replace(h[0], '\n'); }
    let body = rest.trim() ? screen(rest, m).replace(/\s+/g, ' ').trim() : '';
    if (!body && !title) body = screen(raw, m).replace(/\s+/g, ' ').trim();    // 머리말뿐인 메시지
    const out = { title, body };
    screenMemo.set(m, out);
    return out;
}
// ── 그리기
/** 실리태번이 그 메시지 칸에 그리는 프로필 그림과 같은 것(script.js updateMessageElement) */
function avatarOf(m) {
    if (m.force_avatar) return m.force_avatar;
    if (m.is_user) return getThumbnailUrl('persona', user_avatar);
    if (this_chid === undefined) return system_avatar;
    const c = characters[this_chid];
    return c && c.avatar !== 'none' ? getThumbnailUrl('avatar', c.avatar) : default_avatar;
}
/** 오늘이면 시각만, 아니면 월.일 */
function whenOf(m) {
    const t = timestampToMoment(m.send_date);
    if (!t?.isValid?.()) return '';
    return t.isSame(Date.now(), 'day') ? t.format('HH:mm') : t.format('M.D');
}

function rowHtml(m, id) {
    const sel = picked.has(id);
    const hid = !!m.is_system;
    const moving = mode === 'move' && sel;
    const who = isNarrator(m) ? '시스템' : m.name;
    const when = whenOf(m);
    const { title, body } = piecesOf(m);
    const cls = ['etk-ch-row', m.is_user && 'etk-ch-me', sel && !moving && 'etk-ch-sel', hid && 'etk-ch-hid', moving && 'etk-ch-moving'].filter(Boolean).join(' ');
    return `<div class="${cls}" data-id="${id}" data-act="pick">`
        + `<button type="button" class="etk-ch-pic" data-act="pick" role="checkbox" aria-checked="${sel}" aria-label="#${id} 고르기"><img class="etk-ch-ava" src="${esc(avatarOf(m))}" alt="" loading="lazy" decoding="async"><span class="etk-ch-box"><i class="fa-solid fa-check" aria-hidden="true"></i></span></button>`
        + '<div class="etk-ch-main">'
        + `<div class="etk-ch-line"><span class="etk-ch-name">${esc(who)}</span><button type="button" class="etk-ch-num" data-act="jump" aria-label="#${id} 메시지로 이동" title="이 메시지로 이동">#${id}</button><span class="etk-ch-when">${when}</span><button type="button" class="etk-ch-go" data-act="jump" aria-label="이 메시지로 이동" title="이 메시지로 이동"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div>`
        + `${title ? `<div class="etk-ch-ttl">${esc(title)}</div>` : ''}<div class="etk-ch-pv">${esc(body.slice(0, PREVIEW_LEN))}</div>`
        + '</div>'
        + `<button type="button" class="etk-ch-eye" data-act="eye" aria-label="${hid ? '보이기' : '숨기기'}" title="${hid ? '보이기' : '숨기기'}"><i class="fa-solid fa-${hid ? 'eye-slash' : 'eye'}" aria-hidden="true"></i></button>`
        + '</div>';
}

function slotHtml(before) {
    if (mode === 'move' && moveChangesNothing([...picked], before)) return '';
    const move = mode === 'move';
    const here = mode === 'insert' && insertAt === before;
    return `<button type="button" class="etk-ch-slot${here ? ' etk-ch-here' : ''}" data-act="slot" data-before="${before}"><i class="fa-solid fa-${move ? 'arrow-right-to-bracket' : 'plus'}" aria-hidden="true"></i>${move ? '여기로 옮기기' : here ? '여기에 들어가요' : '여기에 넣기'}</button>`;
}

// 넣기 칸은 목록 위에 붙박이(앞쪽에 넣으려고 거기까지 스크롤하지 않게). 자리는 번호를 치거나 맨 앞, 맨 끝, 목록의 '여기에 넣기'로
function editorHtml() {
    const seg = Object.entries(ROLE_NAMES).map(([k, v]) => `<button type="button" data-act="role" data-role="${k}" aria-pressed="${insertRole === k}">${v}</button>`).join('');
    return `<div class="etk-ch-edit"><div class="etk-ch-edit-top"><span class="etk-ch-seg" role="group" aria-label="누구의 말">${seg}</span></div>`
        + '<div class="etk-ch-pos"><span class="etk-ch-pos-label">자리</span>'
        + '<button type="button" class="etk-ch-btn" data-act="pos-first">맨 앞</button>'
        + '<label class="etk-ch-pos-num">#<input type="number" inputmode="numeric" min="0" class="etk-ch-pos-in" aria-label="이 번호 다음에 넣기"><span class="etk-ch-pos-after">다음에</span></label>'
        + '<button type="button" class="etk-ch-btn" data-act="pos-last">맨 끝</button></div>'
        + '<textarea class="etk-ch-ta" rows="4" placeholder="넣을 글" aria-label="넣을 글"></textarea>'
        + '<div class="etk-ch-acts"><button type="button" class="etk-ch-btn etk-ch-primary" data-act="insert-ok"><i class="fa-solid fa-plus" aria-hidden="true"></i>넣기</button>'
        + '<button type="button" class="etk-ch-btn etk-ch-ghost" data-act="mode-cancel">취소</button></div></div>';
}
/** 넣을 자리 표시만 맞춤(넣기 칸을 다시 그리지 않아 쓰던 글과 입력 중인 번호가 그대로) */
function paintPos({ keepInput = false } = {}) {
    const box = win?.querySelector('.etk-ch-editbox');
    if (!box || mode !== 'insert') return;
    const len = chatNow().length;
    const first = insertAt <= 0, last = insertAt >= len;
    const input = box.querySelector('.etk-ch-pos-in');
    input.max = String(Math.max(0, len - 1));
    input.disabled = !len;
    if (!keepInput) input.value = first ? '' : String(insertAt - 1);
    input.placeholder = first ? '-' : '';
    box.querySelector('.etk-ch-pos-after').textContent = first ? '맨 앞에' : '다음에';
    box.querySelector('[data-act="pos-first"]').setAttribute('aria-pressed', String(first));
    box.querySelector('[data-act="pos-last"]').setAttribute('aria-pressed', String(last && !first));
    for (const el of listEl.querySelectorAll('.etk-ch-slot')) {
        const here = Number(el.dataset.before) === insertAt;
        el.classList.toggle('etk-ch-here', here);
        el.lastChild.textContent = here ? '여기에 들어가요' : '여기에 넣기';
    }
}
function setInsertAt(at, opts) {
    insertAt = Math.max(0, Math.min(chatNow().length, at));
    paintPos(opts);
}
function renderEditor() {
    const box = win.querySelector('.etk-ch-editbox');
    const want = mode === 'insert' && !!chatIdNow();
    if (!want) { box.hidden = true; box.innerHTML = ''; return; }
    if (insertAt !== null && insertAt > chatNow().length) insertAt = chatNow().length;   // 넣기 칸을 연 사이 메시지가 줄었으면
    const keepInput = !box.hidden && !!box.firstChild;
    if (!keepInput) {
        box.innerHTML = editorHtml();
        box.hidden = false;
        box.querySelector('.etk-ch-pos-in').addEventListener('input', (e) => {
            const input = e.target;
            if (input.validity.valid && Number.isInteger(input.valueAsNumber)) {
                setInsertAt(input.valueAsNumber + 1, { keepInput: true });
            }
        });
        box.querySelector('.etk-ch-ta').focus({ preventScroll: true });
    }
    paintPos({ keepInput });
}

// ── 묶음: 보이는 곳 가까이만 줄을 만든다
/** 자리 버튼은 메시지마다 앞에 하나, 맨 끝 묶음은 끝에도 하나 */
const slotsOn = () => mode === 'move' || mode === 'insert';
function partHtml(from, to) {
    const chat = chatNow(), parts = [];
    for (let id = from; id < to; id++) {
        if (slotsOn()) parts.push(slotHtml(id));
        if (chat[id]) parts.push(rowHtml(chat[id], id));
    }
    if (slotsOn() && to === drawn.length) parts.push(slotHtml(to));
    return parts.join('');
}
function build(parts) {
    waiting = waiting.filter(p => !parts.includes(p));
    for (const { el, from, to } of parts) { el.innerHTML = partHtml(from, to); el.style.height = ''; }
}
const ANCHORS = globalThis.CSS?.supports?.('overflow-anchor', 'auto');   // 위쪽 높이가 바뀌어도 보던 자리를 브라우저가 지키나(옛 사파리는 아님)
const fromEnd = () => listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight;
/** 만든 묶음은 그대로 둠. 어림한 높이와 달라도 보던 자리와 맨 아래는 그대로 */
function fillNear() {
    if (!waiting.length) return;
    const { scrollTop, clientHeight, offsetTop } = listEl;   // 묶음의 offsetTop 은 창 기준이라 목록 자리를 뺌
    const near = waiting.filter(({ el }) => isNear(el.offsetTop - offsetTop, el.offsetHeight, scrollTop, clientHeight));
    if (!near.length) return;
    const atEnd = fromEnd() < 24;
    const above = ANCHORS ? [] : near.filter(({ el }) => el.offsetTop - offsetTop + el.offsetHeight <= scrollTop);
    const before = above.reduce((sum, { el }) => sum + el.offsetHeight, 0);
    build(near);
    if (atEnd) listEl.scrollTop = listEl.scrollHeight;
    else if (above.length) listEl.scrollTop += above.reduce((sum, { el }) => sum + el.offsetHeight, 0) - before;
}
/** 지금 맨 위에 보이는 메시지(다시 그린 뒤에도 남아 있는 것)와 그 자리 */
function topMessage() {
    const at = listEl.getBoundingClientRect().top, chat = chatNow();
    for (const row of listEl.querySelectorAll('.etk-ch-row')) {
        const r = row.getBoundingClientRect(), m = drawn[Number(row.dataset.id)];
        if (r.bottom > at && chat.includes(m)) return { m, off: r.top - at };
    }
    return null;
}
/** 그 메시지를 같은 자리에 */
function backTo({ m, off }) {
    const id = chatNow().indexOf(m);
    build(waiting.filter(p => p.from <= id && id < p.to));
    const row = listEl.querySelector(`.etk-ch-row[data-id="${id}"]`);
    const put = () => { listEl.scrollTop += row.getBoundingClientRect().top - listEl.getBoundingClientRect().top - off; };
    put();
    fillNear();
    put();
}

function noticeHtml(text) { return `<div class="etk-ch-empty">${esc(text)}</div>`; }

function renderList({ keepScroll = true } = {}) {
    if (!win) return;
    const chat = chatNow();
    const seeing = keepScroll && fromEnd() >= 24 ? topMessage() : null;
    drawn = chat.slice();
    waiting = [];
    listEl.dataset.mode = mode;
    const c = ctx();
    avatarNow = c.characters?.[c.characterId]?.avatar || null;
    const top = listEl.scrollTop, toEnd = !keepScroll || fromEnd() < 24;
    win.querySelector('.etk-ch-count').textContent = chatIdNow() ? `${chat.length}개` : '';
    if (!chatIdNow()) listEl.innerHTML = noticeHtml('열린 채팅이 없어요. 채팅을 열면 여기에 메시지가 나와요.');
    else if (!chat.length) listEl.innerHTML = noticeHtml('이 채팅에는 메시지가 없어요.') + (mode === 'insert' ? slotHtml(0) : '');
    else {
        const ranges = splitParts(chat.length);
        listEl.innerHTML = ranges.map(([from, to]) => `<div class="etk-ch-part" style="height:${partHeight(to - from, slotsOn() ? to - from + (to === chat.length) : 0)}px"></div>`).join('');
        waiting = ranges.map(([from, to], i) => ({ el: listEl.children[i], from, to }));
    }
    if (seeing && waiting.length) backTo(seeing);
    else { listEl.scrollTop = toEnd ? listEl.scrollHeight : top; fillNear(); }
    renderEditor();
    renderBars();
}

function actHtml(act, icon, label, extra = '', off = false, title = label) {
    return `<button type="button" class="etk-ch-act${extra}" data-act="${act}" title="${esc(title)}" aria-label="${esc(title)}"${off ? ' disabled' : ''}><i class="fa-solid fa-${icon}" aria-hidden="true"></i><span>${label}</span></button>`;
}

function renderBars() {
    const tools = win.querySelector('.etk-ch-tools'), hint = win.querySelector('.etk-ch-hint'), bar = win.querySelector('.etk-ch-bar');
    const n = picked.size;
    const allPicked = n > 0 && n === chatNow().length;
    const wide = bucket() !== 'narrow';
    hint.hidden = !(mode === 'pick' && n === 1);
    hint.textContent = touchFirst() ? '다른 메시지를 길게 누르면 그 사이 메시지를 한꺼번에 고를 수 있어요' : 'Shift를 누른 채 다른 메시지를 누르면 그 사이 메시지를 한꺼번에 고를 수 있어요';
    let html = '';
    if (mode === 'move') html = `<span class="etk-ch-sum">${n}개를 옮길 자리를 눌러 주세요</span><button type="button" class="etk-ch-btn etk-ch-ghost" data-act="mode-cancel">취소</button>`;
    else if (n) {
        // 휴대폰은 버튼 다섯이 한 줄이라 글을 줄인다('3개 선택'이면 잘렸다)
        html = `<span class="etk-ch-sum">${n}개${wide ? ' 선택' : ''}</span>`
            + actHtml('hide', 'eye-slash', '숨기기') + actHtml('show', 'eye', '보이기') + actHtml('move', 'arrows-up-down', '옮기기', '', allPicked, allPicked ? '전체를 선택하면 옮길 자리가 없어요' : '옮기기')
            + actHtml('copy', 'copy-ko', '번역 복사', '', ![...picked].some(id => translationText(chatNow()[id])))
            + actHtml('delete', 'trash-can', '삭제', ' etk-ch-danger')
            // PC 는 바로 옆이 창 닫기 X 라 글자로(X 둘이 나란하면 잘못 누름)
            + (wide ? '<button type="button" class="etk-ch-btn etk-ch-ghost" data-act="unpick">선택 해제</button>'
                : '<button type="button" class="etk-ch-icon" data-act="unpick" aria-label="선택 해제" title="선택 해제"><i class="fa-solid fa-xmark"></i></button>');
    } else if (undoStillFits()) html = `<span class="etk-ch-sum">${undo.removed.length}개를 지웠어요</span><button type="button" class="etk-ch-btn etk-ch-back" data-act="undo"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>되돌리기</button>`;
    bar.hidden = !html;
    bar.innerHTML = html;
    // PC 는 버튼 줄이 위에서 전체, 반전 줄 자리를 대신함. 휴대폰은 버튼 줄이 아래라 둘 다 보임
    // 삭제 안내가 떠 있는 동안에도 전체 선택과 새 메시지 넣기를 쓸 수 있게 한다.
    if (wide) {
        const top = win.querySelector('.etk-ch-top');
        if (bar.querySelector('[data-act="undo"]')) top.after(bar);
        else if (bar.parentElement !== top) top.querySelector('[data-act="close"]').before(bar);
    }
    tools.hidden = mode !== 'pick' || !chatIdNow() || (wide && n > 0);
}

// ── 고르기
function setPicked(id, on) { if (on) picked.add(id); else picked.delete(id); }
function pickRange(to) {
    const from = anchor ?? to;
    const [a, b] = from < to ? [from, to] : [to, from];
    for (let i = a; i <= b; i++) picked.add(i);
}
function clearPicked() { picked.clear(); anchor = null; }
/** 고른 것만 바뀌었을 때: 목록을 다시 그리지 않고 줄 표시와 아래 줄만(긴 채팅에서 누를 때마다 전부 다시 그리면 버벅임) */
function paintPicks() {
    for (const row of listEl.querySelectorAll('.etk-ch-row')) {
        const on = picked.has(Number(row.dataset.id));
        row.classList.toggle('etk-ch-sel', on);
        row.querySelector('.etk-ch-pic').setAttribute('aria-checked', String(on));
    }
    renderBars();
}

function togglePick(id, range) {
    if (range && anchor !== null) pickRange(id);
    else {
        setPicked(id, !picked.has(id));
        if (picked.has(id)) anchor = id;
        else if (anchor === id) anchor = [...picked].at(-1) ?? null;
    }
    paintPicks();
}

// ── 삭제 확인 창('다시 묻지 않기'를 고르면 다음부터 바로 지움)
async function askDelete() {
    if (readStore(NO_ASK_KEY, false)) return true;
    const c = ctx();
    const popup = new c.Popup(`<h3>메시지 ${picked.size}개를 지울까요?</h3><small>지운 직후에는 되돌리기로 살릴 수 있어요.</small>`, c.POPUP_TYPE.CONFIRM, '', {
        okButton: '삭제', cancelButton: '취소',
        customInputs: [{ id: 'etk-ch-no-ask', label: '다시 묻지 않기', type: 'checkbox', defaultState: false }],
    });
    if (await popup.show() !== c.POPUP_RESULT.AFFIRMATIVE) return false;
    if (popup.inputResults?.get('etk-ch-no-ask')) writeStore(NO_ASK_KEY, true);
    return true;
}

function setUndo(removed, order, position) {
    clearTimeout(undoTimer);
    undo = removed.length ? { removed, chatId: chatIdNow(), order, position } : null;
    if (undo) undoTimer = setTimeout(() => { undo = null; if (win) renderBars(); }, UNDO_MS);
}
/** 지운 뒤 채팅이 그대로일 때만 되돌릴 수 있다(다른 채팅으로 옮겼거나 메시지가 늘고 줄었으면 번호가 맞지 않음) */
function undoStillFits() {
    if (!undo || undo.chatId !== chatIdNow()) return false;
    const chat = chatNow();
    return undo.order.length === chat.length && undo.order.every((message, i) => message === chat[i]);
}

// ── 고치기(하나씩만). 목록은 메시지를 바꾼 직후에 바로, 저장과 이벤트가 끝나면 한 번 더(그 사이 다른 확장이 바꾼 것)
function showChanged() {
    try { catchUp(); } catch (e) { console.error('[Breeze] 채팅 기록 관리', e); }   // 목록을 못 그려도 저장은 해야 함
}
async function run(job) {
    if (working) return;
    const why = busyReason();
    if (why) { toastr.warning(why); return; }
    working = true;
    try { await job(); } catch (e) {
        console.error('[Breeze] 채팅 기록 관리', e);
        toastr.error('메시지를 바꾸지 못했어요. 채팅을 다시 열어 확인해 주세요.');
    } finally {
        working = false;
        catchUp();
    }
}

const doHide = (hide) => run(async () => { await setHidden([...picked], hide, showChanged); });
/** 고른 메시지의 번역문을 한 번에 복사한다. 메시지를 바꾸지 않아 run 을 거치지 않고, 고른 것도 그대로 둔다 */
async function doCopy() {
    const { text, count, skipped } = joinTranslations(picked, chatNow(), await textReader());
    if (!count) return;
    if (await copyText(text)) toastr.success(`번역문 ${count}개를 복사했어요.${skipped ? ` 번역이 없는 ${skipped}개는 뺐어요.` : ''}`);
    else toastr.error('번역문을 복사하지 못했어요.');
}
const doDelete = () => run(async () => {
    const ids = cleanIds([...picked]);
    clearPicked();
    const chatId = chatIdNow();
    // 저장을 기다리는 동안 바뀐 순서를 복원 기준으로 삼지 않는다.
    const deleting = new Set(ids);
    const order = chatNow().filter((_, i) => !deleting.has(i));
    const position = { before: fromEnd() >= 24 ? topMessage() : null };
    const removed = await removeMessages(ids, () => {
        showChanged();
        if (win) position.after = topMessage();
    });
    if (chatIdNow() === chatId) setUndo(removed, order, position);   // 저장하는 사이 다른 채팅을 열었으면 되돌릴 자리가 없음
});
// 다시 그린 뒤에도 읽던 메시지의 화면 위치를 유지한다.
function rememberReadingPosition() {
    const box = document.getElementById('chat');
    const top = box.getBoundingClientRect().top;
    const row = box.scrollHeight - box.scrollTop - box.clientHeight > 24
        && [...box.querySelectorAll(':scope > .mes')].find(el => el.getBoundingClientRect().bottom > top);
    const message = row && chatNow()[Number(row.getAttribute('mesid'))];
    const offset = row && row.getBoundingClientRect().top - top;
    const chatId = chatIdNow();
    return () => {
        if (chatIdNow() !== chatId) return;
        if (!message) return;
        const restored = box.querySelector(`:scope > .mes[mesid="${chatNow().indexOf(message)}"]`);
        if (restored) box.scrollTop += restored.getBoundingClientRect().top - box.getBoundingClientRect().top - offset;
    };
}
const doUndo = () => run(async () => {
    if (!undoStillFits()) { undo = null; toastr.warning('메시지를 지운 뒤 채팅이 바뀌어서 되돌릴 수 없어요.'); return; }
    const { removed, position } = undo;
    const current = topMessage();
    const unchanged = position.after && current?.m === position.after.m && Math.abs(current.off - position.after.off) < 2;
    const restoreReading = rememberReadingPosition();
    const chatId = chatIdNow();
    undo = null;
    clearTimeout(undoTimer);
    await restoreMessages(removed, () => {
        showChanged();
        if (chatIdNow() !== chatId) return;
        if (win && unchanged && position.before && chatNow().includes(position.before.m)) backTo(position.before);
        restoreReading();
    });
});
const doMove = (before) => run(async () => {
    const ids = [...picked];
    mode = 'pick';
    clearPicked();
    const restoreReading = rememberReadingPosition();
    await moveMessages(ids, before, () => {
        showChanged();
        restoreReading();
    });
});
const doInsert = (text) => run(async () => {
    const at = insertAt;
    mode = 'pick';
    beforeInsert = null;
    insertAt = null;
    const restoreReading = rememberReadingPosition();
    const chatId = chatIdNow();
    await insertMessage(at, insertRole, text, () => {
        showChanged();
        restoreReading();
        if (win && chatIdNow() === chatId && chatNow()[at]) {
            backTo({ m: chatNow()[at], off: Math.max(0, listEl.clientHeight / 2 - 36) });
        }
    });
});

/**
 * 옛 메시지를 불러올 때 실리태번(refreshSwipeButtons)이 메시지마다 스와이프 고르기 버튼을 jQuery toggle 로 켜는데,
 * 켤 때마다 화면 전체의 형식을 다시 계산해 200개에 2초가 들었다. 불러오는 동안만 그 버튼은 계산 없이 켜고, 끝나면 한 번에 확인한다.
 * 돌려준 함수를 부르면 원래대로
 */
function quickSwipeButtons() {
    const $ = globalThis.jQuery, orig = $.fn.toggle, shown = [];
    const mine = function (on) {
        if (arguments.length !== 1 || typeof on !== 'boolean' || !this.hasClass('mes_swipe_picker')) return orig.apply(this, arguments);
        return this.each((_, el) => { el.style.display = on ? '' : 'none'; if (on) shown.push(el); });
    };
    $.fn.toggle = mine;
    return () => {
        if ($.fn.toggle !== mine) return;
        $.fn.toggle = orig;
        const still = shown.filter(el => el.isConnected && getComputedStyle(el).display === 'none');   // 테마 CSS 가 감춘 것은 원래 toggle 이 하던 대로
        if (still.length) orig.call($(still), true);
    };
}

let loadingOld = null;          // 옛 메시지를 불러오는 중(그동안 다른 이동은 받지 않음)
async function jumpTo(id) {
    if (loadingOld) return;
    const chatId = chatIdNow(), target = chatNow()[id];
    if (!target) return;
    // 옛 메시지를 기다리는 동안 다른 대화의 같은 번호로 이동하지 않는다.
    const stillHere = () => chatIdNow() === chatId && chatNow()[id] === target;
    const mine = {};   // 이 이동의 표시: 먼저 누른 이동의 뒷정리가 나중 이동의 '불러오는 중'을 풀지 않게
    if (bucket() === 'narrow') close();   // 휴대폰은 칸이 채팅을 가리므로 닫고 감
    const box = document.getElementById('chat');
    let release = null, wait = null, slowAgain = null;
    // 그 메시지가 채팅에 들어오는 대로 바로 간다(/chat-jump 는 다른 확장들의 뒷정리가 끝나야 스크롤을 시작해 몇 초 늦음)
    const go = () => {
        if (!stillHere()) return;
        const el = !release && box.querySelector(`:scope > .mes[mesid="${id}"]`);
        if (!el) return;
        slowAgain?.();
        if (loadingOld === mine) loadingOld = null;
        release = holdAt(el);
        if (wait) toastr.clear(wait);
    };
    const come = new MutationObserver(go);
    go();
    if (!release) {
        wait = toastr.info('예전 메시지를 불러오고 있어요.', '', { timeOut: 0, extendedTimeOut: 0 });
        come.observe(box, { childList: true });
        loadingOld = mine;
    }
    try {
        if (!release) {
            await new Promise(r => setTimeout(r, 50));   // 알림을 먼저 그린다
            if (!stillHere()) return;
            slowAgain = quickSwipeButtons();
        }
        await ctx().executeSlashCommandsWithOptions?.(`/chat-jump ${id}`);
    } finally {
        if (loadingOld === mine) loadingOld = null;
        come.disconnect();
        go();
        slowAgain?.();
        release?.();
        if (wait) toastr.clear(wait);
    }
}

// ── 누르기: data-act 마다 하는 일. (누른 요소, 그 줄 번호, 이벤트)
function pickAll() {
    const every = chatNow().length && picked.size === chatNow().length;
    clearPicked();
    if (!every) chatNow().forEach((_, i) => picked.add(i));
    paintPicks();
}
// 숨긴 메시지만 고름. 이미 그것만 골라져 있으면 풂
function pickHidden() {
    const hidden = chatNow().map((m, i) => (m?.is_system ? i : -1)).filter(i => i >= 0);
    if (!hidden.length) { toastr.info('숨긴 메시지가 없어요.', 'breeze'); return; }
    const same = picked.size === hidden.length && hidden.every(i => picked.has(i));
    clearPicked();
    if (!same) hidden.forEach(i => picked.add(i));
    paintPicks();
}
function pickInverse() {
    const next = chatNow().map((_, i) => i).filter(i => !picked.has(i));
    clearPicked();
    next.forEach(i => picked.add(i));
    paintPicks();
}
function chooseSlot(el) {
    const before = Number(el.dataset.before);
    if (mode === 'move') return doMove(before);
    setInsertAt(before);
}
function chooseRole(el) {
    insertRole = el.dataset.role;
    for (const b of win.querySelectorAll('[data-act="role"]')) b.setAttribute('aria-pressed', String(b.dataset.role === insertRole));
}
function submitInsert() {
    const ta = win.querySelector('.etk-ch-ta');
    if (!ta?.value.trim()) { ta?.focus(); return; }
    const pos = win.querySelector('.etk-ch-pos-in');
    pos.max = String(Math.max(0, chatNow().length - 1));
    // 맨 앞을 선택한 경우에만 빈 번호를 허용한다.
    if (!pos.disabled && (!pos.validity.valid || (!pos.value && insertAt !== 0))) {
        toastr.warning(`0부터 ${pos.max}까지의 정수를 입력하거나 맨 앞 또는 맨 끝을 선택해 주세요.`);
        pos.focus();
        pos.select();
        return;
    }
    if (pos.value) insertAt = pos.valueAsNumber + 1;
    doInsert(ta.value);
}
let beforeInsert = null;
function setMode(next) {
    const resume = mode === 'insert' && next === 'pick' ? beforeInsert : null;
    beforeInsert = next === 'insert' && fromEnd() >= 24 ? topMessage() : null;
    mode = next;
    insertAt = null;
    renderList();
    if (resume && chatNow().includes(resume.m)) backTo(resume);
}

const ACTIONS = {
    close: () => close(),
    all: pickAll,
    top: () => { listEl.scrollTop = 0; fillNear(); },
    bottom: () => { listEl.scrollTop = listEl.scrollHeight; fillNear(); },
    invert: pickInverse,
    hidden: pickHidden,
    new: () => { clearPicked(); setMode('insert'); setInsertAt(chatNow().length); listEl.scrollTop = listEl.scrollHeight; },   // 처음 자리는 맨 끝이라 목록도 맨 아래(넣기 칸이 생겨 목록이 줄어든 뒤)
    pick: (el, id, e) => { if (mode === 'pick') togglePick(id, e.shiftKey); },
    jump: (el, id) => { if (mode === 'pick') jumpTo(id); },   // 옮기거나 넣는 중엔 하던 일을 잃지 않게 가지 않음
    eye: (el, id) => { const m = chatNow()[id]; if (m) run(() => setHidden([id], !m.is_system, showChanged)); },   // 줄 모양은 저장을 기다리지 않고 바로
    hide: () => doHide(true),
    show: () => doHide(false),
    move: () => setMode('move'),
    copy: () => doCopy(),
    delete: async () => { if (picked.size && await askDelete()) doDelete(); },
    unpick: () => { clearPicked(); paintPicks(); },
    undo: () => doUndo(),
    'mode-cancel': () => setMode('pick'),
    slot: chooseSlot,
    role: chooseRole,
    'insert-ok': submitInsert,
    'pos-first': () => setInsertAt(0),
    'pos-last': () => setInsertAt(chatNow().length),
};

function onClick(e) {
    if (press?.fired) { press = null; e.preventDefault(); return; }   // 길게 눌러 범위를 고른 뒤 따라오는 click
    const el = e.target.closest('[data-act]');
    const act = el && ACTIONS[el.dataset.act];
    if (!act) return;
    const row = el.closest('.etk-ch-row');
    act(el, row ? Number(row.dataset.id) : null, e);
}

// 휴대폰 길게 누르기: 이미 고른 줄이 있으면 그 줄부터 누른 줄까지, 없으면 누른 줄 하나
function onPressStart(e) {
    // 새로 누른 버튼까지 이전 길게 누르기의 후속 클릭으로 처리하지 않는다.
    if (press) clearTimeout(press.timer);
    press = null;
    if (!listEl.contains(e.target) || e.pointerType === 'mouse' || mode !== 'pick') return;
    const row = e.target.closest('.etk-ch-row');
    if (!row || e.target.closest('[data-act="eye"]')) return;
    const id = Number(row.dataset.id);
    press = { id, x: e.clientX, y: e.clientY, fired: false, timer: setTimeout(() => {
        if (!press) return;
        press.fired = true;
        if (anchor === null) { picked.add(id); anchor = id; } else pickRange(id);
        navigator.vibrate?.(10);
        paintPicks();
    }, LONG_PRESS_MS) };
}
// 맨 위로, 맨 아래로 버튼: 긴 목록을 스크롤하는 동안만 보이고 멈추면 사라짐. 그쪽 끝이 두 화면 안이면 그 버튼은 안 보임
const UP_MS = 1500;
let upTimer = 0;
function onListScroll() {
    if (!win || !listEl) return;   // 닫은 직후 밀려 있던 스크롤 이벤트(없으면 TypeError)
    fillNear();
    const up = win.querySelector('.etk-ch-up'), down = win.querySelector('.etk-ch-down');
    const { scrollTop, clientHeight, scrollHeight } = listEl;
    up.hidden = scrollTop < clientHeight * 2;
    down.hidden = scrollHeight - scrollTop - clientHeight < clientHeight * 2;
    clearTimeout(upTimer);
    upTimer = setTimeout(() => { up.hidden = down.hidden = true; }, UP_MS);
}
function onPressMove(e) {
    if (press && !press.fired && Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_SLOP) { clearTimeout(press.timer); press = null; }
}
// 범위를 고르며 목록을 다시 그려, 손을 뗀 뒤 따라오는 click 이 사라진 줄로 가서 창까지 오지 않을 수 있다.
// 그러면 '이번 click 은 삼킴' 표시가 남아 다음 누름(닫기 등)을 먹으므로, 손을 떼고 잠깐 뒤에는 표시를 지운다
const SWALLOW_MS = 400;
function onPressEnd() {
    if (!press) return;
    if (!press.fired) { clearTimeout(press.timer); press = null; return; }
    const done = press;
    setTimeout(() => { if (press === done) press = null; }, SWALLOW_MS);
}

/** Esc: 옮기거나 넣는 중이면 그것만 취소, 고른 것이 있으면 풀기, 아니면 창 닫기. 초점이 창 밖에 있어도 됨 */
function onKey(e) {
    if (e.key !== 'Escape' || e.isComposing || !win) return;
    if (document.querySelector('dialog[open]') || e.target.closest?.('.edit_textarea, .reasoning_edit_textarea')) return;   // 삭제 확인 창과 메시지 고치기 칸의 Esc 는 그쪽 것
    e.preventDefault();
    e.stopPropagation();   // 실리태번이 같은 Esc 로 다른 칸까지 닫지 않게
    if (mode !== 'pick') setMode('pick');
    else if (picked.size) { clearPicked(); paintPicks(); }
    else close();
}

// ── 채팅이 바뀌면 목록도(우리가 고치는 중에 나는 이벤트는 run 이 끝나고 한 번에 다시 그림)
let refreshWait = 0;
let drawn = [];                 // 목록을 마지막으로 그릴 때의 메시지들(채팅 쪽에서 앞 메시지가 지워져 번호가 당겨질 때 고른 것을 메시지로 따라가려고)
function onChatChanged() {
    clearPicked(); mode = 'pick'; beforeInsert = null; insertAt = null; undo = null; clearTimeout(undoTimer);
    screenMemo = new WeakMap();
    if (win) renderList({ keepScroll: false });
}
function onMessagesChanged() {
    if (working || !win) return;
    clearTimeout(refreshWait);
    refreshWait = setTimeout(() => { if (!working) catchUp(); }, 150);
}
/** 바뀐 채팅대로 목록을 다시. 메시지가 지워지거나 늘면 번호가 밀림: 고른 것과 범위 시작을 같은 메시지의 새 번호로. 없어진 메시지는 뺌 */
function catchUp() {
    screenMemo = new WeakMap();
    if (!win) return;
    const chat = chatNow();
    // 여러 줄을 골랐을 때는 메시지마다 처음부터 찾지 않고 바뀐 번호를 한 번만 모은다.
    const positions = picked.size > 1 ? new Map() : null;
    if (positions) chat.forEach((message, i) => positions.set(message, i));
    const follow = id => {
        const message = drawn[id];
        if (!message) return null;
        if (positions) return positions.get(message) ?? null;
        const at = chat.indexOf(message);
        return at < 0 ? null : at;
    };
    const moved = [...picked].map(follow).filter(at => at !== null);
    picked.clear();
    for (const at of moved) picked.add(at);
    if (anchor !== null) anchor = follow(anchor);
    if (mode === 'move' && (!picked.size || picked.size === chat.length)) mode = 'pick';
    renderList();
}

// ── 창 프레임(터미널 기록 창과 같은 형식)
function place() {
    if (!win) return;
    const narrow = bucket() === 'narrow';
    const was = win.classList.contains('etk-ch-sheet');
    win.classList.toggle('etk-ch-sheet', narrow);
    // PC 는 전체, 반전, 새 메시지 넣기와 고른 뒤 버튼 줄을 제목 줄 안에(고를 때 줄이 새로 생겨 목록이 밀리지 않게).
    // 휴대폰은 폭이 모자라 버튼은 제목 아래, 고른 뒤 버튼 줄은 맨 아래
    const top = win.querySelector('.etk-ch-top'), tools = win.querySelector('.etk-ch-tools'), bar = win.querySelector('.etk-ch-bar');
    if (narrow) { if (tools.parentElement === top) { top.after(tools); win.querySelector('.etk-ch-hint').after(bar); } }
    else if (tools.parentElement !== top) { const x = top.querySelector('[data-act="close"]'); x.before(tools); x.before(bar); }
    if (was !== narrow) renderBars();   // 버튼 줄 자리(PC 위, 휴대폰 아래)와 전체, 반전 줄이 달라짐
    const s = savedPos();
    if (narrow) {   // 휴대폰: 아래에서 올라오는 칸이 아니라 가운데 뜨는 창. 옮기기와 크기 바꾸기는 없음
        const h = Math.round(innerHeight * 0.72);
        Object.assign(win.style, { left: '12px', top: `${Math.round((innerHeight - h) / 2)}px`, width: '', height: `${h}px` });
        fillNear();
        return;
    }
    const w = s.w || Math.min(760, innerWidth - 48), h = s.h || Math.min(540, innerHeight - 120);
    const r = fit(s.left ?? (innerWidth - w) / 2, s.top ?? (innerHeight - h) / 2, w, h, MIN);
    Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
    fillNear();   // 창이 커졌을 때
}

function onPointerDown(e) {
    if (bucket() === 'narrow' || e.button !== 0) return;
    const rz = e.target.closest('.etk-ch-rz');
    const top = e.target.closest('.etk-ch-top');
    if (!rz && (!top || e.target.closest('button'))) return;
    e.preventDefault();
    const b = win.getBoundingClientRect();
    win.classList.add('etk-ch-moving-win');
    const at = (dx, dy) => (rz ? fit(b.left, b.top, b.width + dx, b.height + dy, MIN) : fit(b.left + dx, b.top + dy, b.width, b.height));
    const put = (r) => Object.assign(win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px` });
    dragWith({ currentTarget: rz || top, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId },
        (dx, dy) => put(at(dx, dy)),
        (dx, dy) => { win?.classList.remove('etk-ch-moving-win'); const r = at(dx, dy); remember({ left: r.left, top: r.top, w: r.w, h: r.h }); if (win) fillNear(); });
}

function frame() {
    win.addEventListener('pointerdown', onPointerDown);
    addEventListener('resize', place);
    place();
    return () => removeEventListener('resize', place);
}

const HTML = `
<div class="etk-ch-top">
  <span class="etk-ch-title">채팅 기록 관리</span><span class="etk-ch-count"></span>
  <button type="button" class="etk-ch-icon" data-act="close" aria-label="닫기" title="닫기"><i class="fa-solid fa-xmark"></i></button>
</div>
<div class="etk-ch-tools">
  <button type="button" class="etk-ch-btn" data-act="all">전체</button>
  <button type="button" class="etk-ch-btn" data-act="invert">반전</button>
  <button type="button" class="etk-ch-btn" data-act="hidden">숨긴 메시지</button>
  <button type="button" class="etk-ch-btn etk-ch-push" data-act="new"><i class="fa-solid fa-plus" aria-hidden="true"></i>새 메시지 넣기</button>
</div>
<div class="etk-ch-editbox" hidden></div>
<div class="etk-ch-list" tabindex="-1" aria-label="메시지 목록"></div>
<button type="button" class="etk-ch-end etk-ch-up" data-act="top" aria-label="맨 위로" title="맨 위로" hidden><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
<button type="button" class="etk-ch-end etk-ch-down" data-act="bottom" aria-label="맨 아래로" title="맨 아래로" hidden><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
<div class="etk-ch-hint" hidden></div>
<div class="etk-ch-bar" hidden></div>
<span class="etk-ch-rz" aria-hidden="true"></span>`;

export function open() {
    if (win) { listEl?.focus({ preventScroll: true }); return; }
    win = document.createElement('div');
    win.id = 'etk-chat-history';
    win.className = 'etk-ch';
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', '채팅 기록 관리');
    win.innerHTML = HTML;
    document.body.append(win);
    listEl = win.querySelector('.etk-ch-list');
    win.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    win.addEventListener('pointerdown', onPressStart, true);
    listEl.addEventListener('pointermove', onPressMove, { passive: true });
    listEl.addEventListener('scroll', onListScroll, { passive: true });
    listEl.addEventListener('pointerup', onPressEnd);
    listEl.addEventListener('pointercancel', onPressEnd);
    listEl.addEventListener('contextmenu', (e) => { if (press) e.preventDefault(); });   // 휴대폰 길게 누르기의 기본 메뉴
    offFrame = frame();
    events = eventGroup(ctx());
    events.on('CHAT_CHANGED', onChatChanged);
    for (const name of ['MESSAGE_SENT', 'MESSAGE_RECEIVED', 'MESSAGE_DELETED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED']) events.on(name, onMessagesChanged);
    renderList({ keepScroll: false });
}

export function close() {
    if (!win) return;
    document.removeEventListener('keydown', onKey, true);
    offFrame?.();
    offFrame = null;
    events?.off();
    events = null;
    clearTimeout(refreshWait);
    clearTimeout(upTimer);
    if (press) clearTimeout(press.timer);
    press = null;
    win.remove();
    win = listEl = null;
    waiting = [];
    clearPicked(); mode = 'pick'; beforeInsert = null; insertAt = null;
}

/** 기능을 끌 때 */
export function stop() {
    close();
    undo = null;
    clearTimeout(undoTimer);
    screenMemo = new WeakMap();
}
