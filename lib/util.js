// 여러 기능이 같이 쓰는 작은 도우미. 기능마다 따로 짜던 것을 한 곳에 모았다.

/** HTML 에 넣을 글: & < > " ' 를 바꾼다(속성 값 안에서도 안전하게 작은따옴표까지). null · undefined 는 빈 글 */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 한글 비교용: 조합형(NFD)으로 저장된 이름도 같은 글로 보이게 NFC 로 */
export const nfc = (s) => String(s ?? '').normalize('NFC');

/** 요청 주소에서 앞의 http(s)://호스트 와 뒤의 ?물음을 뗀 경로 */
export const urlPath = (url) => String(url ?? '').replace(/^https?:\/\/[^/]+/, '').split('?')[0];

/** 브라우저가 쉴 때 부른다. requestIdleCallback 이 없으면(사파리) fallbackMs 뒤에 */
export function idle(fn, { timeout, fallbackMs = 50 } = {}) {
    if (typeof window.requestIdleCallback === 'function') return requestIdleCallback(fn, timeout ? { timeout } : undefined);
    return setTimeout(fn, fallbackMs);
}

/** ms 만큼 기다린다 */
export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** localStorage 읽기: 막혀 있거나(사생활 모드) 글이 깨졌으면 fallback */
export function readStore(key, fallback = null) {
    try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
}

/** localStorage 쓰기: 막혀 있거나 꽉 찼으면 조용히 넘긴다(편의용 기억이라 잃어도 동작은 같다) */
export function writeStore(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

/**
 * 마지막에 고른 것처럼 이 브라우저에만 남길 값. 기능 설정에 두면 고를 때마다 설정 파일 전체를 다시 저장하게 된다.
 * 설정(options[name])에 적던 버전에서 넘어온 값은 한 번 옮기고 지운다(지운 것은 다음에 설정을 저장할 때 같이 저장됨)
 */
export function rememberHere(key, options, name) {
    let value = readStore(key) ?? options[name] ?? '';
    if (name in options) {
        writeStore(key, value);
        delete options[name];
    }
    return {
        get: () => value,
        set(next) {
            if (next === value) return;
            value = next;
            writeStore(key, next);
        },
    };
}

/** localStorage 의 글 그대로 읽기 · 쓰기(JSON 이 아닌 값을 저장하던 키용) */
export function readStoreText(key, fallback = null) {
    try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
export function writeStoreText(key, text) {
    try { localStorage.setItem(key, String(text)); return true; } catch { return false; }
}

/** fetch 의 요청 몸통(init.body)을 JSON 으로 읽는다. 없거나 JSON 이 아니면 fallback */
export function jsonBodyOf(init, fallback = null) {
    try { return typeof init?.body === 'string' ? JSON.parse(init.body) : fallback; } catch { return fallback; }
}

/** 새 id: 앞머리 + 지금 시각 + 마구 고른 글자 size 개(36진) */
export const newId = (prefix = '', size = 4) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 2 + size)}`;

/** 실리태번이 다 올라온 뒤(APP_READY). 이미 지났으면 실리태번이 바로 불러 줌 */
export function appReady(ctx) {
    const { eventSource, event_types } = ctx;
    return new Promise(done => eventSource.once(event_types.APP_READY, done));
}

/**
 * 확장이 다 켜진 뒤 fn 을 한 번. '확장 나중에 켜기'로 미룬 확장까지(서버 플러그인이 세는 waiting, marks.laterDone), 길어도 LATER_WAIT 까지 기다림.
 * 겹침을 창을 열거나 누르기 전에 미리 알리려고 씀. 돌려주는 것: 그만두기
 */
const LATER_WAIT = 90000;
/** '확장 나중에 켜기'로 미룬 확장이 아직 다 안 켜졌나 */
export function laterPending() {
    const r = globalThis.__breezeExtensionTimes?.();
    return !!r && (!!r.waiting || (r.list.some(x => x.later) && r.marks.laterDone == null));
}
export function whenExtensionsOn(ctx, fn) {
    let off = false, timer = 0;
    appReady(ctx).then(() => {
        const until = Date.now() + LATER_WAIT;
        const look = () => {
            if (off) return;
            const r = globalThis.__breezeExtensionTimes?.();
            if (r && Date.now() < until && laterPending()) { timer = setTimeout(look, 500); return; }
            fn();
        };
        timer = setTimeout(look, 1000);   // 앱 준비 이벤트를 받고 자리를 잡는 확장 몫
    });
    return () => { off = true; clearTimeout(timer); };
}

/** 여러 기능이 같이 쓰는 CSS 를 한 번만 붙이고, 쓰는 기능이 다 끝나야 뗀다(user: 쓰는 기능 이름).
 *  까닭: 프리셋 폴더와 연결 프로필 목록이 같은 CSS 를 다른 id 로 따로 붙여, 둘 다 켜면 같은 CSS 가 두 번 들어갔음*/
export function shareStyle(id, href, user) {
    let link = document.getElementById(id);
    if (!link) document.head.append(link = Object.assign(document.createElement('link'), { id, rel: 'stylesheet', href }));
    link.dataset[user] = '1';
}
export function unshareStyle(id, user) {
    const link = document.getElementById(id);
    if (!link) return;
    delete link.dataset[user];
    if (!Object.keys(link.dataset).length) link.remove();
}

/** 한 줄은 폴더 하나에만: 두 기기가 같은 것을 서로 다른 폴더로 옮기면 합친 설정에는 두 폴더에 다 들어 있다. 앞 폴더 것만 남긴다(제자리에서) */
export function onlyOneFolder(folders, field) {
    const placed = new Set();
    for (const folder of folders) folder[field] = folder[field].filter(key => !placed.has(key) && placed.add(key));
}
