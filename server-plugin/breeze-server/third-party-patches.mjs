// 남의 확장 파일에 끼우는 조각들(client-patches.mjs 의 CLIENT_PATCHES 에 같은 자리로 들어감). 디스크의 파일은 고치지 않고, 보낼 때 메모리에서만 끼운다.

export const THIRD_PARTY_PATCHES = [
    // 프리셋 목록을 만들면서 '내용이 있는 프리셋만' 고르려고 프리셋마다 내용을 읽는 확장이 있음. 프리셋을 쓸 때만 받는 동안에는
    // 그 한 줄이 켤 때 프리셋을 전부 하나씩 받아 오게 만들어(프리셋 125개면 요청 125번) 켜지는 게 몇 초 늦어짐.
    // → 내용을 읽지 않고 그 번호의 칸이 있는지만 봄. 그 줄이 없으면(다른 버전) 아무것도 안 바꿈: 이 조각 때문에 쓸 때만 불러오기 전체가 쉬면 안 됨
    {
        feature: 'lazy_load',
        url: '/scripts/extensions/third-party/prompt-panel/index.js',
        steps: [
            {
                apply(text) {
                    const find = 'filter(n=>openai_settings[openai_setting_names[n]]).map(n=>({id:n,name:n}))';
                    return text.includes(find) ? text.replace(find, () => 'filter(n=>openai_setting_names[n] in openai_settings).map(n=>({id:n,name:n}))') : text;
                },
            },
        ],
    },
    // 메시지 안 화면(상태창)을 그리는 확장은 '채팅 다 열림' 이벤트가 와야 그리기 시작하는데, 그 이벤트는 모든 확장의 '채팅 바뀜' 처리가
    // 차례로 끝난 뒤에야 나와서 메시지가 뜬 뒤 몇 초 동안 상태창 자리에 코드만 보였음. 게다가 화면 밖 상태창까지 한꺼번에 읽어 보이는 것이 더 늦었음.
    // → '채팅 바뀜' 맨 앞에서 맨 아래 메시지 둘의 상태창부터 그리고, 그중 화면 아래쪽 두 화면 높이 안에 있는 것이 뜰 때까지(길어도 1초)
    //   다음 처리를 기다리게 함. 나머지는 원래대로 '채팅 다 열림' 때 그리되 먼저 그린 것은 다시 그리지 않음. 그룹 채팅은 원래대로.
    // 채팅 칸이 이미 맨 위가 아닌 자리로 옮겨져 있으면(읽던 자리로 돌아온 채팅) 보는 곳은 맨 아래가 아니라 그 자리:
    //   그때는 화면에 걸친 메시지를 먼저 그리고 그것이 뜰 때까지만 기다림. 맨 아래로 가는 채팅은 이때 아직 맨 위(0)라 예전과 같음.
    //   먼저 그릴 메시지는 그 확장의 그리기 깊이 설정 안에 든 것만(밖의 것은 '채팅 다 열림' 때 도로 지워져 깜빡임),
    //   아래 조각(가까워질 때 그리기)에는 가까운 메시지로 알려 '채팅 다 열림' 때 지워지지 않게 함
    // 이 파일은 압축돼 있어 버전마다 이름이 바뀌므로 이름은 코드 모양에서 뽑아 씀. 하나라도 못 찾으면 원본 그대로 보냄
    {
        feature: 'early_message_frames',
        url: '/scripts/extensions/third-party/JS-Slash-Runner/dist/index.js',
        steps: [
            {
                apply(text) {
                    const I = '[\\w$]+', q = (x) => x.replace(/\$/g, '\\$');
                    const one = (re) => { const m = [...text.matchAll(re)]; return m.length === 1 ? m[0] : null; };
                    // '채팅 다 열림' 때 전부 새로 그리는 줄: 이벤트 묶음 · 설정 · 그린 목록 · '전부 새로 그리기' 함수 이름
                    const whole = one(new RegExp(`(${I})\\.on\\(\`chatLoaded\`,\\(\\)=>\\{(${I})\\.settings\\.render\\.enabled&&\\((${I})\\.value=(${I})\\(\\2\\.settings\\.render\\.depth,\\2\\.settings\\.render\\.depth_ignore_hidden\\)\\)\\}\\)`, 'g'));
                    if (!whole) return null;
                    const [found, bus, set, list, redrawAll] = whole;
                    // '고른 메시지만 그리기' 함수와 새 표시 만드는 함수
                    const some = one(new RegExp(`function ${q(redrawAll)}\\(${I},${I}\\)\\{return (${I})\\((${I})\\(${I},${I}\\),(${I})\\(\\)\\)\\}`, 'g'));
                    // '이미 그린 것은 두고 빠진 것만 그리기' 함수
                    const keep = new Set([...text.matchAll(new RegExp(`${q(list)}\\.value=(${I})\\(${q(list)}\\.value,${q(set)}\\.settings\\.render\\.depth,`, 'g'))].map(m => m[1]));
                    // 메시지 하나의 매크로 글자를 바꿔 주는 함수(먼저 해 두지 않으면 나중에 메시지를 통째로 다시 써서 먼저 그린 상태창이 지워짐)
                    const macro = one(new RegExp(`function (${I})\\(${I}\\)\\{${I}\\(\\$\\(\`#chat > \\.mes\\[mesid="\\$\\{${I}\\}"\\]\`\\)\\)\\}`, 'g'));
                    // 그 함수를 이름 없이 그 자리에서 바로 부르는 버전도 있음: 안에서 부르는 '메시지 요소 하나의 매크로 바꾸기' 함수 이름을 뽑아 같은 일을 하는 함수를 만들어 씀
                    const inline = macro ? null : one(new RegExp(`function\\((${I})\\)\\{(${I})\\(\\$\\(\`#chat > \\.mes\\[mesid="\\$\\{\\1\\}"\\]\`\\)\\)\\}\\(`, 'g'));
                    if (!some || keep.size !== 1 || (!macro && !inline)) return null;
                    const [, drawSome, pickIds, stamp] = some, keepDrawn = [...keep][0];
                    const macroOne = macro ? macro[1] : `(e=>${inline[2]}($(\`#chat > .mes[mesid="\${e}"]\`)))`;
                    const on = `${set}.settings.render`;
                    const early = `${bus}.makeFirst(\`chat_id_changed\`,async()=>{if(!${on}.enabled||${on}.allow_streaming||SillyTavern.getContext().groupId)return;`
                        + 'let bzChat=document.getElementById(`chat`),bzHeight=bzChat.clientHeight,bzTop=bzChat.getBoundingClientRect().top,bzAll=$(`#chat > .mes[mesid]`).toArray(),'
                        + 'bzSeen=bzChat.scrollTop>0?bzAll.filter(e=>{let t=e.getBoundingClientRect();return t.height>0&&t.bottom>bzTop&&t.top<bzTop+bzHeight}):[],bzPick=[...new Set([...bzSeen,...bzAll.slice(-2)])];'
                        + 'bzPick.forEach(e=>globalThis.__nearMessageFrames?.near.add(e));'
                        + `let bzIds=${pickIds}(${on}.depth,${on}.depth_ignore_hidden),bzNums=bzPick.map(e=>Number(e.getAttribute(\`mesid\`))).filter(e=>bzIds.includes(e));if(bzNums.length===0)return;`
                        + `${set}.settings.macro?.enabled&&bzNums.forEach(${macroOne});`
                        + `let bzKept=${list}.value.filter(e=>e.elements.every(e=>e.isConnected));`
                        + `let bzNew=${drawSome}(_.difference(bzNums,bzKept.map(e=>e.message_id)),${stamp}());if(bzNew.length===0){${list}.value=bzKept;return}${list}.value=_.concat(bzKept,bzNew);`
                        + 'await new Promise(e=>setTimeout(e,0));'
                        + 'let bzEnd=bzTop-bzChat.scrollTop+bzChat.scrollHeight,bzWait=bzNew.flatMap(e=>e.elements).map(e=>e.querySelector(`iframe`)).filter(e=>e&&(bzSeen.length?bzSeen.some(t=>t.contains(e)):bzEnd-e.getBoundingClientRect().top<2*bzHeight));'
                        + 'await Promise.race([Promise.all(bzWait.map(e=>new Promise(t=>e.addEventListener(`load`,t,{once:!0})))),new Promise(e=>setTimeout(e,1e3))])})';
                    const later = `${bus}.on(\`chatLoaded\`,()=>{${on}.enabled&&(${list}.value=${keepDrawn}(${list}.value.filter(e=>e.elements.every(e=>e.isConnected&&e.querySelector(\`iframe\`))),${on}.depth,${on}.depth_ignore_hidden))})`;
                    return text.replace(found, () => `${early},${later}`);
                },
            },
        ],
    },
    // 위 조각으로 보이는 상태창은 먼저 뜨지만, '채팅 다 열림' 때 화면에서 먼 메시지의 상태창까지 한꺼번에 그려서(상태창마다 공용 파일을 읽고 실행)
    // 그동안 화면이 버벅이고 전부 뜨는 때가 몇 초 늦었음.
    // → 그 확장의 '그릴 메시지 번호 고르기' 함수를 감싸, 채팅 칸 위아래 두 화면 안으로 들어온 적 있는 메시지와 맨 아래 둘만 남김.
    //   가까워졌다는 알림(IntersectionObserver)이 오면 '빠진 것만 그리기'를 한 번 실행. 한 번 그린 것은 그대로 둠.
    //   메시지 번호는 지우면 바뀌므로 번호가 아니라 메시지 칸으로 기억. 그룹 채팅과, 그 확장의 코드 접기를 끈 경우(안 그린 칸이 긴 코드로 보임)는 원래대로 전부 그림.
    // 위 조각이 끼워진 글에만 덧붙음(없으면 쉼)
    {
        feature: 'near_message_frames',
        url: '/scripts/extensions/third-party/JS-Slash-Runner/dist/index.js',
        steps: [
            {
                apply(text) {
                    const I = '[\\w$]+';
                    const calc = [...text.matchAll(new RegExp(`function (${I})\\((${I}),(${I})\\)\\{let ${I}=Number\\(\\$\\(\`#chat > \\.mes\`\\)\\.first\\(\\)\\.attr\\(\`mesid\`\\)\\);`, 'g'))];
                    const later = text.match(new RegExp(`(${I})\\.on\\(\`chatLoaded\`,\\(\\)=>\\{(${I}\\.settings\\.render)\\.enabled&&\\((${I})\\.value=(${I})\\(\\3\\.value\\.filter\\(`));
                    const first = text.match(new RegExp(`${I}\\.makeFirst\\(\`chat_id_changed\`,async\\(\\)=>\\{`));
                    if (calc.length !== 1 || !later || !first) return null;
                    const name = calc[0][1], [, , on, list, keepDrawn] = later;
                    const wrapper = `function ${name}(a,b){const all=${name}__all(a,b),g=globalThis.__nearMessageFrames,c=document.getElementById(\`chat\`);if(!g||!c||!g.on()||SillyTavern.getContext().groupId)return all;`
                        + 'const ok=new Set;for(const m of c.querySelectorAll(`:scope > .mes[mesid]`)){if(!g.seen.has(m)){g.seen.add(m);g.io.observe(m)}g.near.has(m)&&ok.add(Number(m.getAttribute(`mesid`)))}'
                        + 'const last=SillyTavern.getContext().chat.length-2;return all.filter(i=>i>=last||ok.has(i))}';
                    const setup = `(globalThis.__nearMessageFrames={seen:new WeakSet,near:new WeakSet,on:()=>${on}.enabled&&${on}.collapse_code_block!==\`none\`,`
                        + `io:new IntersectionObserver(es=>{const g=globalThis.__nearMessageFrames;let hit=!1;for(const e of es)e.isIntersecting&&!g.near.has(e.target)&&(g.near.add(e.target),hit=!0);`
                        + `hit&&g.on()&&(${list}.value=${keepDrawn}(${list}.value,${on}.depth,${on}.depth_ignore_hidden))},{root:document.getElementById(\`chat\`),rootMargin:\`200% 0px\`})}),`;
                    return text
                        .replace(calc[0][0], () => wrapper + calc[0][0].replace(`function ${name}(`, `function ${name}__all(`))
                        .replace(first[0], () => setup + first[0]);
                },
            },
        ],
    },
];
