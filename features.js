// 기능 목록. 기능 하나 = features/<id>.js 파일 하나. 켜진 기능만 불러온다.
// 각 파일은 start(api) 를 내보내고, 새로고침 없이 끌 수 있으면 stop() 도 내보낸다.
// hasOptions: 그 파일이 options(box, api) 를 내보냄(설정 창 줄의 '설정'을 누르면 그 자리에서 펼침).
// group: 분류(채팅, 창 정리, 꾸미기, 속도. 서버 플러그인 화면에서 자리를 찾을 때와 속도 메뉴에 씀. group 이 없으면 목록과 찾기에 안 보임), icon: Font Awesome(fa-solid) 이름, alias: 예전 이름(기능 찾기에서 옛 이름으로도 찾게)
// 설정 창에서 어느 메뉴의 몇 째 줄인지는 아래 PLACES, PARTS 가 정함
// 분류 이름과 아이콘. 설정 창은 이제 안 쓰고, 소개글과 시안을 만드는 patches/perf-check/breeze-*-make.mjs 가 가져다 씀
export const GROUPS = [
    { name: '채팅', icon: 'comments' },
    { name: '창 정리', icon: 'table-columns' },
    { name: '꾸미기', icon: 'palette' },
    { name: '속도', icon: 'bolt' },
];

// 목록에 한 줄로 묶어 보이는 기능들(bundle 이 같은 것): 하나씩 고를 일이 적고 이름이 비슷해 헷갈렸음.
// 묶음 줄을 누르면 그 자리에서 펼쳐져 안의 기능을 하나씩 켜고 끔. 묶음 체크는 안의 것을 전부 같은 쪽으로
export const BUNDLES = {
    '답 정보 보기': { icon: 'circle-info', desc: '답에 쓰인 설정과 받은 글자 수를 보여 줘요' },
    '메시지 버튼 정리': { icon: 'hand-pointer', desc: '메시지 버튼을 숨기거나 모아요', alias: '메시지 버튼' },
    '테마 손보기': { icon: 'brush', desc: '테마가 내 화면에서 깨지는 곳을 고쳐요' },
    '버벅임 줄이기': { icon: 'feather', desc: '긴\u00a0채팅과 긴\u00a0목록이 덜\u00a0끊겨요', alias: '긴 목록 버벅임 줄이기 가볍게' },
    '메시지 고치기 편하게': { icon: 'pen-to-square', desc: '메시지를 더 쉽게 고칠 수 있어요' },
    '빨리 열기': { icon: 'forward-fast', desc: '실리태번과 채팅이 더\u00a0빨리\u00a0열려요', alias: '홈 화면 최근 채팅 빨리 띄우기' },
    '프리셋 지킴이': { icon: 'file-circle-check', desc: '저장할 때마다 사본을 남겨요' },
    '화면 위치 유지': { icon: 'location-dot', desc: '읽던 자리를 지켜요' },
    // 따로 흩어진 줄을 묶음으로. 묶음이 곧 추천 조합: 한 줄로 다 켜고, 펼쳐 하나씩
    '채팅별 기억': { icon: 'clipboard', desc: '채팅마다 쓰던 설정을 기억해요', alias: '채팅마다 기억 이 채팅 기억 메시지별 정규식 유지' },
    '인터페이스 정리': { icon: 'window-restore', desc: '길게 늘어선 창과 목록을 찾기 쉽게 바꿔요', alias: '설정 창 정리 목록 창 정리 확장 창 요술봉 채팅 파일 창 캐릭터 목록 프리셋 폴더 연결 프로필' },
    '월드인포 정리': { icon: 'globe', desc: '월드인포를 폴더와 한 줄로 정리하고, 토큰 수는 주석을 뺀 실제 값으로 보여요' },
    '알림 관리': { icon: 'bell', desc: '답이 다 오면 소리로 알리고 안 볼 알림은 숨겨요' },
    '모양 바꾸기': { icon: 'wand-magic-sparkles', desc: '로딩 화면, 추론 칸, 탭 그림을 바꿔요', alias: '로딩 화면 꾸미기 추론 칸 꾸미기 상태창 흰 바탕 제거 브라우저 탭 그림' },
    'breeze 모양 먼저': { icon: 'layer-group', desc: '테마가 바꿔도 내가 고른 모양으로 보여요' },
};

// 설정 창의 자리: 기능이 실리태번 화면의 어디에 붙는지로 나눔.
//   PLACES = 맨 위 메뉴 일곱(꾸미기와 속도는 '그 밖에'에 뭉뚱그리지 않고 따로 꺼냄. 화면 위에서 아래로, 화면에 자리가 없는 속도와 알림은 그 뒤), parts = 그 메뉴 안의 자리. PARTS 의 ids = 그 자리에 보이는 순서.
//   속도는 group 이 '속도'인 것 전부(따로 안 적음). 어디에도 안 적힌 기능은 '그 밖에' 끝에 붙음
export const PLACES = [
    { key: 'speed', parts: ['speed'] },   // 맨 앞: 속도가 가장 눈에 띄게
    { key: 'top', parts: ['top'] },
    { key: 'mes', parts: ['mes'] },
    { key: 'in', parts: ['in', 'wand'] },
    { key: 'toast', parts: ['toast'] },
    { key: 'deco', parts: ['deco'] },
    { key: 'etc', parts: ['etc'] },
];
export const PARTS = {
    top: { name: '실리태번 화면', icon: 'window-maximize', ids: ['extension_panel', 'chat_file_list', 'prompt_groups', 'chat_memory', 'worldinfo_library', 'character_shelf', 'prompt_save_preset', 'preset_backup', 'wi_real_tokens', 'chat_list_preview'] },
    mes: { name: '메시지', icon: 'comment', ids: ['translator', 'preset_stamp', 'worldinfo_fired', 'regex_used', 'message_pins', 'selection_menu', 'float_mes_buttons', 'swipe_duplicate', 'paragraph_regen', 'triple_tap_edit', 'reasoning_tidy', 'stream_progress', 'preset_look_keep', 'reading_resume', 'reply_jump_start', 'delete_then_edit', 'edit_scroll_hold', 'no_auto_keyboard', 'iframe_dark_fix'] },
    in: { name: '입력창', icon: 'keyboard', ids: ['qr_shelf', 'chat_history', 'preset_folders', 'connection_list'] },
    wand: { name: '요술봉 메뉴', icon: 'wand-magic-sparkles', ids: ['wand_window', 'terminal_log', 'theme_fit', 'postit'] },
    deco: { name: '꾸미기', icon: 'palette', ids: ['loading_screen', 'srv:tab_icon', 'theme_scripts'] },
    etc: { name: '그 밖에', icon: 'ellipsis', ids: ['frontend_sync'] },
    toast: { name: '알림', icon: 'bell', ids: ['done_sound', 'toast_close', 'toast_filter'] },
    speed: { name: '속도', icon: 'gauge-high', ids: [] },
};
// 묶음 제목은 한 자리에만: 두 자리에 나뉜 묶음은 여기 적은 자리에서 제목 없이 낱줄로
export const PART_PLAIN = { deco: ['모양 바꾸기'], toast: ['알림 관리'] };   // 알림 메뉴는 전부 '알림 관리' 묶음이라 같은 제목이 두 번 나와 묶음 제목을 뺌

// 요술봉 앱 서랍의 화면 이름(이름을 바꿀 땐 여기 한 곳만)
export const WAND_WINDOW_NAME = '요술봉 앱 서랍';

export const FEATURES = [
    // 채팅
    { id: 'translator', added: '1.4.0', hasOptions: true, group: '채팅', icon: 'language', name: '번역', desc: '고른 모델로 답을 번역해서 보여\u00a0줘요' },
    { id: 'preset_stamp', added: '1.3.0', hasOptions: true, group: '채팅', bundle: '답 정보 보기', icon: 'stamp', name: '프리셋 스탬프', desc: '이름을 누르면 답에 쓴 모델과 프리셋이 보여요' },
    { id: 'stream_progress', added: '1.3.0', group: '채팅', bundle: '답 정보 보기', icon: 'pen-nib', name: '받는 중 표시', desc: '답이 써지는\u00a0동안 받은 글자\u00a0수가 보여요', alias: '답 받는 중 표시' },
    { id: 'worldinfo_fired', added: '1.2.0', group: '채팅', bundle: '답 정보 보기', icon: 'book-atlas', name: '들어간 월드인포', desc: '그\u00a0답에\u00a0쓰인 월드인포를 볼\u00a0수\u00a0있어요', alias: '답에 들어간 월드인포 표시' },
    { id: 'regex_used', added: '1.7.5', group: '채팅', bundle: '답 정보 보기', icon: 'code', name: '사용된 정규식', desc: '그\u00a0답에\u00a0쓰인 정규식을 볼\u00a0수\u00a0있어요' },
    { id: 'message_pins', hasOptions: true, group: '채팅', bundle: '메시지 버튼 정리', icon: 'eye-slash', name: '버튼 숨기고 꺼내기', desc: '안\u00a0쓰는\u00a0버튼은 숨기고 자주\u00a0쓰는\u00a0버튼은 바로\u00a0보여요', alias: '메시지 버튼 관리' },
    { id: 'selection_menu', hasOptions: true, group: '채팅', bundle: '메시지 버튼 정리', icon: 'i-cursor', name: '드래그 메뉴 합치기', desc: '글을 드래그하면 뜨는 버튼을 하나로 모아요', alias: '글 고를 때 버튼 합치기' },
    { id: 'float_mes_buttons', added: '1.9.0', hasOptions: true, group: '채팅', bundle: '메시지 버튼 정리', icon: 'hand-pointer', name: '플로팅 메시지 버튼', desc: '플로팅\u00a0버튼에서 보고\u00a0있는\u00a0메시지의 버튼을 바로 누를\u00a0수\u00a0있어요', alias: '떠 있는 버튼 메시지 메뉴 긴 답 문단 재생성' },
    { id: 'preset_look_keep', hasOptions: true, group: '채팅', bundle: '채팅별 기억', icon: 'thumbtack', name: '메시지별 정규식 유지', desc: '프리셋을 바꿔도 예전 답 모양이 그대로예요' },
    { id: 'reading_resume', group: '채팅', bundle: '화면 위치 유지', icon: 'bookmark', name: '읽던 자리 기억', desc: '채팅을 다시\u00a0열면 읽던\u00a0곳으로 가요', alias: '읽던 곳에서 이어 보기' },
    { id: 'swipe_duplicate', group: '채팅', bundle: '메시지 고치기 편하게', icon: 'copy', name: '답을 옆 스와이프에 복사', desc: '» 버튼으로 답을 옆 스와이프에 복사할 수 있어요', alias: '스와이프 복사 답 하나 더 만들기' },
    { id: 'paragraph_regen', added: '1.9.0', hasOptions: true, group: '채팅', bundle: '메시지 고치기 편하게', icon: 'rotate', name: '문단 재생성', desc: '마지막 답에서 고른 문단만 다시 써서 새 스와이프로 넣을 수 있어요. 태번 헬퍼가 있어야 쓸 수 있어요', alias: '부분 재생성 일부만 다시 쓰기 골라 다시 쓰기' },
    // 분류(group)가 없어 목록에 줄이 없음: 켜고 끄기는 '채팅 파일 창 정리' 세부 설정의 한 줄에서. 켜짐 저장 · 시작은 다른 기능과 같음(그 창을 꺼도 따로 돎)
    { id: 'chat_reload_guard', added: '1.6.0', icon: 'shield-halved', name: '채팅 날아감 방지', desc: '불러오다 실패해도 채팅이 그대로 남아요' },
    { id: 'delete_then_edit', added: '1.6.0', group: '채팅', bundle: '메시지 고치기 편하게', icon: 'pen', name: '삭제 직후 바로 수정', desc: '지운 직후에도 바로 고칠 수 있어요' },
    { id: 'reply_jump_start', added: '1.6.0', group: '채팅', bundle: '화면 위치 유지', icon: 'arrow-up', name: '답 끝나면 첫 줄로', desc: '새\u00a0답이 다\u00a0오면 그\u00a0답의\u00a0첫\u00a0줄이 보이게 올려\u00a0줘요' },
    { id: 'edit_scroll_hold', added: '1.6.0', group: '채팅', bundle: '메시지 고치기 편하게', icon: 'mobile-screen', name: '고칠 때 화면 고정', desc: '키보드가 올라와도 메시지가 제자리에 있어요' },
    { id: 'no_auto_keyboard', added: '1.6.0', group: '채팅', bundle: '메시지 고치기 편하게', icon: 'keyboard', name: '키보드는 누를 때만', desc: '입력칸을 누를 때만 키보드가 떠요' },
    { id: 'triple_tap_edit', added: '1.7.0', group: '채팅', bundle: '메시지 고치기 편하게', icon: 'arrow-pointer', name: '세 번 눌러 수정', desc: '메시지 글을 세 번 누르면 그 자리에서 고칠 수 있어요' },
    { id: 'qr_shelf', added: '1.5.0', hasOptions: true, group: '채팅', icon: 'book', name: 'QR 책장', desc: 'QR을 책장에 모아 두고 골라 쓸 수 있어요' },
    { id: 'chat_history', added: '1.9.0', group: '채팅', icon: 'list-check', name: '채팅 기록 관리', desc: '메시지를 골라 한꺼번에 숨기고, 옮기고, 지우고, 사이에 새로 넣을 수 있어요', alias: '메시지 관리 메시지 정리 여러 개 지우기 한꺼번에 삭제 숨기기 옮기기 끼워 넣기' },
    { id: 'chat_memory', added: '1.3.0', hasOptions: true, group: '채팅', bundle: '채팅별 기억', icon: 'clock-rotate-left', name: '이 채팅 기억', desc: '채팅을 열면 그 채팅에서 쓰던 프롬프트와 연결로 맞춰 줘요' },
    // 알림
    { id: 'done_sound', hasOptions: true, group: '창 정리', bundle: '알림 관리', icon: 'volume-high', name: '완료 알림음', desc: '답이 다 오면 소리로 알려 줘요', alias: '다 되면 소리 내기' },
    { id: 'toast_close', added: '1.2.2', hasOptions: true, group: '창 정리', bundle: '알림 관리', icon: 'circle-xmark', name: '알림 바로 닫기', desc: '알림에 닫는\u00a0버튼이 생겨요', alias: '알림 닫기 버튼 알림 정리' },
    { id: 'toast_filter', hasOptions: true, group: '창 정리', bundle: '알림 관리', icon: 'bell-slash', name: '안 볼 알림 숨기기', desc: '고른\u00a0알림은 다시 뜨지\u00a0않아요', alias: '알림 숨기기 알림 정리' },
    // 창 정리
    { id: 'extension_panel', added: '1.2.2', hasOptions: true, group: '창 정리', bundle: '인터페이스 정리', icon: 'puzzle-piece', name: '확장 창 정리', desc: '확장\u00a0이름을 목록으로\u00a0보고 하나씩\u00a0열 수 있어요', alias: '확장 설정 찾기 쉽게' },
    { id: 'chat_file_list', added: '1.2.0', hasOptions: true, group: '창 정리', bundle: '인터페이스 정리', icon: 'folder-open', name: '채팅 파일 창 정리', desc: '열지\u00a0않고 내용을\u00a0보고, 여러\u00a0개를 한\u00a0번에\u00a0지울 수 있어요', alias: '채팅 목록 관리' },
    { id: 'prompt_groups', added: '1.3.0', hasOptions: true, group: '창 정리', icon: 'square-caret-down', name: '프롬프트 토글 그룹', desc: '프롬프트\u00a0토글을 접고\u00a0펼치는 그룹으로\u00a0묶을 수 있어요', alias: '프롬프트 그룹' },
    { id: 'preset_folders', added: '1.8.0', hasOptions: true, group: '창 정리', bundle: '인터페이스 정리', icon: 'folder-tree', name: '프리셋 폴더', desc: '프리셋\u00a0목록을 폴더로 정리하고 메모를\u00a0달 수 있어요', alias: '프롬 정리함 프리셋 정리 즐겨찾기 이름 바꾸기 여러 개 지우기 휴지통' },
    { id: 'connection_list', added: '1.8.0', hasOptions: true, group: '창 정리', bundle: '인터페이스 정리', icon: 'plug', name: '연결 프로필 목록', desc: '연결\u00a0프로필을 입력창에서 바꾸고, 바로 복사하거나 지울\u00a0수\u00a0있어요', alias: '연결 프로필 정리 구분선 순서 지우기 입력창 바꾸기' },
    { id: 'preset_backup', added: '1.6.0', hasOptions: true, group: '창 정리', bundle: '프리셋 지킴이', icon: 'box-archive', name: '프리셋 사본 남기기', desc: '프리셋을 잘못 저장해도 저장하기 전으로 되돌릴 수 있어요' },
    { id: 'prompt_save_preset', added: '1.6.0', group: '창 정리', bundle: '프리셋 지킴이', icon: 'floppy-disk', name: '프리셋에 바로 저장', desc: '프롬프트를 저장하면 프리셋\u00a0파일에도 바로\u00a0저장돼요' },
    { id: 'worldinfo_library', added: '1.2.0', group: '창 정리', bundle: '월드인포 정리', icon: 'folder-tree', name: '월드인포 폴더', desc: '월드인포를 폴더로\u00a0나누고 항목을 한\u00a0줄로\u00a0접어요', alias: '월드인포 창 정리' },
    { id: 'wi_real_tokens', group: '창 정리', bundle: '월드인포 정리', icon: 'calculator', name: '월드인포 토큰 수', desc: '항목마다 AI에게 실제로\u00a0가는 토큰\u00a0수가\u00a0보여요', alias: '월드인포 실제 토큰 수 표시' },
    { id: 'wand_window', added: '1.3.0', group: '창 정리', bundle: '인터페이스 정리', icon: 'table-cells', name: WAND_WINDOW_NAME, desc: '요술봉 메뉴를 옮길 수 있는 창으로 띄워요', alias: '마법봉 창 요술봉 메뉴 앱 메뉴 아이폰' },
    { id: 'character_shelf', added: '1.7.0', group: '창 정리', bundle: '인터페이스 정리', icon: 'address-card', name: '캐릭터 목록 창', desc: '캐릭터\u00a0목록을 창\u00a0하나에 정리해서 보여\u00a0줘요', alias: '캐릭터 창 캐릭터 선반 미리보기 서재 핫스왑 즐겨찾기 태그 폴더' },
    { id: 'terminal_log', added: '1.9.0', hasOptions: true, group: '창 정리', icon: 'terminal', name: '터미널 기록', desc: '서버 창과 기록 파일에 찍히는 줄을 실리태번 안에서 볼\u00a0수\u00a0있어요', alias: '로그 콘솔 서버 창 기록 파일 tmux' },
    { id: 'chat_list_preview', group: '창 정리', icon: 'eye', name: '채팅 미리보기에 번역과 정규식 적용', desc: '미리보기에도 채팅 화면과 같은 글이 나와요', alias: '미리보기도 번역으로' },
    // 꾸미기
    { id: 'theme_scripts', hasOptions: true, group: '꾸미기', bundle: '테마 손보기', icon: 'file-code', name: '테마별 스크립트', desc: '테마마다 정해\u00a0둔 스크립트를 그\u00a0테마일\u00a0때만 돌려요' },
    { id: 'theme_fit', hasOptions: true, group: '꾸미기', bundle: '테마 손보기', icon: 'swatchbook', name: '테마 맞추기 (시험판)', desc: '테마와 안\u00a0맞는\u00a0곳을 화면을\u00a0보면서 바로\u00a0고칠 수 있어요' },
    { id: 'loading_screen', hasOptions: true, group: '꾸미기', bundle: '모양 바꾸기', icon: 'hourglass-half', name: '로딩 화면 꾸미기', desc: '처음\u00a0뜨는 화면의 모양을\u00a0고를 수 있어요' },
    { id: 'reasoning_tidy', hasOptions: true, group: '꾸미기', bundle: '모양 바꾸기', icon: 'lightbulb', name: '추론 칸 꾸미기', desc: '추론이\u00a0담긴 칸의\u00a0모양을 고를 수 있어요', alias: '추론 칸 모양' },
    { id: 'iframe_dark_fix', group: '꾸미기', bundle: '모양 바꾸기', icon: 'moon', name: '상태창 흰 바탕 제거', desc: '어두운\u00a0테마에서 상태창이 하얗게 뜨지\u00a0않아요', alias: '상태창 흰 상자 없애기' },
    // 속도
    { id: 'offscreen_frame_pause', added: '1.2.2', group: '속도', bundle: '버벅임 줄이기', icon: 'pause', name: '화면 밖 상태창 멈추기', desc: '움직이는 상태창이 많아도 채팅이 덜 끊겨요', alias: '화면 밖 상태창 움직임 멈추기' },
    { id: 'lazy_render', group: '속도', bundle: '버벅임 줄이기', icon: 'align-left', name: '보이는 메시지만 그리기', desc: '긴 채팅도 스크롤이 덜 끊겨요' },
    { id: 'light_chat_manager', group: '속도', bundle: '버벅임 줄이기', icon: 'file-lines', name: '보이는 채팅 파일만 그리기', desc: '채팅\u00a0파일이 많아도 채팅\u00a0파일\u00a0창이 덜\u00a0끊겨요' },
    { id: 'light_worldinfo', group: '속도', bundle: '버벅임 줄이기', icon: 'map', name: '보이는 월드인포 항목만 그리기', desc: '항목이 많아도 스크롤할\u00a0때 덜\u00a0끊겨요' },
    { id: 'regex_reload_defer', added: '1.6.0', group: '속도', bundle: '버벅임 줄이기', icon: 'arrows-rotate', name: '정규식 칸 닫을 때 한 번에 반영', desc: '켜고 끌 때마다 채팅을 다시 불러오지 않아요' },
    { id: 'prompt_list_lazy', added: '1.2.2', group: '속도', bundle: '버벅임 줄이기', icon: 'list-check', name: '프롬프트 목록 나중에 그리기', desc: '목록\u00a0창을 열\u00a0때\u00a0그려서 채팅이 빨리\u00a0열려요' },
    { id: 'lazy_avatars', group: '속도', bundle: '버벅임 줄이기', icon: 'image', name: '보이는 프로필 사진만 불러오기', desc: '캐릭터\u00a0목록이 길어도 빨리\u00a0떠요' },
    { id: 'fast_recent_chats', group: '속도', bundle: '빨리 열기', icon: 'list-ul', name: '최근 채팅 목록 먼저 띄우기', desc: '홈\u00a0화면에 지난번\u00a0목록을 먼저\u00a0띄워요', alias: '최근 채팅 바로 표시' },
    { id: 'recent_chat_direct_open', group: '속도', bundle: '빨리 열기', icon: 'arrow-up-right-from-square', name: '최근 채팅 바로 열기', desc: '홈\u00a0화면에서 고른\u00a0채팅이 바로\u00a0열려요' },
    { id: 'extension_later', added: '1.9.3', hasOptions: true, group: '속도', bundle: '빨리 열기', icon: 'stopwatch', name: '확장 나중에 켜기', desc: '확장별 로딩 시간을 보여 주고, 원하는 확장을 나중에 켜지게 해서 화면을 더 빨리 띄워요', alias: '확장 로딩 시간 느린 확장 찾기 늦게 켜기 새로고침' },
];

// 서버 플러그인이 하는 기능 중 목록에 줄로 보이는 것. server = 플러그인 쪽 기능 이름들(켜고 끄기는 이 묶음째)
// 서버 쪽은 기능마다 따로 켜고 쉬는 그대로이고, 묶는 건 화면에서만
export const SERVER_FEATURES = [
    { id: 'srv:tab_icon', server: ['tab_icon'], hasOptions: true, group: '꾸미기', bundle: '모양 바꾸기', icon: 'icons', name: '브라우저 탭 그림', desc: '탭에\u00a0보이는 작은\u00a0그림을 바꿀 수 있어요', alias: '브라우저 탭 아이콘 바꾸기' },
    // 아래 세 기능은 분류(group)가 없어 설정 목록 · 찾기에 안 보이고, 서버 플러그인 화면의 'breeze 모양 먼저' 줄을 펼쳐 켜고 끔(index.js SERVER_USES)
    { id: 'srv:own_splash', server: ['own_splash'], added: '1.6.0', icon: 'hourglass-half', name: '로딩 화면', desc: '테마의 로딩 화면이 있어도 고른 화면이 떠요' },
    { id: 'srv:own_extensions', server: ['own_extensions'], added: '1.6.0', icon: 'puzzle-piece', name: '확장 창', desc: '다른 테마가 바꿔도 확장 창 정리대로 보여요' },
    { id: 'srv:own_reasoning', server: ['own_reasoning'], added: '1.6.0', icon: 'brain', name: '추론 모양', desc: '테마의 추론 모양이 있어도 고른 모양으로 보여요' },
    { id: 'srv:first_load', server: ['lazy_load', 'folder_cache', 'settings_once', 'no_local_compression'], group: '속도', bundle: '빨리 열기', icon: 'gauge-high', name: '실리태번을 처음 열 때 로딩 줄이기', desc: '화면을 열\u00a0때 받아\u00a0오는\u00a0양을 줄여요' },
    { id: 'srv:theme_cache', server: ['theme_cache'], added: '1.9.2', group: '속도', bundle: '빨리 열기', icon: 'palette', name: '테마 다시 읽지 않기', desc: '테마가 많아도 바뀐\u00a0테마만 다시\u00a0읽어요' },
    { id: 'srv:character_cache', server: ['character_cache'], added: '1.9.2', group: '속도', bundle: '빨리 열기', icon: 'users', name: '캐릭터 다시 읽지 않기', desc: '캐릭터와 채팅이 그대로면 목록을 다시\u00a0만들지 않아요. 켜고 끄면 config.yaml 의 lazyLoadCharacters 도 같이\u00a0바뀌어요' },
    { id: 'srv:chat_open', server: ['light_chat_open', 'early_message_frames', 'near_message_frames', 'chat_cache'], group: '속도', bundle: '빨리 열기', icon: 'comment-dots', name: '채팅 빨리 열기', desc: '보이는 상태창부터 띄우고 나머지는 나중에\u00a0띄워요' },
    { id: 'srv:light_has', server: ['light_has'], group: '속도', bundle: '버벅임 줄이기', icon: 'paint-roller', name: 'CSS 규칙 가볍게 바꾸기', desc: '화면을 느리게 하는 CSS 규칙을 가볍게 바꿔요' },
    { id: 'srv:paint_first', server: ['paint_first'], group: '속도', bundle: '버벅임 줄이기', icon: 'circle-play', name: '메시지를 먼저 그리기', desc: '확장이\u00a0많아도 새\u00a0메시지가 빨리\u00a0보여요' },
];
