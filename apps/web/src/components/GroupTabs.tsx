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
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import type { NewSessionKind, NewSessionUnavailable } from "../hooks/useNewSession";
import { observeResize } from "~/lib/observeResize";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { cn } from "~/lib/utils";
import { Button } from "./ui/button";
import { NewSessionMenuItems } from "./NewSessionMenu";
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
  readonly onLabelClick: () => void;
  readonly expanded?: boolean;
  readonly onExpandedChange?: (expanded: boolean) => void;
  readonly cardsSlot?: HTMLElement | null;
  readonly renderDetails?: (id: string) => ReactNode;
  readonly actions?: ReactNode;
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

const FOCUS_KEYS = new Set(["ArrowLeft", "ArrowRight", "Home", "End"]);

function GroupTab(props: {
  tab: GroupTabItem;
  selected: boolean;
  card?: ReactNode;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onOpenMenu: (target: TabMenuTarget) => void;
}) {
  const gt = useGT();
  const { tab, selected } = props;
  const asCard = props.card !== undefined;
  const dimmed = tab.archived || tab.settled || tab.settling;
  const canClose = !dimmed;
  if (tab.loading && !selected) {
    return (
      <span
        aria-hidden
        data-loading-tab
        className={cn("shrink-0 rounded-md bg-muted", asCard ? "h-14" : "h-5 w-20")}
      />
    );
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
  return (
    <div
      data-group-tab-id={tab.id}
      className={cn(
        "flex items-center rounded-md hover:bg-accent",
        asCard ? "min-w-0 items-stretch border border-border" : "shrink-0",
        selected && "bg-accent",
      )}
      onContextMenu={(event) => {
        event.preventDefault();
        openMenu(event.currentTarget);
      }}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        {...(selected ? { "data-workspace-focus-default": "" } : {})}
        tabIndex={selected ? 0 : -1}
        className={cn(
          "flex min-w-0 text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          asCard
            ? "flex-1 flex-col items-stretch gap-1 px-2 py-1.5 text-left"
            : "items-center gap-1.5 py-1.5 pl-2",
          !canClose && "pr-2",
          selected ? "font-medium text-foreground" : "text-muted-foreground",
          (dimmed || tab.draft) && "italic",
          dimmed && "opacity-60",
        )}
        onClick={() => props.onSelect(tab.id)}
        onKeyDown={onKeyDown}
      >
        {asCard ? (
          <>
            <span className="flex min-w-0 items-center gap-1.5">
              <StatusMarks tab={tab} part="before" />
              <span className="truncate text-sm">{tab.title}</span>
              <StatusMarks tab={tab} part="after" />
            </span>
            {props.card}
          </>
        ) : (
          <>
            <StatusMarks tab={tab} part="before" />
            <span className="max-w-[14ch] truncate lg:max-w-44">{tab.title}</span>
            <StatusMarks tab={tab} part="after" />
          </>
        )}
      </button>
      {canClose ? (
        <Button
          variant="ghost"
          size="icon-xs"
          tabIndex={-1}
          className={asCard ? "mt-1 mr-1" : undefined}
          aria-label={
            tab.draft
              ? gt`Discard draft: ${{ title: tab.title }}`
              : gt`Settle chat: ${{ title: tab.title }}`
          }
          onClick={() => props.onClose(tab.id)}
        >
          <XIcon />
        </Button>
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
            size="xs"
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

function GroupTabStrip(props: GroupTabsProps) {
  const gt = useGT();
  const area = workspaceAreaProps("group-tabs", 0.5, gt`Group sessions`);
  const listRef = useRef<HTMLDivElement>(null);
  const controlsId = useId();
  const [menuTarget, setMenuTarget] = useState<TabMenuTarget | null>(null);
  const overflow = useStripOverflow(listRef, props.activeId);
  const cutTabs = props.tabs.filter((tab) => overflow.cutIds.includes(tab.id));
  const expanded = props.expanded === true;
  const scroll = (direction: 1 | -1) =>
    listRef.current?.scrollBy({ left: direction * listRef.current.clientWidth * 0.6 });
  const tabList = (asCards: boolean) => (
    <div
      ref={asCards ? undefined : listRef}
      role="tablist"
      aria-label={gt`Sessions in group ${{ group: props.label }}`}
      data-drag-region-clipped-no-drag={
        !asCards && (overflow.canScrollLeft || overflow.canScrollRight) ? "" : undefined
      }
      className={
        asCards
          ? "grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-1"
          : "flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [&::-webkit-scrollbar]:h-1"
      }
    >
      {props.tabs.map((tab) => (
        <GroupTab
          key={tab.id}
          tab={tab}
          selected={tab.id === props.activeId}
          card={asCards ? (props.renderDetails?.(tab.id) ?? null) : undefined}
          onSelect={props.onSelect}
          onClose={(id) => (tab.draft ? props.onDiscard(id) : props.onSettle(id))}
          onOpenMenu={setMenuTarget}
        />
      ))}
    </div>
  );
  const cards = expanded ? (
    <div id={controlsId} data-group-cards className="w-full basis-full px-2 pb-2">
      {tabList(true)}
    </div>
  ) : null;
  return (
    <>
      <div className="flex min-w-0 flex-1 items-center gap-1" data-group-tabs {...area}>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={expanded ? gt`Hide session cards` : gt`Show session cards`}
          aria-expanded={expanded}
          aria-controls={controlsId}
          onClick={() => props.onExpandedChange?.(!expanded)}
        >
          <ChevronDownIcon aria-hidden className={cn(!expanded && "-rotate-90")} />
        </Button>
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
        <div
          id={expanded ? undefined : controlsId}
          className="hidden min-w-0 flex-1 items-center gap-1 sm:flex"
        >
          <Button
            variant="ghost"
            size="xs"
            className="hidden lg:inline-flex"
            onClick={props.onLabelClick}
          >
            {props.label}
          </Button>
          {expanded ? null : (
            <>
              {overflow.canScrollLeft ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt`Scroll tabs left`}
                  onClick={() => scroll(-1)}
                >
                  <ChevronLeftIcon />
                </Button>
              ) : null}
              {tabList(false)}
              {overflow.canScrollRight ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={gt`Scroll tabs right`}
                  onClick={() => scroll(1)}
                >
                  <ChevronRightIcon />
                </Button>
              ) : null}
              {cutTabs.length > 0 ? (
                <MoreTabsMenu cutTabs={cutTabs} onSelect={props.onSelect} />
              ) : null}
            </>
          )}
        </div>
        <Menu>
          <MenuTrigger
            render={<Button variant="ghost" size="icon-xs" aria-label={gt`New chat in group`} />}
          >
            <PlusIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <NewSessionMenuItems onSelect={props.onNew} unavailable={props.unavailable} />
          </MenuPopup>
        </Menu>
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
      {cards && props.cardsSlot ? createPortal(cards, props.cardsSlot) : cards}
    </>
  );
}

export function GroupTabs(props: GroupTabsProps) {
  if (props.tabs.length < 2) return null;
  return <GroupTabStrip {...props} />;
}
