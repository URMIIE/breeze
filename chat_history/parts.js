// 긴 목록을 묶음으로 나누는 셈: 먼 묶음은 높이만 있는 빈 자리로 두고, 가까워지면 줄을 만든다(view.js fillNear).
// 1,285개를 한 번에 만들면 화면 전체를 지켜보는 다른 확장들이 새 줄을 다 훑느라 0.5초쯤 멈췄다(2026-12-14 8001 에서 잼, 그중 0.2초가 그 훑기).
export const PART = 10;        // 한 묶음의 메시지 수(작을수록 스크롤하다 한 번에 만드는 일이 짧음)
export const NEAR = 1500;      // 보이는 곳에서 위아래로 이만큼(px) 안이면 미리 만듦
const ROW = 90, SLOT = 32;     // 본문 두 줄인 줄과 자리 버튼의 높이(아래 여백까지)

/** 메시지 count 개를 [처음, 끝 다음] 묶음들로 */
export function splitParts(count) {
    const out = [];
    for (let from = 0; from < count; from += PART) out.push([from, Math.min(count, from + PART)]);
    return out;
}
/** 아직 안 만든 묶음의 어림 높이(스크롤 막대 길이용) */
export const partHeight = (rows, slots = 0) => rows * ROW + slots * SLOT;
/** 묶음(top 부터 height)이 보이는 곳(viewTop 부터 viewHeight) 가까이에 있나 */
export function isNear(top, height, viewTop, viewHeight) { return top < viewTop + viewHeight + NEAR && top + height > viewTop - NEAR; }
