import "../index.css";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { type Locator, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests, persistClientSettingsUpdate } from "~/hooks/useSettings";
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
import { getRouter } from "~/router";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the app is real above the wire; only its connection is the fake environment.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the drag region exists only in the desktop shell, which scenarios cannot cover.
vi.mock(import("~/env"), async (original) => ({ ...(await original()), isElectron: true }));

const TITLES = ["Spec do catálogo", "Cronograma web", "Kick-off notas", "Status Preview"];
const retro = TITLES.map((title, index) => ({
  ...threadWithHistory(`retro-${index + 1}`, 1),
  title,
}));
const obsidian = { ...threadWithHistory("mac-1", 1), title: "Obsidian vault" };
const solo = { ...threadWithHistory("solo-1", 1), title: "Solo thread" };
const obsidianNotes = { ...threadWithHistory("mac-2", 1), title: "Obsidian notes" };
const keyOf = (thread: { readonly id: string }) => `${ENVIRONMENT_ID}:${thread.id}`;

function groupSettings(groupTabsEnabled: boolean) {
  return {
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarChatGroupsEnabled: true,
    groupTabsEnabled,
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
  };
}

async function mountAt(threadId: string, groupTabsEnabled = true) {
  __setClientSettingsForTests(groupSettings(groupTabsEnabled));
  await page.viewport(1440, 960);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${threadId}`] }),
  );
  await router.load();
  return { router, app: await render(<AppRoot router={router} />, { router: false }) };
}

// The sidebar ignores pointer presses on a row the initial load just moved; keys always land.
async function pressEnterOn(target: Locator) {
  await act(() => target.element().focus());
  await userEvent.keyboard("{Enter}");
}

it("keeps the header, status row and group headers as they were while group tabs are off", async () => {
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt("retro-1", false);
  await using _app = app;
  const header = page.getByRole("button", { name: "Thread actions for Spec do catálogo" });
  await expect.element(header).toBeVisible();
  await expect.element(header.getByRole("heading", { name: "Spec do catálogo" })).toBeVisible();
  expect(document.querySelector("[data-group-tabs]")).toBeNull();
  await expect
    .element(page.getByRole("region", { name: "Group sessions" }))
    .not.toBeInTheDocument();

  const status = page.getByRole("toolbar", { name: "Thread status" });
  await expect.element(status).toBeVisible();
  await expect.element(page.getByRole("tab", { name: /^All/ })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Sort" })).not.toBeInTheDocument();
  expect(document.querySelector("[data-sidebar-toggle-for]")).toBeNull();

  const retroHeader = page.getByRole("button", { name: /^Retro/ });
  await pressEnterOn(retroHeader);
  await expect.element(retroHeader).toHaveAttribute("aria-expanded", "false");
  expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/retro-1`);
  await pressEnterOn(retroHeader);
  await expect.element(retroHeader).toHaveAttribute("aria-expanded", "true");

  await userEvent.click(page.getByRole("button", { name: "New chat in group" }).first());
  await expect.element(page.getByRole("menuitem").first()).toBeVisible();
  await expect
    .element(page.getByRole("menuitem", { name: "Claude session" }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");

  await act(() =>
    persistClientSettingsUpdate((current) => ({ ...current, groupTabsEnabled: true })),
  );
  const strip = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(strip.getByRole("tab")).toHaveLength(4);
  await expect.element(page.getByRole("tab", { name: /^All/ })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Sort" })).toBeVisible();
});

it("shows the group's strip, switches, jumps by number, and settles from the tab", async () => {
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

  const mod = isMacPlatform(navigator.platform) ? "Meta" : "Control";
  const pressMod = (digit: number) => userEvent.keyboard(`{${mod}>}${digit}{/${mod}}`);
  await pressMod(3);
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-3`));
  const visited: string[] = [];
  const stop = router.subscribe("onResolved", () => visited.push(pathname()));
  await pressMod(5);
  await pressMod(9);
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-4`));
  await vi.waitFor(() => expect(visited).toEqual([`/${ENVIRONMENT_ID}/retro-4`]));
  stop();
  await pressMod(3);
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-3`));

  await userEvent.click(strip.getByRole("button", { name: "Settle chat: Kick-off notas" }));
  await vi.waitFor(() => expect(pathname()).toBe(`/${ENVIRONMENT_ID}/retro-2`));
  await expect.element(strip.getByRole("tab")).toHaveLength(3);
  await expect.element(strip.getByRole("tab", { name: "Kick-off notas" })).not.toBeInTheDocument();
});

it("opens the group's latest session from its name in the sidebar", async () => {
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt("mac-1");
  await using _app = app;
  await pressEnterOn(page.getByRole("button", { name: /^Retro/ }));
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toMatch(new RegExp(`^/${ENVIRONMENT_ID}/retro-`)),
  );
});

const chatHeader = () => document.querySelector<HTMLElement>("[data-chat-header]")!;
const headerHeight = () => chatHeader().getBoundingClientRect().height;

it("draws the tabs in the chat header's own row, with no bar above or below and the thread actions reachable", async () => {
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes, solo], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt("retro-1");
  await using _app = app;
  const strip = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(strip).toBeVisible();
  expect(chatHeader().contains(strip.element())).toBe(true);
  const bars = [...document.querySelectorAll("[data-group-tabs]")];
  expect(bars).toHaveLength(1);
  expect(chatHeader().contains(bars[0]!)).toBe(true);
  expect(chatHeader().nextElementSibling?.matches("[data-group-tabs]")).toBe(false);
  expect(chatHeader().previousElementSibling?.matches("[data-group-tabs]") ?? false).toBe(false);
  const actions = page.getByRole("button", { name: "Thread actions for Spec do catálogo" });
  await expect.element(actions).toBeVisible();
  expect(chatHeader().contains(actions.element())).toBe(true);
  expect(actions.element().closest("[data-group-tab-id]")).not.toBeNull();
  const withStrip = headerHeight();

  await router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: "solo-1" },
  });
  await expect
    .element(page.getByRole("button", { name: "Thread actions for Solo thread" }))
    .toBeVisible();
  expect(document.querySelector("[data-group-tabs]")).toBeNull();
  expect(Math.abs(headerHeight() - withStrip)).toBeLessThan(1);
});

it("shows a tab's project, machine and agent on hover", async () => {
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes, solo], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt("retro-1");
  await using _app = app;
  const strip = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(strip.getByRole("tab")).toHaveLength(4);
  await userEvent.hover(strip.getByRole("tab", { name: /Cronograma web/ }));
  const hover = () => document.querySelector('[data-slot="tooltip-popup"]');
  await vi.waitFor(() => expect(hover()).not.toBeNull(), { timeout: 3_000 });
  const hoverText = hover()?.textContent ?? "";
  for (const part of ["Cronograma web", "render", "Ahrena", "Render scenarios"]) {
    expect(hoverText).toContain(part);
  }
});

it("keeps the origin badge of a delegated session beside the tabs", async () => {
  const delegated = {
    ...retro[0]!,
    linkOrigin: { sessionId: "session-source", label: "Ahrena Code · mac", access: "full-access" },
  } as const;
  using _env = installFakeEnvironment([delegated, ...retro.slice(1), obsidian, obsidianNotes], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt("retro-1");
  await using _app = app;
  await expect
    .element(page.getByRole("tablist", { name: "Sessions in group Retro" }))
    .toBeVisible();
  await expect.element(page.getByText(/^From /)).toBeVisible();
});

it("returns focus to the thread actions when a rename opened from them ends with Escape", async () => {
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt("retro-1");
  await using _app = app;
  const actions = page.getByRole("button", { name: "Thread actions for Spec do catálogo" });
  await userEvent.click(actions);
  await userEvent.click(page.getByRole("menuitem", { name: "Rename thread" }));
  await expect.element(page.getByRole("textbox", { name: "Thread title" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("textbox", { name: "Thread title" })).not.toBeInTheDocument();
  await expect.element(actions).toHaveFocus();
});
