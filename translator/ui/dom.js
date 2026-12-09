// 번역기 화면 쪽(ui/, screen/)이 같이 쓰는 작은 도우미. 파일마다 따로 두던 같은 함수를 한 곳에 모았다.

/** 요소 만들기: props 의 class 는 className, text 는 글, aria-* 는 값 그대로 글로, 나머지는 속성(true 는 빈 값, null · false 는 뺀다) */
export function el(tag, props = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (key.startsWith('aria-') && value != null) { node.setAttribute(key, String(value)); continue; }
        if (value == null || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else node.setAttribute(key, value === true ? '' : String(value));
    }
    node.append(...kids.flat().filter(kid => kid != null && kid !== false));
    return node;
}

/** Font Awesome 아이콘을 HTML 글로(화면을 글로 짜는 곳) */
export const iconHtml = (name, cls = '') => `<i class="fa-solid fa-${name}${cls ? ` ${cls}` : ''}" aria-hidden="true"></i>`;
/** Font Awesome 아이콘을 요소로(화면을 요소로 짜는 곳) */
export const iconNode = (name, cls = '') => el('i', { class: `fa-solid fa-${name} ${cls}`.trim(), 'aria-hidden': 'true' });

/** 판 화면이 넘겨받은 api 에서 실리태번 getContext() 를 꺼낸다(함수로 받든 값으로 받든) */
export const contextOf = api => (typeof api.context === 'function' ? api.context() : api.context ?? SillyTavern.getContext());

/** 알림 한 줄. kind: info · warning · error · success */
export const toast = (text, kind = 'info', options = { timeOut: 3500 }) => globalThis.toastr?.[kind]?.(text, '', options);

/** 채팅에 그려진 그 메시지의 본문 칸(없으면 null) */
export const messageBody = id => document.querySelector(`#chat > .mes[mesid="${id}"] .mes_text`);

/** 실리태번 정규식 기능(regex/engine.js). 못 불러오면 null */
export const regexEngine = () => import('/scripts/extensions/regex/engine.js').catch(() => null);

const watchers = new WeakMap();   // 지켜보는 요소 → Map(옵션 열쇠 → { observer, fns })
/**
 * 한 요소 아래의 바뀜(subtree · childList, 고르면 characterData)을 여러 곳이 같이 듣는다. 감시(MutationObserver)는 요소와 옵션마다 하나만 둔다.
 * fn(records) 은 붙인 차례대로 불리고, 하나가 오류를 내도 나머지는 불린다. 돌려준 함수를 부르면 그 fn 만 떼고, 남은 것이 없으면 감시를 끊는다.
 */
export function watchSubtree(target, fn, { characterData = false, shown = false } = {}) {
    const key = (characterData ? 'text' : 'nodes') + (shown ? '+shown' : '');
    let byKey = watchers.get(target);
    if (!byKey) watchers.set(target, (byKey = new Map()));
    let entry = byKey.get(key);
    if (!entry) {
        const fns = new Set();
        // iframe 안의 요소는 그 창의 MutationObserver 로 지켜본다
        const Observer = target.ownerDocument?.defaultView?.MutationObserver ?? MutationObserver;
        const observer = new Observer(records => {
            for (const each of [...fns]) {
                try { each(records); } catch (error) { (globalThis.reportError ?? console.error)(error); }
            }
        });
        // shown: 숨긴 칸이 드러나는 바뀜(hidden, class, style 속성)도 듣는다. 잠금을 풀거나 탭을 누르면 칸을 보이기만 하는 화면이 있다
        observer.observe(target, { subtree: true, childList: true, characterData, ...(shown ? { attributes: true, attributeOldValue: true, attributeFilter: ['hidden', 'class', 'style'] } : {}) });
        entry = { observer, fns };
        byKey.set(key, entry);
    }
    const own = entry;
    own.fns.add(fn);
    return () => {
        own.fns.delete(fn);
        if (own.fns.size || byKey.get(key) !== own) return;
        own.observer.disconnect();
        byKey.delete(key);
    };
}

const frameOffs = new Map();   // iframe 요소 → 그 안 문서에 붙인 감시를 떼는 함수들
/**
 * iframe 안 문서의 요소에 watchSubtree 를 붙이고, 떼는 함수를 그 iframe 에 묶어 둔다: iframe 이 화면에서 떨어지면 dropGone 이 뗀다.
 * 메시지가 다시 그려지거나 채팅이 바뀌어 사라진 iframe 의 감시와, 그 감시가 붙잡은 함수를 남기지 않으려고.
 */
export function watchIn(frame, target, fn, options) {
    const off = watchSubtree(target, fn, options);
    if (!frameOffs.has(frame)) frameOffs.set(frame, []);
    frameOffs.get(frame).push(off);
    return off;
}

/** 화면에서 떨어진 iframe 에 watchIn 으로 붙인 감시를 뗀다(#chat 이 다시 그려질 때와 채팅이 바뀔 때 상태창 번역이 부른다) */
export function dropGone() {
    for (const [frame, offs] of frameOffs) {
        if (frame.isConnected) continue;
        for (const off of offs) off();
        frameOffs.delete(frame);
    }
}
