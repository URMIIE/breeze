// 여러 인물 카드: 카드 이름이 작품 제목처럼 사람 이름이 아니고, 한 카드 안에 인물이 여럿인 캐릭터.
// 번역은 보통 카드 이름을 늘 사람으로 넣는데(castOf), 이런 카드는 제목이 사람 줄에 들어가 토큰만 쓰고 모델이 사람으로 읽는다.
// 그래서 사용자가 고른 카드는 카드 이름을 사람으로 넣지 않는다. 옛 번역 확장의 설정 칸에 multi_cast_cards(카드 avatar 목록)로 적는다.
// 지금 채팅의 캐릭터(그룹)와 사람들(ownerOf · castOf)도 여기 둔다: 저장(store/hands.js, store/terms-from.js)과 번역 재료(job/sources.js)가 같이 쓴다.

import { SETTINGS_KEY } from './settings.js';

const KEY = 'multi_cast_cards';

const listOf = extensionSettings => {
    const list = extensionSettings?.[SETTINGS_KEY]?.[KEY];
    return Array.isArray(list) ? list : [];
};

/** 지금 채팅의 카드 열쇠(avatar). 그룹 채팅은 참가자가 각자 카드라 해당 없음('') */
const cardKeyOf = context => (context?.groupId ? '' : String(context?.characters?.[context?.characterId]?.avatar ?? ''));

/** 지금 채팅의 카드를 여러 인물 카드로 골라 두었나 */
export function isMultiCast(context) {
    const key = cardKeyOf(context);
    return Boolean(key) && listOf(context?.extensionSettings).includes(key);
}

/** 지금 채팅의 캐릭터(그룹) → layers 의 owner */
export function ownerOf(context) {
    if (context?.groupId) {
        const group = (context.groups || []).find(g => g?.id === context.groupId);
        const members = (group?.members || []).map(String).filter(Boolean);
        return { key: `group:${context.groupId}`, name: group?.name || '그룹', group: true, members };
    }
    const card = context?.characters?.[context?.characterId];
    return card?.avatar ? { key: String(card.avatar), name: card.name || context.name2 || '' } : null;
}

/** 캐릭터(그룹이면 참가자 전부)와 페르소나. 여러 인물 카드는 카드 이름이 사람이 아니라 뺀다 */
export function castOf(context) {
    const names = [];
    if (context?.groupId) {
        const owner = ownerOf(context);
        for (const avatar of owner?.members || []) names.push(context.characters?.find(c => c?.avatar === avatar)?.name);
    } else if (!isMultiCast(context)) names.push(context?.name2);
    names.push(context?.name1);
    return [...new Set(names.filter(Boolean))].map(name => ({ name }));
}

/** 지금 채팅의 카드를 여러 인물 카드로 두거나 되돌린다 */
export function setMultiCast(context, on) {
    const key = cardKeyOf(context);
    if (!key) return;
    const es = context.extensionSettings;
    if (!es[SETTINGS_KEY] || typeof es[SETTINGS_KEY] !== 'object') es[SETTINGS_KEY] = {};
    const rest = listOf(es).filter(k => k !== key);
    es[SETTINGS_KEY][KEY] = on ? [...rest, key] : rest;
    context.saveSettingsDebounced();
}
