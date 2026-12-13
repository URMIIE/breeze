// 번역: 원하는 LLM으로 채팅 · 내 글을 번역(본체는 ../translator/).
// 설정은 breeze 설정 창의 이 기능 세부 설정에 보이고, '확장 창에도 보이기'를 켜면 확장 칸에도 '번역' 줄이 생긴다.
// 번역기는 이벤트 · 메시지 버튼 · 슬래시 명령을 실리태번에 달아서 새로고침 없이 끌 수 없다(stop 없음 → breeze 가 '새로고침해야 꺼져요').
// 옵션: separate(확장 창에도 보이기)
// 자리 안 적음: fetch, open, send(여러 확장이 늘 감싸는 공용 길이라 겹쳐도 같은 일이 아님. 이 기능이 맡는 것은 주소 몇 개)
let api = null, panel = null, home = null, fresh = null;
let resting = null;   // 같은 뿌리의 다른 번역 확장이 먼저 올라와 있어 이쪽이 쉴 때의 알림 글(../translator/overlap.js REST_INFO)

// 다른 확장도 같은 답을 번역하나: 이름, 표시로 찾지 않고 동작으로 본다. 생성 요청(fetch, XHR)이 나갈 때만,
// breeze 번역이 아닌 따로 깐 확장이 낸 요청이 '채팅의 답 하나를 번역하라는 요청'이면(짜임으로 가림, lib/translate-request.js) 그 확장도 번역 중.
// 답이 온 뒤 언제 눌렀든 잡는다. breeze 번역은 쉬지 않고 계속 하고 번역 칸에 알리기만 한다(api.rest('notice'), 새로고침 전까지). 요청은 손대지 않고 그대로 보낸다
// 생성 요청 주소(실리태번 백엔드, 바로 부르는 모델 API). 이 밖의 요청은 호출 기록도 안 뜸
const GENERATE_URL = /\/generate|\/completions(\?|$)|:(stream)?generateContent|\/v1\/messages(\?|$)/i;
let noticed = false;
async function check(stack, body) {
    const { OWN_ROOT } = await import('../lib/core_caller.js');
    // breeze 번역이 낸 요청(호출 기록에 breeze 의 translator 폴더 파일이 있음)은 뺌
    if (stack.includes(`${OWN_ROOT}translator/`)) return;
    const { translatedAnswer } = await import('../lib/translate-request.js');
    if (!translatedAnswer(body, api?.ctx().chat)) return;
    const { outerCaller, isThirdParty } = await import('../lib/who.js');
    const who = await outerCaller(requesterPart(stack));
    // 실리태번 안에 든 확장(빠른 답장 등)이 시킨 생성은 실리태번 기본 동작이라 뺌
    if (!isThirdParty(who) || noticed) return;
    noticed = true;
    api.rest('notice', { saw: `그쪽도 이 답을 번역했어요(같은 답이 모델에 두 번 보내져요)`, who, back: '그쪽의 번역을 끄고 새로고침하면 이 알림이 없어져요.' });
}
// 호출 기록에서 요청을 낸 쪽만 남김. fetch 를 감싼 확장 파일은 기록 위쪽(실리태번 파일보다 위)에 끼므로 빼고,
// 실리태번 파일 아래의 확장 파일(실리태번 요청 함수를 부른 확장)을 본다. 실리태번 본 생성처럼 아래에 확장이 없으면 빈 글(누구도 아님)
let deepStack = null, stackUrls = null;
function requesterPart(stack) {
    const urls = stackUrls(stack);
    const isExt = (u) => /\/scripts\/extensions\//.test(u);
    const firstCore = urls.findIndex(u => !isExt(u));
    if (firstCore < 0) return urls.join('\n');
    const below = urls.slice(firstCore).filter(isExt);
    if (below.length) return below.join('\n');
    // 확장이 fetch 를 바로 부른 경우: 그 밑이 실리태번의 이벤트나 클릭 전달이면 위 덩어리의 맨 아래가 부른 쪽
    return /\/(events\.js|lib\.js|lib\/)/.test(urls[firstCore]) ? urls.slice(0, firstCore).join('\n') : '';
}
// 생성 요청이면 지금 호출 기록을 떠서 뒤에서 봄(요청은 기다리지 않음)
function look(method, url, body) {
    try {
        if (noticed || !deepStack || typeof body !== 'string' || String(method || 'GET').toUpperCase() !== 'POST' || !GENERATE_URL.test(String(url || ''))) return;
        const stack = deepStack();
        check(stack, body).catch(e => console.debug('[Breeze] 다른 번역 찾기', e));
    } catch { /* 우리 일로 요청을 막지 않음 */ }
}
async function watchOthers() {
    const { wrapMethod } = await import('../lib/wrap.js');
    ({ deepStack, stackUrls } = await import('../lib/core_caller.js'));
    const fetchHook = wrapMethod(window, 'fetch', (base) => function (input, init) {
        if (fetchHook?.active()) look(init?.method || input?.method, typeof input === 'string' ? input : input?.url || String(input || ''), init?.body);
        return base.apply(this, arguments);
    });
    // XHR(jQuery $.ajax 등): open 때 방법과 주소를 적어 두고 send 때 몸통과 같이 봄
    const xhrInfo = new WeakMap();
    const proto = window.XMLHttpRequest.prototype;
    const openHook = wrapMethod(proto, 'open', (base) => function (method, url) {
        if (openHook?.active()) xhrInfo.set(this, { method, url: String(url || '') });
        return base.apply(this, arguments);
    });
    const sendHook = wrapMethod(proto, 'send', (base) => function (body) {
        if (sendHook?.active()) { const x = xhrInfo.get(this); if (x) look(x.method, x.url, body); }
        return base.apply(this, arguments);
    });
}
const opts = () => api.options();
function homeBox() {
    if (!home) { home = document.createElement('div'); home.id = 'etk_translator_home'; home.hidden = true; document.body.append(home); }
    return home;
}
// 확장 칸 줄: 접는 줄 하나이고, 펼치면 번역 설정 첫 화면이 그 안에 그려진다(보일 때 그린다)
function freshPanel() {
    const el = document.createElement('div');
    el.className = 'btr-drawer';
    el.innerHTML = `<div class="inline-drawer">
<div class="inline-drawer-toggle inline-drawer-header"><b><i class="fa-solid fa-language"></i> 번역</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
<div class="inline-drawer-content"></div></div>`;
    fresh.fillOptions(el.querySelector('.inline-drawer-content'));
    return el;
}
// 확장 칸에 보일 줄을 둘 자리로: 따로 보이기면 확장 칸(실리태번 번역 칸 자리), 아니면 숨긴 보관함
function place() {
    if (!panel && opts().separate) panel = freshPanel();   // 줄은 처음 켤 때 만든다
    if (!panel) return;
    const drawer = document.getElementById('translation_container');
    const was = panel.parentElement;
    if (opts().separate && drawer) drawer.append(panel); else homeBox().append(panel);
    // 확장 칸을 정리해 보여 주는 도구(breeze ‘확장 창 정리’ 등)는 확장 칸 바로 아래에 칸이 생기고 없어지는 것만 지켜본다. 번역 칸은 이미 있는 자리 안으로 들어가고 나와서
    // 그 도구가 몰랐고, 목록에서 ‘번역’을 눌러도 빈 화면이었다 → 자리가 바뀌면 확장 칸에 표시 하나를 넣었다 빼서 알림
    if (was !== panel.parentElement && drawer?.parentElement) { const mark = document.createComment('breeze'); drawer.parentElement.append(mark); mark.remove(); }
}

/** 마법봉 메뉴의 '번역' 줄: 번역 설정 전체(번역 설정 판)를 연다. 번역기가 돌지 않으면 false(breeze 창의 세부 설정으로) */
export async function openFromWand() {
    if (!fresh) return false;
    const panels = await import('../translator/ui/panel/open.js');
    return panels.openSettings();
}

/** 번역이 켜져 돌고 있으면 그 답의 번역을 다시 시작한다(문단 재생성이 부른다). @returns {boolean} 시작했으면 true */
/** 문단 재생성: 바꾼 글의 번역을 미리 받는다(번역기가 꺼져 있으면 null). translator/app.js translateDraft */
export function translateDraft(message, mes, o) {
    return fresh?.translateDraft ? fresh.translateDraft(message, mes, o) : Promise.resolve(null);
}

/** 번역기가 켜져 있나(문단 재생성이 받을 때 번역할지 정할 때) */
export function translatorOn() { return Boolean(fresh?.translateDraft); }

export function translateAgain(message) {
    return Boolean(fresh?.translateAgain?.(message));
}

export async function start(a) {
    api = a;
    // 같은 뿌리의 번역 확장이 이미 올라와 있으면 쉰다(둘 다 돌면 답 하나에 요청이 두 번 나간다). 없으면 이쪽이 맡는다고 표시한다
    const overlap = await import('../translator/overlap.js');
    if (!overlap.claim()) { resting = overlap.REST_INFO; api.rest('same', resting); return; }
    try {
        const app = await import('../translator/app.js');
        await app.ready;
        fresh = app;
        await watchOthers().catch(e => console.warn('[Breeze] 다른 번역 지켜보기', e));   // 못 지켜봐도 번역은 그대로
    } catch (error) {
        overlap.release();   // 시작하다 죽으면 세운 표시를 물린다(남겨 두면 같은 뿌리의 다른 확장이 그 표시를 보고 쉰다)
        throw error;         // breeze 가 이 기능 칸에 오류로 표시한다
    }
    place();
}

// 세부 설정은 열 때마다 칸에 새로 그린다(breeze 설정 창과 확장 창의 빠른 칸, 둘이 같이 열려 있을 수 있다).
// 그 칸에 앞서 그린 것과 화면에서 떨어진 칸의 설정 화면은 닫는다: 안 닫으면 번역기가 열 때마다 그 칸을 쌓아 두고 값이 바뀔 때마다 다시 그렸다
const details = new Map();   // 세부 설정 칸 → 그 안에 그린 번역 설정 화면({ close })
function closeDetails(box) {
    for (const [each, part] of details) {
        if (each !== box && each.isConnected) continue;
        part?.close();
        details.delete(each);
    }
}

// 세부 설정 칸: '확장 창에도 보이기'와, 번역 설정 첫 화면(떠 있는 판을 열지 않고 여기서 바로 고친다)
export function options(box, a) {
    api = a;
    closeDetails(box);
    if (resting) { box.innerHTML = `<small>${resting.saw}. ${resting.back}</small>`; return; }
    if (!fresh) { box.innerHTML = '<small>번역을 켜지 못했어요. 새로고침해 주세요.</small>'; return; }
    const o = opts();
    box.innerHTML = `<label class="checkbox_label btr-sep"><input type="checkbox" data-k="separate"><span>확장 창에도 보이기</span></label>
<small class="btr-sep-note">확장 창에 ‘번역’ 줄이 생기고, 펼치면 아래와 같은 설정이 보여요.</small>
<div class="etk-translator-box"></div>`;
    const sep = box.querySelector('[data-k="separate"]');
    sep.checked = !!o.separate;
    sep.addEventListener('change', () => { o.separate = sep.checked; api.save(); place(); });
    details.set(box, fresh.fillOptions(box.querySelector('.etk-translator-box')));
}
