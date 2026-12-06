// 캐릭터 목록 창 정보 화면에 넣는 한 줄 글 만들기: 마지막 대사, 한 줄 소개.
// 메시지 원문에는 생각 칸 · 코드 칸 · 상태창 HTML · 마크다운 기호가 섞여 있어 그대로 넣으면 '<think> ## Step …' 처럼 보였음.
// 실리태번을 읽지 않는 글 처리만 둔다(그림 시험 페이지에서도 그대로 씀).

// 안 글째 뺄 칸 태그: 상태창 · 접는 칸 · 표처럼 본문 옆에 붙는 칸.
//   직접 지은 태그(<content> 등)는 본문 전체를 감싸는 데도 쓰여서 안 글째 빼면 대사까지 사라졌음: 태그만 걷고 안 글은 남김
const BLOCKS = 'div|details|summary|table|section|aside|pre|ul|ol|header|footer|nav|figure|center|svg|style|script';
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', '#39': '\'', nbsp: ' ' };

const dropThinking = (text) => text
    .replace(/<(think|thinking)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    // 닫는 태그 없이 끝난 생각 칸(답이 생각 도중 끊김): 뒤는 전부 생각이라 뺌
    .replace(/<(think|thinking)\b[^>]*>[\s\S]*$/i, ' ');

const dropCode = (text) => text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');

/** 칸 태그를 안 글째 뺌. 같은 이름이 겹친 칸도 안쪽부터 지우도록 여러 번(정한 횟수, 잰 값 아님) */
function dropBlocks(text) {
    const pair = new RegExp(`<(${BLOCKS})\\b[^>]*>((?:(?!<\\1\\b)[\\s\\S])*?)<\\/\\1\\s*>`, 'gi');
    for (let i = 0; i < 12; i++) {
        const next = text.replace(pair, ' ');
        if (next === text) break;
        text = next;
    }
    return text;
}

const stripTags = (text) => text.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, ' ');

const decode = (text) => text.replace(/&(#?\w+);/g, (all, name) => ENTITIES[name.toLowerCase()] ?? all);

function dropMarkdown(text) {
    return text
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}(#{1,6}\s*|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
        .replace(/^\s*([-*_=])\1{2,}\s*$/gm, '')
        .replace(/(\*{1,3}|_{2,3}|~~|`)/g, '');
}

// 줄 끝은 \n 말고 \r 만 쓴 카드 메모도 있음(그대로 두면 여러 줄이 한 줄로 붙었음)
const squash = (text) => text.split(/\r\n|\r|\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** 메시지 원문 → 보이는 글 줄들. 상태창 칸을 빼니 비면(본문 전체를 칸 하나로 감싼 메시지) 태그만 걷은 글을 씀 */
// 대괄호 짝 칸([이름] … [/이름]): 답 끝에 붙는 점검 메모 같은 것이라 안 글째 뺌(안에 든 따옴표 낱말이 대사로 뽑혔음)
const dropBracketBlocks = (text) => text.replace(/\[([^\]\n/]{1,40})\][\s\S]*?\[\/\1\]/g, ' ');

function plainLines(raw) {
    const base = dropBracketBlocks(dropCode(dropThinking(String(raw ?? ''))));
    const tidy = (text) => squash(dropMarkdown(decode(stripTags(text))));
    const lines = tidy(dropBlocks(base));
    return lines.length ? lines : tidy(base);
}

// 따옴표 대사: 곧은 따옴표, 둥근 따옴표, 낫표, 겹낫표
const QUOTES = /"([^"\n]{2,})"|“([^”\n]{2,})”|「([^」\n]{2,})」|『([^』\n]{2,})』/g;
// 영어 낱말 하나만 감싼 것은 말이 아니라 서술 속 강조("saving" 같은)
const ONE_WORD = /^[A-Za-z'’-]+$/;

/**
 * 마지막 대사: 따옴표로 감싼 말이 있으면 그중 마지막(캐릭터가 마지막으로 한 말), 없으면 첫 문장.
 * 따옴표는 감싼 모양 그대로 붙여 보여 줌(서술이 아니라 말이라는 표시)
 */
export function spokenLine(raw) {
    const lines = plainLines(raw);
    const text = lines.join('\n');
    let last = null;
    for (const m of text.matchAll(QUOTES)) if (!ONE_WORD.test(m.slice(1).find(Boolean))) last = m;
    if (last) return last[0].trim();
    const first = lines[0] || '';
    const sentence = first.match(/^.*?[.!?。！？…](?=\s|$)/);
    return (sentence ? sentence[0] : first).trim();
}

/** 한 줄 소개: 실리태번 목록이 이름 밑에 보여 주는 제작자 메모의 첫 줄(태그 · 마크다운만 걷고 안 글은 남김) */
export function noteLine(raw) {
    const base = dropCode(String(raw ?? ''));
    return squash(dropMarkdown(decode(stripTags(base))))[0] || '';
}
