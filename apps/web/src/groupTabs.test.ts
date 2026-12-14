import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { deriveGroupTabs, neighbourAfterClosing, type GroupTabsInput } from "./groupTabs";
import { makeThreadFixture, type ThreadFixtureOverrides } from "./test-fixtures";

const ENV = EnvironmentId.make("local");
const NOW = "2026-12-10T12:00:00.000Z";
const chat = (id: string, overrides: ThreadFixtureOverrides = {}) =>
  makeThreadFixture({ id: ThreadId.make(id), environmentId: ENV, title: id, ...overrides });
const keyOf = (id: string) => scopedThreadKey(scopeThreadRef(ENV, ThreadId.make(id)));
const group = (...members: string[]) => ({
  id: "retro",
  name: "Retro",
  collapsed: false,
  threadKeys: members.map(keyOf),
});

function input(overrides: Partial<GroupTabsInput> & { open: string }): GroupTabsInput {
  const { open, ...rest } = overrides;
  const ordered = rest.ordered ?? [];
  return {
    activeKey: keyOf(open),
    activeTitle: open,
    active: ordered.find((thread) => thread.id === open) ?? null,
    ordered,
    drafts: [],
    chatGroups: [group("a", "b", "c")],
    folders: null,
    shellsReady: true,
    ...rest,
  };
}

describe("deriveGroupTabs from a chat group", () => {
  it("lists the group's sessions in the sidebar's order with the open one selected", () => {
    const ordered = [chat("c"), chat("a"), chat("b"), chat("other")];
    const view = deriveGroupTabs(input({ open: "a", ordered }));
    expect(view?.label).toBe("Retro");
    expect(view?.tabs.map((tab) => tab.title)).toEqual(["c", "a", "b"]);
    expect(view?.activeId).toBe(keyOf("a"));
  });

  it("keeps the same group and order while only the open session changes", () => {
    const ordered = [chat("a"), chat("b"), chat("c")];
    const first = deriveGroupTabs(input({ open: "a", ordered }));
    const second = deriveGroupTabs(input({ open: "c", ordered }));
    expect(second?.tabs).toEqual(first?.tabs);
    expect(second?.activeId).toBe(keyOf("c"));
  });

  it("has no strip without a group, or with fewer than two live sessions", () => {
    const ordered = [chat("a"), chat("b"), chat("c"), chat("loose")];
    expect(deriveGroupTabs(input({ open: "loose", ordered }))).toBeNull();
    expect(deriveGroupTabs(input({ open: "a", ordered: [chat("a")] }))).toBeNull();
    expect(deriveGroupTabs(input({ open: "a", ordered, chatGroups: null }))).toBeNull();
  });

  it("marks running and attention from the session", () => {
    const ordered = [
      chat("a", { runtime: { status: "running", activeRunId: null } as never }),
      chat("b", { hasPendingUserInput: true }),
    ];
    const tabs = deriveGroupTabs(
      input({ open: "a", ordered, chatGroups: [group("a", "b")] }),
    )?.tabs;
    expect(tabs?.[0]).toMatchObject({ running: true });
    expect(tabs?.[1]).toMatchObject({ attention: true });
  });

  it("adds an unsent draft of the group at the end", () => {
    const ordered = [chat("a"), chat("b")];
    const draft = { threadKey: keyOf("c"), projectKey: "local:p", title: "New chat" };
    const tabs = deriveGroupTabs(input({ open: "a", ordered, drafts: [draft] }))?.tabs;
    expect(tabs?.at(-1)).toMatchObject({ id: keyOf("c"), draft: true });
  });

  it("shows the open archived or settled session dimmed at the end, and not as a live tab", () => {
    const archived = chat("c", { archivedAt: NOW });
    const settledOpen = chat("c", { settledOverride: "settled", settledAt: NOW });
    const ordered = [chat("a"), chat("b")];
    const archivedView = deriveGroupTabs({ ...input({ open: "c", ordered }), active: archived });
    expect(archivedView?.tabs.at(-1)).toMatchObject({ id: keyOf("c"), archived: true });
    const settledView = deriveGroupTabs({ ...input({ open: "c", ordered }), active: settledOpen });
    expect(settledView?.tabs.at(-1)).toMatchObject({ id: keyOf("c"), settled: true });
    expect(
      deriveGroupTabs({ ...input({ open: "c", ordered: [chat("a")] }), active: settledOpen }),
    ).toBeNull();
  });

  it("shows only the open session by title and the rest as loading blocks until shells arrive", () => {
    const view = deriveGroupTabs(input({ open: "b", shellsReady: false, activeTitle: "Kick-off" }));
    expect(view?.tabs).toEqual([
      { id: keyOf("a"), title: "", loading: true },
      { id: keyOf("b"), title: "Kick-off" },
      { id: keyOf("c"), title: "", loading: true },
    ]);
  });
});

describe("deriveGroupTabs from a project folder", () => {
  const folders = [{ key: "f1", label: "ahrena", projectKeys: new Set(["local:p1"]) }];
  const inFolder = (id: string) => chat(id, { projectId: ProjectId.make("p1") });

  it("uses the folder the sidebar shows when chat groups are off", () => {
    const ordered = [inFolder("x"), inFolder("y"), chat("z", { projectId: ProjectId.make("p2") })];
    const view = deriveGroupTabs(input({ open: "x", ordered, chatGroups: null, folders }));
    expect(view?.kind).toBe("folder");
    expect(view?.label).toBe("ahrena");
    expect(view?.tabs.map((tab) => tab.title)).toEqual(["x", "y"]);
  });

  it("has no strip while shells load, since the folder is not known yet", () => {
    expect(
      deriveGroupTabs(input({ open: "x", chatGroups: null, folders, shellsReady: false })),
    ).toBeNull();
  });
});

describe("deriveGroupTabs for a session outside every chat group", () => {
  const folders = [{ key: "f1", label: "ahrena", projectKeys: new Set(["local:p1"]) }];
  const inFolder = (id: string) => chat(id, { projectId: ProjectId.make("p1") });

  it("falls back to the folder of its project, leaving out sessions that sit in a chat group", () => {
    const ordered = [inFolder("x"), inFolder("y"), inFolder("a")];
    const view = deriveGroupTabs(input({ open: "x", ordered, folders }));
    expect(view?.kind).toBe("folder");
    expect(view?.tabs.map((tab) => tab.title)).toEqual(["x", "y"]);
  });

  it("keeps the chat group for a session that is in one, even with folders known", () => {
    const ordered = [inFolder("a"), inFolder("b"), inFolder("x")];
    const view = deriveGroupTabs(input({ open: "a", ordered, folders }));
    expect(view?.kind).toBe("chat");
    expect(view?.tabs.map((tab) => tab.title)).toEqual(["a", "b"]);
  });

  it("has no strip for a session with neither a chat group nor a folder", () => {
    const ordered = [chat("loose", { projectId: ProjectId.make("p9") }), inFolder("y")];
    expect(deriveGroupTabs(input({ open: "loose", ordered, folders }))).toBeNull();
  });
});

describe("neighbourAfterClosing", () => {
  const tabs = ["a", "b", "c", "d"].map((id) => ({ id, title: id }));

  it("goes to the neighbour on the left", () => {
    expect(neighbourAfterClosing(tabs, "c")).toBe("b");
  });

  it("goes to the new first when the first one closes", () => {
    expect(neighbourAfterClosing(tabs, "a")).toBe("b");
  });

  it("skips dimmed and loading tabs and finds nothing when none is left", () => {
    const mixed = [
      { id: "a", title: "a", loading: true },
      { id: "b", title: "b" },
      { id: "c", title: "c", settled: true },
    ];
    expect(neighbourAfterClosing(mixed, "b")).toBeNull();
    expect(neighbourAfterClosing(tabs, "zzz")).toBeNull();
  });
});
