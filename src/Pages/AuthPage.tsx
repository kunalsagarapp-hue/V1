import React, { Suspense, lazy, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, Check, KeyRound, Loader2, MailCheck, ShieldCheck } from 'lucide-react';
import { VarkyroMark } from '../Logo';
import { GitHubLogoIcon, GoogleLogoIcon } from '../Assets/techIcons';
import { SpotlightCard } from '../Components/SpotlightCard';
import { VARKYRO_EASE } from '../Animations/motionVariants';
import {
  confirmEmailVerification,
  fetchOAuthProviders,
  loginWithEmail,
  registerWithEmail,
  requestEmailOtpLogin,
  requestForgotPassword,
  resetPasswordWithToken,
  startOAuthLogin,
  verify2faLogin,
  verifyEmailOtpLogin,
  type OAuthProvidersStatus,
} from '../lib/authClient';
import type { UserSession } from '../lib/types';

const GOOGLE_OAUTH_DISABLED_MSG =
  'Google OAuth is not configured. Add your own Google Client ID, Client Secret and callback URL to enable Google sign-in.';
const GITHUB_OAUTH_DISABLED_MSG =
  'GitHub OAuth is not configured. Add your own GitHub Client ID, Client Secret and callback URL to enable GitHub sign-in.';

const ThreeDAuthScene = lazy(() =>
  import('../Components/ThreeDAuthScene').then((m) => ({ default: m.ThreeDAuthScene }))
);

interface AuthPageProps {
  mode: 'login' | 'signup';
  initialError?: string;
  onClearInitialError?: () => void;
  onSwitchMode: (mode: 'login' | 'signup') => void;
  onBackHome: () => void;
  onAuthenticated: (session: UserSession) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  mode,
  initialError = '',
  onClearInitialError,
  onSwitchMode,
  onBackHome,
  onAuthenticated,
}) => {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<'google' | 'github' | null>(null);
  const [oauthStatus, setOauthStatus] = useState<OAuthProvidersStatus | null>(null);
  const [errorMsg, setErrorMsg] = useState(initialError);
  const [successMsg, setSuccessMsg] = useState('');

  // Forgot & Reset Password flow
  const [forgotPasswordStep, setForgotPasswordStep] = useState<
    'none' | 'input' | 'sent' | 'reset'
  >('none');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);

  // Passwordless Email OTP Login toggle
  const [otpLoginMode, setOtpLoginMode] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCodeInput, setOtpCodeInput] = useState('');

  // TOTP 2FA Login Challenge
  const [pending2faToken, setPending2faToken] = useState<string | null>(null);
  const [totpCodeInput, setTotpCodeInput] = useState('');

  useEffect(() => {
    if (initialError) {
      setErrorMsg(initialError);
    }
  }, [initialError]);

  useEffect(() => {
    let active = true;
    void fetchOAuthProviders().then((status) => {
      if (active && status) {
        setOauthStatus(status);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const urlMode = params.get('mode');
    const tokenParam = params.get('token');
    const verifyTokenParam = params.get('verifyToken');
    const verifyEmailParam = params.get('email') || params.get('uid') || '';
    const oauthStatusParam = params.get('oauth_status');
    const pending2faParam = params.get('pending2fa');

    if (oauthStatusParam === '2fa_required' && pending2faParam) {
      setPending2faToken(pending2faParam);
      setTotpCodeInput('');
      setSuccessMsg('Enter your 6-digit authenticator code or backup code to finish sign-in.');
      window.history.replaceState({}, '', window.location.pathname);
    } else if ((urlMode === 'reset' || window.location.pathname.includes('reset-password')) && tokenParam) {
      setResetTokenInput(tokenParam);
      setForgotPasswordStep('reset');
    } else if (verifyTokenParam) {
      if (verifyEmailParam) {
        void confirmEmailVerification({ token: verifyTokenParam, email: verifyEmailParam })
          .then(() => {
            setSuccessMsg('Email verified successfully. Sign in to access your workspace.');
            window.history.replaceState({}, '', window.location.pathname);
          })
          .catch((err) => {
            setErrorMsg(err instanceof Error ? err.message : 'Email verification failed.');
          });
      } else {
        setErrorMsg('Verification link is missing your account email. Open the full link sent to your inbox.');
      }
    }
  }, []);

  const lastUsedProvider = (() => {
    try {
      const stored = localStorage.getItem('varkyro_last_provider');
      return stored === 'google' || stored === 'github' ? stored : null;
    } catch {
      return null;
    }
  })();

  const clearErrors = () => {
    setErrorMsg('');
    setSuccessMsg('');
    onClearInitialError?.();
  };

  const googleConfigured = Boolean(oauthStatus?.google?.configured);
  const githubConfigured = Boolean(oauthStatus?.github?.configured);
  const googleDisabledMessage = oauthStatus?.google?.message || GOOGLE_OAUTH_DISABLED_MSG;
  const githubDisabledMessage = oauthStatus?.github?.message || GITHUB_OAUTH_DISABLED_MSG;

  // Direct Google OAuth (redirects directly to accounts.google.com -> configured GOOGLE_REDIRECT_URI)
  const handleGoogleSignIn = async () => {
    if (oauthLoading || emailLoading) return;
    if (oauthStatus && !oauthStatus.google?.configured) {
      setErrorMsg(googleDisabledMessage);
      return;
    }
    clearErrors();
    setOauthLoading('google');
    try {
      const result = await startOAuthLogin('google', '/dashboard');
      if (result.session) {
        onAuthenticated(result.session);
      }
    } catch (err) {
      const challenge = err as { requires2fa?: boolean; pending2faToken?: string };
      if (challenge?.requires2fa && challenge.pending2faToken) {
        setPending2faToken(challenge.pending2faToken);
        setTotpCodeInput('');
        setSuccessMsg('Enter your 6-digit authenticator code or backup code to finish Google sign-in.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google authentication failed.');
      }
    } finally {
      setOauthLoading(null);
    }
  };

  // Direct GitHub OAuth (redirects directly to github.com/login/oauth/authorize -> configured GITHUB_REDIRECT_URI)
  const handleGitHubSignIn = async () => {
    if (oauthLoading || emailLoading) return;
    if (oauthStatus && !oauthStatus.github?.configured) {
      setErrorMsg(githubDisabledMessage);
      return;
    }
    clearErrors();
    setOauthLoading('github');
    try {
      const result = await startOAuthLogin('github', '/dashboard');
      if (result.session) {
        onAuthenticated(result.session);
      }
    } catch (err) {
      const challenge = err as { requires2fa?: boolean; pending2faToken?: string };
      if (challenge?.requires2fa && challenge.pending2faToken) {
        setPending2faToken(challenge.pending2faToken);
        setTotpCodeInput('');
        setSuccessMsg('Enter your 6-digit authenticator code or backup code to finish GitHub sign-in.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'GitHub authentication failed.');
      }
    } finally {
      setOauthLoading(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (oauthLoading || emailLoading) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Please enter a valid work or personal email address.');
      return;
    }

    if (otpLoginMode && mode === 'login') {
      clearErrors();
      setEmailLoading(true);
      try {
        if (!otpSent) {
          const res = await requestEmailOtpLogin(cleanEmail);
          setOtpSent(true);
          setSuccessMsg(res.message);
        } else {
          const outcome = await verifyEmailOtpLogin(cleanEmail, otpCodeInput.trim());
          if (outcome.requires2fa) {
            setPending2faToken(outcome.pending2faToken);
            setTotpCodeInput('');
            setSuccessMsg(outcome.message);
          } else {
            onAuthenticated(outcome.session);
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Email OTP login failed.');
      } finally {
        setEmailLoading(false);
      }
      return;
    }

    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }

    clearErrors();
    setEmailLoading(true);
    try {
      if (mode === 'signup') {
        const { session } = await registerWithEmail({
          email: cleanEmail,
          password,
          displayName: fullName.trim() || undefined,
        });
        onAuthenticated(session);
      } else {
        const outcome = await loginWithEmail({ email: cleanEmail, password });
        if (outcome.requires2fa) {
          setPending2faToken(outcome.pending2faToken);
          setTotpCodeInput('');
          setSuccessMsg(outcome.message);
        } else {
          onAuthenticated(outcome.session);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Email authentication failed.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleVerify2faSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending2faToken || !totpCodeInput.trim()) return;
    clearErrors();
    setEmailLoading(true);
    try {
      const { session } = await verify2faLogin({
        pending2faToken,
        code: totpCodeInput.trim(),
      });
      setPending2faToken(null);
      onAuthenticated(session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid authenticator or backup code.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Please enter a valid registered email address.');
      return;
    }

    clearErrors();
    setForgotLoading(true);
    try {
      await requestForgotPassword(cleanEmail);
      setForgotPasswordStep('sent');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Password recovery failed.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleCompleteResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();
    setForgotLoading(true);
    try {
      const res = await resetPasswordWithToken({
        token: resetTokenInput.trim(),
        newPassword: newPasswordInput,
      });
      setForgotPasswordStep('none');
      setResetTokenInput('');
      setNewPasswordInput('');
      setSuccessMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setForgotLoading(false);
    }
  };

  const anyLoading = emailLoading || oauthLoading !== null;

  return (
    <div className="min-h-screen bg-[#040405] text-white relative overflow-hidden flex flex-col">
      {/* 3D Interactive Scene */}
      <Suspense fallback={null}>
        <ThreeDAuthScene />
      </Suspense>

      {/* Subtle diagonal volumetric light beam */}
      <div
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'linear-gradient(122deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.015) 38%, rgba(0,0,0,0) 64%)',
        }}
      />

      {/* Top Back Navigation */}
      <header className="relative z-10 px-6 sm:px-10 pt-7 flex items-center justify-between">
        <button
          type="button"
          onClick={
            pending2faToken
              ? () => {
                  setPending2faToken(null);
                  clearErrors();
                }
              : forgotPasswordStep !== 'none'
              ? () => {
                  setForgotPasswordStep('none');
                  clearErrors();
                }
              : onBackHome
          }
          className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors duration-150 py-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>
            {pending2faToken || forgotPasswordStep !== 'none' ? 'Back to login' : 'Home'}
          </span>
        </button>

        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <button
            type="button"
            onClick={() => {
              setForgotPasswordStep('none');
              setPending2faToken(null);
              clearErrors();
              onSwitchMode('login');
            }}
            className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
              mode === 'login' && forgotPasswordStep === 'none' && !pending2faToken
                ? 'bg-white/10 text-white'
                : 'hover:text-zinc-300'
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setForgotPasswordStep('none');
              setPending2faToken(null);
              setOtpLoginMode(false);
              clearErrors();
              onSwitchMode('signup');
            }}
            className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
              mode === 'signup' && forgotPasswordStep === 'none' && !pending2faToken
                ? 'bg-white/10 text-white'
                : 'hover:text-zinc-300'
            }`}
          >
            Register
          </button>
          <a
            href="/trust"
            className="px-3 py-1 rounded-lg text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 transition-colors flex items-center gap-1.5 font-medium"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Trust Center</span>
          </a>
        </div>
      </header>

      {/* Main Centered Auth Experience */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-10">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: VARKYRO_EASE }}
          className="relative w-full max-w-[400px]"
        >
          <div className="relative z-20 flex flex-col items-center text-center mb-7">
            <div className="relative mb-5 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute w-48 h-48 rounded-full blur-3xl opacity-80"
                style={{
                  background:
                    'radial-gradient(circle, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.08) 52%, rgba(0,0,0,0) 76%)',
                }}
              />
              <div
                className="relative z-20 flex items-center justify-center p-5 rounded-3xl border border-white/25 bg-[#0A0A0D]/80 backdrop-blur-xl shadow-[0_0_64px_rgba(255,255,255,0.22)]"
                style={{
                  filter: 'drop-shadow(0 0 32px rgba(255,255,255,0.5))',
                }}
              >
                <VarkyroMark
                  size={104}
                  variant="dark"
                  className="w-24 h-24 sm:w-28 sm:h-28 opacity-100"
                />
              </div>
            </div>

            <h1 className="text-[26px] font-semibold tracking-[-0.02em] text-white">
              {pending2faToken
                ? 'Two-factor verification'
                : forgotPasswordStep === 'input'
                ? 'Reset your password'
                : forgotPasswordStep === 'sent'
                ? 'Check your inbox'
                : forgotPasswordStep === 'reset'
                ? 'Choose a new password'
                : mode === 'login'
                ? 'Log in to Varkyro'
                : 'Create your Varkyro account'}
            </h1>

            {forgotPasswordStep === 'none' && !pending2faToken && (
              <p className="mt-2.5 text-sm text-zinc-400">
                {mode === 'login' ? (
                  <>
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        clearErrors();
                        onSwitchMode('signup');
                      }}
                      className="text-white font-medium hover:underline cursor-pointer"
                    >
                      Register.
                    </button>
                  </>
                ) : (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        clearErrors();
                        onSwitchMode('login');
                      }}
                      className="text-white font-medium hover:underline cursor-pointer"
                    >
                      Log in.
                    </button>
                  </>
                )}
              </p>
            )}

            {forgotPasswordStep === 'input' && (
              <p className="mt-2 text-sm text-zinc-400">
                Enter your registered email to receive a password reset token.
              </p>
            )}

            {forgotPasswordStep === 'sent' && (
              <p className="mt-2 text-sm text-zinc-400">
                Password reset instructions were dispatched to {forgotEmail}.
              </p>
            )}
          </div>

          <div className="relative flex items-center justify-center">
            <div className="relative z-10 w-full">
              <AnimatePresence mode="wait">
                {pending2faToken ? (
                  <motion.div
                    key="twofa-challenge"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: VARKYRO_EASE }}
                  >
                    <SpotlightCard translucent className="p-6">
                      <form onSubmit={handleVerify2faSubmit} className="space-y-4">
                        <div className="flex items-center gap-3 pb-3 border-b border-white/10">
                          <KeyRound className="w-5 h-5 text-zinc-200 shrink-0" />
                          <div className="text-left">
                            <p className="text-sm font-medium text-white">Authenticator Challenge</p>
                            <p className="text-xs text-zinc-400">
                              Enter your 6-digit TOTP code or a single-use backup code.
                            </p>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                            Verification Code
                          </label>
                          <input
                            type="text"
                            value={totpCodeInput}
                            onChange={(e) => setTotpCodeInput(e.target.value)}
                            placeholder="123456 or ABCD-EFGH"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-sm font-mono tracking-wider text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45 transition-colors"
                            required
                          />
                        </div>

                        {errorMsg && (
                          <div
                            className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-300"
                            role="alert"
                          >
                            {errorMsg}
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={emailLoading}
                          className="w-full h-11 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {emailLoading ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Verifying...</span>
                            </>
                          ) : (
                            <span>Verify &amp; Sign In</span>
                          )}
                        </button>
                      </form>
                    </SpotlightCard>
                  </motion.div>
                ) : forgotPasswordStep === 'input' ? (
                  <motion.div
                    key="forgot-input"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: VARKYRO_EASE }}
                  >
                    <SpotlightCard translucent className="p-6">
                      <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
                        <div className="flex items-center gap-3 pb-3 border-b border-white/10">
                          <ShieldCheck className="w-5 h-5 text-zinc-200 shrink-0" />
                          <div className="text-left">
                            <p className="text-sm font-medium text-white">Password Recovery</p>
                            <p className="text-xs text-zinc-400">
                              Dispatches a signed time-limited password reset token via Varkyro Auth.
                            </p>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                            Account Email
                          </label>
                          <input
                            type="email"
                            value={forgotEmail}
                            onChange={(e) => setForgotEmail(e.target.value)}
                            placeholder="name@company.com"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45 transition-colors"
                            required
                          />
                        </div>

                        {errorMsg && (
                          <div
                            className="p-3 rounded-xl border bg-red-500/10 border-red-500/30 text-xs text-red-300 leading-relaxed"
                            role="alert"
                          >
                            <p>{errorMsg}</p>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={forgotLoading}
                          className="w-full h-11 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {forgotLoading ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Dispatching reset token...</span>
                            </>
                          ) : (
                            <span>Send Reset Link</span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            clearErrors();
                            setForgotPasswordStep('reset');
                          }}
                          className="w-full py-1.5 text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer text-center"
                        >
                          Already have a reset token? Enter it here
                        </button>
                      </form>
                    </SpotlightCard>
                  </motion.div>
                ) : forgotPasswordStep === 'sent' ? (
                  <motion.div
                    key="forgot-sent"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: VARKYRO_EASE }}
                  >
                    <SpotlightCard translucent className="p-6 text-center space-y-4">
                      <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                        <Check className="w-6 h-6" />
                      </div>
                      <div className="space-y-1.5">
                        <h3 className="text-base font-semibold text-white">Reset Link Dispatched</h3>
                        <p className="text-xs text-zinc-400 leading-relaxed max-w-xs mx-auto">
                          If an account exists for{' '}
                          <span className="font-mono text-zinc-200">{forgotEmail}</span>, a password
                          reset link and token were sent.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setForgotPasswordStep('reset')}
                        className="w-full h-10 rounded-xl border border-white/15 bg-[#0D0D10] text-xs font-medium text-white hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        Enter Reset Token Now
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setForgotPasswordStep('none');
                          clearErrors();
                        }}
                        className="w-full h-11 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 transition-colors cursor-pointer"
                      >
                        Return to Log In
                      </button>
                    </SpotlightCard>
                  </motion.div>
                ) : forgotPasswordStep === 'reset' ? (
                  <motion.div
                    key="forgot-reset"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: VARKYRO_EASE }}
                  >
                    <SpotlightCard translucent className="p-6">
                      <form onSubmit={handleCompleteResetSubmit} className="space-y-4">
                        <div>
                          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                            Reset Token
                          </label>
                          <input
                            type="text"
                            value={resetTokenInput}
                            onChange={(e) => setResetTokenInput(e.target.value)}
                            placeholder="Paste token from email"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                            required
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                            New Password (min 8 characters)
                          </label>
                          <input
                            type="password"
                            value={newPasswordInput}
                            onChange={(e) => setNewPasswordInput(e.target.value)}
                            placeholder="Enter new strong password"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                            required
                          />
                        </div>

                        {errorMsg && (
                          <div
                            className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-300"
                            role="alert"
                          >
                            {errorMsg}
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={forgotLoading}
                          className="w-full h-11 rounded-xl bg-white text-zinc-950 font-medium text-sm hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {forgotLoading ? 'Updating password...' : 'Update Password'}
                        </button>
                      </form>
                    </SpotlightCard>
                  </motion.div>
                ) : (
                  <motion.div
                    key="auth-main"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22, ease: VARKYRO_EASE }}
                  >
                    <SpotlightCard translucent className="p-6 space-y-3">
                      {successMsg && (
                        <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200 flex items-center gap-2">
                          <MailCheck className="w-4 h-4 shrink-0" />
                          <span>{successMsg}</span>
                        </div>
                      )}

                      {/* Direct Google OAuth (shown only when configured) */}
                      {googleConfigured && (
                        <div className="relative">
                          {lastUsedProvider === 'google' && (
                            <span className="absolute -top-2.5 right-3 z-10 px-2 py-0.5 text-[11px] font-medium bg-white text-zinc-950 rounded-md shadow-sm">
                              Last used
                            </span>
                          )}
                          <motion.button
                            type="button"
                            disabled={anyLoading}
                            whileHover={anyLoading ? undefined : { y: -1 }}
                            whileTap={anyLoading ? undefined : { scale: 0.99 }}
                            onClick={handleGoogleSignIn}
                            data-testid="google-oauth-button"
                            className="w-full h-11 px-4 rounded-xl bg-[#111114]/80 hover:bg-[#1A1A1F]/90 border border-white/14 hover:border-white/30 text-sm font-medium text-white flex items-center justify-center gap-2.5 transition-all duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                          >
                            {oauthLoading === 'google' ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Connecting to Google...</span>
                              </>
                            ) : (
                              <>
                                <GoogleLogoIcon size={17} />
                                <span>
                                  {mode === 'login' ? 'Log in with Google' : 'Register with Google'}
                                </span>
                              </>
                            )}
                          </motion.button>
                        </div>
                      )}

                      {/* Direct GitHub OAuth (shown only when configured) */}
                      {githubConfigured && (
                        <div className="relative">
                          {lastUsedProvider === 'github' && (
                            <span className="absolute -top-2.5 right-3 z-10 px-2 py-0.5 text-[11px] font-medium bg-white text-zinc-950 rounded-md shadow-sm">
                              Last used
                            </span>
                          )}
                          <motion.button
                            type="button"
                            disabled={anyLoading}
                            whileHover={anyLoading ? undefined : { y: -1 }}
                            whileTap={anyLoading ? undefined : { scale: 0.99 }}
                            onClick={handleGitHubSignIn}
                            data-testid="github-oauth-button"
                            className="w-full h-11 px-4 rounded-xl bg-[#111114]/80 hover:bg-[#1A1A1F]/90 border border-white/14 hover:border-white/30 text-sm font-medium text-white flex items-center justify-center gap-2.5 transition-all duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                          >
                            {oauthLoading === 'github' ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Connecting to GitHub...</span>
                              </>
                            ) : (
                              <>
                                <GitHubLogoIcon size={17} className="text-white" />
                                <span>
                                  {mode === 'login' ? 'Log in with GitHub' : 'Register with GitHub'}
                                </span>
                              </>
                            )}
                          </motion.button>
                        </div>
                      )}

                      {/* Divider (shown only when at least one OAuth provider is visible) */}
                      {(googleConfigured || githubConfigured) && (
                        <div className="flex items-center gap-3 py-1.5">
                          <div className="h-px flex-1 bg-white/10" />
                          <span className="text-xs text-zinc-500">or</span>
                          <div className="h-px flex-1 bg-white/10" />
                        </div>
                      )}

                      {/* Email / Password or Passwordless Email OTP Form */}
                      <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                        {mode === 'signup' && (
                          <div>
                            <label
                              htmlFor="auth-name"
                              className="block text-xs font-medium text-zinc-300 mb-1.5"
                            >
                              Full name
                            </label>
                            <input
                              id="auth-name"
                              type="text"
                              value={fullName}
                              onChange={(e) => setFullName(e.target.value)}
                              placeholder="Your full name"
                              className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45 transition-colors"
                            />
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="auth-email"
                            className="block text-xs font-medium text-zinc-300 mb-1.5"
                          >
                            Email
                          </label>
                          <input
                            id="auth-email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@company.com"
                            className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45 transition-colors"
                            required
                          />
                        </div>

                        {mode === 'login' && otpLoginMode ? (
                          otpSent && (
                            <div>
                              <label
                                htmlFor="auth-otp"
                                className="block text-xs font-medium text-zinc-300 mb-1.5"
                              >
                                6-Digit Email Code
                              </label>
                              <input
                                id="auth-otp"
                                type="text"
                                value={otpCodeInput}
                                onChange={(e) => setOtpCodeInput(e.target.value)}
                                placeholder="000000"
                                className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-sm font-mono tracking-widest text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45 transition-colors"
                                required
                              />
                            </div>
                          )
                        ) : (
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label
                                htmlFor="auth-password"
                                className="block text-xs font-medium text-zinc-300"
                              >
                                Password
                              </label>
                              {mode === 'login' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setForgotEmail(email);
                                    clearErrors();
                                    setForgotPasswordStep('input');
                                  }}
                                  className="text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
                                >
                                  Forgot password?
                                </button>
                              )}
                            </div>
                            <input
                              id="auth-password"
                              type="password"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder={
                                mode === 'signup' ? 'Minimum 8 characters' : 'Enter your password'
                              }
                              className="w-full h-11 px-3.5 rounded-xl bg-[#0D0D10]/90 border border-white/14 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45 transition-colors"
                              required
                            />
                          </div>
                        )}

                        {errorMsg && (
                          <div
                            className="p-3.5 rounded-xl border bg-red-500/10 border-red-500/30 text-xs text-red-300 leading-relaxed"
                            role="alert"
                          >
                            <p className="font-semibold text-white mb-0.5">Authentication Notice</p>
                            <p className="text-zinc-300">{errorMsg}</p>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={anyLoading}
                          className={`w-full h-11 rounded-xl text-sm font-medium transition-all duration-150 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                            email.trim() && (password.trim() || otpLoginMode)
                              ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                              : 'bg-[#121215] text-zinc-400 border border-white/10 hover:text-white hover:border-white/20'
                          }`}
                        >
                          {emailLoading ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Signing in...</span>
                            </>
                          ) : otpLoginMode && mode === 'login' ? (
                            <span>{otpSent ? 'Verify & Log In' : 'Send Login OTP'}</span>
                          ) : (
                            <span>{mode === 'login' ? 'Log In' : 'Create Account'}</span>
                          )}
                        </button>

                        {mode === 'login' && (
                          <button
                            type="button"
                            onClick={() => {
                              clearErrors();
                              setOtpLoginMode((v) => !v);
                              setOtpSent(false);
                              setOtpCodeInput('');
                            }}
                            className="w-full py-1.5 text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer text-center"
                          >
                            {otpLoginMode
                              ? 'Use password instead'
                              : 'Sign in with passwordless Email OTP'}
                          </button>
                        )}
                      </form>
                    </SpotlightCard>

                    <p className="pt-4 text-center text-xs text-zinc-500">
                      By signing in, you agree to our{' '}
                      <button
                        type="button"
                        onClick={onBackHome}
                        className="text-zinc-300 underline underline-offset-2 hover:text-white cursor-pointer"
                      >
                        Terms
                      </button>{' '}
                      and{' '}
                      <button
                        type="button"
                        onClick={onBackHome}
                        className="text-zinc-300 underline underline-offset-2 hover:text-white cursor-pointer"
                      >
                        Privacy Policy
                      </button>
                      .
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </main>
    </div>
  );
};
