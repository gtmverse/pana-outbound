export type BuilderTabId = "config" | "audience" | "sequence" | "analytics";

/**
 * The builder's tabs, in the order this campaign is actually built.
 *
 * A registration campaign's audience is whoever submits the form — there is
 * nothing to pick, so the sequence is the next decision after the config. An
 * RSVP campaign's audience is chosen by hand and the invitation is addressed
 * to those people, which makes it the first real decision of the two.
 */
export function tabOrderFor(triggerType?: string | null): BuilderTabId[] {
  return triggerType === "rsvp_accepted"
    ? ["config", "audience", "sequence", "analytics"]
    : ["config", "sequence", "audience", "analytics"];
}

/**
 * The tab a "Continue" button should move to, or null on the last one.
 *
 * The buttons used to name their destination themselves — always Sequence after
 * the config — while the tab strip above them was already ordered per trigger.
 * On an RSVP campaign that walked the organiser straight past the audience,
 * which is the one step that campaign cannot run without: nobody is enrolled
 * until somebody is picked by hand.
 */
export function nextTabAfter(
  tab: BuilderTabId,
  triggerType?: string | null,
): BuilderTabId | null {
  const order = tabOrderFor(triggerType);
  const at = order.indexOf(tab);
  return at >= 0 && at < order.length - 1 ? order[at + 1] : null;
}
