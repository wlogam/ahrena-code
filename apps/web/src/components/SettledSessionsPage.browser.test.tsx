import "../index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import {
  SettledSessionsPage,
  type SettledSessionRow,
  type SettledSessionsPageProps,
} from "./SettledSessionsPage";

const NOW = Date.parse("2026-12-13T12:00:00.000Z");
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

const ROWS: readonly SettledSessionRow[] = [
  {
    id: "r1",
    title: "Contrato v1",
    groupId: "g-retro",
    groupLabel: "Retro",
    settledAt: hoursAgo(24),
  },
  {
    id: "m1",
    title: "Touch ID sudo",
    groupId: "g-mac",
    groupLabel: "Mac",
    settledAt: hoursAgo(72),
  },
  {
    id: "r2",
    title: "Cronograma web",
    groupId: "g-retro",
    groupLabel: "Retro",
    settledAt: hoursAgo(2),
  },
  { id: "u1", title: "Teste rápido", groupId: null, groupLabel: null, settledAt: hoursAgo(5) },
];

function setup(overrides: Partial<SettledSessionsPageProps> = {}) {
  const handlers = {
    onViewChange: vi.fn(),
    onOpen: vi.fn(),
    onUnsettle: vi.fn(),
    onLoadMore: vi.fn(),
    onRetry: vi.fn(),
    onBack: vi.fn(),
  };
  const props: SettledSessionsPageProps = {
    status: "ready",
    rows: ROWS,
    totalCount: 12,
    hasMore: false,
    loadMoreFailed: false,
    nowMs: NOW,
    view: "group",
    ...handlers,
    ...overrides,
  };
  return { props, handlers };
}

const NO_ROUTER_PROPS_ONLY_PAGE = { router: false } as const;

const titlesInOrder = (container: HTMLElement) =>
  [...container.querySelectorAll("[data-settled-open]")].map((row) => row.textContent);

it("groups the settled sessions, most recently settled first inside each group", async () => {
  const { props } = setup();
  await using screen = await render(<SettledSessionsPage {...props} />, NO_ROUTER_PROPS_ONLY_PAGE);
  await expect.element(page.getByRole("heading", { name: /Settled sessions/ })).toBeVisible();
  await expect.element(page.getByText("Retro · 2")).toBeVisible();
  await expect.element(page.getByText("Ungrouped · 1")).toBeVisible();
  expect(titlesInOrder(screen.container)).toEqual([
    "Cronograma web",
    "Contrato v1",
    "Teste rápido",
    "Touch ID sudo",
  ]);
  await expect.element(page.getByText("2h ago")).toBeVisible();
});

it("keeps two groups with the same name apart, by id", async () => {
  const { props } = setup({
    rows: [
      { id: "a", title: "Primeira", groupId: "g1", groupLabel: "Retro", settledAt: hoursAgo(1) },
      { id: "b", title: "Segunda", groupId: "g2", groupLabel: "Retro", settledAt: hoursAgo(2) },
    ],
  });
  await using screen = await render(<SettledSessionsPage {...props} />, NO_ROUTER_PROPS_ONLY_PAGE);
  await expect.element(page.getByRole("heading", { name: "Retro · 1" })).toHaveLength(2);
  expect(titlesInOrder(screen.container)).toEqual(["Primeira", "Segunda"]);
});

it("lists one flat list by settledAt, with the group as a label, and switches view without loading", async () => {
  const { props, handlers } = setup({ view: "recent" });
  await using screen = await render(<SettledSessionsPage {...props} />, NO_ROUTER_PROPS_ONLY_PAGE);
  expect(titlesInOrder(screen.container)).toEqual([
    "Cronograma web",
    "Teste rápido",
    "Contrato v1",
    "Touch ID sudo",
  ]);
  expect(page.getByText("Retro · 2").elements()).toHaveLength(0);
  await userEvent.click(page.getByRole("button", { name: "By group" }));
  expect(handlers.onViewChange).toHaveBeenCalledWith("group");
  await expect
    .element(page.getByRole("button", { name: "Recently settled" }))
    .toHaveAttribute("aria-pressed", "true");
});

it("draws the loading, empty and error states, with the view switch usable while loading", async () => {
  const loading = setup({ status: "loading", rows: [], totalCount: undefined });
  {
    await using screen = await render(
      <SettledSessionsPage {...loading.props} />,
      NO_ROUTER_PROPS_ONLY_PAGE,
    );
    await expect
      .element(page.getByRole("status", { name: "Loading settled sessions" }))
      .toBeVisible();
    expect(screen.container.querySelectorAll("[data-settled-skeleton]").length).toBeGreaterThan(0);
    await userEvent.click(page.getByRole("button", { name: "Recently settled" }));
    expect(loading.handlers.onViewChange).toHaveBeenCalledWith("recent");
  }
  for (const view of ["group", "recent"] as const) {
    const empty = setup({ rows: [], totalCount: 0, view });
    await using _empty = await render(
      <SettledSessionsPage {...empty.props} />,
      NO_ROUTER_PROPS_ONLY_PAGE,
    );
    await expect.element(page.getByText("No settled sessions")).toBeVisible();
  }
  const failed = setup({ status: "error", rows: [], totalCount: undefined });
  await using _failed = await render(
    <SettledSessionsPage {...failed.props} />,
    NO_ROUTER_PROPS_ONLY_PAGE,
  );
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(page.getByText("Could not load settled sessions")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Try again" }));
  expect(failed.handlers.onRetry).toHaveBeenCalledOnce();
});

it("keeps the loaded rows when only loading more fails, and offers the next page", async () => {
  const { props, handlers } = setup({ hasMore: true, loadMoreFailed: true });
  await using _screen = await render(<SettledSessionsPage {...props} />, NO_ROUTER_PROPS_ONLY_PAGE);
  await expect.element(page.getByRole("alert")).toHaveTextContent("Could not load more");
  await expect.element(page.getByText("Contrato v1")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Load more" }));
  expect(handlers.onLoadMore).toHaveBeenCalledOnce();
});

it("opens a row, unsettles it moving focus to the next row, and shows a failed unsettle on the row", async () => {
  const { props, handlers } = setup({
    view: "recent",
    rows: ROWS.map((row) => (row.id === "u1" ? { ...row, unsettleFailed: true } : row)),
  });
  await using _screen = await render(<SettledSessionsPage {...props} />, NO_ROUTER_PROPS_ONLY_PAGE);
  await userEvent.click(page.getByRole("button", { name: "Contrato v1", exact: true }));
  expect(handlers.onOpen).toHaveBeenCalledWith("r1");
  await userEvent.click(page.getByRole("button", { name: "Unsettle: Cronograma web" }));
  expect(handlers.onUnsettle).toHaveBeenCalledWith("r2");
  await expect
    .element(page.getByRole("button", { name: "Teste rápido", exact: true }))
    .toHaveFocus();
  await expect.element(page.getByText("Could not unsettle")).toBeVisible();
});

it("leaves with Escape (Back lives in the sidebar footer)", async () => {
  const { props, handlers } = setup();
  await using _screen = await render(<SettledSessionsPage {...props} />, NO_ROUTER_PROPS_ONLY_PAGE);
  page.getByRole("button", { name: "Contrato v1", exact: true }).element().focus();
  await userEvent.keyboard("{Escape}");
  expect(handlers.onBack).toHaveBeenCalledOnce();
});
