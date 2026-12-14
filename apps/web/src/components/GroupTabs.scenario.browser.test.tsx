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
const obsidian = { ...threadWithHistory("mac-1", 1), title: "Obsidian vault" };
const obsidianNotes = { ...threadWithHistory("mac-2", 1), title: "Obsidian notes" };
const keyOf = (thread: { readonly id: string }) => `${ENVIRONMENT_ID}:${thread.id}`;

async function mountAt(threadId: string) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarChatGroupsEnabled: true,
    sidebarChatGroups: [
      {
        id: "mac",
        name: "Mac",
        collapsed: false,
        threadKeys: [obsidian, obsidianNotes].map(keyOf),
      },
      { id: "retro", name: "Retro", collapsed: false, threadKeys: retro.map(keyOf) },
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

it("shows the group's strip, switches, jumps by number, settles from the tab and finds it in Settled sessions", async () => {
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt("retro-1");
  await using _app = app;
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  const pathname = () => router.state.location.pathname;
  const strip = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(strip.getByRole("tab")).toHaveLength(4);
  await expect
    .element(strip.getByRole("tab", { name: "Spec do catálogo" }))
    .toHaveAttribute("aria-selected", "true");

  await expect.element(page.getByRole("navigation").first()).toBeVisible();
  await expect.element(page.getByRole("main")).toBeVisible();
  const region = page.getByRole("region", { name: "Group sessions" });
  await expect.element(region.getByRole("tablist")).toBeVisible();
  await expect.element(region.getByRole("button", { name: "New chat in group" })).toBeVisible();
  expect(
    [...document.querySelectorAll<HTMLElement>("[data-group-tabs] button")].filter(
      (button) => !button.getAttribute("aria-label") && !button.textContent?.trim(),
    ),
  ).toEqual([]);

  await userEvent.click(strip.getByRole("tab", { name: "Cronograma web" }));
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-2`));

  document
    .querySelector<HTMLElement>('[data-workspace-area="sidebar"] [data-sidebar-row]')
    ?.focus();
  await userEvent.keyboard("{F6}");
  await expect.element(strip.getByRole("tab", { name: "Cronograma web" })).toHaveFocus();
  await userEvent.keyboard("{F6}");
  await vi.waitFor(() =>
    expect(document.activeElement?.closest('[data-workspace-area="conversation"]')).not.toBeNull(),
  );
  await userEvent.keyboard("{Shift>}{F6}{/Shift}");
  await expect.element(strip.getByRole("tab", { name: "Cronograma web" })).toHaveFocus();

  await userEvent.keyboard("{Meta>}3{/Meta}");
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-3`));
  const visited: string[] = [];
  const stop = router.subscribe("onResolved", () => visited.push(pathname()));
  await userEvent.keyboard("{Meta>}5{/Meta}");
  await userEvent.keyboard("{Meta>}9{/Meta}");
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-4`));
  await vi.waitFor(() => expect(visited).toEqual([`/${ENVIRONMENT_ID}/retro-4`]));
  stop();
  await userEvent.keyboard("{Meta>}3{/Meta}");
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-3`));

  await userEvent.click(strip.getByRole("button", { name: "Settle chat: Kick-off notas" }));
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-2`));
  await expect.element(strip.getByRole("tab")).toHaveLength(3);
  await expect.element(strip.getByRole("tab", { name: "Kick-off notas" })).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "Settled sessions" }));
  await vi.waitFor(() => expect(pathname()).toBe("/settled"));
  await expect
    .element(page.getByRole("button", { name: "Kick-off notas", exact: true }))
    .toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Unsettle: Kick-off notas" }));
  await expect.element(page.getByText("No settled sessions")).toBeVisible();
});

it("opens the group's latest session from its name in the sidebar", async () => {
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt("mac-1");
  await using _app = app;
  await userEvent.click(page.getByRole("button", { name: /^Retro/ }));
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toMatch(new RegExp(`^/${ENVIRONMENT_ID}/retro-`)),
  );
});
