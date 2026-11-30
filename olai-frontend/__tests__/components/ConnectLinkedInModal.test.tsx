/**
 * The connect dialog must never get ahead of the backend.
 *
 * These tests drive the real component against a scripted API and assert on what
 * the user actually sees: a challenge screen when LinkedIn wants verification, a
 * waiting screen for a phone approval, and "Connected" only once the backend
 * hands back a verified connection.
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConnectLinkedInModal } from "@/components/linkedin-campaigns/ConnectLinkedInModal";

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock("@/lib/apiClient", () => ({
  apiClient: {
    get: (...args: any[]) => mockGet(...args),
    post: (...args: any[]) => mockPost(...args),
  },
}));

const WORKSPACE = "ws-1";

const NOT_CONNECTED = { state: "not_connected", can_retry: true, connection: null };

const CHALLENGE_2FA = {
  attempt_id: "a-1",
  state: "2fa_required",
  account_id: "acct_1",
  checkpoint_type: "2FA",
  requires_code: true,
  message: "Two-factor authentication is on for this account.",
  expires_in: 300,
  connection: null,
};

const MOBILE_APPROVAL = {
  attempt_id: "a-1",
  state: "mobile_approval_required",
  account_id: "acct_1",
  checkpoint_type: "IN_APP_VALIDATION",
  requires_code: false,
  message: "Open the LinkedIn app on your phone and approve the login request.",
  expires_in: 300,
  connection: null,
};

const CONNECTED = {
  attempt_id: "a-1",
  state: "connected",
  connection: { id: "c-1", status: "connected", linkedin_username: "Mohan Raj" },
};

function renderModal(props: any = {}) {
  const onSuccess = jest.fn();
  const onOpenChange = jest.fn();
  render(
    <ConnectLinkedInModal
      open
      workspaceId={WORKSPACE}
      onOpenChange={onOpenChange}
      onSuccess={onSuccess}
      {...props}
    />,
  );
  return { onSuccess, onOpenChange };
}

async function submitCredentials(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/email \/ username/i), "mohan@example.com");
  await user.type(screen.getByLabelText(/password/i), "hunter2");
  await user.click(screen.getByRole("button", { name: /connect account/i }));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(NOT_CONNECTED);
});

describe("ConnectLinkedInModal", () => {
  it("asks the backend for the real state as soon as it opens", async () => {
    renderModal();

    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith(
        `/v1/${WORKSPACE}/linkedin-connections/attempt-status/`,
      ),
    );
    expect(await screen.findByLabelText(/email \/ username/i)).toBeInTheDocument();
  });

  it("connects when the backend confirms an account with no 2FA", async () => {
    const user = userEvent.setup();
    mockPost.mockResolvedValue(CONNECTED);
    const { onSuccess, onOpenChange } = renderModal();
    await screen.findByLabelText(/email \/ username/i);

    await submitCredentials(user);

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows the code screen and stays unconnected when 2FA is required", async () => {
    const user = userEvent.setup();
    mockPost.mockResolvedValue(CHALLENGE_2FA);
    const { onSuccess } = renderModal();
    await screen.findByLabelText(/email \/ username/i);

    await submitCredentials(user);

    expect(await screen.findByLabelText(/verification code/i)).toBeInTheDocument();
    expect(screen.getByTestId("linkedin-auth-status")).toHaveTextContent(
      /verification required/i,
    );
    expect(screen.getByText(/two-factor authentication is on/i)).toBeInTheDocument();
    // The account is emphatically not connected at this point.
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Connected$/)).not.toBeInTheDocument();
  });

  it("keeps the account disconnected when the code is rejected", async () => {
    const user = userEvent.setup();
    mockPost.mockResolvedValueOnce(CHALLENGE_2FA);
    const rejection: any = new Error("That code was not accepted by LinkedIn.");
    rejection.status = 400;
    rejection.details = {
      attempt_id: "a-1",
      state: "2fa_failed",
      error: "That code was not accepted by LinkedIn.",
      requires_code: true,
      expires_in: 200,
      can_retry: true,
    };
    mockPost.mockRejectedValueOnce(rejection);
    const { onSuccess } = renderModal();
    await screen.findByLabelText(/email \/ username/i);
    await submitCredentials(user);

    await user.type(await screen.findByLabelText(/verification code/i), "000000");
    await user.click(screen.getByRole("button", { name: /verify code/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/not accepted/i);
    expect(onSuccess).not.toHaveBeenCalled();
    // Still on the code screen, so the user can try again.
    expect(screen.getByLabelText(/verification code/i)).toBeInTheDocument();
  });

  it("connects only after the backend accepts the code", async () => {
    const user = userEvent.setup();
    mockPost.mockResolvedValueOnce(CHALLENGE_2FA).mockResolvedValueOnce(CONNECTED);
    const { onSuccess } = renderModal();
    await screen.findByLabelText(/email \/ username/i);
    await submitCredentials(user);

    await user.type(await screen.findByLabelText(/verification code/i), "123456");
    expect(onSuccess).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /verify code/i }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(mockPost).toHaveBeenLastCalledWith(
      `/v1/${WORKSPACE}/linkedin-connections/checkpoint/`,
      expect.objectContaining({ attempt_id: "a-1", code: "123456" }),
    );
  });

  it("waits for a phone approval instead of claiming success", async () => {
    const user = userEvent.setup();
    mockPost.mockResolvedValue(MOBILE_APPROVAL);
    const { onSuccess } = renderModal();
    await screen.findByLabelText(/email \/ username/i);

    await submitCredentials(user);

    // Both the status chip and the waiting panel say it.
    expect((await screen.findAllByText(/waiting for approval/i)).length).toBeGreaterThan(0);
    expect(screen.getByTestId("linkedin-auth-status")).toHaveAttribute(
      "data-state",
      "mobile_approval_required",
    );
    expect(screen.getByText(/approve the login request/i)).toBeInTheDocument();
    // No code box — this challenge is answered on the phone.
    expect(screen.queryByLabelText(/verification code/i)).not.toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("polls while waiting for approval and connects when the backend says so", async () => {
    const user = userEvent.setup();
    mockPost.mockResolvedValue(MOBILE_APPROVAL);
    mockGet.mockResolvedValueOnce(NOT_CONNECTED).mockResolvedValue(CONNECTED);
    const { onSuccess } = renderModal();
    await screen.findByLabelText(/email \/ username/i);
    await submitCredentials(user);
    await screen.findAllByText(/waiting for approval/i);

    await waitFor(
      () =>
        expect(mockGet).toHaveBeenCalledWith(
          expect.stringContaining("checkpoint-status/?attempt_id=a-1"),
        ),
      { timeout: 5000 },
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalled(), { timeout: 5000 });
  }, 15000);

  it("restores a pending verification from the backend when reopened", async () => {
    // Exactly what a page refresh mid-verification looks like: fresh component,
    // no memory of the challenge, state fetched from the backend.
    mockGet.mockResolvedValue(CHALLENGE_2FA);

    renderModal();

    expect(await screen.findByLabelText(/verification code/i)).toBeInTheDocument();
    expect(screen.getByTestId("linkedin-auth-status")).toHaveAttribute(
      "data-state",
      "2fa_required",
    );
    expect(mockPost).not.toHaveBeenCalled();
  });

  it("restores an expired challenge as expired, not as a live one", async () => {
    mockGet.mockResolvedValue({
      attempt_id: "a-1",
      state: "2fa_expired",
      error: "The verification window closed. Start again to get a new code.",
      requires_code: false,
      expires_in: 0,
      can_retry: true,
      connection: null,
    });

    renderModal();

    expect(await screen.findByRole("alert")).toHaveTextContent(/window closed/i);
    // Back to the beginning, with no dead code box on screen.
    expect(screen.getByLabelText(/email \/ username/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/verification code/i)).not.toBeInTheDocument();
  });

  it("reports a rejected password without connecting", async () => {
    const user = userEvent.setup();
    const rejection: any = new Error("Invalid credentials.");
    rejection.status = 400;
    rejection.details = { state: "auth_failed", error: "Invalid credentials.", can_retry: true };
    mockPost.mockRejectedValue(rejection);
    const { onSuccess } = renderModal();
    await screen.findByLabelText(/email \/ username/i);

    await submitCredentials(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(/invalid credentials/i);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/email \/ username/i)).toBeInTheDocument();
  });

  it("treats a bare success body as not connected", async () => {
    const user = userEvent.setup();
    // A response with no state at all must never be read as a connection.
    mockPost.mockResolvedValue({ id: "c-1", status: "connected" });
    const { onSuccess } = renderModal();
    await screen.findByLabelText(/email \/ username/i);

    await submitCredentials(user);

    await waitFor(() => expect(mockPost).toHaveBeenCalled());
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("abandons the attempt on the backend when starting over", async () => {
    const user = userEvent.setup();
    mockGet.mockResolvedValue(CHALLENGE_2FA);
    mockPost.mockResolvedValue(NOT_CONNECTED);
    renderModal();
    await screen.findByLabelText(/verification code/i);

    await user.click(screen.getByRole("button", { name: /start over/i }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith(
        `/v1/${WORKSPACE}/linkedin-connections/cancel-auth/`,
        {},
      ),
    );
    expect(await screen.findByLabelText(/email \/ username/i)).toBeInTheDocument();
  });
});
