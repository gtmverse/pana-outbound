import { useState, useEffect } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { signOut, useSession } from 'next-auth/react';
import toast from 'react-hot-toast';
import apiClient from '../../lib/apiClient';
import {
  INVITE_ERROR_CODES,
  resolveInviteErrorCopy,
  resolveInviteInlineError,
} from '../../lib/inviteMessages';

function InviteErrorState({ errorState, token }) {
  const copy = resolveInviteErrorCopy({
    code: errorState.code,
    message: errorState.message,
    invitedEmail: errorState.invitedEmail,
    workspaceId: errorState.workspaceId,
  });

  const loginHref =
    token && copy.primaryAction?.href === '/login'
      ? `/login?callbackUrl=${encodeURIComponent(`/invite/accept?token=${encodeURIComponent(token)}`)}`
      : copy.primaryAction?.href || '/login';

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="max-w-md w-full text-center bg-white rounded-xl p-8 shadow-lg">
        <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg className="w-8 h-8 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <h1 className="text-2xl font-bold text-gray-900 mb-2">{copy.title}</h1>
        <p className="text-gray-500 mb-6">{copy.description}</p>
        <div className="flex gap-4 justify-center">
          <Link
            href={loginHref}
            className="px-6 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors font-medium"
          >
            {copy.primaryAction?.label || 'Sign in'}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function InviteAccept() {
  const router = useRouter();
  const { data: session, status: sessionStatus } = useSession();
  const tokenRaw = router.query.token;
  const token = Array.isArray(tokenRaw) ? tokenRaw[0] : tokenRaw;
  const [inviteDetails, setInviteDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [errorState, setErrorState] = useState(null);
  const [inlineError, setInlineError] = useState('');

  const authLoading = sessionStatus === 'loading';
  const isLoggedIn =
    sessionStatus === 'authenticated' &&
    !!session?.accessToken &&
    session?.error !== 'RefreshAccessTokenError';

  const sessionEmail = (session?.user?.email || '').trim();
  const invitedEmail = (inviteDetails?.invited_email || '').trim();
  const emailMismatch =
    isLoggedIn &&
    Boolean(invitedEmail) &&
    (!sessionEmail ||
      sessionEmail.toLowerCase() !== invitedEmail.toLowerCase());

  const goToLoginForInvite = (tokenValue) => {
    if (!tokenValue) return;
    const returnPath = `/invite/accept?token=${encodeURIComponent(tokenValue)}`;
    router.push(`/login?callbackUrl=${encodeURIComponent(returnPath)}`);
  };

  const parseInviteError = (err) => ({
    code: err?.code || '',
    message: err?.message || '',
    invitedEmail: err?.details?.invited_email || err?.invited_email || '',
    workspaceId: err?.details?.workspace_id || err?.workspace_id || '',
  });

  useEffect(() => {
    if (!router.isReady) return;
    if (!token) {
      setErrorState({
        code: INVITE_ERROR_CODES.TOKEN_REQUIRED,
        message: 'No invitation token was provided in this link.',
      });
      setLoading(false);
      return;
    }
    loadInviteDetails(token);
  }, [token, router.isReady]);

  const loadInviteDetails = async (inviteToken) => {
    try {
      const details = await apiClient.getInviteDetails(inviteToken);
      setInviteDetails(details);
      setErrorState(null);
    } catch (err) {
      setErrorState(parseInviteError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccountForInvite = async () => {
    if (!token) return;
    await signOut({ redirect: false });
    goToLoginForInvite(token);
  };

  const handleAccept = async () => {
    if (!token) {
      setErrorState({
        code: INVITE_ERROR_CODES.TOKEN_REQUIRED,
        message: 'No invite token provided.',
      });
      return;
    }

    if (!isLoggedIn) {
      goToLoginForInvite(token);
      return;
    }

    if (emailMismatch) {
      const msg = `This invitation was sent to ${invitedEmail}. Sign in with that email to accept.`;
      setInlineError(msg);
      toast.error(msg);
      return;
    }

    setAccepting(true);
    setInlineError('');
    try {
      const result = await apiClient.acceptInvite(token);
      toast.success(result.message || 'Successfully joined the workspace!');
      const wsId = result.workspace_id || result.membership?.workspace;
      if (wsId) {
        await router.replace(`/events/${wsId}/dashboard`);
      } else {
        router.replace('/');
      }
    } catch (err) {
      const parsed = parseInviteError(err);
      if (
        parsed.code === INVITE_ERROR_CODES.ALREADY_USED ||
        parsed.code === INVITE_ERROR_CODES.ALREADY_MEMBER ||
        parsed.code === INVITE_ERROR_CODES.NOT_FOUND
      ) {
        setErrorState(parsed);
        setInviteDetails(null);
      } else {
        const msg = resolveInviteInlineError(err);
        setInlineError(msg);
        toast.error(msg);
      }
    } finally {
      setAccepting(false);
    }
  };

  const handleSignUp = () => {
    router.push(`/signup?token=${token}`);
  };

  const handleSignIn = () => {
    goToLoginForInvite(token);
  };

  if (loading || authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white">
        <div className="flex flex-col items-center gap-4">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          <p className="text-gray-500">
            {loading ? 'Loading invitation details...' : 'Checking your session...'}
          </p>
        </div>
      </div>
    );
  }

  if (errorState && !inviteDetails) {
    return <InviteErrorState errorState={errorState} token={token} />;
  }

  const workspaceDisplayName = (inviteDetails?.workspace_name || '').trim();

  const pageTitle = workspaceDisplayName
    ? `Join ${workspaceDisplayName} · Invitation`
    : 'Workspace invitation';

  const acceptButtonLabel = workspaceDisplayName
    ? `Accept & join ${workspaceDisplayName}`
    : 'Accept & Join Workspace';

  return (
    <>
      <Head>
        <title>{pageTitle}</title>
      </Head>
      <div className="min-h-screen flex items-center justify-center bg-gray-50 py-12 px-4">
        <div className="max-w-md w-full">
          <div className="bg-white rounded-xl shadow-lg overflow-hidden">
            <div className="bg-primary p-8 text-center">
              <div className="w-20 h-20 bg-white/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
              </div>
              {workspaceDisplayName ? (
                <>
                  <p className="text-white/90 text-sm font-medium mb-2">You&apos;re invited to join</p>
                  <h1 className="text-2xl font-bold text-white leading-tight px-1 break-words">
                    {workspaceDisplayName}
                  </h1>
                </>
              ) : (
                <h1 className="text-2xl font-bold text-white">You&apos;re Invited!</h1>
              )}
            </div>

            <div className="p-8">
            {inviteDetails && (
              <div className="text-center mb-8">
                {workspaceDisplayName ? (
                  <p className="text-gray-500 text-sm mb-4">
                    Join{' '}
                    <span className="font-semibold text-gray-800">{workspaceDisplayName}</span> on
                    MathiVerse with the role below.
                  </p>
                ) : (
                  <>
                    <p className="text-gray-500 mb-2">You&apos;ve been invited to join</p>
                    <h2 className="text-2xl font-bold text-gray-900">a workspace</h2>
                  </>
                )}
                <div className="mt-4 flex items-center justify-center gap-2">
                  <span className="px-4 py-1.5 bg-primary/15 text-primary rounded-full text-sm font-medium">
                    {inviteDetails.role?.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
                  </span>
                </div>
                {inviteDetails.invited_by_name && (
                  <p className="mt-4 text-gray-500 text-sm">
                    Invited by <span className="font-medium text-gray-700">{inviteDetails.invited_by_name}</span>
                  </p>
                )}
                {invitedEmail ? (
                  <p className="mt-3 text-gray-500 text-xs">
                    Invitation sent to{' '}
                    <span className="font-medium text-gray-700">{invitedEmail}</span>
                  </p>
                ) : null}
              </div>
            )}

            {isLoggedIn && inviteDetails && invitedEmail && !emailMismatch ? (
              <div className="mb-6 p-3 bg-slate-50 border border-slate-200 rounded-lg text-left">
                <p className="text-slate-700 text-sm">
                  Signed in as{' '}
                  <span className="font-medium text-slate-900">{sessionEmail}</span>
                  <span className="text-emerald-700"> — matches this invite.</span>
                </p>
              </div>
            ) : null}

            {isLoggedIn && emailMismatch ? (
              <div className="mb-6 p-3 bg-amber-50 border border-amber-200 rounded-lg text-left space-y-3">
                <p className="text-amber-900 text-sm">
                  {sessionEmail ? (
                    <>
                      You&apos;re signed in as{' '}
                      <span className="font-semibold">{sessionEmail}</span>, but this invitation was sent to{' '}
                      <span className="font-semibold">{invitedEmail}</span>
                    </>
                  ) : (
                    <>
                      Sign in with{' '}
                      <span className="font-semibold">{invitedEmail}</span>
                      {' '}to accept this invite
                    </>
                  )}
                  {workspaceDisplayName ? (
                    <> (workspace: <span className="font-semibold">{workspaceDisplayName}</span>)</>
                  ) : null}
                  {sessionEmail ? '. Use the invited email to accept.' : '.'}
                </p>
                <button
                  type="button"
                  onClick={handleSwitchAccountForInvite}
                  className="w-full py-2.5 px-3 bg-amber-600 text-white text-sm font-medium rounded-lg hover:bg-amber-700 transition-colors"
                >
                  Sign out and sign in with {invitedEmail}
                </button>
              </div>
            ) : null}

            {inlineError && (
              <div className="mb-6 p-3 bg-red-50 border border-red-200 rounded-lg">
                <p className="text-red-600 text-sm">{inlineError}</p>
              </div>
            )}

            {isLoggedIn ? (
              emailMismatch ? (
                <p className="text-center text-sm text-gray-500">
                  The join button appears only when you are signed in as{' '}
                  <span className="font-medium text-gray-800">{invitedEmail}</span>.
                </p>
              ) : (
                <button
                onClick={handleAccept}
                disabled={accepting}
                className="w-full py-3 bg-primary text-primary-foreground font-medium rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {accepting ? (
                  <>
                    <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    Joining{workspaceDisplayName ? ` ${workspaceDisplayName}` : ''}…
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    {acceptButtonLabel}
                  </>
                )}
                </button>
              )
            ) : (
              <div className="space-y-4">
                <p className="text-gray-500 text-sm text-center mb-4">
                  {inviteDetails?.user_exists
                    ? `You already have an account. Sign in with the email this invite was sent to, then accept${
                        workspaceDisplayName ? ` and join ${workspaceDisplayName}` : ''
                      } below.`
                    : `Create an account or sign in to accept${
                        workspaceDisplayName ? ` and join ${workspaceDisplayName}` : ' this invitation'
                      }.`}
                </p>

                {inviteDetails?.user_exists ? (
                  <>
                    <button
                      onClick={handleSignIn}
                      className="w-full py-3 bg-primary text-primary-foreground font-medium rounded-lg hover:bg-primary/90 transition-colors"
                    >
                      Sign in to accept
                    </button>
                    <div className="relative">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-gray-200"></div>
                      </div>
                      <div className="relative flex justify-center text-sm">
                        <span className="px-4 bg-white text-gray-500">or</span>
                      </div>
                    </div>
                    <button
                      onClick={handleSignUp}
                      className="w-full py-3 bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 transition-colors flex items-center justify-center gap-2"
                    >
                      Create a different account (not recommended)
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={handleSignUp}
                      className="w-full py-3 bg-primary text-primary-foreground font-medium rounded-lg hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
                      </svg>
                      Create Account & Join
                    </button>
                    <div className="relative">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-gray-200"></div>
                      </div>
                      <div className="relative flex justify-center text-sm">
                        <span className="px-4 bg-white text-gray-500">or</span>
                      </div>
                    </div>
                    <button
                      onClick={handleSignIn}
                      className="w-full py-3 bg-gray-100 text-gray-700 font-medium rounded-lg hover:bg-gray-200 transition-colors"
                    >
                      Sign In with Existing Account
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      </div>
    </>
  );
}
