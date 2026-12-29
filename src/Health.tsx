import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Host } from "./host";
import { fingerprint } from "./assistant";

type Reading = { reachable: boolean; usage: [number, number, number] | null };
const key = (h: Host) => fingerprint(h) + String(!!h.monitor);
export function useHealth(hosts: Host[], enabled: boolean) {
  const [values, set] = useState<Record<string, Reading>>({});
  const schedule = JSON.stringify(hosts.map(key));
  useEffect(() => {
    if (!enabled) return;
    let closed = false,
      timer: number | undefined;
    async function refresh() {
      timer = undefined;
      if (!document.hidden) {
        let index = 0;
        // Bound concurrent DNS lookups, SSH clients and network connections.
        async function worker() {
          while (!closed && index < hosts.length) {
            const host = hosts[index++];
            const background =
              host.monitor === true && ["agent", "key"].includes(host.auth);
            const reading = await invoke<Reading>("health", {
              host,
              background,
            }).catch(() => ({ reachable: false, usage: null }));
            if (!closed && reading)
              set((current) => ({ ...current, [key(host)]: reading }));
          }
        }
        await Promise.all(
          Array.from({ length: Math.min(4, hosts.length) }, worker),
        );
      }
      if (!closed) timer = window.setTimeout(refresh, 30000);
    }
    const visible = () => {
      if (!document.hidden && timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
        void refresh();
      }
    };
    document.addEventListener("visibilitychange", visible);
    timer = window.setTimeout(() => {
      timer = undefined;
      void refresh();
    }, 200);
    return () => {
      closed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [schedule, enabled]);
  return (h: Host) => values[key(h)];
}

export function StatusDot({ reading }: { reading?: Reading }) {
  const label = !reading
    ? "Checking SSH reachability"
    : reading.reachable
      ? "SSH reachable"
      : "SSH reachability unconfirmed";
  return (
    <i
      className={"reach " + (reading?.reachable ? "online" : "")}
      title={label}
      role="img"
      aria-label={label}
    />
  );
}
export function Meters({ reading }: { reading?: Reading }) {
  return (
    <div
      className="meters"
      title={
        reading?.usage
          ? "Linux usage · Disk is the root filesystem"
          : "No sample. Connect or enable background checks with a key or agent."
      }
    >
      {["CPU", "RAM", "Disk"].map((label, i) => {
        const n = reading?.usage?.[i];
        return (
          <div key={label}>
            <small>
              {label}
              <span>{n == null ? "—" : Math.round(n) + "%"}</span>
            </small>
            <div className="rail">
              <div
                style={{
                  width: (n ?? 0) + "%",
                  background: n != null && n >= 90 ? "#ffb87a" : undefined,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
