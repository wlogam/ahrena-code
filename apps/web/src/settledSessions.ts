import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import type { SettledSessionRow } from "./components/SettledSessionsPage";
import { groupOfThread, type GroupTabsFolder } from "./groupTabs";
import type { ChatGroup } from "./sidebarChatGroups";

export function settledSessionRows(
  threads: readonly EnvironmentThreadShell[],
  chatGroups: readonly ChatGroup[] | null,
  folders: readonly GroupTabsFolder[] | null,
): readonly SettledSessionRow[] {
  return threads.map((thread) => {
    const group = groupOfThread(
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      `${thread.environmentId}:${thread.projectId}`,
      chatGroups,
      folders,
    );
    return {
      id: scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      title: thread.title,
      groupId: group?.id ?? null,
      groupLabel: group?.label ?? null,
      settledAt: thread.settledAt ?? thread.updatedAt,
    };
  });
}
