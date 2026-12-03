// Preserve source event semantics: a lifecycle or progress record is not a spoken message.
export function eventPresentation(event) {
  return {
    kind: event.type === 'message' ? 'dialogue' : 'system',
    speaker: event.type === 'lifecycle' ? '' : (event.from || event.memberId || ''),
  };
}

// Keep portrait errors separate from team data and prevent stale completions from repainting it.
export function createPortraitLoader(ensure) {
  let generation = 0;
  let current = null;
  return {
    invalidate() { generation++; current = null; },
    load(teamKey, memberIds, retry = false) {
      const ids = [...new Set(memberIds)].sort();
      const key = JSON.stringify([teamKey, ids]);
      if (current?.key === key) {
        if (current.status === 'pending') return current.promise;
        if (!retry) return Promise.resolve(false);
      }
      const token = ++generation;
      const request = { key, status: 'pending', promise: null };
      current = request;
      request.promise = (async () => {
        try {
          await ensure(ids);
          if (token !== generation) return false;
          request.status = 'loaded';
          return true;
        } catch (error) {
          if (token !== generation) return false;
          request.status = 'failed';
          throw error;
        }
      })();
      return request.promise;
    },
  };
}
