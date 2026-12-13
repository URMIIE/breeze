// 채팅 꾸미기: 남긴 QR 답 위 줄, 답을 기다리는 QR 줄(다시 · 남기기 · 치우기), QR 이 올린 내 메시지 숨기기
import { onThemeCss } from '../lib/theme-css.js';
import { esc } from '../lib/util.js';
import { ctx, displayText, el } from './state.js';
import { mesElement, addToBoxButtons, pendingGroups, foldPending, foldAfterReply, keepRun, rerun, askFoldPick } from './messages.js';
import { inputsHtml, inputsFullHtml, SENT_KEY, stillComing } from './run.js';

// ---------- chat decoration ----------
/** QR 줄(답 위 줄 · 남긴 답 위 줄)의 입력 칸 버튼: 넣었던 글 전부를 펼치고 접음 */
function toggleInputs(bar) {
    const f = bar.querySelector('.qrs-runbar-full');
    if (f) f.hidden = !f.hidden;
}
// 메시지 위 QR 줄 하나 붙이기. 붙어 있는 줄이 그릴 것과 같으면 다시 만들지 않고 펼친 입력만 접음(새로 그린 것과 같은 모양)
function addKeptBar(mesEl) {
    const old = mesEl.querySelector('.qrs-keptbar');
    const text = mesEl.querySelector('.mes_text');
    const q = ctx().chat[Number(mesEl.getAttribute('mesid'))]?.extra?.qrShelf;
    const html = q && q.state === 'kept' && !q.instr && text
        ? `<div class="qrs-keptbar" data-bl-native-ext-colors><span class="qrs-keptbar-name"><i class="fa-solid fa-book"></i> ${esc(displayText(q.name) || q.label || 'QR')}</span>${inputsHtml(q.inputs)}${inputsFullHtml(q.inputs)}</div>`
        : '';
    const at = text ? keptAnchor(mesEl, text) : null;
    if (html && old && old._qrsHtml === html && old.nextElementSibling === at) {
        const f = old.querySelector('.qrs-runbar-full');
        if (f) f.hidden = true;
        return;
    }
    old?.remove();
    text?.style.removeProperty('grid-row');
    if (!html) return;
    const kb = el(html);
    kb._qrsHtml = html;
    kb.addEventListener('click', e => {
        if (e.target.closest('[data-act]')?.dataset.act === 'input') toggleInputs(kb);
    });
    at.before(kb);
    placeInGrid(mesEl, kb, text);
}
// 2026-12-09 사용자 'qr 뭐 썼는지 보이는 건 추론 칸이 있든 없든 항상 그 위치(추론 칸이 없을 때 있던 위치)': 본문 앞에 넣으면
// 추론 칸이 있을 때 그 아래로 밀렸음 → 추론 칸 앞(이름 바로 아래). 격자 테마는 본문 줄 번호로 자리를 잡으므로 그대로 본문 앞
function keptAnchor(mesEl, text) {
    if (gridRow(mesEl, text)) return text;
    const rd = text.parentElement?.querySelector(':scope > .mes_reasoning_details');
    return rd && (rd.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING) ? rd : text;
}
// 메시지를 격자로 그리고 본문 줄을 정해 둔 테마: 자리가 정해지지 않은 이 줄은 빈 칸(좁은 칸일 수 있음)에 들어가 글자가 세로로 쌓였음.
// 본문 줄에 이 줄을 메시지 폭 그대로 놓고 본문을 한 줄 아래로 내려 본문 바로 위에 오게 함. 격자가 아닌 테마는 그대로
// 본문 줄은 내 메시지 · 상대 메시지마다 한 번만 재서 기억(메시지마다 getComputedStyle 로 재면 QR 줄이 많은 채팅을 열 때 스타일 계산이 되풀이됨).
// 테마 CSS · 창 너비가 바뀌면 비우고 붙어 있는 줄을 다시 놓음(resetGridRows). 0 = 격자가 아님
const gridRowOf = new Map();
function gridRow(mesEl, text) {
    const side = mesEl.getAttribute('is_user') === 'true' ? 'user' : 'char';
    let row = gridRowOf.get(side);
    if (row === undefined) {
        row = getComputedStyle(mesEl).display.includes('grid') ? parseInt(getComputedStyle(text).gridRowStart, 10) : 0;
        if (!(row > 0)) row = 0;
        gridRowOf.set(side, row);
    }
    return row;
}
function placeInGrid(mesEl, kb, text) {
    const row = gridRow(mesEl, text);
    if (!row) return;
    kb.style.gridColumn = '1 / -1';
    kb.style.gridRow = String(row);
    text.style.gridRow = String(row + 1);
}
// 메시지가 채팅에 붙는 그 순간(화면에 나가기 전) QR 줄도 같이 붙임 — 채팅을 열고 1초 넘게 지나 붙으면 그때 메시지가 한 줄만큼 밀려 덜컥였음
function resetGridRows() {
    gridRowOf.clear();
    // 먼저 모두 풀고 나서 다시 놓음(풀고 재고를 번갈아 하면 잴 때마다 스타일 계산)
    const bars = [...document.querySelectorAll('#chat .mes[mesid] .qrs-keptbar')];
    const items = bars.map(kb => ({ kb, mes: kb.closest('.mes'), text: kb.closest('.mes')?.querySelector('.mes_text') })).filter(x => x.mes && x.text);
    for (const { kb, text } of items) { kb.style.removeProperty('grid-row'); kb.style.removeProperty('grid-column'); text.style.removeProperty('grid-row'); }
    for (const { kb, mes, text } of items) placeInGrid(mes, kb, text);
}
let keptObserver = null, gridResizeT = 0;
export function watchKeptBars() {
    const chatEl = document.getElementById('chat');
    if (!chatEl || keptObserver) return;
    onThemeCss(resetGridRows);
    window.addEventListener('resize', () => { clearTimeout(gridResizeT); gridResizeT = setTimeout(resetGridRows, 150); });   // 좁은 화면에서 칸 나눔을 바꾸는 테마
    // 메시지 칸이 그려지는 그 순간에: 답 칸 표시를 붙이고, QR 이 올린 내 메시지(답이 왔거나 오는 중)는 바로 숨김(채팅을 다시 열 때 채팅 열림 신호를 기다리면 잠깐 보였음)
    keptObserver = new MutationObserver(rs => {
        for (const r of rs) for (const n of r.addedNodes) {
            if (n.nodeType !== 1 || !n.matches('.mes[mesid]')) continue;
            if (!n.querySelector('.qrs-keptbar')) addKeptBar(n);
            const i = Number(n.getAttribute('mesid')), m = ctx().chat[i];
            if (m?.is_user && (m._qrsSent || sentAnswered(i))) n.classList.add('qrs-sent-hide');
        }
    });
    keptObserver.observe(chatEl, { childList: true });
}
/** QR 이 올린 내 메시지(i) 뒤에 그 지시의 답이 와 있거나 오는 중인가(settleSent 가 지울 것) */
function sentAnswered(i) {
    const chat = ctx().chat, t = chat[i]?.extra?.[SENT_KEY];
    if (!t) return false;
    for (let j = i + 1; j < chat.length; j++) {
        const m = chat[j];
        if (!m) continue;
        if (m.is_user) { if (m.extra?.[SENT_KEY]?.run === t.run) continue; return false; }
        if (stillComing(m)) return true;
        if (!String(m.mes ?? '').trim()) continue;
        const q = m.extra?.qrShelf;
        if (q ? q.run !== t.run : (m.is_system || m.extra?.isSmallSys)) continue;
        return true;
    }
    return false;
}
/** 지울 내 메시지의 답이 이미 와 있음(채팅을 열 때 답 채우기가 열림 신호보다 먼저 왔으면 2.5초를 기다리지 않고 곧 정리) */
export const sentReady = () => ctx().chat.some((m, i) => m?.is_user && m.extra?.[SENT_KEY] && sentAnswered(i));
let decorateTimer = null;
const DECORATE_DELAY_MS = 50;   // 신호가 몰려 와도 한 번만 그림
const AT_BOTTOM_PX = 60;        // 채팅 맨 아래에서 이만큼 안이면 '맨 아래에 있었음'(줄을 붙인 뒤 맨 아래로 붙여 둠)
// 메시지 하나가 바뀐 신호(그려짐 · 넘김 · 고침)는 그 메시지의 QR 줄 · 치우기 버튼만 봄, 그 밖(채팅 열기 · 지움 · 더 불러오기 · 생성 끝 · 우리 쪽 처리)은 전부
let decorateAll = false;
const dirtyMes = new Set();
export function decorateChat() {
    decorateAll = true;
    clearTimeout(decorateTimer);
    decorateTimer = setTimeout(doDecorate, DECORATE_DELAY_MS);
}
/** 이벤트가 준 메시지 id 하나만 다시 봄(id 가 숫자가 아니면 전부) */
export function decorateMessage(id) {
    const n = id === '' || id == null ? NaN : Number(id);
    if (!Number.isInteger(n) || n < 0) return decorateChat();
    dirtyMes.add(n);
    clearTimeout(decorateTimer);
    decorateTimer = setTimeout(doDecorate, DECORATE_DELAY_MS);
}
function doDecorate() {
    const ids = decorateAll ? null : [...dirtyMes];
    decorateAll = false;
    dirtyMes.clear();
    // QR 이 /send 로 올린 내 메시지는 답을 받는 동안에도 안 보이게(답이 오면 지움, 저장엔 안 남는 표시)
    // 채팅을 다시 열면 _qrsSent(저장 안 되는 표시)가 없어 지워지기 전까지 보였음 → 저장된 표시가 있고 뒤에 답이 왔거나 오는 중이면 바로 숨김
    ctx().chat.forEach((m, i) => { if (m?.is_user && (m._qrsSent || m.extra?.[SENT_KEY])) mesElement(i)?.classList.toggle('qrs-sent-hide', !!m._qrsSent || sentAnswered(i)); });
    addToBoxButtons(ids);
    const chatEl = document.getElementById('chat');
    const atBottom = chatEl ? chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < AT_BOTTOM_PX : false;
    document.querySelectorAll('.qrs-runbar').forEach(n => n.remove());
    // QR answers left in the chat: a quiet line above the answer with the QR name and what was typed into /input
    // 채팅 메시지 밖에 남은 줄은 걷고, 메시지마다 바뀐 것만 다시 그림(addKeptBar 가 같은 줄은 그대로 둠)
    document.querySelectorAll('.qrs-keptbar').forEach(n => { if (!n.closest('#chat .mes[mesid]')) n.remove(); });
    for (const mesEl of ids ? ids.map(mesElement).filter(Boolean) : document.querySelectorAll('#chat .mes[mesid]')) addKeptBar(mesEl);
    // 메시지 하나만 볼 때도 다른 메시지의 펼친 입력은 전부 볼 때처럼 접음(펼친 것만 골라서)
    if (ids) document.querySelectorAll('#chat .mes[mesid] .qrs-keptbar .qrs-runbar-full:not([hidden])').forEach(f => { f.hidden = true; });
    document.querySelectorAll('.mes.qrs-pending').forEach(n => n.classList.remove('qrs-pending'));
    const groups = pendingGroups();
    for (const [run, idxs] of groups) {
        for (const i of idxs) mesElement(i)?.classList.add('qrs-pending');
        const lastIdx = idxs[idxs.length - 1];
        const mesEl = mesElement(lastIdx)?.querySelector('.mes_block');
        if (!mesEl) continue;
        const q = ctx().chat[lastIdx].extra.qrShelf;
        const bar = el(`<div class="qrs-runbar" data-bl-native-ext-colors>
            <span class="qrs-runbar-title">${esc(displayText(q.name) || q.label)}</span>${inputsHtml(q.inputs)}
            <span class="qrs-runbar-actions">
                <button class="qrs-mini" data-act="rerun" title="이 답은 QR 기록으로 치우고 같은 QR 다시 돌리기"><i class="fa-solid fa-rotate-right"></i> 다시</button>
                <button class="qrs-mini" data-act="keep" title="치우지 않고 채팅에 남기기 (이야기의 일부)"><i class="fa-solid fa-thumbtack"></i> 남기기</button>
                <button class="qrs-mini qrs-mini-main" data-act="archive" title="지금 채팅에서 치워 QR 기록에 두기"><i class="fa-solid fa-box"></i> 치우기</button>
            </span>${inputsFullHtml(q.inputs)}</div>`);
        bar.addEventListener('click', async e => {
            const act = e.target.closest('[data-act]')?.dataset.act;
            if (act === 'input') { toggleInputs(bar); return; }
            if (act === 'archive') {
                const pick = await askFoldPick(run);
                const m = pick && ctx().chat.findLast(x => x?.extra?.qrShelf?.run === run);
                if (m) await foldAfterReply(m, async () => {
                    if (await foldPending(run, pick === 'only')) toastr.success(pick === 'only' ? '보고 있는 답만 QR 기록으로 치웠어요.' : 'QR 기록으로 치웠어요.');
                });
            }
            if (act === 'keep') await keepRun(run);
            if (act === 'rerun') await rerun(run);
        });
        mesEl.append(bar);
    }
    // the bar makes the last message taller; keep the chat pinned to the bottom if it was
    if (atBottom && chatEl) chatEl.scrollTop = chatEl.scrollHeight;
}
