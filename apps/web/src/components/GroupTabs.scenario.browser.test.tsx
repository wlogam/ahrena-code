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
const solo = { ...threadWithHistory("solo-1", 1), title: "Solo thread" };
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

const CARDS_KEY = "t3code:group-tabs:expanded";
const cardsStorage = (): Disposable => ({
  [Symbol.dispose]: () => localStorage.removeItem(CARDS_KEY),
});
const chatHeader = () => document.querySelector<HTMLElement>("[data-chat-header]")!;
const headerHeight = () => chatHeader().getBoundingClientRect().height;

it("draws the tabs in the chat header's own row, with no bar above or below and the thread actions reachable", async () => {
  using _cards = cardsStorage();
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
  expect(page.getByRole("button", { name: "Show session cards" }).elements()).toHaveLength(1);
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

it("opens the cards inside the same header block, remembers it, and keeps the jumps and the close", async () => {
  using _cards = cardsStorage();
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes, solo], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  let collapsed = 0;
  const first = await mountAt("retro-1");
  try {
    collapsed = headerHeight();
    const toggle = page.getByRole("button", { name: "Show session cards" });
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    expect(localStorage.getItem(CARDS_KEY)).toBeNull();
    await userEvent.click(toggle);
    const strip = page.getByRole("tablist", { name: "Sessions in group Retro" });
    await expect.element(strip.getByRole("tab")).toHaveLength(4);
    expect(chatHeader().contains(strip.element())).toBe(true);
    expect(document.querySelectorAll("[data-group-tabs]")).toHaveLength(1);
    expect(headerHeight()).toBeGreaterThan(collapsed + 20);
    const card = strip.getByRole("tab", { name: /Cronograma web/ });
    const cardText = card.element().textContent ?? "";
    for (const part of ["Cronograma web", "render", "Ahrena", "Render scenarios"]) {
      expect(cardText).toContain(part);
    }
    expect(localStorage.getItem(CARDS_KEY)).toBe("true");

    await userEvent.keyboard("{Meta>}2{/Meta}");
    await vi.waitFor(() =>
      expect(first.router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/retro-2`),
    );
    await userEvent.click(strip.getByRole("button", { name: "Settle chat: Kick-off notas" }));
    await expect.element(strip.getByRole("tab")).toHaveLength(3);
  } finally {
    await first.app[Symbol.asyncDispose]();
  }

  await using again = (await mountAt("retro-1")).app;
  void again;
  const hide = page.getByRole("button", { name: "Hide session cards" });
  await expect.element(hide).toHaveAttribute("aria-expanded", "true");
  await userEvent.click(hide);
  await vi.waitFor(() => expect(Math.abs(headerHeight() - collapsed)).toBeLessThan(1));
  expect(localStorage.getItem(CARDS_KEY)).toBe("false");
});

it("opens the cards on a narrow screen too, where the selector stands in for the tabs", async () => {
  using _cards = cardsStorage();
  using _env = installFakeEnvironment([...retro, obsidian, obsidianNotes], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt("retro-1");
  await using _app = app;
  await page.viewport(520, 900);
  await expect.element(page.getByRole("button", { name: "Show session cards" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Show session cards" }));
  await expect
    .element(page.getByRole("tablist", { name: "Sessions in group Retro" }).getByRole("tab"))
    .toHaveLength(4);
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
  using _cards = cardsStorage();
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
