// 새 번역기에서 상태창 번역(정규식 카드와 상태창의 글 번역, 한글 글꼴)을 켠다. 시작하는 곳(app.js)이 한 번 부른다.
// 엔진은 옆의 screen/live.js 그대로다. 여기는 그 엔진에 새 구조의 손을 넘겨준다:
//   보내기 send/profile.js(최대 출력 토큰은 실어 보내는 줄의 길이로 정해진다), 저장 store/status.js(새 파일), 사람 · 이름 store/layers.js.
// 흐름: 메시지 번역을 시작할 때 그 메시지의 아직 번역 없는 상태창 글을 모아 본문 요청에 같이 실어 보낸다(extrasFor: 답 하나에 요청 한 번).
//       상태창이 화면에서 본문 위에 있으면 요청에도 본문 앞에, 아니면 본문 뒤에 싣는다(답은 요청 차례로 온다).
//       상태창 글은 답이 흘러오는 대로 입히고, 번호가 어긋난 답이면 받는 중에 입힌 것을 되돌려 메시지를 다시 그린다. 저장은 답이 끝난 뒤 한 번.
//       정규식이 본문 조각을 화면 프레임(iframe 등)에 옮겨 그린 줄도 그 조각의 번역을 받는 대로 입힌다(본문 문단이 아니라 받는 중 미리 보기가 못 그린다).
//       같이 보낸 답 뒤에는 따로 묻지 않는다.
//       같이 보내지 못한 메시지(본문이 전부 번역 기억에서 붙은 답 등)만 번역이 끝난 뒤 화면이 다 그려지기를 기다려 번역이 없는 줄을 한 번에 묻는다.
//       그 밖에 메시지가 다시 그려질 때는 저장된 번역만 입힌다(요청 없음). 번역이 보이는 메시지에만 입힌다:
//       원문으로 바꿔 보는 중이거나 번역을 지운 메시지는 다시 그려진 그대로 둔다.

import * as live from './live.js';
import { sentencesIn, changedBlocks } from './lines.js';
import { hiddenFields } from './strings.js';
import { markUnanswered, shared } from './bridge.js';
import { redoLines } from './redo.js';
import { createFonts } from './font.js';
import { viewOf } from '../store/message.js';
import { open as openStatus, saver, statusFile, oldStatusFile, placer } from '../store/status.js';
import { readSettings } from '../store/settings.js';
import { gatherNow, castOf } from '../job/sources.js';
import { characterKey } from '../rules/hold.js';
import { keptKeys, scriptKey } from '../rules/kept.js';
import { blocksOf } from './kept.js';
import { profileSender } from '../send/profile.js';
import { prefillSender } from '../send/prefill.js';
import { screenWork, useFonts } from '../api.js';
import { messageBody, regexEngine, watchSubtree, watchIn, dropGone } from '../ui/dom.js';
import { OURS as VIEW_PARTS } from '../ui/message/paragraphs.js';
import { isSwapNode } from '../ui/message/view.js';
import { fillRaw } from '../core/fill-raw.js';
import { useDrawnText } from '../../lib/translation-text.js';
import { pause } from '../../lib/util.js';

const BUSY = 'btr-screen-busy';
// 번역기가 메시지에 단 칸들: 보기 방식의 칸과 번역 수정 화면. 수정 화면은 본문 칸 옆에 놓여, 빼지 않으면 화면 스크립트가 붙인 칸으로 보고 그 안의 원문에까지 번역을 입혔다
const OURS = `${VIEW_PARTS}, .btr-edit-host`;
const generating = () => document.body?.dataset?.generating === 'true';

/** 숨긴 자료 칸 안인가: 숨긴 요소 가운데 다른 요소 없이 글만 든 것은 화면 스크립트가 읽는 자료라 바꾸면 안 된다(숨겨 둔 팝업 · 탭 화면은 요소가 들어 있어 번역한다) */
export function inHiddenData(el) {
    for (let e = el; e && e.nodeType === 1 && e.tagName !== 'BODY'; e = e.parentElement) {
        const hidden = e.hasAttribute('hidden') || /display\s*:\s*none/i.test(e.getAttribute('style') || '');
        if (hidden) return !e.firstElementChild;
    }
    return false;
}

let ownParts = null;   // 실리태번이 메시지 틀에서 본문 칸 옆에 두는 칸들의 첫 클래스
/**
 * 본문 칸 옆(같은 부모 안)에 화면 스크립트가 붙인 칸들. 실리태번 메시지 틀(#message_template)에 있는 칸과 번역기가 단 칸은 뺀다.
 * 틀을 못 찾으면 어느 것이 붙인 칸인지 알 수 없어 빈 목록이다
 */
export function drawnBeside(body) {
    const home = body?.parentElement;
    if (!home) return [];
    ownParts ??= ownPartNames(body.ownerDocument);
    return ownParts ? [...home.children].filter(el => el !== body && isDrawnPart(el)) : [];
}

function ownPartNames(doc) {
    const home = doc.querySelector('#message_template .mes_text')?.parentElement;
    return home ? new Set([...home.children].map(el => el.classList[0]).filter(Boolean)) : null;
}

const isDrawnPart = el => !ownParts.has(el.classList[0]) && !el.classList.contains(BUSY) && !el.matches(OURS) && !/^(?:SCRIPT|STYLE)$/.test(el.tagName);

/** 이 바뀜이 본문 칸 옆에 붙인 칸의 것인가(칸이 새로 붙었거나 칸 안이 다시 그려졌다) */
function inDrawnBeside(record, el) {
    const home = el.closest('.mes[mesid]')?.querySelector('.mes_text')?.parentElement;
    ownParts ??= ownPartNames(el.ownerDocument);
    if (!home || !ownParts) return false;
    if (el === home) return [...record.addedNodes].some(n => n.nodeType === 1 && isDrawnPart(n));
    let part = el;
    while (part && part.parentElement !== home) part = part.parentElement;
    return Boolean(part) && isDrawnPart(part);
}

/** 정규식 글('/식/깃발' 또는 식만) → 견줄 식 */
function regexOf(find) {
    const hit = find.trim().match(/^\/([\s\S]+)\/([a-z]*)$/i);
    return new RegExp(hit ? hit[1] : find, hit ? hit[2].replace(/[gy]/g, '') : '');
}

/**
 * 이 메시지의 iframe 이 다 그려질 때까지 기다린다: 불러오기가 끝나고, 스크립트가 글을 채운 뒤 잠깐 그대로일 때.
 * 아직 iframe 으로 바뀌지 않은 코드 칸(html 문서)이 화면에 보이면 계속 기다린다(바뀐 뒤 숨겨 둔 코드 칸은 세지 않는다). iframe 을 그리지 않는 메시지는 1.5초 뒤 끝낸다.
 */
async function waitForFrames(id, timeout = 8000) {
    const start = Date.now();
    let last = null, since = 0;
    while (Date.now() - start < timeout) {
        const text = messageBody(id), frames = text ? [...text.querySelectorAll('iframe')] : [];
        const pendingCode = !!text && [...text.querySelectorAll('pre')].some(p => p.getClientRects().length > 0 && /html>|<head>|<body/.test(p.textContent || ''));
        const loaded = frame => { try { return frame.contentDocument?.readyState === 'complete' && !!frame.contentDocument.body; } catch { return true; } };
        if (frames.length && !pendingCode && frames.every(loaded)) {
            const sig = frames.map(f => { try { return (f.contentDocument.body.innerText || '').length; } catch { return 0; } }).join(',');
            if (sig !== last) { last = sig; since = Date.now(); } else if (Date.now() - since >= 400) return true;
        } else if (!frames.length && !pendingCode && Date.now() - start > 1500) return false;
        await pause(200);
    }
    return false;
}

/** user/files 의 파일을 읽고 쓰는 손(저장하는 손을 넘겨받지 못했을 때만 쓴다) */
function fileStatus(context) {
    const load = async name => { const res = await fetch(`/user/files/${encodeURIComponent(name)}`, { cache: 'no-store' }); return res.ok ? res.json() : null; };
    const save = async (name, data) => {
        const bytes = new TextEncoder().encode(JSON.stringify(data));
        let text = '';
        for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const res = await fetch('/api/files/upload', { method: 'POST', headers: context().getRequestHeaders(), body: JSON.stringify({ name, data: btoa(text) }) });
        if (!res.ok) throw new Error(`파일을 저장하지 못했어요 (${res.status})`);
    };
    // 새 파일이 아직 없으면 옛 번역기의 기록 파일을 읽어 처음 값으로 삼는다(그 파일에는 쓰지 않는다)
    return async key => {
        const name = statusFile(key);
        const rec = openStatus(await load(name).catch(() => null) ?? await load(oldStatusFile(key)).catch(() => null));
        const keep = saver(rec, data => save(name, data));
        return { rec, save: keep.soon, flush: keep.flush };
    };
}

/**
 * live.js 에 넘길 손(host)을 만든다. 화면에 닿는 것은 넘겨받는다(브라우저 없이 시험하려고).
 * 엔진은 상태창 번역 목록(ui/panel/open.js)과 같은 기록(store/status.js)을 그대로 쓴다: 한쪽에서 고치거나 지운 것이 다른 쪽에 바로 보인다.
 * @param {object} o
 * @param {() => object} o.context 실리태번 getContext
 * @param {object} [o.layers] store/layers.js createLayers 의 것(없으면 캐릭터 · 페르소나만 사람으로 넣는다)
 * @param {(key: string) => Promise<{ rec: object, save: () => void }>} o.status 그 캐릭터의 상태창 번역 저장을 여는 손(store/hands.js 의 status 형식)
 * @param {(id: number) => Element | null} o.textOf 메시지의 본문 칸  @param {() => boolean} o.busy 답이 써지는 중인가
 * @param {(id: number) => () => void} o.progress 요청이 나가 있는 동안의 표시(끝내는 함수를 돌려준다)
 * @param {(id: number) => { name: string, text: string }[]} [o.regexesOf] 그 메시지에 걸린 정규식(원문이 있던 곳을 적으려고)
 * @param {(context: object, settings: object) => Function} [o.sender] 보내기 함수를 만드는 것(시험에서 바꿔 끼운다)
 */
export function createHost({ context, layers, status, textOf: text, busy, progress, regexesOf = () => [], fieldsOf = () => [], sender = profileSender }) {
    const opened = new Map();   // 파일 이름 → { rec, save, place(원문 → 있던 곳) }
    const key = () => characterKey(context()) || 'none';
    const openRecord = shared(status);   // 설정 패널(ui/panel/open.js)과 같은 기록을 쓴다

    /** 지금 쓰는 곳 셋의 연결 · 사람 · 이름. always: 요청에 늘 넣을 사람 id(캐릭터 · 페르소나) */
    function picked() {
        const c = context(), base = readSettings(c.extensionSettings);
        if (layers) return gatherNow(c, layers, base);
        const people = castOf(c).map(p => ({ id: p.name, names: [p.name] }));
        return { settings: base, people, always: people.map(p => p.id), names: [] };
    }
    /**
     * 상태창 요청에 실을 사람 · 이름: 본문 번역과 같은 재료(job/sources.js gatherNow)를 그대로.
     * outputTokens 0: 줄을 나누지 않고 한 번에 보낸다. 요청에 싣는 최대 출력 토큰은 보내기가 실린 줄의 길이로 정한다(send/room.js)
     */
    const sourcesOf = ({ people, always, names }) => ({ people, always: always ?? [], names: names ?? [], outputTokens: 0 });

    // 메시지 글이 그대로면 줄들을 다시 만들지 않는다(화면을 입힐 때마다 불린다). 채팅을 옮겨 다녀도 끝없이 쌓이지 않게 최근 것만
    const sentenceMemo = new Map(), SENTENCE_MEMO_MAX = 40;
    function sentencesOf(id) {
        const message = context().chat?.[id];
        const texts = [message?.mes, message?.extra?.display_text].filter(t => typeof t === 'string' && t);
        if (!texts.length) return null;
        const key = texts.join('\u0000');
        if (!sentenceMemo.has(key)) {
            sentenceMemo.set(key, sentencesIn(texts));
            if (sentenceMemo.size > SENTENCE_MEMO_MAX) sentenceMemo.delete(sentenceMemo.keys().next().value);
        }
        return sentenceMemo.get(key);
    }

    const host = {
        textOf: text, busy, sentencesOf,
        besideOf: id => drawnBeside(text(id)),
        /** 그 메시지의 숨은 자료 블록에서 뽑은 글(strings.js hiddenFields) */
        fieldsOf,
        // 숨겨 둔 화면(잠금을 풀어야 보이는 목록 등)은 건너뛰지 않는다: 본문 번역 요청 하나에 같이 실어야 드러날 때 원문이 안 남는다. 숨긴 자료 칸은 inHiddenData 가 막는다
        // 보기 방식이 눌러서 띄운 칸(OURS)의 글은 상태창 글이 아니다
        skip: el => el.isContentEditable || el.classList?.contains(BUSY) || el.matches?.(OURS) || inHiddenData(el),
        /** 상태창 조각에 둘 글: 원문 먼저 보기면 'src'(번역은 기록해 두고 누르면 뜬다), 아니면 'tr' */
        // 원문 먼저 보기에서 코드 블록 안의 글을 원문으로 고른 때만 원문 쪽(보기 설정의 html: 'src')
        side: () => { const view = layers?.view().settings.view; return view?.main === 'src' && view?.html === 'src' ? 'src' : 'tr'; },
        /** 지금 채팅의 캐릭터와 사용자 이름(채팅 밖 창에서 이름만 맞은 것은 입히지 않는다) */
        names: () => { const c = context(); return new Set([c.name1, c.name2].filter(Boolean)); },
        recordName: () => statusFile(key()),
        /** 지금 캐릭터의 저장을 연다(설정 패널과 같은 기록) */
        async open(name) {
            const handle = await openRecord(key());
            const entry = { rec: handle.rec, save: handle.save, place: () => undefined };
            opened.set(name, entry);
            return entry;
        },
        /** 그 기록에서 지금 요청을 보낸 메시지로 원문이 있던 곳을 찾는다(모르면 undefined) */
        placeOf: (name, text) => opened.get(name)?.place(text),
        /** 화면에 나온 줄의 원문이 저장에 비어 있으면 채운다. 채운 것이 있을 때만, 모아서 한 번에 저장한다 */
        fillSource(name, line) {
            const entry = opened.get(name);
            if (entry?.rec.fillSource(line)) entry.save();
        },
        /** 엔진이 지금 캐릭터의 기록을 읽어 갔는가 */
        loaded: () => opened.has(statusFile(key())),
        engine() {
            const c = context(), got = picked(), send = sender(c, got.settings), sources = sourcesOf(got);
            return {
                // 답이 온 요청에서 빠진 글은 못 받은 글로 적어, 번역할 때마다 같은 글을 다시 묻지 않게 한다
                async send(prompt, o) {
                    const name = statusFile(key()), records = opened.get(name)?.rec;   // 보내기 전에 잡는다: 답을 기다리는 사이 캐릭터를 바꾸면 못 받은 글이 새 캐릭터 기록에 적힌다
                    const raw = await send(prompt, o);
                    if (records) markUnanswered(records, prompt, raw, 0, Infinity, text => host.placeOf(name, text));
                    return raw;
                },
                sources: () => sources,
            };
        },
        /** 고른 줄을 다시 번역받을 때 쓸 것: 저장, 보내는 함수(빠진 글을 못 받은 글로 적지 않는 맨 것), 사람 · 이름 */
        async again() {
            const c = context(), got = picked(), { rec, save } = await openRecord(key());
            return { rec, save, send: sender(c, got.settings), sources: sourcesOf(got) };
        },
        /** 번역문에 원문으로 남은 자료 블록의 줄을 지금 캐릭터의 기록으로 채우는 함수(번역문 복사) */
        async filler() {
            const { rec } = await openRecord(key()), pairs = rec.pairs();
            return text => fillRaw(text, pairs);
        },
        progress(id) {
            const c = context(), message = c.chat?.[id], entry = opened.get(statusFile(key()));
            if (entry && message) entry.place = placer({ chat: c.getCurrentChatId?.(), mes: id, message: message.mes, regexes: regexesOf(id), character: message.name });
            return progress(id);
        },
    };
    return host;
}

/** 요청이 나가 있는 동안 메시지 본문 위에 둔 줄들 { id, el }. 메시지가 다시 그려져 떨어지면 #chat 감시(startScreen)가 putBusy 로 다시 붙인다 */
const busyLines = new Set();
function putBusy() {
    for (const { id, el } of busyLines) { const host = messageBody(id); if (host && !el.isConnected) host.prepend(el); }
}
/** 요청이 나가 있는 동안 그 메시지 본문 위에 두는 한 줄 */
function showBusy(id) {
    const el = Object.assign(document.createElement('div'), { className: BUSY, textContent: '상태창을 번역하고 있어요' });
    el.style.cssText = 'opacity:.65;font-size:.85em;margin-bottom:.4em';
    const line = { id, el };
    busyLines.add(line);
    putBusy();
    return () => { busyLines.delete(line); el.remove(); };
}

/**
 * 늦게 불러와지는 iframe 과, 눌러야 뜨는 화면처럼 나중에 바뀌는 글: 그때 저장된 번역을 다시 입힌다(later(id, false)).
 * @returns {(id: number) => void} 그 메시지의 iframe 들에 감시를 붙이는 함수(한 iframe · 문서에 한 번만)
 */
function frameWatcher(later) {
    const hooked = new WeakSet(), watched = new WeakSet();
    return function watchFrames(id) {
        for (const frame of messageBody(id)?.querySelectorAll('iframe') ?? []) {
            if (!hooked.has(frame)) { hooked.add(frame); frame.addEventListener('load', () => later(id, false)); }
            let doc = null;
            try { doc = frame.contentDocument; } catch { /* 다른 출처 */ }
            if (!doc?.body || watched.has(doc)) continue;
            watched.add(doc);
            let queued = false;
            // 글 조각의 글자만 바뀐 것(characterData)은 넘긴다: 그 문서는 엔진(live.js paint)의 감시가 같이 지켜보다 바로 다시 입힌다.
            // 여기서도 받으면 시계처럼 글자를 고쳐 쓰는 상태창과, 엔진이 번역을 써 넣은 것마다 메시지 전체를 다시 입혔다.
            // 감시는 엔진 · 글꼴과 같은 것을 나눠 쓴다(같은 요소, 같은 옵션이면 하나)
            watchIn(frame, doc.body, records => {
                if (queued || generating() || records.every(record => record.type === 'characterData')) return;
                queued = true;
                setTimeout(() => { queued = false; later(id, false); }, 150);
            }, { characterData: true });
        }
    };
}

/**
 * 본문 칸이 다시 그려진 메시지: 글꼴을 끼우고 저장된 번역을 입힌다. 콜백에서는 바뀐 메시지 번호만 모으고 0.3초 뒤 한 번에 한다.
 * 부르면 바로 감시를 붙이고, 이미 그려져 있는 메시지들에 한 번 한다.
 */
/** 본문 칸 안에서 정규식이나 스크립트가 그린 칸(클래스가 붙은 요소) 안인가. 모델이 쓴 문단은 클래스 없는 태그로 그려진다 */
function inDrawnPart(el) {
    const body = el.closest('.mes_text');
    if (!body) return false;
    // 누름을 받지 않게 해 둔 칸(pointer-events: none)은 누름이 본문 칸 자체로 온다: 문단이 아니니 그려진 칸으로 친다
    if (el === body) return true;
    for (let up = el; up && up !== body; up = up.parentElement) if (up.classList.length) return true;
    return false;
}

function watchChat({ context, fonts, later }) {
    const changed = new Set();
    let timer = 0;
    let removed = false;
    function flush() {
        timer = 0;
        if (removed) { removed = false; dropGone(); }   // 다시 그려지거나 지워진 메시지의 iframe 에 붙인 감시를 뗀다
        const ids = [...changed], last = (context().chat?.length ?? 0) - 1;
        changed.clear();
        fonts.scan(ids);
        // 여기서는 저장된 번역만 입힌다. 요청은 사용자가 번역이나 재번역을 누를 때만 나간다(눌러 펼친 글도 그때 화면에 있으면 같이 묻는다)
        for (const id of ids) if (!(generating() && id === last)) later(id, false);
    }
    // 우리가 넣고 뺀 것은 다시 그려진 것으로 세지 않는다: 요청 중 표시, 보기 방식(ui/message/view.js)이 문단 옆에 단 칸과
    // 그 칸 안의 바뀜, 문단을 원문과 번역 사이로 바꿔 끼운 마디(세면 번역된 답을 그리거나 문단을 누를 때마다 0.3초 뒤 상태창을 다시 입혔다)
    const ownNode = n => isSwapNode(n) || n.nodeType === 1 && (n.classList.contains(BUSY) || n.matches(OURS));
    const ours = (record, el) => Boolean(el.closest(OURS)) || [...record.addedNodes, ...record.removedNodes].every(ownNode);
    const chat = document.getElementById('chat');
    // 창(window)에서 가장 먼저 듣는다: 화면 스크립트가 문서에서 누름을 먼저 받아 전달을 막거나 그 자리에서 칸을 다시 그리면, #chat 에서는 누름이 오지 않거나 눌린 요소가 이미 떼어져 있다
    window.addEventListener('click', event => {
        if (!chat.contains(event.target)) return;
        const mes = event.target.closest?.('.mes[mesid]');
        if (!mes || event.target.closest(OURS) || !inDrawnPart(event.target)) return;
        // 접어 둔 칸은 글이 이미 들어 있고 숨겨져만 있어(숨긴 글은 자료로 보고 건너뛴다) 펼쳐도 바뀐 마디가 없다: 누른 메시지는 한 번 다시 본다
        // 펼치는 움직임이 끝나야 숨김이 풀리는 칸이 있어, 움직임이 끝날 즈음에 본다
        const id = Number(mes.getAttribute('mesid'));
        setTimeout(() => { changed.add(id); if (!timer) timer = setTimeout(flush, 300); }, OPEN_SETTLE);
    }, true);
    // 같은 #chat 감시를 보기 방식(ui/message/view.js)과 같이 쓴다
    watchSubtree(chat, records => {
        putBusy();
        for (const record of records) {
            if (record.removedNodes.length) removed = true;
            const el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            if (el?.closest?.('.mes_text')) { if (!ours(record, el)) changed.add(Number(el.closest('.mes[mesid]')?.getAttribute('mesid'))); continue; }
            for (const n of record.addedNodes) if (n.nodeType === 1 && n.matches?.('.mes[mesid]')) changed.add(Number(n.getAttribute('mesid')));
            // 화면 스크립트가 본문 칸 옆에 칸을 붙이거나 다시 그렸다: 그 메시지의 상태창 글을 다시 입힌다
            if (el?.closest && !ours(record, el) && inDrawnBeside(record, el)) changed.add(Number(el.closest('.mes[mesid]').getAttribute('mesid')));
        }
        if ((changed.size || removed) && !timer) timer = setTimeout(flush, 300);
    });

    // 이미 그려져 있는 메시지들
    for (const mes of chat.querySelectorAll('.mes[mesid]')) changed.add(Number(mes.getAttribute('mesid')));
    flush();
}

const OPEN_SETTLE = 700;      // 누른 뒤 펼치는 움직임이 끝나기를 기다리는 시간(ms)
const withoutNumbers = text => String(text ?? '').replace(/\d+/g, '0');
const OUTSIDE_WAIT = 250;   // 창이 글을 다 그릴 때까지 기다렸다가 한 번에 입힌다(ms)

/**
 * 채팅 밖에 새로 뜬 칸을 지켜본다: 화면 스크립트는 창을 body 바로 아래에 붙여 띄운다.
 * 그 칸과 그 안에서 바뀐 글에 저장된 번역을 입히고, 남은 줄은 물어 채운다(live.js paintOutside, askOutside). 창이 닫히면 감시를 뗀다
 */
function watchOutside(host) {
    const watching = new Map();   // 요소 → { observer, timer, seen, ours, asking, asked(이미 물은 글), record(어느 캐릭터의 기록인지) }
    const stop = root => {
        const own = watching.get(root);
        if (!own) return;
        own.observer.disconnect();
        clearTimeout(own.timer);
        watching.delete(root);
    };
    // 다른 캐릭터의 채팅으로 옮긴 뒤에도 떠 있는 창은 이 채팅의 상태창 글인지 처음부터 다시 본다
    const sameRecord = own => {
        const record = host.recordName();
        if (own.record === record) return;
        own.record = record;
        own.ours = false;
        own.asked.clear();
    };
    const soon = root => {
        const own = watching.get(root);
        clearTimeout(own.timer);
        own.timer = setTimeout(() => { paint(root, own).catch(error => console.debug('[번역] 채팅 밖 칸에 입히지 못했어요', error)); }, OUTSIDE_WAIT);
    };
    // 저장된 번역이 한 조각이라도 맞은 칸은 이 채팅의 상태창 글을 보여 주는 칸이다: 그런 칸에서만 남은 줄을 묻는다
    // (아무 창이나 뜰 때마다 요청이 나가지 않게). 한 칸에 요청은 한 번에 하나
    // 숫자만 바뀐 글(시계, 경과 시간)은 같은 글로 보고 그 창에서 한 번만 묻는다: 글이 바뀔 때마다 요청이 나갔다
    async function paint(root, own) {
        sameRecord(own);
        const { put, missing } = await live.paintOutside(host, root, own.seen, own.ours);
        if (put) own.ours = true;
        const fresh = missing.filter(line => !own.asked.has(withoutNumbers(line.text)));
        if (!own.ours || own.asking || !fresh.length || generating()) return;
        for (const line of fresh) own.asked.add(withoutNumbers(line.text));
        own.asking = true;
        try { await live.askOutside(host, root, own.seen, fresh); }
        finally { own.asking = false; }
    }
    const start = root => {
        // 저장된 번역은 바뀐 그 자리에서 바로 입힌다(화면에 나오기 전이라 원문이 먼저 보이지 않는다). 남은 줄을 묻는 것만 잠잠해진 뒤에
        // 바뀐 조각이 든 블록만 본다(처음 한 번은 통째로). 놓친 것이 있어도 잠잠해진 뒤 paint 가 통째로 다시 본다
        const now = records => {
            const own = watching.get(root);
            if (own) sameRecord(own);
            const parts = records ? changedBlocks(root, records.map(record => record.target), host.skip) : [root];
            for (const part of own ? parts : []) {
                if (live.paintOutsideNow(host, part, own.seen, own.ours)?.put) own.ours = true;
            }
            soon(root);
        };
        const observer = new MutationObserver(now);
        watching.set(root, { observer, timer: 0, seen: new WeakMap(), ours: false, asking: false, asked: new Set(), record: host.recordName() });
        observer.observe(root, { childList: true, subtree: true, characterData: true });
        now();
    };
    // 실리태번의 창(dialog)과 이 확장의 창은 뺀다: 채팅 글을 원문으로 보여 주는 창이 있어, 입히면 원문 자리에 번역이 뜬다
    const OWN_NAME = /^(etk|btr|bzr|bw|bcs|qrs)[-_]/;
    const ownWindow = node => OWN_NAME.test(node.id) || [...node.classList].some(name => OWN_NAME.test(name));
    const drawn = node => node.nodeType === 1 && !/^(DIALOG|SCRIPT|STYLE|LINK|IFRAME)$/.test(node.tagName) && !ownWindow(node);
    new MutationObserver(records => {
        for (const record of records) {
            for (const node of record.removedNodes) stop(node);
            for (const node of record.addedNodes) if (drawn(node) && !watching.has(node)) start(node);
        }
    }).observe(document.body, { childList: true });
}

/**
 * @param {object} o
 * @param {() => object} o.context 실리태번 getContext
 * @param {{ listen: Function }} o.queue 번역 일 줄(job/queue.js): 끝 이벤트를 듣는다
 * @param {object} [o.layers] store/layers.js createLayers 의 것
 * @param {Function} [o.status] store/hands.js 의 status(없으면 여기서 파일을 직접 읽고 쓴다)
 */
export function startScreen({ context, queue, layers, status }) {
    const fonts = createFonts(context), scripts = new Map(), matched = new Map();
    let engine = null;

    /**
     * 화면에 그려지는 정규식 가운데 이 메시지 글에 맞은 것 { list: [{ name, text }], kept }(메시지 글과 고른 정규식이 그대로면 다시 견주지 않는다).
     * list 에는 원문으로 볼 정규식이 없다. kept 는 그 정규식(live.js rendered 의 kept)
     */
    async function regexesOf(id) {
        const message = context().chat?.[id];
        if (!message) return { list: [], kept: null };
        const picked = new Set(keptKeys(context().extensionSettings).keep);
        engine ??= await regexEngine();
        let all = [];
        try { all = engine?.getRegexScripts({ allowedOnly: true }) ?? []; } catch { /* 정규식 확장을 못 읽으면 템플릿 없이 */ }
        // 정규식을 켜고 끄거나 고친 것도 표에 넣는다: 메시지 글만 보면 새로고침 전까지 옛 템플릿으로 본다
        const shape = all.map(sc => `${scriptKey(sc)}:${sc?.disabled ? 0 : 1}:${String(sc?.findRegex ?? '').length}:${String(sc?.replaceString ?? '').length}`);
        const sources = [message.mes, message.extra?.display_text].filter(s => typeof s === 'string' && s), sig = [...sources, ...picked, ...shape].join('\u0000');
        if (matched.get(id)?.sig === sig) return matched.get(id);
        const place = message.is_user ? 1 : 2, list = [], keptScripts = [], fields = new Set();
        const compiled = sc => {
            if (!scripts.has(sc.findRegex)) { try { scripts.set(sc.findRegex, regexOf(sc.findRegex)); } catch { scripts.set(sc.findRegex, null); } }
            return scripts.get(sc.findRegex);
        };
        for (const sc of all) {
            const drawn = sc && !sc.disabled && (!sc.promptOnly || sc.markdownOnly) && sc.placement?.includes(place);
            const keep = drawn && picked.has(scriptKey(sc));
            // 틀만 그리고 화면 스크립트가 따로 읽는 자료 블록의 글(나중에 뜨는 창에 나온다)도 번역할 때 같이 받는다.
            // 원문으로 볼 정규식의 자료는 묻지 않는다
            if (drawn && !keep && String(sc.findRegex ?? '').trim() && typeof message.mes === 'string') { const re = compiled(sc); if (re) hiddenFields(re, sc.replaceString, message.mes, fields); }
            if (!drawn || !String(sc.findRegex ?? '').trim() || !keep && !/[^\P{L}\p{Script=Hangul}]/u.test(sc.replaceString || '')) continue;
            if (!sources.some(s => compiled(sc)?.test(s))) continue;
            if (keep) keptScripts.push(sc); else list.push({ name: sc.scriptName ?? '', text: sc.replaceString });
        }
        const found = { sig, list, kept: keptOf(keptScripts, list, sources), fields: [...fields] };
        matched.set(id, found);
        return found;
    }

    /** 원문으로 볼 정규식이 이 메시지에 걸렸을 때 live.js 에 넘길 것(없으면 null) */
    function keptOf(keptScripts, list, sources) {
        if (!keptScripts.length) return null;
        const templates = keptScripts.map(sc => sc.replaceString ?? '');
        return { all: [...templates, ...list.map(r => r.text)], templates, blocks: keptScripts.flatMap(sc => blocksOf(sc, sources, engine.runRegexScript)) };
    }

    const host = createHost({
        context, layers, status: status ?? fileStatus(context), textOf: messageBody, busy: generating, progress: showBusy,
        regexesOf: id => matched.get(id)?.list ?? [],
        fieldsOf: id => matched.get(id)?.fields ?? [],
        sender: prefillSender,   // 프리필을 켜 둔 때에는 상태창 글 요청에도 싣는다(꺼져 있으면 profileSender 그대로다)
    });

    /** 메시지 하나에 입힌다. fresh 면 화면이 다 그려지기를 기다려 번역이 없는 줄을 묻는다 */
    async function show(id, fresh) {
        const message = context().chat?.[id];
        if (!message || viewOf(message) !== 'shown') return;
        await layers?.ready();
        if (fresh) await waitForFrames(id);
        if (context().chat?.[id] !== message || viewOf(message) !== 'shown') return;
        const { list, kept } = await regexesOf(id), templates = list.map(r => r.text);
        watchFrames(id);
        // 방금 본문 요청에 같이 실어 보낸 메시지는 입히기만 한다(따로 묻지 않는다)
        const ask = fresh && !together.delete(message);
        const result = await live.rendered({ id, fresh: ask, pressed: true, templates, kept, host });
        if (result.asked) console.info(`[번역] 메시지 ${id}: 상태창 글 ${result.asked}개를 물어 ${result.learned}개 받았어요`);
        // 방금 번역을 누른 메시지: 화면 스크립트가 나중에 띄울 자료 블록의 글을 따로 한 번 받아 둔다.
        // 본문 요청에 같이 실으면 글이 수십 개 늘어 답의 문단 번호가 어긋났다(본문 번역이 통째로 버려졌다): 본문과 상관없는 요청으로 보낸다
        if (fresh) {
            const more = await live.askHidden({ id, host });
            if (more.asked) console.info(`[번역] 메시지 ${id}: 숨은 자료 글 ${more.asked}개를 물어 ${more.learned}개 받았어요`);
        }
        return result;
    }
    /**
     * 본문 번역을 보내기 전에 부른다(job/run.js translateMessage): 그 메시지의 아직 번역 없는 상태창 글을 본문 요청에 실을 형식으로 준다. 없으면 null.
     * 답에서 빠진 글은 못 받은 글로 적는다(번역할 때마다 같은 글을 다시 묻지 않게).
     */
    async function extrasFor(id) {
        const message = context().chat?.[id];
        if (!message || !messageBody(id)) return null;
        await layers?.ready();
        const { list, kept } = await regexesOf(id), templates = list.map(r => r.text);
        const extras = await live.collect({ id, templates, kept, host });
        if (!extras) return null;
        host.progress(id)();   // 원문이 있던 곳을 적을 준비만 한다(요청 중 표시는 본문 번역의 진행 표시가 맡는다)
        const finish = extras.finish;
        extras.finish = () => { together.add(message); finish(); };
        const records = live.recordsFor(host), name = host.recordName();   // 보낼 때의 캐릭터 기록에 적는다(답이 올 때는 다른 캐릭터의 채팅일 수 있다)
        extras.onAnswer = (prompt, raw, from, to) => markUnanswered(records, prompt, raw, from, to, text => host.placeOf(name, text));
        // 받는 중에 iframe 안 글자를 바로 바꿔 둔 것은 기록을 되돌려도 화면에 남는다: 메시지를 다시 그려 원문으로 돌린다
        const undo = extras.undo;
        extras.undo = mark => { if (undo(mark) && context().chat?.[id] === message) redraw(id); };
        return extras;
    }
    const together = new WeakSet();   // 본문 요청에 상태창 글을 같이 실어 보낸 메시지

    // 요청이 겹쳐 나가지 않게 한 줄로 돌린다
    let line = Promise.resolve();
    const queuedShows = new Map();   // 메시지 번호 → 줄을 서서 아직 시작하지 않은 '입히기만' 하는 일
    /** 입히기만 하는 일은 같은 메시지의 것이 이미 줄에 있으면 그것으로 갈음한다: iframe 여럿이 잇달아 읽히면 메시지 전체를 그 수만큼 거듭 입혔다 */
    function later(id, fresh) {
        if (!fresh && queuedShows.has(id)) return queuedShows.get(id);
        const run = line = line.then(() => {
            if (!fresh) queuedShows.delete(id);
            return show(id, fresh);
        }).catch(error => console.warn('[번역] 상태창 번역을 하지 못했어요', error));
        if (!fresh) queuedShows.set(id, run);
        return run;
    }

    // ── 상태창 번역 목록(ui/panel/open.js)이 부르는 것 ──

    /** 화면에 그려진 맨 끝 AI 답의 번호(없으면 -1) */
    function lastAnswerId() {
        const chat = context().chat ?? [];
        for (let id = chat.length - 1; id >= 0; id--) if (chat[id] && !chat[id].is_user && !chat[id].is_system && messageBody(id)) return id;
        return -1;
    }
    /** 지금 답에 상태창이 있는가: 그 답에 걸린 화면용 정규식 템플릿이 있거나 iframe 이 그려져 있다 */
    const hasStatusNow = () => { const id = lastAnswerId(); return id >= 0 && (!!matched.get(id)?.list.length || !!matched.get(id)?.kept || !!messageBody(id).querySelector('iframe')); };
    /** 요청 줄(line)에 세워 차례대로 돌리고 그 결과를 돌려준다 */
    const inLine = work => { const run = line.then(work); line = run.catch(() => {}); return run; };

    /** 메시지를 다시 그리게 한다: 이미 입힌 줄은 다시 보지 않으므로(live.js), 새 번역은 본문 칸이 새로 그려져야 입혀진다 */
    function redraw(id) {
        const c = context(), message = c.chat?.[id];
        if (!message || !messageBody(id)) return;
        c.updateMessageBlock(id, message);
        c.eventSource?.emit(c.eventTypes.MESSAGE_UPDATED, id);   // 메시지 버튼과 보기 방식, iframe 을 그리는 쪽이 다시 그리게
    }

    /**
     * 다시 번역받기로 표시된 줄(store/status.js markRedo)을 요청 한 번으로 다시 받는다. 새 번역이 올 때까지 화면의 옛 번역은 그대로다.
     * @returns {Promise<{ asked: number, learned: number }>}
     */
    const redo = () => inLine(async () => {
        await layers?.ready();
        // 엔진이 기록을 다 읽기를 기다린다(없는 메시지 번호라 입히는 것은 없다)
        await live.rendered({ id: -1, fresh: false, pressed: true, templates: [], host });
        const { rec, save, send, sources } = await host.again();   // 엔진과 같은 기록이라 받은 번역이 엔진에도 바로 있다
        try {
            const result = await redoLines({ rec, send, sources });
            if (result.learned) redraw(lastAnswerId());
            return { asked: result.asked, learned: result.learned };
        } finally { save(); }
    });

    /**
     * 지금 답의 상태창 글 가운데 번역이 없는 것을 요청 한 번으로 묻는다.
     * @returns {Promise<{ asked: number, learned: number } | null>} 지금 답에 번역이 보이지 않으면 null
     */
    const askNow = () => inLine(async () => {
        const id = lastAnswerId(), message = context().chat?.[id];
        if (!message || viewOf(message) !== 'shown') return null;
        together.delete(message);   // 본문과 같이 보낸 답이어도 이번에는 묻는다
        const result = await show(id, true);
        return result ? { asked: result.asked, learned: result.learned } : null;
    });

    // 늦게 불러와지는 iframe 과 나중에 바뀌는 글을 지켜본다(frameWatcher)
    const watchFrames = frameWatcher(later);

    // 메시지 번역이 끝났다(받은 데까지만 붙은 것도): 그 메시지의 상태창 번역을 잇는다.
    // 이 알림 안에서 바로 그 일을 적어 둔다(api.js screenWork): 번역 끝 이벤트를 받은 쪽이 상태창 번역까지 기다릴 수 있게
    queue.listen(({ type, job, result, error }) => {
        const id = type === 'end' && (result || error?.kept) ? job.guard?.index?.() : -1;
        if (id < 0) return;
        // 본문 번역에 요청이 나갔으면 상태창 글을 따로 묻지 않는다(답 하나에 요청 한 번): 화면이 다 그려진 뒤에야 나타난 줄 하나를 물으려고 요청이 한 번 더 나갔다.
        // 상태창 글을 실어 보낸 답은 extrasFor 의 finish 가 이미 표시하지만, 실을 글이 없던 답(extrasFor 가 null)은 여기서만 표시된다: 이 줄을 빼면 그 요청이 다시 나간다.
        // 늦게 나타난 줄은 어디에도 적지 않는다(못 받은 글로 적으면 다시 싣지 않는다): 번역 없는 줄로 남아, 그 줄이 화면에 있는 답(이 답을 지우고 다시 번역하거나
        // 같은 캐릭터의 다른 답)을 번역할 때 본문 요청에 같이 실린다(extrasFor 는 번역할 그 답의 화면에서만 모은다). 맨 끝 답이면 askNow 로도 묻는다.
        // 적힌 줄이 아니라서 상태창 번역 목록에는 나오지 않고, 고른 줄 다시 번역받기(redo)로는 받지 못한다
        const message = context().chat?.[id];
        if (message && (result?.requests > 0 || error?.kept)) together.add(message);
        screenWork(id, later(id, true));
    });

    // 본문 칸이 다시 그려진 메시지를 지켜보고, 이미 그려져 있는 메시지들에도 한 번 입힌다(watchChat)
    watchChat({ context, fonts, later });
    watchOutside(host);
    // 채팅이 바뀌면 앞 채팅의 메시지 번호로 기억한 정규식 견줌(matched)을 비우고, 앞 채팅의 iframe 에 붙인 감시를 뗀다.
    // matched 는 메시지 글 전체가 든 키를 들고 있어 비우지 않으면 열어 본 채팅마다 쌓였다
    const { eventSource, eventTypes } = context();
    eventSource?.on?.(eventTypes?.CHAT_CHANGED, () => { matched.clear(); dropGone(); });
    /**
     * 채팅이 바뀌어 저장 기록에 그 채팅의 옛 번역이 보태진 뒤 부른다(app.js). 엔진이 같은 기록을 쓰므로 넘길 것이 없다:
     * 보태진 줄은 다음에 입힐 때 그대로 쓰인다. @returns {Promise<number>} 0
     */
    const takeChat = () => Promise.resolve(0);

    /**
     * 상태창 번역 목록에서 줄을 고치거나 지운 뒤 부른다. 엔진이 같은 기록을 쓰므로 고친 것은 이미 엔진에 있다:
     * show 가 참이면 마지막 답을 다시 그려 바로 보이게 한다(이미 입힌 줄은 다시 보지 않으므로, 본문 칸이 새로 그려져야 바뀐다).
     * 엔진이 이 캐릭터의 기록을 아직 읽지 않았으면 아무 일도 하지 않는다(처음 입힐 때 고친 것까지 같이 읽는다).
     */
    const applyEdits = ({ show = false } = {}) => inLine(async () => {
        if (!host.loaded() || !show) return;
        await live.rendered({ id: -1, fresh: false, pressed: true, templates: [], host });   // 엔진이 기록을 다 읽기를 기다린다(없는 메시지 번호라 입히는 것은 없다)
        redraw(lastAnswerId());
    });

    /** 그 메시지의 상태창에 보이는 줄(요청 없음): 번역이 없는 줄과 이미 번역한 줄. 번역을 보고 있는 메시지가 아니면 빈 목록 */
    const statusLinesOf = async id => {
        const message = context().chat?.[id];
        if (!message || viewOf(message) !== 'shown' || !messageBody(id)) return [];
        await layers?.ready();
        const { list, kept } = await regexesOf(id);
        return live.statusLines({ id, templates: list.map(r => r.text), kept, host });
    };
    /** 그 가운데 고른 줄만 요청 한 번으로 묻는다(재번역 창에서 고른 상태창 글). @returns {Promise<{ asked: number, learned: number }>} */
    const askPicked = (id, texts) => inLine(async () => {
        const message = context().chat?.[id];
        if (!message || viewOf(message) !== 'shown' || !messageBody(id)) return { asked: 0, learned: 0 };
        await layers?.ready();
        const { list, kept } = await regexesOf(id);
        const result = await live.askPicked({ id, templates: list.map(r => r.text), kept, host, pick: new Set(texts) });
        if (result.renewed && result.learned) redraw(id);
        return { asked: result.asked, learned: result.learned };
    });

    /** 마지막 답을 다시 그린다(원문으로 볼 정규식을 고른 뒤: 다시 그려야 그 자리가 원문으로 돌아가거나 번역이 입혀진다) */
    const redrawLast = () => redraw(lastAnswerId());

    /** 보기(번역 먼저, 원문 먼저)를 바꾼 뒤: 상태창 조각을 그 보기대로 */
    const showSide = () => live.showSide(host.side());

    useDrawnText(host.filler);
    /** 그 메시지의 코드 블록에 입혀 둔 번역들(번역 수정 화면). 이 캐릭터의 기록을 아직 읽지 않았으면 null */
    const shownBlocks = id => (host.loaded() ? live.shownBlocks(host, id) : null);

    tools = { redo, askNow, shownBlocks, redraw, hasStatusNow, applyEdits, redrawLast, statusLinesOf, askPicked, showSide, dressFonts: fonts.dress, refreshFonts: fonts.refresh };
    useFonts(fonts);
    return { extrasFor, takeChat, ...tools };
}

let tools = null;
/** 상태창 번역 목록이 쓸 것 { redo(), askNow(), hasStatusNow(), dressFonts(상자), refreshFonts() }. 상태창 번역을 켜지 못했으면 null */
export const screenTools = () => tools;
