import { useState, useMemo } from "react";
import { daily, chart, nearest, kilometres } from "./analysis";
import {
  Activity,
  CalendarDays,
  ChevronDown,
  Clock3,
  Flag,
  Footprints,
  Gauge,
  PencilLine,
  TrendingUp,
} from "lucide-react";
import {
  distance,
  pace,
  stamp,
  total,
  shift,
  useToday,
  type Goal,
  type Run,
} from "./data";

export function Stats({ rows }: { rows: Run[] }) {
  const sum = total(rows);
  return (
    <div className="stats">
      <div>
        <span>
          <Footprints />
          跑步次数
        </span>
        <strong>
          {rows.length}
          <small> 次</small>
        </strong>
      </div>
      <div>
        <span>
          <Clock3 />
          运动时长
        </span>
        <strong>{stamp(sum.s)}</strong>
      </div>
      <div>
        <span>
          <Gauge />
          平均配速
        </span>
        <strong>
          {pace(sum)}
          <small> /km</small>
        </strong>
      </div>
    </div>
  );
}

function Trend({ rows, open }: { rows: Run[]; open: (date: string) => void }) {
  const metrics = ["里程", "配速", "时长"];
  const [metric, setMetric] = useState(0),
    [active, setActive] = useState(-1);
  const days = useMemo(() => daily(rows), [rows]);
  const { points, path, low, step, ticks } = useMemo(
    () => chart(days, metric),
    [days, metric],
  );
  const fmt = (n: number) =>
    metric === 1
      ? `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`
      : String(n);
  const selected =
    active >= 0 && active < days.length ? active : days.length - 1;
  const dense = points.length >= 45;
  const visible = dense
    ? Array.from(new Set([...ticks, selected]))
    : points.map((_, i) => i);
  const longRange =
    days.length &&
    Date.parse(days[days.length - 1].date) - Date.parse(days[0].date) >
      365 * 86400000;
  const crossYear =
    days.length &&
    days[0].date.slice(0, 4) !== days[days.length - 1].date.slice(0, 4);
  return (
    <section className="trend">
      <div className="sectionhead">
        <h2>
          <TrendingUp />
          运动趋势
        </h2>
        <div className="segments">
          {metrics.map((m, i) => (
            <button
              key={m}
              aria-pressed={i === metric}
              onClick={() => setMetric(i)}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      {days.length ? (
        <div className="graph">
          <span className="unit">
            {["公里", "分钟 / 公里", "分钟"][metric]}
          </span>
          <div
            className="plot"
            onPointerLeave={() => setActive(-1)}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setActive(
                nearest(points, (100 * (e.clientX - r.left)) / r.width),
              );
            }}
            onClick={(e) => {
              if ((e.target as Element).closest("button")) return;
              const r = e.currentTarget.getBoundingClientRect();
              open(
                days[nearest(points, (100 * (e.clientX - r.left)) / r.width)]
                  .date,
              );
            }}
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="gridline"
                style={{ bottom: `${25 * i}%` }}
              >
                <span>{fmt(low + step * i)}</span>
              </div>
            ))}
            <svg
              className="curve"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="#ff622f" stopOpacity=".38" />
                  <stop offset="1" stopColor="#ff622f" stopOpacity=".01" />
                </linearGradient>
              </defs>
              {days.length > 1 && (
                <>
                  <path d={path + " L100 100 L0 100 Z"} fill="url(#area)" />
                  <path
                    d={path}
                    stroke="var(--orange)"
                    strokeWidth="3"
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                  />
                </>
              )}
            </svg>
            {visible.map((i) => {
              const { x, y } = points[i];
              const on = selected === i,
                day = days[i];
              return (
                <div
                  key={dense && on ? "cursor" : day.date}
                  style={{ left: x + "%" }}
                  className="point"
                >
                  {on && <i style={{ top: y + "%" }} />}
                  {(!dense || on) && (
                    <button
                      style={{ top: y + "%" }}
                      className={on ? "dot on" : "dot"}
                      onClick={() => open(day.date)}
                      onFocus={() => setActive(i)}
                      onBlur={() => setActive(-1)}
                      onKeyDown={(e) => {
                        if (
                          !dense ||
                          !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                            e.key,
                          )
                        )
                          return;
                        e.preventDefault();
                        const next =
                          e.key === "Home"
                            ? 0
                            : e.key === "End"
                              ? days.length - 1
                              : i + (e.key === "ArrowLeft" ? -1 : 1);
                        setActive(Math.max(0, Math.min(days.length - 1, next)));
                      }}
                      aria-label={day.date + "，" + distance(day) + " 公里"}
                    />
                  )}
                  {ticks.includes(i) && (
                    <span>
                      {(longRange
                        ? day.date.slice(2, 7)
                        : day.date.slice(5)
                      ).replace("-", "/")}
                    </span>
                  )}
                  {on && (
                    <b
                      className={x > 80 ? "righttip" : x < 20 ? "lefttip" : ""}
                      style={{ top: "5px" }}
                    >
                      <small>
                        {crossYear
                          ? day.date
                          : day.date.slice(5).replace("-", "/")}
                      </small>
                      {metric === 0
                        ? distance(day) + " km"
                        : metric === 1
                          ? pace(day)
                          : stamp(day.s)}
                    </b>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="empty">
          <Activity />
          暂无带日期的跑步记录
        </div>
      )}
    </section>
  );
}

function Target({
  goal,
  rows,
  edit,
}: {
  goal: Goal;
  rows: Run[];
  edit: () => void;
}) {
  const done = total(
    rows.filter((a) => a.date >= goal.from && a.date <= goal.to),
  ).m;
  // The goal editor uses 0.1 km increments. Round only the goal, never the runs.
  const target = Math.round(goal.km * 1000);
  const left = Math.max(0, target - done);
  const percent =
    left === 0 ? 100 : Math.min(99, Math.floor((done * 100) / target));
  const remaining =
    left < 1
      ? "不足 1 米"
      : left < 1000
        ? `${Math.ceil(left)} 米`
        : `${kilometres(left)} km`;
  return (
    <section className="goal">
      <div className="sectionhead">
        <h2>
          <Flag />
          学期目标
        </h2>
        <button
          className="icon"
          title="编辑学期目标"
          aria-label="编辑学期目标"
          onClick={edit}
        >
          <PencilLine size={17} />
        </button>
      </div>
      <div className="goalbody">
        <div className="ring">
          <svg viewBox="0 0 160 160" fill="none" strokeWidth="10">
            <circle cx="80" cy="80" r="72" stroke="#2c303a" />
            <circle
              className="progress"
              cx="80"
              cy="80"
              r="72"
              stroke="var(--orange)"
              pathLength="100"
              strokeDasharray={`${percent} 100`}
              strokeLinecap={percent ? "round" : "butt"}
              transform="rotate(-90 80 80)"
            />
            <circle
              cx="80"
              cy="80"
              r="59"
              stroke="#55565d"
              strokeWidth="4"
              pathLength="100"
              strokeDasharray=".26 1.74"
            />
          </svg>
          <div>
            <strong>
              {percent}
              <i>%</i>
            </strong>
            <span>完成进度</span>
          </div>
        </div>
        <div className="goalinfo">
          <span>已跑 / 目标</span>
          <div>
            <strong>
              {left > 0 && left <= 5
                ? (Math.floor(done) / 1000).toFixed(3)
                : kilometres(done)}
            </strong>{" "}
            / {goal.km} km
          </div>
          <span>
            {left > 0 ? (
              <>
                还差 <em>{remaining}</em>
              </>
            ) : (
              "已完成学期目标"
            )}
          </span>
        </div>
      </div>
      <div className="dates">
        <CalendarDays size={15} />
        {goal.from.replaceAll("-", ".")} 至 {goal.to.replaceAll("-", ".")}
      </div>
    </section>
  );
}

export function Overview({
  rows,
  goal,
  edit,
  open,
}: {
  rows: Run[];
  goal: Goal;
  edit: () => void;
  open: (date: string) => void;
}) {
  const [period, setPeriod] = useState("全部时间");
  const today = useToday();
  const view = useMemo(() => {
    const from = shift(today, period === "近 7 天" ? -6 : -29);
    return period === "本学期"
      ? rows.filter((a) => a.date >= goal.from && a.date <= goal.to)
      : period === "全部时间"
        ? rows
        : rows.filter((a) => a.date >= from && a.date <= today);
  }, [period, rows, goal, today]);
  const km = distance(total(view));
  return (
    <>
      <div className="hero">
        <div className="wrap hero-in">
          <div className="heading">
            <h1>累计跑步里程</h1>
            <label className="select">
              <select
                value={period}
                aria-label="统计范围"
                onChange={(e) => setPeriod(e.target.value)}
              >
                {["全部时间", "本学期", "近 30 天", "近 7 天"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
          </div>
          <div className={"km" + (km.length > 6 ? " compact" : "")} key={km}>
            {km}
            <small>km</small>
          </div>
          <Stats rows={view} />
        </div>
      </div>
      <div className="wrap insights">
        <Trend key={period} rows={view} open={open} />
        <Target goal={goal} rows={rows} edit={edit} />
      </div>
    </>
  );
}
