// Fixed-size object pool. acquire() returns null when full unless recycle is set (then the oldest is reused).
export function createPool(factory, max, { recycle = false } = {}) {
  const items = Array.from({ length: max }, () => Object.assign(factory(), { alive: false, born: 0 }));
  let clock = 0;
  return {
    items,
    acquire() {
      let o = items.find((i) => !i.alive);
      if (!o) {
        if (!recycle) return null;
        o = items.reduce((a, b) => (a.born < b.born ? a : b));
      }
      o.alive = true;
      o.born = ++clock;
      return o;
    },
    release(o) { o.alive = false; },
    clear() { for (const i of items) i.alive = false; },
    count() { let n = 0; for (const i of items) if (i.alive) n++; return n; },
    forEach(fn) { for (const i of items) if (i.alive) fn(i); },
  };
}
