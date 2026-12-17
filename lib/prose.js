// 메시지 본문에서 이야기 문단 요소(문단, 목록 항목, 인용, 제목)를 찾고 그 글자를 읽는다. 번역기와 고칠 때 자리 지키기(lib/edit-place.js)가 같이 쓴다.

export const PROSE = 'p, span.btr-view-para, li, blockquote, h1, h2, h3, h4, h5, h6';
export const OURS = '.btr-view-box, .btr-view-acts';   // 번역기 보기 방식(translator/ui/message/view.js)이 넣은 칸
const PARA = 'btr-view-para';
/** 이야기 문단으로 보지 않는 곳: 코드, 접기 제목, 스크립트로 그린 프레임 */
export const SKIP = 'pre, code, summary, iframe, .TH-render';

// 메시지 글의 HTML 이 들고 온 클래스에는 실리태번이 custom- 을 붙인다: 이 클래스가 있으면 정규식이나 카드가 그린 프레임이다
const drawn = node => [...(node.classList || [])].some(name => name.startsWith('custom-'));

/**
 * 프레임 안의 요소가 이야기 문단인가: 본문을 통째로 감싼 프레임(접기 칸 안에 이야기 문단들)이면 그 안의 문단은 본문이다.
 * 클래스 없는 문단이 그 프레임 바로 아래에 둘 이상일 때만(상태창의 값 한 줄을 문단으로 세지 않게)
 */
const wrapsBody = (frame, el) => el.classList.contains(PARA) || (!el.getAttribute('class') && frame.querySelectorAll(':scope > p:not([class])').length >= 2);

function isProse(el, body, skip) {
    let inBody = false;
    for (let node = el; node && node !== body; node = node.parentElement) {
        if (node.matches(skip)) return false;
        if (inBody || !drawn(node)) continue;
        if (node === el || !wrapsBody(node, el)) return false;
        inBody = true;   // 본문을 감싼 프레임을 지났으면 그 바깥 프레임도 지난다
    }
    return true;
}

/**
 * 본문의 이야기 문단 요소들(문단, 목록 항목, 인용, 제목). 안쪽 것만 센다:
 * 느슨한 목록과 인용은 항목 안에 문단이 또 있어서, 바깥과 안쪽을 둘 다 세면 원문 칸이 두 개 붙는다.
 */
export function proseIn(body, skip = SKIP) {
    const all = [...body.querySelectorAll(PROSE)].filter(el => !el.closest(OURS) && isProse(el, body, skip));
    const found = new Set(all);
    return all.filter(el => ![...el.querySelectorAll(PROSE)].some(inner => found.has(inner)));
}

/**
 * 문단 요소의 제 글자. 안에 든 작은 목록과 우리가 붙인 칸의 글은 뺀다
 * (목록 전체가 빈 줄 없이 한 문단이라, 작은 목록까지 세면 항목마다 문단 전체의 원문이 붙는다).
 */
export function ownText(el) {
    const extra = el.tagName === 'LI' ? `ul, ol, ${OURS}` : OURS;
    if (!el.querySelector(extra)) return el.textContent || '';
    const copy = el.cloneNode(true);
    copy.querySelectorAll(extra).forEach(node => node.remove());
    return copy.textContent || '';
}

const GAP = /(\n[ \t]*\n\s*)/;
const STOP = /^(DIV|P|DETAILS|SUMMARY|TABLE|UL|OL|BLOCKQUOTE|PRE|H[1-6]|HR|SECTION|ARTICLE|FIGURE|IFRAME|STYLE|SCRIPT)$/;
const looseText = box => [...box.childNodes].some(node => node.nodeType === 3 && GAP.test(node.nodeValue));

/** 글자 마디를 빈 줄에서 끊어 조각마다 새 마디로. 빈 줄 마디는 묶음 밖에 둔다 */
function cutText(node, run, flush) {
    const parts = node.nodeValue.split(GAP);
    if (parts.length === 1) { run.push(node); return; }
    parts.forEach((part, i) => {
        if (part) {
            const piece = document.createTextNode(part);
            node.before(piece);
            if (i % 2 === 0) run.push(piece);
        }
        if (i % 2) flush();
    });
    node.remove();
}

function wrapRuns(box, skip) {
    const run = [];
    const flush = () => {
        if (run.some(node => (node.textContent || '').trim())) {
            const span = document.createElement('span');
            span.className = PARA;
            run[0].before(span);
            span.append(...run);
        }
        run.length = 0;
    };
    for (const node of [...box.childNodes]) {
        if (node.nodeType === 3) cutText(node, run, flush);
        else if (node.nodeType === 1 && (STOP.test(node.tagName) || node.matches(skip))) flush();
        else run.push(node);
    }
    flush();
}

/**
 * 본문을 감싼 프레임 안에 이야기가 문단 요소 없이 빈 줄로만 나뉜 글자 덩어리로 들어 있으면, 빈 줄마다 끊어 문단 하나씩 span 으로 감싼다.
 * 모양은 그대로이고, 누르기와 원문 칸이 문단 요소처럼 된다. 한 번 본 프레임은 다시 건드리지 않는다
 * (감쌀 것이 없어도 마디를 갈아 끼우면 부를 때마다 화면이 바뀌어, 바뀜을 지켜보는 쪽이 다시 부른다).
 */
export function wrapLoose(body, skip = SKIP) {
    for (const box of body.querySelectorAll('[class*="custom-"]')) {
        if (box.dataset.btrSplit || box.closest(`${skip}, ${OURS}`) || !looseText(box)) continue;
        box.dataset.btrSplit = '1';
        wrapRuns(box, skip);
    }
}
