// MCP Apps can request a display mode. The host owns the resulting frame width.
// Never report a fabricated size or retry a refused request on every polling tick.
export function createDisplayRequest(bridge) {
  let attempt;
  return function requestPreferredDisplay() {
    if (attempt) return attempt;
    attempt = (async () => {
      const context = bridge.getHostContext?.();
      const mode = context?.displayMode ?? null;
      if (mode === 'fullscreen') return {status:'already-fullscreen',mode,note:''};
      if (!context?.availableDisplayModes?.includes('fullscreen') || typeof bridge.requestDisplayMode !== 'function') {
        return {status:'unsupported',mode,note:'面板宽度由宿主决定；当前宿主未提供展开能力。'};
      }
      try {
        const result = await bridge.requestDisplayMode({mode:'fullscreen'}, {timeout:4000});
        return result?.mode === 'fullscreen'
          ? {status:'requested',mode:'fullscreen',note:''}
          : {status:'declined',mode:result?.mode ?? mode,note:'宿主保留了当前展示方式，面板宽度由宿主布局控制。'};
      } catch {
        return {status:'error',mode,note:'无法向宿主请求展开，已保留当前视图；面板宽度由宿主布局控制。'};
      }
    })();
    return attempt;
  };
}
