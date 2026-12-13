import "../../index.css";
import { DndContext } from "@dnd-kit/core";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { attachSidebarTree } from "~/lib/sidebarTree";
import { render } from "../../../test/render";
import { ChatGroupHeader } from "./ChatGroupControls";

const GROUP = { id: "retro", name: "Retro", collapsed: true, threadKeys: [] };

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
    // The header reads only the settings store and the drag context mounted here.
    { router: false },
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
