# 번역 설정 판 (ui/panel)

1. **모습**: `common.css` 는 승인된 시안의 스타일을 클래스 이름 그대로 옮긴 것이다. 뿌리 `class="btr-plan phone fix"`(틀 frame.js · 번역 칸 inline.js 가 만든다) 아래에서만 걸린다. 화면은 시안의 마크업 · 클래스(`.group .line .card .rule .sel .picks .fold .two .kids .gh .bdg .go .input .sec .person .term …`)를 그대로 쓰고, 자기만의 배치는 자기 css 에 `.btr-plan` 을 앞에 붙여 적는다. common.css 는 변환으로 만든 파일이라 손으로 고치지 않는다. 선 그림은 `text.js` 의 `SV('down')`, 줄 아이콘은 `IC('plug')`.
2. **화면 등록**: 화면 파일은 불릴 때 `registerScreen(id, { title, icon, summary, render })`(`screens.js`, 꼴은 그 파일 맨 위 주석)를 부른다. `render(box, api)` 는 box 에 내용만 그리고(PC 오른쪽 칸의 제목 `.rt`, 휴대폰의 머리는 틀이 그린다) 정리 함수를 돌려준다. 값을 고치면 `api.layers` 로 저장하고 `api.refresh()`. 펼침과 고르기는 `motion.js` 의 `foldHtml · selHtml · picksHtml · wire`, 쓰는 곳 셋은 `api.where(box, value, onPick)`.
3. **파일 경계**: 틀과 첫 화면 · 연결 · 번역 프롬프트 · breeze 번역 칸 = frame.* · common.css · screens.js · motion.js · text.js · open.* · open-data.js · home.js · connection.js · prompts.* · inline.*. 보기 · 내 규칙 · 그 밖의 설정 = settings.* · more.*. 용어집 · 채우기 · 사람 = terms.* · fill.js · person.*. 상태창 번역 · 다시 번역 = status.* · redo.*. 서로의 파일은 고치지 않는다.

4. **shadow root**: 떠 있는 판은 `#btr-panel-host` 의 shadow root 안에 그려진다(open.js `panelRoot`). 판 안 요소는 `document.querySelector` 로 안 보이고, 포커스는 `root.getRootNode().activeElement` 로 읽는다. 문서 쪽 css 는 판에 닿지 않는다(테마 변수만 이어받는다): 판에 필요한 모습은 판 css 에.

하지 않는 것: 마우스 올리기(hover)에만 기대는 표시, 지어낸 이름(화면 글은 시안 글 그대로), 줄 아래 '모든 채팅' 같은 설명, 설정 판에 일을 시키는 버튼, 뺀 기능의 줄.
