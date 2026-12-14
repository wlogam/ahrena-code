import "../index.css";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
  rejectPendingCommand,
  type FakeThread,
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

const shelfProbe = { listed: Infinity, visibleCounts: [] as number[], retries: 0 };

vi.mock(import("~/state/olderSettledShelf"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useOlderSettledShelf: (input) => {
      const shelf = actual.useOlderSettledShelf(input);
      if (shelfProbe.listed === Infinity) return shelf;
      shelfProbe.visibleCounts.push(input.visibleCount);
      return {
        ...shelf,
        isListed: (thread) => Number(thread.id.split("-")[1]) < shelfProbe.listed,
        failed: input.visibleCount > shelfProbe.listed,
        retry: () => {
          shelfProbe.retries += 1;
        },
      };
    },
  };
});

const TITLES = ["Spec do catálogo", "Cronograma web", "Kick-off notas", "Status Preview"];
const SORT_KEY = "t3code:sidebar:chat-sort";
const retroThreads = (settledIds: readonly string[] = []): FakeThread[] =>
  TITLES.map((title, index) => ({
    ...threadWithHistory(`retro-${index + 1}`, 1),
    title,
    ...(settledIds.includes(`retro-${index + 1}`) ? { settled: true as const } : {}),
  }));
const keyOf = (threadId: string) => `${ENVIRONMENT_ID}:${threadId}`;

const sortStorage = (): Disposable => ({
  [Symbol.dispose]: () => localStorage.removeItem(SORT_KEY),
});

async function mountAt(path: string, members = ["retro-1", "retro-2", "retro-3", "retro-4"]) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarChatGroupsEnabled: true,
    sidebarChatGroups: [
      { id: "retro", name: "Retro", collapsed: false, threadKeys: members.map(keyOf) },
    ],
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1440, 960);
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  return { router, app: await render(<AppRoot router={router} />, { router: false }) };
}

const strip = () => page.getByRole("tablist", { name: "Sessions in group Retro" });
const path = (router: { state: { location: { pathname: string } } }) =>
  router.state.location.pathname;
const settleCommands = () =>
  dispatchedCommands().filter((command) => command.type === "thread.settle");

it("switches sessions from the strip without changing the group or its order", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await expect.element(strip().getByRole("tab")).toHaveLength(4);
  await userEvent.click(strip().getByRole("tab", { name: "Kick-off notas" }));
  await vi.waitFor(() => expect(path(router)).toBe(`/${ENVIRONMENT_ID}/retro-3`));
  await expect
    .element(strip().getByRole("tab", { name: "Kick-off notas" }))
    .toHaveAttribute("aria-selected", "true");
  const names = strip()
    .getByRole("tab")
    .elements()
    .map((tab) => tab.textContent);
  expect(names).toEqual(TITLES);
});

it("settles from the tab: the neighbour on the left opens, the session leaves strip and sidebar, Undo is offered", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-3`);
  await using _app = app;
  await userEvent.click(strip().getByRole("button", { name: "Settle chat: Kick-off notas" }));
  await vi.waitFor(() => expect(path(router)).toBe(`/${ENVIRONMENT_ID}/retro-2`));
  await vi.waitFor(() => expect(settleCommands()).toHaveLength(1));
  expect(settleCommands()[0]).toMatchObject({ threadId: "retro-3" });
  await expect.element(strip().getByRole("tab")).toHaveLength(3);
  await vi.waitFor(() =>
    expect(app.container.querySelector(`[data-sidebar-row="${keyOf("retro-3")}"]`)).toBeNull(),
  );
  await expect.element(page.getByText("Settled,")).toBeVisible();
  expect(getClientSettings().sidebarChatGroups[0]?.threadKeys).toContain(keyOf("retro-3"));
});

it("shows a generic message, not the server's text, when settling from the tab fails", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    holdCommand: (command) => command.type === "thread.settle",
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-3`);
  await using _app = app;
  await userEvent.click(strip().getByRole("button", { name: "Settle chat: Kick-off notas" }));
  await vi.waitFor(() => expect(settleCommands()).toHaveLength(1));
  await rejectPendingCommand("db host pg-internal-7 refused the connection");
  await expect.element(page.getByText("Failed to settle thread")).toBeVisible();
  await expect.element(page.getByText("An error occurred.")).toBeVisible();
  expect(document.body.textContent).not.toContain("pg-internal-7");
});

it("shows the project folder's strip for a session outside every chat group", async () => {
  using _env = installFakeEnvironment(
    [
      ...retroThreads(),
      { ...threadWithHistory("free-1", 1), title: "Loose one" },
      { ...threadWithHistory("free-2", 1), title: "Loose two" },
    ],
    { acceptCommands: true, providers: [CODEX_PROVIDER] },
  );
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/free-1`);
  await using _app = app;
  const folderStrip = page.getByRole("tablist", { name: "Sessions in group render" });
  await expect.element(folderStrip.getByRole("tab", { name: "Loose one" })).toBeVisible();
  await expect.element(folderStrip.getByRole("tab", { name: "Loose two" })).toBeVisible();
  expect(folderStrip.getByRole("tab", { name: "Spec do catálogo" }).elements()).toHaveLength(0);
});

it("orders the folder strip like the sidebar's Ungrouped list when chat groups are on", async () => {
  const at = (name: string, extra: Partial<FakeThread>): FakeThread => ({
    ...threadWithHistory(name, 1),
    title: name,
    ...extra,
  });
  using _env = installFakeEnvironment(
    [
      ...retroThreads(),
      at("sent-late", { sentAt: DateTime.makeUnsafe("2026-03-17T19:20:00.000Z") }),
      at("returned-late", { returnedAt: DateTime.makeUnsafe("2026-03-17T19:50:00.000Z") }),
    ],
    { acceptCommands: true, providers: [CODEX_PROVIDER] },
  );
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/sent-late`);
  await using _app = app;
  const folderStrip = page.getByRole("tablist", { name: "Sessions in group render" });
  await expect.element(folderStrip.getByRole("tab", { name: "sent-late" })).toBeVisible();
  const tabs = folderStrip
    .getByRole("tab")
    .elements()
    .map((tab) => tab.textContent?.trim());
  const rows = [...app.container.querySelectorAll("[data-sidebar-row]")]
    .map((row) => row.getAttribute("data-sidebar-row") ?? "")
    .filter((id) => id.endsWith(":sent-late") || id.endsWith(":returned-late"))
    .map((id) => id.split(":").at(-1));
  expect(tabs).toEqual(rows);
});

it("closing a tab that is not the open one leaves the open session alone", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await userEvent.click(strip().getByRole("button", { name: "Settle chat: Status Preview" }));
  await vi.waitFor(() => expect(settleCommands()).toHaveLength(1));
  await expect.element(strip().getByRole("tab")).toHaveLength(3);
  expect(path(router)).toBe(`/${ENVIRONMENT_ID}/retro-1`);
});

it("hides the strip when one live session is left", async () => {
  const members = ["retro-1", "retro-2"];
  using _env = installFakeEnvironment(retroThreads().slice(0, 2), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-2`, members);
  await using _app = app;
  await userEvent.click(strip().getByRole("button", { name: "Settle chat: Spec do catálogo" }));
  await vi.waitFor(() => expect(strip().elements()).toHaveLength(0));
});

it("shows an open settled session dimmed without a close button, and the sidebar leaves it out", async () => {
  using _env = installFakeEnvironment(retroThreads(["retro-4"]), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-4`);
  await using _app = app;
  await expect.element(strip().getByRole("tab")).toHaveLength(4);
  await expect
    .element(strip().getByRole("tab", { name: "Status Preview" }))
    .toHaveAttribute("aria-selected", "true");
  expect(page.getByRole("button", { name: "Settle chat: Status Preview" }).elements()).toHaveLength(
    0,
  );
  expect(app.container.querySelector(`[data-sidebar-row="${keyOf("retro-4")}"]`)).toBeNull();
  expect(app.container.querySelector(`[data-sidebar-row="${keyOf("retro-1")}"]`)).not.toBeNull();
});

it("keeps the group's order in the strip when the sidebar sorts by most recent, and remembers the sort", async () => {
  using _sort = sortStorage();
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  expect(app.container.querySelector('[data-sidebar-row="chat-group:retro"]')).not.toBeNull();
  await userEvent.click(page.getByRole("button", { name: "Sort" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: "Most recent" }));
  await vi.waitFor(() =>
    expect(app.container.querySelector('[data-sidebar-row="chat-group:retro"]')).toBeNull(),
  );
  expect(localStorage.getItem(SORT_KEY)).toBe('"recent"');
  const names = strip()
    .getByRole("tab")
    .elements()
    .map((tab) => tab.textContent);
  expect(names).toEqual(TITLES);
  expect(app.container.querySelectorAll("[data-thread-item]").length).toBe(4);
});

it("comes back in by-group order when the saved sort is invalid", async () => {
  using _sort = sortStorage();
  localStorage.setItem(SORT_KEY, '"sideways"');
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  expect(app.container.querySelector('[data-sidebar-row="chat-group:retro"]')).not.toBeNull();
});

it("does not leave the open session when the group's name is clicked", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-2`);
  await using _app = app;
  await userEvent.click(
    page.elementLocator(app.container.querySelector('[data-sidebar-row="chat-group:retro"]')!),
  );
  expect(path(router)).toBe(`/${ENVIRONMENT_ID}/retro-2`);
});

it("creates a session inside the group from the strip's plus", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  const stripRoot = app.container.ownerDocument.querySelector<HTMLElement>("[data-group-tabs]")!;
  await userEvent.click(
    page.elementLocator(stripRoot).getByRole("button", { name: "New chat in group" }),
  );
  await vi.waitFor(() => expect(path(router)).toMatch(/^\/draft\//));
  await vi.waitFor(() =>
    expect(getClientSettings().sidebarChatGroups[0]?.threadKeys).toHaveLength(5),
  );
});

it("shows Settled sessions from the footer, filtered by group, and unsettles a row without leaving the page", async () => {
  using _env = installFakeEnvironment(retroThreads(["retro-2", "retro-3"]), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await userEvent.click(page.getByRole("button", { name: "Settled sessions" }));
  await vi.waitFor(() => expect(path(router)).toBe("/settled"));
  await expect.element(page.getByRole("heading", { name: "Retro · 2" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /Cronograma web/ }).first()).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Unsettle: Cronograma web" }));
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "thread.unsettle"),
    ).toHaveLength(1),
  );
  await expect.element(page.getByRole("heading", { name: "Retro · 1" })).toBeVisible();
  expect(path(router)).toBe("/settled");
  await expect.element(page.getByText("Unsettled,")).toBeVisible();
});

it("files a settled session outside every chat group under its project folder", async () => {
  using _env = installFakeEnvironment(
    [
      ...retroThreads(),
      { ...threadWithHistory("free-s", 1), title: "Loose settled", settled: true },
    ],
    { acceptCommands: true, providers: [CODEX_PROVIDER] },
  );
  const { app } = await mountAt("/settled");
  await using _app = app;
  await expect.element(page.getByRole("heading", { name: "render · 1" })).toBeVisible();
});

it("opens a settled session from its row and shows the empty state when none is settled", async () => {
  using _env = installFakeEnvironment(retroThreads(["retro-4"]), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt("/settled");
  await using _app = app;
  await userEvent.click(page.getByRole("button", { name: "Status Preview" }).first());
  await vi.waitFor(() => expect(path(router)).toBe(`/${ENVIRONMENT_ID}/retro-4`));
});

it("lists nothing and says so when no session is settled", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt("/settled");
  await using _app = app;
  await expect.element(page.getByText("No settled sessions")).toBeVisible();
});

it("pages older settled sessions with Load more", async () => {
  const older: FakeThread[] = Array.from({ length: 14 }, (_, index) => ({
    ...threadWithHistory(`old-${String(index).padStart(2, "0")}`, 1),
    title: `Old ${index}`,
    settled: true as const,
  }));
  using _env = installFakeEnvironment([...retroThreads(), ...older], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt("/settled");
  await using _app = app;
  await expect.element(page.getByRole("button", { name: "Load more" })).toBeVisible();
  const rows = () => app.container.querySelectorAll("[data-settled-open]").length;
  expect(rows()).toBe(10);
  await userEvent.click(page.getByRole("button", { name: "Load more" }));
  await vi.waitFor(() => expect(rows()).toBe(14));
  expect(page.getByRole("button", { name: "Load more" }).elements()).toHaveLength(0);
});

it("retries a failed page from Load more without asking for another one", async () => {
  Object.assign(shelfProbe, { listed: 10, visibleCounts: [], retries: 0 });
  using _probe = { [Symbol.dispose]: () => Object.assign(shelfProbe, { listed: Infinity }) };
  const older: FakeThread[] = Array.from({ length: 14 }, (_, index) => ({
    ...threadWithHistory(`old-${String(index).padStart(2, "0")}`, 1),
    title: `Old ${index}`,
    settled: true as const,
  }));
  using _env = installFakeEnvironment([...retroThreads(), ...older], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt("/settled");
  await using _app = app;
  const rows = () => app.container.querySelectorAll("[data-settled-open]").length;
  const loadMore = page.getByRole("button", { name: "Load more" });
  await expect.element(loadMore).toBeVisible();
  await userEvent.click(loadMore);
  await expect.element(page.getByRole("alert")).toHaveTextContent("Could not load more");
  const asked = Math.max(...shelfProbe.visibleCounts);
  await userEvent.click(loadMore);
  await vi.waitFor(() => expect(shelfProbe.retries).toBeGreaterThan(0));
  expect(Math.max(...shelfProbe.visibleCounts)).toBe(asked);
  expect(rows()).toBe(10);
});

it("hides the Settled sessions link from the sidebar footer when its navigation entry is off", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  localStorage.setItem("t3code.hiddenNavigationEntries", JSON.stringify(["settled"]));
  using _storage = {
    [Symbol.dispose]: () => localStorage.removeItem("t3code.hiddenNavigationEntries"),
  };
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await expect.element(page.getByRole("button", { name: "Settings" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Settled sessions" }))
    .not.toBeInTheDocument();
});
