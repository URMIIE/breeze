// 답이 써지는 동안 누른 번역을 예약해 두었다가 답이 끝나면 한 번 돌리고, 켜 두면 새 AI 답에 저절로 그 예약을 건다(app.js 가 이벤트를 잇는다).
// 실리태번 모듈을 직접 불러오지 않는다: getContext 와 번역 · 다시 그리기 · 알림 함수를 넘겨받는다.

import { readSettings } from '../store/settings.js';
import { viewOf } from '../store/message.js';
import { isTypingMark } from './batch.js';

const BOOK_CHECK_MS = 500;   // 예약한 답이 끝났는지 보는 간격

// ── 새 답 자동 번역 ──
// 켜 두면 사용자가 버튼을 누르지 않아도 새 AI 답에 예약을 건다. 예약이 하는 일(끝나면 번역, 멈추거나 넘기면 풀기, 다시 누르면 풀기)은 그대로다.
// 스트리밍 답은 첫 글자가 올 때 예약하고, 스트리밍이 아닌 답과 /sendas 로 넣은 답은 받은 뒤 바로 번역한다.
// 걸리는 답의 종류만 고른다: 이어 쓰기 · 대신 쓰기 · 그리팅 · 다른 확장이 따로 만든 답은 종류가 달라 걸리지 않는다
const AUTO_TYPES = new Set(['normal', 'swipe', 'regenerate', 'command']);

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {{ find: (message: object) => any }} deps.queue 번역 일 줄(job/queue.js)
 * @param {(message: object) => any} deps.translate 그 답을 번역 줄에 세운다
 * @param {(id: number) => void} deps.paint 그 메시지의 버튼과 보기 방식을 다시 그린다
 * @param {(text: string) => void} deps.notice 알림
 */
export function createBooking({ context, queue, translate, paint, notice }) {
    let booked = null;   // 답이 써지는 동안 누른 번역: { message, swipe, timer }
    let noAuto = null;   // 새 답 자동 번역이 다시 걸지 않을 답: 사용자가 멈춘 답, 예약을 손으로 푼 답(다음 생성이 시작되면 지운다)

    const autoOn = () => readSettings(context().extensionSettings).bookNewReplies;

    /** 이 메시지에 지금 답이 써지는 중인가(스와이프로 새 답을 받는 중인 '...' 포함) */
    function writing(id, message) {
        if (isTypingMark(message)) return true;
        const p = context().streamingProcessor;
        return !!p && Number(p.messageId) === Number(id) && !p.isFinished && !p.isStopped;
    }

    function unbook() {
        if (!booked) return;
        clearInterval(booked.timer);
        const message = booked.message;
        booked = null;
        const id = context().chat?.indexOf(message) ?? -1;
        if (id >= 0) paint(id);
    }

    /** 예약한 답이 끝났는지 본다: 끝났으면 번역하고, 사용자가 멈춘 답이나 넘긴 스와이프면 예약만 푼다 */
    function checkBooked(mine) {
        const message = mine.message, now = context().chat?.indexOf(message) ?? -1;
        if (booked !== mine) return;
        if (now < 0 || (message.swipe_id ?? 0) !== mine.swipe) { unbook(); return; }
        if (writing(now, message)) return;
        const stopped = !!context().streamingProcessor?.isStopped;
        unbook();
        if (!stopped) translateOnce(message);
    }

    /**
     * 예약 · 자동 번역. 답을 받은 직후 다른 확장이 원문을 고쳐(편집 이벤트 없이, 예: 답에 든 숨은 표시를 지움) 번역이 '글이 바뀜'으로
     * 그만뒀으면 고친 글로 한 번만 다시 한다. 그대로 두면 그 답은 자동 번역이 빠진 채 남았다. 사용자 편집(edited)은 다시 하지 않는다
     */
    function translateOnce(message, again = true) {
        Promise.resolve(translate(message)).then((out) => {
            if (!again || out?.error?.reason !== 'text') return;
            if (!(context().chat || []).includes(message) || !autoTarget(message)) return;
            translateOnce(message, false);
        }).catch(() => { /* 번역 쪽이 알린다 */ });
    }

    /** 답이 끝나면 번역하도록 예약한다. quiet: 새 답 자동 번역이 건 예약(답마다 알림이 뜨지 않게) */
    function book(id, message, quiet = false) {
        unbook();
        const mine = booked = { message, swipe: message.swipe_id ?? 0, timer: 0 };
        mine.timer = setInterval(() => checkBooked(mine), BOOK_CHECK_MS);
        paint(id);
        if (!quiet) notice('답이 끝나면 바로 번역할게요. 한 번 더 누르면 취소돼요.');
    }

    /** 자동으로 번역할 만한 AI 답인가: 내 메시지 · 시스템 메시지가 아니고, 이미 번역했거나 번역 중 · 예약 중이 아니다 */
    function autoTarget(message) {
        if (!message || message.is_user || message.is_system) return false;
        return message !== noAuto && booked?.message !== message && !queue.find(message) && viewOf(message) === 'none';
    }

    /** 답의 글자가 왔다: 쓰이는 중인 그 답에 예약을 건다(글자마다 오는 이벤트라 이미 건 답은 바로 지나간다) */
    function onStreamToken() {
        const c = context(), p = c.streamingProcessor;
        if (!p || p.isStopped || p.isFinished || !AUTO_TYPES.has(p.type)) return;
        const id = Number(p.messageId), message = c.chat?.[id];
        // 이미 예약을 건 답이면 설정을 읽기 전에 지나간다(글자마다 오는 이벤트: 설정 읽기는 그 답의 첫 글자에서만)
        if (!message || booked?.message === message || !autoOn()) return;
        if (autoTarget(message)) book(id, message, true);
    }

    /** 답을 다 받았다: 예약 없이 들어온 답(스트리밍이 아닌 답, /sendas)을 번역한다. 멈춘 답도 이 이벤트가 와서 걸러낸다 */
    function onReplyReceived(id, type) {
        if (!AUTO_TYPES.has(type) || !autoOn()) return;
        const c = context(), at = Number(id), message = c.chat?.[at], p = c.streamingProcessor;
        if (p?.isStopped && Number(p.messageId) === at) return;
        if (!autoTarget(message) || writing(at, message)) return;
        translatePlaced(message);
    }

    /** 스트리밍이 아닌 새 답은 받기 이벤트 뒤에 스와이프 번호가 붙는다(script.js saveReply): 번호가 붙은 뒤 번역해야 '다른 스와이프'로 잘못 보지 않는다 */
    function translatePlaced(message, tries = 20) {
        if (message.swipe_id === undefined && tries > 0) { setTimeout(() => translatePlaced(message, tries - 1), 100); return; }
        if (autoTarget(message)) translateOnce(message);
    }

    return {
        writing, book, unbook, onStreamToken, onReplyReceived,
        /** 그 답에 예약이 걸려 있나 */
        has: message => booked?.message === message,
        /** 예약이 하나라도 있나 */
        any: () => Boolean(booked),
        /** 손으로 푼 예약: 그 답은 새 답 자동 번역이 다시 걸지 않는다 */
        release(message) { unbook(); noAuto = message; },
        /**
         * 답을 멈추면 예약한 번역도 푼다(멈추기는 isFinished 만 켜서 checkBooked 가 다 쓴 답으로 본다). 다른 확장이 자기 생성을 멈출 때는 생성 id 글이 딸려 온다: 그것은 무시.
         * 멈춘 답에도 실리태번은 다 받았다는 이벤트를 낸다(멈춤은 isStopped 를 켜지 않는다): 멈춘 그 답은 새 답 자동 번역이 걸지 않게 적어 둔다
         */
        onGenerationStopped(generation) {
            if (typeof generation === 'string' && generation) return;
            const p = context().streamingProcessor;
            if (p) noAuto = context().chat?.[Number(p.messageId)] ?? noAuto;
            unbook();
        },
        onGenerationStarted() { noAuto = null; },
    };
}
