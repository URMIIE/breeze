// 채팅 목록 · 홈 화면 최근 채팅의 ‘마지막 말’ 미리보기를 화면에 보이는 글처럼.
// 서버는 마지막 메시지 원문(mes)을 그대로 주므로 맨 앞 추론 글 · 화면에선 정규식이 지우는 태그 · 번역 전 원문이 보인다.
// 응답을 받아 추론 칸을 빼고 → 화면 표시용 정규식(전역 · 그 답의 프리셋 · 그 캐릭터 카드, 허용된 것, 켜진 것만)을 돌리고 → 보이는 글자만 남긴다.
// 짝 서버 플러그인이 있으면 서버가 보이는 번역문(display_mes) · 내 말 여부 · 그 답의 프리셋을 같이 주고, 없으면 원문으로 같은 일을 한다.
// 실리태번 자신이 부른 요청만 바꾼다(다른 확장이 채팅 목록을 읽는 건 그대로). 다른 확장이 같은 변환을 쓰려면 Symbol.for('breeze.toScreen').
// 자리 안 적음: fetch(여러 확장이 늘 감싸는 공용 길이라 겹쳐도 같은 일이 아님. 이 기능이 맡는 것은 주소 몇 개)

import { loadPresetRegex } from '../lib/preset-regex.js';
import { toScreen } from '../lib/screen-text.js';
import { calledByCore } from '../lib/core_caller.js';
import { wrapMethod } from '../lib/wrap.js';
import { claimsFor } from '../lib/claims.js';
// 자리 장부(lib/claims.js): 맡은 요청 주소(채팅 목록들)를 다른 확장이 breeze 를 거치지 않게 돌려 보내는지
import { urlPath, jsonBodyOf } from '../lib/util.js';

const PATHS = ['/api/characters/chats', '/api/chats/recent', '/api/chats/search'];
const CALLERS = ['welcome-screen.js', 'script.js'];
const PREVIEW_LEN = 400;

let fetchHook = null, on = false;
// 우리가 바꾼 글이 화면에 그대로 나오는지: 실리태번이 목록을 그린 조금 뒤 미리보기 칸을 우리가 만든 글과 견줌.
// 칸 두 개 이상이 전부 우리 글이 아니면 다른 쪽이 그린 뒤에 고쳐 쓰는 것(그쪽 글이 보이므로 우리 일은 헛일) → 쉬는 중 표시만(바꾸기는 계속, 그쪽이 꺼지면 바로 보이게)
// 방금 받은 목록이 그려지는 칸만 봄: 다른 목록의 칸까지 견줘서, 뒤에서 채팅 목록만 읽어도 '다시 바뀌었다'고 잘못 알렸음(2026-12-17).
// 채팅 파일 창 기능이 켜져 있으면 그 창의 줄은 breeze 가 따로 그리므로 보지 않음
const CELLS_OF = { '/api/chats/recent': '.recentChat .chatMessage', '/api/chats/search': '.select_chat_block_mes' };
const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim();
let produced = new Set(), lookTimer = 0;
function lookLater(path) {
    const sel = CELLS_OF[path];
    if (!sel || (path === '/api/chats/search' && globalThis[Symbol.for('breeze.chatFileList')])) return;
    clearTimeout(lookTimer);
    lookTimer = setTimeout(() => {
        const cells = [...document.querySelectorAll(sel)].map(el => flat(el.textContent)).filter(Boolean);
        if (cells.length < 2 || !produced.size) return;
        const ours = cells.filter(t => produced.has(t) || [...produced].some(p => p.endsWith(t.replace(/^\.\.\./, '')))).length;
        if (ours) { claims ? claims.clear() : api?.rest(null); return; }   // 장부가 띄운 겹침은 남김
        api?.rest('same', { saw: 'breeze가 바꾼 채팅 목록 미리보기가 다시 바뀌어 있어요.', who: { kind: 'unknown' }, back: '비슷한 기능이 있는 확장을 끄거나 테마를 바꾼 뒤 새로고침하면 다시 작동해요.' });
    }, 1500);
}
let api = null, claims = null;
export function start(a) {
    api = a;
    claims?.stop();
    claims = claimsFor(a);
    loadPresetRegex();
    globalThis[Symbol.for('breeze.toScreen')] = toScreen;
    on = true;
    if (fetchHook?.active()) return;
    const hook = wrapMethod(window, 'fetch', (orig) => async function (input, init) {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (!hook.active() || !on || !PATHS.some(p => url.includes(p))) return orig.apply(this, arguments);   // 주소를 떼어 보기 전에 글자로 먼저 거름
        const path = urlPath(url);
        if (!PATHS.includes(path) || !calledByCore(CALLERS)) return orig.apply(this, arguments);
        const res = await orig.apply(this, arguments);
        if (!res.ok) return res;
        try {
            const data = await res.clone().json();
            if (!Array.isArray(data)) return res;
            const body = jsonBodyOf(init, {});
            if (CELLS_OF[path]) produced = new Set();   // 뒤에서 읽기만 하는 목록이 견줄 글을 비우지 않게
            const memo = new Map();
            for (const item of data) {
                if (!item || typeof item !== 'object') continue;
                const avatar = item.avatar || body.avatar_url || null;
                if (path === '/api/chats/search') {
                    // 채팅 파일 관리 창 기능이 켜져 있으면 그쪽이 줄 글을 따로 그려서 여기 일은 헛일 → 건너뜀
                    if (globalThis[Symbol.for('breeze.chatFileList')] && item.preview_head) continue;
                    // 서버가 마지막 글 조각을 못 준 항목(마지막 줄을 못 읽음)은 실리태번 미리보기 글(끝 400자)이라도 다듬음: 안 하면 태그가 그대로 보였음
                    const raw = item.preview_tail || (item.display_mes || item.preview_source || item.preview_message);
                    if (typeof raw !== 'string') continue;
                    const t = toScreen(raw, avatar, item.mes_is_user, item.mes_preset, memo);
                    item.preview_message = t.length > PREVIEW_LEN ? '...' + t.slice(-PREVIEW_LEN) : t;
                    produced.add(flat(item.preview_message));
                } else if (typeof item.mes === 'string') {
                    item.mes = toScreen(item.display_mes || item.mes, avatar, item.mes_is_user, item.mes_preset, memo);
                    produced.add(flat(item.mes));
                }
            }
            lookLater(path);
            return new Response(JSON.stringify(data), { status: res.status, statusText: res.statusText, headers: res.headers });
        } catch (error) {
            console.warn('[Breeze] 미리보기 다듬기', error);
            return res;
        }
    });
    fetchHook = hook;
    claims.route(PATHS, { give: 'part', saw: '채팅 목록을 이미 따로 불러오고 있어요.' }).hook(hook);
}

// 다른 확장이 그 뒤에 fetch 를 또 감쌌으면 우리 것만 빼낼 수 없어, 그땐 감싼 채로 두고 그냥 지나가게 한다(false: 새로고침해야 완전히 꺼짐)
export function stop() {
    on = false;
    claims?.stop(); claims = null;
    delete globalThis[Symbol.for('breeze.toScreen')];
    const restored = fetchHook ? fetchHook.unwrap() : true;
    fetchHook = null;
    return restored;
}
