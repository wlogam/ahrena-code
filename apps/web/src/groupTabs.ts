import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import type { GroupTabItem } from "./components/GroupTabs";
import { isSettledChat, type ChatGroup } from "./sidebarChatGroups";
import type { SidebarProjectSnapshot } from "./sidebarProjectGrouping";

export interface GroupTabsFolder {
  readonly key: string;
  readonly label: string;
  readonly projectKeys: ReadonlySet<string>;
}

export function foldersOf(groups: readonly SidebarProjectSnapshot[]): GroupTabsFolder[] {
  return groups.map((group) => ({
    key: group.projectKey,
    label: group.displayName,
    projectKeys: new Set(
      group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
    ),
  }));
}

export interface GroupTabsDraft {
  readonly threadKey: string;
  readonly projectKey: string;
  readonly title: string;
}

export interface GroupTabsInput {
  readonly activeKey: string;
  readonly activeTitle: string;
  readonly active: EnvironmentThreadShell | null;
  readonly ordered: readonly EnvironmentThreadShell[];
  readonly drafts: readonly GroupTabsDraft[];
  readonly chatGroups: readonly ChatGroup[] | null;
  readonly folders: readonly GroupTabsFolder[] | null;
  readonly shellsReady: boolean;
}

export interface GroupTabsView {
  readonly kind: "chat" | "folder";
  readonly groupId: string;
  readonly label: string;
  readonly activeId: string;
  readonly tabs: readonly GroupTabItem[];
}

const threadKeyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const projectKeyOf = (thread: EnvironmentThreadShell) =>
  `${thread.environmentId}:${thread.projectId}`;

function tabOf(thread: EnvironmentThreadShell, extra: Partial<GroupTabItem> = {}): GroupTabItem {
  return {
    id: threadKeyOf(thread),
    title: thread.title,
    ...(threadRuntimeIsActive(thread.runtime) ? { running: true } : {}),
    ...(thread.hasPendingApprovals || thread.hasPendingUserInput ? { attention: true } : {}),
    ...extra,
  };
}

interface ThreadGroup {
  readonly kind: "chat" | "folder";
  readonly id: string;
  readonly label: string;
}

export function groupOfThread(
  threadKey: string,
  projectKey: string | undefined,
  chatGroups: readonly ChatGroup[] | null,
  folders: readonly GroupTabsFolder[] | null,
): ThreadGroup | null {
  const chatGroup = chatGroups?.find((candidate) => candidate.threadKeys.includes(threadKey));
  if (chatGroup) return { kind: "chat", id: chatGroup.id, label: chatGroup.name };
  const folder =
    projectKey === undefined
      ? undefined
      : folders?.find((candidate) => candidate.projectKeys.has(projectKey));
  return folder ? { kind: "folder", id: folder.key, label: folder.label } : null;
}

function resolveGroup(input: GroupTabsInput) {
  const activeProjectKey = input.active
    ? projectKeyOf(input.active)
    : input.drafts.find((draft) => draft.threadKey === input.activeKey)?.projectKey;
  const owner = groupOfThread(input.activeKey, activeProjectKey, input.chatGroups, input.folders);
  if (!owner) return null;
  const chatKeys =
    owner.kind === "chat"
      ? new Set(input.chatGroups?.find((group) => group.id === owner.id)?.threadKeys)
      : null;
  const folder = owner.kind === "folder" ? input.folders?.find((f) => f.key === owner.id) : null;
  const grouped = new Set(input.chatGroups?.flatMap((group) => group.threadKeys));
  return {
    ...owner,
    keys: chatKeys,
    includes: (threadKey: string, projectKey: string) =>
      chatKeys
        ? chatKeys.has(threadKey)
        : !grouped.has(threadKey) && (folder?.projectKeys.has(projectKey) ?? false),
  };
}

export function deriveGroupTabs(input: GroupTabsInput): GroupTabsView | null {
  const group = resolveGroup(input);
  if (!group) return null;
  const base = { kind: group.kind, groupId: group.id, label: group.label };

  if (!input.shellsReady && group.keys !== null) {
    if (group.keys.size < 2) return null;
    return {
      ...base,
      activeId: input.activeKey,
      tabs: [...group.keys].map((key) =>
        key === input.activeKey
          ? { id: key, title: input.activeTitle }
          : { id: key, title: "", loading: true },
      ),
    };
  }

  const members = input.ordered.filter((thread) =>
    group.includes(threadKeyOf(thread), projectKeyOf(thread)),
  );
  const listedKeys = new Set(members.map(threadKeyOf));
  const drafts = input.drafts.filter(
    (draft) =>
      !listedKeys.has(draft.threadKey) && group.includes(draft.threadKey, draft.projectKey),
  );
  const tabs: GroupTabItem[] = [
    ...members.map((thread) => tabOf(thread)),
    ...drafts.map((draft) => ({ id: draft.threadKey, title: draft.title, draft: true })),
  ];
  if (tabs.length < 2) return null;

  if (!tabs.some((tab) => tab.id === input.activeKey)) {
    const active = input.active;
    tabs.push(
      active
        ? tabOf(active, {
            ...(active.archivedAt === null ? {} : { archived: true }),
            ...(isSettledChat(active) ? { settled: true } : {}),
          })
        : { id: input.activeKey, title: input.activeTitle },
    );
  }
  return { ...base, activeId: input.activeKey, tabs };
}

export function neighbourAfterClosing(
  tabs: readonly GroupTabItem[],
  closingId: string,
): string | null {
  const index = tabs.findIndex((tab) => tab.id === closingId);
  if (index < 0) return null;
  const remaining = tabs.filter(
    (tab) => tab.id !== closingId && !tab.loading && !tab.archived && !tab.settled,
  );
  const left = tabs
    .slice(0, index)
    .toReversed()
    .find((tab) => remaining.includes(tab));
  return (left ?? remaining[0])?.id ?? null;
}
