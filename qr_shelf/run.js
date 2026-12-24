// QR 실행: 보내는 형식 바꾸기, 실행용 연결 프로필, 실행 · 늦은 답 기다리기 · 끊긴 실행 정리, 명령 · 스와이프 감시, 답 표시
// 자리 안 적음: executeWithOptions(겹침을 알아채려고 거는 감시라 실리태번 동작을 바꾸지 않음)
import { replyShare } from '../lib/reply-share.js';
import { frameTail } from '../lib/frame-tail.js';
import { eventGroup } from '../lib/events.js';
import { esc } from '../lib/util.js';
import { ctx, LOG, S, save, lateRuns, isGenerating, shelfState, shelfHooks } from './state.js';
import { prepareMessage, speakerName, cardName } from './data.js';
import { mesElement, foldPending, cutIndices, tagSource, setHidden, applyHiddenFlags, findItemAnySection, findItemBySource, removeMessage, syncLastMesClass, redrawBox, setSwipeCounter, newRunId } from './messages.js';
import { connectionProfiles } from './organize.js';
import { holdGap } from './gap-hold.js';
import { waitLine } from './wait-line.js';
// 본체를 통째로 가져옴: setGenerationCutoff 는 고친 실리태번(중간 메시지 스와이프)에만 있어서 이름으로 가져오면 다른 실리태번에서 파일이 안 열림
import * as script from '../../../../../script.js';

// 슬래시 명령 없는 평문 QR 은 코어가 입력칸에 넣고 보내기 버튼을 누른 뒤 기다리지 않음 → 실행이 답보다 먼저 끝나
// 답에 어느 QR 것인지 못 적음. 평문 QR 의 원래 뜻(내 메시지로 보내고 답을 받음) 그대로, 보내기 모드 QR 과 같은 /send | /trigger 형식으로 실행
// (그러면 올린 내 메시지는 답이 온 뒤 dropSentMessages 가 지우고 답엔 표시가 붙음). prepareMessage 를 거친 글에 씀(먼저 바꾸면 toGenMode 가 /gen 으로 바꿈).
// 입력칸만 채우는 세트(disableSend) · 입력칸 글과 합치는 세트(injectInput)는 코어 길 그대로.
// 매크로 밖의 명령 구분 글자(| · {: · 맨 앞 ")는 백슬래시로 막음. 막을 수 없는 형식(맨 앞 'x=' 은 이름 붙은 인자로 읽힘,
// 짝 안 맞는 {{ 는 뒤의 | 를 삼킴, 구분 글자 바로 앞의 백슬래시는 파서 설정에 따라 뜻이 바뀜)도 코어 길 그대로.
function plainToScript(set, text) {
    const t = String(text ?? '');
    const body = t.trim();
    // 앞에 빈 줄 · 빈칸이 있어도 '/' 로 시작하면 실리태번이 입력칸에서 스크립트로 실행(평문 아님)
    if (body.startsWith('/') || set?.disableSend || set?.injectInput) return t;
    const opens = (body.match(/\{\{/g) ?? []).length;
    const closes = (body.match(/\}\}/g) ?? []).length;
    if (!body || /^\w+=/.test(body) || opens !== closes || /\\(?=\||\{:|")/.test(body)) return t;
    const escaped = body.split(/(\{\{[\s\S]*?\}\})/)
        .map((part, i) => (i % 2 ? part : part.replace(/\|/g, '\\|').replace(/\{:/g, '\\{:')))
        .join('')
        .replace(/^"/, '\\"');
    return `/send ${escaped} | /trigger await=true `;
}

const LAST_VAR = 'qrs_last_story_message';

// ---------- separate connection profile for running QRs ----------
const NO_PROFILE = '<None>';
function profileNameById(id) {
    return connectionProfiles().find(p => p.id === id)?.name ?? null;
}
async function currentProfileName() {
    const r = await ctx().executeSlashCommandsWithOptions('/profile', { handleParserErrors: true });
    return String(r?.pipe ?? '').trim() || NO_PROFILE;
}
async function switchProfileByName(name) {
    const q = `"${String(name).replace(/"/g, '\\"')}"`;
    try {
        await ctx().executeSlashCommandsWithOptions(`/profile await=true ${q}`, { handleParserErrors: true });
        return true;
    } catch (e) {
        console.error(LOG, 'profile switch', e);
        toastr.error(`연결 프로필을 바꾸지 못했어요: ${name}`);
        return false;
    }
}
/**
 * Switch to the QR profile for this run. Returns the profile name to switch back to afterwards,
 * or null when nothing was switched.
 */
async function switchToQrProfile() {
    const target = profileNameById(S().qrProfileId);
    if (!target) return null;
    const now = await currentProfileName();
    if (now === target) return null;
    if (now === NO_PROFILE) {
        // nothing saved to return to, so switching would leave the chat on the QR profile
        toastr.warning('지금 연결이 프로필로 저장되어 있지 않아서 QR 실행용 연결로 바꾸지 않았어요. 지금 연결을 프로필로 저장해 주세요.', '', { timeOut: 8000 });
        return null;
    }
    return (await switchProfileByName(target)) ? now : null;
}
const RECENT_MAX = 20;
function pushRecent(key) {
    const s = S();
    s.recent = [key, ...(s.recent ?? []).filter(k => k !== key)].slice(0, RECENT_MAX);
    save();
}

/** Is this QR's output a side activity (archive it) or part of the story (leave it)? */
function isAside(item) {
    const o = S().qrOverride[item.key]?.archive;
    if (o === 'never') return false;
    if (o === 'always') return true;
    return autoAside(item);
}
export function autoAside(item) {
    if (item.meta?.result === 'story') return false;
    if (item.meta?.result === 'aside') return true;
    return QR_PROMPT_RE.test(String(item.qr.message ?? ''));
}

// Some input helper scripts only wake up on a click on a real QR bar button
// (.qr--button) and then attach to that QR's /input popup. Shelf cards aren't QR bar
// buttons, so give them that click on a hidden stand-in right before running.
function armQrInputHelpers() {
    try {
        const stub = document.createElement('div');
        stub.className = 'qr--button';
        stub.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;pointer-events:none;';
        document.body.append(stub);
        stub.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        stub.remove();
    } catch { /* not important */ }
}

// 지금 실행할 수 없는 QR 이면 알리고 true
function cannotRun(item, qr) {
    if (shelfState.busy) { toastr.info('먼저 실행한 QR이 아직 끝나지 않았어요.'); return true; }
    if (!String(qr.message ?? '').trim()) {
        if (qr.contextList?.some(l => l.set)) { shelfHooks.openSubmenu(item); return true; }
        toastr.info('이 QR은 내용이 비어 있어요.');
        return true;
    }
    return false;
}

// 다시 돌리는 동안 숨긴 옛 답을 다시 보이게
function unhideRerun(swipeHide) {
    swipeHide.is_system = false; if (swipeHide.extra) delete swipeHide.extra.qrsRerunHide;
}

// 실행 준비 중 오류: 알리고 숨김, 옛 답 칸, 화면 고정, 실행 중 표시를 되돌림
async function abortRunStart(e, swipeHide, swipeView, stopPin) {
    // 아래 try 밖이라 전에는 여기서 오류가 나면 실행 중 표시(busy)와 옛 답 칸 감시가 새로고침 전까지 남았음
    console.error(LOG, e);
    toastr.error(`QR 실행 중 오류: ${e?.message ?? e}`);
    if (swipeHide) unhideRerun(swipeHide);
    await swipeView?.restore();
    stopPin();
    shelfState.busy = false;
    shelfState.curRun = null;
}

// {{lastMessage}} 를 진짜 마지막 이야기 메시지를 담은 변수로 바꾼 글(바꿀 게 없으면 null)
function pointLastMessage(c, altered, cutAt, swipeOf) {
    // 중간 메시지를 다시 돌릴 때는 그 메시지 앞에서 찾음
    const real = [...(cutAt >= 0 ? c.chat.slice(0, cutAt) : c.chat)].reverse().find(m => m?.extra?.qrShelf?.state !== 'pending' && m !== swipeOf);
    const last = c.chat[c.chat.length - 1];
    if (real && (cutAt >= 0 || last !== real)) {
        c.variables.local.set(LAST_VAR, String(real.mes ?? ''));
        return altered.replace(/\{\{lastMessage\}\}/gi, `{{getvar::${LAST_VAR}}}`);
    }
    return null;
}

// 다시 돌릴 답이 마지막 메시지가 아니면 그 번호(아니면 -1)
function rerunCutAt(c, swipeOf) {
    return swipeOf && c.chat.indexOf(swipeOf) < c.chat.length - 1 ? c.chat.indexOf(swipeOf) : -1;
}

// 이번 실행 결과를 보관함 쪽으로 보낼지
function runsAside(swipeOf, intoBox, item) {
    return !swipeOf && (!!intoBox || (S().autoArchive && isAside(item)));
}

// 다시 실행할 입력 목록의 복사본(없으면 null)
function replayCopy(opts) {
    return opts.replay?.length ? [...opts.replay] : null;
}

// 다시 돌린 답이 올 때까지 기다림
async function waitRerunReply(chatId, thisRun, bgBase) {
    const end = Date.now() + 30 * 60 * 1000;
    while (Date.now() < end && ctx().getCurrentChatId() === chatId && await stillReleased(thisRun, bgBase)) await new Promise(r => setTimeout(r, 1500));
    if (ctx().getCurrentChatId() === chatId) await waitIdle();
}

// 숨긴 옛 답을 보이고 옛 답 칸 감시를 멈춤
function endRerunView(swipeHide, swipeView) {
    if (swipeHide) { unhideRerun(swipeHide); mesElement(ctx().chat.indexOf(swipeHide))?.setAttribute('is_system', 'false'); }
    swipeView?.stop();
}

// markRun 에 넘길 이번 실행 정보
function markOpts(thisRun) {
    return { inputs: thisRun?.inputs, onlyOwn: !!thisRun?.ctrl, dirty: !!thisRun?.dirty };
}

/**
 * opts.intoBox: a box message (⟳ on a box) - the result goes straight into that box
 * as a new variant, whatever the QR's "result" setting says.
 */
export async function runQr(item, opts = {}) {
    const { set, qr, key } = item;
    const intoBox = opts.intoBox ?? null;
    if (cannotRun(item, qr)) return;
    shelfHooks.closeDrawer();
    pushRecent(key);
    const c = ctx();
    const chatId = c.getCurrentChatId();
    const start = c.chat.length;
    shelfState.busy = true;
    // opts.asSwipeOf: 그 QR 답에서 오른쪽으로 넘겨 다시 실행. 결과는 그 메시지의 새 스와이프로(absorbAsSwipe)
    const swipeOf = opts.asSwipeOf ?? null;
    // 다시 돌릴 답이 마지막 메시지가 아니면 그 번호(아니면 -1)
    const cutAt = rerunCutAt(c, swipeOf);
    // 중간 메시지를 다시 돌리는 동안 화면이 보던 자리에 있게(QR 의 /send 와 답 받기가 채팅을 맨 아래로 내림)
    const pin = cutAt >= 0 ? pinMidRerun(swipeOf) : null;
    const stopPin = () => pin?.end();
    shelfState.runAside = runsAside(swipeOf, intoBox, item);
    shelfState.curRun = { run: newRunId(), item, aside: shelfState.runAside, chatId, start, ctrl: null, inputs: [], sent: [], replay: replayCopy(opts) };
    // 다시 쓰는 동안 옛 답은 프롬프트에서 빼 둠(새 답이 옛 답을 보고 쓰지 않게)
    const swipeHide = swipeOf && !swipeOf.is_system ? swipeOf : null;
    // 표시(qrsRerunHide)를 같이 적어 둠: 숨긴 채로 저장된 뒤 채팅이 닫히면 다음에 열 때 되돌림(healRerunHide)
    // 화면의 유령 표시는 붙이지 않음(받는 동안 그 칸에 새 답이 흘러 들어오니 숨긴 것처럼 보이면 안 됨)
    if (swipeHide) { swipeHide.is_system = true; (swipeHide.extra ??= {}).qrsRerunHide = true; }
    // 받는 동안 옛 답 칸을 실리태번 스와이프처럼: 새로 생기는 메시지는 숨기고 그 글을 이 칸에 옮겨 그림
    let swipeView = null, bgBase;
    try {
        swipeView = swipeOf ? await startSwipeView(swipeOf, start) : null;
        bgBase = await releasedScripts();
    } catch (e) {
        await abortRunStart(e, swipeHide, swipeView, stopPin);
        return;
    }
    let usedLastVar = false;
    shelfState.runInstructions = [];
    let restoreProfile = null;
    let releaseGap = () => {};
    try {
        restoreProfile = await switchToQrProfile();
        let altered = plainToScript(set, prepareMessage(qr.message));
        // {{lastMessage}} doesn't skip hidden messages, so it would read a previous QR result still
        // waiting in the chat. Point it at the last real story message instead.
        if (/\{\{lastMessage\}\}/i.test(altered)) {
            const pointed = pointLastMessage(c, altered, cutAt, swipeOf);
            if (pointed !== null) { altered = pointed; usedLastVar = true; }
        }
        armQrInputHelpers();
        watchInputs(); // 입력 도우미가 /input 을 다시 감쌌을 수 있어 우리 것을 맨 바깥에 다시 씌움
        watchCommands();
        // 기다리는 줄은 처음 보낼 때만(처음 보낼 때 보냈는지 알 수 있게 하려는 것)
        const gapRelease = holdGap(), endWait = swipeOf ? () => {} : waitLine(qr.label);   // 받기가 끝나 다른 쪽 실시간 카드가 지워질 때 화면이 위로 튀지 않게(gap-hold.js), 답 칸이 생기기 전까지 기다리는 줄(wait-line.js)
        releaseGap = () => { endWait(); gapRelease(); };
        // 중간 메시지: QR 안의 생성과 매크로가 그 메시지 앞 대화만 보게(본체에 그 기능이 있을 때만)
        if (cutAt >= 0) script.setGenerationCutoff?.(cutAt);
        if (altered !== qr.message) await set.execute(qr, altered);
        else await qr.execute();
    } catch (e) {
        console.error(LOG, e);
        toastr.error(`QR 실행 중 오류: ${e?.message ?? e}`);
    } finally {
        if (cutAt >= 0) script.setGenerationCutoff?.(null);
        if (restoreProfile) await switchProfileByName(restoreProfile);
        shelfState.busy = false;
        if (usedLastVar) { try { c.variables.local.del(LAST_VAR); } catch { /* ignore */ } }
    }
    // 빈칸 감시(gap-hold.js)는 답이 실제로 다 올 때까지: 백그라운드 답장이 스크립트를 먼저 놓아주면 execute 가 일찍 끝남
    let lateHold = false;
    shelfState.tidying++;
    try {
        const thisRun = shelfState.curRun;
        shelfState.curRun = null;
        if (swipeOf) {
            // 백그라운드 답장이 스크립트를 먼저 놓아줬으면 답이 올 때까지 기다림
            await waitRerunReply(chatId, thisRun, bgBase);
            endRerunView(swipeHide, swipeView);
            if (ctx().getCurrentChatId() !== chatId) return;
            // 옮기지 못했으면(답이 안 옴, 백그라운드로 넘어감, 지우기 실패) 숨긴 메시지를 보이고 옛 답 칸을 되돌림
            if (await absorbAsSwipe(swipeOf, start, thisRun)) pin?.toFirstLine();
            else await swipeView?.restore();
            await dropSentMessages(thisRun);
            return;
        }
        if (ctx().getCurrentChatId() !== chatId) return;
        if (thisRun && await stillReleased(thisRun, bgBase)) {
            // the script was let go before its reply came: wait for it, tagging what arrives meanwhile
            const late = { ...thisRun, start, base: bgBase, intoBox: !!intoBox };
            lateRuns.add(late);
            lateHold = true;
            void finishLateRun(late).finally(releaseGap);   // 놓아준 답이 올 때까지 빈칸 감시를 켜 둠
            return;
        }
        const run = await markRun(start, item, !!intoBox, thisRun?.run, markOpts(thisRun));
        await dropSentMessages(thisRun);
        if (run && intoBox) {
            await waitIdle();
            await foldPending(run);
        }
    } finally {
        shelfState.tidying--;
        if (!lateHold) releaseGap();
        stopPin();
    }
}

/**
 * 중간 메시지의 QR 답을 다시 돌리는 동안: 그 메시지의 아래 끝(넘기기 버튼 줄)을 누르기 전 화면 위치에 둠.
 * 사람이 직접 스크롤하면(휠, 터치, 방향 키, 스크롤 막대) 바로 그만둠.
 * end(): 답을 붙여 칸이 다시 그려진 뒤 한 번 더 맞추고 1.5초 뒤 풂.
 * toFirstLine(): 새 답이 붙은 뒤 그 첫머리로 옮기는 일을 첫 줄로에 넘기고 풂. 사람이 스크롤했거나 멈춤을 눌렀거나 첫 줄로가 쉬면 그대로 둠.
 */
function pinMidRerun(target) {
    const chatEl = document.getElementById('chat');
    const el0 = mesElement(ctx().chat.indexOf(target));
    if (!chatEl || !el0) return null;
    const keep = el0.getBoundingClientRect().bottom;
    let on = true, stopped = false;
    replyShare.midRerun = true;
    const events = eventGroup(ctx());
    events.on('GENERATION_STOPPED', () => { stopped = true; });
    const fix = () => {
        if (!on) return;
        const el = mesElement(ctx().chat.indexOf(target));
        if (!el) return;
        const d = el.getBoundingClientRect().bottom - keep;
        if (Math.abs(d) >= 1) chatEl.scrollTop += d;
    };
    // 매 화면마다 맞춤: 답 칸이 다시 그려지면(옮겨 그리기, 새 노드) 크기 감시가 옛 칸을 붙잡고 있어 놓침. 다시 돌리는 동안만 돎
    // 맞추는 때는 그려지기 직전(frameTail): 본체의 맨 아래로 내리기가 같은 화면에서 더 늦게 돌아, 먼저 맞추면 맨 아래가 한 번 그려졌음
    let raf = 0;
    const tail = frameTail(fix);
    const loop = () => { tail.poke(); if (on) raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    const keys = /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/;
    const release = () => {
        if (!on) return;
        on = false;
        replyShare.midRerun = false;
        cancelAnimationFrame(raf);
        tail.off();
        events.off();
        chatEl.removeEventListener('scroll', fix);
        for (const t of ['wheel', 'touchmove']) chatEl.removeEventListener(t, release);
        chatEl.removeEventListener('pointerdown', onBar);
        document.removeEventListener('keydown', onKey, true);
    };
    const onBar = e => { if (e.target === chatEl) release(); };
    const onKey = e => { if (keys.test(e.key) && !e.target?.closest?.('input, textarea, select, [contenteditable]')) release(); };
    chatEl.addEventListener('scroll', fix, { passive: true });
    for (const t of ['wheel', 'touchmove']) chatEl.addEventListener(t, release, { passive: true });
    chatEl.addEventListener('pointerdown', onBar);
    document.addEventListener('keydown', onKey, true);
    let ending = false;
    return {
        end() {
            if (ending || !on) return;
            ending = true;
            fix();
            setTimeout(() => { fix(); release(); }, 1500);
        },
        toFirstLine() { if (on && !stopped && replyShare.toFirstLine?.(target)) release(); },
    };
}

/** How many scripts the background-reply extension has let go and are still running (0 when it isn't there). */
let releasedMod;
async function releasedScripts() {
    try {
        releasedMod ??= import('/scripts/extensions/third-party/ST-Background-Reply/src/scriptrun.js');
        const m = await releasedMod;
        return typeof m.releasedCount === 'function' ? m.releasedCount() : 0;
    } catch { return 0; }
}

/** QR 이 /send 로 채팅에 올린 내 메시지(지시 · 넣은 말)를 답이 온 뒤 지움: /gen 으로 돌린 것처럼 내 메시지가 안 남게.
 *  답이 하나도 안 왔으면(오류 · 중단) 남겨 둠. 실행 중 올라온 내 메시지만, 지금 채팅에 그대로 있을 때만. */
async function dropSentMessages(r) {
    const sent = r?.sent;
    if (!sent?.length || ctx().getCurrentChatId() !== r.chatId) return;
    const chat = ctx().chat;
    // 받다 만 답(채팅을 닫아 백그라운드로 넘어간 것)은 아직 답이 아님: 다 온 뒤 settleSent 가 정리
    const real = m => m && !m.is_user && !stillComing(m) && String(m.mes ?? '').trim();
    const has = () => chat.some(m => real(m) && m.extra?.qrShelf?.run === r.run)
        || (r.start != null && chat.slice(r.start).some(m => real(m) && !m.is_system));
    let answered = has();
    // 답 자리는 생겼는데 글이 아직 안 채워진 순간일 수 있음(받자마자 스크립트가 먼저 끝남): 잠깐 기다려 봄
    for (let k = 0; !answered && k < 12 && chat.some(m => m && !m.is_user && m.extra?.qrShelf?.run === r.run); k++) {
        await new Promise(res => setTimeout(res, 250));
        answered = has();
    }
    if (!answered) {
        // 답이 안 왔으면 내 메시지를 다시 보이게 남김. 뒤에서 오는 답도 없으면(오류 · 정지) 표시도 뗌:
        // 남겨 두면 나중에 그 메시지 바로 뒤에 온 다른 답에 이 QR 이름이 붙음
        const coming = chat.some(stillComing) || await bgJobComing();
        for (const m of sent) {
            delete m._qrsSent;
            if (!coming && m.extra) delete m.extra[SENT_KEY];
            mesElement(chat.indexOf(m))?.classList.remove('qrs-sent-hide');
        }
        r.sent = [];
        return;
    }
    await waitIdle();
    const idx = sent.map(m => chat.indexOf(m)).filter(i => i >= 0 && chat[i].is_user);
    r.sent = [];
    if (!idx.length) return;
    try { await cutIndices(idx); } catch (e) { console.error(LOG, 'drop sent', e); }
    if (sent.some(m => ctx().chat.includes(m))) toastr.warning('QR이 올린 내 메시지를 지우지 못했어요.', 'QR 책장');
}

/** 스와이프로 QR 을 다시 돌리는 동안 옛 답을 숨기는데, 숨긴 채로 저장된 뒤 채팅이 닫혔으면 열 때 되돌림. */
export function healRerunHide() {
    if (shelfState.busy) return;
    ctx().chat.forEach((m, i) => {
        if (!m?.extra?.qrsRerunHide) return;
        delete m.extra.qrsRerunHide;
        if (m.is_system) { m.is_system = false; mesElement(i)?.setAttribute('is_system', 'false'); }
    });
}

export const SENT_KEY = 'qrShelfSent';   // QR 이 /send 로 올린 내 메시지에 적는 표시(어느 QR 실행인지)
/** 답을 받는 중에 채팅을 닫으면 다른 확장이 요청을 이어받아 나중에 채움: 그 받다 만 답 · 빈 자리 표시 */
export const stillComing = m => !!(m?.extra?.bg_reply || m?.swipe_info?.[m.swipe_id ?? 0]?.extra?.bg_reply) || String(m?.mes ?? '').trim() === '...';

let settleTimer = null, settling = false;
const SETTLE_BUSY_MS = 3000;   // 생성 중이면 정리를 이만큼 뒤로 미룸
export function scheduleSettle(ms = 1500) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => void settleSent(), ms);
}
// 올린 내 메시지(i) 뒤에서 그 지시의 답 번호(없으면 -1)와 답이 아직 오는 중인지
function findSentAnswer(chat, i, t) {
    let answer = -1, coming = false;
    for (let j = i + 1; j < chat.length; j++) {
        const m = chat[j];
        if (!m) continue;
        if (m.is_user) { if (m.extra?.[SENT_KEY]?.run === t.run) continue; break; }
        if (stillComing(m)) { coming = true; break; }
        if (!String(m.mes ?? '').trim()) continue;
        const q = m.extra?.qrShelf;
        // 다른 QR 답 · 숨긴 글 · 안내 글(/sys · /comment)은 이 지시의 답이 아님
        if (q ? q.run !== t.run : (m.is_system || m.extra?.isSmallSys)) continue;
        answer = j;
        break;
    }
    return { answer, coming };
}
/** 실행이 끊긴 QR(답이 오기 전에 채팅을 닫음)의 뒷정리: 올린 내 메시지 바로 뒤에 답이 다 와 있으면
 *  그 답에 QR 이름을 붙이고 내 메시지를 지움. 답이 아직 오는 중이면 기다림(그동안 내 메시지는 숨김),
 *  답 없이 내 메시지가 이어지면 그대로 둠. */
async function settleSent() {
    if (settling || shelfState.busy || lateRuns.size) return;
    const c = ctx();
    const chat = c.chat;
    if (!chat?.some(m => m?.extra?.[SENT_KEY])) return;
    if (isGenerating()) { scheduleSettle(SETTLE_BUSY_MS); return; }
    settling = true;
    try {
        const cut = [];
        for (let i = 0; i < chat.length; i++) {
            const t = chat[i]?.is_user ? chat[i].extra?.[SENT_KEY] : null;
            if (!t) continue;
            const { answer, coming } = findSentAnswer(chat, i, t);
            if (answer < 0) {
                if (coming) { chat[i]._qrsSent = true; continue; }
                delete chat[i]._qrsSent;
                // 올 답이 없으면 표시를 뗌(켠 직후엔 뒤에서 도는 요청 목록이 아직 안 왔을 수 있어 1분은 둠)
                if (performance.now() > 60000 && !(await bgJobComing())) delete chat[i].extra[SENT_KEY];
                continue;
            }
            const m = chat[answer];
            if (!m.extra?.qrShelf) {
                m.extra ??= {};
                m.extra.qrShelf = { state: t.aside ? 'pending' : 'kept', run: t.run, key: t.key, label: t.label, name: t.name ?? '', set: t.set, ts: t.ts || Date.now(), ...(t.inputs?.length ? { inputs: t.inputs } : {}) };
                tagSource(m, { set: t.set, label: t.label });
                if (t.aside && S().hideFromMemory) setHidden(answer, true);
            }
            cut.push(i);
        }
        const doomed = cut.map(i => chat[i]);
        if (cut.length) await cutIndices(cut);   // /cut 이 채팅을 저장함(붙인 표시도 같이)
        if (doomed.some(m => ctx().chat.includes(m))) toastr.warning('QR이 올린 내 메시지를 지우지 못했어요.', 'QR 책장');
    } catch (e) {
        console.error(LOG, 'settle', e);
        toastr.warning(`QR 답 뒷정리를 끝내지 못했어요: ${e?.message ?? e}`, 'QR 책장');
    } finally {
        settling = false;
        shelfHooks.decorateChat();
    }
}

async function finishLateRun(r) {
    const end = Date.now() + 30 * 60 * 1000;
    while (lateRuns.has(r) && Date.now() < end && ctx().getCurrentChatId() === r.chatId && await stillReleased(r, r.base)) {
        await new Promise(res => setTimeout(res, 1500));
    }
    if (!lateRuns.delete(r)) return;
    if (ctx().getCurrentChatId() !== r.chatId) return;
    await waitIdle();
    shelfState.tidying++;
    try {
        const run = await markRun(r.start, r.item, r.intoBox, r.run, { onlyOwn: true, inputs: r.inputs, dirty: !!r.dirty });
        await dropSentMessages(r);
        if (run && r.intoBox) await foldPending(run);
        else shelfHooks.decorateChat();
    } finally { shelfState.tidying--; }
}

// ---- 어느 실행이 만든 답인가 ----
// 스크립트 명령은 그 스크립트의 중단 제어기(_abortController)를 넘겨받음. 실행마다 그 제어기를 적어 두고,
// 답을 만드는 명령(/sendas · /trigger …)이 도는 동안 온 답만 그 실행 것으로 침. '지금 도는 실행'만 보면
// 뒤로 넘어간 실행을 기다리는 사이 내가 이어 쓴 이야기의 답 · 다른 QR 의 답에 이 QR 이름이 붙음.
export const producing = [];       // 지금 메시지를 만드는 중인 명령들의 제어기
function noteCtrl(args) {
    const ctrl = args?._abortController ?? null;
    if (ctrl && shelfState.busy && shelfState.curRun && !shelfState.curRun.ctrl) {
        let mine = true;
        try { if (shelfState.slashMod?.commandsFromChatInputAbortController) mine = shelfState.slashMod.commandsFromChatInputAbortController === ctrl; } catch { /* ignore */ }
        if (mine && ![...lateRuns].some(r => r.ctrl === ctrl)) shelfState.curRun.ctrl = ctrl;
    }
    return ctrl;
}
export function runOfCtrl(ctrl) {
    if (!ctrl) return null;
    if (shelfState.busy && shelfState.curRun?.ctrl === ctrl) return shelfState.curRun;
    for (const r of lateRuns) if (r.ctrl === ctrl) return r;
    return null;
}
/** 이 답은 실행 r 의 것이라고 적음(어느 QR · 넣은 말). */
export function tagFor(m, r) {
    const it = r.item;
    m.extra ??= {};
    m.extra.qrShelf = { state: r.aside ? 'pending' : 'kept', run: r.run, key: it.key, label: it.qr.label, name: it.meta?.name ?? '', set: it.set.name, ts: Date.now(), ...(r.inputs?.length ? { inputs: r.inputs } : {}) };
    tagSource(m, { set: it.set.name, label: it.qr.label });
}
/** 답을 만드는 명령이 끝났을 때: 그 명령이 도는 동안 채팅에 생긴 글 가운데 아직 표시 없는 것을 그 실행 것으로 적음
 *  (받음 이벤트를 안 내는 명령(안내 글, 메모)이 만든 것까지). */
function claimProduced(ctrl, from, chatId) {
    const r = runOfCtrl(ctrl);
    if (!r || r.chatId !== chatId || ctx().getCurrentChatId() !== chatId) return;
    const chat = ctx().chat;
    for (let i = Math.max(from, r.start ?? 0); i < chat.length; i++) {
        const m = chat[i];
        if (!m || m.is_user || m.extra?.qrShelf || stillComing(m)) continue;
        tagFor(m, r);
        if (r.aside && S().hideFromMemory) applyHiddenFlags(m, true);
        r.dirty = true;   // 실행이 끝날 때 한 번 저장
    }
}
export function watchCommands() {
    const cmds = ctx().SlashCommandParser?.commands ?? {};
    // [명령, 메시지를 만드는가]
    for (const [name, makes] of [['gen', false], ['genraw', false], ['send', false], ['sendas', true], ['trigger', true], ['sys', true], ['comment', true]]) {
        const cmd = cmds[name];
        if (!cmd || typeof cmd.callback !== 'function' || cmd.callback.__qrsCtrl) continue;
        const inner = cmd.callback;
        const wrapped = function (args, ...rest) {
            const ctrl = noteCtrl(args);
            if (!makes || !ctrl) return inner.call(this, args, ...rest);
            producing.push(ctrl);
            const from = ctx().chat.length, chatId = ctx().getCurrentChatId();
            const done = () => {
                const i = producing.lastIndexOf(ctrl); if (i >= 0) producing.splice(i, 1);
                try { claimProduced(ctrl, from, chatId); } catch (e) { console.error(LOG, 'claim', e); }
            };
            let out;
            try { out = inner.call(this, args, ...rest); } catch (e) { done(); throw e; }
            if (out && typeof out.then === 'function') return out.finally(done);
            done();
            return out;
        };
        Object.assign(wrapped, inner);   // 다른 확장이 자기 감싸개에 붙여 둔 표시를 그대로 보이게(또 감싸지 않게)
        wrapped.__qrsCtrl = true;
        cmd.callback = wrapped;
    }
}
/** 이 실행의 스크립트가 뒤로 넘어가 아직 도는 중인가(백그라운드 답장 확장이 놓아준 스크립트). */
async function stillReleased(r, base) {
    if (r?.ctrl) {
        try {
            releasedMod ??= import('/scripts/extensions/third-party/ST-Background-Reply/src/scriptrun.js');
            const m = await releasedMod;
            if (typeof m.isReleasedRun === 'function') return !!m.isReleasedRun(r.ctrl);
        } catch { /* 그 확장이 없음 */ }
    }
    return (await releasedScripts()) > base;
}
/** 백그라운드 답장 확장이 이 채팅에 붙일 답을 아직 들고 있는가(채팅을 닫아 뒤로 넘어간 요청). */
let bgMods;
async function bgJobComing() {
    try {
        bgMods ??= Promise.all([import('/scripts/extensions/third-party/ST-Background-Reply/src/jobs.js'), import('/scripts/extensions/third-party/ST-Background-Reply/src/apply.js')]);
        const [jobs, apply] = await bgMods;
        const key = apply.currentChatKey();
        return !!key && jobs.allJobs().some(j => apply.sameChat(j.meta?.chat, key));
    } catch { return false; }
}

/** Records what was typed into /input popups while a shelf QR runs. */
let inputDepth = 0;
export function watchInputs() {
    const cmd = ctx().SlashCommandParser?.commands?.input;
    if (!cmd || typeof cmd.callback !== 'function' || cmd.callback.__qrsInput) return;
    const inner = cmd.callback;
    const wrapped = async function (args, prompt) {
        // 다른 확장이 그 사이 /input 을 다시 감싸 우리 것이 안쪽에 또 있으면, 안쪽 것은 그냥 넘김(두 번 기록 · 두 번 다시 넣기 막음)
        if (inputDepth) return inner.call(this, args, prompt);
        noteCtrl(args);
        const run = shelfState.busy ? shelfState.curRun : null;
        inputDepth++;
        try {
            // 스와이프로 다시 돌릴 땐 지난번에 넣은 말을 순서대로 다시 넣음(창 없이), 모자라면 창을 띄움
            const result = run?.replay?.length ? run.replay.shift() : await inner.call(this, args, prompt);
            if (run && typeof result === 'string' && result.trim()) {
                run.inputs.push({ q: clip(String(prompt ?? '').replace(/<[^>]*>/g, ' '), 200), v: result });
            }
            return result;
        } finally { inputDepth--; }
    };
    wrapped.__qrsInput = true;
    cmd.callback = wrapped;
}

/**
 * QR 답(채팅에 남은 마지막 메시지)의 마지막 스와이프에서 오른쪽으로 넘기면 실리태번의 새 답 대신
 * 그 QR을 같은 넣은 말로 다시 실행. 실리태번 스와이프는 QR 지시 없이 채팅만 보고 다시 쓰기 때문.
 */
// 누른 메시지(button 이 든 메시지, 없으면 마지막 메시지). 실리태번이 중간 메시지도 스와이프하면 중간의 QR 답도 다시 실행
function swipeRerunTarget(button = null) {
    const c = ctx();
    const id = button?.closest?.('.mes')?.getAttribute('mesid');
    const m = id != null ? c.chat[Number(id)] : c.chat[c.chat.length - 1];
    const q = m?.extra?.qrShelf;
    if (!m || m.is_user || m.is_system || !q || q.instr || !['kept', 'pending'].includes(q.state)) return null;
    const n = Array.isArray(m.swipes) && m.swipes.length ? m.swipes.length : 1;
    if ((m.swipe_id ?? 0) < n - 1) return null;
    const item = findItemAnySection(q.key) ?? (q.label ? findItemBySource({ set: q.set, label: q.label }) : null);
    return item ? { m, item, replay: (q.inputs ?? []).map(x => x.v) } : null;
}
export function watchSwipes() {
    // #chat 에 건 위임 처리기는 실리태번이 document 에 건 것보다 먼저 받음(클릭 · 키보드 → 둘 다 jQuery click)
    jQuery('#chat').on('click.qrsSwipe', '.mes .swipe_right', e => {
        if (shelfState.busy || isGenerating()) return;
        const t = swipeRerunTarget(e.currentTarget);
        if (!t) return;
        e.stopPropagation();
        e.stopImmediatePropagation();
        e.preventDefault();
        void runQr(t.item, { asSwipeOf: t.m, replay: t.replay });
    });
    // 다른 확장이 기본 화살표를 숨기고 그 자리에 둔 '다음 답' 단추는 화살표를 누르지 않고 스와이프를 바로 부름 → 그 단추도 여기서 먼저 받음
    // (그 확장이 document capture 로 받으므로 window capture 로 앞섬)
    window.addEventListener('click', e => {
        const b = e.target instanceof Element ? e.target.closest('#chat .mes [data-stqa-action="next"]') : null;
        if (!b || shelfState.busy || isGenerating()) return;
        const t = swipeRerunTarget(b);
        if (!t) return;
        e.stopPropagation();
        e.stopImmediatePropagation();
        e.preventDefault();
        void runQr(t.item, { asSwipeOf: t.m, replay: t.replay });
    }, true);
}
// ---------- 스와이프로 받는 동안의 화면 ----------
/** 실리태번 스와이프처럼 메시지 몸통과 얼굴을 옆으로 밀기(.slide 와 같은 대상과 시간) */
async function slideMes(el, from, to) {
    const ms = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--animation-duration')) || 125;
    if (ms <= 50 || !el.isConnected) return;
    const parts = [...el.querySelectorAll(':scope > .mes_block, :scope > .mesAvatarWrapper')];
    const anims = parts.map(p => p.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: ms, easing: 'ease-in-out' }));
    await Promise.race([Promise.all(anims.map(a => a.finished)), new Promise(r => setTimeout(r, ms * 2))]).catch(() => {});
}
const PROGRESS_ATTR = 'data-etk-stream-progress';
const copyAttr = (from, to, name) => {
    const v = from?.getAttribute(name) ?? null;
    if (!to || to.getAttribute(name) === v) return;
    if (v === null) to.removeAttribute(name); else to.setAttribute(name, v);
};
// 받는 중 표시 줄(글 칸 뒤 줄)을 새 메시지 글 칸에서 이 칸으로 옮겨 그림
function copyStreamLine(sText, tText) {
    const sLine = sText?.nextElementSibling?.classList.contains('etk-stream-line') ? sText.nextElementSibling : null;
    let tLine = tText?.nextElementSibling?.classList.contains('etk-stream-line') ? tText.nextElementSibling : null;
    if (sLine && tText) {
        if (!tLine) { tLine = sLine.cloneNode(false); tText.after(tLine); }
        if (tLine.textContent !== sLine.textContent) tLine.textContent = sLine.textContent;
    } else if (tLine) tLine.remove();
}
/**
 * QR 을 스와이프로 다시 돌리는 동안: 옛 답 칸을 밀어 내고 n+1/n+1 자리로 비운 뒤, 실행이 새로 만드는 메시지(내 메시지와 답)는
 * 그려지자마자 숨기고 그 답의 본문과 추론 칸을 옛 답 칸에 그대로 옮겨 그림. 데이터는 건드리지 않음(다 받은 뒤 absorbAsSwipe 가 옮김).
 * stop(): 감시만 멈춤(숨긴 메시지는 absorbAsSwipe 가 지움). restore(): 숨긴 메시지를 보이고 옛 답 칸을 데이터대로 다시 그림.
 */
async function startSwipeView(target, start) {
    const chatEl = document.getElementById('chat');
    const own = () => mesElement(ctx().chat.indexOf(target));
    const el = own();
    if (!chatEl || !el) return null;
    const total = (Array.isArray(target.swipes) && target.swipes.length ? target.swipes.length : 1) + 1;
    const counterText = `${total}\u200b/\u200b${total}`;
    const width = (el.getBoundingClientRect().width || 300) + 30;
    let raf = 0, stopped = false, lastText = null, lastReason = null;
    // 새 메시지는 #chat 바로 아래에 붙는 것만 모아 둠. 전에는 감시가 불릴 때마다(받는 동안 글 조각마다) 채팅의 메시지를 다 훑었음
    const fresh = new Set();
    const isNew = (n) => n?.nodeType === 1 && n.classList.contains('mes') && Number(n.getAttribute('mesid')) >= start;
    for (const n of chatEl.children) if (isNew(n)) fresh.add(n);
    const collect = (records) => { for (const r of records) if (r.type === 'childList' && r.target === chatEl) for (const n of r.addedNodes) if (isNew(n)) fresh.add(n); };
    const newNodes = () => [...fresh].filter(n => n.isConnected && Number(n.getAttribute('mesid')) >= start);
    const hideNew = () => {
        // 바뀔 때만 건드림: classList.add, remove 는 값이 같아도 class 를 다시 써서 감시가 또 불림(무한 반복으로 화면이 멈췄음)
        const nodes = newNodes();
        for (const n of nodes) {
            if (!n.classList.contains('qrs-swipe-hide')) n.classList.add('qrs-swipe-hide');
            if (n.classList.contains('last_mes')) n.classList.remove('last_mes');
        }
        // 실리태번이 새 메시지에 옮긴 '마지막 메시지' 표시를 그리기 전에 이 칸으로(스와이프 개수와 넘기기 칸은 마지막 메시지에만 보임)
        const t = own();
        if (t && nodes.length && !t.classList.contains('last_mes')) t.classList.add('last_mes');
        // 생성이 시작되면 실리태번이 마지막 메시지의 개수를 숨김 → 실리태번 스와이프처럼 보이게 둠
        const cnt = t?.querySelector('.swipes-counter');
        if (cnt?.hidden) cnt.hidden = false;
    };
    const draw = () => {
        raf = 0;
        if (stopped) return;
        const t = own();
        if (!t) return;
        const nodes = newNodes();
        const counter = t.querySelector('.swipes-counter');
        if (counter) { if (counter.textContent !== counterText) counter.textContent = counterText; if (counter.hidden) counter.hidden = false; }
        // 다른 확장이 그리는 아래쪽 넘기기 칸 개수(그 확장은 채팅 마지막 메시지 것만 고쳐서, 숨긴 새 메시지 쪽을 고침)
        const qa = t.querySelector('.stqa_footer_count');
        if (qa && qa.textContent !== `${total}/${total}`) qa.textContent = `${total}/${total}`;
        const src = [...nodes].reverse().find(n => n.getAttribute('is_user') !== 'true' && n.getAttribute('is_system') !== 'true') ?? null;
        const sText = src?.querySelector('.mes_text');
        const tText = t.querySelector('.mes_text');
        const html = sText && sText.innerHTML.trim() ? sText.innerHTML : '...';
        if (tText && html !== lastText) { tText.innerHTML = html; lastText = html; }
        // breeze 받는 중 표시('받는 중 · N자', stream_progress): 글 칸의 속성(::after)과, ::after 를 없애는 테마에선 글 칸 뒤 줄
        copyAttr(sText, tText, PROGRESS_ATTR);
        copyStreamLine(sText, tText);
        // 추론 칸: 실리태번이 그 메시지에 적는 표시, 글, 머리말을 그대로
        const rOn = !!src?.classList.contains('reasoning');
        if (t.classList.contains('reasoning') !== rOn) t.classList.toggle('reasoning', rOn);
        copyAttr(src, t, 'data-reasoning-state');
        const sD = src?.querySelector('.mes_reasoning_details'), tD = t.querySelector('.mes_reasoning_details');
        if (tD) {
            for (const a of ['data-state', 'data-type', 'data-has-content']) copyAttr(sD, tD, a);
            if (tD.open !== !!sD?.open) tD.open = !!sD?.open;
            const sR = sD?.querySelector('.mes_reasoning'), tR = tD.querySelector('.mes_reasoning');
            const rHtml = sR?.innerHTML ?? '';
            if (tR && rHtml !== lastReason) { tR.innerHTML = rHtml; lastReason = rHtml; }
            const sH = sD?.querySelector('.mes_reasoning_header_title'), tH = tD.querySelector('.mes_reasoning_header_title');
            if (sH && tH) { if (tH.textContent !== sH.textContent) tH.textContent = sH.textContent; copyAttr(sH, tH, 'title'); }
        }
    };
    const obs = new MutationObserver((records) => {
        collect(records);
        // 숨기기는 바로(그리기 전에), 옮겨 그리기는 다음 화면 갱신 때 한 번
        hideNew();
        if (!raf) raf = requestAnimationFrame(draw);
    });
    // 실리태번 스와이프와 같은 순서: 밀어 내기 → 비우기(...)와 개수 n+1 → 반대쪽에서 들어오기
    await slideMes(el, 0, -width);
    el.querySelector('.mes_timer')?.replaceChildren();
    const tok = el.querySelector('.tokenCounterDisplay');
    if (tok) tok.textContent = '';
    draw();
    obs.observe(chatEl, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'open', 'data-state', 'data-has-content', 'data-reasoning-state', 'title', 'hidden', PROGRESS_ATTR] });
    void slideMes(el, width, 0);
    return {
        stop() {
            stopped = true; obs.disconnect(); if (raf) cancelAnimationFrame(raf); raf = 0;
            // 옮겨 둔 받는 중 표시는 다시 그리기가 안 지움(글 칸 속성, 뒤 줄) → 여기서 뗌
            const t = own(), tText = t?.querySelector('.mes_text');
            tText?.removeAttribute(PROGRESS_ATTR);
            if (tText?.nextElementSibling?.classList.contains('etk-stream-line')) tText.nextElementSibling.remove();
        },
        async restore() {
            this.stop();
            for (const n of chatEl.querySelectorAll(':scope > .mes.qrs-swipe-hide')) n.classList.remove('qrs-swipe-hide');
            syncLastMesClass();
            if (ctx().chat.includes(target)) {
                await redrawBox(target);
                try { ctx().swipe?.refresh?.(true); } catch { /* 오래된 실리태번 */ }
                // 개수 칸은 다시 그리기가 안 고침(채팅 마지막 메시지 것만 고침) → 데이터대로
                setSwipeCounter(target);
            }
        },
    };
}

/** QR이 새로 만든 메시지들에서 답을 꺼내 그 QR 답의 새 스와이프로 붙이고, 새로 생긴 메시지는 지움. 붙였으면 true. */
export async function absorbAsSwipe(target, start, run) {
    const c = ctx();
    const chat = c.chat;
    if (!chat.includes(target)) return false;
    const produced = chat.slice(start);
    // 받다 만 답(채팅을 닫아 뒤로 넘어간 것)은 건드리지 않음: 다 오면 settleSent 가 새 메시지로 정리
    const answer = [...produced].reverse().find(m => m && !m.is_user && !stillComing(m) && String(m.mes ?? '').trim());
    if (!answer || produced.some(stillComing)) {
        if (!produced.some(stillComing)) toastr.warning('QR을 다시 실행했는데 새 답이 오지 않았어요.', 'QR 책장');
        shelfHooks.decorateChat();
        return false;
    }
    const old = target.extra?.qrShelf ?? {};
    const ex = structuredClone(answer.extra ?? {});
    delete ex.lm_qr;
    // 다른 확장이 같은 QR 답 표시를 붙였으면 떼어 냄: 다음 스와이프도 여기서(넣은 말 · 백그라운드 답장 기다리기까지) 받게
    delete ex.stqa_qr;
    ex.qrShelf = { ...old, run: run?.run || old.run, ts: Date.now() };
    delete ex.qrShelf.instr;
    if (run?.inputs?.length) ex.qrShelf.inputs = run.inputs;
    if (!Array.isArray(target.swipes) || !target.swipes.length) {
        target.swipes = [target.mes];
        target.swipe_info = [{ send_date: target.send_date, gen_started: target.gen_started, gen_finished: target.gen_finished, extra: structuredClone(target.extra ?? {}) }];
        target.swipe_id = 0;
    }
    target.swipe_info ??= [];
    while (target.swipe_info.length < target.swipes.length) target.swipe_info.push({ send_date: target.send_date, extra: {} });
    // 보이던 스와이프의 extra 를 그 자리에 맞춰 둠(실리태번 syncMesToSwipe 처럼): 답이 다 그려진 뒤 메시지 extra 에만 적힌 QR 표시 · 넣은 말이 스와이프를 넘기면 사라지던 것
    const cur = target.swipe_id ?? 0;
    if (target.swipe_info[cur]) target.swipe_info[cur].extra = structuredClone(target.extra ?? {});
    try {
        for (let i = chat.length - 1; i >= start; i--) await removeMessage(chat[i]);
    } catch (e) {
        toastr.warning(`새 답은 받았지만 QR이 만든 메시지를 다 지우지 못했어요: ${e?.message ?? e}`, 'QR 책장');
        shelfHooks.decorateChat();
        return false;
    }
    target.swipes.push(answer.mes);
    target.swipe_info.push({ send_date: answer.send_date, gen_started: answer.gen_started, gen_finished: answer.gen_finished, extra: structuredClone(ex) });
    target.swipe_id = target.swipes.length - 1;
    target.mes = answer.mes;
    target.extra = ex;
    target.send_date = answer.send_date;
    target.gen_started = answer.gen_started;
    target.gen_finished = answer.gen_finished;
    syncLastMesClass();
    await c.saveChat();
    await redrawBox(target);
    try { c.swipe?.refresh?.(true); } catch { /* 오래된 실리태번 */ }
    try { await c.eventSource.emit(c.eventTypes.MESSAGE_SWIPED, chat.indexOf(target)); } catch { /* ignore */ }
    return true;
}

/** "넣은 말" for a run's /input answers: a short chip on the bar, the full text opens under it. */
export function inputsHtml(inputs) {
    if (!inputs?.length) return '';
    return `<button class="qrs-runbar-input" data-act="input" title="넣은 말 보기"><i class="fa-solid fa-keyboard"></i> 넣은 말${inputs.length > 1 ? ` ${inputs.length}` : ''}</button>`;
}
export function inputsFullHtml(inputs) {
    if (!inputs?.length) return '';
    return `<div class="qrs-runbar-full" hidden>${inputs.map(x => `<div>${x.q ? `<small>${esc(x.q)}</small>` : ''}<p>${esc(x.v)}</p></div>`).join('')}</div>`;
}
function clip(t, n) { const v = String(t ?? '').replace(/\s+/g, ' ').trim(); return v.length > n ? `${v.slice(0, n)}…` : v; }

/** Marks the messages a shelf run produced. Returns the run id, or null when nothing was marked. */
async function markRun(start, item, force = false, runId = null, opt = {}) {
    const s = S();
    const inputs = opt.inputs?.length ? opt.inputs : null;
    if (!force && (!s.autoArchive || !isAside(item))) { await noteSource(start, item, runId, opt); return null; }
    const c = ctx();
    const run = runId || newRunId();
    const rename = speakerName();
    const card = cardName();
    let n = 0;
    for (let i = start; i < c.chat.length; i++) {
        const m = c.chat[i];
        if (!m) continue;
        if (opt.onlyOwn && m.extra?.qrShelf?.run !== run) continue;
        // hidden by us while the QR was running: 받는 순간 적은 표시(extra, 채팅을 다시 불러와도 남음)도 우리 것
        const ownHidden = m._qrsHidden || m.extra?.qrShelf?.run === run;
        if (m.is_system && !ownHidden && !s.archiveSystem) continue;
        m.extra ??= {};
        m.extra.qrShelf = {
            state: 'pending', run, key: item.key, label: item.qr.label,
            name: item.meta?.name ?? '', set: item.set.name, ts: Date.now(),
            ...(shelfState.runInstructions.includes(m) ? { instr: true } : {}),
            ...(inputs ? { inputs } : {}),
        };
        // origin tag (qrboxSrc): the QR record and the in-chat list read it
        if (!m.is_user) tagSource(m, { set: item.set.name, label: item.qr.label });
        // /send mode replies come from /trigger with the card's name
        if (rename && !m.is_user && m.name === card) {
            m.name = rename;
            const mesEl = mesElement(i);
            const nameEl = mesEl?.querySelector('.name_text');
            if (nameEl) nameEl.textContent = rename;
            if (mesEl) mesEl.setAttribute('ch_name', rename);
        }
        if (s.hideFromMemory) setHidden(i, true);
        n++;
    }
    if (n) {
        await c.saveChat();
        shelfHooks.decorateChat();
    }
    return n ? run : null;
}

/** Results that stay in the story still remember which QR made them, so moving one to the QR 기록 later keeps its name. */
async function noteSource(start, item, runId = null, opt = {}) {
    const c = ctx();
    const run = runId || newRunId();
    const inputs = opt.inputs?.length ? opt.inputs : null;
    let n = 0;
    for (let i = start; i < c.chat.length; i++) {
        const m = c.chat[i];
        if (!m || m.is_user) continue;
        const q = m.extra?.qrShelf;
        if (q) {
            // tagged when it arrived: only add what was typed into /input
            if (q.run === run && inputs && !q.inputs) { q.inputs = inputs; n++; }
            continue;
        }
        if (opt.onlyOwn) continue;
        m.extra ??= {};
        m.extra.qrShelf = { state: 'kept', run, key: item.key, label: item.qr.label, name: item.meta?.name ?? '', set: item.set.name, ts: Date.now(), ...(inputs ? { inputs } : {}) };
        tagSource(m, { set: item.set.name, label: item.qr.label });
        n++;
    }
    if (n || opt.dirty) await c.saveChat();
}

async function waitIdle(limitMs = 120000) {
    const end = Date.now() + limitMs;
    while (isGenerating() && Date.now() < end) await new Promise(r => setTimeout(r, 400));
}

// ---------- memory cleanup for old QR results ----------
export const QR_PROMPT_RE = /<\s*\/?\s*(system|instruction)\s*>|pause (the|this) (story|role-?play|rp|current scenario|narrative|conversation)|let'?s pause|\booc mode\b|\[\s*ooc|stop role-?playing|roleplay suspended|story progression halted/i;
