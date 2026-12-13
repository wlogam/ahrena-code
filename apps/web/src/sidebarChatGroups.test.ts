import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { groupChats, latestChatToOpen, PINNED_CHAT_GROUP_ID } from "./sidebarChatGroups";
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
      {
        includeSettled: true,
      },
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
    const entries = groupChats([RETRO], threads, "all", NOW, false, false, [], { sort: "recent" });
    expect(entries).toHaveLength(1);
    expect(ids(entries[0]!.threads)).toEqual(["pinned-old", "new", "mid", "old"]);
  });

  it("applies the status filter in the single list and reports no entry when nothing matches", () => {
    const working = chat("busy", {
      runtime: { status: "running", activeRunId: null } as never,
    });
    expect(
      groupChats([], [working, chat("idle-one")], "problem", NOW, false, false, [], {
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
