// 서버 플러그인이 실리태번의 첫 스크립트 맨 앞에 붙이는 코드(모듈이 아닌 그냥 스크립트).
// body:has(X) · html:has(X) · :root:has(X) 형식 규칙이 하나라도 있으면 브라우저가 body(html)에 ':has 를 다시 따질 요소' 표시를 붙이고,
// 그 뒤로 문서 어디에 요소가 붙거나 빠질 때마다 body 를 무효화해 화면 전체 스타일을 다시 계산한다(한 번에 약 21ms).
// → 그런 규칙을 찾아 'body 에 붙는 class' 형식으로 바꿔 끼우고, X 가 있는지는 문서 감시 하나로 계산해 class 를 붙였다 뗀다.
// 첫 스크립트 앞에서 도는 까닭: 표시는 한 번 붙으면 새로고침까지 남으므로, 그 규칙이 처음 따져지기 전에 바꿔야 효과가 있다.
// 같은 훑기에서 하는 두 번째 일(자리 지키기): breeze 기능이 맡는 자리(추론 칸 · 확장 설정 칸 · 로딩 화면)에 걸리는
// 다른 CSS(테마 사용자 CSS · 다른 확장 CSS · css/user.css 와 그 @import) 규칙의 그 자리 선택자에만 'html 에 표시가 없을 때' 조건을 붙인다.
// 표시가 없으면 원래와 똑같이 맞고(조건은 :where 라 우선순위도 그대로), 기능이 html 에 표시를 달면 그 규칙만 빠진다.
// 시트를 따로 한 번 더 훑지 않고 이미 도는 훑기에 끼워, 시트가 붙는 그 순간 한 번에 고쳐 쓴다.
// 서버가 맨 앞에 붙이는 표시(globalThis.__breezeEarlyStyles = { has, reasoning, extensions, splash })로 일마다 켜고 끈다.
// 파일로 오는 CSS 는 서버가 같은 함수로 미리 고쳐 보내므로(style-guard.mjs) 여기서는 JS 가 만든 style 만 남는다.
(function lightHas(root) {
    'use strict';
    const jobs = root.__breezeEarlyStyles || { has: true };
    const CLASS_PREFIX = 'breeze-has-';
    const PAD = 'breeze-pad';
    // 문서 감시(요소 붙음 · 빠짐 · class 등)로 참 거짓이 바뀌는 것만 다룸. 마우스 · 초점 · 입력값처럼 감시로 못 보는 상태가 들면 그대로 둔다
    const SAFE_PSEUDO = new Set(['not', 'is', 'where', 'has', 'first-child', 'last-child', 'only-child', 'first-of-type', 'last-of-type', 'only-of-type',
        'nth-child', 'nth-last-child', 'nth-of-type', 'nth-last-of-type', 'empty']);
    const SUBJECT = /^(body|html|:root)(?![\w-])/i;
    const IDENT = /[\w\- -￿]/;

    // ───── 선택자 글 읽기(문서 없이 돎) ─────

    // i 에서 시작하는 따옴표 글 · 대괄호 · 역슬래시 글자의 끝 다음 자리. 해당 없으면 i
    function skipAtom(s, i) {
        const c = s[i];
        if (c === '\\') return i + 2;
        if (c === '"' || c === "'") {
            let j = i + 1;
            while (j < s.length && s[j] !== c) j += s[j] === '\\' ? 2 : 1;
            return j + 1;
        }
        if (c === '[') {
            let j = i + 1;
            while (j < s.length && s[j] !== ']') {
                const next = skipAtom(s, j);
                j = next > j ? next : j + 1;
            }
            return j + 1;
        }
        return i;
    }

    // s[open] 이 '(' 일 때 짝이 되는 ')' 자리. 짝이 없으면 -1
    function closeParen(s, open) {
        let depth = 0;
        for (let i = open; i < s.length;) {
            const next = skipAtom(s, i);
            if (next > i) { i = next; continue; }
            if (s[i] === '(') depth++;
            else if (s[i] === ')' && --depth === 0) return i;
            i++;
        }
        return -1;
    }

    // 괄호 · 대괄호 · 따옴표 밖의 쉼표로 나눔
    function splitTop(s) {
        const parts = [];
        let from = 0;
        for (let i = 0; i < s.length;) {
            const next = skipAtom(s, i);
            if (next > i) { i = next; continue; }
            if (s[i] === '(') { const end = closeParen(s, i); if (end < 0) return null; i = end + 1; continue; }
            if (s[i] === ',') { parts.push(s.slice(from, i)); from = i + 1; }
            i++;
        }
        parts.push(s.slice(from));
        return parts;
    }

    // 맨 앞 겹(결합자 전까지)이 끝나는 자리
    function firstCompoundEnd(s) {
        for (let i = 0; i < s.length;) {
            const next = skipAtom(s, i);
            if (next > i) { i = next; continue; }
            if (s[i] === '(') { const end = closeParen(s, i); if (end < 0) return -1; i = end + 1; continue; }
            if (/[\s>+~]/.test(s[i])) return i;
            i++;
        }
        return s.length;
    }

    // :has() 안이 감시로 참 거짓을 알 수 있는 형식인지: 형제 결합자로 시작하지 않고, 허용한 의사 클래스만, 의사 요소 · 중첩 기호 없음
    function isWatchable(arg) {
        const parts = splitTop(arg);
        if (!parts || parts.some(p => !p.trim() || /^[+~]/.test(p.trim()))) return false;
        for (let i = 0; i < arg.length;) {
            const next = skipAtom(arg, i);
            if (next > i) { i = next; continue; }
            if (arg[i] === '&') return false;
            if (arg[i] === ':') {
                if (arg[i + 1] === ':') return false;
                const name = /^[\w-]+/.exec(arg.slice(i + 1))?.[0]?.toLowerCase();
                if (!name || !SAFE_PSEUDO.has(name)) return false;
                i += 1 + name.length;
                continue;
            }
            i++;
        }
        return true;
    }

    // 한 선택자(쉼표 없음)의 우선순위 [id, class, 태그]
    function specOf(sel) {
        const out = [0, 0, 0];
        for (let i = 0; i < sel.length;) {
            const c = sel[i];
            if (c === '\\' || IDENT.test(c)) { out[2]++; i = identEnd(sel, i); continue; }
            if (c === '#' || c === '.') { out[c === '#' ? 0 : 1]++; i = identEnd(sel, i + 1); continue; }
            if (c === '[') { out[1]++; i = skipAtom(sel, i); continue; }
            if (c === ':') { i = addPseudoSpec(sel, i, out); continue; }
            i++;
        }
        return out;
    }

    function identEnd(s, i) {
        while (i < s.length && (s[i] === '\\' || IDENT.test(s[i]))) i += s[i] === '\\' ? 2 : 1;
        return i;
    }

    // :not · :is · :has 는 안쪽 가운데 가장 높은 것, :where 는 0, 나머지 의사 클래스는 class 하나
    function addPseudoSpec(sel, i, out) {
        const name = /^[\w-]+/.exec(sel.slice(i + 1))?.[0]?.toLowerCase() || '';
        let end = i + 1 + name.length;
        let inner = null;
        if (sel[end] === '(') { const close = closeParen(sel, end); inner = sel.slice(end + 1, close); end = close + 1; }
        if (name === 'where') return end;
        if ((name === 'not' || name === 'is' || name === 'has') && inner != null) {
            const best = listSpec(inner);
            for (let k = 0; k < 3; k++) out[k] += best[k];
            return end;
        }
        out[1]++;
        return end;
    }

    // 선택자 목록 가운데 가장 높은 우선순위
    function listSpec(list) {
        let best = [0, 0, 0];
        for (const part of splitTop(list) || []) {
            const s = specOf(part);
            if (s[0] > best[0] || (s[0] === best[0] && (s[1] > best[1] || (s[1] === best[1] && s[2] > best[2])))) best = s;
        }
        return best;
    }

    // 바꿔 끼울 글: class 는 :where 안에 넣어 우선순위 0, 원래 :has(X) 의 우선순위는 일치를 바꾸지 않는 :not 채움으로 맞춤
    function replacement(cls, arg, negate) {
        const [a, b, c] = listSpec(arg);
        const pad = `:not(#${PAD})`.repeat(a) + `:not(.${PAD})`.repeat(b) + `:not(${PAD})`.repeat(c);
        return (negate ? `:not(:where(.${cls}))` : `:where(.${cls})`) + pad;
    }

    // 맨 앞 겹 안의 :has(X) · :not(:has(X)) 를 바꿈. 바꿀 수 없는 X 가 있으면 null
    function rewriteCompound(compound, target, classFor, used) {
        let out = '';
        for (let i = 0; i < compound.length;) {
            const next = skipAtom(compound, i);
            if (next > i) { out += compound.slice(i, next); i = next; continue; }
            if (compound[i] === '(') {   // :has 가 아닌 다른 함수의 괄호 안은 그대로
                const close = closeParen(compound, i);
                if (close < 0) throw new Error('괄호 짝 없음');
                out += compound.slice(i, close + 1);
                i = close + 1;
                continue;
            }
            const found = readHas(compound, i);
            if (!found) { out += compound[i]; i++; continue; }
            if (found.skip) { out += compound.slice(i, found.end); i = found.end; continue; }
            const arg = found.arg.trim();
            if (!isWatchable(arg)) return null;
            const cls = classFor(target, arg);
            used.push({ target, arg, cls });
            out += replacement(cls, arg, found.negate);
            i = found.end;
        }
        return out;
    }

    // i 자리에서 :has(X) 또는 :not(:has(X)) 를 읽음. 다른 :not(…) 은 통째로 건너뛰게 skip
    function readHas(s, i) {
        const low = s.slice(i, i + 5).toLowerCase();
        if (low === ':has(') {
            const close = closeParen(s, i + 4);
            if (close < 0) throw new Error('괄호 짝 없음');
            return { arg: s.slice(i + 5, close), negate: false, end: close + 1 };
        }
        if (low !== ':not(') return null;
        const close = closeParen(s, i + 4);
        if (close < 0) throw new Error('괄호 짝 없음');
        const inner = s.slice(i + 5, close).trim();
        const isHas = inner.slice(0, 5).toLowerCase() === ':has(' && closeParen(inner, 4) === inner.length - 1;
        return isHas ? { arg: inner.slice(5, -1), negate: true, end: close + 1 } : { skip: true, end: close + 1 };
    }

    // 선택자 목록 글 → 바꾼 글. 바꿀 것이 없거나 하나라도 못 바꾸면 null(그 규칙은 그대로)
    function rewriteSelector(text, classFor) {
        if (!/:has\(/i.test(text)) return null;
        const parts = splitTop(text);
        if (!parts) return null;
        const used = [];
        const out = [];
        for (const raw of parts) {
            const sel = raw.trim();
            const subject = SUBJECT.exec(sel)?.[1]?.toLowerCase();
            const end = subject ? firstCompoundEnd(sel) : -1;
            if (end < 0) { out.push(sel); continue; }
            const compound = rewriteCompound(sel.slice(0, end), subject === 'body' ? 'body' : 'html', classFor, used);
            if (compound == null) return null;
            out.push(compound + sel.slice(end));
        }
        return used.length ? { text: out.join(', '), used } : null;
    }

    // 같은 대상 · 같은 X 는 같은 번호
    function makeClassNamer() {
        const names = new Map();
        return (target, arg) => {
            const key = `${target}\u0000${arg}`;
            if (!names.has(key)) names.set(key, `${CLASS_PREFIX}${names.size + 1}`);
            return names.get(key);
        };
    }

    // ───── 자리 지키기(문서 없이 돎) ─────

    // token: 맨 끝 겹(CSS 가 걸리는 요소)에 이 이름이 있으면 그 자리에 걸리는 규칙. self: 그 자리 요소를 가리키는 선택자
    // inside: 자리 이름은 앞 겹에만 있고 끝 겹이 그 자리의 실리태번 부품(접기 머리 줄 · 접기 세모 · 버튼)인 형식
    const PLACES = [
        {
            key: 'reasoning',
            cls: 'etk-own-reasoning',
            token: /\.mes_reasoning[\w-]*(?![\w-])/,
            self: '[class*="mes_reasoning"]',
            inside: { before: /\.mes_reasoning_(details|header[\w-]*|actions)(?![\w-])/, subject: /^(summary|details)?(\.mes_button|\[[^\]]*\]|::?[\w-]+)*$/ },
        },
        {
            key: 'extensions',
            cls: 'etk-own-extensions',
            token: /#rm_extensions_block(?![\w-])|\.extensions_block(?![\w-])|#extensions_settings2?(?![\w-])/,
            self: ':is(#rm_extensions_block, .extensions_block, #extensions_settings, #extensions_settings2)',
        },
        {
            key: 'splash',
            cls: 'etk-own-splash',
            token: /#preloader(?![\w-])|#loader(?![\w-])|#load-spinner(?![\w-])|\.splash-(screen|message|logo)(?![\w-])/,
            self: ':is(#preloader, #loader, #load-spinner, .splash-screen, .splash-message, .splash-logo)',
            popup: true,
            // 로딩 화면 안쪽은 끝 겹이 무엇이든(#loader.splash-screen * 등) 로딩 화면 규칙. 앞 겹 이름이 괄호 밖에 있을 때만
            inside: { before: /#preloader(?![\w-])|#loader(?![\w-])|#load-spinner(?![\w-])|\.splash-(screen|message|logo)(?![\w-])/, subject: /^[\s\S]*$/ },
        },
    ];
    // 서버가 켠 자리(서버 기능마다 하나). 표시가 없는 자리는 지키지 않음
    const GUARD_KEYS = PLACES.map(p => p.key).filter(k => jobs[k]);
    jobs.guard = GUARD_KEYS.length > 0;
    const PLACE_HINT = /mes_reasoning|extensions_block|extensions_settings|preloader|#loader|load-spinner|splash-/;
    const OWN_MARK = 'etk-';

    const isCombinator = (c) => c === ' ' || c === '>' || c === '+' || c === '~' || c === '\n' || c === '\t' || c === '\r' || c === '\f';

    // 맨 끝 겹이 시작하는 자리. 괄호 짝이 없으면 -1
    function subjectStart(sel) {
        let start = 0;
        for (let i = 0; i < sel.length;) {
            const next = skipAtom(sel, i);
            if (next > i) { i = next; continue; }
            if (sel[i] === '(') { const end = closeParen(sel, i); if (end < 0) return -1; i = end + 1; continue; }
            if (isCombinator(sel[i])) {
                while (i < sel.length && isCombinator(sel[i])) i++;
                start = i;
                continue;
            }
            i++;
        }
        return start;
    }

    // 겹 안에서 의사 요소(::before · 옛 형식 :before 등)가 시작하는 자리. 없으면 끝
    function pseudoElementAt(compound) {
        for (let i = 0; i < compound.length;) {
            const next = skipAtom(compound, i);
            if (next > i) { i = next; continue; }
            if (compound[i] === '(') { const end = closeParen(compound, i); if (end < 0) return compound.length; i = end + 1; continue; }
            if (compound[i] === ':' && (compound[i + 1] === ':' || /^:(before|after|first-line|first-letter)(?![\w-])/i.test(compound.slice(i)))) return i;
            i++;
        }
        return compound.length;
    }

    // i 자리(':')에서 시작하는 :is( · :where( · :not( · :has( 같은 함수 형식. 글을 잘라 내지 않고 그 자리에서 읽음
    const FUNCTION_AT = /:(is|where|matches|-webkit-any|not|has)\(/iy;
    function readFunction(text, i) {
        FUNCTION_AT.lastIndex = i;
        return FUNCTION_AT.exec(text);
    }

    // 맨 끝 겹에서 '그 요소가 무엇인지'를 말하는 이름만 모음: :not(…) · :has(…) 안은 조건이라 빼고,
    // :is(…) · :where(…) 목록은 항목마다 그 항목의 맨 끝 겹만(목록 안 앞 겹은 조상이라 그 요소가 아님)
    function subjectNames(compound) {
        let out = '';
        for (let i = 0; i < compound.length;) {
            const next = skipAtom(compound, i);
            if (next > i) { out += compound.slice(i, next); i = next; continue; }
            const fn = compound[i] === ':' ? readFunction(compound, i) : null;
            if (!fn) { out += compound[i]; i++; continue; }
            const open = i + fn[0].length - 1;
            const end = closeParen(compound, open);
            if (end < 0) return compound;
            if (!/^(not|has)$/i.test(fn[1])) out += ` ${listSubjects(compound.slice(open + 1, end))} `;
            i = end + 1;
        }
        return out;
    }

    function listSubjects(list) {
        return (splitTop(list) || []).map((item) => {
            const sel = item.trim();
            const at = subjectStart(sel);
            return at < 0 ? '' : subjectNames(sel.slice(at));
        }).join(' ');
    }

    // 괄호 밖 글만(앞 겹의 이름이 :is(…) 목록 안에서 다른 것과 섞여 있으면 그 자리 규칙이라 단정하지 않으려고)
    function outsideParens(text) {
        let out = '';
        for (let i = 0; i < text.length;) {
            const next = skipAtom(text, i);
            if (next > i) { out += text.slice(i, next); i = next; continue; }
            if (text[i] === '(') { const end = closeParen(text, i); if (end < 0) return ''; i = end + 1; continue; }
            out += text[i];
            i++;
        }
        return out;
    }

    // 선택자 하나(쉼표 없음)가 어느 자리에 걸리는지 → 붙일 조건. 아니면 null.
    // 맨 끝 겹 글에 자리 이름이 아예 없으면 이름 모으기(가장 비싼 일)를 건너뜀
    function placeGuard(sel, keys) {
        const at = subjectStart(sel);
        if (at < 0) return null;
        const subject = sel.slice(at);
        const before = sel.slice(0, at);
        let names = PLACE_HINT.test(subject) ? subjectNames(subject) : null;
        for (const place of PLACES) {
            if (keys && !keys.includes(place.key)) continue;
            if (names && place.token.test(names)) return `:where(:not(html.${place.cls} ${place.self}))`;
            if (names && place.popup && /^\.popup(?![\w-])/.test(names.trim()) && /:has\(\s*#loader(?![\w-])/.test(subject)) return `:where(:not(html.${place.cls} *))`;
            const inside = place.inside;
            if (!inside || !inside.before.test(before) || !inside.before.test(outsideParens(before))) continue;
            names ??= subjectNames(subject);
            if (inside.subject.test(names.trim())) return `:where(:not(html.${place.cls} *))`;
        }
        return null;
    }

    // 중첩 규칙(부모가 CSS 규칙)의 선택자 하나를 부모를 풀어 쓴 형식으로(어느 자리인지 판단할 때만 씀)
    function resolveNested(sel, parent) {
        if (!parent) return sel;
        return sel.includes('&') ? sel.replace(/&/g, `:is(${parent})`) : `:is(${parent}) ${sel}`;
    }

    // 선택자 목록 글 → 그 자리를 가리키는 선택자에만 조건을 붙인 글. 붙일 것이 없으면 null.
    // 조건은 그 선택자의 맨 끝 겹 뒤(의사 요소 앞)에 붙임. breeze 자기 규칙(etk- 표시가 든 선택자)은 그대로.
    // parent: 중첩 규칙이면 부모 선택자를 풀어 쓴 글, keys: 지킬 자리(PLACES 의 key 목록, 없으면 모두)
    function guardSelector(text, parent = '', keys = null) {
        if (!PLACE_HINT.test(text + parent) || (text + parent).includes(OWN_MARK)) return null;
        const parts = splitTop(text);
        if (!parts) return null;
        let changed = false;
        const out = parts.map((raw) => {
            const sel = raw.trim();
            const whole = resolveNested(sel, parent);
            const guard = PLACE_HINT.test(whole) ? placeGuard(whole, keys) : null;
            const at = guard ? subjectStart(sel) : -1;
            if (at < 0) return sel;
            changed = true;
            const cut = at + pseudoElementAt(sel.slice(at));
            return sel.slice(0, cut) + guard + sel.slice(cut);
        });
        return changed ? out.join(', ') : null;
    }

    // X 가 있는지 찾는 방법. 한 질의로 묶으면 요소마다 목록을 다 맞춰 봐서 요소 3만 개에서 한 번에 수 ms 가 들어 나눠 둔다
    // children: 바로 아래 자식만 보면 되는 것, inside: 겹이 하나라 그 안에서 하나씩 찾는 것, scoped: 나머지(body 나 :root 부터 적은 질의)
    function planSearch(target, arg) {
        const scope = target === 'body' ? 'body' : ':root';
        const children = [];
        const inside = [];
        const scoped = [];
        for (const raw of splitTop(arg)) {
            const part = raw.trim();
            const isChild = part.startsWith('>');
            const compound = isChild ? part.slice(1).trim() : part;
            if (firstCompoundEnd(compound) !== compound.length) scoped.push(`${scope} ${part}`);
            else if (isChild) children.push(compound);
            else inside.push(compound);
        }
        return { children: children.join(', '), inside, scoped };
    }

    function isPresent(el, plan) {
        if (plan.children) {
            for (const child of el.children) if (child.matches(plan.children)) return true;
        }
        if (plan.inside.some(sel => el.querySelector(sel))) return true;
        return plan.scoped.some(sel => el.ownerDocument.querySelector(sel));
    }

    // 문서가 없으면(브라우저 밖에서 읽을 때) 글 바꾸기 함수만 돌려줌
    if (!root.document) return { planSearch, isPresent, rewriteSelector, makeClassNamer, isWatchable, listSpec, guardSelector, resolveNested, splitTop, PLACES };

    // ───── 브라우저 쪽 ─────
    const doc = root.document;
    const classFor = makeClassNamer();
    const groups = new Map();   // class → { el, plan, on }
    const attrs = new Set();
    const seenSheets = new WeakSet();
    const seenLinks = new WeakSet();
    let docWatch = null;
    let warned = false;

    function warn(what, error) {
        if (warned) return;
        warned = true;
        console.warn(`[breeze] body:has 규칙 바꾸기: ${what}, 그 규칙은 그대로 둠`, error);
    }

    // X 에 나오는 속성 이름(그 속성이 바뀔 때만 다시 따지도록)
    function collectAttrs(arg) {
        const plain = arg.replace(/"[^"]*"|'[^']*'/g, '');
        if (plain.includes('.')) attrs.add('class');
        if (plain.includes('#')) attrs.add('id');
        for (const m of plain.matchAll(/\[\s*(?:[\w-]*\|)?([\w-]+)/g)) attrs.add(m[1]);
    }

    function track(used) {
        let added = false;
        for (const u of used) {
            if (groups.has(u.cls)) continue;
            const el = u.target === 'body' ? doc.body : doc.documentElement;
            groups.set(u.cls, { el, plan: planSearch(u.target, u.arg), on: false });
            collectAttrs(u.arg);
            added = true;
        }
        return added;
    }

    // 새 글을 한 번에 넣음(두 일이 같은 규칙을 고치면 한 번만 씀). 브라우저가 안 받으면 :has 바꾸기만이라도
    function setSelector(rule, before, hasText, guarded) {
        if (guarded) {
            rule.selectorText = guarded;
            if (rule.selectorText !== before) return true;
        }
        if (hasText == null) return false;
        rule.selectorText = hasText;
        return rule.selectorText !== before;
    }

    // 중첩 규칙이면 부모 선택자를 (그 부모의 부모까지) 풀어 쓴 글, 아니면 ''
    function parentSelector(rule) {
        let parent = rule.parentRule;
        while (parent && !(parent instanceof CSSStyleRule)) parent = parent.parentRule;
        if (!parent) return '';
        const outer = parentSelector(parent);
        return outer ? (splitTop(parent.selectorText) || []).map(p => resolveNested(p.trim(), outer)).join(', ') : parent.selectorText;
    }

    // 안에 중첩 CSS 규칙이 있는지: 있으면 그 규칙들의 & 가 이 선택자를 가리켜서, 여기에 조건을 붙이면
    // 자리 밖 요소에 걸리는 안쪽 규칙까지 같이 빠짐 → 이런 규칙은 그대로 둠
    function hasNestedStyle(rule) {
        for (const child of rule.cssRules || []) {
            if (child instanceof CSSStyleRule || hasNestedStyle(child)) return true;
        }
        return false;
    }

    // guard: 이 규칙이 자리 지키기 대상 시트에 있음
    function rewriteRule(rule, guard) {
        const before = rule.selectorText;
        const out = jobs.has ? rewriteSelector(before, classFor) : null;
        const hasText = out ? out.text : null;
        let guarded = null;
        if (guard && jobs.guard) {
            guarded = guardSelector(hasText ?? before, rule.parentRule ? parentSelector(rule) : '', GUARD_KEYS);
            if (guarded && hasNestedStyle(rule)) guarded = null;
        }
        if (!setSelector(rule, before, hasText, guarded)) return false;
        return out && rule.selectorText.includes(CLASS_PREFIX) ? track(out.used) : false;
    }

    // @media · @supports · @layer · @import 안쪽까지. @import 로 읽은 시트는 부모 시트가 대상인지(target)를 따르고,
    // 그 시트가 서버에서 고쳐졌는지는 그 시트에서 따로 봄
    function walkRules(rules, guard, target = guard) {
        let added = false;
        for (const rule of rules) {
            try {
                if (rule.styleSheet) added = walkSheet(rule.styleSheet, target) || added;
                else if (typeof rule.selectorText === 'string') added = rewriteRule(rule, guard) || added;
                if (rule.cssRules) added = walkRules(rule.cssRules, guard, target) || added;
            } catch (error) { warn('규칙 하나를 못 읽음', error); }
        }
        return added;
    }

    // 자리 지키기 대상 시트: 다른 확장 폴더의 CSS, css/user.css, 확장 · 테마가 만든 style 요소.
    // 실리태번 본체 CSS(그 밖의 주소)와 본체가 만드는 #dynamic-styles(본체 규칙의 초점 사본), breeze 의 style(id etk-…)은 뺌
    function isOthers(sheet) {
        const node = sheet?.ownerNode;
        if (!node) return false;
        if (node.localName === 'style') return node.id !== 'dynamic-styles' && !node.id.startsWith(OWN_MARK);
        let url;
        try { url = new URL(sheet.href || '', doc.baseURI); } catch { return false; }
        if (url.origin !== root.location.origin) return false;
        return url.pathname.startsWith('/scripts/extensions/third-party/') || url.pathname === '/css/user.css';
    }

    // @import 는 시트 맨 앞에만 올 수 있어서 앞쪽 @import 규칙만 따라감
    function walkImports(rules, target) {
        let added = false;
        for (const rule of rules) {
            if (!(rule instanceof CSSImportRule)) break;
            if (rule.styleSheet) added = walkSheet(rule.styleSheet, target) || added;
        }
        return added;
    }

    // 서버 플러그인이 보낼 때 이미 고친 시트: 끝에 표시 규칙(style-guard.mjs GUARDED_MARK)이 있음
    const GUARDED_MARK = '#etk-guarded-sheet';
    function guardedByServer(rules) {
        const last = rules[rules.length - 1];
        return !!last && last.selectorText === GUARDED_MARK;
    }

    // 다른 출처라 규칙을 못 읽는 시트는 건너뜀. 서버가 이미 고친 시트는 자리 지키기를 다시 하지 않고,
    // :has 바꾸기도 꺼져 있으면 아예 훑지 않음
    function walkSheet(sheet, guard = isOthers(sheet)) {
        if (!sheet || seenSheets.has(sheet)) return false;
        seenSheets.add(sheet);
        let rules;
        try { rules = sheet.cssRules; } catch { return false; }
        const target = guard;
        if (guard && guardedByServer(rules)) {
            if (!jobs.has) return walkImports(rules, target);
            guard = false;
        }
        try { return walkRules(rules, guard, target); } catch (error) { warn('시트 하나를 못 읽음', error); return false; }
    }

    function update() {
        for (const [cls, g] of groups) {
            let on;
            try { on = isPresent(g.el, g.plan); } catch (error) { warn('질의 실패', error); continue; }
            if (on === g.on) continue;
            g.on = on;
            g.el.classList.toggle(cls, on);
        }
    }

    // 요소가 붙거나 빠질 때, X 에 나온 속성이 바뀔 때 바로(다음 그림 전에) 다시 따짐
    function watchDocument() {
        docWatch ??= new MutationObserver(update);
        const options = { childList: true, subtree: true };
        if (attrs.size) Object.assign(options, { attributes: true, attributeFilter: [...attrs] });
        docWatch.observe(doc.documentElement, options);
    }

    function afterNewRules(added) {
        if (!added) return;
        update();
        watchDocument();
    }

    function sheetOwner(node) {
        const el = node.nodeType === 1 ? node : node.parentNode;
        if (el?.localName === 'style') return el;
        if (el?.localName === 'link' && /\bstylesheet\b/i.test(el.rel)) return el;
        return null;
    }

    function onStyleNode(el) {
        if (el.localName === 'style') return walkSheet(el.sheet);
        if (!seenLinks.has(el)) {
            seenLinks.add(el);
            el.addEventListener('load', () => afterNewRules(walkSheet(el.sheet)));
        }
        return false;
    }

    // head 에 나중에 붙는 link · style, 글이 바뀌는 style
    function watchHead() {
        new MutationObserver((records) => {
            let added = false;
            for (const r of records) {
                const nodes = r.type === 'childList' ? [r.target, ...r.addedNodes] : [r.target];
                for (const node of nodes) {
                    const el = sheetOwner(node);
                    if (el) added = onStyleNode(el) || added;
                }
            }
            afterNewRules(added);
        }).observe(doc.head, { childList: true, subtree: true, characterData: true });
    }

    // 로딩 화면은 확장보다 먼저 뜨므로, 내 로딩 화면을 쓰는 중이라는 표시(지난번에 화면 쪽이 적어 둔 것)를 여기서 미리 닮.
    // 그래야 테마 CSS 의 로딩 화면 규칙이 붙는 순간부터 빠짐
    const OWN_SPLASH_KEY = 'breeze.ownSplash';
    function markOwnSplash() {
        try { if (root.localStorage.getItem(OWN_SPLASH_KEY) === '1') doc.documentElement.classList.add('etk-own-splash'); } catch { /* 못 읽으면 화면 쪽이 켜질 때 닮 */ }
    }

    function start() {
        if (jobs.splash) markOwnSplash();
        let added = false;
        for (const sheet of doc.styleSheets) added = walkSheet(sheet) || added;
        for (const el of doc.head.querySelectorAll('link[rel~="stylesheet"]')) if (!el.sheet) onStyleNode(el);
        watchHead();
        afterNewRules(added);
    }

    try {
        if (doc.body) start();
        else doc.addEventListener('DOMContentLoaded', start, { once: true });
    } catch (error) { warn('시작 실패', error); }
})(globalThis);
