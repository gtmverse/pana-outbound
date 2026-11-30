import {
  agentPollDecision,
  discoveryFailureToast,
  discoveryPollDecision,
  discoveryProgressMessage,
  DISCOVERY_POLL_MAX_MS,
  mergeAgentResults,
  pollDecision,
  runningSearchSession,
  shouldResumeDiscoveryJob,
} from "@/lib/discoverJobPoll";

describe("discover job polling", () => {
  test("stops when the component unmounts", () => {
    expect(pollDecision({ unmounted: true, status: "running" })).toBe("stop");
  });

  test("finishes when the job is done or failed", () => {
    expect(pollDecision({ status: "done" })).toBe("finish");
    expect(pollDecision({ status: "failed" })).toBe("finish");
  });

  test("stops after three failed polls and continues before that", () => {
    expect(pollDecision({ failures: 2, status: null })).toBe("continue");
    expect(pollDecision({ failures: 3, status: null })).toBe("stop");
  });
});

describe("discovery job time budget", () => {
  test("keeps polling past 190 seconds while the job is running", () => {
    expect(discoveryPollDecision({ status: "running", elapsedMs: 190000 })).toBe("continue");
    expect(discoveryPollDecision({ status: "queued", elapsedMs: 200000 })).toBe("continue");
  });

  test("stops at done, failed, or the 10 minute budget", () => {
    expect(discoveryPollDecision({ status: "done", elapsedMs: 190000 })).toBe("finish");
    expect(discoveryPollDecision({ status: "failed", elapsedMs: 1000 })).toBe("finish");
    expect(discoveryPollDecision({ status: "running", elapsedMs: DISCOVERY_POLL_MAX_MS })).toBe("timeout");
  });

  test("a new search stops the previous poll", () => {
    expect(discoveryPollDecision({ unmounted: true, status: "running", elapsedMs: 1000 })).toBe("stop");
  });

  test("does not show an error while the job is still running", () => {
    expect(discoveryFailureToast({ status: "running" })).toBe("");
    expect(discoveryFailureToast({ status: "queued" })).toBe("");
    expect(discoveryFailureToast({ status: "failed", error: "daily AI search limit" })).toBe(
      "daily AI search limit",
    );
    expect(discoveryFailureToast({ status: "failed", error: "daily AI search limit" })).not.toMatch(
      /Curated results are still listed/,
    );
  });

  test("changes the progress text after the first minute", () => {
    expect(discoveryProgressMessage(1000)).toMatch(/Searching the web/);
    expect(discoveryProgressMessage(61000)).toMatch(/Still searching the web/);
  });

  test("an unfinished job is saved with its job id and no empty results", () => {
    const session = runningSearchSession({
      prompt: "fintech events in Singapore 2027",
      jobId: "job-1",
      directoryResults: [{ id: "dir" }],
    });
    expect(session.jobId).toBe("job-1");
    expect(session.status).toBe("running");
    expect(session.results).toBeUndefined();
    expect(shouldResumeDiscoveryJob(session)).toBe(true);
    expect(shouldResumeDiscoveryJob({ ...session, status: "done", results: [{ id: "1" }] })).toBe(false);
  });
});

describe("agent result polling", () => {
  test("stops when the page goes away", () => {
    expect(agentPollDecision({ unmounted: true, agentExpected: true, agentStatus: "pending" })).toBe("stop");
  });

  test("finishes when no agent results are expected", () => {
    expect(agentPollDecision({ agentExpected: false, agentStatus: "pending" })).toBe("finish");
  });

  test("finishes when the agent is done, timed out, or failed", () => {
    expect(agentPollDecision({ agentExpected: true, agentStatus: "done" })).toBe("finish");
    expect(agentPollDecision({ agentExpected: true, agentStatus: "timed_out" })).toBe("finish");
    expect(agentPollDecision({ agentExpected: true, agentStatus: "failed" })).toBe("finish");
  });

  test("finishes when the wait is over and stops after three failures", () => {
    expect(agentPollDecision({ agentExpected: true, agentStatus: "pending", elapsedMs: 600000 })).toBe("finish");
    expect(agentPollDecision({ agentExpected: true, agentStatus: "pending", failures: 3 })).toBe("stop");
  });

  test("keeps checking while results are still pending", () => {
    expect(agentPollDecision({ agentExpected: true, agentStatus: "pending", elapsedMs: 1000 })).toBe("continue");
  });
});

describe("mergeAgentResults", () => {
  const directory = [{ id: "dir", name: "Directory Show", event_url: "https://www.x.com/" }];
  const ai = [{ id: "ai", name: "AI Show", event_url: "https://ai.example/show" }];

  test("drops rows already seen by id, url, or name", () => {
    const incoming = [
      { id: "dir", name: "Other", event_url: "https://other.example/a" },
      { id: "new-url", name: "URL Show", event_url: "https://x.com" },
      { id: "new-name", name: "AI Show", event_url: "https://fresh.example/a" },
      { id: "kept", name: "Brand New", event_url: "https://fresh.example/b" },
    ];
    const { merged, added } = mergeAgentResults([], incoming, directory, ai);
    expect(merged.map((row) => row.id)).toEqual(["kept"]);
    expect(added).toBe(1);
  });
});
