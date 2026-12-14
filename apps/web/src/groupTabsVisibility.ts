export function registerGroupTabs(): () => void {
  return () => {};
}

export function isGroupTabsOpen(): boolean {
  return false;
}

export function subscribeToGroupTabsVisibility(_listener: () => void): () => void {
  return () => {};
}
