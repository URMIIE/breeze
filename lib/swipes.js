// 메시지에 새 스와이프를 붙이기 전 준비: 스와이프 배열과 swipe_info 를 채우고, 지금 보는 답의 글과 extra 를 제 칸에 맞춰 둔다.
// 문단 다시 쓰기(paragraph_regen)와 스와이프 복사(swipe_duplicate)가 같이 씀.
export function readySwipes(m) {
    if (!Array.isArray(m.swipes) || !m.swipes.length) {
        m.swipes = [m.mes]; m.swipe_id = 0;
        m.swipe_info = [{ send_date: m.send_date, gen_started: m.gen_started ?? null, gen_finished: m.gen_finished ?? null, extra: structuredClone(m.extra || {}) }];
    }
    if (!Array.isArray(m.swipe_info)) m.swipe_info = m.swipes.map(() => ({ extra: {} }));
    // 기록 칸이 스와이프보다 짧은 답이 있음: 그대로 push 하면 새 정보가 새 스와이프가 아닌 앞쪽 빈 번호에 들어감
    while (m.swipe_info.length < m.swipes.length) m.swipe_info.push({ extra: {} });
    const cur = Number.isInteger(m.swipe_id) ? m.swipe_id : 0;
    // 지금 보는 답의 최신 글과 정보는 mes / extra 에 있다: 원래 칸에 맞춰 둔 뒤 새 칸을 만든다
    m.swipes[cur] = m.mes;
    m.swipe_info[cur] = { ...(m.swipe_info[cur] || {}), extra: structuredClone(m.extra || {}) };
}
