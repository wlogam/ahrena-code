import "../index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { GroupTabs, type GroupTabItem, type GroupTabsProps } from "./GroupTabs";

const TABS: readonly GroupTabItem[] = [
  { id: "a", title: "Spec do catálogo" },
  { id: "b", title: "Cronograma web", running: true },
  { id: "c", title: "Kick-off notas", attention: true },
  { id: "d", title: "Status Preview" },
];

function setup(overrides: Partial<GroupTabsProps> = {}) {
  const handlers = {
    onSelect: vi.fn(),
    onHide: vi.fn(),
    onUnhide: vi.fn(),
    onArchive: vi.fn(),
    onRename: vi.fn(),
    onMove: vi.fn(),
    onNew: vi.fn(),
    onLabelClick: vi.fn(),
  };
  const props: GroupTabsProps = {
    label: "Retro",
    tabs: TABS,
    activeId: "a",
    hiddenTabs: [],
    ...handlers,
    ...overrides,
  };
  return { props, handlers };
}

async function wide() {
  await page.viewport(1280, 800);
}

// The strip takes everything through props, so no router is involved.
const NO_ROUTER = { router: false } as const;

it("draws the group's tabs with the active one selected and the sessions' signals", async () => {
  await wide();
  const { props } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  const list = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(list).toBeVisible();
  await expect.element(list.getByRole("tab")).toHaveLength(4);
  await expect
    .element(page.getByRole("tab", { name: "Spec do catálogo" }))
    .toHaveAttribute("aria-selected", "true");
  await expect
    .element(page.getByRole("tab", { name: "Status Preview" }))
    .toHaveAttribute("aria-selected", "false");
  const attention = page.getByRole("tab", { name: /Kick-off notas/ });
  expect(attention.element().firstElementChild?.getAttribute("aria-label")).toBe("Needs attention");
  const running = page.getByRole("tab", { name: /Cronograma web/ });
  expect(running.element().lastElementChild?.getAttribute("aria-label")).toBe("Running");
  await expect.element(page.getByRole("button", { name: "Retro" })).toBeVisible();
});

it("draws nothing for fewer than two visible tabs", async () => {
  await wide();
  const { props } = setup({ tabs: TABS.slice(0, 1) });
  await using screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  expect(screen.container.querySelector('[role="tablist"]')).toBeNull();
});

it("marks an open archived session as dimmed without a hide button, and a draft as hideable", async () => {
  await wide();
  const { props } = setup({
    tabs: [
      { id: "a", title: "Ativa A" },
      { id: "z", title: "Antiga", archived: true },
      { id: "r", title: "Rascunho", draft: true },
    ],
    activeId: "z",
  });
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  await expect
    .element(page.getByRole("button", { name: "Hide tab: Antiga" }))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Hide tab: Rascunho" })).toBeVisible();
  await expect.element(page.getByRole("tab", { name: "Antiga" })).toHaveClass(/italic/);
  await expect.element(page.getByRole("tab", { name: "Rascunho" })).toHaveClass(/italic/);
});

it("shows only the active tab's title while the group loads, without extra tab roles", async () => {
  await wide();
  const { props } = setup({
    tabs: [
      { id: "a", title: "Sessão atual" },
      { id: "b", title: "", loading: true },
      { id: "c", title: "", loading: true },
    ],
  });
  await using screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  await expect.element(page.getByRole("tab")).toHaveLength(1);
  expect(screen.container.querySelectorAll("[data-loading-tab]")).toHaveLength(2);
});

it("selects, hides and creates through the callbacks", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  await userEvent.click(page.getByRole("tab", { name: "Status Preview" }));
  expect(handlers.onSelect).toHaveBeenCalledWith("d");
  await userEvent.click(page.getByRole("button", { name: "Hide tab: Status Preview" }));
  expect(handlers.onHide).toHaveBeenCalledWith("d");
  await userEvent.click(page.getByRole("button", { name: "New chat in group" }));
  expect(handlers.onNew).toHaveBeenCalledOnce();
  await userEvent.click(page.getByRole("button", { name: "Retro" }));
  expect(handlers.onLabelClick).toHaveBeenCalledOnce();
});

it("moves focus with the arrow keys, Home and End, and hides with Delete", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  const first = page.getByRole("tab", { name: "Spec do catálogo" });
  first.element().focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(page.getByRole("tab", { name: /Cronograma web/ })).toHaveFocus();
  await userEvent.keyboard("{End}");
  await expect.element(page.getByRole("tab", { name: "Status Preview" })).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(first).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(page.getByRole("tab", { name: "Status Preview" })).toHaveFocus();
  await userEvent.keyboard("{Home}");
  await expect.element(first).toHaveFocus();
  expect(first.element().getAttribute("tabindex")).toBe("0");
  expect(page.getByRole("tab", { name: "Status Preview" }).element().getAttribute("tabindex")).toBe(
    "-1",
  );
  await userEvent.keyboard("{ArrowRight}{Delete}");
  expect(handlers.onHide).toHaveBeenCalledWith("b");
});

it("opens the tab menu with the right button and with Shift+F10", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  await userEvent.click(page.getByRole("tab", { name: "Status Preview" }), { button: "right" });
  await expect.element(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "Move to another group" })).toBeVisible();
  await userEvent.click(page.getByRole("menuitem", { name: "Archive" }));
  expect(handlers.onArchive).toHaveBeenCalledWith("d");
  page
    .getByRole("tab", { name: /Kick-off notas/ })
    .element()
    .focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await userEvent.click(page.getByRole("menuitem", { name: "Rename" }));
  expect(handlers.onRename).toHaveBeenCalledWith("c");
});

it("lists the tabs that do not fit, inherits their alert, and restores hidden ones", async () => {
  await wide();
  const tabs: GroupTabItem[] = Array.from({ length: 9 }, (_, index) => ({
    id: `t${index}`,
    title: `Sessão número ${index}`,
    attention: index === 8,
  }));
  const { props, handlers } = setup({
    tabs,
    activeId: "t0",
    hiddenTabs: [{ id: "h1", title: "Oculta um" }],
  });
  const container = document.createElement("div");
  container.style.width = "560px";
  document.body.append(container);
  await using _screen = await render(<GroupTabs {...props} />, { ...NO_ROUTER, container });
  const more = page.getByRole("button", { name: /more sessions/ });
  await expect.element(more).toBeVisible();
  expect(more.element().querySelector('[aria-label="Needs attention"]')).not.toBeNull();
  await expect.element(page.getByRole("button", { name: "Scroll tabs right" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Scroll tabs left" }))
    .not.toBeInTheDocument();
  await userEvent.click(more);
  await expect.element(page.getByText("Hidden in this strip (1)")).toBeVisible();
  await userEvent.click(page.getByRole("menuitem", { name: "Oculta um" }));
  expect(handlers.onUnhide).toHaveBeenCalledWith("h1");
});

it("becomes a selector under 640px that flags another session needing an answer", async () => {
  await page.viewport(600, 800);
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER);
  await expect.element(page.getByRole("tablist")).not.toBeInTheDocument();
  const selector = page.getByRole("button", { name: /Retro · Spec do catálogo/ });
  await expect.element(selector).toBeVisible();
  expect(selector.element().querySelector('[aria-label="Needs attention"]')).not.toBeNull();
  await userEvent.click(selector);
  await userEvent.click(page.getByRole("menuitem", { name: /Status Preview/ }));
  expect(handlers.onSelect).toHaveBeenCalledWith("d");
});
