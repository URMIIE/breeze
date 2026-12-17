// 플로팅 메시지 버튼에서 화면 없이 셈만 하는 것: 가운데 메시지 고르기, 목록 상자 자리, 펼칠 버튼 목록 고치기, 버튼 종류 이름.
// node 시험(patches/tests/float-mes-buttons.test.mjs)이 이 파일만 연다.

// 메시지 버튼 종류 이름에서 빼는 공통 클래스(버튼 숨기고 꺼내기와 같은 목록: 같은 버튼이 두 기능에서 같은 이름이어야 이름표 기억을 같이 씀)
export const GENERIC = new Set(['mes_button', 'interactable', 'etk-pinned', 'extraMesButtonsHint', 'mes_edit_cancel', 'mes_edit_done']);
const ICON_STYLE = /^fa-(solid|regular|brands|light|thin|duotone|fw|lg|xs|sm)$/;

/**
 * 버튼 종류 이름: 실리태번, 확장이 붙인 첫 클래스. 같은 메시지 안에 같은 클래스 버튼이 또 있으면(한 확장이 버튼 여럿에 같은 클래스)
 * 아이콘(없으면 data 값)까지 붙여 가른다. 형식은 버튼 숨기고 꺼내기의 이름과 같아 CSS 선택자로 그대로 쓸 수 있다('.' + 이름).
 * @param {string[]} classes 버튼의 클래스들
 * @param {number} sameInScope 같은 메시지 안에서 첫 클래스가 같은 버튼 수
 * @param {[string, string][]} attrs 버튼의 속성들 [이름, 값]
 */
export function keyFrom(classes, sameInScope, attrs = []) {
    const base = classes.find(c => !GENERIC.has(c) && !c.startsWith('fa-')) || '';
    if (!base || sameInScope < 2) return base;
    const icon = classes.find(c => c.startsWith('fa-') && !ICON_STYLE.test(c));
    if (icon) return `${base}.${icon}`;
    const data = attrs.find(([n, v]) => n.startsWith('data-') && v && /^[\w-]+$/.test(v));
    return data ? `${base}[${data[0]}="${data[1]}"]` : base;
}
/** 저장된 종류 이름이 버튼 숨기고 꺼내기가 만드는 형식인지(아니면 선택자로 쓰지 않음) */
export const validKey = k => typeof k === 'string' && /^[\w-]+(\.[\w-]+|\[data-[\w-]+="[\w-]+"\])?$/.test(k);

// 메시지 상태에 따라 둘 중 하나만 보이는 짝 버튼: 목록엔 앞 이름 하나로 두고, 누를 땐 지금 보이는 쪽을 누른다
export const PAIRS = { mes_hide: 'mes_unhide', mes_media_gallery: 'mes_media_list', mes_llm_translate: 'mes_toggle_original' };
export const pairOf = k => PAIRS[k] || Object.keys(PAIRS).find(l => PAIRS[l] === k) || '';
/** 짝의 뒤 이름은 앞 이름으로(목록에 둘이 따로 들어가지 않게) */
export const leadOf = k => Object.keys(PAIRS).find(l => PAIRS[l] === k) || k;

/**
 * 화면 가운데 줄(y)에 걸친 메시지 차례. 걸친 게 없으면(메시지 사이 틈, 맨 위나 맨 아래) 가장 가까운 것, 메시지가 없으면 -1.
 * @param {{top: number, bottom: number}[]} rects 화면에서 위부터 차례대로인 메시지 상자
 */
export function pickCenter(rects, y) {
    let best = -1, gap = Infinity;
    for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (!(r.bottom > r.top)) continue;   // 그려지지 않은(높이 0) 메시지
        if (y >= r.top && y < r.bottom) return i;
        const d = y < r.top ? r.top - y : y - r.bottom;
        if (d < gap) { gap = d; best = i; }
    }
    return best;
}

/**
 * 목록 상자 자리: 버튼 위쪽이 넉넉하면 위로, 아니면 아래로. 버튼이 화면 오른쪽 절반이면 오른쪽 끝을 버튼에 맞추고 왼쪽 절반이면 왼쪽 끝을.
 * 화면 밖으로 나가지 않게 margin 안으로 민다.
 * @param {{left:number, top:number, right:number, bottom:number}} btn 버튼 상자
 * @param {{w:number, h:number}} box 목록 상자 크기
 * @param {{w:number, h:number}} view 화면 크기
 */
export function menuPlace(btn, box, view, { gap = 8, margin = 8 } = {}) {
    const above = btn.top - gap - margin >= box.h || btn.top >= view.h - btn.bottom;
    let top = above ? btn.top - gap - box.h : btn.bottom + gap;
    const rightSide = (btn.left + btn.right) / 2 >= view.w / 2;
    let left = rightSide ? btn.right - box.w : btn.left;
    left = Math.min(Math.max(margin, left), view.w - box.w - margin);
    top = Math.min(Math.max(margin, top), view.h - box.h - margin);
    return { left: Math.round(left), top: Math.round(top), above };
}

/** 펼칠 버튼 목록 고치기(새 배열을 돌려줌). 같은 이름은 한 번만, 짝 버튼은 앞 이름으로 */
export function addKey(list, key) { const k = leadOf(key); return list.includes(k) ? [...list] : [...list, k]; }
export function removeKey(list, key) { const k = leadOf(key); return list.filter(x => x !== k); }
export function moveKey(list, from, to) {
    if (from < 0 || from >= list.length) return [...list];
    const out = [...list];
    const [k] = out.splice(from, 1);
    out.splice(Math.min(Math.max(0, to), out.length), 0, k);
    return out;
}
/** 저장된 목록을 쓸 수 있는 형식으로: 이름 형식이 맞는 것만, 짝은 앞 이름으로, 겹침 없이 */
export const cleanList = list => (Array.isArray(list) ? [...new Set(list.filter(validKey).map(leadOf))] : null);

/** 처음 켰을 때 펼칠 버튼: 이 기능을 만든 까닭인 문단 재생성과 자주 쓰는 편집, 복사(이 중 이름을 아는 것만 넣음) */
export const FIRST_LIST = ['etk_para_regen', 'mes_edit', 'mes_copy'];

/** 떠 있는 버튼 아이콘 후보(설정에서 고름). 첫째가 기본 */
export const ICONS = ['hand-pointer', 'ellipsis', 'bolt', 'star', 'wand-magic-sparkles', 'bars', 'comment', 'list', 'feather', 'paw', 'heart', 'circle'];
export const iconOf = v => (ICONS.includes(v) ? v : ICONS[0]);
