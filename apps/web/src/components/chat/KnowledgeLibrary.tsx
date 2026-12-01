import { useState, useEffect, useEffectEvent } from "react";
import { LibraryIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import {
  AuthSettingsWriteScope,
  type EnvironmentId,
  type KnowledgeInput,
  type ProjectId,
} from "@t3tools/contracts";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";

type Target = { environmentId: EnvironmentId; projectId: ProjectId };

export function KnowledgeLibrary(props: Target) {
  const gt = useGT();
  const permitted = useEnvironmentScope(props.environmentId, AuthSettingsWriteScope);
  const [open, setOpen] = useState(false);
  if (!permitted) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={gt("Knowledge library")}
        title={gt("Knowledge library")}
        onClick={() => setOpen(true)}
      >
        <LibraryIcon />
      </Button>
      {open && (
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>
              <T>Knowledge library</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <LibraryEditor
              key={JSON.stringify([props.environmentId, props.projectId])}
              {...props}
            />
          </DialogPanel>
        </DialogPopup>
      )}
    </Dialog>
  );
}

function LibraryEditor({ environmentId, projectId }: Target) {
  const gt = useGT();
  const manage = useAtomCommand(serverEnvironment.manageKnowledge);
  const [collection, setCollection] = useState<KnowledgeInput["collection"]>("documentation");
  const [titles, setTitles] = useState<readonly string[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(true);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const call = async (entry: KnowledgeInput) => {
    const result = await manage({ environmentId, input: { projectId, entry } });
    if (result._tag !== "Success") throw new Error(gt("Could not access the knowledge library."));
    return result.value;
  };
  const perform = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const loadTitles = async (which: KnowledgeInput["collection"]) => {
    const rows: string[] = [];
    for (;;) {
      const page = await call({ collection: which, action: "list", offset: rows.length });
      rows.push(...page);
      if (page.length < 100) break;
    }
    return rows;
  };
  const clear = () => {
    setTitle("");
    setBody("");
    setConfirmRemove(false);
  };
  const selectCollection = (which: KnowledgeInput["collection"]) => {
    clear();
    setTitles([]);
    setCollection(which);
    return perform(async () => setTitles(await loadTitles(which)));
  };
  const loadInitialTitles = useEffectEvent(() => loadTitles("documentation"));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load the selected host's library when opening its dialog.
  useEffect(() => {
    let active = true;
    void loadInitialTitles().then(
      (rows) => {
        if (active) {
          setTitles(rows);
          setBusy(false);
        }
      },
      (cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : String(cause));
          setBusy(false);
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);
  return (
    <fieldset disabled={busy} aria-busy={busy} className="flex min-w-0 flex-col gap-3">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant={collection === "documentation" ? "secondary" : "ghost"}
          aria-pressed={collection === "documentation"}
          onClick={() => void selectCollection("documentation")}
        >
          <T>Project docs</T>
        </Button>
        <Button
          size="sm"
          variant={collection === "corrections" ? "secondary" : "ghost"}
          aria-pressed={collection === "corrections"}
          onClick={() => void selectCollection("corrections")}
        >
          <T>Cross-project corrections</T>
        </Button>
      </div>
      <select
        aria-label={gt("Saved entries")}
        className="rounded border bg-background p-2"
        value={titles.includes(title) ? title : ""}
        onChange={(event) => {
          const name = event.target.value;
          clear();
          if (!name) return;
          void perform(async () => {
            const parts: string[] = [];
            for (;;) {
              const page = await call({
                collection,
                action: "read",
                title: name,
                offset: parts.length,
              });
              parts.push(...page);
              if (page.length < 8) break;
            }
            setTitle(name);
            setBody(parts.join(""));
          });
        }}
      >
        <option value="">{gt("New entry")}</option>
        {titles.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <Input
        aria-label={gt("Title")}
        placeholder={gt("Title")}
        maxLength={240}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          setConfirmRemove(false);
        }}
      />
      <Textarea
        rows={9}
        aria-label={gt("Content")}
        placeholder={gt("Content")}
        maxLength={128000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      {collection === "documentation" && (
        <label className="flex flex-col gap-1 text-sm">
          <T>Import a text or Markdown file</T>
          <input
            type="file"
            accept=".txt,.md,.mdx,.rst,.adoc,text/plain,text/markdown"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              event.target.value = "";
              void perform(async () => {
                if (file.size > 512000)
                  throw new Error(gt("The entry limit is 128,000 characters."));
                const text = await file.text();
                if (text.length > 128000)
                  throw new Error(gt("The entry limit is 128,000 characters."));
                setTitle(file.name.slice(0, 240));
                setBody(text);
                setConfirmRemove(false);
              });
            }}
          />
        </label>
      )}
      <div className="flex justify-end gap-2">
        {titles.includes(title) && (
          <Button
            variant="destructive-outline"
            onClick={() => {
              if (!confirmRemove) {
                setConfirmRemove(true);
                return;
              }
              void perform(async () => {
                await call({ collection, action: "remove", title });
                clear();
                setTitles(await loadTitles(collection));
              });
            }}
          >
            {confirmRemove ? gt("Confirm removal") : gt("Remove")}
          </Button>
        )}
        <Button
          disabled={!title.trim() || !body.trim()}
          onClick={() =>
            void perform(async () => {
              await call({ collection, action: "save", title, text: body });
              setTitle(title.trim());
              setConfirmRemove(false);
              setTitles(await loadTitles(collection));
            })
          }
        >
          <T>Save</T>
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
