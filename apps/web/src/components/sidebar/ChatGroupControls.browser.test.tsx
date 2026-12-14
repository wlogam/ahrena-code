import "../../index.css";
import { DndContext } from "@dnd-kit/core";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ComponentProps } from "react";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { attachSidebarTree } from "~/lib/sidebarTree";
import { render } from "../../../test/render";
import { ChatGroupHeader, ChatStatusTabs } from "./ChatGroupControls";

const GROUP = { id: "retro", name: "Retro", collapsed: true, threadKeys: [] };
const SETTINGS_STORE_AND_DRAG_CONTEXT_ONLY = { router: false } as const;
const PROPS_ONLY_TABS_NO_ROUTER = { router: false } as const;

async function mount(expanded: boolean) {
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    sidebarChatGroups: [{ ...GROUP, collapsed: !expanded }],
  });
  const onOpenLatest = vi.fn();
  const screen = await render(
    <DndContext>
      <ul ref={attachSidebarTree}>
        <ChatGroupHeader
          group={{ ...GROUP, collapsed: !expanded }}
          members={[]}
          expanded={expanded}
          now="2026-01-01T00:00:00.000Z"
          projects={[]}
          onNewThread={() => {}}
          onOpenLatest={onOpenLatest}
        />
      </ul>
    </DndContext>,
    SETTINGS_STORE_AND_DRAG_CONTEXT_ONLY,
  );
  return { screen, onOpenLatest };
}

const collapsed = () => getClientSettings().sidebarChatGroups[0]?.collapsed;

it("opens the latest session from the name and folds only from the arrow", async () => {
  const { screen, onOpenLatest } = await mount(false);
  await using _screen = screen;
  await userEvent.click(page.getByRole("button", { name: "Expand group" }));
  await vi.waitFor(() => expect(collapsed()).toBe(false));
  expect(onOpenLatest).not.toHaveBeenCalled();
  __setClientSettingsForTests({
    ...getClientSettings(),
    sidebarChatGroups: [{ ...GROUP, collapsed: true }],
  });
  await userEvent.click(page.getByRole("button", { name: /^Retro/ }));
  expect(onOpenLatest).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(collapsed()).toBe(false));
});

it("opens the latest session with Enter and folds with the arrow keys", async () => {
  const { screen, onOpenLatest } = await mount(true);
  await using _screen = screen;
  page
    .getByRole("button", { name: /^Retro/ })
    .element()
    .focus();
  await userEvent.keyboard("{ArrowLeft}");
  await vi.waitFor(() => expect(collapsed()).toBe(true));
  expect(onOpenLatest).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(onOpenLatest).toHaveBeenCalledOnce();
});

const THREADS: readonly EnvironmentThreadShell[] = [];

function mountTabs(overrides: Partial<ComponentProps<typeof ChatStatusTabs>> = {}) {
  const onSortChange = vi.fn();
  return {
    onSortChange,
    element: (
      <ChatStatusTabs
        value="all"
        onChange={() => {}}
        threads={THREADS}
        settledCount={0}
        now="2026-01-01T00:00:00.000Z"
        sort="group"
        onSortChange={onSortChange}
        {...overrides}
      />
    ),
  };
}

it("offers Settled in the More menu between Snoozed and Idle, each with its count", async () => {
  const onChange = vi.fn();
  const { element } = mountTabs({ onChange, settledCount: 7 });
  await using _screen = await render(element, PROPS_ONLY_TABS_NO_ROUTER);
  await userEvent.click(page.getByRole("button", { name: "More status filters" }));
  const items = page.getByRole("menuitemradio").elements();
  expect(items.map((item) => item.textContent?.replace(/\d+$/, "").trim())).toEqual([
    "Snoozed",
    "Settled",
    "Idle",
    "Issues",
  ]);
  expect(items.map((item) => item.textContent?.match(/\d+$/)?.[0])).toEqual(["0", "7", "0", "0"]);
  await userEvent.click(page.getByRole("menuitemradio", { name: /Settled/ }));
  expect(onChange).toHaveBeenCalledWith("settled");
});

it("sorts the Settled list by when it was settled, from the same sort button", async () => {
  const { element, onSortChange } = mountTabs({ value: "settled" });
  await using _screen = await render(element, PROPS_ONLY_TABS_NO_ROUTER);
  await userEvent.click(page.getByRole("button", { name: "Sort" }));
  await expect.element(page.getByRole("menuitemradio", { name: "By group" })).toBeChecked();
  expect(page.getByRole("menuitemradio", { name: "Most recent" }).elements()).toHaveLength(0);
  await userEvent.click(page.getByRole("menuitemradio", { name: "Recently settled" }));
  expect(onSortChange).toHaveBeenCalledWith("recent");
});

it("sorts from an icon button next to More, and marks a non-default order", async () => {
  const { element, onSortChange } = mountTabs();
  await using screen = await render(element, PROPS_ONLY_TABS_NO_ROUTER);
  const sort = page.getByRole("button", { name: "Sort" });
  expect(screen.container.querySelector("[data-sort-changed]")).toBeNull();
  await userEvent.click(sort);
  await expect.element(page.getByRole("menuitemradio", { name: "By group" })).toBeChecked();
  await userEvent.click(page.getByRole("menuitemradio", { name: "Most recent" }));
  expect(onSortChange).toHaveBeenCalledWith("recent");
  await screen.rerender(mountTabs({ sort: "recent" }).element);
  expect(screen.container.querySelector("[data-sort-changed]")).not.toBeNull();
});

it("counts every known settled session beside Settled, and keeps them out of All", async () => {
  const { element } = mountTabs({ settledCount: 12 });
  await using screen = await render(element, PROPS_ONLY_TABS_NO_ROUTER);
  expect(page.getByRole("tab", { name: /^All/ }).element().textContent).toBe("All0");
  await userEvent.click(page.getByRole("button", { name: "More status filters" }));
  const settled = page.getByRole("menuitemradio", { name: /Settled/ });
  await vi.waitFor(() => expect(settled.element().textContent).toBe("Settled12"));
  expect(screen.container.textContent).not.toContain("12");
});
