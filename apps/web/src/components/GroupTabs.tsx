import { useGT, plural, part } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import type { NewSessionKind, NewSessionUnavailable } from "../hooks/useNewSession";
import { observeResize } from "~/lib/observeResize";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { cn } from "~/lib/utils";
import { Button } from "./ui/button";
import { NewSessionMenuItems } from "./NewSessionMenu";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { ThreadHoverCardTrigger } from "./ThreadHoverCard";
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";

export interface GroupTabItem {
  readonly id: string;
  readonly title: string;
  readonly running?: boolean;
  readonly attention?: boolean;
  readonly archived?: boolean;
  readonly settled?: boolean;
  readonly settling?: boolean;
  readonly draft?: boolean;
  readonly loading?: boolean;
}

export interface GroupTabsProps {
  readonly label: string;
  readonly tabs: readonly GroupTabItem[];
  readonly activeId: string;
  readonly onSelect: (id: string) => void;
  readonly onSettle: (id: string) => void;
  readonly onUnsettle: (id: string) => void;
  readonly onDiscard: (id: string) => void;
  readonly onArchive: (id: string) => void;
  readonly onRename: (id: string) => void;
  readonly onMove: (id: string) => void;
  readonly onNew: (kind: NewSessionKind) => void;
  readonly unavailable?: NewSessionUnavailable;
  readonly renderDetails?: (id: string) => ReactNode;
  readonly actions?: ReactNode;
  readonly onOpenThreadMenu?: (event: MouseEvent<HTMLElement>) => void;
  readonly menuTriggerRef?: RefObject<HTMLButtonElement | null>;
}

interface StripOverflow {
  readonly cutIds: readonly string[];
  readonly canScrollLeft: boolean;
  readonly canScrollRight: boolean;
}

interface TabMenuTarget {
  readonly id: string;
  readonly anchor: HTMLElement;
}

const NO_OVERFLOW: StripOverflow = { cutIds: [], canScrollLeft: false, canScrollRight: false };

function measureOverflow(list: HTMLElement): StripOverflow {
  const box = list.getBoundingClientRect();
  const cutIds: string[] = [];
  for (const element of list.querySelectorAll<HTMLElement>("[data-group-tab-id]")) {
    const rect = element.getBoundingClientRect();
    if (rect.right > box.right + 1 || rect.left < box.left - 1) {
      cutIds.push(element.dataset.groupTabId ?? "");
    }
  }
  return {
    cutIds,
    canScrollLeft: list.scrollLeft > 1,
    canScrollRight: list.scrollLeft + list.clientWidth < list.scrollWidth - 1,
  };
}

function sameOverflow(a: StripOverflow, b: StripOverflow) {
  return (
    a.canScrollLeft === b.canScrollLeft &&
    a.canScrollRight === b.canScrollRight &&
    a.cutIds.join("\n") === b.cutIds.join("\n")
  );
}

function useStripOverflow(listRef: RefObject<HTMLDivElement | null>, activeId: string) {
  const [overflow, setOverflow] = useState(NO_OVERFLOW);
  const measure = useEffectEvent(() => {
    const list = listRef.current;
    if (!list) return;
    const next = measureOverflow(list);
    setOverflow((current) => (sameOverflow(current, next) ? current : next));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- which tabs are cut is only known from the committed layout, and any title or tab change moves it
  useLayoutEffect(() => {
    measure();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the strip's scroll position and width are reported by the DOM only
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.addEventListener("scroll", measure, { passive: true });
    const stopObserving = observeResize(list, measure);
    return () => {
      list.removeEventListener("scroll", measure);
      stopObserving();
    };
  }, [listRef]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the selected tab visible when the strip overflows
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-group-tab-id="${CSS.escape(activeId)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [listRef, activeId]);
  return overflow;
}

function StatusMarks(props: { tab: GroupTabItem; part: "before" | "after" }) {
  const gt = useGT();
  if (props.part === "before") {
    return props.tab.attention ? (
      <span
        role="img"
        aria-label={gt`Needs attention`}
        className="font-bold text-warning-foreground"
      >
        !
      </span>
    ) : null;
  }
  return props.tab.running ? (
    <span
      role="img"
      aria-label={gt`Running`}
      className="size-1.5 shrink-0 rounded-full bg-primary"
    />
  ) : null;
}

function focusSiblingTab(event: KeyboardEvent<HTMLElement>) {
  const tabs = [
    ...(event.currentTarget
      .closest('[role="tablist"]')
      ?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
  ];
  const index = tabs.indexOf(event.currentTarget);
  const target =
    event.key === "Home"
      ? tabs[0]
      : event.key === "End"
        ? tabs.at(-1)
        : tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
  target?.focus();
}

const tabActionClassName =
  "inline-flex h-full shrink-0 cursor-pointer items-center rounded-md bg-transparent text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

const FOCUS_KEYS = new Set(["ArrowLeft", "ArrowRight", "Home", "End"]);

function GroupTab(props: {
  tab: GroupTabItem;
  selected: boolean;
  details?: ReactNode;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onOpenMenu: (target: TabMenuTarget) => void;
  onOpenThreadMenu?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
  menuTriggerRef?: RefObject<HTMLButtonElement | null> | undefined;
}) {
  const gt = useGT();
  const { tab, selected, onOpenThreadMenu, menuTriggerRef } = props;
  const dimmed = tab.archived || tab.settled || tab.settling;
  const canClose = !dimmed;
  if (tab.loading && !selected) {
    return <span aria-hidden data-loading-tab className="h-6 w-20 shrink-0 rounded-md bg-muted" />;
  }
  const openMenu = (element: HTMLElement) => props.onOpenMenu({ id: tab.id, anchor: element });
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (FOCUS_KEYS.has(event.key)) {
      event.preventDefault();
      focusSiblingTab(event);
    } else if (canClose && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      props.onClose(tab.id);
    } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      openMenu(event.currentTarget);
    }
  };
  const tabButton = (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      {...(selected ? { "data-workspace-focus-default": "" } : {})}
      tabIndex={selected ? 0 : -1}
      className={cn(
        "flex h-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md pl-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        canClose ? "pr-0.5" : "pr-2",
        (dimmed || tab.draft) && "italic",
      )}
      onClick={() => props.onSelect(tab.id)}
      onKeyDown={onKeyDown}
    >
      <StatusMarks tab={tab} part="before" />
      <span className="max-w-[14ch] truncate lg:max-w-44">{tab.title}</span>
      <StatusMarks tab={tab} part="after" />
    </button>
  );
  return (
    <div
      data-group-tab-id={tab.id}
      className={cn(
        "group/tab flex h-6 shrink-0 items-center rounded-md text-xs",
        selected
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        dimmed && "opacity-60",
      )}
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event.currentTarget);
      }}
    >
      {props.details ? (
        <ThreadHoverCardTrigger side="bottom" card={props.details} render={tabButton} />
      ) : (
        tabButton
      )}
      {selected && onOpenThreadMenu ? (
        <button
          ref={menuTriggerRef}
          type="button"
          aria-haspopup="menu"
          aria-label={gt`Thread actions for ${{ title: tab.title }}`}
          onClick={(event) => onOpenThreadMenu(event)}
          className={cn(
            tabActionClassName,
            "px-0.5 opacity-0 transition-opacity group-hover/tab:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
          )}
        >
          <ChevronDownIcon aria-hidden className="size-3" />
        </button>
      ) : null}
      {canClose ? (
        <SharedTooltipTrigger
          side="bottom"
          render={
            <button
              type="button"
              tabIndex={-1}
              aria-label={
                tab.draft
                  ? gt`Discard draft: ${{ title: tab.title }}`
                  : gt`Settle chat: ${{ title: tab.title }}`
              }
              onClick={() => props.onClose(tab.id)}
              className={cn(tabActionClassName, "px-1.5")}
            />
          }
          label={tab.draft ? gt`Discard draft` : gt`Settle thread`}
        >
          {tab.draft ? <XIcon className="size-3" /> : <CheckIcon className="size-3" />}
        </SharedTooltipTrigger>
      ) : null}
    </div>
  );
}

function MoreTabsMenu(props: { cutTabs: readonly GroupTabItem[]; onSelect: (id: string) => void }) {
  const gt = useGT();
  const { cutTabs } = props;
  const inheritsAttention = cutTabs.some((tab) => tab.attention);
  const count = cutTabs.length;
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={gt`${plural(
              { count },
              {
                one: part`${{ count }} more session`,
                other: part`${{ count }} more sessions`,
              },
            )}`}
          />
        }
      >
        <span>+{count}</span>
        {inheritsAttention ? (
          <StatusMarks tab={{ id: "", title: "", attention: true }} part="before" />
        ) : null}
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {cutTabs.map((tab) => (
          <MenuItem key={tab.id} onClick={() => props.onSelect(tab.id)}>
            <StatusMarks tab={tab} part="before" />
            {tab.title}
            <StatusMarks tab={tab} part="after" />
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

function NarrowTabAction(props: {
  tab: GroupTabItem;
  onSettle: (id: string) => void;
  onUnsettle: (id: string) => void;
  onDiscard: (id: string) => void;
}) {
  const gt = useGT();
  const { tab } = props;
  if (tab.settled) {
    return (
      <MenuItem
        aria-label={gt`Unsettle chat: ${{ title: tab.title }}`}
        onClick={() => props.onUnsettle(tab.id)}
      >
        {gt({ context: "group tab menu: undo ending a session" })`Unsettle`}
      </MenuItem>
    );
  }
  if (tab.archived || tab.settling) return null;
  return tab.draft ? (
    <MenuItem
      aria-label={gt`Discard draft: ${{ title: tab.title }}`}
      onClick={() => props.onDiscard(tab.id)}
    >
      {gt`Discard`}
    </MenuItem>
  ) : (
    <MenuItem
      aria-label={gt`Settle chat: ${{ title: tab.title }}`}
      onClick={() => props.onSettle(tab.id)}
    >
      {gt({ context: "group tab menu: end a session" })`Settle`}
    </MenuItem>
  );
}

function NarrowSelector(
  props: Pick<
    GroupTabsProps,
    "label" | "tabs" | "activeId" | "onSelect" | "onSettle" | "onUnsettle" | "onDiscard"
  > & { onOpenMenu: (target: TabMenuTarget) => void },
) {
  const gt = useGT();
  const { label, tabs, activeId } = props;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const active = tabs.find((tab) => tab.id === activeId);
  const otherNeedsAttention = tabs.some((tab) => tab.id !== activeId && tab.attention);
  const count = tabs.length;
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <Button
            ref={triggerRef}
            variant="ghost"
            size="xs"
            className="min-w-0 flex-1 justify-start sm:hidden"
          />
        }
      >
        <span className="truncate">
          {label} · {active?.title}
        </span>
        {otherNeedsAttention ? (
          <StatusMarks tab={{ id: "", title: "", attention: true }} part="before" />
        ) : null}
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuGroup>
          <MenuGroupLabel>
            {gt`${plural(
              { count },
              {
                one: part`${{ group: label }} · ${{ count }} session`,
                other: part`${{ group: label }} · ${{ count }} sessions`,
              },
            )}`}
          </MenuGroupLabel>
          {tabs.map((tab) => (
            <MenuGroup
              key={tab.id}
              className="flex items-center"
              onContextMenu={(event) => {
                event.preventDefault();
                if (!triggerRef.current) return;
                setOpen(false);
                props.onOpenMenu({ id: tab.id, anchor: triggerRef.current });
              }}
            >
              <MenuItem className="min-w-0 flex-1" onClick={() => props.onSelect(tab.id)}>
                <CheckIcon className={cn(tab.id !== activeId && "invisible")} />
                <StatusMarks tab={tab} part="before" />
                {tab.title}
                <StatusMarks tab={tab} part="after" />
              </MenuItem>
              <NarrowTabAction
                tab={tab}
                onSettle={props.onSettle}
                onUnsettle={props.onUnsettle}
                onDiscard={props.onDiscard}
              />
            </MenuGroup>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

function TabActionsMenu(props: {
  target: TabMenuTarget | null;
  tab: GroupTabItem | undefined;
  onClose: () => void;
  onSettle: (id: string) => void;
  onUnsettle: (id: string) => void;
  onArchive: (id: string) => void;
  onRename: (id: string) => void;
  onMove: (id: string) => void;
}) {
  const gt = useGT();
  const { target, tab } = props;
  const run = (action: (id: string) => void) => () => {
    if (target) action(target.id);
  };
  return (
    <Menu open={target !== null} onOpenChange={(open) => (open ? undefined : props.onClose())}>
      <MenuPopup anchor={target?.anchor} align="start">
        {tab?.settled ? (
          <MenuItem onClick={run(props.onUnsettle)}>{gt({
            context: "group tab menu: undo ending a session",
          })`Unsettle`}</MenuItem>
        ) : (
          <>
            <MenuItem
              disabled={!tab || tab.archived || tab.draft || tab.settling}
              onClick={run(props.onSettle)}
            >
              {gt({ context: "group tab menu: end a session" })`Settle`}
            </MenuItem>
            <MenuItem disabled={!tab || tab.archived || tab.draft} onClick={run(props.onArchive)}>
              {gt`Archive`}
            </MenuItem>
            <MenuItem disabled={!tab || tab.draft} onClick={run(props.onRename)}>
              {gt`Rename`}
            </MenuItem>
            <MenuItem disabled={!tab || tab.draft} onClick={run(props.onMove)}>
              {gt`Move to another group`}
            </MenuItem>
          </>
        )}
      </MenuPopup>
    </Menu>
  );
}

/** The plus that starts a session in the open session's group, with or without a strip beside it. */
export function NewInGroupMenu(props: {
  readonly onNew: (kind: NewSessionKind) => void;
  readonly unavailable?: NewSessionUnavailable | undefined;
}) {
  const gt = useGT();
  return (
    <Menu>
      <MenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={gt`New chat in group`} />}
      >
        <PlusIcon className="size-4 text-current opacity-80" />
      </MenuTrigger>
      <MenuPopup align="end" finalFocus={(closeType) => closeType === "keyboard"}>
        <NewSessionMenuItems onSelect={props.onNew} unavailable={props.unavailable} />
      </MenuPopup>
    </Menu>
  );
}

function GroupTabStrip(props: GroupTabsProps) {
  const gt = useGT();
  const area = workspaceAreaProps("group-tabs", 0.5, gt`Group sessions`);
  const listRef = useRef<HTMLDivElement>(null);
  const [menuTarget, setMenuTarget] = useState<TabMenuTarget | null>(null);
  const overflow = useStripOverflow(listRef, props.activeId);
  const cutTabs = props.tabs.filter((tab) => overflow.cutIds.includes(tab.id));
  const scroll = (direction: 1 | -1) =>
    listRef.current?.scrollBy({ left: direction * listRef.current.clientWidth * 0.6 });
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1" data-group-tabs {...area}>
      <NarrowSelector
        label={props.label}
        tabs={props.tabs}
        activeId={props.activeId}
        onSelect={props.onSelect}
        onSettle={props.onSettle}
        onUnsettle={props.onUnsettle}
        onDiscard={props.onDiscard}
        onOpenMenu={setMenuTarget}
      />
      <div className="hidden min-w-0 flex-1 items-center gap-1 sm:flex">
        {overflow.canScrollLeft ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={gt`Scroll tabs left`}
            onClick={() => scroll(-1)}
          >
            <ChevronLeftIcon />
          </Button>
        ) : null}
        <div
          ref={listRef}
          role="tablist"
          aria-label={gt`Sessions in group ${{ group: props.label }}`}
          data-drag-region-clipped-no-drag={
            overflow.canScrollLeft || overflow.canScrollRight ? "" : undefined
          }
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [&::-webkit-scrollbar]:h-1"
        >
          {props.tabs.map((tab) => (
            <GroupTab
              key={tab.id}
              tab={tab}
              selected={tab.id === props.activeId}
              details={props.renderDetails?.(tab.id)}
              onSelect={props.onSelect}
              onClose={(id) => (tab.draft ? props.onDiscard(id) : props.onSettle(id))}
              onOpenMenu={setMenuTarget}
              onOpenThreadMenu={props.onOpenThreadMenu}
              menuTriggerRef={props.menuTriggerRef}
            />
          ))}
        </div>
        {overflow.canScrollRight ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={gt`Scroll tabs right`}
            onClick={() => scroll(1)}
          >
            <ChevronRightIcon />
          </Button>
        ) : null}
        {cutTabs.length > 0 ? <MoreTabsMenu cutTabs={cutTabs} onSelect={props.onSelect} /> : null}
      </div>
      <NewInGroupMenu onNew={props.onNew} unavailable={props.unavailable} />
      {props.actions}
      <TabActionsMenu
        target={menuTarget}
        tab={props.tabs.find((tab) => tab.id === menuTarget?.id)}
        onClose={() => setMenuTarget(null)}
        onSettle={props.onSettle}
        onUnsettle={props.onUnsettle}
        onArchive={props.onArchive}
        onRename={props.onRename}
        onMove={props.onMove}
      />
    </div>
  );
}

/** A group with one session keeps its title and gains the strip's plus, inside the strip's styling scope. */
export function SoloGroupNew(props: {
  readonly onNew: (kind: NewSessionKind) => void;
  readonly unavailable?: NewSessionUnavailable | undefined;
}) {
  return (
    <li className="flex shrink-0 items-center" data-group-tabs>
      <NewInGroupMenu onNew={props.onNew} unavailable={props.unavailable} />
    </li>
  );
}

export function GroupTabs(props: GroupTabsProps) {
  if (props.tabs.length < 2) return null;
  return <GroupTabStrip {...props} />;
}
