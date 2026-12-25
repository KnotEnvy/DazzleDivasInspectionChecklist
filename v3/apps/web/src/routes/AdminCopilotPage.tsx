import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getDazzleTool } from "@dazzle/shared";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  ArrowUp,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  ClipboardCheck,
  KeyRound,
  LayoutDashboard,
  Loader2,
  MailSearch,
  MessageSquarePlus,
  PlugZap,
  ShieldCheck,
  Sparkles,
  Trash2,
  UsersRound,
  Wrench,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import { useEdition } from "@/editions/EditionContext";

type Provider = "anthropic" | "openai";
type ToolTrace = { toolName: string; status: string; detail: string };

// Mirrors packages/backend/convex/schema.ts (opsAgent* tables); the web app types Convex's api as `any`.
interface ThreadDoc {
  _id: Id<"opsAgentThreads">;
  _creationTime: number;
  title: string;
  provider: Provider;
  model: string;
  createdAt: number;
  updatedAt: number;
}
interface MessageDoc {
  _id: Id<"opsAgentMessages">;
  threadId: Id<"opsAgentThreads">;
  role: "user" | "assistant";
  content: string;
  provider?: string;
  model?: string;
  toolCallsSummary?: ToolTrace[];
  createdAt: number;
}
interface PendingDoc {
  _id: Id<"opsAgentPendingActions">;
  threadId: Id<"opsAgentThreads">;
  messageId?: Id<"opsAgentMessages">;
  toolName: string;
  title: string;
  summary: string;
  status: "PENDING" | "EXECUTED" | "REJECTED" | "FAILED";
  resultSummary?: string;
  createdAt: number;
  resolvedAt?: number;
}
interface ProviderInfo {
  configured: boolean;
  defaultModel: string;
  models: string[];
}
type ProviderStatus = Record<Provider, ProviderInfo>;
interface ThreadPayload {
  thread: ThreadDoc;
  messages: MessageDoc[];
  pendingActions: PendingDoc[];
}
type SendResult =
  | { ok: false; configured: false; message: string }
  | { ok: boolean; configured: true; message: string };

const CUSTOM_MODEL = "__custom__";
const MODEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/;

const PROVIDERS: { id: Provider; label: string; short: string; envKey: string }[] = [
  { id: "anthropic", label: "Claude", short: "Anthropic", envKey: "ANTHROPIC_API_KEY" },
  { id: "openai", label: "OpenAI", short: "Codex", envKey: "OPENAI_API_KEY" },
];

const STARTERS: { icon: LucideIcon; label: string; prompt: string }[] = [
  {
    icon: LayoutDashboard,
    label: "Today's overview",
    prompt: "Give me today's operations overview, B2B turnovers, and Victoria queue",
  },
  {
    icon: MailSearch,
    label: "Sync both inboxes",
    prompt: "Sync Gmail & Business Private Email and summarize what needs my decision",
  },
  {
    icon: UsersRound,
    label: "Who's free tomorrow",
    prompt: "Who is available for a B2B cleaning turnover tomorrow from 10 AM to 2 PM?",
  },
  {
    icon: ClipboardCheck,
    label: "Flagged checklists",
    prompt: "Summarize completed checklists with flagged issues or missing items",
  },
];

function errorText(error: unknown, fallback: string) {
  if (error instanceof ConvexError) return typeof error.data === "string" ? error.data : fallback;
  if (error instanceof Error) {
    const match = /Uncaught (?:ConvexError|Error): ([^\n]+)/.exec(error.message);
    return match?.[1] ?? fallback;
  }
  return fallback;
}

function validModelId(provider: Provider, model: string) {
  return model.length <= 120 && MODEL_PATTERN.test(model) && (provider === "openai" || /^claude-[a-z0-9]/.test(model));
}

function toolLabel(name: string) {
  return getDazzleTool(name)?.title ?? name.replace(/^dazzle_/, "").replace(/_/g, " ");
}

function relativeTime(ms: number) {
  const diff = Date.now() - ms;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function clockTime(ms: number) {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/* ───────────────────────────── Provider bar ───────────────────────────── */

function useProviderStatus(): ProviderStatus | undefined {
  return useQuery(api.opsCopilotQueries.providerStatus, {});
}

interface ProviderBarProps {
  status: ProviderStatus | undefined;
  provider: Provider;
  model: string;
  customModel: string;
  onProvider: (next: Provider) => void;
  onModel: (next: string) => void;
  onCustomModel: (next: string) => void;
}

function ProviderBar({ status, provider, model, customModel, onProvider, onModel, onCustomModel }: ProviderBarProps) {
  const current = status?.[provider];
  const meta = PROVIDERS.find((item) => item.id === provider)!;
  const models = current?.models ?? [];
  const customInvalid = model === CUSTOM_MODEL && customModel.trim() !== "" && !validModelId(provider, customModel.trim());

  return (
    <section aria-label="AI provider and model" className="min-w-0 rounded-[22px] border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div aria-label="AI provider" className="grid w-full min-w-0 grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1 sm:max-w-sm" role="radiogroup">
          {PROVIDERS.map((item) => {
            const active = item.id === provider;
            const ready = status?.[item.id].configured;
            return (
              <button
                aria-checked={active}
                className={`focus-ring press-tactile flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-extrabold transition-colors ${
                  active ? "bg-white text-slate-950 shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:text-slate-900"
                }`}
                key={item.id}
                onClick={() => onProvider(item.id)}
                role="radio"
                type="button"
              >
                <span
                  aria-hidden
                  className={`size-2 shrink-0 rounded-full ${ready === undefined ? "bg-slate-300" : ready ? "bg-emerald-500" : "bg-amber-400"}`}
                />
                <span className="truncate">{item.label}</span>
                <span className="hidden truncate text-[11px] font-bold text-slate-500 min-[340px]:inline">{item.short}</span>
              </button>
            );
          })}
        </div>
        <div className="flex min-w-0 sm:justify-end">
          <StatusPill configured={current?.configured} envKey={meta.envKey} />
        </div>
      </div>

      <div className="mt-2.5 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <label className="min-w-0">
          <span className="mb-1 block text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-500">Model</span>
          <span className="relative block">
            <select
              className="focus-ring min-h-[44px] w-full min-w-0 max-w-full appearance-none truncate rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-9 text-base font-semibold text-slate-900 sm:text-sm"
              disabled={!status}
              onChange={(event) => onModel(event.target.value)}
              value={model}
            >
              {models.map((item) => (
                <option key={item} value={item}>
                  {item}
                  {item === current?.defaultModel ? " (default)" : ""}
                </option>
              ))}
              <option value={CUSTOM_MODEL}>Custom model ID…</option>
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          </span>
        </label>
        {model === CUSTOM_MODEL ? (
          <label className="min-w-0">
            <span className="mb-1 block text-[11px] font-extrabold uppercase tracking-[0.14em] text-slate-500">Custom model ID</span>
            <input
              aria-invalid={customInvalid}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              className={`focus-ring min-h-[44px] w-full min-w-0 max-w-full rounded-xl border bg-white px-3 text-base font-semibold text-slate-900 sm:text-sm ${
                customInvalid ? "border-rose-300" : "border-slate-200"
              }`}
              onChange={(event) => onCustomModel(event.target.value)}
              placeholder={provider === "anthropic" ? "claude-…" : "gpt-…"}
              spellCheck={false}
              value={customModel}
            />
            {customInvalid ? (
              <span className="mt-1 block text-xs font-semibold text-rose-700">
                {provider === "anthropic" ? "Claude model IDs start with claude-" : "Use letters, numbers, dots, dashes, or colons"}
              </span>
            ) : null}
          </label>
        ) : (
          <p className="flex min-h-[44px] min-w-0 items-center gap-2 self-end rounded-xl bg-slate-50 px-3 text-xs font-semibold text-slate-600">
            <ShieldCheck aria-hidden className="size-4 shrink-0 text-emerald-600" />
            <span className="min-w-0">Read tools run instantly. Changes wait for your approval.</span>
          </p>
        )}
      </div>
    </section>
  );
}

function StatusPill({ configured, envKey }: { configured: boolean | undefined; envKey: string }) {
  if (configured === undefined) {
    return <span className="pill-badge neutral min-h-[28px] shrink-0"><Loader2 aria-hidden className="size-3 animate-spin" />Checking</span>;
  }
  return configured ? (
    <span className="pill-badge success min-h-[28px] shrink-0"><CheckCircle2 aria-hidden className="size-3.5" />Ready</span>
  ) : (
    <span className="pill-badge warn min-h-[28px] max-w-full shrink-0 truncate"><KeyRound aria-hidden className="size-3.5 shrink-0" /><span className="truncate">Needs {envKey}</span></span>
  );
}

function SetupHint({ envKey, label }: { envKey: string; label: string }) {
  return (
    <section aria-label="Copilot setup" className="min-w-0 rounded-[22px] border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-white p-3.5 sm:p-4">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <KeyRound aria-hidden className="size-4" />
        </span>
        <div className="min-w-0 text-sm text-slate-700">
          <p className="font-extrabold text-slate-900">Connect {label} to go live</p>
          <p className="mt-1 break-words">
            Set <code className="rounded bg-amber-100 px-1 py-0.5 text-[13px] font-bold text-amber-900">{envKey}</code> on the Convex
            deployment, then refresh. You can pick starters and draft messages now.
          </p>
          <p className="mt-2 flex items-start gap-1.5 break-words text-xs font-semibold text-slate-600">
            <PlugZap aria-hidden className="mt-0.5 size-3.5 shrink-0 text-cyan-700" />
            <span className="min-w-0">
              The same 15-tool <code className="font-bold text-slate-800">@dazzle/mcp</code> server also works directly in T3 Code across
              Codex, Claude Code, and Antigravity.
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────────── Threads ───────────────────────────── */

interface ThreadListProps {
  threads: ThreadDoc[] | undefined;
  activeId: Id<"opsAgentThreads"> | null;
  onSelect: (thread: ThreadDoc) => void;
  onNew: () => void;
  onDelete: (thread: ThreadDoc) => void;
  variant: "rail" | "list";
}

function ThreadList({ threads, activeId, onSelect, onNew, onDelete, variant }: ThreadListProps) {
  const newButton = (
    <button
      className={`focus-ring press-tactile inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-dashed border-brand-300 bg-brand-50/70 px-4 text-xs font-extrabold text-brand-800 hover:bg-brand-50 ${
        variant === "list" ? "w-full" : ""
      }`}
      onClick={onNew}
      type="button"
    >
      <MessageSquarePlus aria-hidden className="size-4" />
      New thread
    </button>
  );

  if (variant === "rail") {
    return (
      <nav aria-label="Copilot threads" className="-mx-3 min-w-0 sm:mx-0">
        <ul className="scrollbar-none flex min-w-0 gap-2 overflow-x-auto px-3 pb-1 sm:px-0">
          <li className="shrink-0">{newButton}</li>
          {threads === undefined ? (
            <li className="skeleton h-11 w-40 shrink-0 rounded-full" />
          ) : (
            threads.map((thread) => {
              const active = thread._id === activeId;
              return (
                <li className="shrink-0" key={thread._id}>
                  <button
                    aria-current={active ? "true" : undefined}
                    className={`focus-ring press-tactile inline-flex min-h-[44px] max-w-[15rem] items-center gap-2 rounded-full border px-3.5 text-xs font-bold transition-colors ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-brand-200"
                    }`}
                    onClick={() => onSelect(thread)}
                    type="button"
                  >
                    <Bot aria-hidden className={`size-3.5 shrink-0 ${active ? "text-accent-200" : "text-brand-600"}`} />
                    <span className="truncate">{thread.title}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </nav>
    );
  }

  return (
    <nav aria-label="Copilot threads" className="min-w-0 space-y-2">
      {newButton}
      {threads === undefined ? (
        <div className="space-y-2">
          <div className="skeleton h-16 rounded-2xl" />
          <div className="skeleton h-16 rounded-2xl" />
        </div>
      ) : threads.length === 0 ? (
        <p className="rounded-2xl bg-slate-50 px-3 py-4 text-center text-xs font-semibold text-slate-500">
          No threads yet. Ask anything to start one.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {threads.map((thread) => {
            const active = thread._id === activeId;
            return (
              <li className="group relative" key={thread._id}>
                <button
                  aria-current={active ? "true" : undefined}
                  className={`focus-ring flex min-h-[56px] w-full min-w-0 flex-col items-start justify-center rounded-2xl border py-2 pl-3 pr-12 text-left transition-colors ${
                    active ? "border-brand-300 bg-brand-50" : "border-transparent bg-white hover:border-slate-200 hover:bg-slate-50"
                  }`}
                  onClick={() => onSelect(thread)}
                  type="button"
                >
                  <span className="line-clamp-2 w-full break-words text-sm font-bold text-slate-900">{thread.title}</span>
                  <span className="mt-0.5 text-[11px] font-semibold text-slate-500">
                    {thread.provider === "anthropic" ? "Claude" : "OpenAI"} · {relativeTime(thread.updatedAt)}
                  </span>
                </button>
                <button
                  aria-label={`Delete thread ${thread.title}`}
                  className="focus-ring absolute right-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                  onClick={() => onDelete(thread)}
                  type="button"
                >
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

/* ───────────────────────────── Messages ───────────────────────────── */

const TRACE_TONE: Record<string, { cls: string; Icon: LucideIcon; label: string }> = {
  ok: { cls: "border-emerald-200 bg-emerald-50 text-emerald-800", Icon: Check, label: "Done" },
  proposed: { cls: "border-amber-200 bg-amber-50 text-amber-800", Icon: CircleDashed, label: "Needs approval" },
  error: { cls: "border-rose-200 bg-rose-50 text-rose-800", Icon: XCircle, label: "Error" },
};

function ToolTracePills({ traces }: { traces: ToolTrace[] }) {
  if (!traces.length) return null;
  return (
    <div className="mt-2.5 min-w-0">
      <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-500">
        <Wrench aria-hidden className="size-3" />
        {traces.length} tool {traces.length === 1 ? "call" : "calls"}
      </p>
      <ul className="flex min-w-0 flex-wrap gap-1.5">
        {traces.map((trace, index) => {
          const tone = TRACE_TONE[trace.status] ?? TRACE_TONE.ok!;
          return (
            <li className="min-w-0 max-w-full" key={`${trace.toolName}-${index}`}>
              <details className={`group min-w-0 rounded-xl border text-xs ${tone.cls}`}>
                <summary className="flex min-h-[32px] cursor-pointer list-none items-center gap-1.5 px-2.5 font-bold [&::-webkit-details-marker]:hidden">
                  <tone.Icon aria-hidden className="size-3.5 shrink-0" />
                  <span className="truncate">{toolLabel(trace.toolName)}</span>
                  <span className="sr-only">: {tone.label}</span>
                  <ChevronDown aria-hidden className="size-3 shrink-0 opacity-60 transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-current/15 px-2.5 py-2 font-semibold">
                  <code className="block break-all text-[11px] opacity-80">{trace.toolName}</code>
                  <p className="mt-1 break-words">{trace.detail}</p>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const ACTION_TONE: Record<PendingDoc["status"], { badge: string; frame: string; label: string; Icon: LucideIcon }> = {
  PENDING: { badge: "warn", frame: "border-amber-300 bg-gradient-to-br from-amber-50 via-white to-white shadow-[0_14px_30px_-22px_rgba(180,83,9,0.6)]", label: "Awaiting your approval", Icon: CircleDashed },
  EXECUTED: { badge: "success", frame: "border-emerald-200 bg-emerald-50/60", label: "Applied", Icon: CheckCircle2 },
  REJECTED: { badge: "neutral", frame: "border-slate-200 bg-slate-50", label: "Dismissed", Icon: X },
  FAILED: { badge: "danger", frame: "border-rose-200 bg-rose-50/70", label: "Failed", Icon: AlertTriangle },
};

function ActionCard({
  action,
  busy,
  onApprove,
  onDismiss,
}: {
  action: PendingDoc;
  busy: "approve" | "dismiss" | null;
  onApprove: () => void;
  onDismiss: () => void;
}) {
  const tone = ACTION_TONE[action.status];
  const pending = action.status === "PENDING";
  return (
    <article
      aria-label={`Proposed action: ${action.title}`}
      className={`min-w-0 rounded-[20px] border p-3.5 sm:p-4 ${tone.frame}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className={`pill-badge ${tone.badge}`}>
          <tone.Icon aria-hidden className="size-3.5" />
          {tone.label}
        </span>
        <code className="min-w-0 truncate text-[11px] font-bold text-slate-500">{action.toolName}</code>
      </div>
      <h3 className="mt-2 break-words font-display text-base font-extrabold text-slate-900">{action.title}</h3>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{action.summary}</p>
      {pending ? (
        <>
          <p className="mt-2.5 flex items-start gap-1.5 text-xs font-semibold text-amber-900">
            <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0">Nothing changes in jobs or work orders until you approve this.</span>
          </p>
          <div className="mt-3 grid grid-cols-1 gap-2 min-[360px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <button
              className="focus-ring press-tactile inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60"
              disabled={busy !== null}
              onClick={onApprove}
              type="button"
            >
              {busy === "approve" ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Check aria-hidden className="size-4" strokeWidth={3} />}
              Approve &amp; Apply
            </button>
            <button
              className="focus-ring press-tactile inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              disabled={busy !== null}
              onClick={onDismiss}
              type="button"
            >
              {busy === "dismiss" ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <X aria-hidden className="size-4" />}
              Dismiss
            </button>
          </div>
        </>
      ) : (
        <p className="mt-2 break-words text-xs font-semibold text-slate-600">
          {action.resultSummary ?? tone.label}
          {action.resolvedAt ? ` · ${clockTime(action.resolvedAt)}` : ""}
        </p>
      )}
    </article>
  );
}

function MessageBubble({ message }: { message: Pick<MessageDoc, "role" | "content" | "createdAt"> & Partial<MessageDoc> }) {
  if (message.role === "user") {
    return (
      <li className="flex min-w-0 justify-end">
        <div className="min-w-0 max-w-[88%] rounded-[20px] rounded-br-md bg-slate-900 px-3.5 py-2.5 text-white shadow-sm sm:max-w-[75%]">
          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{message.content}</p>
          <p className="mt-1 text-right text-[10px] font-semibold text-slate-400">{clockTime(message.createdAt)}</p>
        </div>
      </li>
    );
  }
  return (
    <li className="flex min-w-0 items-start gap-2">
      <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 text-white shadow-sm">
        <Sparkles className="size-4" />
      </span>
      <div className="min-w-0 flex-1 rounded-[20px] rounded-tl-md border border-slate-200 bg-white px-3.5 py-3 shadow-sm">
        <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-slate-800">{message.content}</p>
        <ToolTracePills traces={message.toolCallsSummary ?? []} />
        <p className="mt-2 text-[10px] font-semibold text-slate-400">
          {message.provider === "openai" ? "OpenAI" : "Claude"}
          {message.model ? ` · ${message.model}` : ""} · {clockTime(message.createdAt)}
        </p>
      </div>
    </li>
  );
}

function WorkingBubble({ providerLabel }: { providerLabel: string }) {
  return (
    <li aria-live="polite" className="flex min-w-0 items-start gap-2" role="status">
      <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 text-white">
        <Loader2 className="size-4 animate-spin" />
      </span>
      <div className="min-w-0 flex-1 rounded-[20px] rounded-tl-md border border-dashed border-brand-200 bg-brand-50/50 px-3.5 py-3">
        <p className="text-sm font-bold text-brand-800">{providerLabel} is checking Dazzle tools…</p>
        <div className="mt-2 space-y-1.5">
          <div className="skeleton h-2.5 w-4/5 rounded-full" />
          <div className="skeleton h-2.5 w-3/5 rounded-full" />
        </div>
      </div>
    </li>
  );
}

/* ───────────────────────────── Page ───────────────────────────── */

export function AdminCopilotPage() {
  const { edition } = useEdition();
  const isBento = edition === "edition-2";
  const status = useProviderStatus();
  const threads: ThreadDoc[] | undefined = useQuery(api.opsCopilotQueries.listThreads, {});
  const [activeId, setActiveId] = useState<Id<"opsAgentThreads"> | null>(null);
  const threadData: ThreadPayload | undefined = useQuery(
    api.opsCopilotQueries.getThread,
    activeId ? { threadId: activeId } : "skip"
  );
  const createThread = useMutation(api.opsCopilotQueries.createThread);
  const deleteThread = useMutation(api.opsCopilotQueries.deleteThread);
  const confirmAction = useMutation(api.opsCopilotQueries.confirmPendingAction);
  const rejectAction = useMutation(api.opsCopilotQueries.rejectPendingAction);
  const sendMessage = useAction(api.opsCopilot.sendMessage);

  const [provider, setProvider] = useState<Provider>("anthropic");
  const [model, setModel] = useState<string>("");
  const [customModel, setCustomModel] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState<{ threadId: Id<"opsAgentThreads"> | null; content: string; startedAt: number } | null>(null);
  const [actionBusy, setActionBusy] = useState<Record<string, "approve" | "dismiss">>({});
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const streamEndRef = useRef<HTMLDivElement>(null);

  // Default the model to the provider's configured default once status loads or the provider changes.
  useEffect(() => {
    if (!status) return;
    setModel((current) => {
      const available = status[provider].models;
      if (current === CUSTOM_MODEL || available.includes(current)) return current;
      return status[provider].defaultModel;
    });
  }, [status, provider]);

  // A deleted or missing thread falls back to the composer.
  useEffect(() => {
    if (activeId && threads && !threads.some((thread) => thread._id === activeId)) setActiveId(null);
  }, [activeId, threads]);

  const messages = threadData?.messages;
  const pendingActions = threadData?.pendingActions;
  // Follow the conversation as it grows, but never yank the page on first load or thread switch.
  const streamSize = (messages?.length ?? 0) + (pendingActions?.length ?? 0) + (sending ? 1 : 0);
  const lastStream = useRef<{ id: string | null; size: number }>({ id: null, size: 0 });
  useEffect(() => {
    const prev = lastStream.current;
    lastStream.current = { id: activeId, size: streamSize };
    if (prev.id === activeId && streamSize > prev.size) {
      streamEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [activeId, streamSize]);

  const providerMeta = PROVIDERS.find((item) => item.id === provider)!;
  const configured = status?.[provider].configured;
  const effectiveModel = model === CUSTOM_MODEL ? customModel.trim() : model;
  const modelOk = Boolean(effectiveModel) && validModelId(provider, effectiveModel);
  const canSend = Boolean(configured) && modelOk && draft.trim().length > 0 && draft.length <= 8000 && !sending;

  const actionsByMessage = useMemo(() => {
    const grouped = new Map<string, PendingDoc[]>();
    const loose: PendingDoc[] = [];
    const ids = new Set((messages ?? []).map((message) => message._id as string));
    for (const action of pendingActions ?? []) {
      if (action.messageId && ids.has(action.messageId)) {
        grouped.set(action.messageId, [...(grouped.get(action.messageId) ?? []), action]);
      } else loose.push(action);
    }
    return { grouped, loose };
  }, [messages, pendingActions]);
  const openApprovals = (pendingActions ?? []).filter((action) => action.status === "PENDING").length;

  function selectThread(thread: ThreadDoc) {
    setActiveId(thread._id);
    setProvider(thread.provider);
    const known = status?.[thread.provider].models.includes(thread.model);
    if (known || !status) setModel(thread.model);
    else {
      setModel(CUSTOM_MODEL);
      setCustomModel(thread.model);
    }
  }

  function startNewThread() {
    setActiveId(null);
    setDraft("");
    textareaRef.current?.focus();
  }

  async function removeThread(thread: ThreadDoc) {
    if (!window.confirm(`Delete "${thread.title}"? Its messages and unresolved proposals will be removed.`)) return;
    try {
      await deleteThread({ threadId: thread._id });
      if (thread._id === activeId) setActiveId(null);
      toast.success("Thread deleted");
    } catch (error) {
      toast.error(errorText(error, "Could not delete thread"));
    }
  }

  async function submit(content: string) {
    const text = content.trim();
    if (!text || sending) return;
    if (!configured) {
      toast.error(`Set ${providerMeta.envKey} on Convex to send live messages.`);
      return;
    }
    if (!modelOk) {
      toast.error("Choose a valid model first.");
      return;
    }
    const startedAt = Date.now();
    setSending({ threadId: activeId, content: text, startedAt });
    setDraft("");
    try {
      let threadId = activeId;
      if (!threadId) {
        threadId = (await createThread({ provider, model: effectiveModel, title: text.slice(0, 80) })) as Id<"opsAgentThreads">;
        setActiveId(threadId);
        setSending({ threadId, content: text, startedAt });
      }
      const result: SendResult = await sendMessage({ threadId, content: text, provider, model: effectiveModel });
      if (!result.configured) {
        setDraft(text);
        toast.error(result.message);
      } else if (!result.ok) {
        toast.error("The copilot finished with an error. Check the reply for details.");
      }
    } catch (error) {
      setDraft(text);
      toast.error(errorText(error, "The copilot could not answer right now"));
    } finally {
      setSending(null);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void submit(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const coarse = window.matchMedia?.("(pointer: coarse)").matches;
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && (!coarse || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit(draft);
    }
  }

  function runStarter(prompt: string) {
    if (configured && modelOk && !sending) void submit(prompt);
    else {
      setDraft(prompt);
      textareaRef.current?.focus();
    }
  }

  function clearBusy(id: string) {
    setActionBusy((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function approve(action: PendingDoc) {
    setActionBusy((prev) => ({ ...prev, [action._id]: "approve" }));
    try {
      const result: { ok: boolean; status: "EXECUTED" | "FAILED"; resultSummary: string } = await confirmAction({
        pendingActionId: action._id,
      });
      if (result.ok) toast.success(result.resultSummary);
      else toast.error(result.resultSummary);
    } catch (error) {
      toast.error(errorText(error, "Could not apply this action"));
    } finally {
      clearBusy(action._id);
    }
  }

  async function dismiss(action: PendingDoc) {
    setActionBusy((prev) => ({ ...prev, [action._id]: "dismiss" }));
    try {
      await rejectAction({ pendingActionId: action._id });
      toast("Proposal dismissed. Nothing was changed.");
    } catch (error) {
      toast.error(errorText(error, "Could not dismiss this action"));
    } finally {
      clearBusy(action._id);
    }
  }

  const renderActions = (list: PendingDoc[] | undefined) =>
    list?.map((action) => (
      <li className="min-w-0 pl-0 sm:pl-10" key={action._id}>
        <ActionCard
          action={action}
          busy={actionBusy[action._id] ?? null}
          onApprove={() => void approve(action)}
          onDismiss={() => void dismiss(action)}
        />
      </li>
    ));

  const activeThread = threads?.find((thread) => thread._id === activeId);
  const showOptimistic = sending && sending.threadId === activeId;
  const threadLoading = activeId !== null && threadData === undefined;
  const emptyStream = !showOptimistic && (!activeId || messages?.length === 0);

  const threadProps = { threads, activeId, onSelect: selectThread, onNew: startNewThread, onDelete: (thread: ThreadDoc) => void removeThread(thread) };

  const studio = (
    <div className="flex min-w-0 flex-col gap-3">
      <ProviderBar
        customModel={customModel}
        model={model}
        onCustomModel={setCustomModel}
        onModel={setModel}
        onProvider={setProvider}
        provider={provider}
        status={status}
      />
      {configured === false ? (
        <div className={isBento ? "lg:hidden" : undefined}>
          <SetupHint envKey={providerMeta.envKey} label={providerMeta.label} />
        </div>
      ) : null}

      <section
        aria-label={activeThread ? `Conversation: ${activeThread.title}` : "New conversation"}
        className="min-w-0 rounded-[24px] border border-slate-200 bg-gradient-to-b from-white to-slate-50/80 p-3 sm:p-4"
      >
        <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
          <h2 className="min-w-0 truncate font-display text-base font-extrabold text-slate-900">
            {activeThread?.title ?? "New operations thread"}
          </h2>
          {openApprovals > 0 ? (
            <span className="pill-badge warn shrink-0">{openApprovals} to approve</span>
          ) : activeThread ? (
            <span className="shrink-0 text-[11px] font-semibold text-slate-500">{relativeTime(activeThread.updatedAt)}</span>
          ) : null}
        </div>

        {threadLoading ? (
          <div className="space-y-3" role="status">
            <span className="sr-only">Loading conversation</span>
            <div className="skeleton ml-auto h-12 w-3/4 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
          </div>
        ) : emptyStream ? (
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200/70">
              <DazzleButterfly interactive label="Copilot butterfly" mood="guiding" size="sm" />
              <p className="min-w-0 text-sm font-semibold text-slate-700">
                Ask about today&apos;s dispatch, inboxes, staff availability, or checklist quality. Tap a starter to begin.
              </p>
            </div>
            <ul aria-label="Starter prompts" className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
              {STARTERS.map(({ icon: Icon, label, prompt }) => (
                <li className="min-w-0" key={label}>
                  <button
                    className="focus-ring press-tactile group flex min-h-[44px] w-full min-w-0 items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-colors hover:border-brand-300 hover:bg-brand-50/40 disabled:opacity-60"
                    disabled={Boolean(sending)}
                    onClick={() => runStarter(prompt)}
                    type="button"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-accent-50 text-brand-700 ring-1 ring-brand-100">
                      <Icon aria-hidden className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-extrabold text-slate-900">{label}</span>
                      <span className="mt-0.5 block break-words text-xs font-medium leading-snug text-slate-600">{prompt}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {!threadLoading && (messages?.length || showOptimistic) ? (
          <ol aria-label="Messages" className="min-w-0 space-y-3">
            {messages?.map((message) => (
              <MessageGroup key={message._id} message={message}>
                {renderActions(actionsByMessage.grouped.get(message._id))}
              </MessageGroup>
            ))}
            {renderActions(actionsByMessage.loose)}
            {showOptimistic && !messages?.some((message) => message.role === "user" && message.createdAt >= sending.startedAt - 5_000) ? (
              <MessageBubble message={{ role: "user", content: sending.content, createdAt: sending.startedAt }} />
            ) : null}
            {showOptimistic ? <WorkingBubble providerLabel={providerMeta.label} /> : null}
          </ol>
        ) : null}
        <div ref={streamEndRef} />
      </section>

      <form
        aria-label="Message the copilot"
        className="sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 min-w-0 rounded-[22px] border border-slate-200 bg-white/95 p-2 shadow-[0_18px_40px_-20px_rgba(15,23,42,0.45)] backdrop-blur md:bottom-4"
        onSubmit={onSubmit}
      >
        <label className="sr-only" htmlFor="copilot-composer">
          Message the operations copilot
        </label>
        <div className="flex min-w-0 items-end gap-2">
          <textarea
            className="max-h-40 min-h-[44px] w-full min-w-0 flex-1 resize-none rounded-2xl border-0 bg-slate-50 px-3 py-2.5 text-base leading-snug text-slate-900 outline-none placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-brand-200"
            id="copilot-composer"
            maxLength={8000}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={configured === false ? "Draft a request…" : "Ask the copilot…"}
            ref={textareaRef}
            rows={draft.split("\n").length > 2 ? 4 : 1}
            value={draft}
          />
          <button
            aria-label={sending ? "Sending" : "Send message"}
            className="focus-ring press-tactile flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 text-white shadow-sm disabled:from-slate-300 disabled:to-slate-300"
            disabled={!canSend}
            type="submit"
          >
            {sending ? <Loader2 aria-hidden className="size-5 animate-spin" /> : <ArrowUp aria-hidden className="size-5" strokeWidth={2.5} />}
          </button>
        </div>
        <p className="mt-1 flex min-w-0 items-center gap-1.5 px-1 text-[11px] font-semibold text-slate-500">
          <ShieldCheck aria-hidden className="size-3.5 shrink-0 text-emerald-600" />
          <span className="truncate">
            {providerMeta.label} · {effectiveModel || "choose a model"} · changes need your approval
          </span>
        </p>
      </form>
    </div>
  );

  return (
    <div className={`mx-auto min-w-0 space-y-3 sm:space-y-4 ${isBento ? "max-w-7xl" : "max-w-2xl"}`}>
      <header
        className={`relative isolate min-w-0 overflow-hidden rounded-[26px] p-4 sm:p-5 ${
          isBento
            ? "bg-slate-950 bg-[radial-gradient(ellipse_at_100%_0%,#155e75_0%,transparent_60%),radial-gradient(ellipse_at_0%_100%,#831843_0%,transparent_62%)] text-white shadow-lg"
            : "bg-[linear-gradient(135deg,#fdf2f8_0%,#ffffff_50%,#ecfeff_100%)] text-slate-900 shadow-lift ring-1 ring-brand-100"
        }`}
      >
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`text-[11px] font-extrabold uppercase tracking-[0.2em] ${isBento ? "text-accent-100" : "text-brand-700"}`}>
              Admin · Human-in-the-loop
            </p>
            <h1 className="mt-1 break-words font-display text-2xl font-extrabold leading-tight sm:text-3xl">AI Operations Copilot</h1>
            <p className={`mt-1 text-sm font-semibold ${isBento ? "text-slate-200" : "text-slate-600"}`}>
              Reads live dispatch, inboxes, and checklists. Proposes changes you approve with one tap.
            </p>
          </div>
          <DazzleButterfly interactive label="Copilot butterfly mascot" mood="guiding" size="md" />
        </div>
        <div className="mt-3 flex min-w-0 flex-wrap gap-1.5">
          {[
            { Icon: CalendarClock, text: "Dispatch & Victoria queue" },
            { Icon: MailSearch, text: "Gmail + Private Email" },
            { Icon: ShieldCheck, text: "Approve before apply" },
          ].map(({ Icon, text }) => (
            <span
              className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold ${
                isBento ? "bg-white/10 text-white ring-1 ring-white/20" : "bg-white text-slate-700 ring-1 ring-slate-200"
              }`}
              key={text}
            >
              <Icon aria-hidden className="size-3.5 shrink-0" />
              {text}
            </span>
          ))}
        </div>
      </header>

      {isBento ? (
        <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-4">
          <aside className="hidden min-w-0 lg:block">
            <div className="sticky top-4 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[22px] border border-slate-200 bg-white p-3 shadow-sm">
              <p className="mb-2 px-1 text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-500">Threads</p>
              <ThreadList {...threadProps} variant="list" />
            </div>
            {configured === false ? (
              <div className="mt-3">
                <SetupHint envKey={providerMeta.envKey} label={providerMeta.label} />
              </div>
            ) : null}
          </aside>
          <div className="min-w-0 space-y-3">
            <div className="lg:hidden">
              <ThreadList {...threadProps} variant="rail" />
            </div>
            {studio}
          </div>
        </div>
      ) : (
        <div className="min-w-0 space-y-3">
          <ThreadList {...threadProps} variant="rail" />
          {studio}
        </div>
      )}

      <p className="px-1 text-center text-xs font-semibold text-slate-500">
        Prefer working from your editor? The <code className="font-bold">@dazzle/mcp</code> server exposes the same tools in T3 Code.{" "}
        <Link className="inline-flex min-h-[44px] items-center font-bold text-brand-700 underline-offset-2 hover:underline" to="/admin">
          Back to Admin
        </Link>
      </p>
    </div>
  );
}

function MessageGroup({ message, children }: { message: MessageDoc; children?: React.ReactNode }) {
  return (
    <>
      <MessageBubble message={message} />
      {children}
    </>
  );
}
