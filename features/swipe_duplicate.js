import { readySwipes } from '../lib/swipes.js';
import { commandOwner } from '../lib/who.js';
import { overlapFor } from '../lib/overlap.js';
import * as stScript from '../../../../../script.js';   // isGenerating 은 버전마다 있을 수도 없을 수도 있어서 이름공간으로
// 지금 보는 답을 새 스와이프로 하나 더: 글만이 아니라 메시지 정보(extra: 번역 등)까지.
// 글만 복사하면 복사한 쪽으로 넘겼다 오면 번역 같은 덧붙은 정보가 사라진다.
// 메시지 ⋯ 메뉴 버튼과 명령 /dup(예전 이름 /swipe-dup 도 됨) 둘 다.
// 답을 받는 중이거나 그 메시지를 고치는 중에는 복사하지 않는다: 실리태번은 받는 글을 그때의 스와이프 번호 자리에 써서, 받는 중에 번호를 옮기면
//   원래 스와이프에는 받다 만 글이 남고 나머지가 복사본에 들어갔다. 고치는 중이면 다시 그리면서 고치던 글이 덮인다(문단 재생성과 같은 판정).
// 버튼은 스와이프를 넘길 수 있는 메시지에만 보인다(style.css: 마지막 메시지, 또는 모든 메시지에 스와이프 번호를 보이게 켠 경우). 명령은 번호를 적으면 어느 답이든 된다.

async function duplicateSwipe(messageId) {
    const c = api.ctx();
    const chat = c.chat;
    let id = Number.isInteger(messageId) ? messageId : chat.length - 1;
    if (!Number.isInteger(messageId)) while (id >= 0 && (chat[id]?.is_user || chat[id]?.is_system)) id--;
    const m = chat[id];
    if (!m || m.is_user) { toastr.info('복사할 AI 메시지가 없어요.'); return ''; }
    if (typeof stScript.isGenerating === 'function' ? stScript.isGenerating() : stScript.is_send_press) { toastr.info('답을 받는 중에는 복사할 수 없어요. 다 받은 뒤에 눌러 주세요.'); return ''; }
    if (document.querySelector(`#chat .mes[mesid="${id}"] :is(.edit_textarea, .reasoning_edit_textarea)`)) { toastr.info('메시지 수정을 먼저 끝내 주세요.'); return ''; }
    readySwipes(m);
    m.swipes.push(m.mes);
    m.swipe_info.push({ send_date: m.send_date, gen_started: m.gen_started ?? null, gen_finished: m.gen_finished ?? null, extra: structuredClone(m.extra || {}) });
    m.swipe_id = m.swipes.length - 1;
    c.updateMessageBlock(id, m);
    try { c.swipe?.refresh?.(true, false); } catch { /* 스와이프 버튼 없는 버전 */ }
    await c.saveChat();
    await c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED, id);
    toastr.success(`#${id} 메시지를 새 스와이프(${m.swipe_id + 1}/${m.swipes.length})로 복사했어요.`);
    return '';
}

let active = false, commandAdded = false;
const BTN = 'etk_swipe_dup';

// ⋯ 메뉴 버튼은 메시지 프레임(#message_template)에 넣어 두면 새로 그리는 메시지마다 따라온다. 이미 그려진 메시지엔 직접.
function addButtons() {
    const make = () => {
        const b = document.createElement('div');
        b.className = `mes_button ${BTN} fa-solid fa-angles-right interactable`;   // 옆 버튼처럼 글꼴 아이콘. 테마가 선 그림으로 그리면(html.btr-line-icons) style.css 의 가는 선 화살표
        b.title = '지금 메시지를 새 스와이프로 복사';
        b.tabIndex = 0;
        return b;
    };
    for (const extra of document.querySelectorAll('#message_template .extraMesButtons, #chat .mes:not([is_user="true"]) .extraMesButtons')) {
        if (!extra.querySelector(`.${BTN}`)) extra.prepend(make());
    }
}

function onClick(e) {
    const btn = e.target.closest?.(`.${BTN}`);
    if (!btn || !active) return;
    const id = Number(btn.closest('.mes')?.getAttribute('mesid'));
    if (Number.isInteger(id)) duplicateSwipe(id);
}

// 명령 이름 /dup(· /swipe-dup)을 다른 쪽이 먼저 쓰고 있으면 덮어쓰지 않고 명령만 쉼(버튼은 그대로). 우리 뒤에 다른 쪽이 덮어써도 같은 표시
const PART_BACK = '{who}을 끄고 새로고침하면 breeze 명령도 다시 쓸 수 있어요.';
function partRest(cmd) {
    commandOwner(cmd).then(w => { if (w) api?.rest('part', { saw: `/${cmd.name} 명령이 이미 있어요. 메시지 ⋯ 메뉴의 버튼은 그대로 쓸 수 있어요.`, who: w, back: PART_BACK }); });
}
function checkTaken(c) {
    const cmds = c.SlashCommandParser.commands || {};
    const now = cmds.dup || cmds['swipe-dup'];
    if (now && now.callback !== ourCallback) partRest(now);
}
let api = null, ourCallback = null, ov = null;   // ov: 겹침 판정(lib/overlap.js)
export function start(a) {
    api = a;
    active = true;
    addButtons();
    document.addEventListener('click', onClick);
    document.dispatchEvent(new Event('etk-buttons-changed'));   // 열려 있는 버튼 목록이 바로 다시 그려지게
    const c = api.ctx();
    if (commandAdded) { checkTaken(c); return; }
    const taken = c.SlashCommandParser.commands?.dup || c.SlashCommandParser.commands?.['swipe-dup'];
    if (taken) { partRest(taken); return; }
    ourCallback = async (args) => (active ? duplicateSwipe(args?.message !== undefined && args.message !== '' ? Number(args.message) : undefined) : '');
    try {
        c.SlashCommandParser.addCommandObject(c.SlashCommand.fromProps({
            name: 'dup',
            aliases: ['swipe-dup'],   // 예전 이름으로 만든 빠른 답장도 그대로 돌게
            callback: ourCallback,
            namedArgumentList: [c.SlashCommandNamedArgument?.fromProps?.({ name: 'message', description: '메시지 번호 (없으면 마지막 AI 메시지)', isRequired: false })].filter(Boolean),
            helpString: '지금 보는 답을 번역까지 그대로 옆 스와이프에 복사해요.',
        }));
        commandAdded = true;
        setTimeout(() => active && checkTaken(c), 10000);   // 늦게 켜지는 확장이 같은 이름을 덮어쓴 경우
        ov?.stop(); ov = overlapFor(api);
        ov.later(() => active && checkTaken(c));   // '확장 나중에 켜기'로 미룬 확장은 10초보다 늦을 수 있음
    } catch (error) { console.warn('[Breeze] /dup', error); }
}

// 명령은 실리태번에서 지울 수 없어 남지만, 꺼져 있으면 아무 일도 안 함
export function stop() {
    active = false;
    ov?.stop(); ov = null;
    document.removeEventListener('click', onClick);
    document.querySelectorAll(`.${BTN}`).forEach(b => b.remove());
    document.dispatchEvent(new Event('etk-buttons-changed'));
}
