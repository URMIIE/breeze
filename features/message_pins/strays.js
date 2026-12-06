// 이름 줄을 격자로 푸는 테마(낭만 고양이 등)에서 줄에 나온 버튼들을 상자 하나(.etk-strays, 가로 한 줄)로 묶는다.
// 왜: 그런 테마는 이름 줄(.mes_buttons)을 display: contents(또는 격자)로 풀어 이름 없는 버튼을 모두 같은 격자 칸에 앉혀,
//     고정한 버튼과 다른 확장이 꺼낸 버튼이 한 자리에 겹쳐 덩어리로 보였다(메시지 번호 위에 겹치기도 했다).
// 보통 테마(이름 줄이 flex 등)에서는 아무것도 하지 않는다. 테마 이름은 보지 않고 이름 줄의 실제 배치 방식만 잰다.
// 확장 창 꾸미기(ext-panel-cards, 2026-12-06 지움)의 groupStrays · fitStrays 를 옮겨 온 것.

// 묶지 않는 것: ⋯ 와 ⋯ 메뉴, 테마가 제 자리를 주는 버튼(책갈피, 고치기), 상자 자신
import { lift } from '../../lib/name-chips.js';

const KNOWN_ROW = ['extraMesButtonsHint', 'extraMesButtons', 'mes_bookmark', 'mes_edit', 'etk-strays'];
const BOX = 'etk-strays';
const strayOf = row => [...row.children].filter(el => el.classList.contains('mes_button') && !KNOWN_ROW.some(k => el.classList.contains(k)));

// 이름 줄 배치 방식은 테마가 정하므로 내 메시지 · 상대 메시지마다 한 번만 잰다(메시지마다 getComputedStyle 을 부르면 채팅을 열 때 느렸음).
// 테마 · 창 너비가 바뀌면 forget() 으로 비운다
const rowDisplay = new Map();
function rowDisplayOf(mes, row) {
    const side = mes.getAttribute('is_user') === 'true' ? 'user' : 'char';
    let d = rowDisplay.get(side);
    if (d === undefined) { d = getComputedStyle(row).display; rowDisplay.set(side, d); }
    return d;
}
export const forget = () => rowDisplay.clear();

// 읽기(plan)와 쓰기(apply)를 나눈다: 메시지마다 옮기고 바로 재면 그때마다 페이지 스타일을 다시 셈했음
function plan(mes) {
    const row = mes.querySelector('.mes_block > .ch_name > .mes_buttons');
    if (!row) return null;
    const box = row.querySelector(`:scope > .${BOX}`);
    const disp = rowDisplayOf(mes, row);
    if (disp !== 'contents' && disp !== 'grid') return box ? { row, box, flat: false } : null;
    // 이름 줄이 격자인데 버튼을 모두 같은 칸에 놓는 테마(휴대폰 너비 등)도 겹쳐 하나만 보였음 → 같은 칸에 둘 넘게 있으면 묶음
    const stacked = () => {
        const areas = strayOf(row).map(el => getComputedStyle(el)).filter(s => s.display !== 'none').map(s => s.gridArea);
        return areas.length > 1 && !areas[0].startsWith('auto') && areas.every(a => a === areas[0]);
    };
    return { row, box, flat: disp === 'contents' || (disp === 'grid' && (!!box || stacked())) };
}
function apply({ row, box, flat }) {
    if (!flat) { if (box) box.replaceWith(...box.childNodes); return; }
    const strays = strayOf(row);
    if (!strays.length) return;
    if (!box) { box = document.createElement('div'); box.className = BOX; }
    const hint = row.querySelector(':scope > .extraMesButtonsHint');
    if (box.parentNode !== row) row.insertBefore(box, hint || null);
    for (const el of strays) box.append(el);
}

/** 이 메시지들의 이름 줄을 묶고, 좁으면 상자를 ⋯ 상자 줄로 내린다 */
export function group(mesList) {
    const plans = [...mesList].filter(m => m.isConnected).map(plan);
    for (const p of plans) if (p) apply(p);
    fit();
}

/** 상자를 모두 풀고 표시를 지운다(기능을 끌 때) */
export function ungroup() {
    for (const box of document.querySelectorAll(`#chat .mes_buttons > .${BOX}`)) box.replaceWith(...box.childNodes);
    document.getElementById('chat')?.classList.remove('etk-strays-narrow');
    document.getElementById('chat')?.style.removeProperty('--etk-strays-h');
    for (const mes of document.querySelectorAll('#chat .mes.etk-strays-down')) {
        mes.classList.remove('etk-strays-down');
        mes.style.removeProperty('--etk-ex-row'); mes.style.removeProperty('--etk-ex-mt');
    }
    forget();
    lift();   // 내렸던 아이콘 줄 몫을 빼고 다시 잼(이름 아래 두 칸은 그대로)
}

// 이름 줄 빈칸이 좁으면(휴대폰 등) 상자가 이름 · 날짜 위로 겹치거나 버튼이 세로로 쌓였음
// → 그려진 상자 몇 개로 겹침을 재 보고, 좁으면 #chat 에 etk-strays-narrow 를 달아 상자를 ⋯ 상자가 쓰는 줄로 내림(style.css).
//   ⋯ 상자는 같은 칸에서 상자 높이만큼 아래로 밀려 서로 안 겹침. 읽기를 먼저 다 하고 쓰기는 끝에 한 번
function fit() {
    const chat = document.getElementById('chat');
    if (!chat) return;
    fitRows(chat);
    lift();   // 둘째 줄 끌어올리기(lib/name-chips.js)
}
function fitRows(chat) {
    const boxes = [...chat.querySelectorAll(`.mes_buttons > .${BOX}`)];
    chat.classList.remove('etk-strays-narrow');
    // 앞에서 내렸던 표시는 먼저 지운다: 보통 테마로 바꾼 뒤에도 메시지에 남아 있었음(#chat 표시가 없어 규칙은 안 걸리지만 남은 찌꺼기)
    for (const mes of chat.querySelectorAll('.mes.etk-strays-down')) mes.classList.remove('etk-strays-down');
    if (!boxes.length) return;
    const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
    let narrow = false;
    // 끝에서부터 그려진 상자 몇 개만 잰다(화면 밖이라 그리기를 건너뛴 메시지는 폭 0 이라 넘어감)
    for (const box of boxes.slice(-12).reverse()) {
        const r = box.getBoundingClientRect();
        if (!r.width) continue;
        const mes = box.closest('.mes');
        const others = [...mes.querySelectorAll('.ch_name .name_text, .timestamp, .mesIDDisplay, .mes_buttons > .mes_button')]
            .filter(e => e.offsetParent && !box.contains(e)).map(e => e.getBoundingClientRect());
        // 상자가 이름 칸을 밀어내 이름이 잘리거나 사라지는 테마도 좁은 것으로
        const name = mes.querySelector('.ch_name .name_text');
        const squeezed = name && name.offsetParent && name.scrollWidth > name.clientWidth + 2;
        if (squeezed || others.some(o => o.width && hit(r, o)) || box.scrollWidth > box.clientWidth + 2 || r.height > 48) { narrow = true; break; }
    }
    if (!narrow) return;
    // 상자를 내릴 줄 · ⋯ 상자를 밀 높이는 메시지마다(내 메시지 · 상대 메시지 배치가 다른 테마가 있음)
    const vars = boxes.map(box => {
        const ex = box.parentElement.querySelector(':scope > .extraMesButtons');
        const s = ex && getComputedStyle(ex);
        return [box, s && s.gridRowStart !== 'auto' ? s.gridRowStart : null, s?.marginTop || '0px'];
    });
    // 이름 아래 '월드인포 n' · '정규식 n' 상자를 내린 버튼 줄과 같은 높이로(가운데가 맞게)
    const h = boxes.map(b => b.offsetHeight).find(Boolean);
    if (h) chat.style.setProperty('--etk-strays-h', `${h}px`);
    chat.classList.add('etk-strays-narrow');
    for (const [box, row, mt] of vars) {
        const mes = box.closest('.mes');
        if (!row) continue;
        mes.classList.add('etk-strays-down');
        mes.style.setProperty('--etk-ex-row', row);
        mes.style.setProperty('--etk-ex-mt', mt);
    }
}
