// 번역 수정 화면(translator/ui/message/show.js)과 메시지 고치는 칸(lib/edit-place.js)을 열고 닫을 때 읽던 자리를 지킨다.
// 까닭: 여는 동안 본문을 가려 채팅 높이가 줄고, 저장하면 본문이 새로 그려지며 카드 화면 프레임(iframe)은 그 뒤에 늦게 커진다.
//
// createPlace(chat) → { capture, showTop, restore, fit, stop }
//   capture(el?) → place   지금 자리를 적는다. el 은 고치려는 문단(없으면 화면 맨 위에 보이는 문단)
//   showTop(host, bar)     수정 화면의 버튼 줄(bar)이 안 보이면 host 의 윗부분을 채팅 맨 위로
//   restore(place)         적어 둔 자리로 돌리고, 잠깐 동안 메시지 높이가 바뀔 때마다 다시 맞춘다
//   fit()                  지금 한 번 다시 맞춘다
//   stop()                 다시 맞추기를 그만둔다

import { proseIn, ownText, wrapLoose } from './prose.js';

const HOLD_MS = 4000;   // 늦게 그려지는 카드를 기다리는 한도(안 잰 값)
const GESTURES = ['wheel', 'touchmove', 'pointerdown', 'keydown'];   // 스크롤바를 잡는 것은 pointerdown 으로 온다
const LISTEN = { capture: true, passive: true };

const bodyIn = mes => mes.querySelector('.mes_text');
const isDrawn = el => el.isConnected && el.getClientRects().length > 0;

/** 화면 맨 위에 보이는 문단. 카드만 보이면 그 메시지 */
function topVisible(chat) {
    const frame = chat.getBoundingClientRect();
    let first = null;
    for (const mes of chat.querySelectorAll(':scope > .mes')) {
        const box = mes.getBoundingClientRect();
        if (box.bottom <= frame.top + 1) continue;
        if (box.top >= frame.bottom) break;
        first ??= mes;
        const body = bodyIn(mes);
        const el = body && proseIn(body).find(each => isDrawn(each) && each.getBoundingClientRect().bottom > frame.top + 1);
        if (el && el.getBoundingClientRect().top < frame.bottom) return el;
    }
    return first;
}

/** 다시 그린 본문에서 그 문단의 번호. 문단 수가 달라졌으면 앞뒤에서 글이 그대로인 문단들을 세어 옮긴다 */
function movedIndex(before, after, index) {
    if (before.length === after.length) return index;
    const most = Math.min(before.length, after.length);
    let head = 0, tail = 0;
    while (head < most && before[head] === after[head]) head++;
    while (tail < most - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
    if (index < head) return index;
    const moved = index >= before.length - tail ? index + after.length - before.length : index;
    return Math.max(0, Math.min(after.length - 1, moved));
}

/** 본문의 문단 번호와 글을 적는다(본문이 번역문 그대로일 때 불러야 다시 그린 글과 견줄 수 있다) */
function note(place) {
    if (!place.el.isConnected) return;
    const els = place.body ? proseIn(place.body) : [], index = els.indexOf(place.el);
    if (index < 0) return;
    place.index = index;
    place.texts = els.map(ownText);
}

/** 적어 둔 문단이 새로 그려져 없어졌으면 번호로 다시 찾는다 */
function findAgain(place) {
    if (place.el.isConnected || place.index < 0) return;
    // 문단 요소 없이 글자로만 든 이야기는 감싸야 문단 번호가 전과 같다
    if (place.loose) wrapLoose(place.body);
    const els = proseIn(place.body);
    if (!els.length) return;
    const texts = els.map(ownText);
    place.index = movedIndex(place.texts, texts, place.index);
    place.texts = texts;
    place.el = els[place.index];
}

/** 자리를 맞출 요소와 그 요소가 있어야 할 높이. 메시지가 화면에서 없어졌으면 null */
function targetOf(place) {
    if (!place.mes.isConnected) return null;
    findAgain(place);
    return isDrawn(place.el) ? { el: place.el, top: place.top } : { el: place.mes, top: place.mesTop };
}

export function createPlace(chat) {
    let run = null;   // 다시 맞추는 중: { target, sizes, timer }
    const topOf = el => el.getBoundingClientRect().top - chat.getBoundingClientRect().top;

    function stop() {
        if (!run) return;
        run.sizes.disconnect();
        clearTimeout(run.timer);
        for (const type of GESTURES) window.removeEventListener(type, stop, LISTEN);
        run = null;
    }

    function fit() {
        if (!run) return;
        const target = run.target();
        if (!target) { stop(); return; }
        const moved = topOf(target.el) - target.top;
        if (Math.abs(moved) > 0.5) chat.scrollTop += moved;
    }

    function hold(target) {
        stop();
        run = { target, sizes: new ResizeObserver(fit), timer: setTimeout(stop, HOLD_MS) };
        for (const type of GESTURES) window.addEventListener(type, stop, LISTEN);
        // 휴대폰 키보드가 내려가면 채팅 칸의 높이도 바뀐다
        run.sizes.observe(chat);
        for (const mes of chat.querySelectorAll(':scope > .mes')) run.sizes.observe(mes);
        fit();
    }

    return {
        capture(picked) {
            const el = picked ?? topVisible(chat), mes = el?.closest('.mes');
            if (!mes) return null;
            const place = { el, mes, body: bodyIn(mes), top: topOf(el), mesTop: topOf(mes), index: -1, texts: [], loose: el.matches('span.btr-view-para') };
            note(place);
            return place;
        },
        showTop(host, bar) {
            stop();
            const frame = chat.getBoundingClientRect();
            if (host.getBoundingClientRect().top >= frame.top && bar.getBoundingClientRect().bottom <= frame.bottom) return;
            hold(() => (host.isConnected ? { el: host, top: 0 } : null));
        },
        restore(place) {
            note(place);
            hold(() => targetOf(place));
        },
        fit,
        stop,
    };
}
