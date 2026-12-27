import { useMemo, useState } from "react";
import {
  Check,
  FileUp,
  Copy,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { byDate, distance, stamp, total, type Journal, type Run } from "./data";
import type { Review } from "./analysis";

export function ImportReview({
  report,
  journal,
  busy,
  reset,
  confirm,
}: {
  report: Review;
  journal: Journal;
  busy: boolean;
  reset: () => void;
  confirm: (rows: Run[]) => void;
}) {
  const { rows, matched, undated, within } = report;
  const [replace, setReplace] = useState(false);
  const [omissions, setOmissions] = useState(() => new Set(matched));
  const [offset, setOffset] = useState(0);
  const batch = useMemo(() => total(rows), [rows]);
  const previous = useMemo(() => total(journal.rows), [journal.rows]);
  const omittedSeconds = useMemo(() => {
    let seconds = 0;
    for (const i of omissions) seconds += rows[i].s;
    return seconds;
  }, [omissions, rows]);
  const merge = !replace && !journal.demo;
  const count = merge
    ? journal.rows.length + rows.length - omissions.size
    : rows.length;
  const error =
    count > 50000
      ? "合并后超出 50000 条上限"
      : merge && !Number.isSafeInteger(previous.s + (batch.s - omittedSeconds))
        ? "合并后总时长超出范围"
        : "";
  function apply() {
    const imported = merge
      ? journal.rows.concat(rows.filter((_, i) => !omissions.has(i)))
      : rows.slice();
    confirm(imported.sort(byDate));
  }
  const pageSize = 5;
  const skipped = merge ? omissions.size : 0;
  return (
    <div className="review">
      <div className="importcount">
        <strong>{distance(batch)} km</strong> · {rows.length} 次跑步
      </div>
      {journal.demo ? (
        <p>导入后，演示记录会被替换。</p>
      ) : (
        !!journal.rows.length && (
          <div className="segments">
            <button aria-pressed={!replace} onClick={() => setReplace(false)}>
              合并
            </button>
            <button aria-pressed={replace} onClick={() => setReplace(true)}>
              替换
            </button>
          </div>
        )
      )}
      {replace && (
        <p className="red">
          将替换现有的 {journal.rows.length} 条记录，无法撤销。
        </p>
      )}
      {!!undated && (
        <p>
          <CalendarOff size={16} />
          {undated} 条缺少日期，保留但不计入日历和目标。
        </p>
      )}
      {!!within && (
        <p>
          <Copy size={16} />
          文件内有 {within} 条相同记录，按原次数保留。
        </p>
      )}
      {!replace && !!matched.length && (
        <>
          <p>与本地日期、距离和时长均相同的 {matched.length} 条，默认跳过。</p>
          <div className="reviewhead">
            <b>保留为独立记录</b>
            <button
              className="link"
              onClick={() =>
                setOmissions(new Set(omissions.size ? [] : matched))
              }
            >
              {omissions.size ? "全部保留" : "全部跳过"}
            </button>
          </div>
          {matched.slice(offset, offset + pageSize).map((i) => {
            const r = rows[i];
            return (
              <label key={i} className="candidate">
                <input
                  type="checkbox"
                  aria-label={`保留第 ${i + 1} 条`}
                  checked={!omissions.has(i)}
                  onChange={() => {
                    const next = new Set(omissions);
                    if (next.has(i)) next.delete(i);
                    else next.add(i);
                    setOmissions(next);
                  }}
                />
                <span>{r.date}</span>
                <span>{r.m} m</span>
                <span>{stamp(r.s)}</span>
              </label>
            );
          })}
          {matched.length > pageSize && (
            <div className="reviewpages">
              <button
                className="icon"
                title="上一页"
                disabled={!offset}
                onClick={() => setOffset(offset - pageSize)}
              >
                <ChevronLeft size={16} />
              </button>
              {offset / pageSize + 1} / {Math.ceil(matched.length / pageSize)}
              <button
                className="icon"
                title="下一页"
                disabled={offset + pageSize >= matched.length}
                onClick={() => setOffset(offset + pageSize)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
      <p className="outcome" aria-live="polite">
        跳过 {skipped} 条 · 导入后共 {count} 条
      </p>
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      <div className="buttons">
        <button className="sub" disabled={busy} onClick={reset}>
          <FileUp size={15} />
          重新选择
        </button>
        <button className="primary" disabled={busy || !!error} onClick={apply}>
          <Check size={16} />
          确认导入
        </button>
      </div>
    </div>
  );
}
