// 사용자가 '원문으로 볼 정규식'으로 고른 것이 그린 자리를 화면에서 찾는다. 그 자리의 글은 입히지도 묻지도 않는다.
// 글이 같은지만 보면 다른 상태창의 같은 글까지 원문으로 남으므로, 그 정규식이 낸 글 묶음이 이어서 나오는 자리를 찾는다.
// 나무는 lines.js 와 같은 것만 읽는다(nodeType · tagName · childNodes · nodeValue). 실리태번을 모른다.

import { scan, keyOf } from './lines.js';

const OPEN = '', CLOSE = '';   // 정규식이 낸 글의 앞뒤에 잠시 두는 글자(글에 쓰이지 않는 자리)
const PAGE = /<(?:!doctype|html|head|body)\b/i;
const CODE_LINE = 20;   // 이보다 짧은 코드 줄(닫는 괄호 등)은 어느 화면에나 있어 세지 않는다(안 잰 값)
const SAME_PAGE = 0.5;  // 화면을 그리는 쪽이 코드를 조금 고쳐 넣으므로 다 같기를 바라지 않는다(안 잰 값)

/**
 * 정규식 하나가 이 글에서 낸 블록들.
 * @param {object} script 실리태번 정규식  @param {string[]} sources 그 메시지의 글들
 * @param {(script: object, text: string) => string} run 정규식을 돌리는 함수(실리태번의 것)
 * @returns {string[]}
 */
export function blocksOf(script, sources, run) {
    const marked = { ...script, replaceString: OPEN + (script.replaceString ?? '') + CLOSE }, out = new Set();
    for (const source of sources) {
        for (const hit of run(marked, source).matchAll(/([\s\S]*?)/g)) if (hit[1].trim()) out.add(hit[1]);
    }
    return [...out];
}

const classOf = el => String(el?.getAttribute?.('class') ?? '').split(/\s+/).map(name => name.replace(/^custom-/, '')).sort().join('.');
const signature = node => [node.parentNode, node.parentNode?.parentNode].map(el => `${el?.tagName ?? ''}.${classOf(el)}`).join('<');

/** 줄들을 글 조각으로 펴고, 조각마다 키가 이어 붙인 글의 어디에 놓이는지 적는다 */
function flat(lines) {
    const spots = [];
    let key = '';
    for (const line of lines) {
        for (const node of line.nodes) {
            const own = keyOf(node.nodeValue);
            if (!own) continue;
            spots.push({ line, node, from: key.length, to: key.length + own.length });
            key += own;
        }
    }
    return { spots, key };
}

/** 이어 붙인 글에서 글 묶음이 조각의 처음부터 조각의 끝까지 꼭 맞게 놓인 자리들 */
function runsOf(screen, key) {
    const starts = new Map(screen.spots.map((spot, i) => [spot.from, i])), ends = new Map(screen.spots.map((spot, i) => [spot.to, i])), out = [];
    for (let at = screen.key.indexOf(key); at >= 0; at = screen.key.indexOf(key, at + 1)) {
        const first = starts.get(at), last = ends.get(at + key.length);
        if (first !== undefined && last !== undefined) out.push(screen.spots.slice(first, last + 1));
    }
    return out;
}

/**
 * 블록의 글(html) → 화면의 줄들 가운데 그 블록이 그린 줄을 찾는 함수.
 * @param {string[]} blocks  @param {(html: string) => object} parse html → 나무  @param {(el: object) => boolean} skip
 * @returns {(lines: object[]) => Set<object>}
 */
export function leaver(blocks, parse, skip) {
    const parsed = blocks.map(html => ({ page: PAGE.test(html), ...flat(scan(parse(html.replace(/```[a-z]*\n?|```/g, '')), { skip })) })).filter(block => block.key);
    return lines => {
        const left = new Set();
        if (!parsed.length) return left;
        const screen = flat(lines);
        for (const block of parsed) {
            const runs = runsOf(screen, block.key), sign = signature(block.spots[0].node);
            const same = runs.filter(run => signature(run[0].node) === sign);
            for (const run of same.length ? same : runs) for (const spot of run) left.add(spot.line);
            if (!runs.length && !block.page) for (const line of alike(screen, block)) left.add(line);
        }
        return left;
    };
}

/** 뒤에 도는 정규식이 블록 안의 글을 바꿔 묶음째로는 안 맞을 때: 글과 놓인 요소가 같은 줄만 */
function alike(screen, block) {
    const idOf = spot => `${keyOf(spot.node.nodeValue)} ${signature(spot.node)}`;
    const ids = new Set(block.spots.map(idOf));
    return screen.spots.filter(spot => ids.has(idOf(spot))).map(spot => spot.line);
}

const codeLines = new Map();   // 템플릿 글 → 그 템플릿의 코드 줄들
const CODE_LINES_MAX = 200;   // 정규식을 고치는 동안 옛 템플릿 글이 쌓이지 않게: 넘으면 가장 먼저 읽은 것부터 버린다(live.js 템플릿 기억과 같은 수)
/** 템플릿의 style · script 안 줄들. 값이 들어가는 자리($1 · {{…}})가 든 줄은 뺀다 */
function codeOf(template) {
    if (!codeLines.has(template)) {
        const code = [...template.matchAll(/<(style|script)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => m[2]).join('\n');
        codeLines.set(template, [...new Set(code.split('\n').map(line => line.trim()))].filter(line => line.length >= CODE_LINE && !/\$(?:\d|<)|\{\{/.test(line)));
        if (codeLines.size > CODE_LINES_MAX) codeLines.delete(codeLines.keys().next().value);
    }
    return codeLines.get(template);
}

/**
 * iframe 화면의 코드와 가장 많이 겹치는 템플릿.
 * @param {string} code 그 화면의 style · script 글  @param {string[]} templates
 * @returns {string | null}
 */
export function drawnBy(code, templates) {
    let best = null, most = SAME_PAGE;
    for (const template of templates) {
        const lines = codeOf(template);
        if (!lines.length) continue;
        const share = lines.filter(line => code.includes(line)).length / lines.length;
        if (share > most) { most = share; best = template; }
    }
    return best;
}
