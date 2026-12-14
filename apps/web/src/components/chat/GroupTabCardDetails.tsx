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
import { ThreadHoverCard } from "../ThreadHoverCard";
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
    <ThreadHoverCard title={thread.title}>
      {props.projectLabel ? (
        <div className="min-w-0 truncate text-foreground/75">{props.projectLabel}</div>
      ) : null}
      <ThreadCoordinator thread={thread} />
      {props.environmentLabel ? (
        <div className="flex min-w-0 items-center gap-2">
          <EnvironmentMachineIcon
            aria-hidden
            kind={props.machine}
            className="size-3 shrink-0 stroke-muted-foreground"
          />
          <div className="min-w-0 truncate text-foreground/75">{props.environmentLabel}</div>
        </div>
      ) : null}
      {topStatus ? (
        <div className={cn("flex min-w-0 items-center gap-2 font-medium", topStatus.className)}>
          <TopStatusIcon icon={topStatus.icon} className="size-3 shrink-0" />
          {topStatus.label}
        </div>
      ) : null}
    </ThreadHoverCard>
  );
});
