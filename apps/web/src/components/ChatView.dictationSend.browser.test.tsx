import "../index.css";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { chooseAudioDestination } from "~/speech/voiceConsent";
import {
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});
vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));
vi.mock("~/speech/appleSpeech", () => ({ useAppleSpeechLocales: () => ["en-US"] }));
vi.mock("~/speech/browserVoiceInput", () => ({
  createAppleSpeechVoiceInputPlatform: () => ({
    recorder: {
      uri: "blob:dictation",
      prepareToRecordAsync: async () => {},
      record() {},
      stop: async () => {},
    },
    transcriber: {
      prepare: async () => ({ locale: "en", transcribe: async () => "dictated words" }),
    },
    cancelRecording() {},
    deleteRecording() {},
  }),
  createBrowserVoiceInputPlatform: () => {
    throw new Error("only on-device dictation is used here");
  },
}));

it("sends the dictated text to the thread it was recorded in after the view moved to another thread", async () => {
  using _env = installFakeEnvironment(
    [threadWithHistory("first", 1), threadWithHistory("second", 1)],
    { acceptCommands: true, providers: [CODEX_PROVIDER] },
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  chooseAudioDestination({ kind: "device" });
  await page.viewport(1440, 960);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/first`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Answer 0 for first.")).toBeVisible();

  await userEvent.click(page.getByRole("button", { name: "Start voice input" }));
  await expect.element(page.getByRole("button", { name: "Finish voice input" })).toBeVisible();
  await router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: "second" },
  });
  await userEvent.click(page.getByRole("button", { name: "Finish and send" }));

  await vi.waitFor(() =>
    expect(dispatchedCommands()).toContainEqual(
      expect.objectContaining({
        type: "message.dispatch",
        threadId: "first",
      }),
    ),
  );
});
