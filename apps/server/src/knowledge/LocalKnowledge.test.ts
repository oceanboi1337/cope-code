import { expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { manage, retrieve } from "./LocalKnowledge.ts";

it.effect(
  "isolates project passages, recalls corrections across projects, and replaces and removes saved contents",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* fs.makeTempDirectoryScoped();
      const doc = {
        collection: "documentation",
        action: "save",
        title: "Deployment guide",
        text: "The canary deploy uses the amber release ring.",
      } as const;
      yield* manage(directory, "A", doc);
      yield* manage(directory, "A", {
        collection: "corrections",
        action: "save",
        title: "Package manager",
        text: "Read the lockfile before installing dependencies.",
      });
      expect(
        yield* retrieve(directory, "A", "How does canary deployment work?", true),
      ).toHaveLength(1);
      expect(yield* retrieve(directory, "A", "canary", false)).toEqual([]);
      expect(yield* retrieve(directory, "B", "canary", true)).toEqual([]);
      expect(yield* retrieve(directory, "B", "lockfile", false)).toHaveLength(1);
      const longText = "Migrate traffic gradually. ".repeat(200);
      yield* manage(directory, "A", { ...doc, text: longText });
      expect(yield* retrieve(directory, "A", "canary", true)).toEqual([]);
      expect((yield* manage(directory, "A", { ...doc, action: "read" })).join("")).toBe(
        longText.trim(),
      );
      expect(
        yield* manage(directory, "A", { collection: "documentation", action: "list" }),
      ).toEqual([doc.title]);
      yield* manage(directory, "A", { ...doc, action: "remove" });
      expect(yield* retrieve(directory, "A", "traffic", true)).toEqual([]);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
