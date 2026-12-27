import Papa from "papaparse";
import { review, kilometres, type Review } from "./analysis";
export { total } from "./analysis";
import { useState, useEffect } from "react";

export type Run = { date: string; m: number; s: number };
export type Goal = { from: string; to: string; km: number };
export type Journal = { demo: boolean; rows: Run[]; goal: Goal };
export const pad = (n: number) => String(n).padStart(2, "0");
const localDay = () =>
  new Date(Date.now() + 28800000).toISOString().slice(0, 10);
const today = localDay();
export function useToday() {
  const [day, setDay] = useState(localDay);
  useEffect(() => {
    let timer: number;
    function refresh() {
      clearTimeout(timer);
      setDay(localDay());
      timer = window.setTimeout(
        refresh,
        86400000 - ((Date.now() + 28800000) % 86400000),
      );
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return day;
}
export function shift(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const stamp = (s: number) =>
  `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
export const pace = (r: Run) => {
  const n = Math.round((1000 * r.s) / r.m);
  return r.m ? `${Math.floor(n / 60)}′${pad(n % 60)}″` : "--";
};
export const distance = (r: Run) => kilometres(r.m);
export const byDate = (a: Run, b: Run) => b.date.localeCompare(a.date);
export const sample: Journal = {
  demo: true,
  goal: { from: shift(today, -90), to: shift(today, 29), km: 100 },
  rows: [
    [0, 5320, 1680],
    [2, 8100, 2674],
    [4, 3840, 1238],
    [7, 6210, 2047],
    [9, 5020, 1570],
    [12, 7230, 2567],
    [14, 3510, 1212],
    [16, 4900, 1654],
    [19, 7620, 2520],
    [22, 4160, 1360],
    [25, 5300, 1810],
    [28, 3210, 1143],
    [39, 5400, 1770],
    [51, 4310, 1610],
  ].map(([d, m, s]) => ({ date: shift(today, -d), m, s })),
};
type Bridge = {
  core: {
    invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
  };
};
const bridge = (window as Window & { __TAURI__?: Bridge }).__TAURI__?.core;
const key = "stride.journal.1";
export const desktop = !!bridge;
export async function load(): Promise<Journal> {
  const raw = bridge
    ? await bridge.invoke<string | null>("load_journal")
    : localStorage.getItem(key);
  if (raw === null) return sample;
  const { demo, goal, rows }: Journal = JSON.parse(raw);
  if (
    typeof demo !== "boolean" ||
    !Array.isArray(rows) ||
    !goal ||
    !validDate(goal.from) ||
    !validDate(goal.to) ||
    goal.from > goal.to ||
    !Number.isFinite(goal.km) ||
    goal.km < 0.1 ||
    goal.km > 9999
  )
    throw Error("本地数据损坏");
  checkRows(rows);
  return {
    demo,
    goal: { from: goal.from, to: goal.to, km: goal.km },
    rows: rows.map(({ date, m, s }) => ({ date, m, s })).sort(byDate),
  };
}
export async function save(next: Journal) {
  const snapshot = JSON.stringify(next);
  if (bridge) await bridge.invoke("save_journal", { snapshot });
  else localStorage.setItem(key, snapshot);
}
function validDate(s: string) {
  return (
    typeof s === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
function num(v: unknown) {
  return typeof v === "number" ||
    (typeof v === "string" &&
      /^[+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim()))
    ? Number(v)
    : NaN;
}
function measurement(
  record: Record<string, unknown>,
  i: number,
  keys: string[],
  label: "里程" | "时长",
) {
  let chosen: number | undefined;
  for (const key of keys) {
    const raw = record[key];
    if (raw == null || (typeof raw === "string" && !raw.trim())) continue;
    const value = num(raw);
    if (
      !Number.isFinite(value) ||
      value < 0 ||
      (label === "时长" &&
        (!Number.isSafeInteger(value) ||
          (typeof raw === "string" && !/^\+?\d+$/.test(raw.trim()))))
    )
      throw Error(`第 ${i + 1} 条记录的${label}字段 ${key} 无效`);
    if (value === 0) continue;
    if (chosen !== undefined && value !== chosen)
      throw Error(
        `第 ${i + 1} 条记录的${label}字段 ${keys.join(" 与 ")} 不一致`,
      );
    chosen = value;
  }
  return chosen;
}
function row(x: Record<string, unknown>, i: number): Run {
  const fail = () => {
    throw Error(`第 ${i + 1} 条记录的日期、里程或时长无效`);
  };
  if (!x || typeof x !== "object") return fail();
  const m = num(x.m),
    s = num(x.s);
  if (typeof x.s === "string" && !/^\+?\d+$/.test(x.s.trim())) return fail();
  if (x.date != null && typeof x.date !== "string") return fail();
  if (!Number.isFinite(m) || !(m > 0) || !Number.isSafeInteger(s) || s <= 0)
    return fail();
  let date = String(x.date ?? "").trim();
  if (
    x.startTime != null &&
    (typeof x.startTime !== "string" || x.startTime.trim())
  ) {
    if (typeof x.startTime === "string" && !/^\+?\d+$/.test(x.startTime.trim()))
      return fail();
    const t = num(x.startTime);
    if (
      !Number.isInteger(t) ||
      t < 0 ||
      t > 9999999999999 ||
      (t > 9999999999 && t < 100000000000)
    )
      return fail();
    if (t) {
      const derived = new Date((t < 1e10 ? t * 1000 : t) + 28800000)
        .toISOString()
        .slice(0, 10);
      if (date && date !== derived)
        throw Error(
          `第 ${i + 1} 条记录的日期 date 与 startTime（UTC+08:00）不一致`,
        );
      date = derived;
    }
  }
  if (date && !validDate(date)) return fail();
  return { m, s, date };
}
function portable(input: string): Run[] {
  if (/^(?:\[|\{|null\s*$)/.test(input.trimStart())) {
    let x;
    try {
      x = JSON.parse(input);
    } catch {
      throw Error("JSON 格式错误");
    }
    if (x && "error" in x) {
      if (x.error !== 10000) throw Error("无法读取失败响应");
      x = x.data;
    }
    if (x && typeof x === "object" && "recordList" in x) x = x.recordList;
    if (x === null) return [];
    if (!Array.isArray(x)) throw Error("JSON 中没有找到跑步记录列表");
    return x.map((v, i) => {
      if (!v || typeof v !== "object" || Array.isArray(v))
        throw Error(`第 ${i + 1} 条记录不是对象`);
      return row(
        {
          m: measurement(v, i, ["totalDis", "distance"], "里程"),
          s: measurement(v, i, ["totalTime", "costTime"], "时长"),
          date: v?.date,
          startTime: v?.startTime,
        },
        i,
      );
    });
  }
  const { data, errors } = Papa.parse<string[]>(input, {
    delimiter: ",",
    skipEmptyLines: true,
  });
  if (errors.length) throw Error("CSV 格式错误");
  const headers = data.shift()?.map((h) => h.trim()) ?? [];
  const d = headers.indexOf("date"),
    m = headers.indexOf("distance_m"),
    s = headers.indexOf("duration_s");
  if (
    m < 0 ||
    s < 0 ||
    [d, m, s].some((k) => k >= 0 && headers.lastIndexOf(headers[k]) !== k)
  )
    throw Error("请检查 CSV 列名 date、distance_m 和 duration_s");
  return data.map((v, i) => {
    if (v.length !== headers.length)
      throw Error(`第 ${i + 1} 条记录的列数无效`);
    return row({ date: v[d], m: v[m], s: v[s] }, i);
  });
}
export async function fromFile(file: File, previous: Run[]) {
  if (file.size > 16 * 1024 * 1024) throw Error("文件超过 16 MiB");
  const input = new TextDecoder("utf-8", { fatal: true }).decode(
    await file.arrayBuffer(),
  );
  const report = bridge
    ? await bridge.invoke<Review>("import_runs", {
        input,
        previous: previous.map((r) => [r.date, r.m, r.s]),
      })
    : review(previous, portable(input));
  if (!report.rows.length) throw Error("文件中没有可导入的跑步记录");
  checkRows(report.rows);
  return report;
}
function checkRows(rows: Run[]) {
  if (rows.length > 50000) throw Error("最多导入 50000 条记录");
  let seconds = 0;
  for (const { date, m, s } of rows) {
    seconds += s;
    const pace = Math.round((s * 1000) / m);
    if (
      (date !== "" && !validDate(date)) ||
      !Number.isFinite(m) ||
      m <= 0 ||
      !Number.isSafeInteger(s) ||
      s <= 0 ||
      !Number.isSafeInteger(seconds) ||
      !Number.isSafeInteger(pace) ||
      pace < 1
    )
      throw Error("日期、时长或里程超出范围");
  }
}
export function download(rows: Run[]) {
  const data = [
    "date,distance_m,duration_s",
    ...rows.map((r) => `${r.date},${r.m},${r.s}`),
  ].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\ufeff", data], { type: "text/csv;charset=utf-8" }),
  );
  link.download = `运动世界-${localDay()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
