import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  deriveThreadListShelves,
  partitionThreadList,
  resolveOlderSettledScopes,
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
} from "@t3tools/client-runtime/state/thread-list";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { useNowMinute } from "../hooks/useNowMinute";
import { useSidebarProjectGroups } from "../hooks/useSidebarProjectGroups";
import { useThreadActions } from "../hooks/useThreadActions";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { foldersOf } from "../groupTabs";
import { settledSessionRows } from "../settledSessions";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../state/olderSettledShelf";
import {
  useAllEnvironmentShellsBootstrapped,
  useDelegatedUnderParent,
  useQuietThreadShells,
  useServerConfigs,
} from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { useNavigateToMainApp } from "./sidebar/mainAppLocation";
import { SettledSessionsPage, type SettledSessionsView } from "./SettledSessionsPage";
import { SidebarInset } from "./ui/sidebar";

const NO_THREADS: readonly EnvironmentThreadShell[] = [];
const NO_IDS: ReadonlySet<string> = new Set();

export function SettledSessionsRoute() {
  const router = useRouter();
  const navigateToMainApp = useNavigateToMainApp();
  const { unsettleThreadWithUndo } = useThreadActions();
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const serverConfigs = useServerConfigs();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const chatGroupsEnabled = useClientSettings((settings) => settings.sidebarChatGroupsEnabled);
  const chatGroups = useClientSettings((settings) => settings.sidebarChatGroups);
  const boringSidebarEnabled = useClientSettings((settings) => settings.boringSidebarEnabled);
  const projectGroups = useSidebarProjectGroups();
  const minute = useNowMinute();
  const nowIso = `${minute}:00.000Z`;
  const [view, setView] = useState<SettledSessionsView>("group");
  const [visibleCount, setVisibleCount] = useState(THREAD_LIST_SETTLED_INITIAL_COUNT);
  const [leaving, setLeaving] = useState(NO_IDS);
  const [failed, setFailed] = useState(NO_IDS);

  const partition = partitionThreadList({
    threads,
    now: nowIso,
    delegatedUnderParent,
    snoozeEnvironmentIds: serverConfigs,
    settlementEnvironmentIds: serverConfigs,
  });
  const shelf = useOlderSettledShelf({
    scopes: resolveOlderSettledScopes({ environmentIds: [...serverConfigs.keys()] }),
    expanded: true,
    visibleCount,
  });
  const shelves = deriveThreadListShelves({
    workingThreads: NO_THREADS,
    snoozedThreads: NO_THREADS,
    settledThreads: partition.settledThreads,
    workingShelfExpanded: false,
    snoozedShelfExpanded: false,
    settledShelfExpanded: true,
    workingRouteThreadKey: null,
    parkedRouteThreadKey: null,
    settledLimit: visibleCount,
    isListedSettled: shelf.isListed,
    unloadedSettledCount: shelf.unloadedCount(partition.visibleThreads),
  });
  useOlderSettledShelfGrowth(shelf, shelves.listedSettledThreads);

  const allRows = settledSessionRows(
    shelves.visibleSettledThreads,
    chatGroupsEnabled ? chatGroups : null,
    !chatGroupsEnabled && boringSidebarEnabled ? foldersOf(projectGroups) : null,
  );
  const listedIds = new Set(allRows.map((row) => row.id));
  if ([...leaving].some((id) => !listedIds.has(id))) {
    setLeaving(new Set([...leaving].filter((id) => listedIds.has(id))));
  }
  const rows = allRows
    .filter((row) => !leaving.has(row.id))
    .map((row) => (failed.has(row.id) ? { ...row, unsettleFailed: true } : row));
  const status =
    rows.length > 0
      ? "ready"
      : shelf.failed
        ? "error"
        : !bootstrapped || shelf.loading
          ? "loading"
          : "ready";

  const open = (id: string) => {
    const ref = parseScopedThreadKey(id);
    if (ref) {
      void router.navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(ref),
      });
    }
  };
  const unsettle = (id: string) => {
    const ref = parseScopedThreadKey(id);
    if (!ref) return;
    setFailed(new Set([...failed].filter((failedId) => failedId !== id)));
    setLeaving(new Set([...leaving, id]));
    void unsettleThreadWithUndo(ref).then((result) => {
      if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
      setLeaving((current) => new Set([...current].filter((leavingId) => leavingId !== id)));
      setFailed((current) => new Set([...current, id]));
    });
  };

  return (
    <SidebarInset
      {...workspaceAreaProps("settled", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <SettledSessionsPage
        status={status}
        rows={rows}
        totalCount={Math.max(0, shelves.settledCount - leaving.size)}
        hasMore={shelves.hiddenSettledCount > 0}
        loadMoreFailed={shelf.failed && rows.length > 0}
        nowMs={Date.parse(nowIso)}
        view={view}
        onViewChange={setView}
        onOpen={open}
        onUnsettle={unsettle}
        onLoadMore={() => {
          if (shelf.loading) return;
          shelf.retry();
          if (!shelf.failed) setVisibleCount((count) => count + THREAD_LIST_SETTLED_PAGE_COUNT);
        }}
        onRetry={shelf.retry}
        onBack={() => void navigateToMainApp()}
      />
    </SidebarInset>
  );
}
