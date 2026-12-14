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

vi.mock(import("~/env"), async (original) => ({ ...(await original()), isElectron: true }));

const TITLES = ["Spec do catálogo", "Cronograma web", "Kick-off notas", "Status Preview"];
const retro = TITLES.map((title, index) => ({
  ...threadWithHistory(`retro-${index + 1}`, 1),
  title,
}));
const other = { ...threadWithHistory("mac-1", 1), title: "Obsidian vault" };
const keyOf = (threadId: string) => `${ENVIRONMENT_ID}:${threadId}`;
const pathOf = (router: { state: { location: { pathname: string } } }) =>
  router.state.location.pathname;

async function mountAt(
  threadId: string,
  members: readonly string[] = retro.map((thread) => thread.id),
) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarChatGroupsEnabled: true,
    sidebarChatGroups: [
      { id: "retro", name: "Retro", collapsed: false, threadKeys: members.map(keyOf) },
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

const environment = () =>
  installFakeEnvironment([...retro, other], { acceptCommands: true, providers: [CODEX_PROVIDER] });

it("goes to the nth tab of the group with mod+N, and mod+9 to the last", async () => {
  using _env = environment();
  const { router, app } = await mountAt("retro-1");
  await using _app = app;
  await expect
    .element(page.getByRole("tablist", { name: "Sessions in group Retro" }))
    .toBeVisible();
  await userEvent.keyboard("{Meta>}3{/Meta}");
  await vi.waitFor(() => expect(pathOf(router)).toBe(`/${ENVIRONMENT_ID}/retro-3`));
  await userEvent.keyboard("{Meta>}9{/Meta}");
  await vi.waitFor(() => expect(pathOf(router)).toBe(`/${ENVIRONMENT_ID}/retro-4`));
  await userEvent.keyboard("{Meta>}1{/Meta}");
  await vi.waitFor(() => expect(pathOf(router)).toBe(`/${ENVIRONMENT_ID}/retro-1`));
});

it("does nothing for a number past the last tab instead of jumping to a thread elsewhere in the sidebar", async () => {
  using _env = environment();
  const { router, app } = await mountAt("retro-1");
  await using _app = app;
  await expect
    .element(page.getByRole("tablist", { name: "Sessions in group Retro" }))
    .toBeVisible();
  const visited: string[] = [];
  const stop = router.subscribe("onResolved", () => visited.push(pathOf(router)));
  await userEvent.keyboard("{Meta>}5{/Meta}");
  await userEvent.keyboard("{Meta>}2{/Meta}");
  await vi.waitFor(() => expect(pathOf(router)).toBe(`/${ENVIRONMENT_ID}/retro-2`));
  stop();
  expect(visited).toEqual([`/${ENVIRONMENT_ID}/retro-2`]);
});

it("leaves mod+N to the sidebar's thread jump when no strip is shown", async () => {
  using _env = environment();
  const { router, app } = await mountAt("retro-1", ["retro-1"]);
  await using _app = app;
  await expect
    .element(page.getByRole("tablist", { name: "Sessions in group Retro" }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Meta>}2{/Meta}");
  await vi.waitFor(() => expect(pathOf(router)).not.toBe(`/${ENVIRONMENT_ID}/retro-1`));
});

it("stands aside for mod+N while a terminal has focus, so the key reaches the thread jump", async () => {
  using _env = environment();
  const { router, app } = await mountAt("retro-1");
  await using _app = app;
  await expect
    .element(page.getByRole("tablist", { name: "Sessions in group Retro" }))
    .toBeVisible();
  const terminal = document.createElement("div");
  terminal.tabIndex = 0;
  terminal.dataset.terminalOwner = "drawer";
  document.body.append(terminal);
  terminal.focus();
  await userEvent.keyboard("{Meta>}5{/Meta}");
  await vi.waitFor(() => expect(pathOf(router)).toBe(`/${ENVIRONMENT_ID}/mac-1`));
  terminal.remove();
});

it("puts the strip in the F6 cycle between the sidebar and the conversation, on the open tab", async () => {
  using _env = environment();
  const { router, app } = await mountAt("retro-2");
  await using _app = app;
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  const strip = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(strip).toBeVisible();
  const sidebarRow = document.querySelector<HTMLElement>(
    '[data-workspace-area="sidebar"] [data-sidebar-row]',
  );
  sidebarRow?.focus();
  await userEvent.keyboard("{F6}");
  await expect.element(strip.getByRole("tab", { name: "Cronograma web" })).toHaveFocus();
  await userEvent.keyboard("{F6}");
  await vi.waitFor(() =>
    expect(document.activeElement?.closest('[data-workspace-area="conversation"]')).not.toBeNull(),
  );
  await userEvent.keyboard("{Shift>}{F6}{/Shift}");
  await expect.element(strip.getByRole("tab", { name: "Cronograma web" })).toHaveFocus();
});
