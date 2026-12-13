import { useGT, useMessages } from "gt-react";
import { Undo2Icon } from "lucide-react";
import { type KeyboardEvent, type MouseEvent } from "react";

import { formatRelativeTimeLabel } from "../timestampFormat";
import { cn } from "~/lib/utils";
import { Button } from "./ui/button";

export type SettledSessionsView = "group" | "recent";

export interface SettledSessionRow {
  readonly id: string;
  readonly title: string;
  /** Null for a session outside every group; the section key, so two groups may share a name. */
  readonly groupId: string | null;
  /** Display only. */
  readonly groupLabel: string | null;
  readonly settledAt: string;
  readonly unsettling?: boolean;
  readonly unsettleFailed?: boolean;
}

export interface SettledSessionsPageProps {
  readonly status: "loading" | "error" | "ready";
  readonly rows: readonly SettledSessionRow[];
  /** All settled sessions, loaded or not, for the header. */
  readonly totalCount?: number | undefined;
  readonly hasMore: boolean;
  readonly loadMoreFailed: boolean;
  readonly nowMs: number;
  readonly view: SettledSessionsView;
  readonly onViewChange: (view: SettledSessionsView) => void;
  readonly onOpen: (id: string) => void;
  readonly onUnsettle: (id: string) => void;
  readonly onLoadMore: () => void;
  readonly onRetry: () => void;
  readonly onBack: () => void;
}

interface RowSection {
  readonly key: string;
  readonly label: string | null;
  readonly rows: readonly SettledSessionRow[];
}

const bySettledAtDesc = (a: SettledSessionRow, b: SettledSessionRow) =>
  Date.parse(b.settledAt) - Date.parse(a.settledAt);

function sectionsOf(
  rows: readonly SettledSessionRow[],
  view: SettledSessionsView,
  ungrouped: string,
): readonly RowSection[] {
  const sorted = rows.toSorted(bySettledAtDesc);
  if (view === "recent") return [{ key: "all", label: null, rows: sorted }];
  const sections = new Map<string, RowSection>();
  for (const row of sorted) {
    const key = row.groupId ?? "";
    const section = sections.get(key);
    sections.set(key, {
      key,
      label: section?.label ?? row.groupLabel ?? ungrouped,
      rows: [...(section?.rows ?? []), row],
    });
  }
  return [...sections.values()];
}

function ViewSwitch(props: {
  view: SettledSessionsView;
  onViewChange: (view: SettledSessionsView) => void;
}) {
  const gt = useGT();
  const options = [
    { value: "group", label: gt`By group` },
    { value: "recent", label: gt`Recently settled` },
  ] as const;
  return (
    <div className="flex overflow-hidden rounded-md border border-border text-xs">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={props.view === option.value}
          className={cn(
            "px-2 py-1 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            props.view === option.value && "bg-accent font-medium text-foreground",
          )}
          onClick={() => props.onViewChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function focusNextRow(event: MouseEvent<HTMLElement>) {
  const list = event.currentTarget.closest("[data-settled-list]");
  const opens = [...(list?.querySelectorAll<HTMLElement>("[data-settled-open]") ?? [])];
  const index = opens.findIndex((open) => open.parentElement?.contains(event.currentTarget));
  (opens[index + 1] ?? opens[index - 1])?.focus();
}

function SettledRow(props: {
  row: SettledSessionRow;
  showGroup: boolean;
  nowMs: number;
  onOpen: (id: string) => void;
  onUnsettle: (id: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { row } = props;
  return (
    <li className="border-b border-border">
      <div className="flex items-center gap-2 px-2.5 py-1.5 text-xs">
        <button
          type="button"
          data-settled-open
          className="min-w-0 flex-1 truncate text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => props.onOpen(row.id)}
        >
          {row.title}
        </button>
        {props.showGroup ? (
          <span className="shrink-0 rounded-full border border-border px-1.5 text-2xs text-muted-foreground">
            {row.groupLabel ?? gt`Ungrouped`}
          </span>
        ) : null}
        <span className="shrink-0 text-muted-foreground">
          {formatRelativeTimeLabel(row.settledAt, props.nowMs, m)}
        </span>
        <Button
          variant="ghost"
          size="xs"
          disabled={row.unsettling}
          aria-label={gt`Unsettle: ${{ title: row.title }}`}
          onClick={(event) => {
            focusNextRow(event);
            props.onUnsettle(row.id);
          }}
        >
          <Undo2Icon aria-hidden />
          {gt({ context: "settled sessions row: undo ending a session" })`Unsettle`}
        </Button>
      </div>
      {row.unsettleFailed ? (
        <p role="alert" className="px-2.5 pb-1.5 text-xs text-warning-foreground">
          {gt`Could not unsettle`}
        </p>
      ) : null}
    </li>
  );
}

function Skeleton(props: { view: SettledSessionsView }) {
  const gt = useGT();
  return (
    <div role="status" aria-label={gt`Loading settled sessions`} className="space-y-2 p-2.5">
      {Array.from({ length: props.view === "group" ? 6 : 5 }, (_, index) => (
        <div
          key={index}
          data-settled-skeleton
          className={cn(
            "rounded bg-muted",
            props.view === "group" && index % 3 === 0 ? "h-3 w-24" : "h-5",
          )}
        />
      ))}
    </div>
  );
}

export function SettledSessionsPage(props: SettledSessionsPageProps) {
  const gt = useGT();
  const sections = sectionsOf(props.rows, props.view, gt`Ungrouped`);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onBack();
    }
  };
  return (
    <section
      aria-labelledby="settled-sessions-title"
      className="flex min-h-0 flex-1 flex-col bg-background"
      onKeyDown={onKeyDown}
    >
      <header className="flex items-center gap-2 border-b border-border px-2.5 py-2">
        <h1 id="settled-sessions-title" className="text-sm font-semibold">
          {gt`Settled sessions`}
          {props.totalCount === undefined ? null : (
            <span className="ml-2 font-normal text-muted-foreground">{props.totalCount}</span>
          )}
        </h1>
        <div className="ml-auto">
          <ViewSwitch view={props.view} onViewChange={props.onViewChange} />
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {props.status === "loading" ? <Skeleton view={props.view} /> : null}
        {props.status === "error" ? (
          <div role="alert" className="flex flex-col items-center gap-2 p-7 text-center text-xs">
            <p className="text-sm font-medium">{gt`Could not load settled sessions`}</p>
            <Button variant="outline" size="xs" onClick={props.onRetry}>
              {gt`Try again`}
            </Button>
          </div>
        ) : null}
        {props.status === "ready" && props.rows.length === 0 ? (
          <div className="p-7 text-center text-xs text-muted-foreground">
            <p className="mb-1 text-sm font-medium text-foreground">{gt`No settled sessions`}</p>
            <p>{gt`When you settle a session, it shows up here and can come back.`}</p>
          </div>
        ) : null}
        {props.status === "ready" && props.rows.length > 0 ? (
          <div data-settled-list>
            {sections.map((section) => (
              <div key={section.key}>
                {section.label === null ? null : (
                  <h2 className="px-2.5 pt-2 pb-0.5 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {section.label} · {section.rows.length}
                  </h2>
                )}
                <ul>
                  {section.rows.map((row) => (
                    <SettledRow
                      key={row.id}
                      row={row}
                      showGroup={props.view === "recent"}
                      nowMs={props.nowMs}
                      onOpen={props.onOpen}
                      onUnsettle={props.onUnsettle}
                    />
                  ))}
                </ul>
              </div>
            ))}
            {props.loadMoreFailed ? (
              <p role="alert" className="px-2.5 pt-2 text-xs text-warning-foreground">
                {gt`Could not load more`}
              </p>
            ) : null}
            {props.hasMore ? (
              <div className="p-2.5">
                <Button variant="outline" size="xs" onClick={props.onLoadMore}>
                  {gt`Load more`}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
