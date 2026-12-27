import type { Run } from "./data";

export type Review = {
  rows: Run[];
  matched: number[];
  undated: number;
  within: number;
};

// Indices refer to the unsorted input, including repeated entries in the same file.
export function review(previous: Run[], rows: Run[]): Review {
  const id = (a: Run) => `${a.date}/${a.m}/${a.s}`;
  const counts = new Map<string, number>();
  for (const run of previous) {
    if (run.date) counts.set(id(run), (counts.get(id(run)) ?? 0) + 1);
  }
  const seen = new Set<string>(),
    matched: number[] = [];
  let undated = 0;
  rows.forEach((r, i) => {
    const key = id(r),
      n = counts.get(key) ?? 0;
    seen.add(key);
    if (!r.date) undated++;
    else if (n) {
      matched.push(i);
      counts.set(key, n - 1);
    }
  });
  return { rows, matched, undated, within: rows.length - seen.size };
}

// Round only for display, directly in tens of metres (0.01 km).
export const kilometres = (metres: number) =>
  (Math.round(metres / 10) / 100).toFixed(2);

class Totals {
  m = 0;
  s = 0;
  correction = 0;
  add(row: Run) {
    // Neumaier summation, matching run-history's monthly and total reports.
    const sum = this.m + row.m;
    this.correction +=
      this.m >= row.m ? this.m - sum + row.m : row.m - sum + this.m;
    this.m = sum;
    this.s += row.s;
  }
  result(date = ""): Run {
    return { date, m: this.m + this.correction, s: this.s };
  }
}

export function total(rows: Run[]) {
  const acc = new Totals();
  for (const r of rows) acc.add(r);
  return acc.result();
}

export function daily(rows: Run[]) {
  const buckets = new Map<string, Totals>();
  for (const row of rows) {
    if (!row.date) continue;
    let day = buckets.get(row.date);
    if (!day) {
      day = new Totals();
      buckets.set(row.date, day);
    }
    day.add(row);
  }
  return Array.from(buckets, ([date, day]) => day.result(date)).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

type Point = { x: number; y: number };

// Only thin the SVG. Both extrema per time bucket survive, in chronological order.
function envelope(points: Point[]) {
  if (points.length <= 400) return points;
  const result = [points[0]];
  for (let i = 1; i < points.length - 1;) {
    let min = points[i],
      max = points[i];
    const bucket = Math.floor(min.x * 2);
    while (i < points.length - 1 && Math.floor(points[i].x * 2) === bucket) {
      const p = points[i++];
      if (p.y < min.y) min = p;
      if (p.y > max.y) max = p;
    }
    if (min === max) result.push(min);
    else if (min.x < max.x) result.push(min, max);
    else result.push(max, min);
  }
  result.push(points[points.length - 1]);
  return result;
}

export function chart(days: Run[], metric: number) {
  let largest = 0,
    smallest = Infinity;
  const values = days.map((a) => {
    const v =
      metric === 0 ? a.m / 1000 : metric === 1 ? (a.s * 1000) / a.m : a.s / 60;
    largest = Math.max(largest, v);
    smallest = Math.min(smallest, v);
    return v;
  });
  const step =
    metric === 1
      ? Math.max(30, Math.ceil((largest - smallest) / 90) * 30)
      : Math.max(1, Math.ceil(largest / 4));
  const low =
    metric === 1 ? Math.max(0, (Math.ceil(largest / step) - 4) * step) : 0;
  const times = days.map((a) => Date.parse(a.date));
  const span = times[times.length - 1] - times[0];
  const points = values.map((v, i) => ({
    x: span ? ((times[i] - times[0]) * 100) / span : 50,
    y: 100 - (100 * (v - low)) / (4 * step),
  }));
  const path = envelope(points)
    .map(({ x, y }, i, line) => {
      if (!i) return `M${x} ${y}`;
      if (points.length > 400) return `L${x} ${y}`;
      const prev = line[i - 1],
        dx = (x - prev.x) * 0.38;
      return `C${prev.x + dx} ${prev.y} ${x - dx} ${y} ${x} ${y}`;
    })
    .join(" ");
  const ticks: number[] = [];
  points.forEach(({ x }, i) => {
    if (
      !i ||
      i === points.length - 1 ||
      (x <= 83.4 && x - points[ticks[ticks.length - 1]].x >= 16.6)
    )
      ticks.push(i);
  });
  return { points, path, low, step, ticks };
}

export function nearest(points: Point[], x: number) {
  let lo = 0,
    hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].x < x) lo = mid + 1;
    else hi = mid;
  }
  return lo && x - points[lo - 1].x < points[lo].x - x ? lo - 1 : lo;
}
