// 카드 글꼴에 한글 글꼴 끼우기(브라우저에서만 돈다).
// 정규식 카드가 고른 글꼴에 한글 글자가 없으면 한글만 브라우저 기본 글꼴로 떨어져 카드 분위기와 따로 논다.
// 카드가 정한 글꼴 줄은 그대로 두고, 그 줄의 기본 계열(serif 등) 바로 앞에 분위기가 맞는 한글 글꼴을 끼운다:
//   앞 글꼴에 있는 글자(영문, 숫자)는 앞 글꼴 그대로, 없는 한글만 끼운 글꼴로. 이미 한글 글꼴이 든 줄은 건드리지 않는다.
//   iframe 카드는 그 안 전부, 본문에 바로 그려진 카드(custom- 클래스)는 본문 칸과 다른 글꼴을 쓴 곳만.
// 자리(명조, 필기체, 고딕, 코딩체)마다 고른 글꼴은 옛 설정 칸(koFonts)에서 읽기만 한다.

import { messageBody, watchIn } from '../ui/dom.js';
import { viewOf } from '../store/message.js';
import { LLMT_KEY } from '../store/settings.js';

// 옛 번역 확장의 설정 칸(extension_settings.llmt). 글꼴 고르기 화면(ui/panel/status-options.js)이 koFonts · keepScripts 를 적는다
export { LLMT_KEY };

const KO_FONT = {
    serif: { stack: '"Diphylleia", "Gowun Batang", "Nanum Myeongjo", "AppleMyungjo"', css: 'https://fonts.googleapis.com/css2?family=Diphylleia&family=Gowun+Batang:wght@400;700&display=swap' },
    // 필기체 자리의 기본은 필기체 글꼴이다(명조를 두면 꾸밈 글씨 자리가 명조로 보였다). 받지 못하면 명조로 떨어진다
    script: { stack: '"Nanum Pen Script", "Gowun Batang", "AppleMyungjo"', css: 'https://fonts.googleapis.com/css2?family=Nanum+Pen+Script&display=swap' },
    sans: { stack: '"Pretendard Variable", "Pretendard", "Apple SD Gothic Neo"', css: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css' },
    mono: { stack: '"Nanum Gothic Coding", "D2Coding", "Apple SD Gothic Neo"', css: 'https://fonts.googleapis.com/css2?family=Nanum+Gothic+Coding&display=swap' },
};
// 범용 CJK 글꼴 이름(중국어 명조 등)은 한글 글꼴로 치지 않는다: 컴퓨터에 없으면 한글이 기본 고딕으로 떨어진다
const KO_FAMILY = /pretendard|gowun|nanum|batang|myeongjo|myungjo|apple ?sd ?gothic|malgun|noto (serif|sans)( mono)? kr|spoqa|kopub|ridi|maru ?buri|ibm plex sans kr|\bkr\b|korean|hangul|d2coding|gulim|dotum|gungsuh/i;
const GENERIC_FAMILY = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong|inherit|initial|unset|-apple-system|blinkmacsystemfont)$/i;
const DEFAULT_FAMILY = /^(times|times new roman|-webkit-standard|-webkit-body)$/i;   // 카드가 글꼴을 정하지 않았을 때 iframe 의 기본값
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'CODE']);
const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;
export const FONT_FILE = /\.(woff2?|ttf|otf)(\?|#|$)/i;
export const cssQuote = name => `"${String(name).replace(/["\\]/g, '')}"`;

/** 글꼴 이름들 → 어느 자리의 한글 글꼴이 어울리나 */
export function kindOf(names) {
    const generic = names.find(n => GENERIC_FAMILY.test(n))?.toLowerCase();
    if (generic) return /mono/.test(generic) ? 'mono' : /sans|system|rounded|apple|blink/.test(generic) ? 'sans' : /cursive|fantasy/.test(generic) ? 'script' : 'serif';
    const all = names.join(' ');
    if (/mono|code|courier|consol|menlo/i.test(all)) return 'mono';
    if (/vibes|script|hand|brush|callig/i.test(all)) return 'script';
    if (/mincho|ming|song|serif|batang|myeong|garamond|georgia|times|baskerville|didot|bodoni|playfair|lora|merriweather|caslon|cormorant/i.test(all)) return 'serif';
    return 'sans';
}

/** 그 자리에 쓸 글꼴: 사용자가 고른 것이 있으면 맨 앞에 */
function fontFor(kind, picks) {
    const base = KO_FONT[kind] || KO_FONT.serif, pick = picks?.[kind];
    if (!pick?.name) return { stack: base.stack, css: base.css, sig: base.css };
    return { stack: `${cssQuote(pick.name)}, ${base.stack}`, css: base.css, extra: pick.url || '', name: pick.name, sig: `${base.css}|${pick.name}|${pick.url || ''}` };
}

/**
 * 글꼴 줄(font-family 값)에 한글 글꼴을 끼운 값. 끼울 필요가 없으면 null.
 * @param {string} fontFamily  @param {object} [picks] 자리마다 고른 글꼴({ serif: { name, url } … })
 * @returns {{ value: string, kind: string } | null}
 */
export function withKorean(fontFamily, picks) {
    const parts = String(fontFamily || '').split(',').map(s => s.trim()).filter(Boolean);
    const names = parts.map(s => s.replace(/^["']|["']$/g, ''));
    if (!names.length || names.some(n => KO_FAMILY.test(n))) return null;
    const at = names.findIndex(n => GENERIC_FAMILY.test(n)), own = at < 0 ? names : names.slice(0, at);
    if (!own.length || own.every(n => DEFAULT_FAMILY.test(n))) return null;
    const kind = kindOf(names), stack = fontFor(kind, picks).stack;
    const next = at < 0 ? [...parts, stack] : [...parts.slice(0, at), stack, ...parts.slice(at)];
    return { value: next.join(', '), kind };
}

/** 끼운 글꼴의 파일을 그 문서에 불러온다(자리마다 한 번, 고른 글꼴이 바뀌면 다시) */
function loadFonts(doc, kinds, picks) {
    if (!doc.head) return;
    for (const kind of kinds) {
        const font = fontFor(kind, picks), id = `btr-ko-font-${kind}`, old = doc.getElementById(id);
        if (old?.dataset.sig === font.sig) continue;
        old?.remove(); doc.getElementById(`${id}-x`)?.remove();
        const link = Object.assign(doc.createElement('link'), { id, rel: 'stylesheet', href: font.css });
        link.dataset.sig = font.sig;
        doc.head.append(link);
        if (!font.extra) continue;
        // 고른 글꼴의 주소가 글꼴 파일이면 @font-face 로, 아니면 글꼴 CSS 로 불러온다
        const extra = FONT_FILE.test(font.extra)
            ? Object.assign(doc.createElement('style'), { textContent: `@font-face{font-family:${cssQuote(font.name)};src:url(${JSON.stringify(font.extra)});font-display:swap}` })
            : Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: font.extra });
        extra.id = `${id}-x`;
        doc.head.append(extra);
    }
}

/**
 * @param {() => object} context 실리태번 getContext
 * @returns {{ scan: (ids?: number[]) => void, dress: (box: Element) => void, refresh: () => void }}
 *   scan     그 메시지들(없으면 전부)의 카드에 한글 글꼴을 끼운다
 *   dress    채팅 밖에 그린 답(box 안의 .mes_text)의 카드에 끼운다. 뒤에 refresh 도 따라온다
 *   refresh  끼운 글꼴을 걷어 내고 지금 고른 글꼴로 다시 끼운다
 */
export function createFonts(context) {
    const picks = () => context().extensionSettings?.[LLMT_KEY]?.koFonts;
    const hooked = new WeakSet(), looks = new Map(), originals = new WeakMap();
    let done = new WeakSet(), near = null;
    let boxes = [];   // dress 로 꾸민 상자들(WeakRef): 다시 그려져 떼어진 상자를 붙잡지 않는다

    /** root 안에서 글이 든 요소의 글꼴을 읽어 끼울 것을 todo 에 모은다(base 와 같은 글꼴은 테마 글꼴이라 둔다) */
    function read(root, base, todo) {
        const doc = root?.ownerDocument, win = doc?.defaultView;
        if (!win) return;
        const els = new Set(), walker = doc.createTreeWalker(root, 4 /* 글 조각만 */);
        for (let n; (n = walker.nextNode());) {
            const p = n.parentElement;
            if (p && !done.has(p) && !SKIP_TAGS.has(p.tagName) && n.nodeValue.trim()) els.add(p);
        }
        for (const el of els) {
            done.add(el);
            const family = win.getComputedStyle(el).fontFamily;
            if (base != null && family === base) continue;
            const fit = withKorean(family, picks());
            if (fit) todo.push([el, fit]);
        }
    }
    // 글꼴을 다 읽은 뒤 한꺼번에 입힌다: 칸마다 읽고 바로 입히면 입힐 때마다 다음 읽기에서 화면 전체 스타일을 다시 계산한다
    function apply(todo, doc) {
        const kinds = new Set();
        for (const [el, fit] of todo) {
            originals.set(el, { value: el.style.getPropertyValue('font-family'), priority: el.style.getPropertyPriority('font-family') });
            el.style.setProperty('font-family', fit.value, 'important');
            originals.get(el).put = el.style.getPropertyValue('font-family');
            el.dataset.btrKo = fit.kind;
            kinds.add(fit.kind);
        }
        if (kinds.size) loadFonts(doc, kinds, picks());
    }

    /** root 안에서 끼운 글꼴을 원래 인라인 값으로 되돌린다. 그 뒤에 카드가 글꼴을 바꿔 쓴 곳은 카드 값을 그대로 둔다 */
    function restore(root) {
        for (const el of root.querySelectorAll('[data-btr-ko]')) {
            const was = originals.get(el);
            if (!was) continue;
            if (el.style.getPropertyValue('font-family') === was.put) {
                if (was.value) el.style.setProperty('font-family', was.value, was.priority);
                else el.style.removeProperty('font-family');
            }
            originals.delete(el);
            delete el.dataset.btrKo;
        }
    }

    /**
     * 이 채팅 iframe 에 한글이 보이나: 번역이 보이는 답이거나 그 안에 한글이 있다. 아니면 나중에 생기는 글을 따라 끼울 까닭이 없다
     * (번역이 붙으면 메시지가 다시 그려져 새 iframe 으로 다시 본다)
     */
    function koreanFrame(frame, doc) {
        const message = context().chat?.[Number(frame.closest('.mes')?.getAttribute('mesid'))];
        return viewOf(message) === 'shown' || HANGUL.test(doc.body.textContent);
    }
    /** 글이 든 요소가 새로 생겼을 수 있는 바뀜인가: 이미 읽은 요소 안의 글자만 바뀐 것(우리 번역, 시계처럼 고쳐 쓰는 글)은 다시 읽을 것이 없다 */
    const unread = record => record.type !== 'characterData' || !done.has(record.target.parentElement);

    /**
     * iframe 카드: 다 불러온 문서 전부에 끼우고, 나중에 생기는 글도 따라 끼운다.
     * inChat: 채팅의 답이면 한글이 보이는 카드에만 따라 끼우기를 붙인다(채팅 밖에 그린 답은 늘 붙인다)
     */
    function dressFrame(frame, inChat = false) {
        let doc = null;
        try { doc = frame.contentDocument; } catch { return; /* 다른 출처 */ }
        if (!doc?.body || doc.readyState !== 'complete' || doc.btrFonts) return;
        const run = () => { const todo = []; read(doc.body, null, todo); apply(todo, doc); };
        doc.btrFonts = { run, restore: () => restore(doc) };
        run();
        if (inChat && !koreanFrame(frame, doc)) return;
        let timer = 0;
        watchIn(frame, doc.body, records => {
            if (!records.some(unread)) return;
            clearTimeout(timer);
            timer = setTimeout(run, 300);
        }, { characterData: true });
    }
    // 화면 가까이 온 iframe 만 읽는다(긴 채팅을 열 때 안 보이는 카드까지 글꼴을 읽지 않게)
    function watchFrame(frame) {
        if (hooked.has(frame)) return;
        hooked.add(frame);
        frame.addEventListener('load', () => { if (frame.dataset.btrNear) dressFrame(frame, true); });
        near ??= new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                near.unobserve(entry.target);
                entry.target.dataset.btrNear = '1';
                dressFrame(entry.target, true);
            }
        }, { root: document.getElementById('chat'), rootMargin: '800px 0px' });
        near.observe(frame);
    }
    // 본문 칸의 글꼴은 테마가 정해 메시지마다 같다: 사용자 · 캐릭터 메시지별로 한 번만 읽는다
    function lookOf(text) {
        const key = text.closest('.mes')?.getAttribute('is_user') ?? '';
        if (!looks.has(key)) looks.set(key, getComputedStyle(text).fontFamily);
        return looks.get(key);
    }

    /** 본문 칸들에 바로 그려진 카드에 끼운다. look: 본문 칸 → 그 칸의 글꼴 */
    function dressTexts(texts, look) {
        const todo = [];
        for (const text of texts) {
            for (const card of text.querySelectorAll('[class*="custom-"]')) {
                if (card.parentElement?.closest('[class*="custom-"]')) continue;   // 맨 바깥 칸만(안쪽은 같이 읽힌다)
                read(card, look(text), todo);
            }
        }
        apply(todo, document);
    }

    function scan(ids = null) {
        const texts = ids ? ids.map(messageBody).filter(Boolean) : [...document.querySelectorAll('#chat .mes_text')];
        dressTexts(texts, lookOf);
        for (const text of texts) text.querySelectorAll('iframe').forEach(watchFrame);
    }

    // 채팅 밖의 본문 칸은 자리마다 글꼴이 달라 그 칸에서 바로 읽는다
    function dressBox(box) {
        const texts = [...box.querySelectorAll('.mes_text')], known = new Map();
        dressTexts(texts, text => {
            if (!known.has(text)) known.set(text, getComputedStyle(text).fontFamily);
            return known.get(text);
        });
        for (const text of texts) {
            for (const frame of text.querySelectorAll('iframe')) {
                // 채팅 밖이라 #chat 을 기준으로 한 거리 재기가 안 걸린다: 불러와지는 때(load)에 바로 끼운다
                if (!hooked.has(frame)) { hooked.add(frame); frame.addEventListener('load', () => dressFrame(frame)); }
                dressFrame(frame);
            }
        }
    }
    const liveBoxes = () => boxes.map(ref => ref.deref()).filter(box => box?.isConnected);
    function dress(box) {
        if (!box?.isConnected) return;
        const live = liveBoxes();
        if (!live.includes(box)) live.push(box);
        boxes = live.map(item => new WeakRef(item));
        dressBox(box);
    }

    function refresh() {
        const roots = [document.getElementById('chat'), ...liveBoxes()].filter(Boolean), frames = [];
        for (const root of roots) {
            restore(root);
            for (const frame of root.querySelectorAll('.mes_text iframe')) {
                try { if (frame.contentDocument?.btrFonts) frames.push(frame.contentDocument.btrFonts); } catch { /* 다른 출처 */ }
            }
        }
        frames.forEach(fonts => fonts.restore());
        // 감시는 이미 걸려 있으므로 '읽었음' 표시만 비우고 같은 문서에서 다시 읽는다
        done = new WeakSet();
        scan();
        liveBoxes().forEach(dressBox);
        frames.forEach(fonts => fonts.run());
    }
    return { scan, dress, refresh };
}
