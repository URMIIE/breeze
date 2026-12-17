// 답에 들어간 월드인포를 채팅에서 바로 보기.
// 어떤 항목이 이번 답에 들어갔는지 보려면 월드인포 창을 열어 찾아야 했다 → 답마다 이름 줄(시각 옆)에 '월드인포 n' 표시, 누르면 이번에 들어간 항목 목록.
// 실리태번이 프롬프트를 만들 때 내는 이벤트(world_info_activated: 들어간 항목 전부)를 받아 두었다가, 그 생성으로 붙는 답(message_received)에 적는다
// (메시지 extra.breeze_wi, 지금 스와이프 기록에도 → 스와이프를 넘겨도 그 답의 것). 미리 보기 계산(dry run)은 이벤트가 안 와서 섞이지 않음.
// 답이 늦게 붙는 경우(채팅을 나간 사이 다른 확장이 답을 받아 나중에 채팅에 넣는 경우)를 위해, 받은 목록은 채팅 · 답 자리별로 이 기기에 적어 두고
// 그 자리에 답이 나타나면(바로 · 다시 열 때 · 새로고침 뒤) 그 목록을 붙임. 다른 확장의 숨은 생성(quiet)도 같은 이벤트를 보내서 그건 받지 않음.
// 목록의 항목을 누르면 실리태번 편집 칸에서 그 항목을 엶. 손가락 기기도 누르기만으로 됨(마우스 올리기 없음).
import { openInEditor } from './worldinfo_library.js';
import { itemizedPrompts } from '../../../../itemized-prompts.js';
import { getSortedEntries } from '../../../../world-info.js';
import { esc, idle, nfc } from '../lib/util.js';
import { eventGroup } from '../lib/events.js';
import { chipPopup } from '../lib/chip-pop.js';
import { WI_FIRED_KEY } from '../lib/shared-keys.js';
import { chipPainted, chipText, useChips, rivalInNameLine } from '../lib/name-chips.js';
import { listenersOf, isOther } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지(둘 다일 때만 같은 일로 봄: 이벤트만 듣는 확장은 다른 일일 수 있음):
//   ① 이름 줄에 남의 칸이 처음 보였을 때 한 번, 월드인포 발동 이벤트(world_info_activated)를 듣는 다른 확장 함수(lib/who.js listenersOf)가 있으면 후보
//   ② 후보가 있을 때만, 답을 받은 뒤 그 답 이름 줄에 실리태번 프레임에도 breeze 것도 아닌 칸이 새로 붙어 있으면(lib/name-chips.js) 같은 일 → 쉼
//   실리태번 자체나 실리태번 안 확장이 듣는 것은 실리 기본으로 봄

// 예전 답(이 기능을 켜기 전에 만든 답): 실리태번이 이 기기 브라우저에 남긴 프롬프트 내역(그 답을 만들 때 보낸 프롬프트 전체)에
// 지금 이 채팅에 걸린 월드인포 항목의 내용이 들어 있는지 대조해 찾음. 찾은 것은 r: 1 로 표시(새 답의 기록과 구분).
// 매크로({{char}} 등)는 지금 값으로 바꿔서 대조하고, 내용 전체(띄어쓰기 · 줄바꿈만 맞춰서)가 그대로 들어 있어야 들어간 것으로 봄.
// (앞 · 뒤 60자만 따로 찾았더니 첫머리와 끝이 같은 항목들(상태창 A · B · C 같은)이 하나만 들어가도 전부 들어간 것으로 잡혔음)
// 이 기기에서 만든 답 · 내역이 남은 답만. 예전 방식으로 찾아 둔 목록(rv 없음)은 다시 찾음.
// 화면에 그려진 답만, 한가할 때 하나씩(긴 채팅에서 한꺼번에 하면 멈춤)
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
function promptText(set) {
    const raw = set?.rawPrompt;
    const body = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw.map(m => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map(p => p?.text || '').join(' ') : '')).join('\n') : '';
    return norm(`${body}\n${set?.worldInfoString || ''}`);
}
let restoreQueue = [], restoring = false, candidates = null;
async function restoreOld() {
    if (restoring) return;
    restoring = true;
    try {
        candidates ??= (await getSortedEntries()).filter(e => String(e.content || '').trim()).map(e => {
            let t = e.content; try { t = api.ctx().substituteParams(t); } catch { /* 매크로 그대로 */ }
            t = norm(t);
            return { w: e.world, u: e.uid, c: !!e.constant, t: nfc(e.comment || (e.key || []).join(', ') || '(제목 없음)'), full: t };
        });
        while (restoreQueue.length) {
            const id = restoreQueue.shift();
            const msg = api.ctx().chat?.[id];
            const had = msg?.extra?.[KEY];
            const oldGuess = Array.isArray(had) && had.length && had.every(x => x.r && x.rv !== RV);
            if (!msg || msg.is_user || msg.is_system) continue;
            if (attachStored(id)) continue;   // 늦게 붙은 답: 받아 둔 실제 목록
            if (Array.isArray(had) && !oldGuess) continue;
            // 대조할 기록이 없으면 예전 방식으로 찾아 둔 목록은 맞는지 알 수 없어서 지움
            const drop = () => { if (!oldGuess) return; delete msg.extra[KEY]; const sw = msg.swipe_info?.[msg.swipe_id]; if (sw?.extra) delete sw.extra[KEY]; const el = document.querySelector(`#chat > .mes[mesid="${id}"]`); if (el) paint(el); };
            const set = [...(itemizedPrompts || [])].reverse().find(x => x?.mesId === id);
            if (!set) { drop(); continue; }
            const text = promptText(set);
            if (!text) { drop(); continue; }
            const found = candidates.filter(c => c.full && text.includes(c.full)).map(({ w, u, c, t }) => ({ w, u, c, t, r: 1, rv: RV }));
            if (!found.length) { drop(); continue; }
            msg.extra ??= {};
            msg.extra[KEY] = found;
            const el = document.querySelector(`#chat > .mes[mesid="${id}"]`); if (el) paint(el);
            await new Promise(r => idle(r, { timeout: 300, fallbackMs: 30 }));
        }
    } catch (e) { console.warn('[Breeze] 예전 답 월드인포 찾기', e); }
    finally { restoring = false; }
}
function queueOld() {
    restoreQueue = [...document.querySelectorAll('#chat > .mes')].map(m => Number(m.getAttribute('mesid'))).filter(Number.isInteger).reverse();
    restoreOld();
}

const KEY = WI_FIRED_KEY;
// 받아 둔 목록: { [채팅 id]: [{ id: 답 자리, list, at }] } (채팅마다 최근 5개, 채팅 30개, 3일)
const STORE = 'breeze.wiFiredWaiting';
function readStore() { try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { return {}; } }
function writeStore(st) {
    const now = Date.now(), keep = {};
    for (const [k, arr] of Object.entries(st)) { const a = (arr || []).filter(x => now - x.at < 3 * 864e5).slice(-5); if (a.length) keep[k] = a; }
    const last = (k) => keep[k][keep[k].length - 1].at;
    const names = Object.keys(keep).sort((a, b) => last(b) - last(a)).slice(0, 30);
    try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(names.map(n => [n, keep[n]])))); } catch { /* 저장 못 하면 메모리 것만 */ }
}
const chatKey = () => { try { return String(ctx().getCurrentChatId?.() ?? ''); } catch { return ''; } };
function putRecord(id, list) {
    const msg = ctx().chat?.[id];
    if (!msg || msg.is_user || msg.is_system) return false;
    msg.extra ??= {};
    msg.extra[KEY] = list;
    const sw = msg.swipe_info?.[msg.swipe_id];
    if (sw) { sw.extra ??= {}; sw.extra[KEY] = list; }
    const el = document.querySelector(`#chat > .mes[mesid="${id}"]`); if (el) paint(el);
    return true;
}
// 이 채팅의 그 자리에 받아 둔 목록이 있으면 붙이고 지움
function attachStored(id) {
    const k = chatKey(); if (!k) return false;
    const st = readStore(); const arr = st[k]; if (!arr) return false;
    const i = arr.findLastIndex(x => x.id === id); if (i < 0) return false;
    if (!putRecord(id, arr[i].list)) return false;
    arr.splice(i, 1); st[k] = arr; writeStore(st);
    return true;
}
const RV = 2;   // 예전 답 찾기 방식 버전(바꾸면 예전 방식으로 찾아 둔 목록을 다시 찾음)
let api = null, pending = null, events = null, observer = null, genType = null, releaseChips = null;
const resting = restOnce(() => api);
// 후보(월드인포 발동 이벤트를 듣는 다른 확장)는 이름 줄에 남의 칸이 보였을 때 처음 한 번만 찾음(함수마다 확장 파일을 훑어 비쌈)
let rivalsAsk = null;
const rivalsOf = () => (rivalsAsk ??= listenersOf(ctx().eventTypes.WORLD_INFO_ACTIVATED).then(list => list.filter(isOther)).catch(() => []));
function checkRival(id) {
    if (resting.on) return;
    rivalInNameLine(id, rivalsOf).then((who) => {
        if (!who || !resting.rest('same', { saw: '이름 줄에 그 답에 들어간 월드인포가 이미 나와 있어요.', who })) return;
        document.querySelectorAll('.etk-wif-chip').forEach(x => x.remove());
        pop.close();
    }).catch(() => {});
}
const ctx = () => api.ctx();

function paint(mesEl) {
    if (resting.on) return;
    const id = Number(mesEl?.getAttribute('mesid'));
    const msg = ctx().chat?.[id];
    mesEl.querySelector('.etk-wif-chip')?.remove();
    if (pop.inside(mesEl)) pop.close();   // 스와이프 · 다시 그리면 그 답의 목록이 아니라서 닫음
    const list = msg?.extra?.[KEY];
    if (!Array.isArray(list) || !list.length || msg.is_user || msg.is_system) return;
    const chip = document.createElement('span');
    chip.className = 'etk-wif-chip interactable';
    chip.tabIndex = 0;
    chip.textContent = chipText('wif', list.length);
    // 실리태번은 시간 바로 뒤에 모델 아이콘(사용자 지정 연결이면 물음표 그림)을 두고, 다시 그릴 때 '시간 바로 뒤'에서 그 아이콘을 찾아 바꿈
    // → 표시를 시간과 아이콘 사이에 넣으면 아이콘이 표시 뒤로 밀려 표시에 붙은 물음표처럼 보이고, 다시 그릴 때 아이콘이 하나 더 생김. 그래서 아이콘 뒤에
    // 두 칸을 모은 상자가 있으면 그 안 맨 앞에(lib/name-chips.js)
    const box = mesEl.querySelector('.etk-name-chips');
    if (box) box.prepend(chip);
    else (mesEl.querySelector('.ch_name .timestamp + .timestamp-icon') || mesEl.querySelector('.ch_name .timestamp') || mesEl.querySelector('.ch_name .name_text'))?.after(chip);
    chipPainted(mesEl);   // '정규식 n' 과 한 상자에 모아 자리 잡기(lib/name-chips.js)
}
const paintAll = () => document.querySelectorAll('#chat > .mes').forEach(paint);

// 목록은 표시 옆에 작게 펼침(lib/chip-pop.js). 항목을 누르면 월드인포 편집 칸에서 엶
const pop = chipPopup();
function showList(id, chip) {
    const list = ctx().chat?.[id]?.extra?.[KEY];
    if (!Array.isArray(list) || !chip) return;
    const byBook = new Map();
    for (const it of list) { if (!byBook.has(it.w)) byBook.set(it.w, []); byBook.get(it.w).push(it); }
    pop.toggle(chip, {
        className: 'etk-wif-pop',
        html: [...byBook].map(([w, items]) => `<div class="etk-wif-book">${esc(w)}</div>`   /* 하나뿐이어도 어느 월드인포인지 보이게 */
            + items.map(it => `<div class="etk-wif-item interactable" tabindex="0" title="월드인포 창에서 열기" data-w="${esc(w)}" data-u="${it.u}"><span class="etk-wif-dot ${it.c ? 'etk-const' : 'etk-key'}"></span><span>${esc(it.t)}</span></div>`).join('')).join('')
            + (list.some(x => x.r) ? '<small class="etk-wif-note">예전 답이라 남은 기록에서 찾았어요. 빠진 게 있을 수 있어요.</small>' : ''),
        pick: (it) => openInEditor(it.dataset.w, Number(it.dataset.u)),
    });
}

function onChatClick(e) {
    const chip = e.target.closest?.('.etk-wif-chip');
    if (!chip) return;
    e.preventDefault(); e.stopPropagation();
    showList(Number(chip.closest('.mes')?.getAttribute('mesid')), chip);
}

export function start(a) {
    api = a;
    releaseChips ??= useChips();
    const ev = events = eventGroup(ctx());
    const onStart = (type, _o, dryRun) => {
        if (dryRun) return;
        genType = type || 'normal';
        if (genType !== 'quiet' && genType !== 'impersonate') pending = null;
    };
    const onFire = (entries) => {
        if (genType === 'quiet' || genType === 'impersonate') return;
        const list = (entries || []).map(e => ({ w: e.world, u: e.uid, c: !!e.constant, t: nfc(e.comment || (e.key || []).join(', ') || '(제목 없음)') }));
        const len = ctx().chat?.length ?? 0;
        // 답이 들어갈 자리: 스와이프 · 이어 쓰기는 마지막 메시지, 그 밖에는 새 메시지
        const id = genType === 'swipe' || genType === 'continue' ? len - 1 : len;
        pending = { chat: chatKey(), id, list };
        const st = readStore(); const arr = (st[pending.chat] ||= []).filter(x => x.id !== id);
        arr.push({ id, list, at: Date.now() }); st[pending.chat] = arr; writeStore(st);
    };
    const onReceived = (id) => {
        if (attachStored(id)) { if (pending?.id === id && pending.chat === chatKey()) pending = null; return; }
        // 자리가 달라졌어도 방금 이 채팅에서 만든 목록이면 붙임(예전 방식)
        checkRival(id);
        if (!pending || pending.chat !== chatKey()) return;
        if (putRecord(id, pending.list)) pending = null;
    };
    const onRendered = (id) => { const el = document.querySelector(`#chat > .mes[mesid="${id}"]`); if (el) paint(el); };
    ev.on('GENERATION_STARTED', onStart);
    ev.on('WORLD_INFO_ACTIVATED', onFire);
    ev.on('MESSAGE_RECEIVED', onReceived);
    ev.on('CHARACTER_MESSAGE_RENDERED', onRendered);
    ev.on('MESSAGE_SWIPED', onRendered);
    ev.on('MESSAGE_UPDATED', onRendered);
    ev.on('CHAT_CHANGED', () => { pop.close(); candidates = null; restoreQueue = []; setTimeout(paintAll, 0); });
    // 예전 답 찾기(월드인포 목록을 다 훑음)는 채팅을 다 연 뒤 한가할 때(늦어도 3초)
    ev.on('ITEMIZED_PROMPTS_LOADED', () => idle(queueOld, { timeout: 3000, fallbackMs: 300 }));   // 이 실리태번 버전에 없는 이벤트면 넘김
    document.getElementById('chat')?.addEventListener('click', onChatClick, true);
    // 옛 메시지를 더 불러오면(위로 스크롤) 새로 붙은 메시지에도
    observer = new MutationObserver(ms => { let more = false; for (const m of ms) m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.classList.contains('mes')) { paint(n); const id = Number(n.getAttribute('mesid')); if (Number.isInteger(id)) { restoreQueue.push(id); more = true; } } }); if (more) restoreOld(); });
    const chat = document.getElementById('chat'); if (chat) observer.observe(chat, { childList: true });
    paintAll();
    candidates = null;
    setTimeout(queueOld, 500);
}

export function stop() {
    events?.off(); events = null;
    observer?.disconnect(); observer = null;
    document.getElementById('chat')?.removeEventListener('click', onChatClick, true);
    document.querySelectorAll('.etk-wif-chip').forEach(x => x.remove());
    releaseChips?.(); releaseChips = null;
    pop.close();
    rivalsAsk = null; resting.reset();
}
