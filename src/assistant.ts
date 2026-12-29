import type { Host } from "./host";

const cpu = `LC_ALL=C awk '/^cpu / {t=$2+$3+$4+$5+$6+$7+$8+$9; i=$5+$6; if(NR==1){a=t;b=i;system("sleep 1");next} if(t>a)printf "CPU usage: %.1f%% (1 second)\\n",100*(1-(i-b)/(t-a)); exit}' /proc/stat /proc/stat`;
export const metrics = {
  cpu,
  resources: cpu + "; free -h; df -h /",
  memory: "free -h",
  disk: "df -h /",
  uptime: "uptime",
};
export type Plan = {
  answer: string;
  action: "chat" | "connect" | "command";
  command: string;
};
export const chat = (answer: string): Plan => ({
  answer,
  action: "chat",
  command: "",
});
export function sensitive(text: string) {
  return /sk-or-|PRIVATE KEY-----|(?:password|passwd|passphrase|api[_ -]?key|token|secret)\s*(?:[:=]|is\b|\s+\S+)|\S+:\S+@\S+/i.test(
    text,
  );
}
export function parseReply(text: string): Plan {
  try {
    const p = JSON.parse(
      text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, ""),
    );
    if (typeof p.answer !== "string" || typeof p.action !== "string")
      return chat(text);
    if (p.action === "connect" && !p.command)
      return { ...chat(p.answer), action: "connect" };
    if (Object.hasOwn(metrics, p.action))
      return {
        answer: p.answer,
        action: "command",
        command: metrics[p.action as keyof typeof metrics],
      };
    if (
      p.action === "command" &&
      typeof p.command === "string" &&
      p.command.trim() &&
      /^[ -~]{1,2048}$/.test(p.command) &&
      !sensitive(p.command)
    ) {
      return { answer: p.answer, action: "command", command: p.command };
    }
    return chat(
      p.action === "command"
        ? "Unable to display a safe single-line proposal. Rephrase the request."
        : p.answer,
    );
  } catch {
    return chat(text);
  }
}
export function fingerprint(h: Host) {
  return JSON.stringify([
    h.id,
    h.address,
    h.user,
    h.port,
    h.key,
    h.auth,
    h.jump,
    h.forward,
  ]);
}
export function findTargets(text: string, hosts: Host[]) {
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9._-]+/)
    .map((w) => w.replace(/\.$/, ""));
  return hosts.filter((h) =>
    [h.name, h.address].some(
      (v) =>
        v &&
        (words.includes(v.toLowerCase()) ||
          (v.includes(" ") &&
            (" " + words.join(" ") + " ").includes(
              " " + v.toLowerCase() + " ",
            ))),
    ),
  );
}
export function localConnect(text: string) {
  return text.match(
    /^(?:please\s+)?(?:connect(?: me)?(?: to)?|ssh(?: to)?)\s+(?:([a-z0-9._-]+)@)?([a-z0-9][a-z0-9_.-]*)(?::(\d{1,5}))?$/i,
  );
}
export type Approval = { host: string; command: string; label: string };
export function allowed(approvals: Approval[], h: Host, plan: Plan) {
  return (
    !!h.id &&
    plan.action === "command" &&
    approvals.some(
      (a) => a.host === fingerprint(h) && a.command === plan.command,
    )
  );
}

export function hostTag(host: Host) {
  const name = host.name || host.address;
  return /^[\w.-]+$/.test(name) && !name.endsWith(".")
    ? "@" + name
    : "@[" + name + "]";
}

export function mentionAt(text: string, cursor: number) {
  const m = /(?:^|[\s(])@([\w.-]*)$/.exec(text.slice(0, cursor));
  if (!m) return null;
  return {
    start: cursor - m[1].length - 1,
    end: cursor + (text.slice(cursor).match(/^[\w.-]*/)?.[0].length ?? 0),
    query: m[1].toLowerCase(),
  };
}

export function resolveMention(
  question: string,
  hosts: Host[],
  chosen: string,
) {
  const names = [
    ...new Set(
      Array.from(
        question.matchAll(
          /(?:^|[\s(])@(?:\[([^\]\n]+)\]|([\w.-]+))(?=[\s,!?;:)]|$)/g,
        ),
        (m) => (m[1] ?? m[2].replace(/\.$/, "")).toLowerCase(),
      ),
    ),
  ];
  if (!names.length)
    return /(?:^|[\s(])@/.test(question)
      ? { error: "Choose a saved machine after @." }
      : {};
  if (names.length > 1) return { error: "Choose one machine per request." };
  const matches = hosts.filter(
    (h) => (h.name || h.address).toLowerCase() === names[0],
  );
  if (!matches.length)
    return {
      error:
        "Unknown machine @" +
        names[0] +
        ". Choose a saved host from the @ menu.",
    };
  const host =
    matches.length === 1 ? matches[0] : matches.find((h) => h.id === chosen);
  return host
    ? { host }
    : {
        error:
          "Several machines have that name. Pick the target in the host selector.",
      };
}
