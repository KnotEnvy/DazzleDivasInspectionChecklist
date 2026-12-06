import { type CSSProperties, type FormEvent, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useConvexAuth, useMutation } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import toast from "react-hot-toast";
import { ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { api } from "convex/_generated/api";
import {
  clearStoredPasswordSetupCode,
  getStoredPasswordSetupCode,
} from "@/lib/passwordSetupCode";

// Same ambient aurora as the staff sign-in screen, painted once (compositor-only drift).
const AURORA_STYLE: CSSProperties = {
  background: [
    "radial-gradient(38% 32% at 18% 22%, rgba(236,72,153,0.30) 0%, rgba(236,72,153,0) 70%)",
    "radial-gradient(34% 30% at 84% 18%, rgba(6,182,212,0.24) 0%, rgba(6,182,212,0) 70%)",
    "radial-gradient(42% 36% at 78% 84%, rgba(190,24,93,0.22) 0%, rgba(190,24,93,0) 70%)",
    "radial-gradient(36% 30% at 14% 86%, rgba(34,211,238,0.20) 0%, rgba(34,211,238,0) 70%)",
  ].join(", "),
};

const SETUP_STEPS = [
  "Choose a password of at least 8 characters.",
  "Confirm it by typing it again.",
  "You are signed in straight away.",
];

function formatPasswordSetupError(error: unknown) {
  if (!(error instanceof Error)) {
    return "Password setup failed";
  }

  if (
    error.message.includes("Invalid code") ||
    error.message.includes("Could not verify code")
  ) {
    return "This password setup link is invalid or expired. Ask an admin to resend it.";
  }

  if (error.message.includes("newPassword")) {
    return "Enter a valid password to continue.";
  }

  return error.message;
}

export function SetPasswordPage() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signIn } = useAuthActions();
  const completePasswordSetup = useMutation(api.users.completePasswordSetup);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [pending, setPending] = useState(false);
  const [finishingSetup, setFinishingSetup] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const email = useMemo(
    () => (searchParams.get("email") ?? "").trim().toLowerCase(),
    [searchParams]
  );
  const code = useMemo(
    () => searchParams.get("code") ?? getStoredPasswordSetupCode(),
    [searchParams]
  );

  useEffect(() => {
    if (!finishingSetup || !isAuthenticated) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        await completePasswordSetup({});
        if (cancelled) {
          return;
        }
        toast.success("Password set. Welcome.");
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Password setup completed, but status sync failed."
          );
        }
      } finally {
        if (!cancelled) {
          setFinishingSetup(false);
          setPending(false);
          navigate("/", { replace: true });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [completePasswordSetup, finishingSetup, isAuthenticated, navigate]);

  if (isLoading) {
    return <LoadingQuip />;
  }

  if (isAuthenticated && !finishingSetup) {
    return <Navigate to="/" replace />;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    if (!email || !code) {
      toast.error("This password setup link is missing required information.");
      return;
    }

    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }

    setPending(true);

    try {
      await signIn("password", {
        flow: "reset-verification",
        email,
        code,
        newPassword: password,
      });
      clearStoredPasswordSetupCode();
      setFinishingSetup(true);
    } catch (error) {
      toast.error(formatPasswordSetupError(error));
      setPending(false);
    }
  }

  const inviteIncomplete = !email || !code;

  return (
    <div className="relative isolate flex min-h-[100dvh] items-center justify-center overflow-hidden px-3.5 py-4 sm:px-4 sm:py-10">
      {/* Ambient aurora */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="animate-aurora absolute -inset-[15%]" style={AURORA_STYLE} />
      </div>

      <div className="w-full min-w-0 max-w-[880px]">
        <div className="surface-elevated animate-scale-in grid overflow-hidden md:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)]">
          {/* Welcome showcase (tablet & desktop) */}
          <aside className="relative hidden min-w-0 flex-col justify-between overflow-hidden bg-[linear-gradient(150deg,#ec4899_0%,#be185d_48%,#831843_100%)] p-9 text-white md:flex">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-90"
              style={{
                background:
                  "radial-gradient(60% 45% at 100% 0%, rgba(34,211,238,0.45) 0%, rgba(34,211,238,0) 70%), radial-gradient(50% 40% at 0% 100%, rgba(253,242,248,0.25) 0%, rgba(253,242,248,0) 70%)",
              }}
            />
            <div aria-hidden className="pointer-events-none absolute -right-10 top-24 h-56 w-56 rounded-full border border-white/15" />

            <div className="relative flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white p-0.5 shadow-[0_10px_30px_-10px_rgba(15,23,42,0.5)]">
                <img alt="" className="h-full w-full object-contain" height={48} src="/pink-dazzleLogo.WEBP" width={48} />
              </span>
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-white/80">Dazzle Divas</p>
                <p className="font-display text-lg font-bold leading-tight">Cleaning Hub</p>
              </div>
            </div>

            <div className="relative mt-10">
              <div className="mb-6 flex items-center">
                <DazzleButterfly
                  className="drop-shadow-[0_12px_24px_rgba(15,23,42,0.35)]"
                  interactive
                  label="Dazzle Divas butterfly mascot"
                  mood="guiding"
                  size="md"
                />
              </div>
              <h2 className="font-display text-[30px] font-bold leading-[1.1] tracking-tight">
                Welcome to
                <br />
                <span className="bg-[linear-gradient(90deg,#ffffff_0%,#a5f3fc_100%)] bg-clip-text text-transparent">the crew.</span>
              </h2>
              <p className="mt-3 max-w-xs text-sm font-medium leading-relaxed text-white/80">
                One password and you are in. Your schedule, checklists and pay are all waiting for you.
              </p>
            </div>

            <ul className="stagger-children relative mt-8 space-y-2.5">
              {SETUP_STEPS.map((step) => (
                <li key={step} className="flex items-start gap-3 rounded-2xl border border-white/15 bg-white/10 p-3">
                  <CheckCircle2 aria-hidden className="mt-0.5 h-[18px] w-[18px] shrink-0 text-cyan-100" />
                  <span className="text-xs leading-relaxed text-white/85">{step}</span>
                </li>
              ))}
            </ul>
          </aside>

          {/* Password form */}
          <div className="flex min-w-0 flex-col justify-center p-4 sm:p-6 md:p-10">
            <div className="mb-3 flex flex-wrap items-center justify-center gap-2.5 sm:mb-5 md:hidden">
              <span className="logo-halo animate-pop flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl p-1 sm:h-16 sm:w-16">
                <img
                  alt="Dazzle Divas logo"
                  className="h-full w-full object-contain"
                  height={64}
                  src="/pink-dazzleLogo.WEBP"
                  width={64}
                />
              </span>
              <DazzleButterfly
                interactive
                label="Dazzle Divas butterfly mascot"
                mood="guiding"
                size="sm"
              />
            </div>

            <p className="text-center text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-700 md:text-left">
              Dazzle Divas
            </p>
            <h1 className="mt-1 text-center text-2xl font-bold leading-tight text-slate-900 sm:text-[28px] md:mt-1.5 md:text-left">
              Set Your Password<span className="text-brand-gradient">.</span>
            </h1>
            <p className="mt-1 text-center text-xs font-medium text-slate-600 sm:text-sm md:mt-1.5 md:text-left">
              Finish your account setup and sign in to Dazzle Divas Cleaning Hub.
            </p>

            {inviteIncomplete ? (
              <div className="mt-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:mt-6">
                <p className="font-semibold">This invite link is incomplete.</p>
                <p>Ask an admin to resend your invite email.</p>
                <Link
                  className="field-button secondary mt-2 inline-flex min-h-[44px] w-full items-center justify-center px-4 py-2 sm:w-auto"
                  to="/login"
                >
                  Back to Login
                </Link>
              </div>
            ) : (
              <>
                <div className="mt-3.5 flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-2.5 text-xs text-slate-700 sm:mt-6 sm:p-3 sm:text-sm">
                  <ShieldCheck aria-hidden className="h-4 w-4 shrink-0 text-brand-600" />
                  <span className="min-w-0 break-all">
                    Account: <span className="font-semibold">{email}</span>
                  </span>
                </div>

                <form className="mt-3.5 space-y-3.5 sm:mt-5 sm:space-y-4" onSubmit={onSubmit}>
                  <div>
                    <label className="mb-1 block text-sm font-bold text-slate-700 sm:mb-1.5" htmlFor="setup-password">
                      New password
                    </label>
                    <div className="relative">
                      <input
                        autoComplete="new-password"
                        className="input min-h-[48px] min-w-0 max-w-full pr-12"
                        id="setup-password"
                        minLength={8}
                        name="password"
                        placeholder="At least 8 characters"
                        required
                        type={showPassword ? "text" : "password"}
                      />
                      <button
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        aria-pressed={showPassword}
                        className="focus-ring absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700"
                        onClick={() => setShowPassword((current) => !current)}
                        type="button"
                      >
                        {showPassword ? <EyeOff aria-hidden className="h-5 w-5" /> : <Eye aria-hidden className="h-5 w-5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-bold text-slate-700 sm:mb-1.5" htmlFor="setup-confirm-password">
                      Confirm password
                    </label>
                    <div className="relative">
                      <input
                        autoComplete="new-password"
                        className="input min-h-[48px] min-w-0 max-w-full pr-12"
                        id="setup-confirm-password"
                        minLength={8}
                        name="confirmPassword"
                        placeholder="Re-enter your password"
                        required
                        type={showConfirmPassword ? "text" : "password"}
                      />
                      <button
                        aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                        aria-pressed={showConfirmPassword}
                        className="focus-ring absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700"
                        onClick={() => setShowConfirmPassword((current) => !current)}
                        type="button"
                      >
                        {showConfirmPassword ? (
                          <EyeOff aria-hidden className="h-5 w-5" />
                        ) : (
                          <Eye aria-hidden className="h-5 w-5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    className="field-button primary group flex min-h-[48px] w-full items-center justify-center gap-2 text-[15px] sm:min-h-[50px]"
                    disabled={pending}
                    type="submit"
                  >
                    {pending ? (
                      <>
                        <Loader2 aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
                        Setting Password...
                      </>
                    ) : (
                      <>
                        Set Password
                        <ArrowRight
                          aria-hidden
                          className="h-4 w-4 transition-transform duration-300 ease-spring group-hover:translate-x-0.5"
                        />
                      </>
                    )}
                  </button>
                </form>

                <div className="mt-3.5 text-center text-sm text-slate-600 sm:mt-5 md:text-left">
                  Already have your password?{" "}
                  <Link className="inline-flex min-h-[44px] items-center font-semibold underline" to="/login">
                    Go to login
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
