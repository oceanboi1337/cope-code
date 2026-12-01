// @effect-diagnostics nodeBuiltinImport:off - SQLite opens its sidecar synchronously in the same operation as the existence check.
import { ServerConfig } from "../config.ts";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import type { KnowledgeInput } from "@t3tools/contracts";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

class KnowledgeError extends Schema.TaggedError<KnowledgeError>()("KnowledgeError", {
  cause: Schema.Defect(),
}) {}

function openIndex(directory: string, writable: boolean) {
  const file = NodePath.join(directory, "local-knowledge.sqlite");
  if (!writable && !NodeFS.existsSync(file)) return undefined;
  const db = new NodeSqlite.DatabaseSync(file, { readOnly: !writable });
  try {
    db.exec("PRAGMA busy_timeout = 2000");
    if (writable) {
      db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(
        collection UNINDEXED, title, ordinal UNINDEXED, body, tokenize='porter unicode61'
      )`);
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

const commonWords = new Set(
  "a an and are as at be by can do for from how i in is it me my of on or our that the this to we what with you".split(
    " ",
  ),
);

export const retrieve = Effect.fn("LocalKnowledge.retrieve")(function* (
  directory: string,
  projectId: string,
  query: string,
  documentation: boolean,
) {
  return yield* Effect.try({
    catch: (cause) => new KnowledgeError({ cause }),
    try: () => {
      const terms = [
        ...new Set(
          query
            .slice(0, 4000)
            .toLowerCase()
            .match(/[\p{L}\p{N}]+/gu) ?? [],
        ),
      ]
        .filter((term) => !commonWords.has(term))
        .slice(0, 32);
      if (!terms.length) return [];
      const db = openIndex(directory, false);
      if (!db) return [];
      try {
        const select = db.prepare(`SELECT title, ordinal, body FROM passages
        WHERE passages MATCH ? AND collection = ? ORDER BY bm25(passages, 0, 3, 0, 1), rowid LIMIT ?`);
        const match = terms.map((term) => '"' + term + '"').join(" OR ");
        const collections = documentation
          ? ["corrections", "project:" + projectId]
          : ["corrections"];
        return collections.flatMap((collection) =>
          select
            .all(match, collection, collection === "corrections" ? 2 : 3)
            .map(
              (row) =>
                (collection === "corrections" ? "Saved correction" : "Project documentation") +
                " | " +
                row.title +
                " (§" +
                (Number(row.ordinal) + 1) +
                ")\n" +
                row.body,
            ),
        );
      } finally {
        db.close();
      }
    },
  });
});

export const manage = Effect.fn("LocalKnowledge.manage")(function* (
  directory: string,
  projectId: string,
  input: KnowledgeInput,
) {
  return yield* Effect.try({
    catch: (cause) => new KnowledgeError({ cause }),
    try: () => {
      const collection =
        input.collection === "documentation" ? "project:" + projectId : "corrections";
      const title = input.title?.trim();
      if (input.action !== "list" && !title) throw new Error("A title is required.");
      const content = input.text?.trim();
      if (input.action === "save" && !content) throw new Error("Text is required.");
      const db = openIndex(directory, input.action === "save" || input.action === "remove");
      if (!db) return [];
      try {
        if (input.action === "list") {
          const rows = db
            .prepare(
              "SELECT DISTINCT title FROM passages WHERE collection=? ORDER BY title LIMIT 100 OFFSET ?",
            )
            .all(collection, input.offset ?? 0);
          return rows.map((row) => String(row.title));
        }
        if (input.action === "read") {
          const rows = db
            .prepare(
              "SELECT body FROM passages WHERE collection=? AND title=? ORDER BY ordinal LIMIT 8 OFFSET ?",
            )
            .all(collection, title!, input.offset ?? 0);
          return rows.map((row) => String(row.body));
        }
        db.exec("BEGIN IMMEDIATE");
        const removed = db
          .prepare("DELETE FROM passages WHERE collection=? AND title=?")
          .run(collection, title!);
        if (input.action === "save") {
          const insert = db.prepare(
            "INSERT INTO passages(collection,title,ordinal,body) VALUES(?,?,?,?)",
          );
          let rest = content!;
          let ordinal = 0;
          while (rest.length) {
            let end = Math.min(rest.length, 1200);
            if (end < rest.length) {
              const boundary = Math.max(
                rest.lastIndexOf("\n", end - 1),
                rest.lastIndexOf(" ", end - 1),
              );
              if (boundary > 600) end = boundary + 1;
            }
            insert.run(collection, title!, ordinal++, rest.slice(0, end));
            rest = rest.slice(end);
          }
        }
        db.exec("COMMIT");
        return [
          input.action === "save" ? "Saved." : removed.changes ? "Removed." : "Entry not found.",
        ];
      } finally {
        db.close();
      }
    },
  });
});

export class TurnKnowledge extends Context.Reference<{
  readonly search: (
    projectId: string,
    query: string,
    documentation: boolean,
  ) => Effect.Effect<readonly string[], KnowledgeError>;
}>("t3/knowledge/TurnKnowledge", { defaultValue: () => ({ search: () => Effect.succeed([]) }) }) {}

export const layer = Layer.effect(
  TurnKnowledge,
  Effect.gen(function* () {
    const config = yield* ServerConfig;
    return {
      search: Effect.fn("TurnKnowledge.search")((projectId, query, documentation) =>
        retrieve(config.stateDir, projectId, query, documentation),
      ),
    };
  }),
);
