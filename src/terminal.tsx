import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Channel, invoke } from "@tauri-apps/api/core";
import { X, RotateCw } from "lucide-react";
import type { Library } from "./main";
import type { Host } from "./host";

import { retryDelay } from "./connection";
import { capture, idlePrompt, shellLine, type ShellJob } from "./shell";
export type Pane = { id: string; host?: Host };
const activity = new Map<string, () => void>();
export const send = (id: string, data: string) => {
  activity.get(id)?.();
  return invoke("input", { id, data });
};
export const diagnostics = "uptime; free -h; df -h /; top -bn1 | head -5";
export function Console({
  pane,
  focused,
  focus,
  close,
  report,
  settings,
  job,
}: {
  pane: Pane;
  focused: boolean;
  focus: () => void;
  close: () => void;
  report: (status: string) => void;
  settings: Library;
  job?: ShellJob;
}) {
  const box = useRef<HTMLDivElement>(null),
    term = useRef<Terminal | null>(null);
  const [attempt, retry] = useState(0),
    [ended, end] = useState(false);
  const [state, setState] = useState("Connecting");
  const [waiting, setWaiting] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const retries = useRef(0);
  const readySince = useRef(0);
  const activeJob = useRef<ShellJob | undefined>(undefined);
  const clean = useRef(false);
  const receive = useRef<((chunk: Uint8Array) => void) | undefined>(undefined);
  const online = useRef(false);
  const callback = useRef(report);
  callback.current = report;
  const { id, host } = pane;
  useEffect(() => {
    const t = new Terminal({
      cursorBlink: true,
      scrollback: 10000,
      allowProposedApi: false,
    });
    const fit = new FitAddon();
    term.current = t;
    t.loadAddon(fit);
    t.open(box.current!);
    function measure() {
      if (box.current?.clientWidth) fit.fit();
    }
    measure();
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
      t.dispose();
    };
  }, [id]);
  useEffect(() => {
    let disposed = false,
      tail = "",
      recognized = false;
    const t = term.current!;
    if (attempt > 0) {
      if (t.buffer.active.type === "alternate") t.write("\x1b[?1049l");
      t.write("\x1b[?2004l\x1b[0m\r\n[Reconnecting…]\r\n");
    }
    setWaiting(false);
    setState(host ? "Connecting" : "Starting");
    readySince.current = 0;
    clean.current = false;
    online.current = false;
    activity.set(id, () => {
      clean.current = false;
    });
    const prompt = t.parser.registerCsiHandler(
      { prefix: "?", final: "h" },
      (params) => {
        if (params.includes(2004)) clean.current = true;
        return false;
      },
    );
    const marker = t.parser.registerOscHandler(777, (data) =>
      /^[0-9-]+;(begin|[0-9]+)$/.test(data),
    );
    let closed = false;
    function disconnect() {
      closed = true;
      online.current = false;
      activeJob.current?.done(
        "Terminal disconnected. Command status unavailable.",
      );
    }
    const output = new Channel<number[]>(),
      exit = new Channel<number>();
    output.onmessage = (bytes) => {
      if (!disposed) {
        const data = new Uint8Array(bytes);
        receive.current?.(data);
        if (host) tail = (tail + new TextDecoder().decode(data)).slice(-1024);
        t.write(data, () => {
          if (disposed || closed || recognized || !host || !idlePrompt(t))
            return;
          recognized = true;
          readySince.current = Date.now();
          setState("Shell ready");
          callback.current("Shell ready");
        });
      }
    };
    exit.onmessage = (code) => {
      if (disposed) return;
      disconnect();
      setState(code === 0 ? "Disconnected" : "Failed");
      callback.current("Closed (" + code + ")");
      end(true);
      t.writeln("\r\n[Session closed · " + code + "]");
      if (readySince.current && Date.now() - readySince.current > 60000)
        retries.current = 0;
      const delay = host?.reconnect
        ? retryDelay(code, tail, retries.current)
        : 0;
      if (delay) {
        retries.current++;
        setWaiting(true);
        t.writeln("Retry " + retries.current + "/3 in " + delay + " seconds…");
        timer.current = window.setTimeout(
          () => retry((x) => x + 1),
          delay * 1000,
        );
      }
    };
    end(false);
    const ready = invoke("start", {
      id,
      host: host ?? null,
      cols: t.cols,
      rows: t.rows,
      output,
      exit,
    });
    ready
      .then(() => {
        if (!disposed && !closed) {
          online.current = true;
          if (!recognized) {
            setState(host ? "Connecting" : "Shell ready");
            callback.current(host ? "Connecting" : "Shell ready");
          }
        }
      })
      .catch((error) => {
        if (!disposed) {
          disconnect();
          t.writeln(String(error));
          end(true);
          setState("Failed");
          callback.current("Failed");
        }
      });
    const input = t.onData((data) => {
      if (!closed) void send(id, data).catch(() => {});
    });
    const resize = t.onResize(
      ({ cols, rows }) => void invoke("resize", { id, cols, rows }),
    );
    t.attachCustomKeyEventHandler((e) => {
      if (e.ctrlKey && e.shiftKey && ["KeyW", "KeyT", "KeyN"].includes(e.code))
        return false;
      if (e.ctrlKey && e.shiftKey && ["C", "V"].includes(e.key.toUpperCase())) {
        if (e.type === "keydown") {
          if (e.key.toUpperCase() === "C")
            void navigator.clipboard.writeText(t.getSelection());
          else
            void navigator.clipboard.readText().then((text) => t.paste(text));
        }
        return false;
      }
      return true;
    });
    return () => {
      disposed = true;
      if (!closed) void invoke("stop", { id });
      activity.delete(id);
      disconnect();
      clearTimeout(timer.current);
      input.dispose();
      resize.dispose();
      prompt.dispose();
      marker.dispose();
    };
  }, [id, attempt]);
  useEffect(() => {
    if (!job || job.signal.aborted || !host) return;
    const t = term.current!;
    let started = false,
      finished = false;
    const collect = capture(job.token);
    function finish(message: string, output?: string) {
      if (finished) return;
      finished = true;
      clearInterval(check);
      receive.current = undefined;
      activeJob.current = undefined;
      job!.done(message, output);
    }
    activeJob.current = { ...job, done: finish };
    const start = Date.now();
    const check = window.setInterval(() => {
      if (job.signal.aborted) {
        finish(
          started
            ? "Stopped tracking. The command may still be running."
            : "Cancelled before execution.",
        );
        return;
      }
      if (started) {
        if (clean.current && idlePrompt(t))
          finish(
            "Shell returned without an exit code. Check the main terminal.",
          );
        return;
      }
      if (Date.now() - start > 90000) {
        finish("No idle shell prompt detected. Nothing was sent.");
        return;
      }
      if (!online.current || !clean.current || !idlePrompt(t)) return;
      started = true;
      job.started();
      t.focus();
      receive.current = (chunk) => {
        const result = collect(chunk);
        if (result)
          finish(
            (result.code === 0 ? "Succeeded" : "Failed") +
              " · exit " +
              result.code,
            result.output,
          );
      };
      try {
        void send(id, shellLine(job.command, job.token)).catch(() =>
          finish("Unable to write to terminal."),
        );
      } catch {
        finish("Invalid command. Nothing was sent.");
      }
    }, 150);
    return () => {
      clearInterval(check);
      receive.current = undefined;
      activeJob.current = undefined;
    };
  }, [job, id, host]);
  useEffect(() => {
    const t = term.current!;
    t.options.fontSize = settings.size;
    t.options.fontFamily = settings.font + ", monospace";
    t.options.theme = settings.light
      ? { background: "#f5f5f0", foreground: "#212932", cursor: "#08735c" }
      : {
          background: "#101215",
          foreground: "#e1e6eb",
          cursor: "#68dfc2",
          selectionBackground: "#385253",
        };
    window.dispatchEvent(new Event("resize"));
  }, [settings.font, settings.light, settings.size, attempt]);
  useEffect(() => {
    if (focused) term.current?.focus();
  }, [focused, attempt]);
  return (
    <section
      className={"pane " + (focused ? "focused" : "")}
      onMouseDown={focus}
    >
      <header>
        <i className={state === "Shell ready" ? "online" : ""} />
        {host?.name || "Local shell"}
        <small>{waiting ? "Retry scheduled" : state}</small>
        <span className="grow" />
        {ended && (
          <button
            onClick={() => {
              clearTimeout(timer.current);
              if (waiting) {
                setWaiting(false);
                return;
              }
              retries.current = 0;
              retry((a) => a + 1);
            }}
          >
            <RotateCw />
            {waiting ? "Cancel retry" : "Reconnect"}
          </button>
        )}
        <button title="Close pane" onClick={close}>
          <X />
        </button>
      </header>
      <div
        className="terminal"
        style={{ background: settings.light ? "#f5f5f0" : "#101215" }}
        ref={box}
      />
    </section>
  );
}
