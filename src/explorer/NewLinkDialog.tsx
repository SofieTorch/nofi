import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { linkName, typedAddress } from "./links";

type Props = {
  /** Makes the link; rejects with a readable reason if it can't be made. */
  onCreate: (name: string, address: string) => Promise<void>;
  onCancel: () => void;
};

const field = "mt-1 w-full rounded-md px-2 py-1 ring-1 ring-neutral-300 outline-none focus:ring-neutral-500";
const heading = "block text-[11px] tracking-wide text-neutral-400 uppercase";

/** A new link file: asks for its address, and a name (suggested from the address until one is typed). */
export function NewLinkDialog({ onCreate, onCancel }: Props) {
  const [typed, setTyped] = useState("");
  const [named, setNamed] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const creating = useRef(false);
  const address = typedAddress(typed);
  const name = named ?? (address ? linkName(address) : "");
  const ready = !!address && !!name.trim();

  async function create() {
    if (!ready || creating.current) return;
    creating.current = true;
    try {
      await onCreate(name.trim(), address);
    } catch (reason) {
      setProblem(String(reason));
    } finally {
      creating.current = false;
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/10 pt-[20vh]" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="New link"
        className="w-96 max-w-[calc(100vw-2rem)] rounded-lg bg-white p-3 text-sm shadow-[0_4px_24px_rgba(0,0,0,0.16)] ring-1 ring-neutral-200"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
        onKeyDown={(event) => event.key === "Escape" && onCancel()}
      >
        <label className={heading} htmlFor="new-link-address">
          Address
        </label>
        <input
          id="new-link-address"
          autoFocus
          value={typed}
          placeholder="https://"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(event) => {
            setTyped(event.target.value);
            setProblem(undefined);
          }}
          className={field}
        />
        <label className={`${heading} mt-3`} htmlFor="new-link-name">
          Name
        </label>
        <input
          id="new-link-name"
          value={name}
          spellCheck={false}
          onChange={(event) => {
            setNamed(event.target.value);
            setProblem(undefined);
          }}
          className={field}
        />
        {problem && (
          <p role="alert" className="mt-1.5 text-xs text-red-600">
            {problem}
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-md px-3 py-1 text-neutral-600 hover:bg-neutral-100">
            Cancel
          </button>
          <button type="submit" disabled={!ready} className="rounded-md bg-neutral-800 px-3 py-1 text-white disabled:opacity-40">
            Create
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
