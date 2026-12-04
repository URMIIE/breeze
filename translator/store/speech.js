// 말투 이어 가기: 말투를 적지 않은 사람이 번역 답마다 말투가 갈리지 않게(하십시오체 → 반말, '당신' → '너'),
// 번역이 끝나면 붙은 번역문에서 사람마다 마지막 대사 한 줄을 코드로 뽑아 두고(job/engine.js lastLines), 다음 번역의 사람 줄에 약한 참고로 싣는다(core/people.js block).
//   모델에게 말투를 요약해 적게 하던 것은 요약이 본문과 달라(본문은 반말인데 '하십시오체'로 적음) 실제 대사를 싣는 쪽으로 바꿨다.
// 켜고 끄기는 사람마다(사람 자료의 carry, 없으면 꺼짐): 사람 화면의 버튼으로 바꾸고 그 사람의 다른 칸처럼 그 사람의 쓰는 곳에 저장된다.
//   대사는 사용자가 적는 말투 칸과 따로, 이 채팅에만 사람마다 한 줄(chat_metadata.story_translation.speech):
//   이번 답에 대사가 있는 사람만 덮어쓰고, 꺼진 사람 · 말투 칸을 적은 사람은 적지 않는다. 사람 화면에서 지울 수 있다(ui/panel/person.js).
// 켠 사람이 있는 채팅에서는 사람 목록에 없이 말한 사람(답 머리에 {이름} 으로 적힌 사람)을 답 끝 꼬리로 원문 이름 · 한글 표기를 받아(core/reply.js readNames)
//   이 캐릭터의 사람으로 새로 만든다(이름 표기 저장이 새 사람을 넣는 곳과 같은 'card'). 말투 칸은 비우고 말투 이어 가기는 꺼진 채로 만든다.

import { carries, resolve } from '../core/people.js';
import { fold } from '../core/find.js';

// 사람 화면 글(번역 설정 창 안이라 '번역'은 이름에 넣지 않는다)
export const SPEECH_LABEL = '말투 이어 가기';
export const SPEECH_NOTE = '이 사람 말투 칸이 비어 있으면 지난 번역에서 한 대사 한 줄을 다음 번역에 같이 보내 말투를 이어요. 그 줄은 x 로 지울 수 있어요.';

/** 이 채팅에 적어 둔 대사: 사람 id → { line }. view 는 layers.view() */
export const heardOf = view => {
    const speech = view?.byPlace?.chat?.speech;
    return speech && typeof speech === 'object' ? speech : {};
};

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * 사람 목록에 없던 화자를 사람으로: 같은 이름(원문 표기 · 한글 표기)의 사람이 이미 있으면 두고, 없으면 이 캐릭터의 사람으로 새로 만든다(carry 없음 = 꺼짐).
 * 사용자가 목록에서 뺀 이름은 만들지 않는다(사람으로 저장되면 뺀 이름이 풀려 목록에 다시 나온다).
 * 만들지 못하면(캐릭터가 없는 채팅 등) 건너뛴다.
 */
function addSpeakers(layers, fresh) {
    for (const { src, ko } of fresh ?? []) {
        const { people, ignore } = layers.view();
        if (ignore.has(fold(src)) || ignore.has(fold(ko))) continue;
        if (resolve(people, src) || resolve(people, ko)) continue;
        try { layers.savePerson({ id: newId(), names: [src], ko, gender: '', style: '', to: [] }, 'card'); } catch (error) { console.warn('[번역] 새 사람을 만들지 못했어요', src, error); }
    }
}

/**
 * 번역이 끝난 뒤: 사람 목록에 없던 화자를 사람으로 만들고(꺼진 채로), 켠 사람마다 이번 답의 마지막 대사를 이 채팅에 덮어쓴다.
 * 번역하는 사이 꺼졌거나 말투 칸을 적은 사람은 적지 않는다(지금 사람 목록으로 다시 본다).
 * @param {object} layers store/layers.js createLayers 의 것
 * @param {{ lines?: { id: string, line: string }[], fresh?: { src: string, ko: string }[] }} speech job/engine.js run 의 report.speech
 * @returns {number} 대사를 적은 사람 수
 */
export function saveHeard(layers, { lines = [], fresh = [] } = {}) {
    addSpeakers(layers, fresh);
    const people = layers.view().people;
    const rows = lines.map(one => [one.id, one.line]).filter(([id, line]) => line && carries(people.find(p => p.id === id)));
    if (!rows.length) return 0;
    layers.edit('chat', data => {
        const speech = data.speech && typeof data.speech === 'object' ? data.speech : {};
        for (const [id, line] of rows) speech[id] = { line };
        data.speech = speech;
    });
    return rows.length;
}

/** 그 사람의 적어 둔 대사를 지운다(사람 화면의 x) */
export function dropHeard(layers, id) {
    if (!heardOf(layers.view())[id]) return;
    layers.edit('chat', data => { if (data.speech) delete data.speech[id]; });
}
