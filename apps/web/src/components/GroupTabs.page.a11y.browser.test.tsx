import "../index.css";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
import { getRouter } from "~/router";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const TITLES = ["Spec do catálogo", "Cronograma web", "Kick-off notas", "Status Preview"];
const retro = TITLES.map((title, index) => ({
  ...threadWithHistory(`retro-${index + 1}`, 1),
  title,
}));

async function mountAt(threadId: string) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarChatGroupsEnabled: true,
    sidebarChatGroups: [
      {
        id: "retro",
        name: "Retro",
        collapsed: false,
        threadKeys: retro.map((thread) => `${ENVIRONMENT_ID}:${thread.id}`),
      },
    ],
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1440, 960);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${threadId}`] }),
  );
  await router.load();
  return { router, app: await render(<AppRoot router={router} />, { router: false }) };
}

const strip = () => page.getByRole("tablist", { name: "Sessions in group Retro" });

it("exposes the page's landmarks, the strip as a tablist and its controls by name", async () => {
  using _env = installFakeEnvironment(retro, { acceptCommands: true, providers: [CODEX_PROVIDER] });
  const { app } = await mountAt("retro-2");
  await using _app = app;
  await expect.element(strip()).toBeVisible();

  await expect.element(page.getByRole("navigation").first()).toBeVisible();
  await expect.element(page.getByRole("main")).toBeVisible();
  await expect.element(page.getByRole("region", { name: "Group sessions" })).toBeVisible();
  await expect
    .element(page.getByRole("region", { name: "Group sessions" }).getByRole("tablist"))
    .toBeVisible();

  const tabs = strip().getByRole("tab");
  await expect.element(tabs).toHaveLength(4);
  await expect
    .element(strip().getByRole("tab", { selected: true }))
    .toHaveTextContent("Cronograma web");
  for (const title of TITLES) {
    await expect.element(strip().getByRole("tab", { name: title })).toBeVisible();
    await expect
      .element(strip().getByRole("button", { name: `Settle chat: ${title}` }))
      .toBeInTheDocument();
  }
  await expect
    .element(
      page.getByRole("region", { name: "Group sessions" }).getByRole("button", {
        name: "New chat in group",
      }),
    )
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Settled sessions" })).toBeVisible();

  const unnamed = [...document.querySelectorAll<HTMLElement>("[data-group-tabs] button")].filter(
    (button) => !button.getAttribute("aria-label") && !button.textContent?.trim(),
  );
  expect(unnamed).toEqual([]);
});

it("moves focus between the tabs with the arrow keys, keeping only the open tab in the tab order", async () => {
  using _env = installFakeEnvironment(retro, { acceptCommands: true, providers: [CODEX_PROVIDER] });
  const { app } = await mountAt("retro-2");
  await using _app = app;
  const open = strip().getByRole("tab", { name: "Cronograma web" });
  await expect.element(open).toHaveAttribute("tabindex", "0");
  await expect
    .element(strip().getByRole("tab", { name: "Spec do catálogo" }))
    .toHaveAttribute("tabindex", "-1");
  (open.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(strip().getByRole("tab", { name: "Kick-off notas" })).toHaveFocus();
  await userEvent.keyboard("{End}");
  await expect.element(strip().getByRole("tab", { name: "Status Preview" })).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(strip().getByRole("tab", { name: "Spec do catálogo" })).toHaveFocus();
  await userEvent.keyboard("{Home}");
  await expect.element(strip().getByRole("tab", { name: "Spec do catálogo" })).toHaveFocus();
});

it("moves focus between the strip and the sidebar footer with F6", async () => {
  using _env = installFakeEnvironment(retro, { acceptCommands: true, providers: [CODEX_PROVIDER] });
  const { router, app } = await mountAt("retro-2");
  await using _app = app;
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  await expect.element(strip()).toBeVisible();
  const settled = page.getByRole("button", { name: "Settled sessions" });
  (settled.element() as HTMLElement).focus();
  await expect.element(settled).toHaveFocus();
  await userEvent.keyboard("{F6}");
  await expect.element(strip().getByRole("tab", { name: "Cronograma web" })).toHaveFocus();
  await userEvent.keyboard("{Shift>}{F6}{/Shift}");
  await vi.waitFor(() =>
    expect(document.activeElement?.closest('[data-workspace-area="sidebar"]')).not.toBeNull(),
  );
});
