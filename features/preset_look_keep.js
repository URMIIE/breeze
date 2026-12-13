// 메시지별 정규식 유지: 답마다 그 답을 만든 프리셋의 정규식으로 그림.
// 화면에서는 더해서, 답이 만들어질 때 켜져 있던 정규식(전역 · 캐릭터 · 프리셋 전부)의 켜짐 · 꺼짐을 기억해 그대로 그림.
// 보낼 때는 지금 정규식을 따름(나중에 켠 토큰 줄이기 정규식이 예전 답에도 먹어야 해서).
// 프리셋마다 고유한 정규식(HUD · 상태창 그리기, 오래된 답 줄여 보내기)이 있는데, 채팅 중간에 프리셋을 바꾸면
// 예전 프리셋으로 만든 답이 태그 글자 그대로 보이고 줄이지 않은 채 AI에게 간다.
// → 메시지마다 그 답을 만든 프리셋을 적어 두고(extra.regex_preset), 지금 프리셋과 다르면
//   그 메시지에만 지금 프리셋 정규식 대신 만든 프리셋 정규식을 쓴다(화면 · 보내기 둘 다).
// 기록이 없는 예전 답은 프리셋 고유 정규식이 맞는지로 추측하고, 못 찾으면 가까운 답의 프리셋을 따른다.
// 화면 · 보내기 정규식을 바꾸는 데는 실리태번 regex/engine.js 의 setRegexScriptsProvider(본체에 넣은 연결 지점)가 필요하다.
// 연결 지점이 없는 실리태번에서도 새 답에 만든 프리셋을 적고, 번역기가 그 메시지의 카드 블록을 알아보는 데(scriptsFor)는 쓴다.
// 이 파일은 켜기(start) · 설정(options)만, 나머지는 preset_look_keep/ 아래(common 바탕 · guess 예전 답 추측 · scripts 정규식 목록 바꾸기 ·
// foreign-blocks 다른 프리셋 블록 · loose-chunks 덩어리 그리기 · looks 꾸밈 기록 · pair-looks 짝 꾸밈 · record 새 답 기록).
import { chat, eventSource, event_types } from '../../../../../script.js';
import { MessageFormatter, formatting_stage, hook_order } from '../../../../message-formatter.js';
import * as engine from '../../../regex/engine.js';
import { loadPresetRegex, onPresetRegexLoaded } from '../lib/preset-regex.js';
import { PRESET_REGEX_KEEP } from '../lib/shared-keys.js';
import { setFeatureOptions } from './preset_look_keep/common.js';
import { resetSignIndex, resetGuesses, resetUsed, originOf, claim } from './preset_look_keep/guess.js';
import { foreignTags, renderCache, resetMetaIndex } from './preset_look_keep/foreign-blocks.js';
import { looseCache } from './preset_look_keep/loose-chunks.js';
import { LOOKS_KEY } from './preset_look_keep/looks.js';
import { provider, setFormattingId, watchJump, resetFocus, displayScriptsFor, ON_KEY, SETS_KEY, setCache, messageForList, drawWith } from './preset_look_keep/scripts.js';
import { notePreset, presetAt, record, markSwipeStart } from './preset_look_keep/record.js';
import { pairLooks, pairAfterClick, resetPairSig } from './preset_look_keep/pair-looks.js';
import { listReachesScreen } from './preset_look_keep/self-check.js';
import { findServingHooks, skipWhereListDiffers, redrawDiffering } from './preset_look_keep/hook-skip.js';

let already = false, started = false;
// 다른 곳에서 같은 기능이 먼저 돌고 있으면(같은 이름표 Symbol.for('preset-regex-keep')) 그쪽에 맡김. 번역 확장이 이 이름표로 scriptsFor 를 찾아 씀
// 프리셋 정규식 목록이 바뀌면 그 목록으로 만든 기억을 모두 버린다
function clearPresetCaches() { resetSignIndex(); resetMetaIndex(); renderCache.clear(); looseCache.clear(); resetGuesses(); }

// 켤 때 스스로 시험(preset_look_keep/self-check.js). 그리기에 끼어드는 다른 확장은 APP_READY 신호를 받을 때 자리를 잡는 일이 많다.
// 실리태번은 그 신호를 받는 쪽을 하나씩 기다리며 부르고, 다 부른 뒤에야 '지난 신호'로 적는다(eventSource.autoFireLastArgs).
// 그 사이에 보면 breeze 보다 늦게 불러온 확장은 아직 고리를 안 달았다(맨 끝에 등록해도 그 뒤에 등록한 쪽이 더 뒤) → 적힌 뒤에 한 번 본다
const appReadyPassed = () => eventSource.autoFireLastArgs?.has?.(event_types.APP_READY) === true;
function afterAppReady(fn, tries = 0) {
    if (appReadyPassed() || tries >= 120) return fn();   // 적는 곳이 없는 실리태번이면 30초 뒤에
    setTimeout(() => afterAppReady(fn, tries + 1), 250);
}
// 걸리면(preset_look_keep/hook-skip.js): 내주는 쪽을 찾아, 다른 프리셋으로 그릴 메시지에서만 그 쪽 고리를 건너뛰고 그런 메시지를 다시 그린다.
//   고리 목록을 읽을 자리가 없는 옛 서버 플러그인이거나 내주는 쪽을 못 찾으면 예전처럼 알리기만 한다.
async function selfCheck(api) {
    const c = api.ctx();
    if (listReachesScreen(c) !== false) return;
    const found = await findServingHooks(c).catch((e) => { console.warn('[Breeze] 메시지 모양 내주는 쪽 찾기', e); return null; });
    if (!found) {
        api.rest('notice', {
            saw: '그쪽이 저장해 둔 메시지 모양을 대신 보여 줘서, 옛 메시지가 지금 프리셋 모양으로 보일 수 있어요',
            who: { kind: 'unknown' },
            back: found === undefined ? '서버 플러그인을 업데이트하면 breeze가 그런 메시지만 다시 그려요. 그쪽의 메시지 모양 저장 기능을 꺼도 돼요.' : '그쪽의 메시지 모양 저장 기능을 끄거나, 그쪽을 끄고 새로고침하면 이 알림이 없어져요.',
        });
        return;
    }
    skipWhereListDiffers(found.fns);
    const n = redrawDiffering(c);
    api.rest('notice', {
        saw: `그쪽이 글만 보고 저장해 둔 메시지 모양을 대신 보여 줘요. 다른 프리셋으로 그릴 메시지만 breeze가 다시 그려요${n ? `(지금 화면 ${n}개)` : ''}`,
        who: found.who,
        back: '그대로 두어도 돼요. 나머지 메시지는 그쪽의 빠른 그리기를 그대로 써요.',
    });
}

export function start(api) {
    setFeatureOptions(() => api.options());
    if (started) return;
    started = true;
    loadPresetRegex();
    onPresetRegexLoaded(clearPresetCaches);
    already = !!globalThis[Symbol.for(PRESET_REGEX_KEEP)];
    if (already) api.rest('same', { saw: '같은 일을 그쪽이 먼저 하고 있었어요', who: { kind: 'unknown' }, back: '그쪽을 끄고 새로고침하면 breeze가 맡아요.' });
    if (!already && typeof engine.setRegexScriptsProvider !== 'function') {
        // 본체 정규식에 끼어들 자리는 서버 플러그인이 넣어 줌: 없으면 답마다 프리셋을 적어 두기만 하고 다시 그리지는 못함
        api.rest('server', { saw: '서버 플러그인이 없었어요', short: '서버 플러그인을 설치하면 예전 답을 다시 그려요' });
    }
    if (!already) {
        if (typeof engine.setRegexScriptsProvider === 'function') {
            engine.setRegexScriptsProvider(provider);
            MessageFormatter.addHook((mes, ctx) => {
                setFormattingId(ctx.messageId ?? null);
                return mes;
            }, { stage: formatting_stage.BEFORE_REGEX, order: hook_order.LATEST });
            MessageFormatter.addHook((mes) => {
                setFormattingId(null);
                return mes;
            }, { stage: formatting_stage.AFTER_REGEX, order: hook_order.EARLIEST });
            afterAppReady(() => selfCheck(api).catch((e) => console.warn('[Breeze] 메시지별 정규식 유지 스스로 시험', e)));
        }
        eventSource.on(event_types.MESSAGE_RECEIVED, record);
        eventSource.on(event_types.MESSAGE_SENT, (id) => record(id));
        // 새 스와이프는 앞 스와이프의 extra(그 프리셋 기록)를 그대로 물려받아, 답이 다 올 때까지
        // 앞 프리셋 정규식으로 그려졌다(새 답이 앞 프리셋 정규식으로 태그 글자 그대로 보임). 생성 시작 때 메시지 기록만 지금 프리셋으로.
        // swipe_info 는 아직 앞 스와이프 자리일 수 있어 건드리지 않음 — 끝나면 MESSAGE_RECEIVED 가 둘 다 적고, 취소하면 원래대로 돌아옴.
        eventSource.on(event_types.GENERATION_STARTED, (type, _opts, dryRun) => {
            if (dryRun) return;
            markSwipeStart(type);
            // 보내기 직전에 지금 프리셋을 적고 짝 꾸밈 확인
            notePreset();
            if (type !== 'quiet') pairLooks();
        });
        eventSource.on(event_types.CHAT_CHANGED, () => { resetGuesses(); resetUsed(); setCache.clear(); notePreset(); resetFocus(); });
        watchJump();
        // 다른 스와이프를 보고 있을 때 붙은 답은 ‘답 받음’ 신호가 없어 기록이 비었음 — 넘겨 볼 때 그 답의 생성 시각으로 채움
        eventSource.on(event_types.MESSAGE_SWIPED, (id) => {
            resetUsed();   // 보이는 스와이프가 바뀌면 그 답의 기록도 바뀜
            const m = chat[Number(id)];
            const info = m?.swipe_info?.[m?.swipe_id ?? 0];
            if (!m || m.is_user || m.is_system || !info || info.extra?.regex_preset || !String(m.mes ?? '').trim()) return;
            const name = presetAt(info.gen_started ?? m.gen_started);
            if (!name) return;
            record(Number(id));
        });
        // 토글을 누른 뒤(실리태번이 목록을 다시 그린 다음) · 보내기 직전에 짝 꾸밈 확인
        document.addEventListener('click', (e) => { if (e.target?.closest?.('.prompt-manager-toggle-action')) pairAfterClick(); }, true);
        notePreset();
        eventSource.on(event_types.OAI_PRESET_CHANGED_AFTER, () => { notePreset(); resetPairSig(); clearPresetCaches(); });
    }

    if (!already) globalThis[Symbol.for(PRESET_REGEX_KEEP)] = { originOf, claim, provider, scriptsFor: displayScriptsFor, foreignTags, messageForList, drawWith, rebuild: () => { clearPresetCaches(); resetUsed(); } };
}

// 설정: 이 채팅의 예전 답을 지금 정규식으로 다시 그리기(기억해 둔 켜짐 · 그린 꾸밈 기록을 지움). 프리셋 기록은 남김
export function options(box, api) {
    box.innerHTML = '<label class="checkbox_label"><input type="checkbox" data-k="pairLooks"><span>프롬프트 토글을 켜고 끄면, 그 토글과 짝인 정규식도 같이 켜고 끄기</span></label>'
        + '<label class="checkbox_label"><input type="checkbox" data-k="stripForeign"><span>AI에게 보낼 때, 예전 프리셋의 상태창은 빼고 보내기</span></label>'
        + '<div class="etk-flex"><div class="menu_button etk-plk-redraw"><i class="fa-solid fa-rotate"></i>지금 정규식으로 다시 그리기</div><small>지금 연 채팅의 메시지를 전부 지금 켜진 정규식으로 그려요.</small></div>';
    for (const cb of box.querySelectorAll('[data-k]')) {
        const o = api.options();
        cb.checked = o[cb.dataset.k] !== false;
        cb.addEventListener('change', () => { o[cb.dataset.k] = cb.checked; api.save(); });
    }
    box.querySelector('.etk-plk-redraw').addEventListener('click', async () => {
        const c = api.ctx();
        if (!c.chat?.length || (c.characterId === undefined && !c.groupId)) return toastr.info('먼저 채팅을 열어 주세요.', 'breeze');
        const ok = await c.callGenericPopup('지금 연 채팅의 메시지를 전부 지금 켜진 정규식으로 다시 그릴까요? 메시지마다 기억해 둔 정규식 켜짐 기록이 지워져요.', c.POPUP_TYPE.CONFIRM, '', { okButton: '다시 그리기', cancelButton: '취소' });
        if (ok !== c.POPUP_RESULT.AFFIRMATIVE) return;
        for (const m of c.chat) {
            for (const ex of [m?.extra, ...(m?.swipe_info || []).map(x => x?.extra)]) if (ex) { delete ex[ON_KEY]; delete ex[LOOKS_KEY]; }
        }
        delete c.chatMetadata[SETS_KEY];
        setCache.clear();
        await c.saveChat();
        await c.reloadCurrentChat();
        toastr.success('지금 정규식으로 다시 그렸어요.', 'breeze');
    });
}
