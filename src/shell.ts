import type { Terminal } from "@xterm/xterm";

export type ShellJob = {
  paneId: string;
  token: string;
  command: string;
  signal: AbortSignal;
  started: () => void;
  done: (message: string, output?: string) => void;
};

// Keep the command in the interactive shell (including cd, exports and aliases).
// Quote it as a single argument so trailing comments cannot hide the status marker.
export function shellLine(command: string, token: string) {
  if (
    !/^[ -~]{1,2048}$/.test(command) ||
    !command.trim() ||
    !/^[\d-]+$/.test(token)
  )
    throw new Error("Invalid terminal command");
  const quoted = command.replaceAll("'", "'\\''");
  return (
    "printf '\\033]777;" +
    token +
    ";begin\\007'; eval '" +
    quoted +
    "'; printf '\\033]777;" +
    token +
    ';%s\\007\' "$?"\r'
  );
}

export function idlePrompt(t: Terminal) {
  const b = t.buffer.active;
  if (b.type !== "normal" || !t.modes.bracketedPasteMode) return false;
  const line = b.getLine(b.baseY + b.cursorY);
  if (!line || line.translateToString(true, b.cursorX).trim()) return false;
  const prompt = line.translateToString(false, 0, b.cursorX);
  return (
    /[$#%❯➜λ] *$/.test(prompt) &&
    !/(password|passphrase|yes\/no|verification code)/i.test(prompt)
  );
}

// Parse only our request's framed region, even when PTY reads split the markers.
// Keep a bounded tail and never include the login banner or previous scrollback.
export function capture(token: string) {
  const prefix = "\x1b]777;" + token + ";";
  const start = prefix + "begin\x07";
  let buffer = "",
    began = false,
    truncated = false;
  const decoder = new TextDecoder();
  return (chunk: Uint8Array) => {
    buffer += decoder.decode(chunk, { stream: true });
    if (!began) {
      const at = buffer.indexOf(start);
      if (at < 0) {
        buffer = buffer.slice(-start.length);
        return;
      }
      began = true;
      buffer = buffer.slice(at + start.length);
    }
    const end = buffer.indexOf(prefix);
    if (end !== -1) {
      const code = /^(\d{1,3})\x07/.exec(buffer.slice(end + prefix.length));
      if (code) {
        const plain = buffer
          .slice(0, end)
          .replace(/\x1b\][^\x07]*?(?:\x07|\x1b\\)/g, "")
          .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
          .replace(/\r\n?/g, "\n")
          .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
          .trim();
        return {
          code: Number(code[1]),
          output:
            (truncated || plain.length > 6000
              ? "[Earlier output omitted]\n"
              : "") + plain.slice(-6000),
        };
      }
    }
    if (buffer.length > 16000) {
      truncated = true;
      buffer = buffer.slice(-16000);
    }
  };
}
