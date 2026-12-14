// Shortcut handlers read this on every key, so a mount count replaces a document query.
let mountedGroupTabs = 0;
const listeners = new Set<() => void>();

function setMountedGroupTabs(next: number) {
  const wasOpen = mountedGroupTabs > 0;
  mountedGroupTabs = next;
  if (wasOpen === mountedGroupTabs > 0) return;
  for (const listener of listeners) listener();
}

export function registerGroupTabs(): () => void {
  setMountedGroupTabs(mountedGroupTabs + 1);
  return () => {
    setMountedGroupTabs(mountedGroupTabs - 1);
  };
}

export function isGroupTabsOpen(): boolean {
  return mountedGroupTabs > 0;
}

export function subscribeToGroupTabsVisibility(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
