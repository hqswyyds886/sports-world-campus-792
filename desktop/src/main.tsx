import { useState, useEffect, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  CalendarDays,
  Database,
  History,
  LayoutDashboard,
  Upload,
  Settings2,
  X,
  ChevronRight,
  FileUp,
  Trash2,
  Download,
  Check,
  Footprints,
  Flag,
} from "lucide-react";
import { Overview, Stats } from "./Overview";
import { ImportReview } from "./ImportReview";
import type { Review } from "./analysis";
import { RunList, Records, Calendar } from "./Records";
import {
  sample,
  load,
  save,
  distance,
  desktop,
  download,
  fromFile,
  type Journal,
  type Run,
} from "./data";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700-italic.css";
import "./style.css";
import "./mobile.css";

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="modal">
        <div className="sectionhead">
          <h2>{title}</h2>
          <button aria-label="关闭" className="icon" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

const nav = ["运动总览", "运动记录", "运动日历"];
const icons = [LayoutDashboard, History, CalendarDays];
const titles = {
  import: "导入运动记录",
  settings: "本地数据",
  goal: "编辑学期目标",
  detail: "跑步详情",
  clear: "清空运动记录",
  day: "当日记录",
};
type Dialog = keyof typeof titles;

function App({ initial }: { initial: Journal }) {
  const [journal, setJournal] = useState(initial),
    [page, setPage] = useState(0),
    [modal, show] = useState<Dialog | null>(null);
  const [selected, select] = useState<Run[]>([]),
    [pending, setPending] = useState<Review | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, tell] = useState("");
  const { demo, rows, goal } = journal;
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const id = setTimeout(() => tell(""), 3000);
    return () => clearTimeout(id);
  }, [notice]);
  function close() {
    setPending(null);
    setError("");
    show(null);
    setDrag(false);
  }
  const detail = (row: Run) => {
    select([row]);
    show("detail");
  };
  const openDay = (day: string) => {
    const list = rows.filter((r) => r.date === day);
    select(list);
    show(list.length > 1 ? "day" : "detail");
  };
  async function commit(next: Journal, message: string) {
    setBusy(true);
    setError("");
    try {
      await save(next);
      setJournal(next);
      close();
      tell(message);
      if (next.rows !== rows) setPage(0);
    } catch {
      setError("本地存储不可用或已满，原数据未改变。");
    } finally {
      setBusy(false);
    }
  }
  async function preview(input?: File) {
    if (!input || busy) return;
    setError("");
    setBusy(true);
    try {
      setPending(await fromFile(input, demo ? [] : rows));
    } catch (e) {
      setError(
        typeof e === "string"
          ? e
          : e instanceof Error
            ? e.message
            : "无法读取文件",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header>
        <div className="wrap top">
          <button className="brand" onClick={() => setPage(0)}>
            <svg width="42" height="35" viewBox="0 0 42 35" fill="currentColor">
              <path d="M2 26L19 4H33L25 14H20L11 26ZM11 31L27 11H40L24 31H16L27 18H25L15 31Z" />
            </svg>
            <b>运动世界</b>
          </button>
          <nav>
            {nav.map((t, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={t}
                  onClick={() => setPage(i)}
                  aria-current={page === i ? "page" : undefined}
                >
                  <Icon size={17} />
                  {t}
                </button>
              );
            })}
          </nav>
          <div className="actions">
            <button className="source" onClick={() => show("settings")}>
              <span />
              {demo ? "演示数据" : "本地数据"}
            </button>
            <button
              className="icon"
              title="数据管理"
              aria-label="数据管理"
              onClick={() => show("settings")}
            >
              <Settings2 size={19} />
            </button>
            <button
              className="primary"
              aria-label="导入数据"
              onClick={() => show("import")}
            >
              <Upload size={16} />
              导入<span>数据</span>
            </button>
          </div>
        </div>
      </header>
      <main key={page}>
        {page === 0 ? (
          <>
            <Overview
              key={rows.length + String(demo)}
              goal={goal}
              rows={rows}
              open={openDay}
              edit={() => show("goal")}
            />
            <section className="wrap recent">
              <div className="sectionhead">
                <h2>
                  <History />
                  最近运动
                </h2>
                <button className="link" onClick={() => setPage(1)}>
                  查看全部
                  <ChevronRight size={15} />
                </button>
              </div>
              <RunList rows={rows.slice(0, 3)} open={detail} />
            </section>
          </>
        ) : page === 1 ? (
          <Records rows={rows} open={detail} />
        ) : (
          <Calendar rows={rows} open={openDay} />
        )}
      </main>
      {notice && (
        <aside role="status">
          <Check size={17} />
          {notice}
        </aside>
      )}
      {modal && (
        <Modal
          close={() => {
            if (!busy) close();
          }}
          title={titles[modal]}
        >
          {modal === "import" &&
            (!pending ? (
              <>
                <input
                  hidden
                  type="file"
                  accept=".csv,.json"
                  ref={file}
                  onChange={(e) => {
                    void preview(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  disabled={busy}
                  className={"drop " + (drag ? "grabbing" : "")}
                  onClick={() => file.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    void preview(e.dataTransfer.files[0]);
                  }}
                >
                  <FileUp size={36} />
                  <b>{busy ? "正在读取…" : "选择文件或拖放至此"}</b>
                  <span>CSV 或 JSON · 最大 16 MiB</span>
                </button>
                <button className="link" onClick={() => download(sample.rows)}>
                  <Download size={15} />
                  下载 CSV 样例
                </button>
              </>
            ) : (
              <ImportReview
                report={pending}
                journal={journal}
                busy={busy}
                reset={() => {
                  setPending(null);
                  setError("");
                }}
                confirm={(imported) =>
                  void commit(
                    { ...journal, demo: false, rows: imported },
                    `已保存 ${imported.length} 条跑步记录`,
                  )
                }
              />
            ))}
          {modal === "goal" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const from = String(form.get("from")),
                  to = String(form.get("to")),
                  km = Number(form.get("km"));
                if (from > to) {
                  setError("结束日期不能早于开始日期");
                  return;
                }
                void commit(
                  { ...journal, goal: { from, to, km } },
                  "学期目标已更新",
                );
              }}
            >
              <label>
                目标里程 (km)
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="9999"
                  required
                  name="km"
                  defaultValue={goal.km}
                />
              </label>
              <label>
                开始日期
                <input
                  type="date"
                  name="from"
                  max="9999-12-31"
                  required
                  defaultValue={goal.from}
                />
              </label>
              <label>
                结束日期
                <input
                  type="date"
                  name="to"
                  max="9999-12-31"
                  required
                  defaultValue={goal.to}
                />
              </label>
              <div className="buttons">
                <button className="primary" disabled={busy}>
                  <Flag size={16} />
                  保存目标
                </button>
              </div>
            </form>
          )}
          {modal === "settings" && (
            <>
              <p>
                <Database size={17} />{" "}
                {demo ? "演示记录" : desktop ? "本机 SQLite" : "当前浏览器"} ·{" "}
                {rows.length} 条
              </p>
              <button
                className="setting"
                disabled={!rows.length}
                onClick={() => download(rows)}
              >
                <Download size={17} />
                导出全部 CSV
              </button>
              {rows.length ? (
                <button className="setting red" onClick={() => show("clear")}>
                  <Trash2 size={17} />
                  {demo ? "移除演示数据" : "清空跑步记录"}
                </button>
              ) : (
                <button
                  className="setting"
                  onClick={() => commit({ ...sample, goal }, "已加载演示记录")}
                >
                  <Footprints size={18} />
                  加载演示数据
                </button>
              )}
            </>
          )}
          {modal === "clear" && (
            <>
              <p>
                将移除全部 {rows.length} 条记录，保留学期目标。此操作无法撤销。
              </p>
              <div className="buttons">
                <button className="sub" onClick={close}>
                  取消
                </button>
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() =>
                    commit(
                      { ...journal, demo: false, rows: [] },
                      "跑步记录已清空",
                    )
                  }
                >
                  确认清空
                </button>
              </div>
            </>
          )}
          {modal === "detail" && (
            <>
              <p>
                <CalendarDays size={17} />
                {selected[0].date || "日期未知"}
              </p>
              <div className="km">
                {distance(selected[0])}
                <small>km</small>
              </div>
              <Stats rows={selected} />
                <p>原始里程 {selected[0].m} 米</p>
              <button className="link" onClick={() => download(selected)}>
                <Download size={16} />
                导出这次运动
              </button>
            </>
          )}
          {modal === "day" && <RunList rows={selected} open={detail} />}
          {error && (
            <p className="red" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
load()
  .then((initial) => root.render(<App initial={initial} />))
  .catch(() =>
    root.render(
      <div className="empty">
        本地数据损坏或无法读取，未覆盖原记录。请检查存储权限或备份。
      </div>,
    ),
  );
