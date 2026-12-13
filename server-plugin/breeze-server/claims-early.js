/* breeze claims-early */
// 자리 장부(lib/claims.js)의 받침: 확장보다 먼저 돌아야 보이는 것을 적어 둔다. 서버 플러그인이 페이지의 첫 스크립트 맨 앞에 붙인다(client-patches.mjs).
// ① 칸에 붙는 브라우저 신호(addEventListener): 페이지에서는 붙은 신호 목록을 읽을 길이 없어서, 남의 확장이 breeze 가 맡은 칸의
//    누르기를 신호로 가로채도 못 봤다. 칸(Element)에 붙는 것만, 붙인 함수 그대로 적는다(호출 기록은 안 남겨 비용이 거의 없음).
//    떼면 같이 지우고, 칸이 없어지면 기록도 같이 사라진다(WeakMap).
// ② 맨 아래 fetch: breeze 가 맡은 주소(watch 로 적은 것)의 요청이 breeze 를 거치지 않고 내려왔는지. breeze 감싸개가 요청을 받을 때
//    표(ticket)를 하나 두고, 여기서 하나 쓴다. 표 없이 내려온 요청만 호출 기록을 남겨 알린다. 적은 주소가 없으면 하는 일 없음.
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
