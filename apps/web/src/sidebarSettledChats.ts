import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { groupOfThread, type GroupTabsFolder } from "./groupTabs";
import { RECENT_CHAT_GROUP_ID, type ChatGroup, type ChatListSort } from "./sidebarChatGroups";

export const SETTLED_FOLDER_GROUP_PREFIX = "__ahrena_settled_folder__:";

const settledAtMs = (thread: EnvironmentThreadShell) =>
  Date.parse(thread.settledAt ?? thread.updatedAt);

export function groupSettledChats(input: {
  readonly groups: readonly ChatGroup[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly folders: readonly GroupTabsFolder[] | null;
  readonly pinnedGroupIds: readonly string[];
  readonly ungroupedCollapsed: boolean;
  readonly sort: ChatListSort;
}) {
  const newestFirst = input.threads.toSorted((a, b) => settledAtMs(b) - settledAtMs(a));
  if (newestFirst.length === 0) return [];
  if (input.sort === "recent") {
    return [
      {
        group: { id: RECENT_CHAT_GROUP_ID, name: "", collapsed: false, threadKeys: [] },
        members: newestFirst,
        threads: newestFirst,
      },
    ];
  }
  const sections = new Map<string, { group: ChatGroup; members: EnvironmentThreadShell[] }>();
  const sectionFor = (id: string, make: () => ChatGroup) => {
    const existing = sections.get(id);
    if (existing) return existing;
    const created = { group: make(), members: [] };
    sections.set(id, created);
    return created;
  };
  for (const thread of newestFirst) {
    const owner = groupOfThread(
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      `${thread.environmentId}:${thread.projectId}`,
      input.groups,
      input.folders,
    );
    const section =
      owner?.kind === "chat"
        ? sectionFor(owner.id, () => input.groups.find((group) => group.id === owner.id)!)
        : owner
          ? sectionFor(`${SETTLED_FOLDER_GROUP_PREFIX}${owner.id}`, () => ({
              id: `${SETTLED_FOLDER_GROUP_PREFIX}${owner.id}`,
              name: owner.label,
              collapsed: false,
              threadKeys: [],
            }))
          : sectionFor("", () => ({
              id: "",
              name: "",
              collapsed: input.ungroupedCollapsed,
              threadKeys: [],
            }));
    section.members.push(thread);
  }
  const pinned = new Set(input.pinnedGroupIds);
  const rank = (id: string) =>
    id === "" ? 3 : id.startsWith(SETTLED_FOLDER_GROUP_PREFIX) ? 2 : pinned.has(id) ? 0 : 1;
  const groupIndex = (id: string) => input.groups.findIndex((group) => group.id === id);
  return [...sections.values()]
    .toSorted(
      (a, b) =>
        rank(a.group.id) - rank(b.group.id) || groupIndex(a.group.id) - groupIndex(b.group.id),
    )
    .map((section) => ({ ...section, threads: section.members }));
}
