import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  chatStatus,
  groupChats,
  latestChatToOpen,
  PINNED_CHAT_GROUP_ID,
  RECENT_CHAT_GROUP_ID,
  selectStatusTabThreads,
} from "./sidebarChatGroups";
import { groupSettledChats, SETTLED_FOLDER_GROUP_PREFIX } from "./sidebarSettledChats";
import { makeThreadFixture, type ThreadFixtureOverrides } from "./test-fixtures";

const ENV = EnvironmentId.make("local");
const NOW = "2026-12-10T12:00:00.000Z";
const chat = (id: string, overrides: ThreadFixtureOverrides = {}) =>
  makeThreadFixture({ id: ThreadId.make(id), environmentId: ENV, ...overrides });
const keyOf = (id: string) => scopedThreadKey(scopeThreadRef(ENV, ThreadId.make(id)));
const ids = (threads: readonly { readonly id: string }[]) => threads.map((thread) => thread.id);

const RETRO = {
  id: "retro",
  name: "Retro",
  collapsed: false,
  threadKeys: ["a", "b", "settled-one"].map(keyOf),
};
const settled = (id: string) => chat(id, { settledOverride: "settled", settledAt: NOW });

describe("settled sessions in the sidebar groups", () => {
  it("leaves settled sessions out of groups, Ungrouped and the member counts, in every filter", () => {
    const threads = [chat("a"), chat("b"), settled("settled-one"), settled("loose")];
    for (const filter of ["all", "idle"] as const) {
      const entries = groupChats([RETRO], threads, filter, NOW);
      expect(entries.flatMap((entry) => ids(entry.threads))).not.toContain("settled-one");
      expect(entries.flatMap((entry) => ids(entry.members))).not.toContain("loose");
    }
    const all = groupChats([RETRO], threads, "all", NOW);
    expect(ids(all[0]!.members)).toEqual(["a", "b"]);
    expect(ids(all[1]!.members)).toEqual([]);
  });

  it("keeps the settled session in the group's threadKeys and brings it back when it wakes", () => {
    const woke = chat("settled-one", { settledOverride: "active", settledAt: null });
    const entries = groupChats([RETRO], [chat("a"), woke], "all", NOW);
    expect(RETRO.threadKeys).toContain(keyOf("settled-one"));
    expect(ids(entries[0]!.members)).toEqual(["a", "settled-one"]);
  });

  it("lists settled sessions when the caller asks, as search does", () => {
    const entries = groupChats(
      [RETRO],
      [chat("a"), settled("settled-one")],
      "all",
      NOW,
      false,
      false,
      [],
      false,
      { includeSettled: true },
    );
    expect(ids(entries[0]!.threads)).toEqual(["a", "settled-one"]);
  });
});

describe("sorting the sidebar list", () => {
  const threads = [
    chat("old", { updatedAt: "2026-12-01T00:00:00.000Z" }),
    chat("new", { updatedAt: "2026-12-09T00:00:00.000Z" }),
    chat("pinned-old", { updatedAt: "2026-11-01T00:00:00.000Z", pinnedAt: NOW }),
    chat("mid", { updatedAt: "2026-12-05T00:00:00.000Z" }),
    settled("gone"),
  ];

  it("keeps the by-group order by default", () => {
    const entries = groupChats([RETRO], threads, "all", NOW);
    expect(entries.map((entry) => entry.group.id)).toEqual([PINNED_CHAT_GROUP_ID, "retro", ""]);
  });

  it("makes one list by updatedAt with pinned on top, no headers, and without settled", () => {
    const entries = groupChats([RETRO], threads, "all", NOW, false, false, [], false, {
      sort: "recent",
    });
    expect(entries).toHaveLength(1);
    expect(ids(entries[0]!.threads)).toEqual(["pinned-old", "new", "mid", "old"]);
  });

  it("leaves pinned chats to the tab strip in the single list, and lists them under a filter", () => {
    const list = (filter: "all" | "idle") =>
      groupChats([], threads, filter, NOW, false, false, [], true, { sort: "recent" });
    expect(ids(list("all")[0]!.threads)).toEqual(["new", "mid", "old"]);
    expect(ids(list("idle")[0]!.threads)).toEqual(["new", "mid", "old", "pinned-old"]);
  });

  it("applies the status filter in the single list and reports no entry when nothing matches", () => {
    const working = chat("busy", {
      runtime: { status: "running", activeRunId: null } as never,
    });
    expect(
      groupChats([], [working, chat("idle-one")], "problem", NOW, false, false, [], false, {
        sort: "recent",
      }),
    ).toEqual([]);
  });
});

describe("opening the group's latest session from its name", () => {
  it("picks the most recent by updatedAt, skipping archived and settled ones", () => {
    const members = [
      chat("a", { updatedAt: "2026-12-01T00:00:00.000Z" }),
      chat("b", { updatedAt: "2026-12-04T00:00:00.000Z" }),
      chat("archived", { updatedAt: "2026-12-09T00:00:00.000Z", archivedAt: NOW }),
      chat("settled", {
        updatedAt: "2026-12-09T00:00:00.000Z",
        settledOverride: "settled",
        settledAt: NOW,
      }),
    ];
    expect(latestChatToOpen(members, null)?.id).toBe("b");
  });

  it("does not move when a session of the group is already open", () => {
    const members = [chat("a"), chat("b")];
    expect(latestChatToOpen(members, keyOf("a"))).toBeNull();
  });

  it("opens nothing for an empty group or one with only settled sessions", () => {
    expect(latestChatToOpen([], null)).toBeNull();
    expect(latestChatToOpen([settled("x")], null)).toBeNull();
  });
});

describe("settled sessions listed by More, Settled", () => {
  const settledAt = (id: string, at: string, overrides: ThreadFixtureOverrides = {}) =>
    chat(id, { settledOverride: "settled", settledAt: at, ...overrides });
  const FOLDERS = [
    {
      key: "render",
      label: "render",
      projectKeys: new Set([`${ENV}:project-test`]),
    },
  ];
  const input = (sort: "group" | "recent") => ({
    groups: [RETRO],
    threads: [
      settledAt("settled-one", "2026-12-01T10:00:00.000Z"),
      settledAt("loose", "2026-12-02T10:00:00.000Z"),
      settledAt("a", "2026-12-03T10:00:00.000Z"),
      settledAt("nowhere", "2026-12-04T10:00:00.000Z", {
        projectId: ProjectId.make("project-elsewhere"),
      }),
    ],
    folders: FOLDERS,
    pinnedGroupIds: [],
    ungroupedCollapsed: false,
    sort,
  });

  it("files each session under its chat group, else its project folder, newest settled first", () => {
    const entries = groupSettledChats(input("group"));
    expect(entries.map((entry) => entry.group.id)).toEqual([
      "retro",
      `${SETTLED_FOLDER_GROUP_PREFIX}render`,
      "",
    ]);
    expect(entries.map((entry) => ids(entry.threads))).toEqual([
      ["a", "settled-one"],
      ["loose"],
      ["nowhere"],
    ]);
    expect(entries[1]!.group.name).toBe("render");
  });

  it("lists one flat list by settledAt, newest first, ignoring groups and pins", () => {
    const entries = groupSettledChats(input("recent"));
    expect(entries.map((entry) => entry.group.id)).toEqual([RECENT_CHAT_GROUP_ID]);
    expect(ids(entries[0]!.threads)).toEqual(["nowhere", "a", "loose", "settled-one"]);
  });

  it("is empty when nothing is settled", () => {
    expect(groupSettledChats({ ...input("group"), threads: [] })).toEqual([]);
    expect(groupSettledChats({ ...input("recent"), threads: [] })).toEqual([]);
  });
});

function shell(id: string, overrides: ThreadFixtureOverrides = {}): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId: EnvironmentId.make("remote"),
    id: ThreadId.make(id),
    ...overrides,
  });
}

describe("selectStatusTabThreads", () => {
  const pinned = shell("pinned", { pinnedAt: "2026-01-01T00:00:00.000Z" });
  const plain = shell("plain");
  const claude = shell("claude");

  it("keeps pinned chats, which a status tab lists with the rest", () => {
    const result = selectStatusTabThreads([pinned, plain], 0, { matchesAgent: null });
    expect(ids(result.threads)).toEqual(ids([pinned, plain]));
  });

  it("keeps only chats that match the active agent filter", () => {
    const result = selectStatusTabThreads([plain, claude], 0, {
      matchesAgent: (thread) => thread.id === claude.id,
    });
    expect(ids(result.threads)).toEqual(ids([claude]));
  });

  it("keeps the unloaded settled extra when loaded settled chats are removed", () => {
    const settledClaude = shell("settled-claude", { settledOverride: "settled" });
    const settledPlain = shell("settled-plain", { settledOverride: "settled" });
    const result = selectStatusTabThreads([settledClaude, settledPlain], 5, {
      matchesAgent: (thread) => thread.id === settledClaude.id,
    });
    expect(ids(result.threads)).toEqual(ids([settledClaude]));
    expect(result.settledCount).toBe(4);
  });
});

describe("chatStatus for a final message that asks the user", () => {
  const now = "2026-01-02T00:00:00.000Z";
  const completedRun = (status: "completed" | "failed" | "interrupted" | "cancelled") => ({
    runId: RunId.make("run-asking"),
    status,
    requestedAt: "2026-01-01T00:00:00.000Z",
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T00:01:00.000Z",
    assistantMessageId: null,
  });

  it("#393/AC-1 files a chat whose completed run asks under attention", () => {
    const asking = shell("asking", {
      latestRun: completedRun("completed"),
      runtime: null,
      latestRunAsksUser: true,
    });
    expect(chatStatus(asking, now)).toBe("attention");
  });

  it("#393/AC-2 moves the chat back once the user answers and a run starts", () => {
    const answered = shell("answered", {
      latestRun: { ...completedRun("completed"), completedAt: null },
      latestRunAsksUser: false,
      runtime: {
        status: "running",
        activeRunId: RunId.make("run-asking"),
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: null,
        lastError: null,
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
    });
    expect(chatStatus(answered, now)).toBe("working");
  });

  it.each(["failed", "interrupted", "cancelled"] as const)(
    "#393/AC-3 keeps a %s run out of attention",
    (status) => {
      const ended = shell("ended", {
        latestRun: completedRun(status),
        runtime: null,
        latestRunAsksUser: true,
      });
      expect(chatStatus(ended, now)).not.toBe("attention");
    },
  );

  it("#393/AC-1 lets a snooze hold a chat that only asks in its reply text", () => {
    const snoozed = shell("snoozed-asking", {
      latestRun: completedRun("completed"),
      runtime: null,
      latestRunAsksUser: true,
      snoozedUntil: "2026-01-03T00:00:00.000Z",
      snoozedAt: "2026-01-01T12:00:00.000Z",
    });
    expect(chatStatus(snoozed, now)).toBe("snoozed");
  });

  it("#393/AC-1 lets a chat the user settled stay settled", () => {
    const settled = shell("settled-asking", {
      latestRun: completedRun("completed"),
      runtime: null,
      latestRunAsksUser: true,
      settledOverride: "settled",
    });
    expect(chatStatus(settled, now)).toBe("settled");
  });

  it("#393/AC-4 keeps a pending approval in attention even when snoozed", () => {
    const approval = shell("approval", {
      latestRun: completedRun("completed"),
      runtime: null,
      hasPendingApprovals: true,
      snoozedUntil: "2026-01-03T00:00:00.000Z",
      snoozedAt: "2026-01-01T12:00:00.000Z",
    });
    expect(chatStatus(approval, now)).toBe("attention");
  });

  it("#393/AC-3 keeps a final message that does not ask out of attention", () => {
    const plain = shell("plain-ended", {
      latestRun: completedRun("completed"),
      runtime: null,
      latestRunAsksUser: false,
    });
    expect(chatStatus(plain, now)).toBe("idle");
  });
});

describe("a pinned parent whose child works", () => {
  const now = "2026-01-02T00:00:00.000Z";
  const parent = shell("parent", {
    pinnedAt: "2026-01-01T00:00:00.000Z",
    remoteWorking: true,
  });
  const group = { id: "infra", name: "Infra", collapsed: false, threadKeys: [] as string[] };
  const placed = (entries: ReturnType<typeof groupChats>) =>
    entries.flatMap((entry) => entry.threads.map((thread) => [entry.group.id, thread.id] as const));

  it("#552/AC-2 reads as working", () => {
    expect(chatStatus(parent, now)).toBe("working");
  });

  it("#552/AC-2 is listed under Working while the pinned strip hides the Pinned group", () => {
    const entries = groupChats([group], [parent], "working", now, false, false, [], true);
    expect(placed(entries)).toEqual([["", parent.id]]);
  });

  it("#552/AC-2 keeps the Pinned group for the unfiltered list", () => {
    const entries = groupChats([group], [parent], "all", now, false, false, [], true);
    expect(placed(entries)).toEqual([[PINNED_CHAT_GROUP_ID, parent.id]]);
  });

  it("#552/AC-2 keeps pinned chats in the Pinned group while that section is shown", () => {
    const entries = groupChats([group], [parent], "working", now, false, false, [], false);
    expect(placed(entries)).toEqual([[PINNED_CHAT_GROUP_ID, parent.id]]);
  });

  it("#552/AC-2 counts the pinned parent in the Working tab", () => {
    const { threads } = selectStatusTabThreads([parent, shell("plain")], 0, {
      matchesAgent: null,
    });
    expect(threads.filter((thread) => chatStatus(thread, now) === "working")).toEqual([parent]);
  });
});
