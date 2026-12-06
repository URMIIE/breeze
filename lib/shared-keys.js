// 기능 사이에 글자로 맞춘 약속을 한 곳에: 한쪽만 바꾸면 다른 쪽이 조용히 못 찾게 되어서 상수로 같이 쓴다.

/** '메시지별 정규식 유지'(preset_look_keep)가 globalThis[Symbol.for(이 이름)] 에 내놓는 도구 이름. 그 기능이 지어 넣는 정규식의 id 로도 쓴다 */
export const PRESET_REGEX_KEEP = 'preset-regex-keep';

/** '답에 들어간 월드인포'(worldinfo_fired)가 메시지 extra 에 적는 열쇠. 월드인포 창(worldinfo_library)의 '방금 발동'이 읽는다 */
export const WI_FIRED_KEY = 'breeze_wi';
