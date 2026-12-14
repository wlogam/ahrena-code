import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
  parseScopedThreadKey,
} from "@t3tools/client-runtime/environment";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { isAtomCommandInterrupted, settlePromise } from "@t3tools/client-runtime/state/runtime";
import {
  GROUP_TAB_JUMP_KEYBINDING_COMMANDS,
  type EnvironmentId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import * as Schema from "effect/Schema";
import { memo, useEffect, useEffectEvent, useState, type ReactNode } from "react";

import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import {
  deriveGroupTabs,
  foldersOf,
  groupOfThread,
  neighbourAfterClosing,
  type GroupTabsDraft,
  type GroupTabsFolder,
} from "../../groupTabs";
import { undoLatestThreadAction } from "../../hooks/showThreadUndoNotice";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import {
  resolveNewSessionModelSelection,
  useNewSessionUnavailable,
  type NewSessionKind,
} from "../../hooks/useNewSession";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useSnoozeWakeClock } from "../Sidebar.logic";
import { persistClientSettingsUpdate, useClientSettings } from "../../hooks/useSettings";
import { useSidebarProjectGroups } from "../../hooks/useSidebarProjectGroups";
import { useThreadActions } from "../../hooks/useThreadActions";
import { registerGroupTabs } from "../../groupTabsVisibility";
import { discardComposerDraft } from "../../lib/discardComposerDraft";
import { isPreviewFocused } from "../../lib/previewFocus";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { readLocalApi } from "../../localApi";
import { moveChatsToGroup } from "../../sidebarChatGroups";
import { registerCommands } from "../../shortcuts/dispatcher";
import {
  useAllEnvironmentShellsBootstrapped,
  useDelegatedUnderParent,
  useQuietThreadShell,
  useQuietThreadShells,
  useServerConfigs,
} from "../../state/entities";
import { useEnvironmentIdentities, useEnvironmentMachines } from "../../state/environments";
import { openThreadWorkspaceDialog } from "../../state/threadWorkspace";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { GroupTabs } from "../GroupTabs";
import { WorkspaceBreadcrumbItem } from "../WorkspaceBreadcrumb";
import { GroupTabCardDetails } from "./GroupTabCardDetails";
import { sidebarFolderRowId } from "../sidebar/SidebarProjectFolderHeader";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { MoveToGroupDialog, RenameThreadDialog } from "./GroupTabDialogs";

const threadKeyOf = (thread: { readonly environmentId: EnvironmentId; readonly id: ThreadId }) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const NARROW_QUERY = "(max-width: 639.98px)";
const CARDS_EXPANDED_KEY = "t3code:group-tabs:expanded";

type TabDialog =
  | { readonly kind: "rename"; readonly ref: ScopedThreadRef; readonly title: string }
  | { readonly kind: "move"; readonly ref: ScopedThreadRef };

function GroupTabJumpShortcuts(props: { tabIds: readonly string[]; onOpen: (id: string) => void }) {
  const jump = useEffectEvent((index: number) => {
    const id =
      index === GROUP_TAB_JUMP_KEYBINDING_COMMANDS.length - 1
        ? props.tabIds.at(-1)
        : props.tabIds[index];
    if (id) props.onOpen(id);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the sidebar's thread jumps and number badges that the strip owns mod+N
  useEffect(() => registerGroupTabs(), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- installs the keybinding commands while the strip is on screen
  useEffect(
    () =>
      registerCommands(
        Object.fromEntries(
          GROUP_TAB_JUMP_KEYBINDING_COMMANDS.map((command, index) => [
            command,
            (event: KeyboardEvent) => {
              event.preventDefault();
              event.stopPropagation();
              jump(index);
            },
          ]),
        ),
        {
          capture: true,
          when: () => !isTerminalFocused() && !isPreviewFocused(),
          context: () => ({ groupTabsOpen: true }),
        },
      ),
    [],
  );
  return null;
}

function ConnectedGroupTabs(props: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  title: string;
  folders: readonly GroupTabsFolder[] | null;
  fallback: ReactNode;
  showFallback: boolean;
  actions: ReactNode;
  cardsSlot: HTMLElement | null;
  onNewTerminal?: (() => void) | undefined;
}) {
  const gt = useGT();
  const threadRef = scopeThreadRef(props.environmentId, props.threadId);
  const router = useRouter();
  const chatGroups = useClientSettings((settings) =>
    settings.sidebarChatGroupsEnabled ? settings.sidebarChatGroups : null,
  );
  const boringSidebarEnabled = useClientSettings((settings) => settings.boringSidebarEnabled);
  const workingShelf = useClientSettings((settings) => settings.sidebarWorkingShelfEnabled);
  const confirmThreadArchive = useClientSettings((settings) => settings.confirmThreadArchive);
  const threads = useQuietThreadShells();
  const active = useQuietThreadShell(threadRef);
  const delegatedUnderParent = useDelegatedUnderParent();
  const serverConfigs = useServerConfigs();
  const shellsReady = useAllEnvironmentShellsBootstrapped();
  const draftSessions = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const minute = useNowMinute();
  const snoozeWakeClock = useSnoozeWakeClock(threads);
  const handleNewThread = useNewThreadHandler();
  const { settleThread, unsettleThreadWithUndo, archiveThread } = useThreadActions();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const unavailableOf = useNewSessionUnavailable();
  const [expanded, setExpanded] = useLocalStorage(CARDS_EXPANDED_KEY, false, Schema.Boolean);
  const environments = useEnvironmentIdentities();
  const machines = useEnvironmentMachines();
  const [settling, setSettling] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<TabDialog | null>(null);

  const activeKey = scopedThreadKey(threadRef);
  const drafts: GroupTabsDraft[] = [];
  const draftIdByKey = new Map<string, DraftId>();
  for (const [draftId, session] of Object.entries(draftSessions)) {
    if (session.promotedTo != null) continue;
    const threadKey = scopedThreadKey(scopeThreadRef(session.environmentId, session.threadId));
    draftIdByKey.set(threadKey, DraftId.make(draftId));
    drafts.push({
      threadKey,
      projectKey: `${session.environmentId}:${session.projectId}`,
      title: gt`New chat`,
    });
  }
  const activeProjectKey = active
    ? `${active.environmentId}:${active.projectId}`
    : drafts.find((draft) => draft.threadKey === activeKey)?.projectKey;
  const owner = groupOfThread(activeKey, activeProjectKey, chatGroups, props.folders);
  if (owner === null) return props.fallback;

  const sidebarFolderMode = boringSidebarEnabled && chatGroups === null;
  const partition = partitionThreadList({
    threads,
    now: `${minute}:00.000Z`,
    delegatedUnderParent,
    snoozeEnvironmentIds: serverConfigs,
    settlementEnvironmentIds: serverConfigs,
    workingShelfEnabled: workingShelf && !sidebarFolderMode,
    sortActiveBySend: sidebarFolderMode,
  });
  const view = deriveGroupTabs({
    activeKey,
    activeTitle: props.title,
    active,
    ordered: [
      ...partition.pinnedThreads,
      ...partition.activeThreads,
      ...partition.workingThreads,
      ...partition.snoozedThreads,
    ],
    drafts,
    chatGroups,
    folders: props.folders,
    shellsReady,
  });
  if (!view || props.showFallback) return props.fallback;
  const tabs = view.tabs.map((tab) => (settling.has(tab.id) ? { ...tab, settling: true } : tab));

  const open = (id: string) => {
    const draftId = draftIdByKey.get(id);
    if (draftId) return router.navigate({ to: "/draft/$draftId", params: { draftId } });
    const ref = parseScopedThreadKey(id);
    return ref
      ? router.navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) })
      : undefined;
  };
  const leaveIfActive = (id: string) => {
    if (id !== activeKey) return null;
    const next = neighbourAfterClosing(view.tabs, id);
    if (next) void open(next);
    return next;
  };
  const reportFailure = (title: string) =>
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: gt`An error occurred.`,
      }),
    );

  const settle = (id: string) => {
    const ref = parseScopedThreadKey(id);
    const tab = view.tabs.find((candidate) => candidate.id === id);
    if (!ref || !tab || settling.has(id)) return;
    setSettling((current) => new Set([...current, id]));
    const wentTo = leaveIfActive(id);
    void settleThread(ref).then((result) => {
      setSettling((current) => new Set([...current].filter((settlingId) => settlingId !== id)));
      if (result._tag === "Failure") {
        if (wentTo) void open(id);
        if (!isAtomCommandInterrupted(result)) reportFailure(gt`Failed to settle thread`);
        return;
      }
      if (window.matchMedia(NARROW_QUERY).matches) {
        toastManager.add({
          type: "info",
          title: gt`Settled "${{ title: tab.title }}"`,
          timeout: 5_000,
          actionProps: { children: gt`Undo`, onClick: () => undoLatestThreadAction() },
        });
      }
    });
  };
  const unsettle = (id: string) => {
    const ref = parseScopedThreadKey(id);
    if (!ref) return;
    void unsettleThreadWithUndo(ref).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        reportFailure(gt`Failed to un-settle thread`);
      }
    });
  };
  const discard = (id: string) => {
    const draftId = draftIdByKey.get(id);
    if (!draftId) return;
    leaveIfActive(id);
    const session = useComposerDraftStore.getState().getDraftSession(draftId);
    if (session && !session.promotedTo) discardComposerDraft(draftId);
  };
  const archive = (id: string) => {
    const ref = parseScopedThreadKey(id);
    if (!ref) return;
    void (async () => {
      if (confirmThreadArchive) {
        const api = readLocalApi();
        const title = view.tabs.find((tab) => tab.id === id)?.title ?? "";
        const confirmed = await settlePromise(
          () => api?.dialogs.confirm(gt`Archive thread "${{ title }}"?`) ?? Promise.resolve(true),
        );
        if (confirmed._tag === "Failure" || !confirmed.value) return;
      }
      const wentTo = leaveIfActive(id);
      const result = await archiveThread(ref);
      if (result._tag === "Failure") {
        if (wentTo) void open(id);
        if (!isAtomCommandInterrupted(result)) reportFailure(gt`Failed to archive thread`);
      }
    })();
  };
  const rename = (id: string) => {
    const ref = parseScopedThreadKey(id);
    const tab = view.tabs.find((candidate) => candidate.id === id);
    if (ref && tab) setDialog({ kind: "rename", ref, title: tab.title });
  };
  const move = (id: string) => {
    const ref = parseScopedThreadKey(id);
    if (!ref) return;
    if (chatGroups === null) openThreadWorkspaceDialog(ref, "project");
    else setDialog({ kind: "move", ref });
  };
  const activeProjectRef = active
    ? scopeProjectRef(active.environmentId, active.projectId)
    : (() => {
        const session = draftSessions[draftIdByKey.get(activeKey) ?? ""];
        return session ? scopeProjectRef(session.environmentId, session.projectId) : null;
      })();
  const startNew = (kind: NewSessionKind) => {
    if (kind === "terminal") {
      props.onNewTerminal?.();
      return;
    }
    const projectRef = activeProjectRef;
    if (!projectRef) return;
    void handleNewThread(projectRef).then((opened) => {
      if (!opened) return;
      const selection = resolveNewSessionModelSelection(
        kind,
        projectRef.environmentId,
        projectRef.projectId,
      );
      if (selection) {
        useComposerDraftStore.getState().setModelSelection(opened.draftId, selection, {
          explicit: true,
        });
      }
      if (view.kind !== "chat") return;
      return persistClientSettingsUpdate((current) => ({
        ...current,
        sidebarChatGroups: moveChatsToGroup(
          current.sidebarChatGroups,
          [scopedThreadKey(scopeThreadRef(projectRef.environmentId, opened.threadId))],
          view.groupId,
        ),
      }));
    });
  };
  const revealGroup = () => {
    const rowId =
      view.kind === "chat" ? `chat-group:${view.groupId}` : sidebarFolderRowId(view.groupId);
    const row = document.querySelector<HTMLElement>(`[data-sidebar-row="${CSS.escape(rowId)}"]`);
    row?.scrollIntoView({ block: "nearest" });
    row?.focus({ preventScroll: true });
  };

  const renderDetails = (id: string) => {
    const thread = threads.find((candidate) => threadKeyOf(candidate) === id);
    if (!thread) return null;
    const projectKey = `${thread.environmentId}:${thread.projectId}`;
    return (
      <GroupTabCardDetails
        thread={thread}
        projectLabel={
          props.folders?.find((folder) => folder.projectKeys.has(projectKey))?.label ?? null
        }
        environmentLabel={
          environments.find((environment) => environment.environmentId === thread.environmentId)
            ?.label ?? null
        }
        machine={machines.get(thread.environmentId) ?? "server"}
        now={new Date(snoozeWakeClock).toISOString()}
      />
    );
  };

  return (
    <>
      <WorkspaceBreadcrumbItem current className="min-w-10 flex-1">
        <GroupTabs
          expanded={expanded}
          onExpandedChange={setExpanded}
          cardsSlot={props.cardsSlot}
          renderDetails={renderDetails}
          actions={props.actions}
          label={view.label}
          tabs={tabs}
          activeId={view.activeId}
          onSelect={(id) => void open(id)}
          onSettle={settle}
          onUnsettle={unsettle}
          onDiscard={discard}
          onArchive={archive}
          onRename={rename}
          onMove={move}
          onNew={startNew}
          {...(activeProjectRef
            ? {
                unavailable: unavailableOf(
                  activeProjectRef.environmentId,
                  activeProjectRef.projectId,
                ),
              }
            : {})}
          onLabelClick={revealGroup}
        />
      </WorkspaceBreadcrumbItem>
      {tabs.length > 1 ? (
        <GroupTabJumpShortcuts tabIds={tabs.map((tab) => tab.id)} onOpen={(id) => void open(id)} />
      ) : null}
      {dialog?.kind === "rename" ? (
        <RenameThreadDialog
          title={dialog.title}
          onClose={() => setDialog(null)}
          onSave={(title) => {
            const { ref } = dialog;
            setDialog(null);
            void updateThreadMetadata({
              environmentId: ref.environmentId,
              input: { threadId: ref.threadId, title },
            }).then((result) => {
              if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
                reportFailure(gt`Failed to rename thread`);
              }
            });
          }}
        />
      ) : null}
      {dialog?.kind === "move" && chatGroups ? (
        <MoveToGroupDialog
          groups={chatGroups}
          currentGroupId={view.groupId}
          onClose={() => setDialog(null)}
          onMove={(groupId) => {
            const key = scopedThreadKey(dialog.ref);
            setDialog(null);
            void persistClientSettingsUpdate((current) => ({
              ...current,
              sidebarChatGroups: moveChatsToGroup(current.sidebarChatGroups, [key], groupId),
            }));
          }}
        />
      ) : null}
    </>
  );
}

interface ChatGroupTabsProps {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly fallback: ReactNode;
  readonly showFallback: boolean;
  readonly actions: ReactNode;
  readonly cardsSlot: HTMLElement | null;
  readonly onNewTerminal?: (() => void) | undefined;
}

function FolderGroupTabs(props: ChatGroupTabsProps) {
  const groups = useSidebarProjectGroups();
  return <ConnectedGroupTabs {...props} folders={foldersOf(groups)} />;
}

export const ChatGroupTabs = memo(function ChatGroupTabs(props: ChatGroupTabsProps) {
  return <FolderGroupTabs {...props} />;
});
