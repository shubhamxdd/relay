import { useEffect, useRef, useState } from "react";
import { invoke, Channel } from "@tauri-apps/api/core";
import {
  ArrowUp,
  Download,
  Upload,
  Folder,
  File,
  RefreshCw,
  X,
  PenLine,
  HardDrive,
  Server,
} from "lucide-react";
import { uid, type Host } from "./host";
import "./files.css";

type Entry = { name: string; dir: boolean; file: boolean; size: number };
type Listing = { path: string; parent: string | null; entries: Entry[] };
type Reply =
  | { kind: "files"; listing: Listing }
  | { kind: "text"; content: string }
  | { kind: "done" | "conflict" };
type Progress = { bytes: number; total: number };
type Side = "local" | "remote";
type Transfer = {
  action: "upload" | "download";
  name: string;
  local: string;
  remote: string;
  overwrite: boolean;
};
type Edit = { path: string; original: string; content: string };
function size(bytes: number) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let index = 0;
  while (bytes >= 1024 && index < units.length - 1) {
    bytes /= 1024;
    index++;
  }
  return bytes.toFixed(index ? 1 : 0) + " " + units[index];
}

function Directory({
  side,
  folder,
  disabled,
  browse,
  transfer,
  edit,
}: {
  side: Side;
  folder?: Listing;
  disabled: boolean;
  browse: (path: string) => void;
  transfer: (side: Side, name: string) => void;
  edit: (path: string) => void;
}) {
  const [path, setPath] = useState("");
  const [filter, setFilter] = useState("");
  const [over, highlight] = useState(false);
  useEffect(() => {
    setPath(folder?.path ?? "");
    setFilter("");
  }, [folder]);
  const local = side === "local";
  const entries = folder?.entries.filter((e) =>
    e.name.toLowerCase().includes(filter.toLowerCase()),
  );
  const action = local ? "Upload" : "Download";

  return (
    <section
      className={"directory " + (over ? "drag-over" : "")}
      onDragOver={(e) => {
        if (
          !disabled &&
          e.dataTransfer.types.includes("application/x-relay-file")
        ) {
          e.preventDefault();
          highlight(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          highlight(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        highlight(false);
        const data = e.dataTransfer.getData("application/x-relay-file");
        if (!disabled && data.startsWith(local ? "remote:" : "local:"))
          transfer(
            local ? "remote" : "local",
            data.slice(data.indexOf(":") + 1),
          );
      }}
    >
      <div className="line">
        <strong>
          {local ? <HardDrive /> : <Server />}
          {local ? "Local" : "Remote"}
        </strong>
        <span className="grow" />
        <small>{entries?.length ?? 0} items</small>
      </div>
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault();
          if (path) browse(path);
        }}
      >
        <button
          type="button"
          title="Parent folder"
          disabled={disabled || !folder?.parent}
          onClick={() => browse(folder!.parent!)}
        >
          <ArrowUp />
        </button>
        <input
          aria-label={side + " path"}
          value={path}
          disabled={disabled}
          onChange={(e) => setPath(e.target.value)}
        />
        <button
          type="button"
          title="Refresh"
          disabled={disabled}
          onClick={() => browse(folder?.path ?? "")}
        >
          <RefreshCw />
        </button>
      </form>
      <input
        placeholder="Filter files"
        aria-label={"Filter " + side}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="file-list">
        {entries?.map((entry) => (
          <div
            className="line file-row"
            key={entry.name}
            draggable={entry.file && !disabled}
            onDragStart={(e) => {
              e.dataTransfer.setData(
                "application/x-relay-file",
                side + ":" + entry.name,
              );
              e.dataTransfer.effectAllowed = "copy";
            }}
            onDoubleClick={(event) => {
              if ((event.target as HTMLElement).closest("button:not(.grow)"))
                return;
              if (!disabled && entry.file) transfer(side, entry.name);
            }}
          >
            <button
              title={entry.name}
              className="grow"
              disabled={disabled || (!entry.dir && !entry.file)}
              onClick={() =>
                entry.dir &&
                browse(
                  folder!.path +
                    (local && folder!.path.includes("\\") ? "\\" : "/") +
                    entry.name,
                )
              }
            >
              {entry.dir ? <Folder /> : <File />}
              <span>{entry.name}</span>
            </button>
            <small>
              {entry.file ? size(entry.size) : entry.dir ? "" : "Link"}
            </small>
            {entry.file && (
              <>
                {!local && (
                  <button
                    title={"Edit " + entry.name}
                    disabled={disabled}
                    onClick={() =>
                      edit(folder!.path.replace(/\/$/, "") + "/" + entry.name)
                    }
                  >
                    <PenLine />
                  </button>
                )}
                <button
                  title={action + " " + entry.name}
                  disabled={disabled}
                  onClick={() => transfer(side, entry.name)}
                >
                  {local ? <Upload /> : <Download />}
                </button>
              </>
            )}
          </div>
        ))}
        {folder && entries?.length === 0 && (
          <p>{filter ? "No matching files" : "Empty folder"}</p>
        )}
      </div>
    </section>
  );
}

export function Files({ host, close }: { host: Host; close: () => void }) {
  const [id, setId] = useState(uid);
  const [local, setLocal] = useState<Listing>();
  const [remote, setRemote] = useState<Listing>();
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState("Connecting…");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<Progress>();
  const [editor, setEditor] = useState<Edit>();
  const [conflict, setConflict] = useState<Transfer>();
  const [connected, setConnected] = useState(false);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function operation(request: object) {
    const tracker = new Channel<Progress>();
    tracker.onmessage = setProgress;
    return invoke<Reply>("sftp_operation", {
      id,
      operation: request,
      progress: tracker,
    });
  }
  async function list(side: Side, path: string) {
    if (side === "local")
      setLocal(await invoke<Listing>("local_files", { path }));
    else {
      const result = await operation({ action: "list", path });
      if (result.kind === "files") setRemote(result.listing);
    }
  }
  async function perform(label: string, task: () => Promise<void>) {
    setBusy(label);
    setError("");
    setStatus("");
    setProgress(undefined);
    try {
      await task();
    } catch (e) {
      setPrompt("");
      setError(String(e));
    } finally {
      setBusy("");
      setProgress(undefined);
    }
  }
  useEffect(() => {
    let live = true;
    const prompt = new Channel<string>();
    prompt.onmessage = setPrompt;
    void perform("Connecting…", async () => {
      const home = await invoke<string>("sftp_connect", { id, host, prompt });
      if (!live) return;
      setConnected(true);
      setPrompt("");
      await Promise.all([
        list("local", local?.path ?? ""),
        list("remote", remote?.path ?? home),
      ]);
    });
    return () => {
      live = false;
      void invoke("sftp_close", { id });
    };
  }, [id]);
  function transfer(request: Transfer) {
    setConflict(undefined);
    void perform(
      request.action === "upload" ? "Uploading…" : "Downloading…",
      async () => {
        const response = await operation(request);
        if (response.kind === "conflict") {
          setConflict(request);
          return;
        }
        setStatus(request.name + " transferred");
        await list(
          request.action === "upload" ? "remote" : "local",
          request.action === "upload" ? request.remote : request.local,
        );
      },
    );
  }
  function start(side: Side, name: string) {
    if (
      !(side === "local" ? local : remote)?.entries.some(
        (entry) => entry.name === name && entry.file,
      )
    )
      return;
    if (local && remote && !busy)
      transfer({
        action: side === "local" ? "upload" : "download",
        name,
        local: local.path,
        remote: remote.path,
        overwrite: false,
      });
  }
  function edit(path: string) {
    void perform("Opening…", async () => {
      const result = await operation({ action: "read", path });
      if (result.kind === "text")
        setEditor({ path, content: result.content, original: result.content });
    });
  }
  function save() {
    if (!editor) return;
    void perform("Saving…", async () => {
      await operation({ action: "save", ...editor });
      setEditor(undefined);
      setStatus("Saved " + editor.path);
      if (remote) await list("remote", remote.path);
    });
  }
  const confirmKey = /yes\/no|fingerprint/i.test(prompt);
  const target =
    host.name +
    " · " +
    (host.user ? host.user + "@" : "") +
    host.address +
    (host.port ? ":" + host.port : "");
  function dismiss() {
    if (
      editor &&
      editor.content !== editor.original &&
      !window.confirm("Discard unsaved changes?")
    )
      return;
    close();
  }
  const blocked = !!busy || !connected || !!editor || !!conflict;
  return (
    <dialog
      ref={dialog}
      className="files"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <header>
        <Folder />
        <strong>SFTP</strong>
        <span className="grow">{target}</span>
        <button title="Close SFTP" onClick={dismiss}>
          <X />
        </button>
      </header>
      {prompt ? (
        <form
          className="auth"
          onSubmit={(e) => {
            e.preventDefault();
            const answer = String(
              new FormData(e.currentTarget).get("answer") ?? "",
            );
            setPrompt("");
            void invoke("sftp_answer", { id, answer }).catch((e) =>
              setError(String(e)),
            );
          }}
        >
          <h2>{confirmKey ? "Verify host key" : "SSH authentication"}</h2>
          <p>{prompt}</p>
          <input
            key={prompt}
            autoFocus
            name="answer"
            aria-label="SSH response"
            type={confirmKey ? "text" : "password"}
            autoComplete="off"
            required
            placeholder={
              confirmKey
                ? "Type yes only after verifying the fingerprint"
                : "Enter your response"
            }
          />
          <footer>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className="primary">Continue</button>
          </footer>
        </form>
      ) : editor ? (
        <section className="file-editor">
          <strong>{editor.path}</strong>
          <textarea
            aria-label="Remote text"
            spellCheck={false}
            disabled={!!busy}
            value={editor.content}
            onChange={(e) => setEditor({ ...editor, content: e.target.value })}
          />
          <footer>
            <button
              disabled={!!busy}
              onClick={() => {
                if (
                  editor.content === editor.original ||
                  window.confirm("Discard unsaved changes?")
                )
                  setEditor(undefined);
              }}
            >
              Discard
            </button>
            <button
              className="primary"
              disabled={!!busy || editor.content === editor.original}
              onClick={save}
            >
              Save changes
            </button>
          </footer>
        </section>
      ) : (
        <div className="file-grid">
          {(["local", "remote"] as const).map((side) => (
            <Directory
              key={side}
              side={side}
              folder={side === "local" ? local : remote}
              disabled={blocked}
              browse={(path) =>
                void perform("Loading…", () => list(side, path))
              }
              transfer={start}
              edit={edit}
            />
          ))}
        </div>
      )}
      {conflict && (
        <div className="line replace">
          <span className="grow">
            Replace {conflict.name} in{" "}
            {conflict.action === "upload" ? conflict.remote : conflict.local}?
          </span>
          <button onClick={() => setConflict(undefined)}>Cancel</button>
          <button
            className="primary"
            onClick={() => transfer({ ...conflict, overwrite: true })}
          >
            Replace
          </button>
        </div>
      )}
      <div className="line file-status" role="status">
        <span className="grow">
          {error ||
            busy ||
            status ||
            "Drag a file across or use the transfer arrows."}
        </span>
        {progress && (
          <>
            <progress value={progress.bytes} max={progress.total || 1} />
            {size(progress.bytes)} / {size(progress.total)}
          </>
        )}
        {error && !busy && (
          <button
            onClick={() => {
              setConnected(false);
              setId(uid());
            }}
          >
            Reconnect
          </button>
        )}
      </div>
    </dialog>
  );
}
