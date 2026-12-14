import "../index.css";
import { expect, it, vi } from "vite-plus/test";
import { CheckIcon } from "lucide-react";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { SharedTooltipProvider } from "./ui/shared-tooltip";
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
    onSettle: vi.fn(),
    onUnsettle: vi.fn(),
    onDiscard: vi.fn(),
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
    ...handlers,
    ...overrides,
  };
  return { props, handlers };
}

async function wide() {
  await page.viewport(1280, 800);
}

const NO_ROUTER_PROPS_ONLY_STRIP = { router: false } as const;

it("draws the group's tabs with the active one selected and the sessions' signals", async () => {
  await wide();
  const { props } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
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
  expect(page.getByRole("button", { name: "Retro", exact: true }).elements()).toHaveLength(0);
});

it("draws nothing for fewer than two visible tabs", async () => {
  await wide();
  const { props } = setup({ tabs: TABS.slice(0, 1) });
  await using screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  expect(screen.container.querySelector('[role="tablist"]')).toBeNull();
});

it("dims an open archived or settled session and one being settled, none with a close button, and a draft's close discards it", async () => {
  await wide();
  const { props, handlers } = setup({
    tabs: [
      { id: "a", title: "Ativa A" },
      { id: "z", title: "Antiga", archived: true },
      { id: "s", title: "Encerrada", settled: true },
      { id: "p", title: "Pendente", settling: true },
      { id: "r", title: "Rascunho", draft: true },
    ],
    activeId: "z",
  });
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  for (const title of ["Antiga", "Encerrada", "Pendente"]) {
    await expect
      .element(page.getByRole("button", { name: `Settle chat: ${title}` }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole("tab", { name: title })).toHaveClass(/italic/);
  }
  await expect.element(page.getByRole("button", { name: "Settle chat: Ativa A" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Discard draft: Rascunho" }));
  expect(handlers.onDiscard).toHaveBeenCalledWith("r");
  expect(handlers.onSettle).not.toHaveBeenCalled();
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
  await using screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await expect.element(page.getByRole("tab")).toHaveLength(1);
  expect(screen.container.querySelectorAll("[data-loading-tab]")).toHaveLength(2);
});

it("selects, settles and creates through the callbacks", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await userEvent.click(page.getByRole("tab", { name: "Status Preview" }));
  expect(handlers.onSelect).toHaveBeenCalledWith("d");
  await userEvent.click(page.getByRole("button", { name: "Settle chat: Status Preview" }));
  expect(handlers.onSettle).toHaveBeenCalledWith("d");
  expect(page.getByRole("button", { name: /^Hide tab/ }).elements()).toHaveLength(0);
});

it("moves focus with the arrow keys, Home and End, and settles with Delete and Backspace", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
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
  expect(handlers.onSettle).toHaveBeenCalledWith("b");
  await userEvent.keyboard("{Backspace}");
  expect(handlers.onSettle).toHaveBeenCalledTimes(2);
});

it("opens the tab menu with the right button and with Shift+F10", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await userEvent.click(page.getByRole("tab", { name: "Status Preview" }), { button: "right" });
  await expect.element(page.getByRole("menuitem", { name: "Settle" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "Move to another group" })).toBeVisible();
  await userEvent.click(page.getByRole("menuitem", { name: "Settle" }));
  expect(handlers.onSettle).toHaveBeenCalledWith("d");
  await userEvent.click(page.getByRole("tab", { name: "Status Preview" }), { button: "right" });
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

it("offers only Unsettle on a settled tab's menu", async () => {
  await wide();
  const { props, handlers } = setup({
    tabs: [...TABS, { id: "s", title: "Encerrada", settled: true }],
    activeId: "s",
  });
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await userEvent.click(page.getByRole("tab", { name: "Encerrada" }), { button: "right" });
  await expect.element(page.getByRole("menuitem", { name: "Archive" })).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("menuitem", { name: "Unsettle" }));
  expect(handlers.onUnsettle).toHaveBeenCalledWith("s");
});

it("lists the tabs that do not fit and inherits their alert, with no hidden-tabs section", async () => {
  await wide();
  const tabs: GroupTabItem[] = Array.from({ length: 9 }, (_, index) => ({
    id: `t${index}`,
    title: `Sessão número ${index}`,
    attention: index === 8,
  }));
  const { props } = setup({
    tabs,
    activeId: "t0",
  });
  const container = document.createElement("div");
  container.style.width = "560px";
  document.body.append(container);
  await using _screen = await render(<GroupTabs {...props} />, {
    ...NO_ROUTER_PROPS_ONLY_STRIP,
    container,
  });
  const more = page.getByRole("button", { name: /more sessions/ });
  await expect.element(more).toBeVisible();
  expect(more.element().querySelector('[aria-label="Needs attention"]')).not.toBeNull();
  await expect.element(page.getByRole("button", { name: "Scroll tabs right" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Scroll tabs left" }))
    .not.toBeInTheDocument();
  await userEvent.click(more);
  await expect.element(page.getByRole("menuitem", { name: /Sessão número 8/ })).toBeVisible();
  await expect.element(page.getByText(/Hidden in this strip/)).not.toBeInTheDocument();
});

it("keeps the strip out of the desktop drag region only while it scrolls", async () => {
  await wide();
  const tabs: GroupTabItem[] = Array.from({ length: 9 }, (_, index) => ({
    id: `t${index}`,
    title: `Sessão número ${index}`,
  }));
  const container = document.createElement("div");
  container.style.width = "560px";
  document.body.append(container);
  const { props } = setup({ tabs, activeId: "t0" });
  await using _screen = await render(<GroupTabs {...props} />, {
    ...NO_ROUTER_PROPS_ONLY_STRIP,
    container,
  });
  const list = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(page.getByRole("button", { name: "Scroll tabs right" })).toBeVisible();
  await expect.element(list).toHaveAttribute("data-drag-region-clipped-no-drag");
});

it("leaves the strip in the desktop drag region when every tab fits", async () => {
  await wide();
  const { props } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  const list = page.getByRole("tablist", { name: "Sessions in group Retro" });
  await expect.element(list).toBeVisible();
  await expect.element(list).not.toHaveAttribute("data-drag-region-clipped-no-drag");
});

it("becomes a selector under 640px that flags another session needing an answer", async () => {
  await page.viewport(600, 800);
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await expect.element(page.getByRole("tablist")).not.toBeInTheDocument();
  const selector = page.getByRole("button", { name: /Retro · Spec do catálogo/ });
  await expect.element(selector).toBeVisible();
  expect(selector.element().querySelector('[aria-label="Needs attention"]')).not.toBeNull();
  await userEvent.click(selector);
  await userEvent.click(page.getByRole("menuitem", { name: "Status Preview", exact: true }));
  expect(handlers.onSelect).toHaveBeenCalledWith("d");
});

it("settles with the keyboard, then discards, unsettles and opens the actions menu from the narrow selector", async () => {
  await page.viewport(600, 800);
  const { props, handlers } = setup({
    tabs: [
      ...TABS,
      { id: "r", title: "Rascunho", draft: true },
      { id: "s", title: "Encerrada", settled: true },
    ],
  });
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  const selector = page.getByRole("button", { name: /Retro · Spec do catálogo/ });
  selector.element().focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard("{ArrowDown>7}");
  await expect
    .element(page.getByRole("menuitem", { name: "Settle chat: Status Preview" }))
    .toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(handlers.onSettle).toHaveBeenCalledWith("d");
  await userEvent.click(selector);
  await userEvent.click(page.getByRole("menuitem", { name: "Discard draft: Rascunho" }));
  expect(handlers.onDiscard).toHaveBeenCalledWith("r");
  await userEvent.click(selector);
  await userEvent.click(page.getByRole("menuitem", { name: "Unsettle chat: Encerrada" }));
  expect(handlers.onUnsettle).toHaveBeenCalledWith("s");
  await userEvent.click(selector);
  await userEvent.click(
    page.getByRole("menuitem", { name: /^(Needs attention )?Kick-off notas$/ }),
    { button: "right" },
  );
  await userEvent.click(page.getByRole("menuitem", { name: "Rename" }));
  expect(handlers.onRename).toHaveBeenCalledWith("c");
});

it("has no arrow that expands cards, even when it is given details", async () => {
  await wide();
  const { props } = setup({ renderDetails: (id) => <span>detail {id}</span> });
  await using screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await expect.element(page.getByRole("tab")).toHaveLength(4);
  expect(page.getByRole("button", { name: /session cards/ }).elements()).toHaveLength(0);
  expect(screen.container.querySelector("[data-group-cards]")).toBeNull();
  expect(page.getByText("detail a").elements()).toHaveLength(0);
});

it("shows a tab's details on hover, in the hover card the sidebar rows use", async () => {
  await wide();
  const { props } = setup({ renderDetails: (id) => <span>detail {id}</span> });
  await using _screen = await render(
    <SharedTooltipProvider>
      <GroupTabs {...props} />
    </SharedTooltipProvider>,
    NO_ROUTER_PROPS_ONLY_STRIP,
  );
  expect(page.getByText("detail b").elements()).toHaveLength(0);
  await userEvent.hover(page.getByRole("tab", { name: /Cronograma web/ }));
  await expect.element(page.getByText("detail b"), { timeout: 3_000 }).toBeVisible();
  expect(page.getByText("detail a").elements()).toHaveLength(0);
});

it("settles from the tab with the icon the sidebar row's Settle action uses", async () => {
  await wide();
  const { props } = setup();
  await using screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await using reference = await render(<CheckIcon />, NO_ROUTER_PROPS_ONLY_STRIP);
  const icon = page
    .getByRole("button", { name: "Settle chat: Status Preview" })
    .element()
    .querySelector("svg");
  expect(icon?.innerHTML).toBe(reference.container.querySelector("svg")?.innerHTML);
  expect(icon?.classList.contains("lucide-x")).toBe(false);
  expect(screen.container.querySelector(".lucide-x")).toBeNull();
});

it("draws each tab at the height and type size of the app's other tab rows, with their states", async () => {
  await wide();
  const { props } = setup();
  await using screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  const tab = (id: string) =>
    screen.container.querySelector<HTMLElement>(`[data-group-tab-id="${id}"]`)!;
  const active = tab("a");
  const idle = tab("b");
  expect(active.getBoundingClientRect().height).toBe(24);
  expect(idle.getBoundingClientRect().height).toBe(24);
  expect(getComputedStyle(active).fontSize).toBe("12px");
  const clear = "rgba(0, 0, 0, 0)";
  expect(getComputedStyle(active).backgroundColor).not.toBe(clear);
  expect(getComputedStyle(idle).backgroundColor).toBe(clear);
  await userEvent.hover(idle);
  await vi.waitFor(() => expect(getComputedStyle(idle).backgroundColor).not.toBe(clear));
});

it("opens a menu from the plus: Claude session first, then Terminal, then Codex session", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await userEvent.click(page.getByRole("button", { name: "New chat in group" }));
  const items = page.getByRole("menuitem").elements();
  expect(items.map((item) => item.textContent)).toEqual([
    "Claude session",
    "Terminal",
    "Codex session",
  ]);
  await userEvent.click(page.getByRole("menuitem", { name: "Terminal" }));
  expect(handlers.onNew).toHaveBeenCalledWith("terminal");
  await userEvent.click(page.getByRole("button", { name: "New chat in group" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Codex session" }));
  expect(handlers.onNew).toHaveBeenLastCalledWith("codex");
});

it("opens on Claude session, so Enter twice starts one", async () => {
  await wide();
  const { props, handlers } = setup();
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  page.getByRole("button", { name: "New chat in group" }).element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menuitem", { name: "Claude session" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(handlers.onNew).toHaveBeenCalledWith("claude");
});

it("shows Codex session disabled, with the reason, when the provider is not installed", async () => {
  await wide();
  const { props, handlers } = setup({ unavailable: { codex: "Codex not installed" } });
  await using _screen = await render(<GroupTabs {...props} />, NO_ROUTER_PROPS_ONLY_STRIP);
  await userEvent.click(page.getByRole("button", { name: "New chat in group" }));
  const codex = page.getByRole("menuitem", { name: /Codex session/ });
  await expect.element(codex).toHaveAttribute("aria-disabled", "true");
  await expect.element(codex).toHaveTextContent("Codex sessionCodex not installed");
  await userEvent.click(codex, { force: true });
  expect(handlers.onNew).not.toHaveBeenCalled();
  await expect
    .element(page.getByRole("menuitem", { name: "Claude session" }))
    .not.toHaveAttribute("aria-disabled", "true");
});
