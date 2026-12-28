// 메시지 본문에 보기 방식(view.js)과 번역 수정 화면(edit.js)을 잇는다.
// 보기 방식에 줄 자료(문단 짝)를 메시지의 짝 기록에서 만들고, 수정 화면이 돌려준 저장 형식을 메시지에 붙인다.
// 다시 그리는 것은 바뀐 메시지에만, 부르는 쪽(app.js)이 실리태번 이벤트를 받아 메시지마다 한 번 부른다.
//
// mountShow(api) 의 api
//   context()                 실리태번 getContext
//   view()                    보기 설정 { main, when }
//   hold(message) → RegExp[]  번역에 보내지 않는 글의 규칙(짝 기록이 이 규칙으로 문단을 나눴다)
//   scripts(id) → object[]    그 메시지에 걸리는 화면용 정규식(실리태번 정규식 형식: findRegex, replaceString, placement …)
//   clean(html) → string      글자 꾸밈 태그만 남긴 HTML
//   guards                    job/guard.js createGuards 의 것(저장 전에 메시지와 스와이프가 그대로인지 본다)
//   busy(message) → boolean   번역하는 중인 메시지인가(고치지 못하게)
//   blocksOf(id)              그 메시지의 코드 블록에 입혀 둔 번역들 { texts: { src, tr }[], fix(고친 것) → 고친 수 }. 없으면 null(screen/live.js shownBlocks)
//   redraw(id)                메시지를 다시 그린다(코드 블록 안의 번역만 고쳤을 때)
//   onRedo(message, picked)   다시 번역 패널 열기. picked = 골라 둘 번역 문단 번호들
//   onErase?(message)         번역을 비워 저장해 지울 때, 지우기 전에(그 답의 번역 기억을 지우게)
//   onSaved(id)               번역을 고쳐 저장하거나 지운 뒤(버튼 모양을 다시 그리게)

import { mount as mountView } from './view.js';
import { mount as mountEdit } from './edit.js';
import { mount as mountLive } from './live.js';
import { placeLines } from './block-places.js';
import { createPlace } from '../../../lib/keep-place.js';
import { copyText } from '../../../lib/copy-text.js';
import { withoutMarks } from '../../../lib/translation-text.js';
import { applyOrigSize, applyOrigLook } from './prefs.js';
import { onClosed } from '../../job/closed.js';
import { match, mark, guess, cutSource, wholeRows, editParagraphs } from '../../store/pairs.js';
import { viewOf, translationOf, attach, detach } from '../../store/message.js';
import { shownText, screenRule } from '../../core/shown.js';
import { toast as notice, messageBody } from '../dom.js';

const USER_INPUT = 1, AI_OUTPUT = 2;   // 실리태번 정규식의 placement 값

/** 실리태번 정규식 목록 → 화면 글자를 바꾸거나 지우는 규칙(core/shown.js). 프롬프트에만 쓰는 것, 꺼진 것, 이 글 종류에 안 걸리는 것은 뺀다 */
function screenRules(scripts, isUser) {
    const placed = isUser ? USER_INPUT : AI_OUTPUT;
    return (scripts || [])
        .filter(s => s && !s.disabled && !s.promptOnly && (s.placement || []).includes(placed))
        .map(s => screenRule(s.findRegex, s.replaceString))
        .filter(Boolean);
}

/** 수정 화면의 전체 복사 */
async function copyWhole(text) {
    if (!text) notice('복사할 번역이 없어요.');
    else if (await copyText(withoutMarks(text))) notice('원문과 번역문을 복사했어요.', 'success');
    else notice('복사하지 못했어요.', 'error');
}

/** 고친 번역을 버릴지 묻는다 @returns {Promise<boolean>} 버리기로 했으면 true */
async function askDiscard(c) {
    const html = '<h3>고친 것을 버릴까요?</h3>저장하지 않고 닫으면 고친 번역이 사라져요.';
    const ok = await c.callGenericPopup(html, c.POPUP_TYPE.CONFIRM, '', { okButton: '버리기', cancelButton: '계속 고치기' });
    return Boolean(ok);
}

export function mountShow(api) {
    const chat = document.getElementById('chat');
    applyOrigSize();
    applyOrigLook();
    const place = createPlace(chat);
    let editing = null;   // 열린 수정 화면: { id, body, host, handle, from }. from 은 열기 전에 읽던 자리

    const rulesFor = (id, message) => screenRules(api.scripts(id), Boolean(message.is_user));
    const sourceOf = message => { const c = api.context(); return c.substituteParams(message.mes, c.name1, message.name); };

    /** 보기 방식에 줄 자료. 번역이 없거나, 원문으로 바꿔 보는 중이거나, 짝 기록이 이 글과 안 맞으면 null */
    function dataFor(id, message) {
        if (!message || viewOf(message) !== 'shown') return null;
        const source = sourceOf(message), translation = message.extra.display_text;
        const hold = api.hold(message), saved = message.extra.llmt_pairs;
        const found = match(saved, source, translation, hold) ?? (saved ? null : guess(source, translation, hold));
        if (!found) return null;
        const rules = rulesFor(id, message), shown = part => shownText(part.body, rules);
        return { key: `${mark(source)}|${mark(translation)}`, source: found.source.map(shown), translation: found.translation.map(shown), map: found.map };
    }

    const messageOf = body => { const id = Number(body.closest('.mes')?.getAttribute('mesid')); return { id, message: api.context().chat?.[id] }; };

    const view = mountView(chat, {
        view: api.view, clean: api.clean,
        busy: body => editing?.body === body,
        onEdit: hit => { const { id } = messageOf(hit.body); openEdit(id, hit.at, hit.el); },
        onRedo: hit => { const { message } = messageOf(hit.body); if (message) api.onRedo(message, [hit.at]); },
        render: (body, side) => rendered(body, side),
    });

    /**
     * 그 메시지를 원문('src')이나 번역문('tr')으로 실리태번이 그리는 그대로 그린 몸통(화면에 붙이지 않는다).
     * HTML 칸의 글 조각을 맞출 때 쓴다. 그림 · 스크립트가 돌지 않게 빈 문서에 그린다
     */
    function rendered(body, side) {
        const { id, message } = messageOf(body), c = api.context();
        const text = side === 'src' ? message?.mes : translationOf(message);
        if (typeof text !== 'string' || typeof c.messageFormatting !== 'function') return null;
        const html = c.messageFormatting(text, message.name, Boolean(message.is_system), Boolean(message.is_user), id);
        return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
    }

    /** 받는 중 미리 보기를 그려도 되는 본문: 원문이 보이는 메시지이고, 글을 고치는 칸이 열려 있지 않을 때 */
    function liveBody(id) {
        const message = api.context().chat?.[id], body = messageBody(id);
        if (!message || !body || viewOf(message) === 'shown' || editing?.body === body) return null;
        return body.closest('.mes').querySelector('.edit_textarea') ? null : body;
    }
    const live = mountLive({
        bodyOf: liveBody, clean: api.clean, keepSource: () => api.view().main === 'src', attach: (el, text, align) => view.preview(el, text, align), alignOf: el => getComputedStyle(el).textAlign,
        shown: (text, id) => { const message = api.context().chat?.[id]; return message ? shownText(text, rulesFor(id, message)) : ''; },
    });
    onClosed(live.handle);

    function paint(id) {
        const body = messageBody(id);
        if (body) view.paint(body, dataFor(id, api.context().chat?.[id]));
    }

    /** repaint: 닫은 뒤 보기 방식을 다시 그린다. 실리태번 수정으로 넘어갈 때는 그리지 않는다(곧 본문이 비워져 수정 칸만 남는데,
     *  그 빈 본문을 그린 것으로 적어 두면 수정을 끝낸 뒤 다시 그릴 때 이미 그린 것으로 보고 건너뛰었다).
     *  back: 열기 전에 읽던 자리로 돌아간다. 실리태번 수정이나 다른 수정 화면이 이어서 열릴 때는 그쪽이 자리를 정한다 */
    function closeEdit({ repaint = true, back = true } = {}) {
        place.stop();
        if (!editing) return;
        const { id, body, host, handle, from } = editing;
        editing = null;
        handle.close();
        host.remove();
        body.hidden = false;
        if (back && from && body.isConnected) place.restore(from);
        if (repaint) paint(id);
    }

    /**
     * 수정 화면을 닫아도 되나: 고친 것이 없으면 바로 true, 있으면 버릴지 묻는다.
     * 사람이 눌러서 닫히는 길(취소, 재번역, 다른 수정 열기, 실리태번 연필, 번역 지우기)에서 부른다.
     * 스와이프, 메시지 삭제, 채팅 바꾸기처럼 본문이 이미 바뀐 뒤에 닫히는 길은 묻지 않는다
     */
    const mayLeave = async () => !editing?.handle.dirty() || askDiscard(api.context());

    /** 고친 번역을 붙인다. 열어 둔 사이 메시지나 스와이프가 바뀌었으면 붙이지 않는다 */
    async function save(id, guard, shape, blocks) {
        if (!guard.valid()) { notice('그사이 메시지가 바뀌어서 저장하지 못했어요.', 'warning'); closeEdit(); return; }
        // 코드 블록 안의 번역은 메시지가 아니라 상태창 번역 기록에 적는다: 아래에서 메시지를 다시 그릴 때 고친 번역이 입혀지게 먼저 적는다
        const fixed = blocks?.fix(shape.blocks ?? {});
        if (shape.same) {
            closeEdit();
            if (fixed) api.redraw(id);
            return;
        }
        const c = api.context(), message = guard.target();
        const before = translationOf(message);
        // 원문 칸을 고쳤으면 메시지 원문을 바꾼다. 번역은 아래 MESSAGE_UPDATED 를 받은 app.js 가 문단 짝으로 지킨다
        if (shape.source != null) {
            message.mes = shape.source;
            if (Array.isArray(message.swipes)) message.swipes[message.swipe_id ?? 0] = shape.source;
        }
        // 한꺼번에 보기에서 문단을 지운 것은 짝 기록도 맞춰 왔다: 새 원문의 해시를 붙여 원문이 바뀐 것으로 보지 않게 한다(ui/message/edit.js dropShape)
        const hash = shape.rehash && shape.source != null && api.hash ? String(api.hash(sourceOf(message))) : shape.hash;
        if (shape.erase) { await api.onErase?.(message); detach(message); } else attach(message, { text: shape.text, pairs: shape.pairs, hash });
        if (!shape.erase) api.onEdited?.(message, { pairs: shape.pairs, before, after: shape.text })?.catch?.(error => console.warn('[번역] 고친 번역을 기억에 적지 못했어요', error));
        closeEdit();
        c.updateMessageBlock(id, message);
        place.fit();   // 본문이 아직 번역문 그대로일 때 고치던 문단을 다시 찾는다
        api.onSaved(id);
        c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED, id);   // 카드 상태창(iframe)을 그리는 쪽이 다시 그리게
        await c.saveChat();
    }

    /** 번역문에서 그 번역 문단이 시작하는 자리(수정 화면이 그 문단부터 보이게) */
    function offsetOf(message, at) {
        if (!(at >= 0)) return undefined;
        const found = match(message.extra?.llmt_pairs, sourceOf(message), translationOf(message), api.hold(message));
        return found?.translation[at]?.start;
    }

    /** 코드 블록 안의 글이 어느 문단 뒤에 오는지 적는다(수정 화면이 메시지에 나온 순서대로 놓게). 본문이 그려져 있을 때 부른다 */
    function placed(texts, body, rows) {
        if (!texts?.length || !rows) return texts;
        const after = placeLines(body, texts, rows.map(row => ({ text: row.tr?.body, src: row.src?.body })));
        return texts.map(({ src, tr }, i) => ({ src, tr, after: after[i] }));
    }

    async function openEdit(id, at = -1, el = null) {
        const message = api.context().chat?.[id], body = messageBody(id);
        if (!message || !body) return;
        // 실리태번 메시지 수정 칸은 본문(.mes_text) 안에 들어간다: 본문을 가리면 그 칸도 가려진다
        if (body.querySelector('.edit_textarea')) { notice('메시지 수정을 먼저 끝내 주세요.'); return; }
        if (api.busy(message)) { notice('번역하는 중에는 고칠 수 없어요.'); return; }
        if (viewOf(message) === 'none') { notice('고칠 번역이 없어요. 먼저 번역해 주세요.'); return; }
        // 열려 있는 수정 화면(이 메시지 것이든 다른 메시지 것이든)에 고친 것이 있으면 닫기 전에 묻는다
        if (!(await mayLeave())) return;
        if (!body.isConnected || api.context().chat?.[id] !== message) return;
        // 같은 메시지의 수정 화면이 열려 있으면 본문이 가려져 있어, 처음 열 때 적은 자리를 그대로 쓴다
        const from = editing?.body === body ? editing.from : place.capture(el);
        const blocks = api.blocksOf(id);   // 본문을 가리고 보기 방식을 떼기 전에 읽는다
        // 매크로({{user}} 등)가 든 원문은 창에 풀린 글로 보여서, 고쳐 쓰면 매크로가 이름으로 굳는다: 그때는 번역문 한 칸으로 두고 원문은 건드리지 않는다
        const rows = message.mes === sourceOf(message) ? wholeRows(message.extra?.llmt_pairs, sourceOf(message), translationOf(message), api.hold(message)) : null;
        const blockTexts = placed(blocks?.texts, body, rows);
        closeEdit({ back: false });
        const guard = api.guards.capture(message);
        const host = Object.assign(document.createElement('div'), { className: 'btr-edit-host' });
        // 본문을 가리고 그 자리에 여는 칸이라, 다른 스타일이 이 칸을 숨기면 메시지가 빈 것처럼 보인다
        host.style.setProperty('display', 'block', 'important');
        view.paint(body, null);
        view.flush();
        body.hidden = true;
        body.after(host);
        const handle = mountEdit(host, {
            translation: translationOf(message), source: sourceOf(message), rules: rulesFor(id, message),
            kept: { pairs: message.extra.llmt_pairs ?? null, hash: message.extra.original_text_hash },
            offset: offsetOf(message, at),
            onRedo: async () => {
                if (!(await mayLeave())) return;
                closeEdit();
                api.onRedo(message, []);
            },
            wholeRows: () => rows,   // 문단 줄(원문과 번역을 같이 고치고 지움)
            editParagraphs: change => (message.mes === sourceOf(message) ? editParagraphs(message.extra?.llmt_pairs, sourceOf(message), translationOf(message), change, api.hold(message)) : null),
            cutSource: text => (message.mes === sourceOf(message) ? cutSource(message.extra?.llmt_pairs, sourceOf(message), translationOf(message), text, api.hold(message)) : null),
            blocks: blockTexts,
            onCopy: copyWhole,
            onCancel: async () => {
                if (await mayLeave()) closeEdit();
            },
            onSave: shape => save(id, guard, shape, blocks),
        });
        editing = { id, body, host, handle, from };
        place.showTop(host, host.querySelector('.btr-edit-bar'));
    }

    // 번역 수정이 열린 메시지에서 실리태번 메시지 수정(연필)을 누르면 번역 수정을 먼저 닫는다(취소와 같다).
    // 실리태번은 본문(.mes_text)을 비우고 그 안에 수정 칸을 넣는데, 번역 수정이 본문을 가려 둔 채라 수정 칸이 보이지 않았다.
    // 잡는 단계에서 받아 실리태번의 처리보다 먼저 닫는다
    // 고친 것이 있으면 실리태번의 처리를 막고 먼저 묻는다. 버리기로 하면 닫고 연필을 다시 누른다
    chat.addEventListener('click', event => {
        const pencil = editing ? event.target.closest?.('.mes_edit') : null;
        if (!pencil || Number(pencil.closest('.mes')?.getAttribute('mesid')) !== editing.id) return;
        if (!editing.handle.dirty()) {
            closeEdit({ repaint: false, back: false });
            return;
        }
        event.stopPropagation();
        event.preventDefault();
        mayLeave().then(ok => {
            if (!ok) return;
            closeEdit({ repaint: false, back: false });
            pencil.click();
        }).catch(error => console.warn('[번역] 수정 화면을 닫을지 묻지 못했어요', error));
    }, true);

    return {
        /** 그 메시지의 보기 방식을 다시 그린다 */
        paint,
        /** 그 메시지의 보기 방식을 지금 그린다(다음 화면 그리기를 기다리지 않는다: 실리태번이 본문을 막 다시 그린 뒤 그 모습이 한 번도 보이지 않게) */
        paintNow(id) { paint(id); view.flush(); },
        /** paint 로 맡긴 메시지들을 지금 한꺼번에 그린다 */
        flush: () => view.flush(),
        /**
         * 번역이 막 붙은 메시지가 원문 그대로 그려져 있을 때: 원문 먼저 보기면 다시 그리지 않고 그 본문에 붙인다(view.js paintDrawn).
         * @returns {boolean} 붙였나(false 면 부르는 쪽이 평소처럼 다시 그린다)
         */
        keepDrawn(id) {
            const body = messageBody(id), data = dataFor(id, api.context().chat?.[id]);
            return Boolean(body && data && !editing && view.paintDrawn(body, data));
        },
        paintAll() { for (const mes of chat.querySelectorAll(':scope > .mes')) paint(Number(mes.getAttribute('mesid'))); },
        /** 보기 설정이 바뀌었을 때 */
        refresh: () => view.refresh(),
        /** 메시지의 수정 버튼 */
        edit: id => openEdit(id),
        /** 번역 수정 창이 열린 메시지 번호(없으면 -1) */
        editingId: () => editing?.id ?? -1,
        closeEdit,
        /** 고친 것이 있는 수정 화면이면 버릴지 묻는다(없으면 바로 true). 닫지는 않는다 */
        mayLeave,
    };
}
