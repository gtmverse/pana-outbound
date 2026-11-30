import type { Composition, CompositionNode } from "@/lib/social-cards/composition-types";

/** Patch a node's props by id in the composition tree (client-side edit). */
export function patchCompositionNode(
  composition: Composition,
  nodeId: string,
  propUpdates: Record<string, unknown>,
): Composition {
  const next = JSON.parse(JSON.stringify(composition)) as Composition;

  const walk = (node: CompositionNode): boolean => {
    if (node.id === nodeId) {
      node.props = { ...(node.props || {}), ...propUpdates };
      return true;
    }
    for (const child of node.children || []) {
      if (walk(child)) return true;
    }
    return false;
  };

  if (next.tree) walk(next.tree);
  return next;
}

/** Count leaf components in tree for debug UI. */
export function countLeafComponents(node: CompositionNode): number {
  if (node.component) return 1;
  return (node.children || []).reduce((sum, c) => sum + countLeafComponents(c), 0);
}
