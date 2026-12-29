import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Channel, invoke } from "@tauri-apps/api/core";
import { X, RotateCw } from "lucide-react";
import type { Library } from "./main";
import type { Host } from "./host";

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
  const activeJob = useRef<ShellJob | undefined>(undefined);
  const clean = useRef(false);
  const receive = useRef<((chunk: Uint8Array) => void) | undefined>(undefined);
  const online = useRef(false);
  const callback = useRef(report);
  callback.current = report;
  const { id, host } = pane;
  useEffect(() => {
    let disposed = false,
      timer: number | undefined;
    const t = new Terminal({
      cursorBlink: true,
      scrollback: 10000,
      allowProposedApi: false,
    });
    const fit = new FitAddon();
    term.current = t;
    clean.current = false;
    online.current = false;
    activity.set(id, () => {
      clean.current = false;
    });
    t.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
      if (params.includes(2004)) clean.current = true;
      return false;
    });
    t.parser.registerOscHandler(777, (data) =>
      /^[0-9-]+;(begin|[0-9]+)$/.test(data),
    );
    function disconnect() {
      online.current = false;
      activeJob.current?.done(
        "Terminal disconnected. Command status unavailable.",
      );
    }
    t.loadAddon(fit);
    t.open(box.current!);
    function measure() {
      if (box.current?.clientWidth) fit.fit();
    }
    measure();
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    const output = new Channel<number[]>(),
      exit = new Channel<number>();
    output.onmessage = (bytes) => {
      if (!disposed) {
        const data = new Uint8Array(bytes);
        receive.current?.(data);
        t.write(data);
      }
    };
    exit.onmessage = (code) => {
      if (disposed) return;
      disconnect();
      callback.current("Closed (" + code + ")");
      end(true);
      t.writeln("\r\n[Session closed · " + code + "]");
      if (host?.reconnect && code === 255 && attempt < 3) {
        t.writeln("Retrying in 5 seconds…");
        timer = window.setTimeout(() => retry((x) => x + 1), 5000);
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
        if (!disposed) {
          online.current = true;
          callback.current("Started");
        }
      })
      .catch((error) => {
        if (!disposed) {
          disconnect();
          t.writeln(String(error));
          end(true);
          callback.current("Failed");
        }
      });
    t.onData((data) => void send(id, data));
    t.onResize(({ cols, rows }) => void invoke("resize", { id, cols, rows }));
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
      activity.delete(id);
      disconnect();
      clearTimeout(timer);
      window.removeEventListener("resize", measure);
      observer.disconnect();
      t.dispose();
      void invoke("stop", { id });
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
        <i className={ended ? "" : "online"} />
        {host?.name || "Local shell"}
        <span className="grow" />
        {ended && (
          <button onClick={() => retry((a) => a + 1)}>
            <RotateCw />
            Reconnect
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
