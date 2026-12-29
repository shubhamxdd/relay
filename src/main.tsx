import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import {
  Server,
  Star,
  History,
  Folder,
  Settings,
  SquareTerminal,
  Search,
  Plus,
  LayoutGrid,
  List,
  Download,
  Upload,
  X,
  ChevronRight,
  Columns2,
  Rows2,
  Activity,
  Radio,
  FileCode2,
  ScrollText,
  Database,
  Cloud,
  Monitor,
  PenLine,
  Trash2,
  ArrowUpRight,
  Check,
  HardDrive,
  PanelLeft,
  Terminal,
  KeyRound,
  MessageSquare,
} from "lucide-react";
import { useHealth, Meters, StatusDot } from "./Health";
import { fingerprint } from "./assistant";
import type { ShellJob } from "./shell";
import { Files } from "./Files";
import { Assistant } from "./AssistantPanel";

import { Console, Pane, send, diagnostics } from "./terminal";
import "./style.css";
import { blank, uid, type Host } from "./host";
const icons = [Server, Database, Cloud, Monitor, HardDrive, SquareTerminal];
const colors = [
  "#6edbbf",
  "#88b7fa",
  "#c1a0ff",
  "#ffb87a",
  "#ed8cae",
  "#d2d879",
];
const defaults = {
  version: 1,
  hosts: [] as Host[],
  snippets: [] as string[],
  logs: [] as string[],
  font: "monospace",
  size: 14,
  light: false,
  list: false,
};
export type Library = typeof defaults;
type Tab = { id: string; panes: Pane[]; focus: string; vertical: boolean };
const pick = (kind: string, data?: string) =>
  invoke<string | null>("pick", { kind, data });
function Editor({
  initial,
  groups,
  commit,
  remove,
}: {
  initial: Host;
  groups: string[];
  commit: (h: Host) => void;
  remove: () => void;
}) {
  const [h, set] = useState(initial);
  function field(
    k: keyof Host,
    label: string,
    placeholder = "",
    required = false,
  ) {
    return (
      <label>
        {label}
        <input
          required={required}
          placeholder={placeholder}
          list={k === "group" ? "groups" : undefined}
          type={k === "port" ? "number" : "text"}
          min={1}
          max={65535}
          value={String(h[k])}
          onChange={(e) => set({ ...h, [k]: e.target.value })}
        />
      </label>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (h.address.trim())
          commit({
            ...h,
            id: h.id || uid(),
            monitor: !!h.monitor && ["agent", "key"].includes(h.auth),
            address: h.address.trim(),
            name: h.name.trim() || h.address.trim(),
          });
      }}
    >
      <h2>{h.id ? "Edit host" : "New host"}</h2>
      <div className="fields">
        {field("name", "Display name", "My server")}
        {field("group", "Group", "Ungrouped")}
        {field("address", "Hostname or SSH alias", "192.168.1.10", true)}
        {field("port", "Port", "SSH default · 22")}
        {field("user", "Username", "SSH default")}
        <label>
          Authentication
          <select
            value={h.auth}
            onChange={(e) => set({ ...h, auth: e.target.value })}
          >
            <option value="auto">OpenSSH defaults</option>
            <option value="password">Password</option>
            <option value="key">Private key</option>
            <option value="agent">Public key / agent</option>
          </select>
        </label>
      </div>
      <datalist id="groups">
        {groups.map((g) => (
          <option key={g}>{g}</option>
        ))}
      </datalist>
      {h.auth === "password" && (
        <p>Enter your password in the terminal when prompted.</p>
      )}
      {h.auth === "key" && (
        <div className="line">
          {field("key", "Private key path", "~/.ssh/id_ed25519", true)}
          <button
            type="button"
            onClick={async () => {
              const key = await pick("key");
              if (key) set({ ...h, key });
            }}
          >
            <KeyRound />
            Browse
          </button>
        </div>
      )}
      {["key", "agent"].includes(h.auth) && (
        <label>
          <input
            type="checkbox"
            checked={!!h.monitor}
            onChange={(e) => set({ ...h, monitor: e.target.checked })}
          />{" "}
          Check CPU, RAM and disk without an open session
          <small>
            While browsing hosts, allow periodic key-based SSH logins. Requires
            a trusted host key.
          </small>
        </label>
      )}
      {field("tags", "Tags", "linux, production")}
      <div className="line choices">
        {icons.map((Icon, i) => (
          <button
            key={i}
            type="button"
            className={i === h.icon ? "selected" : ""}
            onClick={() => set({ ...h, icon: i })}
          >
            <Icon />
          </button>
        ))}
        <span className="grow" />
        {colors.map((color, i) => (
          <button
            key={color}
            type="button"
            style={{ background: color }}
            className="color"
            onClick={() => set({ ...h, color: i })}
          >
            {i === h.color && <Check />}
          </button>
        ))}
      </div>
      <details open={!!initial.jump || !!initial.forward || initial.reconnect}>
        <summary>Connection options</summary>
        <div className="fields">
          {field("jump", "Jump host", "user@bastion:22")}
          {field("forward", "Local port forwarding", "8080:localhost:80")}
        </div>
        <label>
          <input
            type="checkbox"
            checked={h.reconnect}
            onChange={() => set({ ...h, reconnect: !h.reconnect })}
          />{" "}
          Retry temporary network failures up to 3 times
        </label>
      </details>
      <footer>
        {h.id && (
          <button className="danger" type="button" onClick={remove}>
            <Trash2 />
            Delete
          </button>
        )}
        <span className="grow" />
        <button className="primary">Save host</button>
      </footer>
    </form>
  );
}
function App({ initial }: { initial: Library }) {
  const [files, setFiles] = useState<Host>();
  const [job, setJob] = useState<ShellJob>();
  const [assistant, toggleAssistant] = useState(false);
  const [splitSearch, filterSplit] = useState("");
  const [db, set] = useState(initial),
    [page, view] = useState("All hosts"),
    [query, search] = useState(""),
    [tabs, setTabs] = useState<Tab[]>([]),
    [active, select] = useState(""),
    [modal, show] = useState(""),
    [edit, draft] = useState<Host>(blank),
    [error, warn] = useState(""),
    [collapsed, collapse] = useState(false),
    [running, track] = useState<string[]>([]),
    [cmd, command] = useState("");
  const [shells, setShells] = useState<string[]>([]);
  const find = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document
      .querySelector(".strip .current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  const tab = tabs.find((t) => t.id === active);
  const reading = useHealth(db.hosts, !tab);
  const groups = Array.from(
    new Set(db.hosts.map((h) => h.group).filter(Boolean)),
  ).sort();
  const hosts = db.hosts
    .filter(
      (h) =>
        page === "All hosts" ||
        (page === "Favorites"
          ? h.favorite
          : page === "Recent"
            ? h.last
            : h.group === page.slice(1)),
    )
    .filter((h) =>
      [h.name, h.address, h.user, h.tags, h.group]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      page === "Recent" ? b.last - a.last : a.name.localeCompare(b.name),
    );
  useEffect(() => {
    invoke("save", { data: JSON.stringify(db) }).catch((e) => warn(String(e)));
  }, [db]);
  function library(p: string) {
    view(p);
    select("");
    search("");
  }
  function open(host?: Host, vertical?: boolean) {
    const pane = { id: uid(), host };
    if (tab && vertical !== undefined)
      setTabs(
        tabs.map((t) =>
          t === tab
            ? { ...t, vertical, focus: pane.id, panes: [...t.panes, pane] }
            : t,
        ),
      );
    else {
      const id = uid();
      setTabs([
        ...tabs,
        { id, panes: [pane], focus: pane.id, vertical: false },
      ]);
      select(id);
    }
    if (host)
      set((d) => ({
        ...d,
        hosts: d.hosts.map((h) =>
          h.id === host.id ? { ...h, last: Date.now() } : h,
        ),
      }));
    return pane.id;
  }
  function route(host: Host, task?: Omit<ShellJob, "paneId">) {
    // Prefer the focused pane, then other live panes for this exact profile.
    const matches = tabs.flatMap((t) =>
      t.panes
        .filter(
          (p) =>
            p.host &&
            running.includes(p.id) &&
            fingerprint(p.host) === fingerprint(host),
        )
        .map((p) => ({ t, p })),
    );
    const match =
      matches.find(({ t, p }) => t === tab && t.focus === p.id) ??
      matches.find(({ t }) => t === tab) ??
      matches[0];
    let paneId: string;
    if (match) {
      paneId = match.p.id;
      select(match.t.id);
      setTabs((ts) =>
        ts.map((t) => (t.id === match.t.id ? { ...t, focus: paneId } : t)),
      );
    } else paneId = open(host);
    if (task)
      setJob({
        ...task,
        paneId,
        done: (status, output) => {
          setJob((current) =>
            current?.token === task.token ? undefined : current,
          );
          task.done(status, output);
        },
      });
  }
  function close(t: Tab, p?: Pane) {
    const closed = t.panes.filter(
      (x) => (!p || x === p) && running.includes(x.id),
    );
    if (closed.length)
      set((d) => ({
        ...d,
        logs: [
          ...closed.map(
            (x) =>
              new Date().toLocaleString() +
              "   ·   " +
              (x.host?.name || "Local") +
              "   ·   Closed by user",
          ),
          ...d.logs,
        ].slice(0, 300),
      }));
    const rest = t.panes.filter((x) => p && x !== p);
    if (rest.length)
      setTabs(
        tabs.map((x) =>
          x === t ? { ...x, panes: rest, focus: rest[0].id } : x,
        ),
      );
    else {
      const next = tabs.filter((x) => x !== t);
      setTabs(next);
      if (active === t.id) select(next.at(-1)?.id || "");
    }
    setShells((ids) =>
      ids.filter(
        (id) => !t.panes.some((x) => x.id === id && !rest.includes(x)),
      ),
    );
    track((ids) =>
      ids.filter(
        (id) => !t.panes.some((x) => x.id === id && !rest.includes(x)),
      ),
    );
  }
  function editor(h: Host) {
    draft(h);
    show("Host");
  }
  async function importConfig() {
    try {
      const names = await invoke<string[]>("aliases");
      const fresh = names
        .filter((a) => !db.hosts.some((h) => h.address === a))
        .map((a) => ({
          ...blank,
          id: uid(),
          address: a,
          name: a,
          group: "SSH config",
        }));
      if (!fresh.length)
        return warn("No new named hosts found in ~/.ssh/config.");
      set((d) => ({ ...d, hosts: [...d.hosts, ...fresh] }));
      library("All hosts");
    } catch (e) {
      warn(String(e));
    }
  }
  async function restore() {
    try {
      const raw = await pick("restore");
      if (!raw) return;
      const b = JSON.parse(raw);
      if (
        typeof b.light !== "boolean" ||
        typeof b.list !== "boolean" ||
        typeof b.size !== "number" ||
        b.version !== 1 ||
        !Array.isArray(b.hosts) ||
        !b.hosts.every(
          (h: Host) =>
            Object.keys(blank).every(
              (k) =>
                typeof h[k as keyof Host] ===
                typeof blank[k as keyof typeof blank],
            ) &&
            icons[h.icon] &&
            colors[h.color],
        ) ||
        ![b.snippets, b.logs].every(
          (a) => Array.isArray(a) && a.every((x) => typeof x === "string"),
        ) ||
        typeof b.font !== "string" ||
        !(b.size >= 10 && b.size <= 28)
      )
        throw Error("Invalid Relay backup");
      if (
        confirm(
          "Replace your library with this backup? Only restore files you trust.",
        )
      ) {
        b.hosts = b.hosts.map((h: Host) => ({ ...h, monitor: false }));
        set(b);
        library("All hosts");
        show("");
      }
    } catch (e) {
      warn(String(e));
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (files) return;
      if (e.key === "Escape") {
        show("");
        warn("");
        return;
      }
      if (modal || !e.ctrlKey) return;
      if (e.shiftKey && e.code === "KeyW" && tab) {
        e.preventDefault();
        close(
          tab,
          tab.panes.find((p) => p.id === tab.focus),
        );
      }
      if (!tab && e.key === "k") {
        e.preventDefault();
        library("All hosts");
        setTimeout(() => find.current?.focus(), 30);
      }
      if (e.shiftKey && e.code === "KeyT") {
        e.preventDefault();
        open();
      }
      if (e.shiftKey && e.code === "KeyN") {
        e.preventDefault();
        editor(blank);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const nav = (name: string, Icon: typeof Server, count?: number) => (
    <button
      key={name}
      className={!tab && page === name ? "selected" : ""}
      onClick={() => library(name)}
    >
      <Icon />
      <span className="grow">{name.replace(/^#/, "")}</span>
      <small>{count}</small>
    </button>
  );
  const tools = [
    ["Snippets", FileCode2],
    ["Connection log", ScrollText],
    ["Settings", Settings],
  ] as const;
  const local = (
    <button title="Local terminal · Ctrl Shift T" onClick={() => open()}>
      <SquareTerminal />
      Local terminal
    </button>
  );
  const add = (
    <button
      className="primary"
      title="Ctrl Shift N"
      onClick={() => editor(blank)}
    >
      <Plus />
      New host
    </button>
  );
  const imp = (
    <button onClick={importConfig}>
      <Download />
      Import SSH config
    </button>
  );
  return (
    <>
      <aside className={collapsed ? "collapsed" : ""}>
        <div className="brand">
          <img src="/logo.svg" />
          Relay
        </div>
        <nav>
          <h4>Library</h4>
          {nav("All hosts", Server, db.hosts.length)}
          {nav("Favorites", Star, db.hosts.filter((h) => h.favorite).length)}
          {nav("Recent", History)}
          <h4>
            Groups
            <button
              title="Add host to a group"
              onClick={() => editor({ ...blank, group: "New group" })}
            >
              <Plus />
            </button>
          </h4>
          {groups.map((g) =>
            nav("#" + g, Folder, db.hosts.filter((h) => h.group === g).length),
          )}
          {!groups.length && <div className="hint">No groups yet</div>}
        </nav>
        <div className="bottom">
          {local}
          {tools.map(([name, Icon]) => (
            <button
              key={name}
              onClick={() => {
                command("");
                show(name);
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
      </aside>
      <main>
        <div className="tabs">
          <button title="Toggle sidebar" onClick={() => collapse(!collapsed)}>
            <PanelLeft />
          </button>
          <button className={!tab ? "current" : ""} onClick={() => select("")}>
            <Server />
            Hosts
          </button>
          <div className="strip">
            {tabs.map((t) => (
              <button
                key={t.id}
                className={tab === t ? "current" : ""}
                onClick={() => select(t.id)}
              >
                <Terminal />
                <span>
                  {t.panes[0].host?.name || "Local"}
                  {t.panes.length > 1 ? " ×" + t.panes.length : ""}
                </span>
                <X
                  onClick={(e) => {
                    e.stopPropagation();
                    close(t);
                  }}
                />
              </button>
            ))}
          </div>
          <button
            className={assistant ? "current" : ""}
            title="OpenRouter assistant"
            onClick={() => toggleAssistant(!assistant)}
          >
            <MessageSquare />
            Chat
          </button>
          <button title="New local terminal" onClick={() => open()}>
            <Plus />
          </button>
        </div>
        {!tab && (
          <div className="library">
            <div className="line heading">
              <h1>{page.replace(/^#/, "")}</h1>
              <span className="grow" />
              {db.hosts.length > 0 && imp}
              {add}
            </div>
            <div className="line">
              <div className="search">
                <Search />
                <input
                  ref={find}
                  placeholder="Search hosts, tags or groups"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && hosts.length) open(hosts[0]);
                  }}
                />
                {query ? (
                  <button onClick={() => search("")}>
                    <X />
                  </button>
                ) : (
                  <kbd>Ctrl K</kbd>
                )}
              </div>
              <div className="switch">
                {[LayoutGrid, List].map((Icon, i) => (
                  <button
                    title={i ? "List view" : "Grid view"}
                    key={i}
                    className={db.list === !!i ? "selected" : ""}
                    onClick={() => set({ ...db, list: !!i })}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            </div>
            {!hosts.length ? (
              <div className="empty">
                <div className="art">
                  <div>
                    <Server />
                    <b>
                      <Terminal />
                    </b>
                  </div>
                </div>
                <h2>
                  {db.hosts.length
                    ? "No matching hosts"
                    : "Add your first host"}
                </h2>
                <p>
                  {db.hosts.length
                    ? "Try another search or choose a different group."
                    : "Save a machine here or bring in your existing SSH aliases."}
                </p>
                <div className="line">
                  {db.hosts.length ? (
                    <button onClick={() => library("All hosts")}>
                      Show all hosts
                    </button>
                  ) : (
                    <>
                      {imp}
                      {add}
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className={"cards " + (db.list ? "list" : "")}>
                {hosts.map((h) => {
                  const Icon = icons[h.icon],
                    color = colors[h.color],
                    live = tabs.some((t) =>
                      t.panes.some(
                        (p) => p.host?.id === h.id && running.includes(p.id),
                      ),
                    );
                  return (
                    <article
                      key={h.id}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && e.key === "Enter")
                          open(h);
                      }}
                      onClick={() => open(h)}
                      title={"Connect to " + h.name}
                    >
                      <div className="line">
                        <div
                          className="symbol"
                          style={{ color, background: color + "18" }}
                        >
                          <Icon />
                        </div>
                        <div className="grow">
                          <div className="host-name">
                            <StatusDot reading={reading(h)} />
                            <strong>{h.name}</strong>
                          </div>
                          <small>
                            {h.user && h.user + "@"}
                            {h.address}
                            {h.port && ":" + h.port}
                          </small>
                        </div>
                        <button
                          title="Favorite"
                          onClick={(e) => {
                            e.stopPropagation();
                            set({
                              ...db,
                              hosts: db.hosts.map((x) =>
                                x === h ? { ...h, favorite: !h.favorite } : x,
                              ),
                            });
                          }}
                        >
                          <Star
                            color={h.favorite ? "#ffcb76" : undefined}
                            fill={h.favorite ? "#ffcb76" : "none"}
                          />
                        </button>
                        <button
                          title="Open SFTP"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFiles(h);
                          }}
                        >
                          <Folder />
                        </button>
                        <button
                          title="Edit host"
                          onClick={(e) => {
                            e.stopPropagation();
                            editor(h);
                          }}
                        >
                          <PenLine />
                        </button>
                      </div>
                      <Meters reading={reading(h)} />
                      <div className="line meta">
                        {live
                          ? tabs.some((t) =>
                              t.panes.some(
                                (p) =>
                                  p.host?.id === h.id && shells.includes(p.id),
                              ),
                            )
                            ? "Shell ready"
                            : "Connecting"
                          : h.group || "SSH"}
                        <span className="grow">{h.tags}</span>
                        <ArrowUpRight />
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {tabs.map((t) => (
          <div
            className="workspace"
            key={t.id}
            style={{ display: t === tab ? "flex" : "none" }}
          >
            <div className="line toolbar">
              {[Columns2, Rows2].map((Icon, i) => (
                <button
                  key={i}
                  title={i ? "Split down" : "Split right"}
                  onClick={() =>
                    open(t.panes.find((p) => p.id === t.focus)?.host, !!i)
                  }
                >
                  <Icon />
                </button>
              ))}
              <button
                title="Open another host in this tab"
                onClick={() => {
                  filterSplit("");
                  show("Split with host");
                }}
              >
                <Plus />
                Host
              </button>
              {t.panes.find((p) => p.id === t.focus)?.host && (
                <button
                  onClick={() =>
                    setFiles(t.panes.find((p) => p.id === t.focus)?.host)
                  }
                >
                  <Folder />
                  SFTP
                </button>
              )}
              <button
                title="Insert Linux resource commands, then press Enter"
                onClick={() => {
                  void send(t.focus, diagnostics);
                }}
              >
                <Activity />
                Resources
              </button>
              <button onClick={() => show("Snippets")}>
                <FileCode2 />
                Snippets
              </button>
              <button
                onClick={() => {
                  command("");
                  show("Broadcast");
                }}
              >
                <Radio />
                Broadcast
              </button>
            </div>
            <div
              className="panes"
              style={{ flexDirection: t.vertical ? "column" : "row" }}
            >
              {t.panes.map((p) => (
                <Console
                  key={p.id}
                  pane={p}
                  job={job?.paneId === p.id ? job : undefined}
                  settings={db}
                  focused={tab === t && t.focus === p.id && !modal}
                  focus={() => {
                    if (t.focus !== p.id)
                      setTabs(
                        tabs.map((x) => (x === t ? { ...x, focus: p.id } : x)),
                      );
                  }}
                  close={() => close(t, p)}
                  report={(status) => {
                    setShells((ids) =>
                      status === "Shell ready"
                        ? [...ids.filter((id) => id !== p.id), p.id]
                        : ids.filter((id) => id !== p.id),
                    );
                    track((ids) =>
                      status === "Connecting" || status === "Shell ready"
                        ? [...ids.filter((id) => id !== p.id), p.id]
                        : ids.filter((x) => x !== p.id),
                    );
                    set((d) => ({
                      ...d,
                      logs: [
                        new Date().toLocaleString() +
                          "   ·   " +
                          (p.host?.name || "Local") +
                          "   ·   " +
                          status,
                        ...d.logs,
                      ].slice(0, 300),
                    }));
                  }}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="status">
          <HardDrive />
          Local library
          <span className="grow" />
          <i className={running.length ? "online" : ""} />
          {running.length} open session{running.length === 1 ? "" : "s"}
        </div>
      </main>
      {assistant && (
        <Assistant
          settings={db}
          focusedHost={tab?.panes.find((p) => p.id === tab.focus)?.host}
          connect={route}
          close={() => toggleAssistant(false)}
        />
      )}
      {files && <Files host={files} close={() => setFiles(undefined)} />}
      {modal && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) show("");
          }}
        >
          <div className="dialog">
            <button className="cancel" onClick={() => show("")}>
              <X />
            </button>
            {modal !== "Host" && <h2>{modal}</h2>}
            {modal === "Host" && (
              <Editor
                initial={edit}
                groups={groups}
                commit={(h) => {
                  set({
                    ...db,
                    hosts: [...db.hosts.filter((x) => x.id !== h.id), h],
                  });
                  show("");
                  library("All hosts");
                }}
                remove={() => {
                  if (confirm("Delete " + edit.name + "?")) {
                    set({
                      ...db,
                      hosts: db.hosts.filter((x) => x.id !== edit.id),
                    });
                    show("");
                  }
                }}
              />
            )}
            {modal === "Settings" && (
              <>
                <div className="fields">
                  <label>
                    Terminal font
                    <input
                      value={db.font}
                      onChange={(e) => set({ ...db, font: e.target.value })}
                    />
                  </label>
                  <label>
                    Size · {db.size}px
                    <input
                      type="range"
                      min="10"
                      max="28"
                      value={db.size}
                      onChange={(e) => set({ ...db, size: +e.target.value })}
                    />
                  </label>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={db.light}
                    onChange={() => set({ ...db, light: !db.light })}
                  />{" "}
                  Light terminal
                </label>
                <h4>Local library</h4>
                <p>
                  Backups include profiles, key paths, snippets and logs in
                  plain text. Private key files are excluded.
                </p>
                <div className="line">
                  <button
                    onClick={() =>
                      pick("export", JSON.stringify(db, null, 2)).catch((e) =>
                        warn(String(e)),
                      )
                    }
                  >
                    <Upload />
                    Export backup
                  </button>
                  <button onClick={restore}>
                    <Download />
                    Restore backup
                  </button>
                </div>
              </>
            )}
            {modal === "Connection log" && (
              <>
                <button onClick={() => set({ ...db, logs: [] })}>
                  Clear log
                </button>
                {db.logs.length ? (
                  db.logs.map((log, i) => <p key={i}>{log}</p>)
                ) : (
                  <p>No sessions yet.</p>
                )}
              </>
            )}
            {modal === "Snippets" && (
              <>
                <div className="line">
                  <input
                    placeholder="Save a command without secrets"
                    value={cmd}
                    onChange={(e) => command(e.target.value)}
                  />
                  <button
                    disabled={!cmd.trim()}
                    onClick={() => {
                      set({ ...db, snippets: [...db.snippets, cmd] });
                      command("");
                    }}
                  >
                    Save
                  </button>
                </div>
                <p>
                  Choose a command to insert it in the active terminal. Use ↑ in
                  your shell for command history.
                </p>
                {db.snippets.map((s, i) => (
                  <div className="line snippet" key={i}>
                    <button
                      className="grow"
                      disabled={!tab}
                      onClick={() => {
                        if (tab)
                          void send(
                            tab.focus,
                            s.replace(/[\x00-\x1f\x7f]/g, " "),
                          );
                        show("");
                      }}
                    >
                      {s}
                      <ChevronRight />
                    </button>
                    <button
                      onClick={() =>
                        set({
                          ...db,
                          snippets: db.snippets.filter((_, j) => i !== j),
                        })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </>
            )}
            {modal === "Split with host" && (
              <>
                <input
                  autoFocus
                  placeholder="Search saved hosts"
                  value={splitSearch}
                  onChange={(e) => filterSplit(e.target.value)}
                />
                <div className="picker">
                  <button
                    onClick={() => {
                      open(undefined, tab?.vertical);
                      show("");
                    }}
                  >
                    <SquareTerminal />
                    Local terminal
                  </button>
                  {db.hosts
                    .filter((h) =>
                      (h.name + " " + h.address + " " + h.group)
                        .toLowerCase()
                        .includes(splitSearch.toLowerCase()),
                    )
                    .map((h) => (
                      <button
                        key={h.id}
                        onClick={() => {
                          open(h, tab?.vertical);
                          show("");
                        }}
                      >
                        <Server />
                        {h.name}
                        <small>{h.address}</small>
                      </button>
                    ))}
                </div>
              </>
            )}
            {modal === "Broadcast" && (
              <>
                <p>
                  Run one command in every open pane in this tab. Check that
                  each pane is at a shell prompt.
                </p>
                <input value={cmd} onChange={(e) => command(e.target.value)} />
                <footer>
                  <button
                    className="primary"
                    disabled={!cmd.trim()}
                    onClick={() => {
                      tab?.panes.forEach((p) => void send(p.id, cmd + "\r"));
                      show("");
                      command("");
                    }}
                  >
                    Run in {tab?.panes.length} panes
                  </button>
                </footer>
              </>
            )}
          </div>
        </div>
      )}
      {error && (
        <button className="error" onClick={() => warn("")}>
          {error}
          <X />
        </button>
      )}
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
invoke<string>("load")
  .then((raw) =>
    root.render(<App initial={{ ...defaults, ...JSON.parse(raw) }} />),
  )
  .catch((e) =>
    root.render(<p>Could not open the local library. {String(e)}</p>),
  );
