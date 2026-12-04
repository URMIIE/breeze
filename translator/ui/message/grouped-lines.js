// 이어진 대사를 한 덩이로 묶어 그린 곳(문단이 없고 대사 칸만 있다)의 대사 한 줄씩을 찾고, 그 줄에 원문 칸을 넣을 자리를 만든다. view.js 가 쓴다.
// 화면을 묶어 그리는 쪽은 본문에 요소가 들고 나면 묶음을 통째로 새로 만든다. 원문 칸을 본문에 그냥 넣으면 곧바로 지워지고,
// 지워질 때마다 다시 넣으면 끝없이 되풀이된다. 그래서 대사 칸의 shadow root 안에 넣는다: 그 안의 바뀜은 본문을 지켜보는 쪽에 알려지지 않는다.

import { lettersOf, SKIP } from './paragraphs.js';

const PARA = 'p, span.btr-view-para, li, blockquote, h1, h2, h3, h4, h5, h6';
const OURS = '.btr-view-box, .btr-view-acts';
const drawn = node => [...node.classList].some(name => name.startsWith('custom-'));

/** 정규식이나 카드가 그린 틀 안이면, 이야기 문단을 둘 이상 감싼 틀일 때만 본문으로 본다(paragraphs.js 와 같은 기준) */
function inBody(group, body) {
    for (let node = group; node && node !== body; node = node.parentElement) {
        if (drawn(node)) return node.querySelectorAll(':scope > p:not([class])').length >= 2;
    }
    return true;
}

/** 이름 칸 바로 다음 칸에 같은 꼴의 대사 칸만 둘 이상 든 곳 → 대사 칸들. 아니면 빈 목록 */
function sameLines(holder) {
    const lines = [...holder.children], first = lines[0];
    if (lines.length < 2 || holder.previousElementSibling?.tagName !== 'SPAN' || !first.className) return [];
    if (!lines.every(el => el.tagName === 'SPAN' && el.className === first.className && lettersOf(el.textContent))) return [];
    return [...holder.childNodes].some(node => node.nodeType === 3 && node.nodeValue.trim()) ? [] : lines;
}

/** 묶음 하나의 대사들: { el 대사 칸, text 이름까지 붙인 글(번역 문단에는 이름도 들어 있다) } */
function linesOf(group) {
    for (const holder of group.querySelectorAll('span')) {
        const lines = sameLines(holder);
        if (lines.length) return lines.map(el => ({ el, text: `${holder.previousElementSibling.textContent} ${el.textContent}` }));
    }
    return [];
}

/** 본문에서 한 덩이로 묶인 대사들. 문단 안에 든 묶음은 그 문단이 이미 이야기 문단이라 뺀다 */
export function groupedIn(body, skip = SKIP) {
    const found = [];
    for (const only of body.querySelectorAll('div > span:only-child')) {
        const group = only.parentElement;
        if (group === body || group.closest(`${PARA}, ${OURS}, ${skip}`) || !inBody(group, body)) continue;
        found.push(...linesOf(group));
    }
    return found;
}

/** 새로 붙은 요소가 묶음일 수 있나(본문 감시가 부른다: 값싼 것만 본다) */
export const maybeGroup = node => node.nodeType === 1 && node.tagName === 'DIV' && node.children.length === 1 && node.firstElementChild.tagName === 'SPAN';

/** 화면의 대사가 그 번역 문단의 끝과 같은 글인가: 다른 기능이 그린 비슷한 꼴의 칸을 대사로 세지 않게 */
export const endsWithLine = (paragraph, el) => lettersOf(paragraph).endsWith(lettersOf(el.textContent));

/** 이름 | "대사" 꼴 원문의 앞 이름표는 뺀다: 묶음에는 이름이 맨 위에 한 번만 나온다 */
const LABEL = /^\s*(?:\[[^\]\r\n]+\]|[^|｜:：\r\n"“「『«]{1,100}[|｜:：])\s*(?=["'“‘「『«])/;
export const withoutLabel = text => String(text).replace(LABEL, '');

// 문서의 스타일은 shadow root 안까지 들어오지 않는다: 원문 칸의 스타일(view.css)과, 본문이 대사와 강조에 입히는 색, 버튼 아이콘을 안에도 건다
const INNER = `
:host { position: relative; }
.btr-view { display: block; }
.btr-view:empty { display: none; }
.btr-view .btr-view-fixed:last-child, .btr-view .btr-view-peek:last-child { margin-bottom: 4px; }
.btr-view .btr-view-bubble, .btr-view .btr-view-bubble[data-on] { min-width: min(16em, 70vw); }
q { color: var(--SmartThemeQuoteColor); }
q::before, q::after { content: none; }
em, i { color: var(--SmartThemeEmColor); }
q em, q i { color: inherit; }
.fa-solid { font: 900 1em/1 "Font Awesome 6 Free"; }
.fa-pen-to-square::before { content: "\\f044"; }
.fa-rotate::before { content: "\\f2f1"; }
`;
let sheets = null;

function innerSheets() {
    if (sheets) return sheets;
    const view = new CSSStyleSheet(), inner = new CSSStyleSheet();
    inner.replaceSync(INNER);
    fetch(new URL('./view.css', import.meta.url)).then(r => r.text()).then(css => view.replace(css))
        .catch(error => console.warn('[번역] 대사 원문 칸의 스타일을 읽지 못했어요', error));
    sheets = [view, inner];
    return sheets;
}

const places = new WeakMap();   // 대사 칸 → 그 안의 원문 자리

/** 대사 칸 안, 대사 글 아래의 원문 자리. 다른 기능이 이미 shadow root 를 단 칸이면 null */
export function placeIn(el) {
    if (places.has(el)) return places.get(el);
    if (el.shadowRoot) return null;
    const root = el.attachShadow({ mode: 'open' }), place = document.createElement('div');
    root.adoptedStyleSheets = innerSheets();
    place.className = 'btr-view';
    root.append(document.createElement('slot'), place);
    places.set(el, place);
    return place;
}

/** 이미 만든 원문 자리. 없으면 undefined */
export const placeOf = el => places.get(el);
