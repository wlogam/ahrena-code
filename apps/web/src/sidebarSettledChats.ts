import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import type { GroupTabsFolder } from "./groupTabs";
import type { ChatGroup, ChatListSort } from "./sidebarChatGroups";

export const SETTLED_FOLDER_GROUP_PREFIX = "__ahrena_settled_folder__:";

export function groupSettledChats(_input: {
  readonly groups: readonly ChatGroup[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly folders: readonly GroupTabsFolder[] | null;
  readonly pinnedGroupIds: readonly string[];
  readonly ungroupedCollapsed: boolean;
  readonly sort: ChatListSort;
}): {
  readonly group: ChatGroup;
  readonly members: EnvironmentThreadShell[];
  readonly threads: EnvironmentThreadShell[];
}[] {
  return [];
}
