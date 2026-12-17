// QR 책장: 입력창 위 손잡이로 여는 QR 책장 창 + 책장에서 돌린 QR 답을 모아 두는 QR 기록(본체는 ../qr_shelf/index.js).
// 저장 자리는 예전부터 쓰던 그대로: extension_settings.qrShelf, chat_metadata.qrShelfArchive · qrShelfTarget, 메시지 extra.qrShelf.
// 이벤트 · 슬래시 명령 감싸기를 실리태번에 달아서 새로고침 없이 끌 수 없다(stop 없음 → breeze 가 '새로고침해야 꺼져요').
// 따로 깔린 QR 책장(같은 뿌리의 확장)이 이미 올라와 있으면 쉰다: 둘 다 돌면 같은 id 의 책장이 두 개 생기고 QR 답 표시를 두 번 붙인다.
import { overlapFor } from '../lib/overlap.js';
let api = null, shelf = null, resting = null;

// 같은 뿌리의 책장 확장은 올라오면서 manifest 의 generate_interceptor 함수를 전역에 둔다
const OTHER_SHELVES = ['qrShelfInterceptor', 'qrShelfPlusInterceptor'];
const REST_INFO = Object.freeze({
    saw: '따로 설치한 QR 책장 확장이 켜져 있어요.',
    who: { kind: 'unknown' },
    back: '그 확장을 끄고 새로고침하면 다시 작동해요.',
});
const otherShelf = () => OTHER_SHELVES.some(k => typeof globalThis[k] === 'function');

export function start(a) {
    api = a;
    const c = a.ctx();
    // 다른 확장이 다 올라온 뒤(APP_READY, 이미 지났으면 바로 불림)에 겹침을 보고 켠다
    c.eventSource.on(c.eventTypes.APP_READY, onReady);
}

async function onReady() {
    const c = api.ctx();
    c.eventSource.removeListener(c.eventTypes.APP_READY, onReady);
    // 같은 뿌리 책장을 '확장 나중에 켜기'로 미뤄 두면 앱 준비 때는 아직 없어 둘 다 돌았음(책장 두 개). 이 기능은 새로고침 없이 못 끄므로,
    // 미룬 확장 중에 책장(manifest 의 generate_interceptor 가 그 이름)이 있을 때만 그것이 켜질 때까지 기다렸다 정함
    await overlapFor(api).waitFor(m => OTHER_SHELVES.includes(m.generate_interceptor));
    if (otherShelf()) { resting = REST_INFO; api.rest('same', resting); return; }
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('../qr_shelf/style.css', import.meta.url).href, id: 'bqs-style' });
    document.head.append(link);
    shelf = await import('../qr_shelf/index.js');
    shelf.hideQrBarEarly();
    api.intercept(shelf.dropPendingFromPrompt);
    await shelf.init();
}

export function options(box, a) {
    api ??= a;
    if (resting) { box.innerHTML = `<small>${a.restText(resting)}</small>`; return; }
    box.innerHTML = `<small>정리, 분류, QR 기록 같은 설정은 책장 위 톱니 버튼(설정)에 있어요.</small>
<div><button class="menu_button bqs-open"><i class="fa-solid fa-gear"></i> 책장 설정 열기</button></div>`;
    box.querySelector('.bqs-open').addEventListener('click', () => {
        if (!shelf?.openShelfSettings()) toastr.info('책장이 아직 준비되지 않았어요. 채팅을 연 뒤 다시 눌러 주세요.', 'QR 책장');
    });
}
