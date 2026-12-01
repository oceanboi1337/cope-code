import "~/index.css";
import { page } from "vite-plus/test/browser";
import { EnvironmentId, ProjectId, type KnowledgeInput } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { KnowledgeLibrary } from "./KnowledgeLibrary";

const library = vi.hoisted(() => new Map<string, string>());
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() =>
    async ({ input }: { input: { entry: KnowledgeInput } }) => {
      const { action, title = "", text = "", collection } = input.entry;
      const prefix = collection + "/";
      const key = prefix + title;
      if (action === "save") library.set(key, text);
      if (action === "remove") library.delete(key);
      const value =
        action === "list"
          ? [...library.keys()]
              .filter((k) => k.startsWith(prefix))
              .map((k) => k.slice(prefix.length))
          : action === "read"
            ? [library.get(key)]
            : [];
      return { _tag: "Success", value };
    }) as unknown as typeof import("~/state/use-atom-command").useAtomCommand,
}));

it("saves a project reference, switches collections, then reopens and removes it", async () => {
  await using screen = await render(
    <KnowledgeLibrary
      environmentId={EnvironmentId.make("local")}
      projectId={ProjectId.make("A")}
    />,
  );
  await screen.getByRole("button", { name: "Knowledge library" }).click();
  const title = page.getByRole("textbox", { name: "Title" });
  const content = page.getByRole("textbox", { name: "Content" });
  await title.fill("Deployment");
  await content.fill("The amber ring is first.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(page.getByRole("option", { name: "Deployment" })).toBeInTheDocument();
  await page.getByRole("button", { name: "Cross-project corrections" }).click();
  await expect.element(title).toHaveValue("");
  await expect.element(page.getByRole("option", { name: "Deployment" })).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Project docs" }).click();
  await page.getByRole("combobox").selectOptions("Deployment");
  await expect.element(content).toHaveValue("The amber ring is first.");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Confirm removal" }).click();
  await expect.element(page.getByRole("option", { name: "Deployment" })).not.toBeInTheDocument();
});
