// 다시 번역: 다시 번역 판에 줄 것을 만들고, 판을 열기 전에 열 수 있는지 본다.

import { openRedo as redoOf, undoRedo, undoState } from './redo.js';
import { refusalFilter } from './run.js';
import { fillSlot } from './earlier.js';
import { readRedoPrompt } from '../store/redo-prompts.js';
import { picturesOnly } from '../core/picture.js';
import { readSettings, connectionMark } from '../store/settings.js';
import { viewOf } from '../store/message.js';
import { spacedSender } from '../rules/spacer.js';
import { prefillSender } from '../send/prefill.js';
import { createPlace } from '../../lib/keep-place.js';

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {object} deps.layers 쓰는 곳 셋  @param {object} deps.queue 번역 줄  @param {object} deps.guards 붙잡기
 * @param {(text: string, kind?: string) => void} deps.notice 알림
 * @param {(text: string) => string | number} deps.hash 원문 해시(getStringHash)
 * @param {Function} deps.planFor 그 메시지의 번역 재료(job/translate-flow.js)
 * @param {() => object} deps.gathered 지금 설정과 쓰는 곳 셋으로 모은 재료
 * @param {Function} deps.saveSpeech 사람마다 이번 답의 마지막 대사를 적는다
 * @param {(message: object) => object[]} deps.spacersFor 띄어쓰기 대신 쓴 글자를 되돌리는 정규식
 * @param {(id: number, message?: object) => boolean} deps.redrawMessage  @param {() => void} deps.paintAll
 * @param {(message: object, options: object) => void} deps.openPanel 다시 번역 판을 연다(ui/panel/open.js openRedo)
 */
export function createRedoLink(deps) {
    const { context, layers, queue, guards, notice } = deps;
    let place = null;   // 읽던 자리 지키기(lib/keep-place.js). 처음 저장할 때 만든다

    /** 이번 말투를 그 사람의 말투로 적어 둔다(그 사람이 저장된 쓰는 곳에, 없으면 이 캐릭터의 채팅 전체에) */
    function saveTone(name, tone) {
        const person = layers.view().people.find(p => p.ko === name || (p.names || []).includes(name));
        if (!person) return;
        const { place, places, ...plain } = person;
        layers.savePerson({ ...plain, style: tone }, place === 'chat' ? 'chat' : 'card');
    }

    /** 다시 번역 판에 줄 것(ui/panel/open.js 의 api.redo 꼴) */
    async function redoFor(message) {
        await layers.ready();
        const c = context(), settings = deps.gathered().settings;
        // 받은 번역으로 그 답을 통째로 다시 그리면 높이가 바뀌어 읽던 자리를 놓쳤다(사용자 2026-12-12 '재번역 받을 땐 읽던 자리로, 맨 위 말고'):
        // 그리기 전에 화면 맨 위 문단을 적어 두고 그린 뒤 그 문단으로 돌린다(늦게 커지는 상태창 틀도 잠깐 따라 맞춘다)
        const save = async target => {
            const chat = document.getElementById('chat');
            place ??= chat ? createPlace(chat) : null;
            const from = place?.capture();
            deps.redrawMessage(c.chat.indexOf(target), target);
            deps.paintAll();
            if (from) place.restore(from);
            await c.saveChat();
        };
        const redo = redoOf(message, {
            prepare: deps.planFor, save, saveTone, onSpeech: deps.saveSpeech, hash: deps.hash,
            substitute: text => context().substituteParams(text),
            // 적어 둔 다시 번역 프롬프트(store/redo-prompts.js). 비었으면 평소 번역 프롬프트로 보낸다. 앞 대화 자리는 비운다
            redoPrompt: () => context().substituteParams(fillSlot(readRedoPrompt(layers.view()).text)),
            // 번역 버튼의 보내기와 같은 차례: 프리필 → 띄어쓰기 대신 쓴 글자 바꾸기 → 거절 가리기(job/run.js translateMessage)
            send: refusalFilter(spacedSender(prefillSender(c, settings), deps.spacersFor(message))),
            stallRetries: settings.stallRetries,
            connection: () => connectionMark(readSettings(context().extensionSettings)) + '|' + layers.mark(),
        });
        return {
            data: redo.data, onWho: redo.onWho,
            go: choice => queue.add(redo.job(choice, guards.capture(message, { sameText: picturesOnly })), message),
            undoState: () => undoState(message),
            undo: async () => { if (undoRedo(message)) await save(message); },
        };
    }

    function openRedo(message, picked = []) {
        if (queue.find(message)) { notice('번역하는 중에는 재번역할 수 없어요.'); return; }
        if (viewOf(message) === 'none') { notice('재번역할 번역이 없어요. 먼저 번역해 주세요.'); return; }
        deps.openPanel(message, { picked });
    }

    return { redoFor, openRedo };
}
