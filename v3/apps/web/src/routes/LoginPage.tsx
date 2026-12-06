import { type FormEvent, type KeyboardEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { useConvexAuth } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import toast from "react-hot-toast";
import {
  ArrowRight,
  Camera,
  CalendarCheck2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { LoadingQuip } from "@/components/LoadingQuip";
import { DazzleButterfly } from "@/components/DazzleButterfly";

function formatAuthErrorMessage(error: unknown) {
  if (!(error instanceof Error)) {
    return "Authentication failed";
  }

  if (error.message === "InvalidAccountId") {
    return "No account found for this email. Ask an admin to create your staff account.";
  }

  if (error.message === "InvalidSecret") {
    return "Incorrect password. Please try again.";
  }

  return error.message;
}

const HIGHLIGHTS = [
  { icon: CalendarCheck2, title: "Your day at a glance", body: "Today's jobs, in order, the moment you sign in." },
  { icon: Camera, title: "Photo-perfect checklists", body: "Room-by-room proof that every detail sparkles." },
  { icon: WifiOff, title: "Keeps working offline", body: "No signal? Your work saves and syncs later." },
];

// Painted once; only the wrapper's transform drifts (compositor-only, cheap on budget phones).
const AURORA_STYLE: React.CSSProperties = {
  background: [
    "radial-gradient(38% 32% at 18% 22%, rgba(236,72,153,0.30) 0%, rgba(236,72,153,0) 70%)",
    "radial-gradient(34% 30% at 84% 18%, rgba(6,182,212,0.24) 0%, rgba(6,182,212,0) 70%)",
    "radial-gradient(42% 36% at 78% 84%, rgba(190,24,93,0.22) 0%, rgba(190,24,93,0) 70%)",
    "radial-gradient(36% 30% at 14% 86%, rgba(34,211,238,0.20) 0%, rgba(34,211,238,0) 70%)",
  ].join(", "),
};

export function LoginPage() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signIn } = useAuthActions();

  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  if (isLoading) {
    return <LoadingQuip />;
  }

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);

    const formData = new FormData(event.currentTarget);
    formData.set("flow", "signIn");

    try {
      await signIn("password", formData);
      toast.success("Welcome back");
    } catch (error) {
      toast.error(formatAuthErrorMessage(error));
    } finally {
      setPending(false);
    }
  }

  function trackCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    setCapsLockOn(event.getModifierState?.("CapsLock") ?? false);
  }

  return (
    <div className="relative isolate flex min-h-[100dvh] items-center justify-center overflow-hidden px-3.5 py-4 sm:px-4 sm:py-10">
      {/* Ambient aurora */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="animate-aurora absolute -inset-[15%]" style={AURORA_STYLE} />
      </div>

      <div className="w-full min-w-0 max-w-[960px]">
        <div className="surface-elevated animate-scale-in grid overflow-hidden md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          {/* Brand showcase (tablet & desktop) */}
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
            <div aria-hidden className="pointer-events-none absolute -right-2 top-32 h-40 w-40 rounded-full border border-white/10" />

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
                  size="lg"
                />
              </div>
              <h2 className="font-display text-[34px] font-bold leading-[1.1] tracking-tight">
                Every room,
                <br />
                <span className="bg-[linear-gradient(90deg,#ffffff_0%,#a5f3fc_100%)] bg-clip-text text-transparent">dazzling.</span>
              </h2>
              <p className="mt-3 max-w-xs text-sm font-medium leading-relaxed text-white/80">
                The home base for the Dazzle Divas crew — schedules, checklists, and pay, all in one place.
              </p>
            </div>

            <ul className="stagger-children relative mt-8 space-y-2.5">
              {HIGHLIGHTS.map(({ icon: Icon, title, body }) => (
                <li
                  key={title}
                  className="flex items-start gap-3 rounded-2xl border border-white/15 bg-white/10 p-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20">
                    <Icon aria-hidden className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{title}</span>
                    <span className="block text-xs leading-relaxed text-white/75">{body}</span>
                  </span>
                </li>
              ))}
            </ul>
          </aside>

          {/* Sign-in */}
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
                mood="idle"
                size="sm"
              />
            </div>

            <p className="text-center text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-700 md:text-left">
              Dazzle Divas
            </p>
            <h1 className="mt-1 text-center text-2xl font-bold leading-tight text-slate-900 sm:text-[28px] md:mt-1.5 md:text-left">
              Welcome back<span className="text-brand-gradient">.</span>
            </h1>
            <p className="mt-1 text-center text-xs font-medium text-slate-600 sm:text-sm md:mt-1.5 md:text-left">
              Staff sign-in for cleaners, inspectors, and admins.
            </p>

            <form className="mt-4 space-y-3.5 sm:mt-6 sm:space-y-4" onSubmit={onSubmit}>
              <div>
                <label className="mb-1 block text-sm font-bold text-slate-700 sm:mb-1.5" htmlFor="login-email">
                  Email
                </label>
                <div className="group relative">
                  <Mail
                    aria-hidden
                    className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-brand-600"
                  />
                  <input
                    autoComplete="email"
                    autoFocus
                    className="input min-h-[48px] min-w-0 max-w-full pl-11"
                    id="login-email"
                    inputMode="email"
                    name="email"
                    placeholder="you@dazzledivas.com"
                    required
                    type="email"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-bold text-slate-700 sm:mb-1.5" htmlFor="login-password">
                  Password
                </label>
                <div className="group relative">
                  <Lock
                    aria-hidden
                    className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-brand-600"
                  />
                  <input
                    aria-describedby={capsLockOn ? "login-capslock" : undefined}
                    autoComplete="current-password"
                    className="input min-h-[48px] min-w-0 max-w-full pl-11 pr-12"
                    id="login-password"
                    minLength={8}
                    name="password"
                    onBlur={() => setCapsLockOn(false)}
                    onKeyDown={trackCapsLock}
                    onKeyUp={trackCapsLock}
                    placeholder="••••••••"
                    required
                    type={showPassword ? "text" : "password"}
                  />
                  <button
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="focus-ring absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-brand-50 hover:text-brand-700"
                    onClick={() => setShowPassword(!showPassword)}
                    type="button"
                  >
                    {showPassword ? <EyeOff aria-hidden className="h-5 w-5" /> : <Eye aria-hidden className="h-5 w-5" />}
                  </button>
                </div>
                {capsLockOn ? (
                  <p className="animate-fade-in mt-1.5 text-xs font-semibold text-amber-700" id="login-capslock" role="status">
                    Caps Lock is on.
                  </p>
                ) : null}
              </div>

              <button
                className="field-button primary group flex min-h-[48px] w-full items-center justify-center gap-2 text-[15px] sm:min-h-[50px]"
                disabled={pending}
                type="submit"
              >
                {pending ? (
                  <>
                    <Loader2 aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
                    Please wait...
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight
                      aria-hidden
                      className="h-4 w-4 transition-transform duration-300 ease-spring group-hover:translate-x-0.5"
                    />
                  </>
                )}
              </button>
            </form>

            <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-2.5 text-xs leading-relaxed text-slate-600 sm:mt-6 sm:p-3">
              <ShieldCheck aria-hidden className="mt-px h-4 w-4 shrink-0 text-brand-600" />
              <p className="min-w-0">Accounts are provisioned by admin. Open self-signup is disabled for production use.</p>
            </div>
          </div>
        </div>

        <p className="mt-3.5 text-center text-xs font-medium text-slate-500 sm:mt-5">
          Trouble signing in? Ask your Dazzle Divas admin to reset your access.
        </p>
      </div>
    </div>
  );
}
