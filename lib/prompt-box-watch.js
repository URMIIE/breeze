// 프롬프트 목록 칸(#completion_prompt_manager) 관찰자 하나를 같이 쓰는 곳. 이 파일은 가볍게 둔다:
// 프롬프트 그룹(../prompt_groups/app.js · ../features/prompt_groups.js)이 꺼져 있어도 대화 프리셋 기억(../chat_memory/bar.js)이 이것만 불러 씀
// 실리태번 프롬프트 목록 칸 id. prompt_groups/core.js 의 CONTAINER_ID 도 이 값을 씀
export const PROMPT_BOX_ID = 'completion_prompt_manager';
const CONTAINER_ID = PROMPT_BOX_ID;

// #completion_prompt_manager 하나를 관찰자 하나로 보고 바뀐 기록을 듣는 쪽마다 나눠 준다:
// 그룹 다시 입히기 · 도구 줄 지키기(../prompt_groups/app.js onBoxChange), 다른 코드가 목록을 맡았나 보기(../features/prompt_groups.js), 대화 프리셋 기억 줄.
// 같은 칸에 관찰자를 따로 달면 실리태번이 목록을 다시 그릴 때마다 같은 기록 수천 개가 그 수만큼 만들어졌음.
// 듣는 쪽 fn(records, own): own 이 참이면 apply 가 줄을 옮기며 생긴 기록(apply 끝에서 거둔 것)
const boxListeners = new Set();
let boxWatch = null;
function deliverBox(records, own) { for (const fn of boxListeners) fn(records, own); }
/** 목록 칸이 바뀔 때마다 fn 을 부른다. 칸이 아직 없으면 null(나중에 다시 부르면 됨), 달았으면 떼는 함수 */
export function watchBox(fn) {
    const box = document.getElementById(CONTAINER_ID);
    if (!box) return null;
    if (!boxWatch) {
        boxWatch = new MutationObserver(records => deliverBox(records, false));
        boxWatch.observe(box, { childList: true, subtree: true });
    }
    boxListeners.add(fn);
    return () => {
        boxListeners.delete(fn);
        if (boxListeners.size) return;
        boxWatch?.disconnect();
        boxWatch = null;
    };
}
/** apply 가 줄을 옮긴 기록: 우리 쪽(다시 입히기 · 도구 줄 지키기)은 제가 한 일이라 버리고, 바깥 듣는 쪽엔 그대로 넘김 */
export function dropOwnRecords() {
    const records = boxWatch?.takeRecords();
    if (records?.length) deliverBox(records, true);
}
