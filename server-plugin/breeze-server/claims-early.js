/* breeze claims-early */
// 자리 장부(lib/claims.js)의 받침: 확장보다 먼저 돌아야 보이는 것을 적어 둔다. 서버 플러그인이 페이지의 첫 스크립트 맨 앞에 붙인다(client-patches.mjs).
// ① 칸에 붙는 브라우저 신호(addEventListener): 페이지에서는 붙은 신호 목록을 읽을 길이 없어서, 남의 확장이 breeze 가 맡은 칸의
//    누르기를 신호로 가로채도 못 봤다. 칸(Element)에 붙는 것만, 붙인 함수 그대로 적는다(호출 기록은 안 남겨 비용이 거의 없음).
//    떼면 같이 지우고, 칸이 없어지면 기록도 같이 사라진다(WeakMap).
// ② 맨 아래 fetch: breeze 가 맡은 주소(watch 로 적은 것)의 요청이 breeze 를 거치지 않고 내려왔는지. breeze 감싸개가 요청을 받을 때
//    표(ticket)를 하나 두고, 여기서 하나 쓴다. 표 없이 내려온 요청만 호출 기록을 남겨 알린다. 적은 주소가 없으면 하는 일 없음.
// ③ 확장 칸의 주인: 실리태번은 확장 설정 칸(#extensions_settings, #extensions_settings2)에 들어온 칸이 어느 확장 것인지 남기지 않는다.
//    칸이 들어오는 순간의 호출 기록에서 /scripts/extensions/<폴더>/ 파일을 찾아 그 칸에 확장 이름을 적는다(처음 넣은 쪽만).
//    이미 페이지에 있던 것을 옮겨 넣은 것은 새로 만든 칸이 아니라 적지 않는다(칸 순서를 바꾸는 확장이 주인으로 적혔음).
//    실리태번 기본 확장은 index.html 에 미리 있는 빈 자리(#regex_container 등) 안에 칸을 넣어서, 칸 자리 바로 아래 자리에 들어올 때도 그 자리에 적는다.
//    칸을 JS 글로 만들든 HTML 파일을 받아 만들든 넣는 코드는 그 확장 것이라 같다. 호출 기록은 칸 자리에 새 칸이 들어올 때만 읽는다.
(() => {
    if (globalThis[Symbol.for('breeze.listenersOf')] || typeof EventTarget === 'undefined') return;
    const P = EventTarget.prototype, add = P.addEventListener, remove = P.removeEventListener;
    const seen = new WeakMap();
    const captureOf = (options) => (typeof options === 'boolean' ? options : !!(options && options.capture));
    const isElement = (target) => typeof Element !== 'undefined' && target instanceof Element;
    P.addEventListener = function addEventListener(type, fn, options) {
        try {
            if (fn && isElement(this)) {
                let list = seen.get(this);
                if (!list) seen.set(this, list = []);
                const capture = captureOf(options);
                if (!list.some(x => x.type === type && x.fn === fn && x.capture === capture)) list.push({ type, fn, capture });
            }
        } catch { /* 적지 못해도 신호는 그대로 붙임 */ }
        return add.call(this, type, fn, options);
    };
    P.removeEventListener = function removeEventListener(type, fn, options) {
        try {
            const list = seen.get(this);
            if (list) {
                const capture = captureOf(options);
                const i = list.findIndex(x => x.type === type && x.fn === fn && x.capture === capture);
                if (i >= 0) list.splice(i, 1);
            }
        } catch { /* 지우지 못해도 신호는 그대로 뗌 */ }
        return remove.call(this, type, fn, options);
    };
    /** 그 칸에 붙어 있는 브라우저 신호들: [{ type, fn, capture }] */
    globalThis[Symbol.for('breeze.listenersOf')] = (el) => (seen.get(el) || []).slice();

    const baseFetch = globalThis.fetch;
    if (typeof baseFetch !== 'function') return;
    const watchers = new Map();   // 주소(경로) → Set<{ tickets, onBypass }>
    const pathOf = (input) => {
        const raw = typeof input === 'string' ? input : (input && input.url) || String(input || '');
        if (!raw.includes('/api/')) return '';
        const url = new URL(raw, location.href);
        return url.origin === location.origin ? url.pathname : '';
    };
    globalThis.fetch = function fetch(input, init) {
        if (watchers.size) {
            try {
                const list = watchers.get(pathOf(input));
                let stack = null;
                for (const w of list || []) {
                    if (w.tickets > 0) { w.tickets--; continue; }
                    if (stack === null) {   // 기본 10줄이면 실리태번 줄까지 안 닿을 때가 있어 이때만 늘림
                        const limit = Error.stackTraceLimit;
                        Error.stackTraceLimit = 60;
                        stack = new Error().stack || '';
                        Error.stackTraceLimit = limit;
                    }
                    w.onBypass(stack);
                }
            } catch { /* 보지 못해도 요청은 그대로 보냄 */ }
        }
        return baseFetch.apply(this, arguments);
    };
    /**
     * 주소들을 지켜본다. onBypass(호출 기록): breeze 를 거치지 않고 내려온 요청마다.
     * @returns {{ pass(input): void, stop(): void }} pass: breeze 감싸개가 그 주소 요청을 받았을 때 부른다(표 하나)
     */
    globalThis[Symbol.for('breeze.fetchWatch')] = (paths, onBypass) => {
        const w = { tickets: 0, onBypass };
        for (const p of paths) { if (!watchers.has(p)) watchers.set(p, new Set()); watchers.get(p).add(w); }
        return {
            pass(input) { try { if (paths.includes(pathOf(input))) w.tickets++; } catch { /* 주소를 못 읽으면 표 없음 */ } },
            stop() { for (const p of paths) { const s = watchers.get(p); s?.delete(w); if (s && !s.size) watchers.delete(p); } },
        };
    };
})();

(() => {
    const KEY = Symbol.for('breeze.slotOwnerOf');
    if (globalThis[KEY] || typeof Element === 'undefined') return;
    const SLOTS = new Set(['extensions_settings', 'extensions_settings2']);
    const owners = new WeakMap();   // 칸 → 확장 이름(third-party/<폴더> 또는 기본 확장 <폴더>)
    const order = new WeakMap();    // 칸 → 적은 차례(한 확장이 칸을 여럿 만들었을 때 먼저 만든 칸을 가리려고)
    let count = 0;
    const note = (el, who) => { owners.set(el, who); order.set(el, ++count); };
    const FILE = /\/scripts\/extensions\/((?:third-party\/)?[^/?#:]+)\//;
    // 가장 안쪽(칸을 넣은 코드에 가까운) 확장 파일. 못 찾으면 ''
    function ownerNow() {
        const limit = Error.stackTraceLimit;
        Error.stackTraceLimit = 60;
        const stack = new Error().stack || '';
        Error.stackTraceLimit = limit;
        for (const line of stack.split('\n')) {
            const m = line.match(FILE);
            if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
        }
        return '';
    }
    const isSlot = (el) => !!el && el.nodeType === 1 && SLOTS.has(el.id);
    // 칸 자리, 또는 칸 자리 바로 아래 아직 주인 모르는 자리에 무엇을 넣는 함수를 감싼다
    function watch(proto, name) {
        const base = proto[name];
        if (typeof base !== 'function') return;
        proto[name] = function (...args) {
            const slot = isSlot(this);
            if (!slot && !(isSlot(this.parentNode) && !owners.has(this))) return base.apply(this, args);
            const had = slot ? new Set(this.children) : null;
            const moved = args.some(a => a instanceof Node && a.isConnected);   // 옮겨 넣기(새로 만든 칸이 아님)
            const out = base.apply(this, args);
            if (moved) return out;
            try {
                if (!slot) {
                    const who = ownerNow();
                    if (who) note(this, who);
                    return out;
                }
                let who = null;
                for (const el of this.children) {
                    if (had.has(el) || owners.has(el)) continue;
                    who ??= ownerNow();
                    if (who) note(el, who);
                }
            } catch { /* 적지 못해도 칸은 그대로 들어감 */ }
            return out;
        };
    }
    watch(Node.prototype, 'appendChild');
    watch(Node.prototype, 'insertBefore');
    for (const name of ['append', 'prepend', 'insertAdjacentHTML', 'insertAdjacentElement']) watch(Element.prototype, name);
    /** 확장 칸 자리의 칸 하나를 넣은 확장 이름. 모르면 '' */
    globalThis[KEY] = (el) => owners.get(el) || '';
    /** 그 칸을 적은 차례(작을수록 먼저 만든 칸). 모르면 Infinity */
    globalThis[Symbol.for('breeze.slotOrderOf')] = (el) => order.get(el) ?? Infinity;
})();
