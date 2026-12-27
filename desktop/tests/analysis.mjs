import assert from "node:assert/strict";
import cases from "./merge-cases.json" with { type: "json" };
import { review, daily, chart, nearest } from "../src/analysis.ts";

for (const { name, old, added, matched, undated, within } of cases) {
  const report = review(old, added);
  assert.deepEqual(
    [report.matched.length, report.undated, report.within],
    [matched, undated, within],
    name,
  );
}
const run = (date, m = 1000, s = 300) => ({ date, m, s });
assert.equal(
  daily(Array.from({ length: 100 }, () => run("2024-02-29", 10.1, 3)))[0].m,
  1010,
);
const days = daily([
  run("2024-03-09"),
  run(""),
  run("2024-02-29"),
  run("2024-02-28"),
  run("2024-02-29", 3000, 1200),
]);
assert.deepEqual(
  days.map((d) => d.m),
  [1000, 4000, 1000],
);
const { points } = chart(days, 1);
assert.deepEqual(
  points.map((p) => p.x),
  [0, 10, 100],
);
assert.equal(nearest(points, 54), 1);
assert.equal(nearest(points, 56), 2);
assert.equal(chart(days.slice(1, 2), 0).points[0].x, 50);
const many = Array.from({ length: 50000 }, (_, i) =>
  run(
    new Date(i * 86400000).toISOString().slice(0, 10),
    i === 31234 ? 12000 : 1000,
  ),
);
const large = chart(many, 0);
assert.equal(large.points.length, 50000);
assert.ok(large.path.length < 50000);
assert.ok(large.path.includes(`${large.points[31234].x} 0`));
assert.equal(nearest(large.points, large.points[32123].x), 32123);
console.log("Shared merge cases and trend checks passed");
