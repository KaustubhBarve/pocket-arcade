// localStorage wrapper. Every access is guarded: if storage is blocked the games still run (design 4).
export function createStorage(ls = globalThis.localStorage) {
  const get = (k, d) => { try { const v = ls.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const set = (k, v) => { try { ls.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  return {
    getBest: (id) => get(`pa:best:${id}`, null),
    // order 'high' keeps the larger score, 'low' the smaller (e.g. fastest time)
    submitScore(id, score, order = 'high') {
      const best = get(`pa:best:${id}`, null);
      if (best == null || (order === 'high' ? score > best : score < best)) { set(`pa:best:${id}`, score); return true; }
      return false;
    },
    getProgress: (id) => get(`pa:progress:${id}`, {}),
    setProgress: (id, p) => set(`pa:progress:${id}`, p),
    get: (k, d) => get(`pa:${k}`, d),
    set: (k, v) => set(`pa:${k}`, v),
  };
}
