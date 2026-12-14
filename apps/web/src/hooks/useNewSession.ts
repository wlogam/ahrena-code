import { useAtomValue } from "@effect/atom-react";
import {
  ProviderDriverKind,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type ServerConfig,
} from "@t3tools/contracts";
import { useGT } from "gt-react";

import {
  getDefaultProviderInstanceModel,
  isProviderInstancePickerReady,
  providerInstanceEntriesFor,
  type ProviderInstanceEntry,
} from "../providerInstances";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentServerConfigsAtom } from "../state/server";

export type NewSessionKind = "claude" | "codex" | "terminal";
export type NewSessionProvider = Exclude<NewSessionKind, "terminal">;
export type NewSessionUnavailable = Partial<Record<NewSessionProvider, string>>;

const DRIVER_OF = {
  claude: ProviderDriverKind.make("claudeAgent"),
  codex: ProviderDriverKind.make("codex"),
} as const;

type ServerConfigs = ReadonlyMap<EnvironmentId, ServerConfig>;

function entryOf(
  configs: ServerConfigs,
  provider: NewSessionProvider,
  environmentId: EnvironmentId,
  projectId: ProjectId,
): ProviderInstanceEntry | undefined {
  const config = configs.get(environmentId);
  if (!config) return undefined;
  const entries = providerInstanceEntriesFor(config.providers, config.settings, projectId);
  const ofDriver = entries.filter((entry) => entry.driverKind === DRIVER_OF[provider]);
  return ofDriver.find((entry) => entry.isDefault) ?? ofDriver[0];
}

export function useNewSessionUnavailable() {
  const gt = useGT();
  const configs = useAtomValue(environmentServerConfigsAtom);
  const hint = (provider: NewSessionProvider, entry: ProviderInstanceEntry | undefined) => {
    if (entry && isProviderInstancePickerReady(entry)) return undefined;
    const missing = entry === undefined || !entry.installed;
    if (provider === "claude") return missing ? gt`Claude not installed` : gt`Claude unavailable`;
    return missing ? gt`Codex not installed` : gt`Codex unavailable`;
  };
  return (environmentId: EnvironmentId, projectId: ProjectId): NewSessionUnavailable => {
    const claude = hint("claude", entryOf(configs, "claude", environmentId, projectId));
    const codex = hint("codex", entryOf(configs, "codex", environmentId, projectId));
    return { ...(claude ? { claude } : {}), ...(codex ? { codex } : {}) };
  };
}

export function resolveNewSessionModelSelection(
  provider: NewSessionProvider,
  environmentId: EnvironmentId,
  projectId: ProjectId,
): ModelSelection | null {
  const configs = appAtomRegistry.get(environmentServerConfigsAtom);
  const config = configs.get(environmentId);
  if (!config) return null;
  const entry = entryOf(configs, provider, environmentId, projectId);
  if (!entry || !isProviderInstancePickerReady(entry)) return null;
  const model = getDefaultProviderInstanceModel(config.providers, entry.instanceId);
  return model ? { instanceId: entry.instanceId, model } : null;
}
