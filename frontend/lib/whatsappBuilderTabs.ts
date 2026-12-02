export type BuilderTabId = "config" | "audience" | "sequence" | "analytics";

/**
 * The builder's tabs, in the order a campaign is built: name it, write the
 * sequence, then choose who gets it.
 */
export function tabOrderFor(_triggerType?: string | null): BuilderTabId[] {
  return ["config", "sequence", "audience", "analytics"];
}

/** The tab a "Continue" button should move to, or null on the last one. */
export function nextTabAfter(
  tab: BuilderTabId,
  triggerType?: string | null,
): BuilderTabId | null {
  const order = tabOrderFor(triggerType);
  const at = order.indexOf(tab);
  return at >= 0 && at < order.length - 1 ? order[at + 1] : null;
}
