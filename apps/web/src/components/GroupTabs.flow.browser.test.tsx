import "../index.css";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";
import "~/components/ChatView";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  CLAUDE_PROVIDER,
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

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the app is real above the wire; only its connection is the fake environment.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const shelfProbe = { listed: Infinity, visibleCounts: [] as number[], retries: 0 };

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the fake environment cannot page or fail the older settled shelf.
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
    groupTabsEnabled: true,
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
  await expect
    .element(
      page.elementLocator(soloGroupHeader(app)).getByRole("button", { name: "New chat in group" }),
    )
    .toBeVisible();
});

it("creates a session inside the group from the plus of a group with a single session", async () => {
  using _env = installFakeEnvironment(retroThreads().slice(0, 1), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER, CLAUDE_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`, ["retro-1"]);
  await using _app = app;
  expect(strip().elements()).toHaveLength(0);
  await expect.element(page.getByRole("heading", { name: "Spec do catálogo" })).toBeVisible();
  await userEvent.click(
    page.elementLocator(soloGroupHeader(app)).getByRole("button", { name: "New chat in group" }),
  );
  await userEvent.click(page.getByRole("menuitem", { name: "Claude session" }));
  await vi.waitFor(() => expect(path(router)).toMatch(/^\/draft\//));
  await vi.waitFor(() =>
    expect(getClientSettings().sidebarChatGroups[0]?.threadKeys).toHaveLength(2),
  );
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

const groupLine = (app: { container: HTMLElement }, threadId: string) =>
  app.container
    .querySelector(`[data-sidebar-row="${keyOf(threadId)}"]`)
    ?.querySelector<HTMLElement>('[data-testid="sidebar-row-group"]') ?? null;
const sortByMostRecent = async () => {
  await userEvent.click(page.getByRole("button", { name: "Sort" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: "Most recent" }));
};

it("shows each card's group on its last line under Most recent, and never by group", async () => {
  using _sort = sortStorage();
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`, ["retro-1", "retro-2"]);
  await using _app = app;
  await vi.waitFor(() => expect(sidebarRow(app, "retro-1")).not.toBeNull());
  expect(app.container.querySelectorAll('[data-testid="sidebar-row-group"]')).toHaveLength(0);
  await sortByMostRecent();
  await vi.waitFor(() => expect(groupLine(app, "retro-1")).not.toBeNull());
  const card = sidebarRow(app, "retro-1")!;
  expect(groupLine(app, "retro-1")!.textContent).toBe("Retro");
  expect(groupLine(app, "retro-1")!.querySelector("svg")).not.toBeNull();
  // The group is the card's last line, below the title and metadata.
  expect(card.querySelector(":scope > div:last-child > :last-child")).toBe(
    groupLine(app, "retro-1"),
  );
  expect(groupLine(app, "retro-2")!.textContent).toBe("Retro");
  expect(groupLine(app, "retro-3")).toBeNull();
  expect(groupLine(app, "retro-4")).toBeNull();
});

it("heads Most recent with its count and a plus that starts a session in no group", async () => {
  using _sort = sortStorage();
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER, CLAUDE_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  const newInNoGroup = page.getByRole("button", { name: "New chat with no group" });
  expect(newInNoGroup.elements()).toHaveLength(0);
  await sortByMostRecent();
  await expect.element(newInNoGroup).toBeVisible();
  const header = newInNoGroup.element().closest("li")!;
  expect(header.textContent).toBe("Most recent4");
  await userEvent.click(newInNoGroup);
  expect(
    page
      .getByRole("menuitem")
      .elements()
      .map((item) => item.textContent),
  ).toEqual(["Claude session", "Codex session"]);
  await userEvent.click(page.getByRole("menuitem", { name: "Codex session" }));
  await vi.waitFor(() => expect(path(router)).toMatch(/^\/draft\//));
  await vi.waitFor(() => expect(draftProvider(router)).toBe("codex"));
  expect(getClientSettings().sidebarChatGroups).toEqual([
    {
      id: "retro",
      name: "Retro",
      collapsed: false,
      threadKeys: ["retro-1", "retro-2", "retro-3", "retro-4"].map(keyOf),
    },
  ]);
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

const newSessionFromStrip = async (app: { container: HTMLElement }, item: string) => {
  const stripRoot = app.container.ownerDocument.querySelector<HTMLElement>("[data-group-tabs]")!;
  await userEvent.click(
    page.elementLocator(stripRoot).getByRole("button", { name: "New chat in group" }),
  );
  await userEvent.click(page.getByRole("menuitem", { name: item }));
};
const soloGroupHeader = (app: { container: HTMLElement }) =>
  app.container.ownerDocument.querySelector<HTMLElement>("[data-group-tabs]")!;
const draftProvider = (router: { state: { location: { pathname: string } } }) => {
  const draftId = path(router).replace("/draft/", "");
  return useComposerDraftStore.getState().getComposerDraft(draftId as never)?.activeProvider;
};

it.each([
  ["Claude session", "claudeAgent"],
  ["Codex session", "codex"],
] as const)("creates a %s inside the group from the strip's plus", async (item, provider) => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER, CLAUDE_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await newSessionFromStrip(app, item);
  await vi.waitFor(() => expect(path(router)).toMatch(/^\/draft\//));
  await vi.waitFor(() =>
    expect(getClientSettings().sidebarChatGroups[0]?.threadKeys).toHaveLength(5),
  );
  await vi.waitFor(() => expect(draftProvider(router)).toBe(provider));
});

it("keeps Codex session off when Codex is not installed on the session's environment", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CLAUDE_PROVIDER, { ...CODEX_PROVIDER, installed: false, status: "error" }],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  const stripRoot = app.container.ownerDocument.querySelector<HTMLElement>("[data-group-tabs]")!;
  await userEvent.click(
    page.elementLocator(stripRoot).getByRole("button", { name: "New chat in group" }),
  );
  const codex = page.getByRole("menuitem", { name: /Codex session/ });
  await expect.element(codex).toHaveAttribute("aria-disabled", "true");
  await expect.element(codex).toHaveTextContent("Codex sessionCodex not installed");
  await userEvent.click(codex, { force: true });
  expect(path(router)).toBe(`/${ENVIRONMENT_ID}/retro-1`);
});

it("opens the terminal drawer of the open session from the strip's plus", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER, CLAUDE_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await newSessionFromStrip(app, "Terminal");
  await vi.waitFor(() =>
    expect(
      useTerminalUiStateStore.getState().terminalUiStateByThreadKey[keyOf("retro-1")]?.terminalOpen,
    ).toBe(true),
  );
});

it("gives the group header in the sidebar the same menu, without a terminal", async () => {
  using _env = installFakeEnvironment(retroThreads(), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER, CLAUDE_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  const header = app.container.querySelector<HTMLElement>(
    '[data-sidebar-row="chat-group:retro"]',
  )!.parentElement!;
  await userEvent.click(
    page.elementLocator(header).getByRole("button", { name: "New chat in group" }),
  );
  expect(
    page
      .getByRole("menuitem")
      .elements()
      .map((item) => item.textContent),
  ).toEqual(["Claude session", "Codex session"]);
  await userEvent.click(page.getByRole("menuitem", { name: "Codex session" }));
  await vi.waitFor(() => expect(path(router)).toMatch(/^\/draft\//));
  await vi.waitFor(() => expect(draftProvider(router)).toBe("codex"));
  await vi.waitFor(() =>
    expect(getClientSettings().sidebarChatGroups[0]?.threadKeys).toHaveLength(5),
  );
});

const openSettled = async () => {
  await userEvent.click(page.getByRole("button", { name: "More status filters" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: /Settled/ }));
};
const sidebarRow = (app: { container: HTMLElement }, threadId: string) =>
  app.container.querySelector<HTMLElement>(`[data-sidebar-row="${keyOf(threadId)}"]`);
const olderThreads = (count: number): FakeThread[] =>
  Array.from({ length: count }, (_, index) => ({
    ...threadWithHistory(`old-${String(index).padStart(2, "0")}`, 1),
    title: `Old ${index}`,
    settled: true as const,
  }));
const oldRows = (app: { container: HTMLElement }) =>
  app.container.querySelectorAll(`[data-sidebar-row^="${ENVIRONMENT_ID}:old-"]`).length;

it("lists settled sessions only from More, Settled, and leaves the main screen where it is", async () => {
  using _env = installFakeEnvironment(retroThreads(["retro-2", "retro-3"]), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { router, app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await expect.element(page.getByRole("button", { name: "More status filters" })).toBeVisible();
  expect(sidebarRow(app, "retro-2")).toBeNull();
  await openSettled();
  await vi.waitFor(() => expect(sidebarRow(app, "retro-2")).not.toBeNull());
  expect(sidebarRow(app, "retro-3")).not.toBeNull();
  await vi.waitFor(() => expect(sidebarRow(app, "retro-1")).toBeNull());
  expect(path(router)).toBe(`/${ENVIRONMENT_ID}/retro-1`);
  await expect
    .element(page.getByRole("button", { name: "Settled sessions" }))
    .not.toBeInTheDocument();
  await userEvent.click(page.getByRole("tab", { name: /^All/ }));
  await vi.waitFor(() => expect(sidebarRow(app, "retro-2")).toBeNull());
  expect(sidebarRow(app, "retro-1")).not.toBeNull();
});

it("unsettles a row of the Settled list, which leaves it", async () => {
  using _env = installFakeEnvironment(retroThreads(["retro-2", "retro-3"]), {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await openSettled();
  await vi.waitFor(() => expect(sidebarRow(app, "retro-2")).not.toBeNull());
  const row = page.elementLocator(sidebarRow(app, "retro-2")!);
  await userEvent.hover(row);
  await userEvent.click(row.getByRole("button", { name: "Unsettle thread" }));
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "thread.unsettle"),
    ).toMatchObject([{ threadId: "retro-2" }]),
  );
  await vi.waitFor(() => expect(sidebarRow(app, "retro-2")).toBeNull());
  expect(sidebarRow(app, "retro-3")).not.toBeNull();
});

it("files settled sessions by group or folder, or lists them by when they were settled", async () => {
  using _sort = sortStorage();
  const settledAt = (iso: string) => DateTime.makeUnsafe(iso);
  const settledNotes: Record<string, string> = {
    "retro-2": "2026-03-17T13:00:00.000Z",
    "retro-3": "2026-03-17T11:00:00.000Z",
  };
  const retro = retroThreads().map((thread): FakeThread => {
    const at = settledNotes[thread.id];
    return at === undefined ? thread : { ...thread, settled: true, settledAt: settledAt(at) };
  });
  using _env = installFakeEnvironment(
    [
      ...retro,
      {
        ...threadWithHistory("free-s", 1),
        title: "Loose settled",
        settled: true,
        settledAt: settledAt("2026-03-17T12:00:00.000Z"),
      },
    ],
    { acceptCommands: true, providers: [CODEX_PROVIDER] },
  );
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  const order = () =>
    [...app.container.querySelectorAll<HTMLElement>("[data-sidebar-row]")]
      .map((row) => row.dataset.sidebarRow ?? "")
      .filter((id) => ["retro-2", "retro-3", "free-s"].some((thread) => id === keyOf(thread)))
      .map((id) => id.split(":")[1]);
  await openSettled();
  await vi.waitFor(() => expect(order()).toEqual(["retro-2", "retro-3", "free-s"]));
  const groupHeader = () => app.container.querySelector('[data-sidebar-row="chat-group:retro"]');
  expect(groupHeader()).not.toBeNull();
  expect(
    [...app.container.querySelectorAll("li")].some((item) => item.textContent === "render1"),
  ).toBe(true);

  await userEvent.click(page.getByRole("button", { name: "Sort" }));
  await userEvent.click(page.getByRole("menuitemradio", { name: "Recently settled" }));
  await vi.waitFor(() => expect(order()).toEqual(["retro-2", "free-s", "retro-3"]));
  await vi.waitFor(() => expect(groupHeader()).toBeNull());
  expect(localStorage.getItem(SORT_KEY)).toBe('"recent"');
});

it("pages older settled sessions with Show more", async () => {
  using _env = installFakeEnvironment([...retroThreads(), ...olderThreads(14)], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await openSettled();
  await expect.element(page.getByRole("button", { name: "Show 4 more" })).toBeVisible();
  expect(oldRows(app)).toBe(10);
  await userEvent.click(page.getByRole("button", { name: "Show 4 more" }));
  await vi.waitFor(() => expect(oldRows(app)).toBe(14));
  expect(page.getByRole("button", { name: /^Show \d+ more$/ }).elements()).toHaveLength(0);
});

it("retries a failed page from Show more without asking for another one", async () => {
  Object.assign(shelfProbe, { listed: 10, visibleCounts: [], retries: 0 });
  using _probe = { [Symbol.dispose]: () => Object.assign(shelfProbe, { listed: Infinity }) };
  using _env = installFakeEnvironment([...retroThreads(), ...olderThreads(14)], {
    acceptCommands: true,
    providers: [CODEX_PROVIDER],
  });
  const { app } = await mountAt(`/${ENVIRONMENT_ID}/retro-1`);
  await using _app = app;
  await openSettled();
  await userEvent.click(page.getByRole("button", { name: "Show 4 more" }));
  const retry = page.getByRole("button", { name: "Could not load older threads. Retry" });
  await expect.element(retry).toBeVisible();
  const asked = Math.max(...shelfProbe.visibleCounts);
  await userEvent.click(retry);
  await vi.waitFor(() => expect(shelfProbe.retries).toBeGreaterThan(0));
  expect(Math.max(...shelfProbe.visibleCounts)).toBe(asked);
  expect(oldRows(app)).toBe(10);
});
