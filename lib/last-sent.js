// 캐릭터와 그룹의 '마지막 대화' 시각.
// 실리태번의 date_last_chat 은 채팅 파일의 수정 시각(characters.js calculateChatSize, groups.js)이라, 기기를 옮기거나 백업을 풀거나
// 옛 그룹 채팅이 새 형식으로 바뀌면 대화 없이도 '오늘'이 됨. 짝 서버 플러그인(/last-sent)이 채팅 파일마다 마지막 메시지의 send_date 를 주면 그 값을 씀.
// 플러그인이 없거나 옛 버전이면 실리태번의 최근 채팅 요청(/api/chats/recent)으로 받음. 둘 다 못 받았거나 못 읽은 것은 date_last_chat 그대로.

import { pluginPost } from './plugin-api.js';

const own = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);

/**
 * 플러그인 답 { characters: { 채팅 폴더: [send_date, …] }, groups: { 채팅 id: send_date } } 을 키(c:아바타, g:그룹 id) → 시각(ms)으로.
 * 파일이 여럿이면 가장 최근 것. parse: send_date → ms(못 읽으면 0). 읽은 값이 하나도 없으면 그 키는 넣지 않음
 */
export function sentTimes(json, characters, groups, parse) {
    const out = new Map();
    const most = (raws) => raws.reduce((m, raw) => Math.max(m, Number(parse(raw)) || 0), 0);
    const chars = json?.characters, groupChats = json?.groups;
    for (const c of characters || []) {
        // 실리태번이 채팅 폴더 이름을 만드는 방식 그대로(characters.js: item.replace('.png', ''))
        const folder = String(c?.avatar ?? '').replace('.png', '');
        const raws = own(chars, folder) && Array.isArray(chars[folder]) ? chars[folder] : [];
        const at = most(raws);
        if (at) out.set(`c:${c.avatar}`, at);
    }
    for (const g of groups || []) {
        const ids = Array.isArray(g?.chats) ? g.chats : [];
        const at = most(ids.filter(id => own(groupChats, id)).map(id => groupChats[id]));
        if (at) out.set(`g:${g.id}`, at);
    }
    return out;
}

/**
 * 실리태번 최근 채팅 답 [{ avatar 또는 group, file_name, last_mes, chat_items, is_empty }, …] 을 채팅 파일마다의 시각 { 키 → { 파일 → ms } } 으로.
 * 앞서 받은 값(before)이 있으면 답에 든 파일만 바꿈. 메시지가 없는 채팅은 last_mes 가 파일 수정 시각이라 뺌
 */
export function recentFiles(rows, before, parse) {
    const out = new Map([...(before || [])].map(([key, files]) => [key, new Map(files)]));
    for (const row of Array.isArray(rows) ? rows : []) {
        const key = row?.group ? `g:${row.group}` : row?.avatar ? `c:${row.avatar}` : null;
        if (!key) continue;
        const at = row.is_empty || !row.chat_items ? 0 : Number(parse(row.last_mes)) || 0;
        if (!out.has(key)) out.set(key, new Map());
        if (at) out.get(key).set(row.file_name, at); else out.get(key).delete(row.file_name);
    }
    return out;
}

/** 채팅 파일마다의 시각에서 키마다 가장 최근 것 */
export function latestOf(files) {
    const out = new Map();
    for (const [key, times] of files) if (times.size) out.set(key, Math.max(...times.values()));
    return out;
}

/** 쓸 시각: 받은 값이 있으면 그것, 없으면 실리태번 값. 지금 이 탭에 열린 채팅의 마지막 메시지가 더 최근이면 그것 */
export const lastOf = (sent, fallback, openNow = 0) => Math.max(sent ?? (Number(fallback) || 0), Number(openNow) || 0);

// ── 받아 두기(캐릭터 목록 창, 월드인포 폴더, 번역기 인물 그림이 같이 씀) ──
// 키 → ms. 받기 전에는 비어 있어 lastSentOf 가 실리태번 값을 돌려줌
let sentAt = new Map();
// 플러그인이 없으면(404) 새로고침할 때까지 다시 묻지 않고 실리태번 최근 채팅 요청으로
let pluginMissing = false;
// 실리태번 요청은 채팅 파일을 처음부터 끝까지 읽어 무거움: 한 번만 전부 받고, 그 뒤로는 파일이 최근에 바뀐 것 몇 개만(정한 값, 잰 값 아님)
const RECENT_AGAIN = 20;
// 전부 받은 채팅 파일마다의 시각. null 이면 다음에 전부 받음
let files = null;
let watching = false;
// 받는 중이면 같은 요청을 또 보내지 않음(창을 닫았다 바로 다시 열 때)
let pending = null;

const context = () => SillyTavern.getContext();

/** 실리태번이 적는 여러 형식의 시각을 ms 로. 못 읽으면 0 */
export const parseSent = (raw) => { const m = context().timestampToMoment(raw); return m?.isValid?.() ? m.valueOf() : 0; };

/** 지운 채팅은 '최근에 바뀐 것'에 나오지 않아 옛 시각이 남음: 채팅을 지우면 다음에 전부 다시 받음 */
function watchDeletes() {
    if (watching) return;
    watching = true;
    const { eventSource, eventTypes } = context();
    for (const name of ['CHAT_DELETED', 'GROUP_CHAT_DELETED']) if (eventTypes?.[name]) eventSource.on(eventTypes[name], () => { files = null; });
}

async function ask() {
    const { characters, groups, getRequestHeaders } = context();
    if (!pluginMissing) {
        const response = await pluginPost('last-sent');
        if (response.ok) { sentAt = sentTimes(await response.json(), characters, groups, parseSent); return; }
        if (response.status !== 404) return;
        pluginMissing = true;
    }
    watchDeletes();
    const before = files;
    const response = await fetch('/api/chats/recent', { method: 'POST', headers: getRequestHeaders(), body: JSON.stringify(before ? { max: RECENT_AGAIN } : {}) });
    if (!response.ok) return;
    files = recentFiles(await response.json(), before, parseSent);
    sentAt = latestOf(files);
}

/** 마지막 메시지 시각을 새로 받음(플러그인, 없으면 실리태번). 못 받으면 지난 값 그대로 */
export function refreshLastSent() {
    return pending ??= ask().finally(() => { pending = null; });
}

/** 그 키(c:아바타, g:그룹 id)의 마지막 메시지 시각. 받은 값이 없으면 fallback(실리태번 date_last_chat) */
export const lastSentOf = (key, fallback, openNow = 0) => lastOf(sentAt.get(key), fallback, openNow);
