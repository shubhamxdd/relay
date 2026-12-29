import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Braces, Download, X } from "lucide-react";

export type Reply = {
  status: number;
  raw: string;
  content: string | null;
  error: string | null;
  retryAfter: string | null;
  wrapped: boolean;
};

export function RawResponse({ response }: { response: Reply }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  async function save() {
    setNote("");
    setSaving(true);
    try {
      const saved = await invoke<string | null>("pick", {
        kind: "response",
        data: response.raw,
      });
      if (saved) setNote("JSON saved.");
    } catch (e) {
      setNote("Save failed · " + String(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="provider-status">
      <span>HTTP {response.status}</span>
      <button
        onClick={() => {
          setOpen(true);
          setNote("");
        }}
      >
        <Braces />
        Show raw response
      </button>
      {open && (
        <dialog
          className="raw-response"
          aria-labelledby="response-heading"
          ref={dialog}
          onClose={() => setOpen(false)}
        >
          <header>
            <Braces />
            <h2 id="response-heading">OpenRouter response</h2>
            <span className="grow" />
            <button
              aria-label="Close response"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </header>
          <div className="raw-info">
            HTTP {response.status}
            {response.retryAfter && " · Retry-After: " + response.retryAfter}
            {response.wrapped && (
              <div>
                The provider returned non-JSON data. Its text is stored in the
                body field.
              </div>
            )}
          </div>
          <pre tabIndex={0}>
            {JSON.stringify(JSON.parse(response.raw), null, 2)}
          </pre>
          <footer>
            <div className="grow" role="status">
              {note || "May contain private data. Review before sharing."}
            </div>
            <button className="primary" disabled={saving} onClick={save}>
              <Download />
              Save JSON
            </button>
          </footer>
        </dialog>
      )}
    </div>
  );
}
