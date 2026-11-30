export function buildSequenceGraphPayload(localSteps: any[]) {
  const nodesPayload: any[] = [];
  const edgesPayload: any[] = [];

  // Steps already wired as an explicit branch target must not also be picked
  // up by the array-order fallback below — see the matching guard in the
  // create wizard. Without it, a branch leaf chains into a sibling branch.
  const linkId = (v: any) => (v ? (typeof v === "object" ? v.id : v) : null);
  const explicitTargets = new Set();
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

  if (localSteps.length > 0) {
    edgesPayload.push({
      id: `e_trigger_${localSteps[0].id || "0"}`,
      source: "trigger-node",
      target: localSteps[0].id || "node_1",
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

    const yesTarget = st.next_step_yes ? (typeof st.next_step_yes === "object" ? st.next_step_yes.id : st.next_step_yes) : null;
    const noTarget = st.next_step_no ? (typeof st.next_step_no === "object" ? st.next_step_no.id : st.next_step_no) : null;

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
      if (yesTarget) {
        edgesPayload.push({
          id: `e_${parentId}_default_${yesTarget}`,
          source: parentId,
          target: yesTarget,
          sourceHandle: "default",
        });
      } else if (idx < localSteps.length - 1) {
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
