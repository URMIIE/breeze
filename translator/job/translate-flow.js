// 번역 버튼과 채팅 전부 번역이 같이 부르는 번역: 재료 모으기, 지금 채팅 붙잡기, 줄에 세우기, 번역 이어 받기, 다른 채팅에서 받은 답 붙이기, 문단 번역 기억 고치기.

import { translateMessage, prepare, rowOf } from './run.js';
import { stopError } from './queue.js';
import { forget, offerPrior, rememberEdited } from './engine.js';
import { gatherNow } from './sources.js';
import { chatName, pinChat, createReturn, keepAnswer, keptAnswer, forgetKept, awayLog } from './away.js';
import { createResume } from './resume.js';
import { holdKnown, holdLeaving } from '../send/held.js';
import { picturesOnly } from '../core/picture.js';
import { readSettings } from '../store/settings.js';
import { priorFor } from '../store/edited.js';
import { spacerRules } from '../rules/spacer.js';
import { modelOf } from '../send/profile.js';
import { saveHeard } from '../store/speech.js';

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {object} deps.layers 쓰는 곳 셋(store/layers.js)  @param {object} deps.memory 번역 기억
 * @param {object} deps.queue 번역 줄(job/queue.js)  @param {object} deps.guards 붙잡기(job/guard.js)
 * @param {object} deps.later 다른 채팅에 있는 동안 받은 답 목록(store/later.js)
 * @param {object} deps.rules 메시지마다의 뺄 글 규칙(rules/message-rules.js)
 * @param {object} deps.booking 답이 써지는 중의 예약(job/reply-booking.js)
 * @param {(text: string) => string | number} deps.hash 원문 해시(getStringHash)
 * @param {() => object[]} deps.regexScripts 지금 켜진 화면용 정규식 목록
 * @param {() => object | null} deps.screen 상태창 번역(켜지 못했으면 null)
 * @param {() => object} deps.batch 채팅 전부 번역(job/batch-link.js)
 * @param {(id: number, message: object) => boolean} deps.writing 그 답이 아직 써지는 중인가
 * @param {Function} deps.drawPlaced 번역이 막 붙은 답을 그린다(job/redraw.js)
 * @param {(message: object) => void} deps.noteShown 붙은 번역의 원문을 적는다(job/message-updates.js)
 * @param {(id: number, message?: object) => boolean} deps.redrawMessage 그 메시지를 다시 그린다
 * @param {(id: number) => void} deps.signalCached 요청 없이 붙였다는 번역 끝 이벤트(api.js)
 */
export function createTranslateFlow(deps) {
    const { context, layers, memory, queue, guards, later, hash } = deps;
    const { scriptsFor, skipRulesFor, skipRulesIn, spacersFor, sourceOf } = deps.rules;

    /** 지금 설정과 쓰는 곳 셋으로 모은 재료(쓰는 곳 셋을 다 읽은 뒤에 부른다) */
    function gathered() {
        const c = context();
        return gatherNow(c, layers, readSettings(c.extensionSettings));
    }

    /** 그 메시지의 번역 재료(요청 수 어림, 다시 번역). picked: 여러 답에 같이 쓸 gathered() 의 값(안 주면 새로 모은다) */
    function planFor(message, picked = gathered()) {
        return prepare({ context: context(), settings: picked.settings, message, picked, memory, holdFor: skipRulesFor });
    }

    /**
     * 지금 채팅의 정보를 붙잡아 둔다(job/away.js): 다른 채팅에 가 있는 동안 시작하는 번역은 이것으로 재료를 만든다.
     * 답마다의 화면용 정규식 목록은 번역할 답들(messages)의 것만 붙잡고, 앞 대화로 실리는 다른 답에는 지금 켜진 목록을 쓴다.
     * 쓰는 곳 셋의 사람 · 이름 · 규칙(picked)은 다 읽은 뒤에 붙잡는다: 그 전에 채팅이 바뀌었으면 비어 있고, 그 번역은 시작하지 못한다.
     */
    function pinOpenChat(messages) {
        const c = context(), all = deps.regexScripts();
        const scripts = new Map(messages.map(m => [m, scriptsFor(c.chat?.indexOf(m) ?? -1)]));
        const pin = { home: chatName(c), key: guards.key(), context: pinChat(c), picked: null };
        pin.holdFor = (message, mes) => skipRulesIn(pin.context, scripts.get(message) ?? all, message, mes);
        pin.spacersFor = message => spacerRules(scripts.get(message) ?? all);
        layers.ready().then(() => { if (chatName(context()) === pin.home) pin.picked = gathered(); });
        return pin;
    }

    /**
     * 다 받았는데 그 채팅이 열려 있지 않은 답을 적어 둔다. 그새 그 채팅으로 돌아와 있으면 그 번역 일이 끝난 뒤 바로 붙는다(job/progress-display.js onQueue).
     * 받은 번역 그대로(out)도 기억 저장소에 둔다(job/away.js keepAnswer): 확인에 걸린 문단은 문단 기억에 안 들어가서, 문단 기억만으로는 그 답을 못 붙인다
     */
    const noteAwayFor = pin => (guard, plan, out) => {
        const row = rowOf(guard, plan);
        later.add(pin.home, row);
        awayLog(`적어 둠 #${row.index}(${out ? '받은 번역 같이' : '붙인 뒤 채팅이 바뀜'})`);
        if (out) keepAnswer(memory, row, out).catch(error => console.warn('[번역] 받은 번역을 적어 두지 못했어요', error));
    };

    /**
     * 번역 버튼과 채팅 전부 번역이 같이 부르는 번역: 줄에 세운다. 다른 채팅으로 가도 그만두지 않는다.
     * @param {object} message  @param {object} [pin] 그 답의 채팅을 붙잡아 둔 것(채팅 전부 번역이 시작할 때 붙잡은 것). 안 주면 지금 채팅을 붙잡는다
     * @returns {Promise<{ result?, error? }>}
     */
    function translate(message, pin = pinOpenChat([message])) {
        // 창을 떠나는 중(번역 이어 받기로 받던 답을 서버에 맡긴 뒤)에는 새로 보내지 않는다: 채팅 전부 번역이 다음 답으로 넘어가지 않게
        if (holdLeaving()) return Promise.resolve({ error: stopError('창을 떠나는 중이에요.') });
        const guard = guards.capture(message, { sameText: picturesOnly, home: { key: pin.key, index: pin.context.chat.indexOf(message) } });
        const held = serverResumeFor(message, pin);
        const job = {
            guard,
            holds: item => guard.holds(item),
            run: (signal, notify) => translateMessage({
                context: context(), guard, signal, notify, hash, layers, memory, extrasFor: deps.screen()?.extrasFor,
                holdFor: skipRulesWithPrior(message, guard), spacersFor, pinned: pin, keep: noteAwayFor(pin),
                writing: target => deps.writing(context().chat?.indexOf(target) ?? -1, target), onNames: saveNames, onSpeech: saveSpeech, redraw: deps.drawPlaced, held,
            }).catch(error => {
                // 다른 채팅에 가 있는 동안 끝나지 못한 번역은 '열면 붙일 답'으로 적히지 않는다: 왜 끝났는지 남긴다
                if (guard.away?.()) awayLog(`못 적음 #${guard.note().index}: ${error?.reason || error?.stall || ''} ${String(error?.message ?? error).slice(0, 60)}`);
                throw error;
            }),
        };
        return queue.add(job, message);
    }

    // ── 번역 이어 받기(설정 '번역 이어 받기', send/held.js) ──

    const serverResumeOn = () => readSettings(context().extensionSettings).holdOnServer;

    /**
     * 이 번역에 줄 이어 받기 정보: 켜 두었고 서버 플러그인에 그 기능이 있을 때만(아니면 null, 지금과 같은 요청).
     * 새로고침 전에 보낸 요청에 다시 붙을 답이면 그 일을 같이 넘긴다(job/resume.js)
     */
    function serverResumeFor(message, pin) {
        const again = resumer.take(message);
        if (!again && !(serverResumeOn() && holdKnown() === true)) return null;
        return { chat: pin.home, batch: Boolean(deps.batch().running()), resume: again };
    }

    /** 새로고침 뒤 다시 붙기. 채팅 전부 번역 중이었으면 적어 둔 셈으로 이어 간다 */
    const resumer = createResume({
        context, on: serverResumeOn, ready: () => layers.ready(),
        busy: message => Boolean(queue.find(message)) || deps.booking.has(message),
        translate: message => translate(message),
        startBatch: saved => { const batch = deps.batch(); if (batch.restore(saved)) batch.start({ from: saved.from }); },
    });

    /**
     * 번역에서 처음 나온 이름 표기를 그 사람의 한글 표기로 적는다. 표기가 이미 적힌 사람은 건드리지 않는다(사용자가 적은 것이 이긴다).
     * 쓰는 곳 어디에도 없는 사람(카드 · 페르소나 이름만으로 넣은 사람)은 이 캐릭터의 사람으로 새로 적는다:
     * 안 적으면 이 답의 번역 기억은 그 표기로 적혔는데 다음에는 표기가 비어 있어, 그 사람이 걸린 문단이 전부 다시 나간다.
     */
    function saveNames(names) {
        try { fillNames(names); } catch (error) { console.warn('[번역] 이름 표기를 적어 두지 못했어요', error); }
    }

    function fillNames(names) {
        // 사람 목록은 한 번만 읽는다: 줄마다 다른 사람(id 가 겹치지 않는다: job/engine.js report.names)이라 앞 줄에서 적은 것이 뒤 줄의 판단을 바꾸지 않는다
        const people = layers.view().people;
        for (const { id, ko, names: sourceNames } of names) {
            const person = people.find(p => p.id === id);
            if (person?.ko) continue;
            if (!person) { if (sourceNames?.length) layers.savePerson({ id, names: [...sourceNames], ko, gender: '', style: '', to: [] }, 'card'); continue; }
            const { place, places, ...plain } = person;
            layers.savePerson({ ...plain, ko }, place);
        }
    }

    /** 사람 목록에 없던 화자를 이 캐릭터의 사람으로 만들고, 사람마다 이번 답의 마지막 대사를 이 채팅에 적는다(store/speech.js: 말투를 적어 둔 사람은 건너뛴다) */
    function saveSpeech(speech) {
        try { saveHeard(layers, speech); } catch (error) { console.warn('[번역] 말투를 적어 두지 못했어요', error); }
    }

    /**
     * 원문을 고친 답이면, 붙어 있던 번역에서 글이 그대로인 문단의 번역을 엔진에 맡긴 뒤의 뺄 글 규칙 함수(store/edited.js, job/engine.js offerPrior).
     * 그 문단은 다시 보내지 않는다. 고친 답이 아니면 skipRulesFor 그대로다.
     */
    function skipRulesWithPrior(message, guard) {
        const prior = priorFor(message, sourceOf(message), skipRulesFor(message));
        if (!prior) return skipRulesFor;
        return (other, mes) => (other === guard.target() ? offerPrior(skipRulesFor(other, mes), prior) : skipRulesFor(other, mes));
    }

    /** 채팅 전부 번역을 시작하기 전 화면에 보일 프롬프트와 모델 이름 */
    function usingNow() {
        const c = context(), picked = gathered(), last = [...(c.chat || [])].reverse().find(m => m && !m.is_user && !m.is_system);
        const plan = last ? planFor(last, picked) : null;
        return { prompt: plan?.promptTitle ?? '', model: modelOf(c, picked.settings) };
    }

    /** 번역을 지울 때 그 답의 문단 번역 기억도 지운다(지운 뒤 번역을 누르면 요청 없이 같은 번역이 다시 붙지 않게) */
    async function forgetMemory(message) {
        await layers.ready();
        const plan = planFor(message);
        if (plan) await forget(plan);
    }

    /** 번역을 손으로 고쳐 저장했을 때 바뀐 문단을 문단 번역 기억에 적는다 */
    async function rememberEdit(message, { pairs, before, after }) {
        await layers.ready();
        const plan = planFor(message);
        if (plan) await rememberEdited(plan, pairs, before, after);
    }

    /** 다른 채팅에 있는 동안 받은 번역을 붙인 뒤: 그 답을 다시 그리고, 요청 없이 붙였다고 알린다(api.js 의 번역 끝 이벤트와 같은 형식) */
    function onReturned(id, message) {
        deps.noteShown(message);
        deps.redrawMessage(id, message);
        deps.signalCached(id);
    }

    /** 지금 채팅에 적어 둔 답(다른 채팅에 있는 동안 받은 번역)을 번역 기억에서 붙인다. 요청을 보내지 않는다(job/away.js) */
    const attachReturned = createReturn({
        context, later, ready: () => layers.ready(), planFor, hash,
        kept: row => keptAnswer(memory, row), forgetKept: rows => forgetKept(memory, rows),
        busy: message => Boolean(queue.find(message)) || deps.booking.has(message),
        onAttached: onReturned,
    });

    return { gathered, planFor, pinOpenChat, translate, serverResumeOn, resumer, saveSpeech, usingNow, forgetMemory, rememberEdit, attachReturned };
}
