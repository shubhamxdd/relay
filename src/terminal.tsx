import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Channel, invoke } from "@tauri-apps/api/core";
import { X, RotateCw } from "lucide-react";
import type { Library } from "./main";
import type { Host } from "./host";

export type Pane = { id: string; remote?: string; host?: Host };
export const send = (id: string, data: string) => invoke("input", { id, data });
export const diagnostics = "uptime; free -h; df -h /; top -bn1 | head -5";
export function Console({
  pane,
  focused,
  focus,
  close,
  report,
  settings,
}: {
  pane: Pane;
  focused: boolean;
  focus: () => void;
  close: () => void;
  report: (status: string) => void;
  settings: Library;
}) {
  const box = useRef<HTMLDivElement>(null),
    term = useRef<Terminal | null>(null);
  const [attempt, retry] = useState(0),
    [ended, end] = useState(false);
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
      if (!disposed) t.write(new Uint8Array(bytes));
    };
    exit.onmessage = (code) => {
      if (disposed) return;
      callback.current("Closed (" + code + ")");
      end(true);
      t.writeln("\r\n[Session closed · " + code + "]");
      if (!pane.remote && host?.reconnect && code === 255 && attempt < 3) {
        t.writeln("Retrying in 5 seconds…");
        timer = window.setTimeout(() => retry((x) => x + 1), 5000);
      }
    };
    end(false);
    const ready = invoke("start", {
      id,
      host: host ?? null,
      remote: pane.remote ?? null,
      cols: t.cols,
      rows: t.rows,
      output,
      exit,
    });
    ready
      .then(() => {
        if (!disposed) callback.current("Started");
      })
      .catch((error) => {
        if (!disposed) {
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
      clearTimeout(timer);
      window.removeEventListener("resize", measure);
      observer.disconnect();
      t.dispose();
      void invoke("stop", { id });
    };
  }, [id, attempt]);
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
        {ended && !pane.remote && (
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
