import "../../index.css";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { makeThreadFixture } from "../../test-fixtures";
import { useUiStateStore } from "../../uiStateStore";
import { render } from "../../../test/render";
import { GroupTabCardDetails } from "./GroupTabCardDetails";

const ENVIRONMENT = EnvironmentId.make("environment-card");
const THREAD = ThreadId.make("thread-card");
const KEY = scopedThreadKey(scopeThreadRef(ENVIRONMENT, THREAD));
const NO_ROUTER = { router: false } as const;

const completed = (overrides: Parameters<typeof makeThreadFixture>[0] = {}) =>
  makeThreadFixture({
    environmentId: ENVIRONMENT,
    id: THREAD,
    runtime: {
      status: "completed",
      activeRunId: null,
      providerInstanceId: ProviderInstanceId.make("codex"),
      providerName: "codex",
      lastError: null,
      updatedAt: "2026-06-20T00:10:00.000Z",
    },
    latestRun: {
      runId: RunId.make("run-card"),
      status: "completed",
      requestedAt: "2026-06-20T00:00:00.000Z",
      startedAt: "2026-06-20T00:00:00.000Z",
      completedAt: "2026-06-20T00:10:00.000Z",
      assistantMessageId: null,
    },
    ...overrides,
  });

const card = (thread: ReturnType<typeof completed>, now = "2026-06-20T00:30:00.000Z") => (
  <GroupTabCardDetails
    thread={thread}
    now={now}
    projectLabel="Retro"
    environmentLabel="This Mac"
    machine="server"
  />
);

const visitedAt = (at: string): Disposable => {
  useUiStateStore.setState({ threadLastVisitedAtById: { [KEY]: at } });
  return { [Symbol.dispose]: () => useUiStateStore.setState({ threadLastVisitedAtById: {} }) };
};

it("shows Done on a card whose completion this device has not seen, as the sidebar row does", async () => {
  using _visit = visitedAt("2026-06-20T00:05:00.000Z");
  await using _screen = await render(card(completed()), NO_ROUTER);
  await expect.element(page.getByText("Done")).toBeVisible();
});

it("shows no Done on a card whose completion this device has already seen", async () => {
  using _visit = visitedAt("2026-06-20T00:20:00.000Z");
  await using _screen = await render(card(completed()), NO_ROUTER);
  await expect.element(page.getByText("This Mac")).toBeVisible();
  await expect.element(page.getByText("Done")).not.toBeInTheDocument();
});

it("shows Woke on a card whose snooze ended and which was not visited since", async () => {
  await using _screen = await render(
    card(completed({ snoozedUntil: "2026-06-20T00:15:00.000Z" })),
    NO_ROUTER,
  );
  await expect.element(page.getByText("Woke")).toBeVisible();
});

it("turns a mounted card to Woke when the clock it is given passes the wake time", async () => {
  const snoozed = completed({ snoozedUntil: "2026-06-20T00:15:00.000Z" });
  await using screen = await render(card(snoozed, "2026-06-20T00:14:59.000Z"), NO_ROUTER);
  await expect.element(page.getByText("This Mac")).toBeVisible();
  await expect.element(page.getByText("Woke")).not.toBeInTheDocument();
  await screen.rerender(card(snoozed, "2026-06-20T00:15:00.000Z"));
  await expect.element(page.getByText("Woke")).toBeVisible();
});

it("opens with the session's title in the sidebar row's hover card, over its project and machine", async () => {
  await using _screen = await render(card(completed({ title: "Cronograma web" })), NO_ROUTER);
  await expect.element(page.getByText("Cronograma web")).toBeVisible();
  await expect.element(page.getByText("Retro")).toBeVisible();
  await expect.element(page.getByText("This Mac")).toBeVisible();
});
