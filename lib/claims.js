// 자리 장부: 기능이 맡은 실리태번 자리(칸, 함수)를 적어 두면, 같은 자리를 다른 확장이나 테마도 만지는지 여기서 한꺼번에 본다.
// 전에는 기능마다 '이런 모습이 보이면 겹친 것'을 손으로 짜서, 처음 보는 방식으로 같은 자리를 만지는 쪽은 늘 빠졌다
// (예: 새 칸 없이 CSS 한 줄로 월드인포 고르는 칸을 가로채는 확장). 이제 기능은 맡은 자리와 '걸리면 무엇을 내줄지'만 적는다.
// 행동으로만 드러나는 겹침(스크롤 다툼, 지은 답 등)은 기능마다 짠 감지가 그대로 맡고, 알릴 때 tell() 로 같은 길을 쓴다.
//
// 자리 종류
//   el(선택자나 선택자 목록, 할 일): breeze 가 숨기거나 대신 그리거나 누르기를 가로채는 실리태번 칸.
//       본다: 그 칸의 누르기를 막는 남의 CSS(pointer-events: none), 남의 확장이 그 칸을 통째로 바꿔 끼움(다시 볼 때 견줌), 그 칸을 가로채는 남의 누르기 신호(브라우저 신호는 서버 받침 claims-early.js, jQuery 신호).
//   route(주소 목록, 할 일, 감싼 손잡이): breeze 가 fetch 를 감싸 맡는 실리태번 요청 주소.
//       본다: 실리태번이 보낸 그 주소 요청이 breeze 감싸개를 거치지 않고 맨 아래 fetch 까지 내려옴(서버 받침이 표로 셈).
//       누구: 그 요청 호출 기록에서 맨 아래 fetch 바로 위의 확장. 실리태번이 시작한 요청일 때만(남의 확장이 자기 일로 보낸 요청은 겹침이 아님).
//   fn(객체, 이름, 할 일, 감싼 손잡이): breeze 가 감싸는 실리태번 함수. 감싸기 전에 불러야 원래 값을 잡는다.
//       본다: 우리가 감싸기 전에 이미 다른 쪽이 바꿔 둠(아래 겹), 우리 위에 또 씌움(위 겹, lib/wrap.js 손잡이가 있을 때).
//   여러 확장이 늘 감싸는 공용 길(window.fetch 등)은 겹쳐도 같은 일이 아니라 적지 않는다(그 파일에 '// 자리 안 적음: 이름(까닭)' 한 줄).
// 할 일: { give: 'same' | 'clash' | 'part' | 'notice'(기본), saw: 무엇을 보고 알았는지(사람 말), back, onTaken(who): 내줄 부분 처리 }
// 언제 보나: 적을 때, 적은 뒤 3초와 15초(늦게 켜지는 확장 몫), 테마 CSS 가 바뀔 때, 기능이 recheck() 를 부를 때(그 자리가 열릴 때).
//   늘 지켜보는 감시는 두지 않는다. 한 자리는 한 번 걸리면 다시 보지 않는다(끄고 켜면 새로).
// 알림 세기: 한 기능에서 여러 번 걸리면 센 쪽(쉼 > 물러남 > 일부 쉼 > 겹침)을 남기고 본 것은 이어 붙인다. 이미 더 센 알림이 있으면 덮지 않는다.
// 판정은 lib/who.js 의 isOther: 따로 깐 확장이나 테마만 알린다(실리태번, 실리태번 안 확장, breeze 는 아님).
import { styledBy, fromSource, outerOf, isOther, fromUrl, fromClasses } from './who.js';
import { stackUrls, OWN_ROOT } from './core_caller.js';
import { onThemeCss } from './theme-css.js';

const RANK = { notice: 1, part: 2, clash: 3, same: 4 };
const TAP_EVENTS = ['click', 'mousedown', 'pointerdown', 'touchstart'];
const LATE_CHECKS = [3000, 15000];
const blocksTaps = (v) => String(v).trim() === 'none';

/** 함수 하나의 주인이 따로 깐 확장이나 테마면 그 주인, 아니면 null(handleEvent 객체도 받음) */
async function otherOwner(fn) {
    const f = typeof fn === 'function' ? fn : fn?.handleEvent;
    if (typeof f !== 'function') return null;
    const who = await fromSource(f).catch(() => null);
    return isOther(who) ? who : null;
}

// 신호 함수가 closest('…'), matches('…') 로 자기 칸만 골라 일하는지. 고르는 칸이 모두 그 확장 자신의 칸(클래스 주인이 같음)이고
//   breeze 가 맡은 칸이나 그 위 칸이 아니면 같은 자리로 보지 않는다(예: 채팅 목록에 붙어 자기 이름 바꾸기 버튼 누르기만 받는 신호)
//   누른 자리(event.target)에서 고르는 것이 있으면 그것만 본다: 자기 버튼임을 가린 뒤 그 버튼이 든 줄을 찾는 closest('.줄')까지 세어
//   채팅 파일 창 정리가 잘못 걸렸음(1.9.0, 1.9.1)
const PICKS = /(\.target\??)?\.(?:closest|matches)\(\s*(['"`])((?:(?!\2)[^\\$]|\\.)+)\2\s*\)/g;
const PICK_CALLS = /(\.target\??)?\.(?:closest|matches)\(/g;
const sameWho = (a, b) => !!a && !!b && (a.folder || a.name) === (b.folder || b.name);
async function onlyOwnPicks(fn, who, claimed) {
    const f = typeof fn === 'function' ? fn : fn?.handleEvent;
    let src = '';
    try { src = Function.prototype.toString.call(f); } catch { return false; }
    const calls = [...src.matchAll(PICK_CALLS)], byTarget = calls.some(m => m[1]);
    const sels = [...src.matchAll(PICKS)].filter(m => m[1] || !byTarget).map(m => m[3]);
    // 고르는 선택자를 모두 글자로 읽을 수 있을 때만(변수나 \${} 로 만든 선택자가 섞이면 모름)
    if (!sels.length || sels.length !== calls.filter(m => m[1] || !byTarget).length) return false;
    for (const sel of sels) {
        for (const c of claimed) {
            if (safeMatches(c, sel) || safeClosest(c, sel)) return false;   // breeze 칸이나 그 위 칸을 고름
            let inside = [];
            try { inside = [...c.querySelectorAll(sel)].slice(0, 20); } catch { return false; }
            for (const m of inside) if (!sameWho(await fromClasses(m).catch(() => null), who)) return false;
        }
    }
    return true;
}
const safeClosest = (el, sel) => { try { return !!el.parentElement?.closest(sel); } catch { return false; } };

/**
 * 그 칸의 누르기를 가로채는 남의 신호의 주인(없으면 null).
 *   브라우저 신호: 서버 플러그인이 첫 스크립트에 붙인 받침(claims-early.js)이 적은 것. 칸 자신은 다 보고, 위 칸(body 아래까지)은 칸보다 먼저 받는 capture 만
 *     (위 칸에 그냥 붙은 신호는 다른 일에 반응하는 경우가 많아 같은 자리로 보지 않음). 받침이 없으면(옛 서버 플러그인) 건너뜀
 *   jQuery 신호: 칸 자신에 붙은 것, 위 칸에서 이 칸을 고른 위임 신호
 */
// 위 칸의 capture 신호는 누름을 실제로 멈추는 것만 가로채기로 본다. 어느 창을 열었는지 적기만 하는 신호(예: 상단 창 묶음 전체에 붙어 구경만 하는 것)도
//   맡은 칸의 누름을 먼저 받아서, 전에는 그것만으로 기능이 쉬었음(1.9.0, 1.9.1). 다른 함수에 넘겨 멈추는 신호는 글로 알 수 없어 겹침으로 보지 않음
const STOPS_TAP = /\b(?:preventDefault|stopPropagation|stopImmediatePropagation)\b/;
function stopsTap(fn) {
    const f = typeof fn === 'function' ? fn : fn?.handleEvent;
    try { return STOPS_TAP.test(Function.prototype.toString.call(f)); } catch { return false; }
}
// given: 같은 기능이 걸리면 그 부분만 내주기로 한 칸들(give: 'part'). 그 칸을 감싼 칸의 capture 신호는 그 칸 몫으로 이미 알리므로 여기서 또 세지 않음
async function tapOwner(el, claimed = [el], given = []) {
    const listenersOf = globalThis[Symbol.for('breeze.listenersOf')];
    const $data = globalThis.jQuery?._data;
    for (let node = el, self = true; node && node !== document.body && node !== document.documentElement; node = node.parentElement, self = false) {
        for (const x of listenersOf?.(node) || []) {
            if (!TAP_EVENTS.includes(x.type) || (!self && !(x.capture && stopsTap(x.fn)))) continue;
            if (x.capture && given.some(g => g !== node && node.contains(g))) continue;
            const who = await otherOwner(x.fn);
            if (who && !(await onlyOwnPicks(x.fn, who, claimed))) return who;
        }
        const events = $data?.(node, 'events');
        for (const type of events ? TAP_EVENTS : []) {
            for (const h of events[type] || []) {
                if (self ? h.selector : !(h.selector && safeMatches(el, h.selector))) continue;
                const who = await otherOwner(h.handler);
                if (who && !(await onlyOwnPicks(h.handler, who, claimed))) return who;
            }
        }
    }
    return null;
}
const safeMatches = (el, sel) => { try { return el.matches(sel); } catch { return false; } };

/**
 * breeze 를 거치지 않고 내려온 요청의 호출 기록 → 가로챈 확장(아니면 null).
 * 위(가까운 쪽)부터 실리태번 라이브러리 줄(/lib/: 받침도 여기)은 건너뛰고, 처음 만나는 줄이 남의 확장이어야 하고,
 * 그 아래 어딘가에 실리태번 본체 줄이 있어야 한다(실리태번이 시작한 요청). breeze 줄이 먼저면 breeze 가 스스로 보낸 것
 */
async function bypassOwner(stack) {
    const urls = stackUrls(stack).filter(u => !/^https?:\/\/[^/]+\/lib\//.test(u));
    const first = urls[0];
    if (!first || first.includes(OWN_ROOT)) return null;
    const who = await fromUrl(first).catch(() => null);
    if (!isOther(who)) return null;
    for (const u of urls.slice(1)) { if (!u.includes(OWN_ROOT) && (await fromUrl(u).catch(() => null))?.kind === 'core') return who; }
    return null;
}

// 선택자마다 첫 칸만 본다: CSS 규칙은 같은 선택자의 칸에 똑같이 걸리고, 월드인포 항목처럼 칸이 수천 개일 수 있음
// seen: 선택자 → 지난번에 본 칸(WeakRef). 그 칸이 문서에서 빠지고 다른 칸이 같은 자리에 들어왔으면(통째로 바꿔 끼움)
//   앞 칸에 없던 클래스만 골라 그 주인을 본다. 실리태번은 자기 CSS 에 없는 클래스(inline-drawer, WIEnteryHeaderControls, select_chat_info 등)도 써서,
//   클래스를 다 보면 실리태번이 목록을 다시 그린 것을 그 클래스를 꾸미는 확장이 바꾼 것으로 잘못 짚었음(1.9.0, 1.9.1). data-* 표시는 실리태번 칸에도 흔해 보지 않음
async function elOwner(sels, seen, given = []) {
    const claimed = sels.map(s => { try { return document.querySelector(s); } catch { return null; } }).filter(Boolean);
    for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const before = seen.get(sel)?.deref();
        seen.set(sel, new WeakRef(el));
        if (before && before !== el && !before.isConnected) {
            const added = [...el.classList].filter(c => !before.classList.contains(c));
            const swapped = added.length ? await fromClasses({ classList: added }).catch(() => null) : null;
            if (isOther(swapped)) return swapped;
        }
        const css = await styledBy(el, 'pointer-events', blocksTaps);
        if (isOther(css)) return css;
        const tap = await tapOwner(el, claimed, given);
        if (tap) return tap;
    }
    return null;
}

/**
 * 기능 하나의 장부. start 에서 만들고 stop 에서 stop() 을 부른다.
 * @param {{ rest: Function, stateNow: Function }} api 기능 api(index.js makeApi)
 */
export function claimsFor(api) {
    const places = [];
    let alive = true, shown = null, offCss = null;
    const timers = [];
    const stops = [];   // route 가 건 것 떼기

    /** 알리기: 자리 감지와 기능이 짠 감지가 같이 쓰는 길 */
    function tell(give, { saw, who, back } = {}) {
        if (!alive || !RANK[give]) return false;
        const now = api.stateNow?.();
        if (now && RANK[now] > RANK[give] && (!shown || shown.give !== now)) return false;   // 다른 길로 이미 더 센 알림
        const saws = [...(shown?.saws || []), saw].filter(Boolean);
        if (!shown || RANK[give] >= RANK[shown.give]) shown = { give, who, back };
        shown.saws = saws;
        api.rest(shown.give, { saw: saws.join(' / '), who: shown.who, ...(shown.back ? { back: shown.back } : {}) });
        return true;
    }

    function check(place) {
        if (!alive || place.taken || place.busy) return;
        place.busy = true;
        place.owner().then((who) => {
            place.busy = false;
            if (!alive || place.taken || !isOther(who)) return;
            place.taken = true;
            try { place.how.onTaken?.(who); } catch (e) { console.warn('[Breeze] 자리 내주기', e); }
            tell(place.how.give || 'notice', { saw: place.how.saw, who, back: place.how.back });
        }).catch(() => { place.busy = false; });
    }
    const recheck = () => places.forEach(check);

    function add(place) {
        places.push(place);
        if (places.length === 1) {
            for (const ms of LATE_CHECKS) timers.push(setTimeout(recheck, ms));
            offCss = onThemeCss(() => setTimeout(recheck, 0));   // 부르면 바로 한 번도 돎
        } else check(place);
    }

    return {
        /** 숨기거나 대신 그리거나 누르기를 가로채는 실리태번 칸 */
        el(sel, how = {}) {
            const sels = [].concat(sel), seen = new Map();
            const place = { how, sels, owner: () => elOwner(sels, seen, places.filter(p => p !== place && p.sels && p.how.give === 'part').flatMap(p => p.sels.map(s => document.querySelector(s)).filter(Boolean))) };
            add(place);
        },
        /** 감싸는 실리태번 함수. 감싸기 전에 부르고, 감싼 뒤 손잡이를 hook(h) 로 넘긴다 */
        fn(obj, key, how = {}) {
            const before = obj?.[key];
            const place = {
                how, hook: null,
                async owner() {
                    if (typeof before === 'function') { const below = await fromSource(before); if (isOther(below)) return below; }
                    return place.hook?.covered?.() ? outerOf(place.hook, 5000) : null;
                },
            };
            add(place);
            return { hook(h) { place.hook = h; } };
        },
        /** fetch 를 감싸 맡는 실리태번 요청 주소. 감싼 뒤 손잡이를 hook(h) 로 넘긴다. 서버 받침이 없으면(옛 서버 플러그인) 아무것도 안 함 */
        route(paths, how = {}) {
            const watchOf = globalThis[Symbol.for('breeze.fetchWatch')];
            if (typeof watchOf !== 'function') return { hook() {} };
            const place = { how, taken: false };
            const watch = watchOf([].concat(paths), (stack) => {
                if (!alive || place.taken) return;
                bypassOwner(stack).then((who) => {
                    if (!who || !alive || place.taken) return;
                    place.taken = true;
                    try { how.onTaken?.(who); } catch (e) { console.warn('[Breeze] 자리 내주기', e); }
                    tell(how.give || 'notice', { saw: how.saw, who, back: how.back });
                }).catch(() => { /* 누구인지 못 찾으면 알리지 않음 */ });
            });
            stops.push(() => watch.stop());
            return { hook(h) { const off = h?.onEnter?.((args) => { if (alive) watch.pass(args[0]); }); if (off) stops.push(off); } };
        },
        tell,
        recheck,
        /** 기능이 자기 알림을 거둘 때 api.rest(null) 대신: 장부가 띄운 겹침이 있으면 그것을 다시 보이고, 없으면 지운다 */
        clear() {
            if (alive && shown) api.rest(shown.give, { saw: shown.saws.join(' / '), who: shown.who, ...(shown.back ? { back: shown.back } : {}) });
            else api.rest(null);
        },
        stop() {
            alive = false;
            timers.forEach(clearTimeout); timers.length = 0;
            offCss?.(); offCss = null;
            places.length = 0;
            stops.splice(0).forEach(f => f());
        },
    };
}
