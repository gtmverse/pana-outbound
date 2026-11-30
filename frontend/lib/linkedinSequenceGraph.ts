export function isEmailAction(actionType: string, channel?: string) {
  return actionType === "send_email" || actionType === "email" || channel === "email";
}

export function buildSequenceGraphPayload(localSteps: any[]) {
  const nodesPayload: any[] = [];
  const edgesPayload: any[] = [];

  const linkId = (v: any) => (v ? (typeof v === "object" ? v.id : v) : null);
  const explicitTargets = new Set<string>();
  localSteps.forEach((st) => {
    const y = linkId(st.next_step_yes);
    const n = linkId(st.next_step_no);
    if (y) explicitTargets.add(y);
    if (n) explicitTargets.add(n);
  });

  nodesPayload.push({
    id: "trigger-node",
    type: "trigger",
    data: { label: "Sequence Start" },
  });

  if (!localSteps || localSteps.length === 0) {
    return { nodes: nodesPayload, edges: edgesPayload };
  }

  // Find root steps (steps that are not targets of any yes/no branch)
  const rootSteps = localSteps.filter((st, idx) => {
    const stepId = st.id || `node_${idx + 1}`;
    return !explicitTargets.has(stepId);
  });

  // If there are roots, connect trigger to roots
  if (rootSteps.length > 0) {
    rootSteps.forEach((root, rIdx) => {
      const isEmail = isEmailAction(root.action_type, root.channel);
      const rootId = root.id || `node_1`;
      edgesPayload.push({
        id: `e_trigger_${rootId}`,
        source: "trigger-node",
        target: rootId,
        sourceHandle: isEmail ? "trigger-email-output" : "trigger-linkedin-output",
        label: rootSteps.length > 1 ? (isEmail ? "Email Track" : "LinkedIn Track") : undefined,
      });
    });
  } else if (localSteps.length > 0) {
    const firstId = localSteps[0].id || "node_1";
    edgesPayload.push({
      id: `e_trigger_${firstId}`,
      source: "trigger-node",
      target: firstId,
    });
  }

  localSteps.forEach((st, idx) => {
    const parentId = st.id || `node_${idx + 1}`;

    nodesPayload.push({
      id: parentId,
      type:
        st.action_type === "check_connection"
          ? "condition"
          : st.action_type === "wait"
          ? "delay"
          : "action",
      data: st,
    });

    const yesTarget = linkId(st.next_step_yes);
    const noTarget = linkId(st.next_step_no);

    if (st.action_type === "check_connection") {
      if (yesTarget) {
        edgesPayload.push({
          id: `e_${parentId}_connected_${yesTarget}`,
          source: parentId,
          target: yesTarget,
          sourceHandle: "connected",
          label: "Connected",
        });
      }
      if (noTarget) {
        edgesPayload.push({
          id: `e_${parentId}_not_connected_${noTarget}`,
          source: parentId,
          target: noTarget,
          sourceHandle: "not_connected",
          label: "Not Connected",
        });
      }
    } else if (st.action_type === "connection_request" || st.action_type === "invite") {
      if (yesTarget) {
        edgesPayload.push({
          id: `e_${parentId}_accepted_${yesTarget}`,
          source: parentId,
          target: yesTarget,
          sourceHandle: "accepted",
          label: "Accepted",
        });
      }
      if (noTarget) {
        edgesPayload.push({
          id: `e_${parentId}_pending_${noTarget}`,
          source: parentId,
          target: noTarget,
          sourceHandle: "pending",
          label: "Pending",
        });
      }
    } else {
      // Non-conditional step (Email, DM, InMail, Delay)
      if (yesTarget) {
        edgesPayload.push({
          id: `e_${parentId}_default_${yesTarget}`,
          source: parentId,
          target: yesTarget,
          sourceHandle: "default",
        });
      } else if (idx < localSteps.length - 1) {
        // Linear fallback to the next step if the next step is not an explicit branch child
        const nextId = localSteps[idx + 1].id || `node_${idx + 2}`;
        if (!explicitTargets.has(nextId)) {
          edgesPayload.push({
            id: `e_${parentId}_default_${nextId}`,
            source: parentId,
            target: nextId,
            sourceHandle: "default",
          });
        }
      }
    }
  });

  return {
    nodes: nodesPayload,
    edges: edgesPayload,
  };
}

/**
 * Reconstructs sequence steps list from a saved DAG graph object.
 */
export function parseSequenceStepsFromDag(dagGraph: any): any[] {
  if (!dagGraph || !Array.isArray(dagGraph.nodes)) {
    return [];
  }

  const nodes = dagGraph.nodes.filter((n: any) => n.type !== "trigger" && n.id !== "trigger-node");
  const edges = Array.isArray(dagGraph.edges) ? dagGraph.edges : [];

  const yesTargets = new Map<string, string>();
  const noTargets = new Map<string, string>();
  const defaultTargets = new Map<string, string>();

  edges.forEach((e: any) => {
    const src = e.source;
    const tgt = e.target;
    const handle = String(e.sourceHandle || e.label || "").toLowerCase();

    if (["connected", "accepted", "yes", "true"].includes(handle)) {
      yesTargets.set(src, tgt);
    } else if (["not_connected", "pending", "no", "false", "ignored"].includes(handle)) {
      noTargets.set(src, tgt);
    } else if (src !== "trigger-node") {
      defaultTargets.set(src, tgt);
    }
  });

  return nodes.map((node: any, idx: number) => {
    const data = node.data || {};
    const nodeId = node.id || `step_${idx + 1}`;
    const nextYes = yesTargets.get(nodeId) || defaultTargets.get(nodeId) || data.next_step_yes || null;
    const nextNo = noTargets.get(nodeId) || data.next_step_no || null;

    return {
      ...data,
      id: nodeId,
      next_step_yes: nextYes,
      next_step_no: nextNo,
    };
  });
}
