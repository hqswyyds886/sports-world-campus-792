import { useState } from "react";
import {
  ChevronRight,
  ChevronLeft,
  Download,
  History,
  CalendarDays,
  Timer,
  Gauge,
  ArrowUpDown,
  Footprints,
} from "lucide-react";
import {
  total,
  pace,
  stamp,
  shift,
  useToday,
  distance,
  download,
  type Run,
} from "./data";
import { Stats } from "./Overview";
import { daily } from "./analysis";

export function RunList({
  rows,
  open,
}: {
  rows: Run[];
  open: (row: Run) => void;
}) {
  const [limit, setLimit] = useState(30);
  if (!rows.length)
    return (
      <div className="empty">
        <Footprints />
        没有符合条件的记录
      </div>
    );
  return (
    <>
      {rows.slice(0, limit).map((r, i) => (
        <button key={i} className="record" onClick={() => open(r)}>
          <span className="shoe">
            <Footprints size={21} />
          </span>
          <span className="name">
            跑步
            <span>
              {r.date
                ? r.date.replaceAll("-", ".") +
                  "  周" +
                  "日一二三四五六"[new Date(r.date).getUTCDay()]
                : "日期未知"}
            </span>
          </span>
          <strong>
            {distance(r)} <small>km</small>
          </strong>
          <span className="time">
            <Timer size={16} />
            {stamp(r.s)}
          </span>
          <span className="pace">
            <Gauge size={16} />
            {pace(r)} <small>/km</small>
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
      {rows.length > limit && (
        <button className="more" onClick={() => setLimit((n) => n + 30)}>
          加载更多
        </button>
      )}
    </>
  );
}

export function Records({
  rows,
  open,
}: {
  rows: Run[];
  open: (r: Run) => void;
}) {
  const [range, setRange] = useState(""),
    [sort, setSort] = useState("日期最新");
  const months = Array.from(
    new Set(rows.map((r) => r.date.slice(0, 7) || "日期未知")),
  );
  const view = rows.filter(
    (r) => !range || (r.date.slice(0, 7) || "日期未知") === range,
  );
  if (sort === "里程最长") view.sort((a, b) => b.m - a.m);
  if (sort === "配速最快") view.sort((a, b) => a.s / a.m - b.s / b.m);
  return (
    <div className="wrap page">
      <div className="sectionhead">
        <h1>
          <History />
          运动记录
        </h1>
        <button
          className="sub"
          disabled={!view.length}
          onClick={() => download(view)}
        >
          <Download size={16} />
          导出 CSV
        </button>
      </div>
      <div className="filters">
        <select
          aria-label="按月筛选"
          value={range}
          onChange={(e) => setRange(e.target.value)}
        >
          <option value="">全部月份</option>
          {months.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <label>
          <ArrowUpDown size={14} />
          <select
            aria-label="排序"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {["日期最新", "里程最长", "配速最快"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <span>
          {view.length} 次 · {distance(total(view))} km
        </span>
      </div>
      <RunList open={open} rows={view} />
    </div>
  );
}

export function Calendar({
  rows,
  open,
}: {
  rows: Run[];
  open: (date: string) => void;
}) {
  const today = useToday();
  const [month, setMonth] = useState((rows[0]?.date || today).slice(0, 7));
  const start = month + "-01",
    first = (new Date(start).getUTCDay() + 6) % 7;
  const end =
    month === "9999-12"
      ? "9999-12-31"
      : shift(shift(start, 32).slice(0, 7) + "-01", -1);
  const view = rows.filter((r) => r.date.startsWith(month)),
    days = new Map(daily(view).map((r) => [r.date, r]));
  return (
    <div className="wrap page calendar">
      <div className="sectionhead">
        <h1>
          <CalendarDays />
          运动日历
        </h1>
        <button className="sub" onClick={() => setMonth(today.slice(0, 7))}>
          本月
        </button>
      </div>
      <div className="monthbar">
        <div>
          <button
            className="icon"
            aria-label="上个月"
            disabled={month === "0000-01"}
            onClick={() => setMonth(shift(start, -1).slice(0, 7))}
          >
            <ChevronLeft />
          </button>
          {month.replace("-", " 年 ")} 月
          <button
            aria-label="下个月"
            disabled={month === "9999-12"}
            className="icon"
            onClick={() => setMonth(shift(end, 1).slice(0, 7))}
          >
            <ChevronRight />
          </button>
        </div>
        <b>{distance(total(view))} km</b>
      </div>
      <div className="calgrid">
        {Array.from("一二三四五六日").map((d) => (
          <span key={d}>{d}</span>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <i key={i} />
        ))}
        {Array.from({ length: Number(end.slice(-2)) }, (_, i) => {
          const d = shift(start, i),
            day = days.get(d);
          return (
            <button
              key={d}
              disabled={!day}
              className={d === today ? "current" : ""}
              onClick={() => open(d)}
            >
              {i + 1}
              {day && (
                <strong>
                  {distance(day)} <small>km</small>
                </strong>
              )}
            </button>
          );
        })}
      </div>
      <Stats rows={view} />
    </div>
  );
}
