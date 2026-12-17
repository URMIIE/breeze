// 홈 화면 최근 채팅 빨리 띄우기.
// 홈 화면은 켤 때마다 서버에 최근 채팅 목록을 물어보는데, 서버가 채팅 파일들을 훑는 동안 목록 자리가 비어 있다.
// 지난번에 받은 목록을 브라우저에 적어 두었다가 바로 보여 주고, 그 뒤에서 진짜 목록을 받아 달라졌을 때만 홈 화면을 한 번 다시 그린다.
// 실리태번 홈 화면이 부른 요청만 손댄다.
// 자리 안 적음: fetch(여러 확장이 늘 감싸는 공용 길이라 겹쳐도 같은 일이 아님. 이 기능이 맡는 것은 주소 몇 개)
import { calledByCore } from '../lib/core_caller.js';
import { wrapMethod } from '../lib/wrap.js';
import { claimsFor } from '../lib/claims.js';
// 자리 장부(lib/claims.js): 맡은 요청 주소(최근 채팅 목록)를 다른 확장이 breeze 를 거치지 않게 돌려 보내는지
import { urlPath, readStoreText, writeStoreText } from '../lib/util.js';

const PATH = '/api/chats/recent';
const STORE = 'breeze.recent-chats';
let fetchHook = null, on = false, fresh = null, api = null, sawHome = false, firstCall = true, hadRows = false, watchTimer = 0, claims = null;
// 다른 쪽이 같은 일을 하는지: ① 실리태번 홈 화면이 목록을 처음 물을 때 화면에 이미 최근 채팅이 그려져 있거나
// ② 홈 화면에 최근 채팅이 그려졌는데 그 요청이 우리를 거치지 않았으면(다른 쪽이 먼저 답함) 쉬는 중 표시
const ROWS = '.recentChat';
const REST_INFO = (saw) => ({ saw, who: { kind: 'unknown' }, back: '비슷한 기능이 있는 확장을 끄거나 테마를 바꾼 뒤 새로고침하면 다시 작동해요.' });

const read = () => readStoreText(STORE);
const write = (text) => writeStoreText(STORE, text);
const reply = (text) => new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });

async function redraw() {
    // 채팅을 이미 열었으면 홈 화면이 아니므로 그대로 둠
    if (SillyTavern.getContext().getCurrentChatId?.()) return;
    try {
        const { openWelcomeScreen } = await import('../../../../welcome-screen.js');
        await openWelcomeScreen({ force: true });
    } catch (e) { console.warn('[Breeze] 최근 채팅 다시 그리기', e); }
}

export function start(a) {
    api = a;
    on = true;
    hadRows = !!document.querySelector(ROWS);   // 홈 화면을 보다가 켜면 실리태번이 이미 그린 목록이 있음: 남이 불러온 것으로 보지 않음
    claims?.stop();
    claims = claimsFor(a);
    clearTimeout(watchTimer);
    watchTimer = setTimeout(() => {
        if (on && !hadRows && !sawHome && !api.ctx().getCurrentChatId?.() && document.querySelector(ROWS)) api.rest('same', REST_INFO('홈 화면의 최근 채팅 목록을 이미 따로 불러오고 있어요.'));
    }, 8000);
    if (fetchHook?.active()) return;
    const hook = wrapMethod(window, 'fetch', (orig) => async function (input, init) {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (!hook.active() || !on || !url.includes(PATH) || urlPath(url) !== PATH || !calledByCore(['welcome-screen.js'])) return orig.apply(this, arguments);   // 주소를 떼어 보기 전에 글자로 먼저 거름
        // 방금 뒤에서 받아 둔 진짜 목록이 있으면(다시 그리는 중) 그걸 줌: 요청을 또 보내지 않음
        if (fresh !== null) { const text = fresh; fresh = null; return reply(text); }
        sawHome = true;
        if (firstCall) {
            firstCall = false;
            if (!hadRows && document.querySelector(ROWS)) { api?.rest('same', REST_INFO('홈 화면에 최근 채팅 목록이 이미 나와 있어요.')); return orig.apply(this, arguments); }
            claims ? claims.clear() : api?.rest(null);   // 장부가 띄운 겹침은 남김
        }
        const cached = read();
        if (cached === null) {
            const res = await orig.apply(this, arguments);
            if (res.ok) res.clone().text().then(write).catch(() => { /* 적어 두기 실패는 다음에 다시 받으면 됨 */ });
            return res;
        }
        orig.apply(this, arguments).then(async (res) => {
            if (!res.ok) return;
            const text = await res.text();
            if (text === cached) return;
            write(text);
            fresh = text;
            await redraw();
            fresh = null;
        }).catch(() => { /* 뒤에서 받는 새 목록이 실패하면 적어 둔 목록을 그대로 둠 */ });
        return reply(cached);
    });
    fetchHook = hook;
    claims.route([PATH], { saw: '홈 화면의 최근 채팅 목록을 이미 따로 불러오고 있어요.' }).hook(hook);
}

// 다른 확장이 그 뒤에 fetch 를 또 감쌌으면 우리 것만 빼낼 수 없어, 그땐 감싼 채로 두고 그냥 지나가게 한다(false: 새로고침해야 완전히 꺼짐)
export function stop() {
    on = false;
    claims?.stop(); claims = null;
    const restored = fetchHook ? fetchHook.unwrap() : true;
    fetchHook = null;
    return restored;
}
