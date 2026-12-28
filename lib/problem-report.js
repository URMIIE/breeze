// 문제 보고: 사용자가 '기록 시작'을 누른 뒤부터 '기록 끝'까지만, 무엇이 언제 어디서 바뀌었는지를 적어 한 번에 복사하게 한다.
// 기록 전에는 아무것도 감싸지 않는다(평소 속도에 영향 없음). 기록 끝에는 감싼 함수 · 칸을 모두 원래 것으로 되돌린다.
// 기록은 메모리에만 있어 새로고침하면 사라진다. 채팅 파일과 설정에는 아무것도 쓰지 않고, 밖으로 보내는 요청도 없다.
// 늘 적는 것: 채팅 배열 · 메시지(글 길이 · 스와이프)가 바뀐 곳과 호출 스택, 메시지 이벤트, 알림(길이와 정해 둔 낱말), 콘솔 오류 · 페이지 오류(이름과 스택 경로).
//   그리고 소리: 누가 소리를 냈는지(Web Audio 의 start, 소리 파일 play 를 부른 곳), 소리 장치를 새로 만들거나 깨운 때와 그 상태(running/suspended),
//   그때 탭이 보였는지 · 앞에 있었는지, 탭을 앞뒤로 옮긴 때, breeze 완료 소리가 울리거나 건너뛴 까닭('[Breeze] 완료 소리:' 콘솔 줄).
//   답 끝나면 첫 줄로(reply_jump_start)가 옮기거나 안 옮긴 까닭('[Breeze] 첫 줄로:' 콘솔 줄, 숫자만).
//   느린 이벤트 처리: 이벤트 하나나 그 이벤트를 듣는 함수 하나가 0.1초 넘게 걸린 때(어느 이벤트, 몇 ms, 듣는 함수 이름과 코드 앞 80자).
// 번역 기능이 켜져 있을 때만 더 적는 것: 번역 칸(extra 의 네 칸)을 쓰고 지운 곳, 번역 끝 이벤트, 번역 버튼 누름, 진행 줄 숫자, '[번역]' 콘솔 줄.
//   그리고 결과 맨 위의 verdict(번역 한 번마다 붙었나 · 무엇이 지웠나 판정, judge).
// 적지 않는 것: 채팅 글, 이름, 프롬프트, 연결 주소, 모델, 키. '누가'는 호출 스택의 파일 경로 · 줄 · 함수 이름뿐이다.
//   다만 완료 소리 콘솔 줄(80자까지)은 그대로 담아서, 오류 알림음이 울린 때는 그 알림 제목이나 글 앞 40자가 들어간다(무슨 오류였는지 보려고).

import { OWN_FOLDER } from './core_caller.js';

const SELF_PATH = (() => { try { return decodeURIComponent(new URL(import.meta.url).pathname); } catch { return new URL(import.meta.url).pathname; } })();
const FORMAT = 'breeze-report-1';
const KEYS = new Set(['display_text', 'original_translation_backup', 'original_text_hash', 'llmt_pairs']);
const EVENTS = ['MESSAGE_UPDATED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED', 'MESSAGE_DELETED', 'MESSAGE_SWIPE_DELETED', 'MESSAGE_RECEIVED', 'MESSAGE_SENT', 'GENERATION_STARTED', 'GENERATION_ENDED', 'GENERATION_STOPPED', 'CHAT_CHANGED', 'CHAT_LOADED', 'MORE_MESSAGES_LOADED'];
// breeze 번역의 끝 이벤트(translator/api.js DONE). 붙였거나 멈췄을 때만 나고, 그만둠 · 아무것도 못 붙인 오류에는 나지 않는다
const DONE = 'EXTENSION_LLM_TRANSLATE_DONE';
const TOASTS = ['info', 'success', 'warning', 'error'];
const ARRAY_OPS = ['push', 'pop', 'shift', 'unshift', 'splice'];
const RECENT = 30, MAX_LOG = 3000, STACK_LINES = 15, SHORT_STACK = 8;

const ctx = () => globalThis.SillyTavern.getContext();

let on = false, withTr = false;
let log = [], dropped = 0, startedAt = 0, endedAt = 0;
// 감싼 것들: Proxy → 원래 extra, 원래 extra → Proxy, 원래 extra → 그 extra 가 달린 메시지 · 스와이프 사본
let toTarget = new WeakMap(), toProxy = new WeakMap(), where = new WeakMap();
let hooked = new Map();
// 기록 끝에 되돌릴 일. 감싼 차례의 거꾸로 되돌린다
let undo = [];
let wrappedArrays = new Map();   // 배열 → 덮은 메서드들
const ids = new WeakMap();
let nextId = 1;
const idOf = obj => { if (!ids.has(obj)) ids.set(obj, nextId++); return ids.get(obj); };

function clock() {
    const d = new Date(), p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

/** 결과(JSON)에 나가지 않는 칸: 판정할 때만 쓰는 객체 참조와 묶음 키 */
function hide(entry, key, value) {
    Object.defineProperty(entry, key, { value, enumerable: false, writable: true, configurable: true });
    return entry;
}

/** 한 줄 적는다. group 이 바로 앞 줄과 같으면 새 줄 대신 그 줄의 n 을 늘린다(답이 써지는 동안 글자 조각마다 바뀌어도 줄이 넘치지 않게) */
function note(entry, { group = null, obj = null } = {}) {
    if (!on) return null;
    const last = log[log.length - 1];
    if (group && last && last._group === group) {
        last.n = (last.n ?? 1) + 1;
        if ('len' in entry) last.len = entry.len;
        return last;
    }
    if (log.length >= MAX_LOG) { dropped++; return null; }
    const line = { t: clock(), ms: Math.round(performance.now() - startedAt), ...entry };
    if (group) hide(line, '_group', group);
    if (obj) hide(line, '_o', obj);
    log.push(line);
    return line;
}

// ── 감싸기와 되돌리기 ──

/**
 * obj[key] 함수를 make(원래 함수) 로 바꾸고, 기록 끝에 원래 것으로 되돌린다.
 * 그사이 다른 코드가 그 위에 또 감쌌으면 그쪽을 지우지 않으려고 그대로 둔다(그때 우리 것은 on 이 꺼져 그냥 넘겨주기만 한다).
 */
function swap(obj, key, make) {
    const original = obj?.[key];
    if (typeof original !== 'function') return;
    const own = Object.prototype.hasOwnProperty.call(obj, key);
    const wrapper = make(original);
    obj[key] = wrapper;
    undo.push(() => {
        if (obj[key] !== wrapper) return false;
        if (own) obj[key] = original; else delete obj[key];
        return true;
    });
}

function listen(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    undo.push(() => { target.removeEventListener(type, fn, options); return true; });
}

// ── 호출 스택 ──
// 크롬은 'at 함수 (주소:줄:칸)', 사파리 · 파이어폭스는 '함수@주소:줄:칸' 형식이다. 둘 다 주소 끝의 '.js:줄:칸'만 믿고 읽는다.
// 줄을 그대로 옮기지 않고 경로 · 줄 · 함수 이름만 다시 써서, 오류 글 같은 다른 글이 끼지 않게 한다.

/** 주소에서 origin 을 떼고 실리태번 공통 앞부분을 줄인다 */
function shortPath(path) {
    let p = path.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '');
    try { p = decodeURIComponent(p); } catch { /* 그대로 */ }
    return p.replace(/^\/scripts\/extensions\/third-party\//, '').replace(/^\/scripts\/extensions\//, '').replace(/^\/scripts\//, '').replace(/^\//, '');
}

const isSelf = path => {
    let p = path;
    try { p = decodeURIComponent(path); } catch { /* 그대로 */ }
    return p.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '') === SELF_PATH;
};

/** 스택 한 줄 → { file, line, fn } (못 읽으면 null) */
function frameOf(text) {
    const at = String(text).trim().match(/([^\s()@]*\.m?js)(?:\?[^\s():]*)?:(\d+)(?::\d+)?\)?$/);
    if (!at) return null;
    const named = text.trim().match(/^at\s+(?:async\s+)?([^\s(]+)\s+\(/) || text.trim().match(/^([^@\s]*)@/);
    const fn = (named?.[1] ?? '').replace(/[^\w$.<>[\]-]/g, '').slice(0, 60);
    return { file: shortPath(at[1]), line: Number(at[2]), fn, mine: isSelf(at[1]) };
}

/** 스택 글 → '파일:줄 함수' 줄들(이 파일의 줄은 뺀다) */
function framesOf(rawStack, limit) {
    const out = [];
    for (const text of String(rawStack || '').split('\n')) {
        const f = frameOf(text);
        if (!f || f.mine) continue;
        out.push(f.fn ? `${f.file}:${f.line} ${f.fn}` : `${f.file}:${f.line}`);
        if (out.length >= limit) break;
    }
    return out;
}

const stack = (limit = STACK_LINES) => framesOf(new Error().stack, limit);
/** 스택 줄의 '파일:줄' */
const spotOf = line => (typeof line === 'string' ? line.split(' ')[0] : null);

// ── 값은 길이만 ──

function size(value) {
    if (value === undefined) return 'undefined';
    if (value === null) return 'null';
    if (typeof value === 'string') return `string ${value.length}`;
    if (typeof value === 'object') { try { return `object ${JSON.stringify(value).length}`; } catch { return 'object'; } }
    return typeof value;
}

const isObject = v => v !== null && typeof v === 'object';
const raw = v => (isObject(v) && toTarget.get(v)) || v;
const hasText = v => typeof v === 'string' && v.length > 0;
/** 메시지에 번역이 붙어 있나(메시지 extra 기준. breeze viewOf 와 같은 기준) */
const translated = message => isObject(message) && hasText(raw(message.extra)?.display_text);

function watchedKeys(extra) {
    extra = raw(extra);
    if (!isObject(extra)) return size(extra);
    const out = {};
    for (const key of KEYS) if (key in extra) out[key] = size(extra[key]);
    return out;
}

// ── 번역 칸 감시(extra Proxy, 번역 기능이 켜져 있을 때만) ──

function place(target) {
    const at = where.get(target);
    if (!at) return { mes: -1, slot: '?' };
    const slots = hooked.get(at.message), list = slots?.swipe_info?.read(), found = [];
    if (slots?.extra?.read() === target) found.push('extra');
    if (Array.isArray(list)) list.forEach((entry, i) => { if (isObject(entry) && raw(entry.extra) === target) found.push(`swipe ${i}`); });
    // 메시지와 스와이프 사본이 같은 객체를 나눠 쓰면 'extra+swipe 0', 어디에도 안 달려 있으면 'detached'
    return { mes: ctx().chat.indexOf(at.message), slot: found.join('+') || 'detached', message: at.message };
}

function fieldNote(ev, t, key, extra) {
    const { message, ...at } = place(t);
    trackAttach(note({ ev, ...at, key, ...extra, stack: stack() }, { obj: message }));
}

// 기록 끝 뒤에도 누가 들고 있던 Proxy 로 쓰면 원래 객체에 그대로 쓰이고, 적지는 않는다
function proxied(target, message, entry) {
    if (!isObject(target)) return target;
    where.set(target, { message, entry });
    let proxy = toProxy.get(target);
    if (proxy) return proxy;
    proxy = new Proxy(target, {
        set(t, key, value) {
            if (on && KEYS.has(key)) fieldNote('set', t, key, { len: size(value), was: size(t[key]) });
            return Reflect.set(t, key, raw(value));
        },
        deleteProperty(t, key) {
            if (on && KEYS.has(key) && key in t) fieldNote('delete', t, key, { was: size(t[key]) });
            return Reflect.deleteProperty(t, key);
        },
    });
    toProxy.set(target, proxy);
    toTarget.set(proxy, target);
    return proxy;
}

/**
 * holder[key] 를 지켜본다: 읽으면 wrap 한 것을 주고, 통째로 바꿔 넣으면 적는다.
 * 이미 있는 칸만 본다: 없는 칸을 미리 만들면 나중에 실리태번이 그 칸을 넣을 때와 칸 차례가 달라져 저장 파일의 차례가 바뀐다.
 * 저장(JSON.stringify)은 읽는 쪽을 거치므로 결과가 같다. 있던 칸을 같은 자리에서 바꾸므로 칸 차례도 그대로다.
 */
function watch(holder, key, wrap, onAssign) {
    let slots = hooked.get(holder);
    if (slots?.[key]) return slots[key];
    const had = Object.getOwnPropertyDescriptor(holder, key);
    if (!had || !had.configurable || had.get || had.set) return null;
    let value = raw(had.value);
    const get = () => wrap(value);
    Object.defineProperty(holder, key, {
        configurable: true, enumerable: had.enumerable,
        get,
        set(next) { next = raw(next); const old = value; value = next; if (on && old !== next) onAssign(next, old); },
    });
    const slot = { read: () => value, get, writable: had.writable };
    if (!slots) hooked.set(holder, slots = {});
    slots[key] = slot;
    return slot;
}

/** 단 읽는 함수를 보통 칸으로 되돌린다(값은 그동안 바뀐 마지막 값, Proxy 는 원래 객체로) */
function unwatchAll() {
    for (const [holder, slots] of hooked) {
        for (const [key, slot] of Object.entries(slots)) {
            const now = Object.getOwnPropertyDescriptor(holder, key);
            if (!now || now.get !== slot.get) continue;
            Object.defineProperty(holder, key, { value: raw(slot.read()), writable: slot.writable !== false, enumerable: now.enumerable, configurable: true });
        }
    }
    hooked = new Map();
}

const mesIndex = message => ctx().chat.indexOf(message);

function hookEntries(message, list) {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
        if (!isObject(entry)) continue;
        watch(entry, 'extra', value => proxied(value, message, entry), next => {
            const now = hooked.get(message)?.swipe_info?.read();
            note({ ev: 'assign', mes: mesIndex(message), slot: `swipe ${Array.isArray(now) ? now.indexOf(entry) : '?'}`, key: 'extra', has: watchedKeys(next), stack: stack() }, { obj: message });
        });
    }
}

/** 배열 자체에 push · splice 같은 메서드를 덮어 그 배열을 바꾼 곳을 적는다(배열의 글자 칸이 아닌 이름 칸이라 저장 · 복사에 안 나간다) */
function wrapArray(list, after) {
    if (!Array.isArray(list) || wrappedArrays.has(list) || !Object.isExtensible(list)) return;
    const mine = {};
    wrappedArrays.set(list, mine);
    for (const op of ARRAY_OPS) {
        const original = Array.prototype[op];
        mine[op] = function (...args) {
            const before = this.length;
            busy++;
            let out;
            try { out = original.apply(this, args); } finally { busy--; }
            if (on) { try { after(this, op, args, before); } catch { /* 적기 실패는 넘긴다 */ } }
            return out;
        };
        Object.defineProperty(list, op, { configurable: true, enumerable: false, writable: true, value: mine[op] });
    }
}

function unwrapArrays() {
    for (const [list, mine] of wrappedArrays) {
        for (const op of ARRAY_OPS) if (Object.getOwnPropertyDescriptor(list, op)?.value === mine[op]) delete list[op];
    }
    wrappedArrays = new Map();
}

function hookSwipes(message, list) {
    wrapArray(list, (arr, op) => {
        note({ ev: 'swipes', mes: mesIndex(message), op, count: arr.length, stack: stack(SHORT_STACK) }, { group: `swipes ${idOf(message)} ${op}`, obj: message });
    });
}

function hookMessage(message) {
    if (!isObject(message) || message.is_user) return;
    if (withTr) {
        watch(message, 'extra', value => proxied(value, message, null), next => {
            note({ ev: 'assign', mes: mesIndex(message), slot: 'extra', key: 'extra', has: watchedKeys(next), stack: stack() }, { obj: message });
        });
        const info = watch(message, 'swipe_info', value => value, next => {
            note({ ev: 'assign', mes: mesIndex(message), slot: 'swipe_info', key: 'swipe_info', count: Array.isArray(next) ? next.length : size(next), stack: stack() }, { obj: message });
            hookEntries(message, next);
        });
        // 스와이프 사본은 나중에 늘 수 있어 부를 때마다 다시 본다
        hookEntries(message, info ? info.read() : null);
    }
    // 글은 답이 써지는 동안 글자 조각마다 바뀐다: 같은 곳에서 잇달아 바뀐 것은 한 줄로 묶는다
    watch(message, 'mes', value => value, (next, old) => {
        const trace = stack(SHORT_STACK);
        note({ ev: 'mes', mes: mesIndex(message), len: size(next), was: size(old), stack: trace }, { group: `mes ${idOf(message)} ${trace[0]}`, obj: message });
    });
    watch(message, 'swipe_id', value => value, (next, old) => {
        note({ ev: 'swipe_id', mes: mesIndex(message), from: old ?? null, to: next ?? null, stack: stack(SHORT_STACK) }, { obj: message });
    });
    const swipes = watch(message, 'swipes', value => value, next => {
        note({ ev: 'swipes', mes: mesIndex(message), op: 'assign', count: Array.isArray(next) ? next.length : size(next), stack: stack(SHORT_STACK) }, { obj: message });
        hookSwipes(message, next);
    });
    if (swipes) hookSwipes(message, swipes.read());
}

/** 지금 채팅의 최근 AI 메시지 30개를 감싼다(이미 감싼 것은 새 스와이프 사본만 더 본다) */
function hookMessages(chat) {
    let left = RECENT;
    for (let i = chat.length - 1; i >= 0 && left > 0; i--) {
        const m = chat[i];
        if (!isObject(m) || m.is_user) continue;
        try { hookMessage(m); } catch (error) { note({ ev: 'report-error', mes: i, text: String(error?.name) }); }
        left--;
    }
}

// ── 채팅 배열 감시 ──
// 실리태번의 chat 은 모듈 변수라 배열을 바꿔 끼울 수 없다. 그래서 같은 배열의 최근 30자리에 읽고 쓰는 함수를 달고(chat[i] = …),
// 배열 자체에 push · splice 같은 메서드를 덮는다(채팅을 다시 읽을 때 chat.splice(0, chat.length, …)).
// chat.length = 0 (clearChat)은 잡을 길이 없다: 다음에 배열을 볼 때 줄어든 것을 'cut' 으로 적는다.

let chatArr = null, knownLen = 0, busy = 0, rehookQueued = false;
let indexSlots = new Map();   // 자리 → 그 자리에 단 읽는 함수

function attachedObj() { return lastAttach?.obj ?? null; }

function watchIndex(chat, i) {
    const had = Object.getOwnPropertyDescriptor(chat, i);
    if (!had || !('value' in had) || !had.configurable) return;
    let value = had.value;
    const get = () => value;
    Object.defineProperty(chat, i, {
        configurable: true, enumerable: true, get,
        set(next) {
            const old = value;
            value = next;
            // 배열 메서드 안에서 자리를 옮기는 것은 메서드 쪽에서 한 줄로 적는다
            if (!on || busy || old === next) return;
            try { slotReplaced(i, old, next); } catch { /* 적기 실패는 넘긴다 */ }
        },
    });
    indexSlots.set(i, get);
}

function unwatchIndex(chat, i, get) {
    const now = Object.getOwnPropertyDescriptor(chat, i);
    if (!now || now.get !== get) return;
    Object.defineProperty(chat, i, { value: get(), writable: true, enumerable: true, configurable: true });
}

function slotReplaced(i, old, next) {
    const line = note({ ev: 'chat', op: 'set', mes: i, lost: false, ...(withTr ? { had_tr: translated(old), has_tr: translated(next) } : {}), stack: stack() }, { obj: old });
    hookMessage(next);
    // 자리 맞바꾸기([chat[a], chat[b]] = …)는 잠깐 빠졌다 바로 돌아온다: 이 차례가 끝난 뒤에도 없을 때만 잃은 것으로 본다
    if (line && old && old === attachedObj()) {
        queueMicrotask(() => {
            if (ctx().chat.includes(old)) return;
            line.lost = true;
            lastAttach.inChat = false;
        });
    }
}

function chatChanged(chat, op, args, before) {
    // chat.length = 0 처럼 메서드 없이 줄어든 것은 이 줄에 cut 으로 붙인다(같은 함수가 이어서 부른 메서드라 스택이 같다)
    const cut = before < knownLen ? { cut_from: knownLen } : {};
    const gone = attachedObj();
    const lost = Boolean(gone) && lastAttach.inChat && !chat.includes(gone);
    if (lost) lastAttach.inChat = false;
    const extra = op === 'splice' ? { at: Number(args[0]), del: args.length > 1 ? Number(args[1]) : null, add: Math.max(0, args.length - 2) } : {};
    note({ ev: 'chat', op, ...extra, ...cut, from: before, to: chat.length, lost, stack: stack(lost ? STACK_LINES : SHORT_STACK) },
        { group: lost ? null : `chat ${op}`, obj: lost ? gone : null });
    knownLen = chat.length;
    rehookSoon();
}

/** 최근 30자리만 감시한다. 범위를 벗어난 자리는 보통 칸으로 되돌린다 */
function hookIndices(chat) {
    const from = Math.max(0, chat.length - RECENT);
    for (const [i, get] of indexSlots) {
        const now = Object.getOwnPropertyDescriptor(chat, i);
        if (!now || now.get !== get) { indexSlots.delete(i); continue; }
        if (i >= from && i < chat.length) continue;
        unwatchIndex(chat, i, get);
        indexSlots.delete(i);
    }
    for (let i = from; i < chat.length; i++) if (!indexSlots.has(i)) watchIndex(chat, i);
}

function hookChat() {
    if (!on) return;
    const chat = ctx().chat;
    if (!Array.isArray(chat)) return;
    if (chat !== chatArr) { unhookIndices(); chatArr = chat; knownLen = chat.length; wrapArray(chat, chatChanged); }
    if (chat.length < knownLen) note({ ev: 'chat', op: 'cut', from: knownLen, to: chat.length, stack: stack(SHORT_STACK) });
    if (lastAttach?.inChat && !chat.includes(lastAttach.obj)) {
        lastAttach.inChat = false;
        note({ ev: 'chat', op: 'gone', lost: true, from: knownLen, to: chat.length, stack: stack() }, { obj: lastAttach.obj });
    }
    knownLen = chat.length;
    try { hookIndices(chat); } catch (error) { note({ ev: 'report-error', text: String(error?.name) }); }
    hookMessages(chat);
}

function unhookIndices() {
    if (chatArr) for (const [i, get] of indexSlots) unwatchIndex(chatArr, i, get);
    indexSlots = new Map();
}

function rehookSoon() {
    if (rehookQueued) return;
    rehookQueued = true;
    queueMicrotask(() => { rehookQueued = false; hookChat(); });
}

// ── 번역을 붙인 곳 ──
// 메시지 extra 에 display_text 가 글로 적힌 마지막 때. 판정은 이 메시지 객체를 따라간다

let lastAttach = null;

function trackAttach(line) {
    if (!line || line.ev !== 'set' || line.key !== 'display_text' || !line._o) return;
    if (!/^string [1-9]/.test(line.len) || !String(line.slot).split('+').includes('extra')) return;
    lastAttach = { obj: line._o, mes: line.mes, inChat: true };
}

// ── 실리태번 기본 기능 감싸기 ──

/** Proxy 는 structuredClone 이 못 베낀다(실리태번이 스와이프 사본을 만들 때 쓴다): 실패하면 원래 객체로 바꾼 사본을 베낀다 */
function plain(value, seen = new Map()) {
    value = raw(value);
    if (!isObject(value)) return value;
    if (seen.has(value)) return seen.get(value);
    if (Array.isArray(value)) {
        const out = [];
        seen.set(value, out);
        for (let i = 0; i < value.length; i++) if (i in value) out[i] = plain(value[i], seen);
        return out;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out = {};
    seen.set(value, out);
    for (const key of Object.keys(value)) out[key] = plain(value[key], seen);
    return out;
}

function patchClone() {
    swap(globalThis, 'structuredClone', original => function (value, options) {
        try { return original(value, options); } catch (error) {
            if (error?.name !== 'DataCloneError') throw error;
            return original(plain(value), options);
        }
    });
}

/** 기록 끝: 채팅에 남은 Proxy 를 원래 객체로(되돌린 structuredClone 이 Proxy 를 못 베끼므로) */
function unproxyChat() {
    const chat = ctx().chat;
    if (!Array.isArray(chat)) return;
    for (const m of chat) {
        if (!isObject(m)) continue;
        if (toTarget.has(m.extra)) m.extra = raw(m.extra);
        if (Array.isArray(m.swipe_info)) for (const entry of m.swipe_info) if (isObject(entry) && toTarget.has(entry.extra)) entry.extra = raw(entry.extra);
    }
}

/** 알림: 글은 담지 않고 길이와, 정해 둔 낱말 중 무엇이 들었는지만 */
// breeze 가 정해 두고 띄우는 문구(채팅 글이 아님). 어느 것이 떴는지로 번역이 어느 길로 끝났는지 안다
// 알림 글(translator/job/progress-display.js, guard.js)을 바꾸면 여기도 같이 바꾼다
const END_WORDS = {
    away: '그 채팅을 열면',
    swiped: '그 스와이프로 돌아가면 보여요',
    stopped: '남은 문단만 번역해요',
};
const CANCEL_WORDS = { '채팅이 바뀌어': 'chat', '메시지가 지워져': 'gone', '글이 바뀌어': 'text', '스와이프가 바뀌어': 'swipe', '보이는 글이 바뀌어': 'display', '연결이나 모델이 바뀌어': 'connection' };
const TOAST_WORDS = [
    '고칠 번역이 없어요', '지울 번역이 없어요', ...Object.values(END_WORDS), ...Object.keys(CANCEL_WORDS), '번역을 멈췄어요',
    '받지 못했어요', '번역이 아닌 답', '다른 채팅의 번역을 끝내지 못했어요', '번역', '실패', '오류', '연결', '프로필',
];
const wordsIn = text => TOAST_WORDS.filter(word => text.includes(word));
const toastSignal = text => ({ len: text.length, has: wordsIn(text) });

function patchToasts() {
    const toastr = globalThis.toastr;
    if (!toastr) return;
    for (const kind of TOASTS) {
        swap(toastr, kind, original => function (message, title, ...rest) {
            try { note({ ev: 'toast', kind, ...toastSignal([title, message].filter(s => typeof s === 'string' && s).join(' ')) }); } catch { /* 기록 실패는 넘긴다 */ }
            return original.call(this, message, title, ...rest);
        });
    }
}

/** 오류 객체: 글은 담지 않고 breeze 가 다는 표시와 정해 둔 낱말, 스택 경로만 */
function errorSignal(error) {
    if (!isObject(error)) return error === undefined ? null : size(error);
    const reason = typeof error.reason === 'string' && /^[a-z_]{1,20}$/.test(error.reason) ? error.reason : null;
    return {
        name: typeof error.name === 'string' ? error.name.replace(/[^\w$.-]/g, '').slice(0, 30) : null,
        cancelled: Boolean(error.cancelled), stopped: Boolean(error.stopped), kept: Boolean(error.kept), reason,
        has: typeof error.message === 'string' ? wordsIn(error.message) : [],
        stack: framesOf(error.stack, 4),
    };
}

// breeze 번역이 콘솔에 남기는 '[번역] …' 줄. 앞의 정해 둔 말과 '그만둠: 까닭'만 적는다
const CONSOLE_WORDS = ['그만둠', '받다가 끊겨서', '문단 번호가 어긋난', '원문보다 너무 짧게', '다른 채팅에 있는 동안 받은 번역을 붙이지 못했어요',
    '받은 번역을 적어 두지 못했어요', '저장하지 못했어요', '화면을 그리지 못했어요', '받는 중 화면 그리기를 건너뛰었어요', '번역 끝 신호'];

function translatorConsole(kind, head, args) {
    if (typeof head !== 'string' || !head.startsWith('[번역]')) return;
    const reason = head.match(/그만둠: ([a-z_]{1,20})/)?.[1] ?? null;
    const has = CONSOLE_WORDS.filter(word => head.includes(word)), error = errorSignal(args.find(a => a instanceof Error));
    // 요청 수 · 켬 같은 평소 줄은 적지 않는다
    if (reason || error || has.length) note({ ev: 'console', kind, has, reason, error });
}

/** 콘솔 오류: 글은 담지 않고 오류 이름 · 스택 경로(오류 객체가 없으면 부른 곳). 같은 곳에서 잇단 것은 한 줄로 */
function consoleError(args) {
    const error = args.find(a => a instanceof Error);
    const signal = error ? errorSignal(error) : null;
    const from = stack(4);
    const head = typeof args[0] === 'string' && args[0].startsWith('[번역]') ? { has: CONSOLE_WORDS.filter(word => args[0].includes(word)) } : {};
    note({ ev: 'console', kind: 'error', ...head, error: signal, stack: from }, { group: `console-error ${from[0]} ${signal?.name ?? ''}` });
}

// ── 소리 ──
// '소리가 안 났다'는 제보를 가리려고: 소리를 내려 한 곳과 그때 소리 장치가 막혀 있었는지(탭이 뒤에 있을 때 새로 만든 장치는 막힐 수 있음)를 같이 적는다
const SOUND_HEAD = '[Breeze] 완료 소리:';
const JUMP_HEAD = '[Breeze] 첫 줄로:';
const seen = () => ({ vis: document.visibilityState, focus: document.hasFocus() });

function patchSound() {
    const node = globalThis.AudioScheduledSourceNode?.prototype;
    swap(node, 'start', original => function (...args) {
        try { if (on) { const from = stack(6); note({ ev: 'sound', kind: 'start', state: this.context?.state ?? null, ...seen(), stack: from }, { group: `sound-start ${from[0]} ${this.context?.state}` }); } } catch { /* 기록 실패는 넘긴다 */ }
        return original.apply(this, args);
    });
    swap(globalThis.HTMLMediaElement?.prototype, 'play', original => function (...args) {
        try { if (on) note({ ev: 'sound', kind: 'play', muted: Boolean(this.muted), ...seen(), stack: stack(6) }); } catch { /* 기록 실패는 넘긴다 */ }
        return original.apply(this, args);
    });
    // 깨우기는 장치를 바꿔 끼우기 전에 원래 장치의 프레임에 건다(기록 전에 만든 장치도 잡히게)
    swap((globalThis.AudioContext ?? globalThis.webkitAudioContext)?.prototype, 'resume', original => function (...args) {
        const before = this.state, from = (() => { try { return stack(6); } catch { return []; } })();
        const done = original.apply(this, args);
        const tell = ok => { try { if (on) note({ ev: 'sound', kind: 'resume', before, after: this.state, ok, ...seen(), stack: from }); } catch { /* 기록 실패는 넘긴다 */ } };
        Promise.resolve(done).then(() => tell(true), () => tell(false));
        return done;
    });
    for (const name of ['AudioContext', 'webkitAudioContext']) {
        swap(globalThis, name, Original => class extends Original {
            constructor(...args) {
                super(...args);
                try { if (on) note({ ev: 'sound', kind: 'new-context', state: this.state, ...seen(), stack: stack(6) }); } catch { /* 기록 실패는 넘긴다 */ }
            }
        });
    }
    swap(console, 'debug', original => function (...args) {
        try {
            if (on && typeof args[0] === 'string') {
                if (args[0].startsWith(SOUND_HEAD)) note({ ev: 'sound', kind: 'breeze', why: args[0].slice(SOUND_HEAD.length).trim().slice(0, 80), ...seen() });
                else if (args[0].startsWith(JUMP_HEAD)) note({ ev: 'reply-jump', why: args[0].slice(JUMP_HEAD.length).trim().slice(0, 160) });
            }
        } catch { /* 기록 실패는 넘긴다 */ }
        return original.apply(this, args);
    });
    const onShow = () => { if (on) note({ ev: 'visibility', ...seen() }); };
    listen(document, 'visibilitychange', onShow);
    listen(window, 'focus', onShow);
    listen(window, 'blur', onShow);
}

function patchConsole() {
    swap(console, 'error', original => function (...args) {
        try { if (on) consoleError(args); } catch { /* 기록 실패는 넘긴다 */ }
        return original.apply(this, args);
    });
    if (!withTr) return;
    for (const kind of ['info', 'warn']) {
        swap(console, kind, original => function (...args) {
            try { if (on) translatorConsole(kind, args[0], args); } catch { /* 기록 실패는 넘긴다 */ }
            return original.apply(this, args);
        });
    }
}

/** 페이지 오류(잡히지 않은 오류 · 거부된 약속): 이름과 스택 경로만 */
function listenPageErrors() {
    const onError = (event) => { if (on) note({ ev: 'pageerror', kind: event.type, error: errorSignal(event.type === 'error' ? event.error : event.reason) }); };
    listen(window, 'error', onError);
    listen(window, 'unhandledrejection', onError);
}

/** 이벤트를 낸 곳. 듣는 쪽보다 먼저 감시를 다시 건다(듣는 쪽이 새로 생긴 칸을 바로 지울 수 있다) */
function patchEvents() {
    const { eventSource, eventTypes } = ctx();
    if (!eventSource) return;
    const names = new Map(EVENTS.filter(name => eventTypes?.[name]).map(name => [eventTypes[name], name]));
    for (const method of ['emit', 'emitAndWait']) {
        swap(eventSource, method, original => function (event, ...args) {
            try { if (on && (names.has(event) || (withTr && event === DONE))) eventNote(names.get(event) ?? 'DONE', args[0]); } catch { /* 기록 실패는 넘긴다 */ }
            // emit 은 듣는 함수를 차례로 기다리므로 하나가 느리면 그 뒤와 그 일을 기다리는 쪽(채팅 열기 등)이 모두 늦는다 → 듣는 함수마다 시간을 잰다
            return method === 'emit' && on ? timedEmit(this, original, event, args) : original.call(this, event, ...args);
        });
    }
}

// ── 느린 이벤트 처리 ──
// 이벤트 하나(전체)나 듣는 함수 하나가 SLOW_MS 넘게 걸리면 적는다. 듣는 함수가 누구 것인지는 함수 이름과 코드 앞부분으로만 적는다
// (함수가 놓인 파일은 페이지에서 알 길이 없다. 코드 앞부분을 확장 폴더에서 찾으면 파일:줄이 나온다). 채팅 글은 담기지 않는다.
const SLOW_MS = 100, CODE_HEAD = 80;
const codeHead = fn => { try { return Function.prototype.toString.call(fn).replace(/\s+/g, ' ').slice(0, CODE_HEAD); } catch { return ''; } };
const eventLabel = event => { for (const [key, value] of Object.entries(ctx().eventTypes ?? {})) if (value === event) return key; return String(event).slice(0, 40); };
function timedEmit(source, original, event, args) {
    const list = source.events?.[event];
    if (!Array.isArray(list) || !list.length) return original.call(source, event, ...args);
    const name = eventLabel(event), started = performance.now();
    const back = new Map();
    const timed = list.map((fn, i) => {
        if (typeof fn !== 'function') return fn;
        const wrapper = async function (...a) {
            const t0 = performance.now();
            try { return await fn.apply(this, a); } finally {
                const ms = performance.now() - t0;
                if (on && ms >= SLOW_MS) note({ ev: 'slow-listener', name, took: Math.round(ms), at: i, of: list.length, fn: (fn.name || '').slice(0, 60), code: codeHead(fn) });
            }
        };
        back.set(wrapper, fn);
        return wrapper;
    });
    // 실리태번 emit 은 부르자마자 목록을 복사(slice)해 두고 그 복사본을 돈다 → 복사하는 동안만 감싼 것으로 바꿔 두고 바로 원래 것으로 되돌린다
    // (그 뒤에 다른 코드가 목록에서 제 함수를 찾아 빼거나 더해도 원래 함수 그대로라 어긋나지 않는다)
    list.splice(0, list.length, ...timed);
    let promise;
    try { promise = original.call(source, event, ...args); } finally {
        for (let i = 0; i < list.length; i++) if (back.has(list[i])) list[i] = back.get(list[i]);
    }
    return Promise.resolve(promise).finally(() => {
        const ms = performance.now() - started;
        if (on && ms >= SLOW_MS) note({ ev: 'slow-event', name, took: Math.round(ms), listeners: list.length });
    });
}

function eventNote(name, first) {
    hookChat();
    if (name === 'DONE') {
        // 이벤트에 실린 모델 · 프로필 이름은 담지 않는다
        const d = isObject(first) ? first : {};
        note({ ev: 'done', mes: Number.isInteger(d.messageId) ? d.messageId : null, type: typeof d.type === 'string' ? d.type.slice(0, 20) : null,
            cached: Boolean(d.cached), stopped: Boolean(d.stopped), outcome: d.outcome === 'error' ? 'error' : null, batch: Boolean(d.batch) });
        return;
    }
    const id = Number(first);
    note({ ev: 'event', name, mes: Number.isInteger(id) && typeof first !== 'object' ? id : null, chat: ctx().chat.length, stack: stack(SHORT_STACK) },
        { group: `event ${name} ${first}` });
}

// ── breeze 번역 버튼 누름 ──
// breeze 는 #chat 에서 누름을 받고 퍼지지 않게 막는다. 그래서 문서의 잡기 단계(capture)에서 먼저 본다(누름을 막거나 바꾸지 않는다).

const BUTTONS = { 'btr-button-first': 'first', 'btr-button-edit': 'edit', 'btr-button-copy': 'copy', 'btr-button-erase': 'erase', 'btr-button-settings': 'settings' };

/** 화면의 그 메시지와 채팅 배열의 그 자리가 같은 메시지인지: 다른 칸 이름만 적는다(값은 안 담는다) */
function domDiff(mesEl, message) {
    if (!isObject(message)) return ['missing'];
    const out = [];
    if (mesEl.getAttribute('ch_name') !== String(message.name ?? '')) out.push('name');
    if (Number(mesEl.getAttribute('swipeid') ?? 0) !== Number(message.swipe_id ?? 0)) out.push('swipe_id');
    if ((mesEl.getAttribute('is_user') === 'true') !== Boolean(message.is_user)) out.push('is_user');
    return out;
}

function lastMesEl() {
    const all = document.querySelectorAll('#chat > .mes');
    return all[all.length - 1] ?? null;
}

function pressInfo(mesEl) {
    const chat = ctx().chat, id = Number(mesEl.getAttribute('mesid')), message = chat[id], attached = attachedObj();
    const last = lastMesEl();
    return {
        mes: Number.isInteger(id) ? id : null,
        chat_len: chat.length,
        dom_last: last ? Number(last.getAttribute('mesid')) : null,
        dom_dup: document.querySelectorAll(`#chat > .mes[mesid="${id}"]`).length,
        dom_diff: domDiff(mesEl, message),
        is_system: Boolean(message?.is_system),
        tr: watchedKeys(message?.extra),
        attached_at: attached ? chat.indexOf(attached) : null,
        is_attached: attached ? message === attached : null,
        message,
    };
}

function onPress(event) {
    if (!on) return;
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target;
    const mesEl = target?.closest?.('#chat > .mes');
    const button = target?.closest?.('.btr-button');
    let kind = null, state = null;
    if (button && mesEl) {
        kind = Object.keys(BUTTONS).find(name => button.classList.contains(name));
        kind = kind ? BUTTONS[kind] : 'other';
        state = button.dataset.state ?? null;
    } else if (mesEl && target.closest('.mes_text')) {
        kind = 'text-tap';   // 문단을 눌러 번역 · 원문 펼치기
    } else if (target?.closest?.('.btr-bar')) {
        kind = target.closest('.btr-bar-action') ? 'bar-action' : 'bar';
    }
    if (!kind) return;
    try {
        const { message, ...info } = mesEl ? pressInfo(mesEl) : { message: null };
        const extra = kind === 'text-tap' ? { boxes: mesEl.querySelectorAll('.btr-view-box').length } : {};
        note({ ev: 'press', kind, state, ...info, ...extra }, { obj: message, group: kind === 'text-tap' ? `tap ${info.mes}` : null });
    } catch (error) { note({ ev: 'report-error', text: String(error?.name) }); }
}

function listenPresses() {
    listen(document, 'click', onPress, true);
    listen(document, 'keydown', onPress, true);
}

// ── 진행 줄 ──
// breeze 는 진행 줄(.btr-bar)을 처음 쓸 때 body 바로 아래에 한 번 만들고 숨겼다 보였다 한다.
// body 의 바로 아래 자식만 지켜보다가(타이머 없이) 줄이 생기면 그 줄만 감시한다

/** 진행 줄: 글은 담지 않고 길이와 '12/48' 형식 숫자만 */
const barSignal = text => `len ${text.trim().length} ${(text.match(/\d+\s*\/\s*\d+/) || [''])[0].replace(/\s+/g, '')}`.trim();
let bar = null, barObserver = null, bodyObserver = null, barLast = null, barQueued = false;

// 진행 줄은 자리를 잴 때 style 을 자주 바꾼다. 바뀔 때마다 계산된 스타일을 읽으면 그때마다 화면 계산을 다시 하게 해
// 번역이 두 배 느려졌다(시험에서 잼). 그래서 hidden 만 보고, 한 차례의 바뀜은 한 번만 읽는다
function readBarSoon() {
    if (barQueued) return;
    barQueued = true;
    queueMicrotask(() => { barQueued = false; readBar(); });
}

function readBar() {
    if (!on) return;
    const shown = Boolean(bar?.isConnected) && !bar.hidden;
    const text = shown ? barSignal(bar.textContent || '') : null;
    if (text === barLast) return;
    const start = barLast === null && text !== null;
    barLast = text;
    note({ ev: 'bar', text, hidden: !shown, ...(start ? { start: true } : {}) });
    hookChat();
}

function findBar() {
    const now = document.querySelector('body > .btr-bar');
    if (now === bar && (!bar || bar.isConnected)) return;
    barObserver?.disconnect();
    bar = now;
    if (bar) {
        barObserver = new MutationObserver(readBarSoon);
        barObserver.observe(bar, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }
    readBar();
}

function watchBar() {
    bodyObserver = new MutationObserver(findBar);
    bodyObserver.observe(document.body, { childList: true });
    undo.push(() => { bodyObserver?.disconnect(); barObserver?.disconnect(); bodyObserver = barObserver = bar = null; return true; });
    findBar();
}

// ── 판정(번역 기능이 켜져 있을 때만) ──
// 번역 한 번(일)은 '번역' 버튼 누름이나 진행 줄이 새로 뜬 때부터 다음 일 앞까지다. 일마다 아래 차례로 한 줄을 낸다.
//   cancelled: 까닭 by 바꾼 곳   breeze 가 그만둠(콘솔 '그만둠: 까닭' 또는 그만둠 알림). 바꾼 곳은 그 까닭에 맞는 마지막 바뀜의 스택 맨 위
//   stopped_by_user · set_aside_other_chat · attached_to_swipe_copy   breeze 가 붙이지 않고 다른 길로 끝냄(정해 둔 알림)
//   attached_to_other_mes: pressed N attached M   누른 메시지 번호와 번역이 붙은 번호가 다름, 또는 붙인 뒤 다른 번호를 누름
//   deleted_by 곳 · replaced_extra_by 곳 · replaced_by 곳   붙인 뒤 번역 칸이 지워짐 · extra 가 통째로 바뀜 · 메시지 객체가 바뀜
//   not_redrawn   번역은 붙어 있는데 화면 버튼이 '번역 없음'
//   attached_ok · error · no_attach_seen · running
// via 는 맨 위와 다른 파일의 첫 줄(누가 그 일을 일으켰는지)

const isLibrary = spot => /^(lib|util)\//.test(spot);

function viaOf(trace) {
    if (!Array.isArray(trace) || !trace.length) return '';
    const spots = trace.map(spotOf).filter(Boolean), file = spots[0].replace(/:\d+$/, '');
    const other = spots.find(s => s.replace(/:\d+$/, '') !== file && !isLibrary(s));
    return other ? ` via ${other}` : '';
}

/** 다른 파일이 없으면 같은 파일의 가장 바깥 줄(라이브러리 줄 말고) */
function outerOf(trace) {
    const spots = trace.map(spotOf).filter(s => s && !isLibrary(s));
    const outer = spots[spots.length - 1];
    return outer && outer !== spotOf(trace[0]) ? ` via ${outer}` : '';
}

/**
 * 이벤트를 듣는 쪽은 실리태번 이벤트 함수의 await 뒤에서 불려 스택이 그 함수에서 끊긴다.
 * 그때는 바로 앞에 적힌 이벤트 줄로 '어느 이벤트를 누가 냈나'를 잇는다
 */
function eventVia(entry) {
    if (!entry.stack.some(line => spotOf(line).startsWith('lib/eventemitter.js'))) return '';
    for (let i = log.indexOf(entry) - 1; i >= 0; i--) {
        const e = log[i];
        if (e.ev === 'event' && e.stack?.length) return ` via ${e.name} from ${spotOf(e.stack[0])}`;
    }
    return '';
}

function byOf(entry) {
    if (!entry?.stack?.length) return 'unknown';
    return `${spotOf(entry.stack[0])}${viaOf(entry.stack) || eventVia(entry) || outerOf(entry.stack)}`;
}

function jobStarts() {
    const starts = [];
    log.forEach((e, i) => {
        const press = e.ev === 'press' && e.kind === 'first' && (e.state === 'none' || e.state === null);
        const shown = e.ev === 'bar' && e.start;
        if (!press && !shown) return;
        // 누른 바로 뒤에 뜬 진행 줄은 그 누름의 일이다
        const prev = starts.length ? log[starts[starts.length - 1]] : null;
        if (shown && prev && prev.ev === 'press' && e.ms - prev.ms < 3000 && !log.slice(starts[starts.length - 1] + 1, i).some(x => x.ev === 'bar' && x.start)) return;
        starts.push(i);
    });
    return starts;
}

const isAttach = e => e.ev === 'set' && e.key === 'display_text' && /^string [1-9]/.test(e.len) && String(e.slot).split('+').includes('extra');
const isSwipeAttach = e => e.ev === 'set' && e.key === 'display_text' && /^string [1-9]/.test(e.len) && /^swipe \d+$/.test(String(e.slot));

function endOf(e) {
    if (e.ev === 'done') return e.stopped ? 'stopped' : 'done';
    if (e.ev === 'console' && e.reason) return `cancel ${e.reason}`;
    if (e.ev === 'console' && e.kind !== 'error' && e.error) return e.error.cancelled ? `cancel ${e.error.reason ?? '?'}` : 'error';
    if (e.ev !== 'toast') return null;
    for (const [end, word] of Object.entries(END_WORDS)) if (e.has.includes(word)) return end;
    const cancel = Object.keys(CANCEL_WORDS).find(word => e.has.includes(word));
    if (cancel) return `cancel ${CANCEL_WORDS[cancel]}`;
    return null;
}

// 그만둔 까닭 → 그 까닭을 만든 바뀜(앞의 것부터 찾는다: 글이 바뀐 곳이 편집 이벤트를 낸 곳보다 낫다)
const isMes = e => e.ev === 'mes';
const CAUSES = {
    text: [isMes],
    edited: [isMes, e => e.ev === 'event' && e.name === 'MESSAGE_EDITED'],
    swipe: [e => e.ev === 'swipe_id'],
    display: [e => (e.ev === 'set' || e.ev === 'delete') && e.key === 'display_text'],
    gone: [e => e.ev === 'chat'],
    chat: [e => e.ev === 'event' && e.name === 'CHAT_CHANGED'],
};

function causeOf(win, endAt, reason, target) {
    for (const test of CAUSES[reason] ?? []) {
        let any = null;
        for (let i = endAt - 1; i >= 0; i--) {
            const e = win[i];
            if (!test(e)) continue;
            if (!target || !e._o || e._o === target) return e;
            any ??= e;
        }
        if (any) return any;
    }
    return null;
}

/** 붙인 뒤 그 번역이 사라진 첫 바뀜 */
function lossAfter(win, from, obj) {
    for (let i = from + 1; i < win.length; i++) {
        const e = win[i];
        const mine = e._o === obj;
        if (mine && (e.ev === 'delete' || (e.ev === 'set' && !/^string [1-9]/.test(e.len))) && e.key === 'display_text' && String(e.slot).split('+').includes('extra')) return { kind: 'deleted_by', e };
        if (mine && e.ev === 'assign' && e.slot === 'extra' && !(isObject(e.has) && e.has.display_text)) return { kind: 'replaced_extra_by', e };
        if (e.ev === 'chat' && e.lost && (e._o === obj || !e._o)) return { kind: 'replaced_by', e };
    }
    return null;
}

function firstState(index) {
    return document.querySelector(`#chat > .mes[mesid="${index}"] .btr-button-first`)?.dataset.state ?? null;
}

/** 한 일의 기록에서 누름 · 끝 · 붙임 자리를 찾는다 */
function scanJob(win) {
    const press = win[0]?.ev === 'press' ? win[0] : null;
    let endAt = -1, end = null;
    for (let i = win.length - 1; i >= 0 && !end; i--) { const kind = endOf(win[i]); if (kind) { end = kind; endAt = i; } }
    let attachAt = -1;
    for (let i = win.length - 1; i >= 0; i--) if (isAttach(win[i])) { attachAt = i; break; }
    return { press, pressed: press?.mes ?? null, end, endAt, attachAt, swipeAttach: win.find(isSwipeAttach) };
}

/** 누른 화면의 메시지가 채팅 배열의 그 번호 메시지가 아니었으면(화면 번호와 배열 번호가 어긋남) 그 판정, 아니면 null */
function mismatchVerdict(win, { press, pressed, attachAt }) {
    const mismatch = press && (press.dom_diff?.length || press.dom_dup > 1 || (press.dom_last !== null && press.dom_last !== press.chat_len - 1));
    if (!mismatch) return null;
    const attached = attachAt >= 0 ? win[attachAt].mes : null;
    // 어긋나게 만든 것: 누르기 전 마지막으로 채팅 배열을 바꾼 곳
    let shift = null;
    for (let i = log.indexOf(press) - 1; i >= 0 && !shift; i--) if (log[i].ev === 'chat') shift = log[i];
    const after = shift ? `, after ${shift.op} ${byOf(shift)}` : '';
    return attached !== null ? `attached_to_other_mes: screen mes ${pressed} is not chat[${pressed}], attached ${attached}${after}` : `screen_mes_mismatch: screen mes ${pressed} is not chat[${pressed}]${after}`;
}

/** 붙이기 전에 끝난 일(취소 · 멈춤 · 옮김 · 스와이프 · 못 붙임)이면 그 판정, 붙였으면 null */
function unattachedVerdict(win, { press, end, endAt, attachAt, swipeAttach }, last) {
    if (end?.startsWith('cancel ') && endAt > attachAt) {
        const reason = end.slice(7);
        const cause = causeOf(win, endAt, reason, press?._o ?? null);
        return `cancelled: ${reason}${cause ? ` by ${byOf(cause)}` : ''}`;
    }
    if (end === 'stopped' && attachAt < 0) return 'stopped_by_user';
    if (end === 'away') return 'set_aside_other_chat';
    if (end === 'swiped' || (swipeAttach && attachAt < 0)) return `attached_to_swipe_copy: ${swipeAttach?.slot ?? 'swipe ?'} of mes ${swipeAttach?.mes ?? '?'}`;
    if (attachAt < 0) {
        if (end === 'error') return 'error';
        if (end === 'done') return 'no_attach_seen';
        return last && barLast !== null ? 'running' : 'no_attach_seen';
    }
    return null;
}

/** 붙인 뒤: 다른 메시지에 붙었나, 붙인 것이 지워지거나 바뀌었나, 화면에 다시 그려졌나 */
function attachedResult(win, { press, pressed, attachAt }, last) {
    const attach = win[attachAt], obj = attach._o, at = attach.mes;
    const out = (rest) => ({ attached: at, ...rest });
    if (press && ((pressed !== null && pressed !== at) || (press._o && press._o !== obj))) {
        return out({ verdict: `attached_to_other_mes: pressed ${pressed} attached ${at}` });
    }
    const loss = lossAfter(win, attachAt, obj);
    const chat = ctx().chat, now = chat.indexOf(obj);
    if (loss) {
        // 다시 읽은 새 객체에 번역이 들어 있으면(저장된 뒤 다시 읽음) 보이는 데는 문제가 없다
        if (last && loss.kind === 'replaced_by' && now < 0 && translated(chat[at])) return out({ verdict: 'attached_ok', note: `reloaded_by ${byOf(loss.e)}` });
        return out({ verdict: `${loss.kind} ${byOf(loss.e)}` });
    }
    // 붙인 뒤 다른 번호의 메시지에서 '번역 수정 · 지우기 · 번역'을 눌렀고 그 메시지엔 번역이 없음
    const wrong = win.slice(attachAt + 1).find(e => e.ev === 'press' && ['first', 'edit', 'erase', 'text-tap'].includes(e.kind) && e.is_attached === false && !(isObject(e.tr) && e.tr.display_text));
    if (wrong) return out({ verdict: `attached_to_other_mes: pressed ${wrong.mes} attached ${wrong.attached_at}` });
    if (!last) return out({ verdict: 'attached_ok' });
    if (now < 0) return out({ verdict: translated(chat[at]) ? 'attached_ok' : 'replaced_by unknown' });
    if (!translated(obj)) return out({ verdict: 'deleted_by unknown' });
    if (firstState(now) === 'none') return out({ verdict: 'not_redrawn', now });
    return out({ verdict: 'attached_ok', ...(now !== at ? { now } : {}) });
}

/** 한 일(누름부터 다음 누름 전까지)의 판정 */
function judge(win, last) {
    const s = scanJob(win);
    const head = { mes: s.pressed, end: s.end };
    const mismatch = mismatchVerdict(win, s);
    if (mismatch) return { ...head, verdict: mismatch };
    const early = unattachedVerdict(win, s, last);
    if (early) return { ...head, verdict: early };
    return { ...head, ...attachedResult(win, s, last) };
}
function judgeAll() {
    if (!withTr) return { verdict: 'translator_off', jobs: [] };
    const starts = jobStarts();
    if (!starts.length) {
        // 누름 없이 붙은 것(자동 번역 · 채팅 전부 번역)만 있으면 기록 전체를 한 일로 본다
        if (!log.some(isAttach) && !log.some(e => endOf(e))) return { verdict: 'no_translation_seen', jobs: [] };
        starts.push(0);
    }
    const jobs = starts.map((s, k) => judge(log.slice(s, starts[k + 1] ?? log.length), k === starts.length - 1));
    const lines = jobs.slice(-6).map((j, k, list) => `${jobs.length - list.length + k + 1} mes ${j.mes ?? j.attached ?? '?'}: ${j.verdict}${j.note ? ` (${j.note})` : ''}`);
    // 맨 위 판정: 문제가 난 마지막 일. 없으면 마지막 일
    const bad = [...jobs].reverse().find(j => !['attached_ok', 'running'].includes(j.verdict));
    return { verdict: (bad ?? jobs[jobs.length - 1]).verdict, jobs: lines };
}

// ── 결과 ──

/** 글의 형식: 글은 한 글자도 담지 않고 길이와 개수만 */
const count = (text, re) => (text.match(re) || []).length;
const shape = text => (typeof text === 'string' ? {
    len: text.length,
    lines: count(text, /\n/g) + 1,
    paragraphs: text.split(/\n\s*\n/).filter(part => part.trim()).length,
    tags: count(text, /<[a-zA-Z/!][^>]*>/g),
    details: count(text, /<details/gi),
    code_fences: count(text, /```/g),
    starts_with_tag: /^\s*</.test(text),
} : size(text));

const keysOf = extra => (isObject(extra) ? Object.keys(raw(extra)) : size(extra));
const shortName = value => (typeof value === 'string' ? value.slice(0, 80) : value ?? null);

function shapes() {
    const chat = ctx().chat, out = [];
    for (let i = chat.length - 1; i >= 0 && out.length < 5; i--) {
        const m = chat[i];
        if (!isObject(m) || m.is_user) continue;
        const sid = m.swipe_id, extra = raw(m.extra);
        const el = document.querySelector(`#chat > .mes[mesid="${i}"]`);
        out.push({
            mes: i,
            is_system: m.is_system ?? null,
            swipe_id: sid ?? null,
            swipes: Array.isArray(m.swipes) ? m.swipes.length : null,
            swipe_is_mes: Array.isArray(m.swipes) ? m.swipes[sid ?? 0] === m.mes : null,
            mes_len: typeof m.mes === 'string' ? m.mes.length : null,
            extra_keys: keysOf(extra),
            swipe_info_extra_keys: Array.isArray(m.swipe_info) ? m.swipe_info.map(entry => (isObject(entry) ? keysOf(entry.extra) : size(entry))) : null,
            ...(withTr ? { translation: watchedKeys(extra) } : {}),
            api: shortName(extra?.api),
            dom: el ? { ...(withTr ? { state: el.querySelector('.btr-button-first')?.dataset.state ?? null } : {}), text_len: el.querySelector('.mes_text')?.textContent?.length ?? null, diff: domDiff(el, m) } : null,
            shape: shape(m.mes),
        });
    }
    return out;
}

async function getJson(url) {
    try { const r = await fetch(url, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
}

function thirdPartyFolders() {
    const out = new Set();
    for (const script of document.querySelectorAll('script[src*="/scripts/extensions/third-party/"]')) {
        const found = decodeURIComponent(script.getAttribute('src') || '').match(/\/scripts\/extensions\/third-party\/([^/]+)\//);
        if (found) out.add(found[1]);
    }
    return [...out];
}

/** 휴대폰인지와 브라우저 분류만 */
function device() {
    const ua = navigator.userAgent;
    const phone = /Mobi|Android|iPhone|iPad/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
    const browser = /Firefox\/|FxiOS/.test(ua) ? 'firefox' : /Chrome\/|CriOS|Edg\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
    return `${phone ? 'phone' : 'pc'} ${browser}`;
}

/** 이 브라우저의 스택 형식과, 이 파일이 그 형식을 읽을 수 있는지(못 읽으면 '누가'가 빈다) */
function stackCheck() {
    const sample = (function probe() { return String(new Error().stack || ''); })();
    const lines = sample.split('\n').map(s => s.trim()).filter(Boolean);
    const form = lines.some(s => s.startsWith('at ')) ? 'v8' : lines.some(s => /@/.test(s)) ? 'at-sign' : 'other';
    const frames = lines.map(frameOf).filter(Boolean);
    return { form, readable: frames.length > 0, self_skipped: frames.length > 0 && frames[0].mine };
}

let versions = { sillytavern: null, breeze: null };

async function readVersions() {
    const [st, manifest] = await Promise.all([getJson('/version'), getJson(new URL('../manifest.json', import.meta.url).href)]);
    versions = { sillytavern: st?.pkgVersion ?? null, breeze: manifest?.version ?? null };
}

let about = () => ({});

function report() {
    const settings = ctx().extensionSettings || {};
    let judged;
    try { judged = judgeAll(); } catch (error) { judged = { verdict: `report_error ${String(error?.name)}`, jobs: [] }; }
    const chat = ctx().chat, last = lastMesEl();
    let more = {};
    try { more = about() || {}; } catch { /* 없으면 뺀다 */ }
    return {
        verdict: judged.verdict,
        jobs: judged.jobs,
        diag: FORMAT,
        sillytavern: versions.sillytavern,
        breeze: versions.breeze,
        device: device(),
        stack_check: stackCheck(),
        third_party: thirdPartyFolders().filter(f => f !== OWN_FOLDER),
        features_on: Array.isArray(more.features) ? more.features : null,
        paused: more.paused ?? null,
        translator: withTr,
        recording: on,
        recorded_ms: Math.round((on ? performance.now() : endedAt) - startedAt),
        ...(withTr ? {
            core_translate_on: Array.isArray(settings.disabledExtensions) ? !settings.disabledExtensions.includes('translate') : null,
            core_translate_auto: settings.translate?.auto_mode ?? null,
            bar_now: barLast,
        } : {}),
        chat_len: Array.isArray(chat) ? chat.length : null,
        dom_last_mesid: last ? Number(last.getAttribute('mesid')) : null,
        last_ai_messages: shapes(),
        log_dropped: dropped,
        log,
    };
}

// ── 밖에서 부르는 것 ──

/**
 * 기록을 시작한다. translator: 번역 기능이 켜져 있나(번역 전용 감시를 걸지), describe: 결과에 넣을 breeze 상태({ features, paused })
 */
export function startRecording({ translator = false, describe = null } = {}) {
    if (on) return;
    log = []; dropped = 0; startedAt = performance.now(); endedAt = 0;
    toTarget = new WeakMap(); toProxy = new WeakMap(); where = new WeakMap();
    hooked = new Map(); wrappedArrays = new Map(); indexSlots = new Map(); undo = [];
    chatArr = null; knownLen = 0; busy = 0; lastAttach = null; barLast = null; bar = null;
    withTr = Boolean(translator);
    about = typeof describe === 'function' ? describe : () => ({});
    on = true;
    const steps = withTr
        ? [patchClone, patchToasts, patchConsole, listenPageErrors, patchEvents, listenPresses, hookChat, watchBar, patchSound]
        : [patchToasts, patchConsole, listenPageErrors, patchEvents, hookChat, patchSound];
    for (const step of steps) {
        try { step(); } catch (error) { note({ ev: 'report-error', step: step.name, text: String(error?.name) }); }
    }
    note({ ev: 'start', chat: ctx().chat?.length ?? null, translator: withTr });
    readVersions();
}

/** 기록을 끝내고 감싼 것을 모두 되돌린다. 되돌리지 못한 것(그 위에 다른 코드가 또 감쌈) 수를 돌려준다 */
export function stopRecording() {
    if (!on) return 0;
    note({ ev: 'stop' });
    endedAt = performance.now();
    on = false;
    let left = 0;
    try { unhookIndices(); } catch { /* 아래를 이어서 */ }
    try { unwrapArrays(); } catch { /* 아래를 이어서 */ }
    try { unwatchAll(); } catch { /* 아래를 이어서 */ }
    try { unproxyChat(); } catch { /* 아래를 이어서 */ }
    for (const back of undo.reverse()) {
        try { if (!back()) left++; } catch { left++; }
    }
    undo = [];
    chatArr = null;
    return left;
}

/** 창에 쓰는 상태: 기록 중인지, 기록한 시간(ms), 적은 줄 수 */
export function recordingState() {
    return { on, has: log.length > 0, ms: startedAt ? Math.round((on ? performance.now() : endedAt) - startedAt) : 0, count: log.length + dropped };
}

/** 결과 글(JSON 한 줄) */
export function reportText() {
    try { return JSON.stringify(report()); } catch (error) { return JSON.stringify({ verdict: 'report_error', report_error: String(error?.name), log }); }
}
