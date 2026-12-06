// 테마 맞추기: 맞추기 창이 열려 있는 동안의 상태(mode)와 우리 칸인지 보기.

// ── 화면 위 막대 · 고르기 · 조절 칸
export let mode = null;   // { bar, box, card, list, el, picking, undo: [], raf }
export const setMode = (m) => { mode = m; };
export const ours = (el) => el instanceof Element && !!el.closest('.etk-tf-bar, .etk-tf-card, .etk-tf-list, .etk-tf-box, .etk-tf-zap');
