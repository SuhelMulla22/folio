"use client";
import { workspaceRequest, originalUrl, browserOnly } from "./transport";
import { StaffSettings } from "./StaffSettings";
import DocumentPreview from "./DocumentPreview";
import Image from "next/image";
import { useState, useEffect, useRef, type FormEvent } from "react";
import {
  Inbox,
  ClipboardCheck,
  CircleCheckBig,
  FileOutput,
  History,
  Building2,
  ChevronDown,
  ChevronsUpDown,
  ChevronRight,
  ChevronLeft,
  CalendarDays,
  Bell,
  PanelLeft,
  Search,
  SlidersHorizontal,
  UploadCloud,
  Download,
  FileText,
  Clock3,
  IndianRupee,
  ArrowUpDown,
  Check,
  Plus,
  LogOut,
  X,
  Trash2,
  ExternalLink,
  BookOpen,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  FileSpreadsheet,
  FileCode2,
  LoaderCircle,
  Settings,
  RefreshCw,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  type Draft,
  validate,
  sameBill,
  needsScanReview,
  scanReviewMessage,
} from "@/lib/gst";
import type { invoices, clients, events } from "@/db/schema";
type Row = typeof invoices.$inferSelect & { filename: string };
type Client = typeof clients.$inferSelect;
type Stat = { status: string; month: string; n: number; value: string };
type Job = { id: number; name: string; state: string; error: string | null };
type View = {
  year: number;
  demo: boolean;
  stats: Stat[];
  total: number;
  jobs: Job[];
  query: string;
  name: string;
  admin: boolean;
  login: boolean;
  list: Client[];
  client?: Client;
  rows: Row[];
  history: (typeof events.$inferSelect)[];
};
const sections = [
  "Invoice inbox",
  "Review queue",
  "Approved",
  "Exports",
  "Audit log",
  "Clients",
  "Help center",
  "Settings",
];
const icons = [
  Inbox,
  ClipboardCheck,
  CircleCheckBig,
  FileOutput,
  History,
  Building2,
  HelpCircle,
  Settings,
];
const rupees = (n: number | null) =>
  n === null
    ? "Missing"
    : "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const date = (s: string) =>
  isNaN(Date.parse(s))
    ? "—"
    : new Date(s).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
const initials = (s: string) =>
  s
    .trim()
    .split(" ")
    .slice(0, 2)
    .map((v) => v[0])
    .join("")
    .toUpperCase();
const fy = (y: number) => `FY ${y}-${String(y + 1).slice(2)}`;
function Logo() {
  return (
    <div className="logo">
      <svg width="34" height="36" viewBox="0 0 34 36" fill="none">
        <path fill="#a99aff" d="M2 10Q2 8 4 7L27 1Q31 0 31 4V10L2 18Z" />
        <path fill="#8769ff" d="M2 20L26 13V22L2 29Z" />
        <path fill="#7050ef" d="M2 30L13 27V33L5 35Q2 36 2 33Z" />
      </svg>
      Folio
    </div>
  );
}
function Status({ s }: { s: string }) {
  return (
    <span className={"badge " + s.split(" ")[0]}>
      <i />
      {s}
    </span>
  );
}
function Spark({
  index,
  rows,
  months,
}: {
  index: number;
  rows: Stat[];
  months: string[];
}) {
  const values = months.map((m) =>
    rows
      .filter((r) => r.month === m)
      .reduce((sum, r) => sum + (index === 3 ? Number(r.value) : r.n), 0),
  );
  const path = values
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${i * 8.85} ${34 - (27 * v) / Math.max(1, ...values)}`,
    )
    .join(" ");
  return (
    <svg className="spark" viewBox="0 0 100 40" aria-hidden>
      <defs>
        <linearGradient id={"g" + index} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".22" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path fill={`url(#g${index})`} d={path + " L97.5 40H0Z"} />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export default function App() {
  const [data, setData] = useState<View>();
  const [scopeId, setScopeId] = useState<number>();
  const [selectedYear, setYear] = useState<number>();
  const year = selectedYear ?? data?.year ?? new Date().getFullYear();
  const [revision, reload] = useState(0);
  const [showPassword, reveal] = useState(false);
  const [loadError, setLoadError] = useState("");
  const submitted = useRef<number[]>([]);
  const [nav, setNav] = useState(0);
  const [menu, setMenu] = useState("");
  const [modal, setModal] = useState("");
  const [collapsed, collapse] = useState(false);
  const [notice, tell] = useState("");
  const [busy, wait] = useState("");
  const [drag, dragging] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [search, query] = useState("");
  const [filter, filterBy] = useState("");
  const [month, byMonth] = useState("");
  const [page, paginate] = useState(0);
  const [sort, order] = useState("");
  const [desc, reverse] = useState(false);
  const [picks, setPicks] = useState<Row[]>([]);
  const selected = picks.map((r) => r.id);
  function select(ids: number[]) {
    const next = new Map(
      [...picks, ...(data?.rows || [])].map((r) => [r.id, r]),
    );
    setPicks(ids.map((id) => next.get(id)).filter((r): r is Row => !!r));
  }
  const [scanChecked, confirmScan] = useState(false);
  const [active, open] = useState<Row>();
  const [draft, edit] = useState<Draft>();
  const [format, choose] = useState("csv");
  const [period, periodSet] = useState("");
  const [failure, failed] = useState("");
  const [unread, mark] = useState(true);
  const dialogOpen = !!(modal || active);
  useEffect(() => {
    if (!dialogOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const controls = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:enabled,select:enabled,input:enabled,a[href],[tabindex="0"]',
        ) ?? [],
      );
    controls()[0]?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = controls(),
        first = all[0],
        last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, [dialogOpen]);
  const client = data?.client;
  const stats = data?.stats ?? [];
  const countStatus = (status: string) =>
    stats.filter((r) => r.status === status).reduce((sum, r) => sum + r.n, 0);
  const reviewCount = countStatus("Needs review");
  const approved = stats.filter((r) => r.status === "Approved");
  const url = (id = client?.id, y = year) =>
    `/api/workspace?client=${id || ""}&year=${y}`;
  const params = new URLSearchParams({
    limit: "10",
    page: String(page),
    tab: nav === 4 ? "audit" : "inbox",
    status: nav === 1 ? "Needs review" : nav === 2 ? "Approved" : filter,
    month,
    search,
    sort,
    direction: desc ? "desc" : "asc",
  });
  if (scopeId) params.set("client", String(scopeId));
  if (selectedYear) params.set("year", String(selectedYear));
  const request = "/api/workspace?" + params;
  function refresh() {
    reload((v) => v + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await workspaceRequest(request, {
          signal: controller.signal,
          cache: "no-store",
        });
        const view: View & { error?: string } = await r.json();
        if (!r.ok) throw Error(view.error || "Unable to load invoices.");
        if (controller.signal.aborted) return;
        if (view.login) {
          setData({ ...view, query: request });
          return;
        }
        if (page > 0 && page * 10 >= view.total) {
          paginate(Math.max(0, Math.ceil(view.total / 10) - 1));
          return;
        }
        setData({ ...view, query: request });
        setLoadError("");
        const waiting = view.jobs.some((j) => j.state !== "failed");
        if (submitted.current.length && !waiting) {
          const n = submitted.current.length;
          const failed = view.jobs.filter((j) =>
            submitted.current.includes(j.id),
          ).length;
          tell(
            failed
              ? failed +
                  (failed === 1
                    ? " upload needs attention."
                    : " uploads need attention.")
              : n + " invoice" + (n === 1 ? "" : "s") + " processed.",
          );
          submitted.current = [];
        }
        if (waiting) timer = setTimeout(load, 1300);
      } catch (e) {
        if (!controller.signal.aborted)
          setLoadError(
            e instanceof Error ? e.message : "Connection interrupted.",
          );
      }
    };
    timer = setTimeout(load, search ? 160 : 0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [request, revision, search, page]);
  const dirty =
    !!active && JSON.stringify(draft) !== JSON.stringify(active.fields);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const signedIn = !!data && !data.login;
  useEffect(() => {
    if (!signedIn) return;
    const update = () => {
      if (document.visibilityState === "visible") reload((v) => v + 1);
    };
    document.addEventListener("visibilitychange", update);
    const interval = setInterval(update, 60000);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
    };
  }, [signedIn]);
  useEffect(() => {
    const sessions = new BroadcastChannel("folio-staff");
    sessions.onmessage = () => location.reload();
    const esc = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        (!dirty || confirm("Discard unsaved invoice changes?"))
      ) {
        setMenu("");
        setModal("");
        open(undefined);
      }
    };
    window.addEventListener("keydown", esc);
    return () => {
      sessions.close();
      window.removeEventListener("keydown", esc);
    };
  }, [dirty]);
  useEffect(() => {
    if (!notice || !data) return;
    const t = setTimeout(() => tell(""), 5500);
    return () => clearTimeout(t);
  }, [notice, data]);
  function reset() {
    query("");
    filterBy("");
    byMonth("");
    select([]);
    order("");
    paginate(0);
  }
  function go(index: number) {
    setNav(index);
    reset();
    setMenu("");
    setModal("");
    open(undefined);
    collapse(false);
  }
  async function run(fn: () => Promise<void>, label = "Saving…") {
    if (busy) return;
    wait(label);
    failed("");
    try {
      await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Request failed";
      tell(msg);
      failed(msg);
    } finally {
      wait("");
    }
  }
  function change(id: number, y = year) {
    run(async () => {
      submitted.current = [];
      setScopeId(id);
      setYear(y);
      refresh();
      go(0);
    }, "Loading workspace…");
  }
  async function send(body: object) {
    const form = body instanceof FormData;
    const res = await workspaceRequest(url(), {
      method: "POST",
      headers: {
        "X-Folio": "1",
        ...(!form ? { "Content-Type": "application/json" } : {}),
      },
      body: form ? body : JSON.stringify(body),
    });
    if (res.status === 401) location.reload();
    if (!res.ok) throw Error((await res.json()).error);
    return res;
  }
  function auth(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const fields = e ? Object.fromEntries(new FormData(e.currentTarget)) : {};
    run(async () => {
      await send(e ? { action: "login", ...fields } : { action: "logout" });
      const sessions = new BroadcastChannel("folio-staff");
      sessions.postMessage("changed");
      sessions.close();
      location.reload();
    });
  }
  function upload(files: FileList | null) {
    if (!files?.length || busy) return;
    const batch = Array.from(files);
    run(async () => {
      const problems = [];
      const accepted: number[] = [];
      for (const [i, f] of batch.entries()) {
        wait(
          `${browserOnly ? "Reading" : "Uploading"} ${i + 1} of ${batch.length} · ${f.name}`,
        );
        try {
          if (f.size > 10485760) throw Error("Over 10 MiB");
          const fd = new FormData();
          fd.append("file", f);
          accepted.push((await (await send(fd)).json()).id);
        } catch (e) {
          problems.push(f.name + ": " + (e as Error).message);
        }
      }
      submitted.current = accepted;
      refresh();
      go(0);
      if (problems.length) {
        failed(problems.join("\n"));
        setModal("Upload issues");
      } else
        tell(
          `${accepted.length} ${browserOnly ? "added. Keep this tab open." : "uploaded. Processing will continue if you leave."}`,
        );
    }, "Processing…");
  }
  function manageJob(id: number, action: "retry" | "discard") {
    if (
      action === "discard" &&
      !confirm("Remove this unreadable file permanently?")
    )
      return;
    run(async () => {
      await send({ action, id });
      if (action === "retry") submitted.current = [id];
      refresh();
    });
  }
  function reviewRow(r: Row) {
    tell("");
    confirmScan(false);
    open(r);
    edit(r.fields);
    setMenu("");
    failed("");
  }
  function save(action: string) {
    if (
      action === "reject" &&
      dirty &&
      !confirm("Discard unsaved edits and reject the invoice?")
    )
      return;
    run(async () => {
      const result = await (
        await send({
          id: active?.id,
          version: active?.version,
          action,
          fields: draft,
          scanChecked,
        })
      ).json();
      refresh();
      open(undefined);
      select([]);
      tell("Invoice saved · " + result.status);
    });
  }
  function exportDialog(type = "csv") {
    choose(type);
    periodSet(
      type === "register"
        ? approved
            .map((r) => r.month)
            .sort()
            .at(-1) || ""
        : month,
    );
    setModal("Export invoices");
    setMenu("");
  }
  const eligible = selected.length
    ? picks
        .filter(
          (r) => r.status === "Approved" && r.fields.date.startsWith(period),
        )
        .map((r) => ({ n: 1, value: r.fields.total ?? 0 }))
    : approved.filter((r) => !period || r.month === period);
  const eligibleCount = eligible.reduce((a, r) => a + r.n, 0);
  const expectedPaise = eligible.reduce(
    (sum, row) => sum + Math.round(Number(row.value) * 100),
    0,
  );
  function download() {
    run(async () => {
      const res = await send({
        action: "export",
        format,
        month: period,
        ids: selected,
        expectedCount: eligibleCount,
        expectedPaise,
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = `${client?.name}-${format}-${period || fy(year)}.${format === "xml" ? "xml" : "csv"}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      setModal("");
      refresh();
      tell("Export downloaded.");
    }, "Exporting…");
  }
  function addClient(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      const c = await (await send({ action: "client", ...fields })).json();
      setScopeId(c.id);
      setYear(year);
      refresh();
      go(0);
      tell("Client created.");
    });
  }
  const pop = (key: string) => setMenu(menu === key ? "" : key);
  const toast = (notice || busy) && (
    <div role="status" className="toast">
      {busy && <LoaderCircle className="loader" />}
      {busy || notice}
    </div>
  );
  if (!data)
    return (
      <div className="login">
        <Logo />
        {loadError || notice ? (
          <button onClick={() => location.reload()}>
            {loadError || notice} · Retry
          </button>
        ) : (
          <LoaderCircle className="loader" />
        )}
      </div>
    );
  if (data.login)
    return (
      <main className="login">
        <div className="signin-copy">
          <Logo />
          <div>
            <small>PURCHASE INVOICES</small>
            <h1>From invoice to ledger.</h1>
            <p>
              Read the original, check GST and approve purchases for each
              client.
            </p>
          </div>
          <div className="login-path">
            <span>
              <FileText />
              Extract
            </span>
            <ChevronRight />
            <span>
              <ClipboardCheck />
              Review
            </span>
            <ChevronRight />
            <span>
              <FileOutput />
              Export
            </span>
          </div>
        </div>
        <form className="panel stack" onSubmit={auth}>
          <Logo />
          <h2>Staff sign in</h2>
          <p>Use the account provided by your firm.</p>
          <label>
            Username
            <input name="id" autoComplete="username" required />
          </label>
          <div>
            <label htmlFor="login-password">Password</label>
            <span className="passbox">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                className="plain"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => reveal(!showPassword)}
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </div>
          {failure && (
            <p role="alert" className="errorCopy">
              {failure}
            </p>
          )}
          <button className="primary" disabled={!!busy}>
            Sign in
            <ArrowRight />
          </button>
        </form>
        {toast}
      </main>
    );
  if (
    (scopeId && client?.id !== scopeId) ||
    (selectedYear && data.year !== selectedYear)
  )
    return (
      <main className="login">
        <div role="status">
          {loadError ? (
            <>
              <p>{loadError}</p>
              <button onClick={() => location.reload()}>Reset workspace</button>
            </>
          ) : (
            "Loading workspace…"
          )}
        </div>
      </main>
    );
  const categories = ["", "Needs review", "Ready", "Approved", "Rejected"];
  const loading = data.query !== request;
  const p = page;
  const shown = loading ? [] : data.rows;
  const visible = data.total;
  const months = Array.from(
    { length: 12 },
    (_, i) =>
      `${year + (i >= 9 ? 1 : 0)}-${String(((i + 3) % 12) + 1).padStart(2, "0")}`,
  );
  const options = months.map((m) => (
    <option key={m} value={m}>
      {new Date(m + "-01").toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })}
    </option>
  ));
  const metrics = [
    {
      label: "Total invoices",
      value: stats.reduce((n, r) => n + r.n, 0),
      icon: FileText,
      list: stats,
      to: 0,
    },
    {
      label: "Approved",
      value: countStatus("Approved"),
      icon: CircleCheckBig,
      list: approved,
      to: 2,
    },
    {
      label: "Needs review",
      value: reviewCount,
      icon: Clock3,
      list: stats.filter((r) => r.status === "Needs review"),
      to: 1,
    },
    {
      label: "Total value",
      value: rupees(
        stats
          .filter((r) => r.status !== "Rejected")
          .reduce((a, r) => a + Number(r.value), 0),
      ),
      icon: IndianRupee,
      list: stats.filter((r) => r.status !== "Rejected"),
      to: 0,
    },
  ];
  const formats = [
    ["csv", "CSV ledger", "Approved invoices for spreadsheets"],
    ["xml", "Tally XML", "Purchase vouchers for TallyPrime"],
    ["register", "Monthly register", "Purchases with tax and value totals"],
  ];
  const locked = active && ["Approved", "Rejected"].includes(active.status);
  const issues =
    draft && active && client
      ? validate(
          draft,
          client.gstin,
          year,
          (sameBill(draft, active.fields) &&
            active.errors.some((e) => e.startsWith("Duplicate"))) ||
            data.rows.some(
              (r) =>
                r.id !== active.id &&
                r.status !== "Rejected" &&
                (r.status === "Approved" || r.id < active.id) &&
                sameBill(r.fields, draft),
            ),
        )
      : [];
  const navButton = (i: number) => {
    const Icon = icons[i];
    return (
      <button
        className={nav === i ? "current" : ""}
        key={i}
        aria-current={nav === i ? "page" : undefined}
        onClick={() => go(i)}
      >
        <Icon />
        {sections[i]}
        {i === 1 && !!reviewCount && <b>{reviewCount}</b>}
      </button>
    );
  };
  return (
    <div
      className={"app " + (collapsed ? "toggle" : "")}
      onClick={() => setMenu("")}
    >
      {collapsed && (
        <div className="mobileShade" onClick={() => collapse(false)} />
      )}
      <aside onClick={(e) => e.stopPropagation()}>
        <Logo />
        <div className="switch">
          <button onClick={() => pop("client")}>
            <span className="company">
              <Building2 />
            </span>
            <strong>{client?.name || "Choose client"}</strong>
            <ChevronsUpDown />
          </button>
          {menu === "client" && (
            <div className="pop">
              {data.list.map((c) => (
                <button key={c.id} onClick={() => change(c.id)}>
                  {c.name}
                  {client?.id === c.id && <Check />}
                </button>
              ))}
              {data.admin && (
                <button
                  onClick={() => {
                    setMenu("");
                    setModal("Add client");
                  }}
                >
                  <Plus />
                  Add client
                </button>
              )}
            </div>
          )}
        </div>
        <nav>
          <small>Workspace</small>
          {[0, 1, 2, 3].map(navButton)}
          <small>Management</small>
          {(browserOnly ? [5, 4] : [5, 4, 7]).map(navButton)}
        </nav>
        <div className="waves">
          <svg viewBox="0 0 240 155" preserveAspectRatio="none">
            {Array.from({ length: 19 }, (_, i) => (
              <path
                key={i}
                d={`M-10 ${20 + i * 5} C90 ${20 + i * 8},120 ${205 - i * 8},250 ${50 + i * 4}`}
                fill="none"
                stroke="#967dff"
                strokeWidth=".65"
                opacity={0.48 - i * 0.016}
              />
            ))}
          </svg>
        </div>
        <div className="bottom">
          {navButton(6)}
          <div className="profile">
            <span>{initials(data.name)}</span>
            <div>
              <strong>{data.name}</strong>
              <p>
                {browserOnly
                  ? "On this device"
                  : data.admin
                    ? "Administrator"
                    : "Staff"}
              </p>
            </div>
            <button
              title={browserOnly ? "Reset browser session" : "Sign out"}
              onClick={() => {
                if (!browserOnly) auth();
                else if (
                  confirm("Clear this tab’s invoices and restore the examples?")
                )
                  location.reload();
              }}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </aside>
      <div className="main">
        <header onClick={(e) => e.stopPropagation()}>
          <button
            className="plain"
            aria-label="Toggle sidebar"
            onClick={() => collapse(!collapsed)}
          >
            <PanelLeft />
          </button>
          <i />
          <span className="crumb">
            Workspace <ChevronRight />
          </span>
          <strong>{sections[nav]}</strong>
          <div className="grow" />
          <div className="fy">
            <CalendarDays />
            <select
              aria-label="Financial year"
              value={year}
              disabled={!client}
              onChange={(e) => client && change(client.id, +e.target.value)}
            >
              {Array.from({ length: 101 }, (_, i) => 2100 - i).map((y) => (
                <option key={y} value={y}>
                  {fy(y)}
                </option>
              ))}
            </select>
            <ChevronDown />
          </div>
          <i />
          <div className="anchor">
            <button
              className="plain bell"
              title="Notifications"
              onClick={() => {
                pop("bell");
                mark(false);
              }}
            >
              <Bell />
              {unread && reviewCount > 0 && <b />}
            </button>
            {menu === "bell" && (
              <div className="pop right">
                <h3>Notifications</h3>
                <button onClick={() => go(1)}>
                  {reviewCount} invoices need review <ChevronRight />
                </button>
                <button onClick={() => go(4)}>
                  View recent activity <History />
                </button>
              </div>
            )}
          </div>
        </header>
        <main>
          <div className="title">
            <div>
              <h1>{sections[nav]}</h1>
              <p>
                {
                  [
                    "Ready: " +
                      countStatus("Ready") +
                      " · Rejected: " +
                      countStatus("Rejected"),
                    "Resolve validation issues before approval.",
                    "Invoices ready for ledger export.",
                    "Download approved purchases for your accounts.",
                    "Field edits and activity for this client and year.",
                    "Select a client to open their invoice inbox.",
                    "A quick guide to your GST workspace.",
                    "Manage passwords and staff access.",
                  ][nav]
                }
              </p>
            </div>
            {client && nav < 3 && (
              <button onClick={() => exportDialog()}>
                <Download />
                Export
                <ChevronDown size={15} />
              </button>
            )}
            {nav === 5 && data.admin && (
              <button
                className="primary"
                onClick={() => setModal("Add client")}
              >
                <Plus />
                Add client
              </button>
            )}
          </div>
          {loadError && (
            <div role="alert" className="panel warning">
              {loadError}
              <button onClick={refresh}>Retry</button>
              <button onClick={() => location.reload()}>Reset workspace</button>
            </div>
          )}
          {browserOnly && (
            <section className="browserNote">
              <div>
                <strong>Browser edition</strong>
                <span>
                  Files stay in this tab. Reloading clears your changes. Export
                  before leaving.
                </span>
              </div>
              <a
                href="https://github.com/SuhelMulla22/folio"
                target="_blank"
                rel="noreferrer"
              >
                Self-host Folio
              </a>
            </section>
          )}
          {data.demo && nav === 0 && (
            <div className="demoNote">
              Sample workspace · Use synthetic documents here.
            </div>
          )}
          {nav === 7 ? (
            <StaffSettings admin={data.admin} clients={data.list} send={send} />
          ) : !client && nav !== 5 && nav !== 6 ? (
            <div className="panel empty">
              <Building2 />
              <h2>
                {data.admin
                  ? "Set up your first client"
                  : "No clients assigned"}
              </h2>
              <p>
                {data.admin
                  ? "Enter the registered name and GSTIN. Each client gets a separate invoice inbox and audit log."
                  : "Your administrator can assign clients in Settings."}
              </p>
              {data.admin ? (
                <button onClick={() => setModal("Add client")}>
                  Add client
                </button>
              ) : null}
            </div>
          ) : (
            <>
              {nav === 0 && (
                <>
                  {data.jobs.length > 0 && (
                    <section className="panel uploads">
                      <h3 aria-live="polite">
                        Uploads · {data.jobs.length} unfinished
                      </h3>
                      <p>
                        {browserOnly
                          ? "Keep the tab open during processing."
                          : "Processing continues in the background."}{" "}
                        Failed files stay here until you retry or remove them.
                      </p>
                      {data.jobs.map((j) => (
                        <div key={j.id} className="uploadStatus">
                          <div>
                            <strong>{j.name}</strong>
                            <p>
                              {j.error ||
                                (j.state === "queued"
                                  ? "Waiting for a worker"
                                  : "Reading invoice…")}
                            </p>
                          </div>
                          {j.state === "failed" ? (
                            <div className="actions">
                              <button
                                disabled={!!busy}
                                onClick={() => manageJob(j.id, "retry")}
                              >
                                <RefreshCw />
                                Retry
                              </button>
                              <button
                                disabled={!!busy}
                                onClick={() => manageJob(j.id, "discard")}
                              >
                                Remove
                              </button>
                            </div>
                          ) : (
                            <LoaderCircle className="loader" />
                          )}
                        </div>
                      ))}
                    </section>
                  )}
                  <section className="metrics">
                    {metrics.map(
                      ({ label, value, icon: Icon, list, to }, i) => (
                        <button
                          className={"metric panel tone" + i}
                          key={label}
                          onClick={() =>
                            i === 3 ? exportDialog("register") : go(to)
                          }
                          title={
                            i === 3
                              ? "All non-rejected invoices · Open monthly register"
                              : label
                          }
                        >
                          <div>
                            <span>
                              <Icon />
                            </span>
                            {label}
                          </div>
                          <div>
                            <strong>{value}</strong>
                            <Spark index={i} rows={list} months={months} />
                          </div>
                        </button>
                      ),
                    )}
                  </section>
                  <section
                    className={"drop " + (drag ? "over" : "")}
                    onDragOver={(e) => {
                      e.preventDefault();
                      dragging(true);
                    }}
                    onDragLeave={() => dragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      dragging(false);
                      upload(e.dataTransfer.files);
                    }}
                  >
                    <Image
                      alt=""
                      src="/tray.svg"
                      width={143}
                      height={105}
                      unoptimized
                    />
                    <div>
                      <h3>Drag and drop invoices here</h3>
                      <p>PDF, JPG or PNG · Up to 10 MiB per file</p>
                    </div>
                    <button
                      className="primary"
                      disabled={!!busy}
                      onClick={() => file.current?.click()}
                    >
                      <UploadCloud />
                      {browserOnly ? "Open invoices" : "Upload invoices"}
                    </button>
                    <input
                      hidden
                      type="file"
                      multiple
                      ref={file}
                      accept="application/pdf,image/jpeg,image/png"
                      onChange={(e) => {
                        upload(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </section>
                </>
              )}
              {nav < 3 && (
                <section className="panel table" aria-busy={loading}>
                  <div className="toolbar">
                    <div className="search">
                      <Search />
                      <input
                        aria-label="Search invoices"
                        placeholder="Search by supplier, GSTIN or invoice no."
                        value={search}
                        onChange={(e) => {
                          query(e.target.value);
                          paginate(0);
                        }}
                      />
                    </div>
                    <div className="grow" />
                    {nav === 0 && (
                      <div className="select">
                        <select
                          aria-label="Status"
                          value={filter}
                          onChange={(e) => {
                            filterBy(e.target.value);
                            paginate(0);
                          }}
                        >
                          {categories.map((s) => (
                            <option key={s} value={s}>
                              {s
                                ? s + " (" + countStatus(s) + ")"
                                : "All statuses"}
                            </option>
                          ))}
                        </select>
                        <ChevronDown />
                      </div>
                    )}
                    <div
                      className="anchor"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        className={month ? "purple" : ""}
                        onClick={() => pop("filters")}
                      >
                        <SlidersHorizontal />
                        {month || "Filters"}
                      </button>
                      {menu === "filters" && (
                        <div className="pop right stack">
                          <label>
                            Invoice month
                            <select
                              value={month}
                              onChange={(e) => {
                                byMonth(e.target.value);
                                paginate(0);
                              }}
                            >
                              <option value="">All months</option>
                              {options}
                            </select>
                          </label>
                          <button
                            onClick={() => {
                              reset();
                              setMenu("");
                            }}
                          >
                            Clear filters
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  {selected.length > 0 && (
                    <div className="bulk">
                      {selected.length} selected{" "}
                      <button onClick={() => exportDialog()}>
                        Export approved
                      </button>
                      <button onClick={() => select([])}>Clear</button>
                    </div>
                  )}
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>
                            <input
                              type="checkbox"
                              aria-label="Select page"
                              checked={
                                !!shown.length &&
                                shown.every((r) => selected.includes(r.id))
                              }
                              onChange={(e) =>
                                select(
                                  e.target.checked
                                    ? [
                                        ...new Set([
                                          ...selected,
                                          ...shown.map((r) => r.id),
                                        ]),
                                      ]
                                    : selected.filter(
                                        (id) => !shown.some((r) => r.id === id),
                                      ),
                                )
                              }
                            />
                          </th>
                          {[
                            ["Supplier", "supplier"],
                            ["Invoice no.", "number"],
                            ["Invoice date", "date"],
                            ["Amount", "total"],
                            ["Status", ""],
                          ].map(([title, key]) => (
                            <th
                              tabIndex={key ? 0 : undefined}
                              aria-sort={
                                key && key === sort
                                  ? desc
                                    ? "descending"
                                    : "ascending"
                                  : undefined
                              }
                              onKeyDown={(e) => {
                                if (
                                  key &&
                                  (e.key === "Enter" || e.key === " ")
                                ) {
                                  e.preventDefault();
                                  e.currentTarget.click();
                                }
                              }}
                              key={title}
                              onClick={() => {
                                if (key) {
                                  reverse(key === sort ? !desc : false);
                                  order(key);
                                  paginate(0);
                                }
                              }}
                            >
                              {title}
                              {key && (
                                <ArrowUpDown
                                  className={key === sort ? "purple" : ""}
                                />
                              )}
                            </th>
                          ))}
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((r) => {
                          const f = r.fields;
                          return (
                            <tr
                              key={r.id}
                              data-invoice={r.id}
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (
                                  e.currentTarget === e.target &&
                                  e.key === "Enter"
                                )
                                  reviewRow(r);
                              }}
                              onClick={() => reviewRow(r)}
                            >
                              <td onClick={(e) => e.stopPropagation()}>
                                <input
                                  aria-label={"Select " + f.number}
                                  type="checkbox"
                                  checked={selected.includes(r.id)}
                                  onChange={(e) =>
                                    select(
                                      e.target.checked
                                        ? [...selected, r.id]
                                        : selected.filter((i) => i !== r.id),
                                    )
                                  }
                                />
                              </td>
                              <td>
                                <div className="supplier">
                                  <span
                                    className={"avatar a" + ((r.id - 1) % 6)}
                                  >
                                    {initials(f.supplier) || "?"}
                                  </span>
                                  <div>
                                    <strong>
                                      {f.supplier || "Unknown supplier"}
                                    </strong>
                                    <p>{f.gstin || "Missing GSTIN"}</p>
                                  </div>
                                </div>
                              </td>
                              <td>{f.number || "—"}</td>
                              <td>{date(f.date)}</td>
                              <td className="amt">{rupees(f.total)}</td>
                              <td>
                                <Status s={r.status} />
                              </td>
                              <td>
                                <button
                                  aria-label={"Open " + f.number}
                                  className="plain"
                                >
                                  <ChevronRight />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {loading && (
                    <p className="empty" role="status">
                      Loading…
                    </p>
                  )}
                  {!loading && !visible && (
                    <div className="empty">
                      No invoices found.{" "}
                      <button onClick={reset}>Clear filters</button>
                    </div>
                  )}
                  <footer>
                    Showing {visible ? p * 10 + 1 : 0}–{p * 10 + shown.length}{" "}
                    of {visible} invoices
                    <div className="grow" />
                    <button
                      aria-label="Previous page"
                      disabled={!p}
                      onClick={() => paginate(p - 1)}
                    >
                      <ChevronLeft />
                    </button>
                    {p + 1}
                    <button
                      aria-label="Next page"
                      disabled={(p + 1) * 10 >= visible}
                      onClick={() => paginate(p + 1)}
                    >
                      <ChevronRight />
                    </button>
                  </footer>
                </section>
              )}
              {nav === 3 &&
                formats.map(([id, label, text], i) => {
                  const Icon = [FileSpreadsheet, FileCode2, BookOpen][i];
                  return (
                    <button
                      key={id}
                      className="panel strip"
                      onClick={() => exportDialog(id)}
                    >
                      <Icon />
                      <div>
                        {label}
                        <p>{text}</p>
                      </div>
                      <ChevronRight />
                    </button>
                  );
                })}
              {nav === 4 && (
                <section className="panel">
                  {data.history.length ? (
                    data.history.map((h) => (
                      <div className="event" key={h.id}>
                        <strong>
                          {h.action} · {h.actor}
                        </strong>
                        <p>
                          {new Date(h.created).toLocaleString("en-IN")} ·{" "}
                          {h.detail}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="empty">No activity yet.</div>
                  )}
                </section>
              )}
              {nav === 5 &&
                data.list.map((c) => (
                  <button
                    key={c.id}
                    className="panel strip"
                    onClick={() => change(c.id)}
                  >
                    <Building2 />
                    <div>
                      {c.name}
                      <p>{c.gstin}</p>
                    </div>
                    <ChevronRight />
                  </button>
                ))}
              {nav === 6 && (
                <section className="panel stack">
                  <h3>1. Choose a client and year</h3>
                  <p>
                    Use the company switcher and April–March financial year
                    selector. Folio checks ordinary domestic GST purchases. Ask
                    a specialist about exceptional tax treatments.
                  </p>
                  <h3>2. Upload documents</h3>
                  <p>
                    Drop one invoice per file.{" "}
                    {browserOnly
                      ? "Keep this tab open until you finish and export your work."
                      : "Once uploaded, files continue processing even if you close this tab."}{" "}
                    Scans use English OCR. For offline extraction, label the
                    fields as in the samples and order item columns as
                    description, quantity, price, GST %, amount. Check extracted
                    values against the source.
                  </p>
                  <h3>3. Check and approve</h3>
                  <p>
                    Open a row. Correct transcription errors, not supplier
                    mistakes. Reject duplicate copies or invalid originals.
                    Ready means the checks passed, not that the invoice is
                    approved. Reopen to correct a reviewed invoice.
                  </p>
                  <h3>4. Export</h3>
                  <p>
                    Choose approved invoices or leave all rows unselected to
                    export the entire year. Tally needs matching supplier and
                    tax ledgers. Use a test company first.
                  </p>
                </section>
              )}
            </>
          )}
        </main>
      </div>
      {modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModal("");
          }}
        >
          <div
            className="dialog panel stack"
            role="dialog"
            aria-modal
            aria-label={modal}
          >
            <div className="heading">
              <h2>{modal}</h2>
              <button
                className="plain"
                onClick={() => setModal("")}
                aria-label="Close"
              >
                <X />
              </button>
            </div>
            {modal === "Upload issues" ? (
              <p style={{ whiteSpace: "pre-line" }}>{failure}</p>
            ) : modal === "Add client" ? (
              <form onSubmit={addClient} className="stack">
                <label>
                  Registered name
                  <input name="name" maxLength={80} required />
                </label>
                <label>
                  Client GSTIN
                  <input name="gstin" maxLength={15} minLength={15} required />
                </label>
                <button className="primary" disabled={!!busy}>
                  Create client
                </button>
              </form>
            ) : (
              <>
                <label>
                  Format
                  <select
                    aria-label="Format"
                    value={format}
                    onChange={(e) => {
                      choose(e.target.value);
                      if (e.target.value === "register" && !period)
                        periodSet(approved[0]?.month || months[0]);
                    }}
                  >
                    {formats.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Period
                  <select
                    aria-label="Period"
                    value={period}
                    onChange={(e) => periodSet(e.target.value)}
                  >
                    {format !== "register" && (
                      <option value="">Full financial year</option>
                    )}
                    {options}
                  </select>
                </label>
                <div className="summary">
                  {eligibleCount} approved{" "}
                  {selected.length ? "from selection" : "invoices"} ·{" "}
                  {rupees(expectedPaise / 100)}
                </div>
                <p>
                  {format === "xml"
                    ? "Set up the supplier, Purchase, Input CGST, Input SGST, Input IGST and Round Off ledgers before import."
                    : "Only approved purchases are included. Search and status filters do not limit the export."}
                </p>
                <button
                  className="primary"
                  disabled={!eligibleCount || !!busy}
                  onClick={download}
                >
                  <Download />
                  Download {format === "xml" ? "XML" : "CSV"}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {active && draft && (
        <div className="overlay">
          <div
            className="panel reviewer"
            role="dialog"
            aria-modal
            aria-label="Invoice review"
          >
            <div className="heading">
              <h2>{active.fields.number || "Invoice review"}</h2>
              <Status s={active.status} />
              <button
                className="plain"
                onClick={() => {
                  if (!dirty || confirm("Discard unsaved invoice changes?"))
                    open(undefined);
                }}
                aria-label="Close review"
              >
                <X />
              </button>
            </div>
            <div className="split">
              <section className="document">
                <a
                  title="Download original"
                  href={originalUrl(url() + "&doc=" + active.id)}
                  download={browserOnly ? active.filename : undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  {active.method} <ExternalLink />
                </a>
                <DocumentPreview url={url() + "&doc=" + active.id} />
              </section>
              <section className="details stack">
                <p className="sourceName">Original · {active.filename}</p>
                {!locked && needsScanReview(active.method) && (
                  <div className="scanCheck">
                    <p>{scanReviewMessage}</p>
                    <label>
                      <input
                        type="checkbox"
                        checked={scanChecked}
                        onChange={(e) => confirmScan(e.target.checked)}
                      />
                      I checked the scan against the original
                    </label>
                  </div>
                )}
                {issues.length ? (
                  <div className="errors">
                    <strong>
                      <AlertCircle /> {issues.length} validation{" "}
                      {issues.length === 1 ? "issue" : "issues"}
                    </strong>
                    {issues.map((v, i) => (
                      <p key={i}>{v}</p>
                    ))}
                  </div>
                ) : (
                  <div className="ok">
                    <CheckCircle2 /> GST and arithmetic checks passed
                  </div>
                )}
                <p>
                  {locked
                    ? "Saved decision. Reopen to make changes."
                    : "Check the original before approval. Correct transcription mistakes only. Reject incorrect originals."}
                </p>
                <fieldset disabled={locked || !!busy}>
                  <div className="fields">
                    {(
                      Object.entries({
                        supplier: "Supplier",
                        gstin: "Supplier GSTIN",
                        buyer: "Buyer GSTIN",
                        number: "Invoice number",
                        date: "Invoice date",
                        pos: "Place of supply (code)",
                        taxable: "Taxable value",
                        cgst: "CGST",
                        sgst: "SGST",
                        igst: "IGST",
                        round: "Round-off",
                        total: "Invoice total",
                      }) as [Exclude<keyof Draft, "lines">, string][]
                    ).map(([k, v]) => (
                      <label key={k}>
                        {v}
                        <input
                          type={
                            k === "date"
                              ? "date"
                              : typeof draft[k] !== "string"
                                ? "number"
                                : "text"
                          }
                          step="any"
                          defaultValue={draft[k] ?? ""}
                          onChange={(e) =>
                            edit({
                              ...draft,
                              [k]:
                                typeof draft[k] !== "string"
                                  ? e.target.value === ""
                                    ? null
                                    : Number(e.target.value)
                                  : ["buyer", "gstin"].includes(k)
                                    ? e.target.value.toUpperCase()
                                    : e.target.value,
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <h3>Line items</h3>
                  {draft.lines.map((line, i) => (
                    <div className="line" key={i + "-" + draft.lines.length}>
                      {(
                        [
                          "description",
                          "qty",
                          "price",
                          "rate",
                          "amount",
                        ] as const
                      ).map((k, j) => (
                        <label key={k}>
                          {
                            ["Description", "Qty", "Price", "GST %", "Amount"][
                              j
                            ]
                          }
                          <input
                            type={j ? "number" : "text"}
                            step="any"
                            defaultValue={line[k] ?? ""}
                            onChange={(e) =>
                              edit({
                                ...draft,
                                lines: draft.lines.map((l, n) =>
                                  n === i
                                    ? {
                                        ...l,
                                        [k]: j
                                          ? e.target.value === ""
                                            ? null
                                            : Number(e.target.value)
                                          : e.target.value,
                                      }
                                    : l,
                                ),
                              })
                            }
                          />
                        </label>
                      ))}
                      {!locked && (
                        <button
                          title="Remove line"
                          className="plain"
                          onClick={() =>
                            edit({
                              ...draft,
                              lines: draft.lines.filter((_, n) => i !== n),
                            })
                          }
                        >
                          <Trash2 />
                        </button>
                      )}
                    </div>
                  ))}
                  {!locked && (
                    <button
                      onClick={() =>
                        edit({
                          ...draft,
                          lines: [
                            ...draft.lines,
                            {
                              description: "",
                              qty: null,
                              price: null,
                              rate: null,
                              amount: null,
                            },
                          ],
                        })
                      }
                    >
                      <Plus />
                      Add line
                    </button>
                  )}
                </fieldset>
              </section>
            </div>
            <footer>
              {locked ? (
                <button onClick={() => save("reopen")}>Reopen invoice</button>
              ) : (
                <>
                  <button className="danger" onClick={() => save("reject")}>
                    Reject
                  </button>
                  <div className="grow" />
                  <button onClick={() => save("save")}>Save changes</button>
                  <button
                    className="primary"
                    disabled={
                      !!issues.length ||
                      !!busy ||
                      (needsScanReview(active.method) && !scanChecked)
                    }
                    onClick={() => save("approve")}
                  >
                    <Check />
                    Approve
                  </button>
                </>
              )}
            </footer>
          </div>
        </div>
      )}
      {toast}
    </div>
  );
}
