import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentMachineKind } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ThreadCoordinator } from "../sidebar/ThreadCoordinator";
import {
  resolveThreadStatusSignals,
  resolveThreadTopStatus,
  TopStatusIcon,
} from "../sidebar/threadTopStatus";

export const GroupTabCardDetails = memo(function GroupTabCardDetails(props: {
  thread: EnvironmentThreadShell;
  projectLabel: string | null;
  environmentLabel: string | null;
  machine: EnvironmentMachineKind;
  now: string;
}) {
  const gt = useGT();
  const { thread } = props;
  const localLastVisitedAt = useUiStateStore(
    (state) =>
      state.threadLastVisitedAtById[
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
      ],
  );
  const signals = resolveThreadStatusSignals(
    thread,
    resolveThreadLastVisitedAt(thread.lastVisitedAt, localLastVisitedAt),
    threadWokeAt(thread, { now: props.now }),
  );
  const topStatus = resolveThreadTopStatus(gt, { thread, ...signals });
  return (
    <>
      <span className="flex min-w-0 items-center gap-2 text-xs text-secondary-label">
        {props.projectLabel ? <span className="truncate">{props.projectLabel}</span> : null}
        <ThreadCoordinator thread={thread} />
      </span>
      <span className="flex min-w-0 items-center justify-between gap-2 text-xs">
        {props.environmentLabel ? (
          <span className="flex min-w-0 items-center gap-1.5 text-secondary-label">
            <EnvironmentMachineIcon
              aria-hidden
              kind={props.machine}
              className="size-3.5 shrink-0 text-icon-muted"
            />
            <span className="truncate">{props.environmentLabel}</span>
          </span>
        ) : (
          <span />
        )}
        {topStatus ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 font-medium",
              topStatus.className,
            )}
          >
            <TopStatusIcon icon={topStatus.icon} className="size-3.5" />
            {topStatus.label}
          </span>
        ) : null}
      </span>
    </>
  );
});
