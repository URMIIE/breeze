// QR 책장: 입력창 위 손잡이로 여는 QR 책장 창 + 책장에서 돌린 QR 답을 모아 두는 QR 기록(본체는 ../qr_shelf/index.js).
// 저장 자리는 예전부터 쓰던 그대로: extension_settings.qrShelf, chat_metadata.qrShelfArchive · qrShelfTarget, 메시지 extra.qrShelf.
// 이벤트 · 슬래시 명령 감싸기를 실리태번에 달아서 새로고침 없이 끌 수 없다(stop 없음 → breeze 가 '새로고침해야 꺼져요').
// 따로 깔린 QR 책장(같은 뿌리의 확장)이 이미 올라와 있으면 쉰다: 둘 다 돌면 같은 id 의 책장이 두 개 생기고 QR 답 표시를 두 번 붙인다.
import { watchOtherList } from '../lib/other-list.js';   // 누를 때 처음 불러오면 다른 쪽 창이 먼저 떠서 첫 누름을 놓침
let api = null, shelf = null, resting = null;

// 같은 뿌리의 책장 확장은 올라오면서 manifest 의 generate_interceptor 함수를 전역에 둔다
const OTHER_SHELVES = ['qrShelfInterceptor', 'qrShelfPlusInterceptor'];
const REST_INFO = Object.freeze({
    saw: '따로 깔린 QR 책장 확장이 먼저 켜져 있어요',
    who: { kind: 'unknown' },
    back: '그 확장을 끄고 새로고침하면 breeze가 맡아요.',
});
const otherShelf = () => OTHER_SHELVES.some(k => typeof globalThis[k] === 'function');

// 이름 목록 말고 동작으로도 본다(쉬지 않고 책장 설정 칸에 알리기만, api.rest('notice')):
//  ① 실리태번 QR 줄(#qr--bar)을 breeze 아닌 쪽 CSS 가 숨김  ② QR 줄이 실리태번이 두는 자리(#send_form 바로 안)에서 다른 데로 옮겨짐
//  ③ QR 답을 넘겨 다시 받을 때 같은 누름에서 다른 쪽도 그 QR 을 한 번 더 돌림(qr_shelf/run.js watchOtherRerun). 함수를 감싼 것만으로는 알리지 않음
let otherRerun = null;   // 다른 쪽이 QR 을 돌린 호출 기록(본 뒤로 계속 알림)
// ④ QR 줄에 다른 쪽이 넣은 버튼(QR 버튼 아님)을 누르면 QR 이름을 늘어놓은 창이 따로 뜸(다른 책장, QR 찾기 창): 누른 버튼을 기억
let otherListButton = null, otherListWindow = null;
const QR_AREA = '#qr--bar, #qr--popout';
// body 에도 책장이 qrs- 클래스(qrs-hide-qrbar)를 달아서 body, html 은 빼고 봄.
// 클래스는 qrs-, bqs- 로 시작하는 것만(다른 확장 창의 bl-qrs-dialog 처럼 가운데에 든 것을 breeze 것으로 보면 못 잡음)
const MINE_QR = '[id^="qrs"], [id^="bqs-"], [class^="qrs-"], [class*=" qrs-"], [class^="bqs-"], [class*=" bqs-"]';
const mineQr = (el) => { const up = el.closest?.(MINE_QR); return !!up && up !== document.body && up !== document.documentElement; };
function onAreaClick(e) {
    if (otherListButton || resting) return;
    const btn = e.target instanceof Element ? e.target.closest('button, .menu_button, [role="button"]') : null;
    if (!btn || !btn.closest(QR_AREA) || btn.closest('.qr--button') || mineQr(btn) || btn.id === 'qr--popoutTrigger') return;
    const labels = [...document.querySelectorAll('#qr--bar .qr--button, #qr--popout .qr--button')].map(b => (b.querySelector('.qr--button-label') || b).textContent);
    watchOtherList(labels, mineQr, (el) => {
        otherListButton = btn;
        otherListWindow = el;
        lookAround().catch(() => {});
    }, 2500, [...document.querySelectorAll(QR_AREA)]);   // 다른 쪽이 창 모듈을 처음 누를 때 받으면 1초 넘게 늦게 뜸(실제 확장에서 봄)
}
// 뜬 창의 표시로 먼저 찾고(버튼보다 창에 그 확장 표시가 많음), 모르면 누른 버튼으로
async function fromMarksEither(who, ...els) {
    let w = { kind: 'unknown' };
    for (const el of els) if (el && !who.isOther(w)) w = await who.fromMarks(el);
    return w;
}
let noticeKey = '';
async function lookAround() {
    if (resting || !api) return;
    const who = await import('../lib/who.js');
    const found = [];   // [본 것, 누가(Promise)]
    const bar = document.getElementById('qr--bar');
    if (bar) {
        const cs = getComputedStyle(bar);
        // breeze 책장이 숨긴 것(qrs-hide-qrbar)은 hiddenBy 가 breeze 시트를 건너뛰어 '모름'이 되어 빠짐
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) found.push(['실리태번 QR 줄을 다른 쪽 CSS가 숨겨요', who.hiddenBy(bar), true]);
        const home = bar.parentElement;
        if (home && home.id !== 'send_form' && !bar.classList.contains('qr--popout')) found.push(['실리태번 QR 줄이 원래 자리(입력창 위)에서 다른 데로 옮겨졌어요', who.fromMarks(home), false]);
    }
    if (otherListButton) found.push(['QR 줄의 다른 쪽 버튼을 누르면 QR 목록 창이 따로 떠요', fromMarksEither(who, otherListWindow, otherListButton), false]);
    if (otherRerun) found.push(['QR 답을 넘겨 다시 받을 때 다른 확장도 그 QR을 한 번 더 돌려요', who.fromStack(otherRerun), false]);
    // 이름까지 찾은 것만 알림(숨김은 확장이나 테마 CSS 일 때만: 실리태번 자체 설정으로 숨긴 것은 빼려고)
    const named = [];
    for (const [saw, ask, needName] of found) {
        const w = await ask;
        if (needName && !who.isOther(w)) continue;
        named.push([saw, w]);
    }
    const key = named.map(([saw]) => saw).join('|');
    if (key === noticeKey) return;
    noticeKey = key;
    if (!named.length) { api.rest(null); return; }
    const first = named.find(([, w]) => w.kind === 'ext' || w.kind === 'theme')?.[1] || named[0][1];
    api.rest('notice', { saw: [...new Set(named.map(([saw]) => saw))].join(' / '), who: first, back: '책장은 그대로 돌아요. 그쪽을 끄고 새로고침하면 이 알림이 없어져요.' });
}

export function start(a) {
    api = a;
    const c = a.ctx();
    // 누름 보기는 먼저 단다: APP_READY 와 책장 준비(실리태번 QR 기다리기)까지 몇 초 걸려서, 그 뒤에 달면
    // 새로고침 직후 누름을 놓침(실제 확장에서 봄). 따로 깔린 책장 때문에 쉬면 onAreaClick 이 바로 돌아감
    document.addEventListener('click', onAreaClick, true);
    // 다른 확장이 다 올라온 뒤(APP_READY, 이미 지났으면 바로 불림)에 겹침을 보고 켠다
    c.eventSource.on(c.eventTypes.APP_READY, onReady);
}

async function onReady() {
    const c = api.ctx();
    c.eventSource.removeListener(c.eventTypes.APP_READY, onReady);
    if (otherShelf()) { resting = REST_INFO; api.rest('same', resting); return; }
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('../qr_shelf/style.css', import.meta.url).href, id: 'bqs-style' });
    document.head.append(link);
    shelf = await import('../qr_shelf/index.js');
    shelf.hideQrBarEarly();
    api.intercept(shelf.dropPendingFromPrompt);
    await shelf.init();
    (await import('../qr_shelf/run.js')).watchOtherRerun((stack) => { otherRerun = stack; lookAround().catch(() => {}); });
    // 다른 확장이 QR 함수를 늦게 감싸는 경우도 있어 조금 뒤 두 번 더 봄
    for (const ms of [0, 3000, 15000]) setTimeout(() => lookAround().catch(e => console.debug('[Breeze] QR 겹침 보기', e)), ms);
}

export function options(box, a) {
    api ??= a;
    if (resting) { box.innerHTML = `<small>${resting.saw}. ${resting.back}</small>`; return; }
    box.innerHTML = `<small>정리, 분류, QR 기록 같은 설정은 책장 위 톱니 버튼(설정)에 있어요.</small>
<div><button class="menu_button bqs-open"><i class="fa-solid fa-gear"></i> 책장 설정 열기</button></div>`;
    box.querySelector('.bqs-open').addEventListener('click', () => {
        if (!shelf?.openShelfSettings()) toastr.info('책장이 아직 준비되지 않았어요. 채팅을 연 뒤 다시 눌러 주세요.', 'QR 책장');
    });
}
