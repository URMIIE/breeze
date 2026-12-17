// 실리태번 이벤트(eventSource)를 여러 개 달고 한 번에 떼는 도우미. 기능마다 [이벤트, 함수] 목록을 따로 짜던 것을 모았다.

/**
 * @param {{ eventSource: any, eventTypes: Record<string, string> }} ctx  SillyTavern.getContext() 또는 api.ctx()
 * @returns {{ on: (name: string, fn: Function) => void, once: (name: string, fn: Function) => void, off: () => void }}
 *   on · once 의 name 은 eventTypes 의 키(예: 'CHAT_CHANGED'). 이 실리태번 버전에 없는 이벤트면 조용히 넘긴다.
 */
export function eventGroup({ eventSource, eventTypes }) {
    const held = [];
    const on = (name, fn) => {
        const type = eventTypes?.[name];
        if (!type) return;
        eventSource.on(type, fn);
        held.push([type, fn]);
    };
    const once = (name, fn) => {
        const type = eventTypes?.[name];
        if (!type) return;
        const wrapped = (...args) => { remove(type, wrapped); fn(...args); };
        on(name, wrapped);
    };
    const remove = (type, fn) => {
        eventSource.removeListener(type, fn);
        const i = held.findIndex(([t, f]) => t === type && f === fn);
        if (i >= 0) held.splice(i, 1);
    };
    const off = () => { for (const [type, fn] of held.splice(0)) eventSource.removeListener(type, fn); };
    return { on, once, off };
}
