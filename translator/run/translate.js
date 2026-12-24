// 번역 한 번. 실리태번도 화면도 모른다: 필요한 것은 전부 넘겨받는다.
//
// 흐름: 조각내기 → 이미 있는 번역 채우기 → 가리기 → 한도에 맞춰 묶기 → 보내고 받는 대로 풀기 → 잇기(끊긴 답은 이어 받지 않는다: 받은 데까지만)
// 답 하나는 요청 한 번이다: 원문이 남은 조각 · 끝이 끊긴 조각을 저절로 다시 보내지 않는다(남은 것은 다시 번역 버튼으로).
// 받은 조각은 버리지 않는다: 조각이 닫힐 때마다 onPiece 로 알리고(부르는 쪽이 적어 둔다), 실패해도 그때까지의 결과를 오류에 실어 보낸다.
// 예외 하나: 문단 번호가 어긋난 답(core/reply.js finish 의 shifted)은 그 묶음의 조각을 하나도 붙이지 않는다(이 기능 때문에 이 파일을 고침).

import { split, join, isSent } from '../core/split.js';
import { mask, unmask, hasBody } from '../core/protect.js';
import { feed, finish, speakersOf, cutShort } from '../core/reply.js';
import { build, groups, SHAPE, PLAIN_SHAPE } from '../core/request.js';
import { doubts } from '../core/checks.js';
import { restoreData } from '../core/data-block.js';
import { labeled, needsMarks, lettersOfBlock } from '../core/people.js';
import { sourceLanguage } from '../core/lang.js';

/**
 * @param {object} job
 * @param {string} job.text 원문
 * @param {RegExp[]} [job.hold] 보내지 않고 제자리에 둘 글의 규칙
 * @param {RegExp[]} [job.cover] 조각 안에서 가릴 글의 규칙
 * @param {(body: string) => boolean} [job.skip] 보내지 않을 문단인가
 * @param {(src: string) => string | undefined} [job.have] 이 조각의 번역을 이미 갖고 있으면 그 글
 * @param {(info: { lang: string, bodies: string[], source: string, sources: string[] }) => object} job.parts
 *   요청에 넣을 것 { method, rules, people, terms, context, notes, letters?, redo?, guidance?, previous? }. 묶음마다 부른다(용어 · 사람은 그 묶음의 글로 고른다).
 *   sources: 보내는 조각의 원문(가리기 전). letters: 사람 묶음의 글자 → 사람(core/people.js letters). 안 주면 사람 묶음 글에서 글자 → 이름을 읽는다
 * @param {(text: string, o: { fixed: string, onText: (raw: string) => void, signal?: AbortSignal }) => Promise<string>} job.send
 *   요청을 보내고 답 전체를 돌려준다. onText 에는 지금까지 온 답 전체를 준다
 * @param {number} [job.outputTokens] 연결의 출력 한도(모르면 0)
 * @param {string} [job.lang] 원문 언어(안 주면 글에서 가린다)  @param {string} [job.shape] 답 형식(안 주면 대사 주인 표시까지 쓰는 본문용)
 * @param {{ bodies: string[], note: (from: number, to: number) => string, onExtra: (index: number, text: string) => void, sent?: boolean, optional?: number,
 *   above?: boolean, onBody?: (src: string, text: string) => void, mark?: () => number, undo?: (mark: number) => void }} [job.extras]
 *   본문과 같은 요청에 실어 보낼 글(화면 글자). 실어 보냈으면 sent 를 true 로 적는다. optional: 앞에서부터 이 수만큼은 답이 안 와도 되는 글.
 *   above: 화면에서 본문 위에 있는 글이라 본문 앞에 싣는다. onBody: 본문 조각의 번역을 받을 때마다 알린다(화면 프레임에 옮겨 그린 본문 줄을 바로 입히게).
 *   mark · undo: 받는 중에 넘긴 답을 번호가 어긋난 답이면 되돌린다(mark 가 준 자리 뒤로 적은 것)
 * @param {{ text: string, hold: RegExp[], got: Map<string, string>, note: (from: number, to: number) => string }} [job.reasoning]
 *   요청 맨 뒤에 같이 실을 추론(job/reasoning.js). 본문처럼 문단으로 나누고 가린다. 안 온 문단은 원문으로 두고 failed 에 세지 않는다
 * @param {boolean} [job.whole] 글을 나누지 않고 한 조각으로 보낸다(원문과 기존 번역을 묶어 보내 고친 번역 하나를 받을 때). hold 는 그 조각 안에서 가린다
 * @param {(event: object) => void} [job.onEvent] 진행 이벤트: start · group · piece(text() = 지금까지의 글) · end
 * @param {(piece: { index: number, src: string, text: string }) => void} [job.onPiece] 조각이 닫힐 때마다
 * @param {AbortSignal} [job.signal]
 * @returns {Promise<{ text: string, lang: string, pieces: object[], failed: number[], requests: number, repaired: number, shifted: boolean }>}
 *   pieces[i]: { kind, src, out?, from?: 'model' | 'kept', speakers?, patched?, doubt?: string[] }  failed: 번역이 안 온 조각 번호(원문 그대로 둠). repaired 는 늘 0(다시 보내지 않는다)
 *   speakers: 그 조각에서 말한 사람. 표의 사람은 그 사람의 화면 이름(한글 표기, 없으면 첫 원문 이름) 하나로 모은다(같은 사람의 여러 표기가 한 사람),
 *   표에 없는 이름은 모델이 적은 그대로, 모름은 ''
 */
export async function translate(job) {
    const run = plan(job);
    const { pieces, todo, onEvent } = run;
    // kept: 기억에서 채운 문단(보내지 않는다). 받는 동안 미리 보기가 처음부터 번역으로 보여 주게 같이 싣는다(job/closed.js)
    const kept = pieces.filter(p => p.from === 'kept').map(p => ({ src: p.src, text: p.out }));
    onEvent({ type: 'start', total: pieces.filter(isSent).length, ready: kept.length, sending: todo.length, kept });
    try {
        await sendGroups(run);
    } catch (error) {
        error.partial = snapshot(run);
        throw error;
    }
    const out = snapshot(run);
    onEvent({ type: 'end', failed: out.failed.length, requests: out.requests });
    return out;
}

/** 원문을 조각으로 나누고, 이미 번역이 있는 조각을 채우고, 보낼 조각을 가려 둔다 */
function layout({ text, hold = [], cover = [], skip, have = () => undefined, whole = false }) {
    const pieces = whole ? [{ kind: 'text', src: text, holds: [], wrap: '' }] : split(text, { hold, skip }).map(piece => ({ ...piece }));
    const todo = [];
    pieces.forEach((piece, index) => {
        if (!isSent(piece)) return;
        const kept = have(piece.src);
        if (typeof kept === 'string') { piece.out = kept; piece.from = 'kept'; return; }
        const masked = whole ? mask(piece, hold, { shared: true }) : mask(piece, cover);
        if (hasBody(masked)) todo.push({ index, masked });
    });
    return { pieces, todo };
}

/** 번역 한 번의 상태 */
function plan(job) {
    const { reasoning } = job;
    return {
        ...layout(job), lang: job.lang ?? sourceLanguage(job.text),
        reasoning: reasoning ? { ...reasoning, ...layout({ text: reasoning.text, hold: reasoning.hold, skip: job.skip, have: src => reasoning.got.get(src) }) } : null,
        shape: job.shape, extras: job.extras, requests: 0, repaired: 0,
        parts: job.parts, send: job.send, signal: job.signal, outputTokens: job.outputTokens ?? 0,
        onEvent: job.onEvent ?? (() => {}), onPiece: job.onPiece ?? (() => {}),
    };
}

/** 지금까지의 결과 */
function snapshot(run) {
    const done = new Map();
    run.pieces.forEach((piece, i) => { if (typeof piece.out === 'string') done.set(i, piece.out); });
    return {
        text: join(run.pieces, done), lang: run.lang, pieces: run.pieces,
        failed: run.todo.filter(item => !done.has(item.index)).map(item => item.index),
        requests: run.requests, repaired: run.repaired, shifted: Boolean(run.shifted),
        reasoning: reasoningSnapshot(run.reasoning),
    };
}

/** 지금까지 받은 추론 번역(못 받은 문단은 원문). 하나도 못 받았으면 null */
function reasoningSnapshot(reasoning) {
    const done = new Map((reasoning?.pieces ?? []).map((piece, i) => [i, piece.out]).filter(([, text]) => typeof text === 'string'));
    return done.size ? { source: reasoning.text, text: join(reasoning.pieces, done), pieces: reasoning.pieces } : null;
}

const shownOf = person => person?.ko || person?.names?.[0] || '';

/** 그 조각에서 말한 사람: 원문의 이름표(이름 | "대사") + 모델이 문단 머리에 적은 글자 · 이름 */
function speakersIn(src, sent, got, table) {
    const said = speakersOf(got, table, sent);
    return [...new Set([...labeled(src), ...said.known.map(person => (typeof person === 'string' ? person : shownOf(person))).filter(Boolean), ...said.names, ...(said.unknown ? [''] : [])])];
}

/**
 * 받는 중 닫힌 조각: feed(raw, count) 와 늘 같은 값을 주되, 글 조각마다 답 전체를 처음부터 다시 읽지 않는다. job/closed.js 도 쓴다.
 * 지난번 읽은 글 뒤에 글이 붙기만 했고, 붙은 글에 줄바꿈 · '¶'(문단 머리) · '<'(머리 앞 추론 블록)가 없고, 지난번 마지막 줄이
 * 쓰다 만 머리('¶' · '¶1' 뒤에 숫자가 더 올 수 있다)나 쓰다 만 태그('<thi')가 아니면 문단 나눔이 그대로다
 * (닫힌 조각은 그대로, 쓰는 중인 마지막 조각만 길어진다): 지난 값을 그대로 준다
 */
export function streamFeed(count) {
    let seen = null, tail = '', last = [];
    return raw => {
        const text = String(raw ?? '');
        if (seen !== null && text.startsWith(seen) && !/[\n\r¶<]/.test(text.slice(seen.length))
            && !/^[ \t]*¶[ \t]*\d*$/.test(tail) && !/<[^>]*$/.test(tail)) return last;
        seen = text;
        tail = text.slice(Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r')) + 1);
        last = feed(text, count);
        return last;
    };
}

/** 답 하나를 그 조각에 붙인다. 이미 번역이 붙은 조각은 그대로 둔다(받는 중에 붙인 것) */
function accept(run, item, got, table) {
    const piece = run.pieces[item.index];
    if (typeof piece.out === 'string') return;
    // 문단 안 JSON 자료는 원문 프레임으로 되돌린 글을 쓴다(core/data-block.js): 아래 확인 · 화면 · 번역 기억이 모두 이 글을 본다.
    //   받는 중에도 닫힌 문단만 여기 오므로 JSON 이 덜 닫힌 글을 다루지 않는다
    got = { ...got, text: restoreData(item.masked.body, got.text) };
    const back = unmask(got.text, item.masked);
    piece.out = item.masked.head + back.text + item.masked.tail;
    piece.from = 'model';
    piece.patched = back.patched;
    piece.speakers = speakersIn(piece.src, item.masked.body, got, table);
    // 확인 셋(core/checks.js): 걸린 조각은 붙이되 번역 기억에 넣지 않고(job/engine.js remember), 짝 기록에 표시해 다시 번역 패널에서 먼저 골라 둔다
    piece.doubt = doubts(item.masked.body, got.text, { korean: run.shape !== PLAIN_SHAPE });
    if (got.cut) piece.doubt.push('cut');   // 끊긴 답의 마지막 조각(sendRound): 끝 모양은 멀쩡해도 다 받았는지 알 수 없다
    run.extras?.onBody?.(piece.src, piece.out);
    run.onPiece({ index: item.index, src: piece.src, text: piece.out });
    const done = run.pieces.filter(p => isSent(p) && typeof p.out === 'string').length;
    run.onEvent({ type: 'piece', index: item.index, done, text: () => snapshot(run).text });
}

/** 추론 문단 하나의 답을 붙인다 */
function acceptReasoning(reasoning, item, got) {
    const piece = reasoning.pieces[item.index];
    if (typeof piece.out === 'string') return;
    piece.out = item.masked.head + unmask(restoreData(item.masked.body, got.text), item.masked).text + item.masked.tail;
    piece.from = 'model';
    reasoning.got.set(piece.src, piece.out);
}

// 문단마다 짝인 목록을 덧붙인 글 수(first)만큼 앞에 빈칸으로 밀기
function padFilling(filling, first) {
    for (const key of ['known', 'previous']) if (first && Array.isArray(filling[key])) filling[key] = [...Array(first).fill(''), ...filling[key]];
}
// 끊긴 답의 마지막 조각: 쓰다 만 자리표만 떼어 붙이거나 의심으로 적음
function settleSuspect(done, items, first, doubtful) {
    const got = done.pieces[done.suspect], trimmed = withoutHalfMark(got.text);
    // 끝 모양만으로는 모자라다: 여러 문장 문단은 문장 끝에서 끊겨도 멀쩡해 보인다(저장본 답 796곳을 잘라 보니 붙인 177개 가운데 129개가 덜 온 글).
    //   그래서 글 뒤의 것(자리표 · 다음 머리)을 쓰다 끊긴 때만, 곧 번역 글은 다 쓴 뒤에 끊긴 때만 붙인다
    if (trimmed && trimmed !== got.text.trimEnd() && !cutShort(items[done.suspect - first].masked.body, trimmed)) Object.assign(got, { text: trimmed, cut: true });
    else doubtful.add(done.suspect);
}
/**
 * 조각 묶음 하나를 보내고 답을 붙인다. 끊긴 답 · 빠진 조각은 다시 받지 않는다(받은 데까지만).
 * @param {{ extras?: object, reasoning?: object }} [o] extras: 본문 조각과 같은 요청으로 실어 보내는 글(화면 글자). 보통 본문 조각 뒤에,
 *   화면에서 본문 위에 있으면(extras.above) 본문 조각 앞에 싣는다: 답은 요청 차례로 오므로 화면 위쪽 글부터 받는다. 답은 extras.onExtra 로 넘긴다
 *   reasoning: 맨 뒤에 싣는 추론(run.reasoning)
 */
async function sendRound(run, items, { extras = null, reasoning = null } = {}) {
    const own = items.map(item => item.masked.body), more = extras?.bodies ?? [];
    const above = more.length > 0 && Boolean(extras.above);
    const thoughts = reasoning?.todo ?? [], thoughtBodies = thoughts.map(item => item.masked.body);
    const bodies = [...(above ? [...more, ...own] : [...own, ...more]), ...thoughtBodies];
    // 요청 안 자리: 본문 조각은 first 부터, 덧붙인 글은 extraAt 부터
    const first = above ? more.length : 0, extraAt = above ? 0 : own.length, thoughtAt = own.length + more.length;
    const isOwn = k => k >= first && k < first + items.length;
    const cells = items.map((item, i) => (run.pieces[item.index].kind === 'cell' ? first + i : -1)).filter(i => i >= 0);
    thoughts.forEach((item, i) => { if (reasoning.pieces[item.index].kind === 'cell') cells.push(thoughtAt + i); });
    // 말한 사람을 적게 할지: 이름표 없는 대사 줄이 있을 때만(본문 형식일 때). 사람 묶음의 글자도 이때만 싣는다
    const marks = (!run.shape || run.shape === SHAPE) && needsMarks(own);
    const filling = run.parts({ lang: run.lang, bodies: own, source: [...own, ...thoughtBodies].join('\n\n'), sources: items.map(item => run.pieces[item.index].src), marks });
    // 문단마다 짝인 목록(말한 사람, 앞 번역)은 본문 조각 차례다: 덧붙인 글이 앞에 실리면 그 수만큼 빈칸을 앞에 둔다.
    //   안 밀었더니 대사마다 몇 문단 뒤 대사의 사람이 적혀 나가, 말한 사람이 둘로 저장됐다
    padFilling(filling, first);
    if (more.length) filling.notes = [...(filling.notes ?? []), extras.note(extraAt + 1, extraAt + more.length)];
    if (thoughts.length) filling.notes = [...(filling.notes ?? []), reasoning.note(thoughtAt + 1, thoughtAt + thoughts.length)];
    // 답의 글자를 풀 표: 넘겨받은 것, 없으면 사람 묶음 글에서 글자 → 이름(이름은 부르는 쪽이 사람으로 다시 찾는다)
    const table = filling.letters ?? lettersOfBlock(filling.people);
    const built = build({ ...filling, bodies, marks, cells, ...(run.shape ? { shape: run.shape } : {}) });
    run.requests++;

    // 받는 중: 닫힌 조각부터 붙인다. 덧붙인 글(화면 글자)도 받는 대로 넘긴다.
    //   번호가 어긋난 답인지는 답이 끝나야 아는데, 그때는 dropRound 가 받는 중에 넘긴 것까지 되돌린다(extras.undo)
    const mark = run.extras?.mark?.() ?? 0;
    let shown = 0;
    const closedOf = streamFeed(bodies.length);
    const onText = soFar => {
        const closed = closedOf(soFar);
        for (; shown < closed.length; shown++) take(shown, closed[shown]);
    };
    // 조각 번호가 본문 것이면 본문에 붙이고, 덧붙인 글이면 그쪽으로 넘긴다(받는 중에 넘긴 것은 끝에서 다시 넘기지 않는다)
    const given = new Set();
    const take = (k, got) => {
        if (k >= thoughtAt) { if (got?.text) acceptReasoning(reasoning, thoughts[k - thoughtAt], got); }
        else if (isOwn(k)) accept(run, items[k - first], got, table);
        else if (got?.text && !given.has(k)) { given.add(k); extras.onExtra(k - extraAt, got.text); }
    };
    const done = finish(await run.send(built.text, { fixed: built.fixed, signal: run.signal, onText }), bodies.length);
    if (more.length) extras.sent = true;
    if (done.shifted) return dropRound(run, items, mark);
    // 끝이 문장 중간에서 끊긴 조각은 붙이지 않는다(못 받은 조각으로 남아 다시 누르면 그것만 나간다): 끝 모양으로 본다(cutShort).
    //   답이 끊겼을 때 마지막으로 온 조각(받는 중에 이미 닫혀 붙은 것이 아니면)은 끝에 쓰다 만 자리표만 떼고 끝 모양을 본다.
    //   번역은 다 왔는데 그 뒤의 자리표만 쓰다 만 답이 있었다(출력 한도에 닿음): 그 조각을 버리면 번역이 왔는데도 원문이 남았다.
    //   끝 모양이 멀쩡하면 붙이되 의심으로 적는다(기억에 안 넣고 다시 번역 패널에서 먼저 골라 둠). 빠진 자리표는 unmask 가 되돌린다.
    //   번호는 다 왔어도 맨 끝 조각의 끝 모양이 끊긴 형식일 때도 붙이지 않는다(뒤에 덧붙인 글이 있으면 본문의 끝은 답의 끝이 아니다. 앞에 실었으면 답의 끝이다)
    //   안 와도 되는 덧붙인 글(extras.optional: 이름만 든 문단)만 빠진 답은 끊긴 답으로 보지 않는다: 모델이 그 문단을 안 적었을 뿐일 수 있어,
    //   본문의 끝은 번호가 다 온 답과 같이 끝 모양으로만 본다(안 그러면 그 문단을 빠뜨린 답마다 본문 마지막 문단이 원문으로 남는다)
    // 아래 번호(last · suspect · missing · doubtful)는 모두 요청 안 자리다
    const last = first + items.length - 1, doubtful = new Set();
    //   맨 뒤에 실은 추론만 빠진 답도 같다: 본문과 화면 글자는 번호가 다 왔다
    const onlyThoughtsMissing = thoughts.length > 0 && done.missing.every(k => k >= thoughtAt);
    const spared = done.cut && (onlyThoughtsMissing || (more.length === (extras?.optional ?? 0) && done.missing.every(k => !isOwn(k))));
    if (done.cut && !spared && done.suspect >= shown && isOwn(done.suspect)) {
        settleSuspect(done, items, first, doubtful);
    }
    // 추론에서 끊겼으면 쓰다 만 마지막 문단은 붙이지 않는다(원문으로 남는다)
    if (done.cut && done.suspect >= Math.max(shown, thoughtAt)) doubtful.add(done.suspect);
    if ((spared || (!done.cut && !thoughts.length && (!more.length || above))) && done.pieces[last] && cutShort(items[items.length - 1].masked.body, done.pieces[last].text)) doubtful.add(last);
    done.pieces.forEach((got, i) => { if (got && !doubtful.has(i)) take(i, got); });
    return { cut: (done.cut && !spared) || doubtful.size > 0 };
}

/**
 * 번호가 어긋난 답: 이 묶음에서 받는 중에 붙인 조각까지 떼어 하나도 붙이지 않는다(못 받은 조각으로 남아 다시 누르면 다시 나간다).
 * 받는 중에 화면 글 기록에 넘긴 것(덧붙인 글의 답, 화면 프레임에 옮겨 그린 본문 줄)도 mark 뒤로 적은 것을 되돌린다.
 * 기억에서 채운 조각 · 다른 묶음의 조각은 그대로다
 */
function dropRound(run, items, mark = 0) {
    run.extras?.undo?.(mark);
    for (const piece of run.reasoning?.pieces ?? []) {
        if (piece.from !== 'model') continue;
        run.reasoning.got.delete(piece.src);
        delete piece.out;
        delete piece.from;
    }
    for (const item of items) {
        const piece = run.pieces[item.index];
        if (piece.from !== 'model') continue;
        for (const key of ['out', 'from', 'patched', 'speakers', 'doubt']) delete piece[key];
    }
    run.shifted = true;
    console.info('[번역] 문단 번호가 어긋난 답이 와서 이 묶음은 붙이지 않았어요');
    return { cut: true };
}

// 답 끝에 쓰다 만 것: 자리표('[[' · '[[__VA' · '[[__VAR_0__]' 처럼 닫히지 않은 것. 다 쓴 '[[__VAR_0__]]' 는 맞지 않는다),
//   다음 문단 머리의 '¶' 만 쓴 줄(번호가 아직 안 와 새 문단으로 읽히지 않고 이 조각 끝에 붙는다)
const HALF_MARK = /\s*\[(?:\[_{0,2}|_{1,2})(?:V(?:A(?:R(?:_\d*(?:_{1,2}\]?)?)?)?)?)?$/;   // 홑 '[' 만으로는 떼지 않는다(자료 덩어리의 '[' 가 끝에 올 수 있다)
const HALF_HEAD = /\n[ \t]*¶[ \t]*$/;
const withoutHalfMark = text => String(text ?? '').replace(HALF_HEAD, '').replace(HALF_MARK, '').trimEnd();

/** 출력 한도에 맞춰 묶어 차례로 보낸다. 못 받은 조각은 저절로 다시 보내지 않는다 */
async function sendGroups(run) {
    const order = run.todo.length ? groups(run.todo.map(item => item.masked.body), run.outputTokens, run.lang) : [];
    // 본문은 기억에 다 있고 추론만 남았으면 추론만 보낸다
    if (!order.length && run.reasoning?.todo.length) order.push([]);
    if (order.length > 1) run.onEvent({ type: 'group', count: order.length });
    for (const [n, group] of order.entries()) {
        if (run.signal?.aborted) throw Object.assign(new Error('멈췄어요.'), { name: 'AbortError' });
        // 덧붙이는 글은 마지막 묶음에 한 번만 싣는다(보낼 본문 조각이 하나도 없으면 싣지 않는다: 부르는 쪽이 따로 보낸다)
        const last = n === order.length - 1;
        const extras = last && group.length && run.extras?.bodies.length ? run.extras : null;
        // 끊긴 답은 저절로 이어 받지 않는다: 받은 데까지만 쓰고, 남은 조각은 못 받은 것으로 남는다(다시 누르면 남은 것만 나간다)
        await sendRound(run, group.map(i => run.todo[i]), { extras, reasoning: last ? run.reasoning : null });
    }
}
