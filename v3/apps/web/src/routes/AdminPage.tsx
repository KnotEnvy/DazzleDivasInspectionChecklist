import { type FormEvent, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import toast from "react-hot-toast";
import { AlertCircle, ArrowRight, CalendarClock, ChevronDown, Inbox, Mail, Search, Send, Sparkles, Trash2, UserPlus, Users } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { DazzleButterfly } from "@/components/DazzleButterfly";
import type { MailboxesStatus } from "@/components/WorkOrderDesk";
import { useEdition } from "@/editions/EditionContext";

type AdminStats = {
  users: number;
  activeProperties: number;
  activeInspections: number;
  completedInspections: number;
};

type UserRole = "ADMIN" | "CLEANER" | "INSPECTOR";
const staffFilters = ["All", "Cleaners", "Inspectors", "Admins", "Invite Pending", "Inactive"] as const;
type StaffFilter = typeof staffFilters[number];
type PasswordSetupStatus = "SELF_SIGNUP" | "ADMIN_BOOTSTRAP" | "INVITED" | "PASSWORD_SET";

type AdminUser = {
  _id: Id<"users">;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt?: number;
  provisionedByAdmin?: boolean;
  passwordSetupStatus?: PasswordSetupStatus;
  inviteSentAt?: number;
  inviteDeliveryError?: string;
};

type StaffInviteResult = {
  userId: Id<"users">;
  email: string;
  role: UserRole;
  isActive: boolean;
  inviteSent: boolean;
  inviteSentAt?: number;
  inviteError?: string;
};

type WorkerPayProfile = {
  _id: Id<"workerPayProfiles">;
  userId: Id<"users">;
  role: "CLEANER" | "INSPECTOR";
  perRoomComboRate: number;
  unitBonus: number;
  effectiveStart: number;
};

function onboardingLabel(status?: PasswordSetupStatus) {
  switch (status) {
    case "INVITED":
      return "Invite Pending";
    case "PASSWORD_SET":
      return "Password Set";
    case "ADMIN_BOOTSTRAP":
      return "Bootstrap Password";
    case "SELF_SIGNUP":
      return "Self-Signup";
    default:
      return "Unknown";
  }
}

function onboardingTone(status?: PasswordSetupStatus) {
  switch (status) {
    case "INVITED":
      return "bg-amber-100 text-amber-800";
    case "PASSWORD_SET":
      return "bg-emerald-100 text-emerald-700";
    case "ADMIN_BOOTSTRAP":
      return "bg-brand-100 text-brand-700";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

export function AdminPage() {
  const { edition } = useEdition();
  const spatial = edition === "edition-2";
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StaffFilter>("All");
  const [celebration, setCelebration] = useState(0);
  const celebrate = () => setCelebration(count => count + 1);
  const stats = useQuery(api.admin.stats) as AdminStats | undefined;
  const users = useQuery(api.users.list) as AdminUser[] | undefined;
  const payProfiles = useQuery(api.finance.listWorkerPayProfiles) as WorkerPayProfile[] | undefined;
  const updateUser = useMutation(api.users.update);
  const deleteInactiveUser = useMutation(api.users.deleteInactive);
  const upsertWorkerPayProfile = useMutation(api.finance.upsertWorkerPayProfile);
  const createStaffAccount = useAction(api.users.createStaffAccount);
  const resendStaffInvite = useAction(api.users.resendStaffInvite);
  const sendScheduleBrief = useAction(api.users.sendStaffScheduleBrief);
  const [sendingBriefId, setSendingBriefId] = useState<Id<"users"> | null>(null);

  const [savingUserId, setSavingUserId] = useState<Id<"users"> | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);
  const [sendingInviteUserId, setSendingInviteUserId] = useState<Id<"users"> | null>(null);
  const [savingPayProfileUserId, setSavingPayProfileUserId] = useState<Id<"users"> | null>(null);
  const [deleteCandidateId, setDeleteCandidateId] = useState<Id<"users"> | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<Id<"users"> | null>(null);

  const sortedUsers = useMemo(() => {
    return (users ?? []).slice().sort((a, b) => a.email.localeCompare(b.email));
  }, [users]);

  const visibleUsers = sortedUsers.filter(user => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || `${user.name} ${user.email}`.toLowerCase().includes(query);
    return matchesSearch && (filter === "All" || (filter === "Cleaners" && user.role === "CLEANER") || (filter === "Inspectors" && user.role === "INSPECTOR") || (filter === "Admins" && user.role === "ADMIN") || (filter === "Invite Pending" && user.passwordSetupStatus === "INVITED") || (filter === "Inactive" && !user.isActive));
  });

  async function handleScheduleBrief(user: AdminUser) {
    setSendingBriefId(user._id);
    try {
      const result = await sendScheduleBrief({ userId: user._id });
      if (result.ok) {
        toast.success(result.message || `Schedule brief sent to ${user.email}`);
        celebrate();
      } else toast.error(result.message || "Schedule brief could not be sent");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send schedule brief");
    } finally { setSendingBriefId(null); }
  }

  const payProfileByUserRole = useMemo(() => {
    return new Map(
      (payProfiles ?? []).map((profile) => [`${profile.userId}:${profile.role}`, profile] as const)
    );
  }, [payProfiles]);

  async function handleUserUpdate(
    userId: Id<"users">,
    updates: Partial<Pick<AdminUser, "role" | "isActive">>,
    successMessage: string
  ) {
    const existing = sortedUsers.find((user) => user._id === userId);
    if (
      !existing ||
      ((updates.role === undefined || updates.role === existing.role) &&
        (updates.isActive === undefined || updates.isActive === existing.isActive))
    ) {
      return;
    }

    setSavingUserId(userId);

    try {
      await updateUser({ userId, ...updates });
      toast.success(successMessage);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update user");
    } finally {
      setSavingUserId(null);
    }
  }

  async function handleDeleteInactiveUser(user: AdminUser) {
    setDeletingUserId(user._id);
    try {
      await deleteInactiveUser({ userId: user._id });
      toast.success(`${user.name} was deleted`);
      setDeleteCandidateId(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete inactive user");
    } finally {
      setDeletingUserId(null);
    }
  }

  async function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingUser(true);

    const form = event.currentTarget;
    const formData = new FormData(form);

    try {
      const result = (await createStaffAccount({
        name: String(formData.get("name") ?? "").trim(),
        email: String(formData.get("email") ?? "").trim(),
        role: String(formData.get("role") ?? "CLEANER") as UserRole,
        isActive: String(formData.get("status") ?? "ACTIVE") === "ACTIVE",
      })) as StaffInviteResult;
      form.reset();
      celebrate();
      toast.success(
        result.inviteSent ? "Staff account created and invite sent" : "Staff account created"
      );
      if (result.inviteError) {
        toast.error(result.inviteError);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create user");
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleResendInvite(user: AdminUser) {
    setSendingInviteUserId(user._id);
    try {
      const result = (await resendStaffInvite({ userId: user._id })) as StaffInviteResult;
      if (result.inviteSent) {
        toast.success("Invite email sent");
      } else {
        toast.error(result.inviteError ?? "Failed to send invite email");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send invite email");
    } finally {
      setSendingInviteUserId(null);
    }
  }

  async function handleSavePayProfile(event: FormEvent<HTMLFormElement>, user: AdminUser) {
    event.preventDefault();

    if (user.role !== "CLEANER" && user.role !== "INSPECTOR") {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const perRoomComboRate = Number(String(formData.get("perRoomComboRate") ?? ""));
    const unitBonus = Number(String(formData.get("unitBonus") ?? ""));

    if (!Number.isFinite(perRoomComboRate) || perRoomComboRate <= 0) {
      toast.error("Per-room combo rate must be greater than 0");
      return;
    }

    if (!Number.isFinite(unitBonus) || unitBonus < 0) {
      toast.error("Unit bonus cannot be negative");
      return;
    }

    setSavingPayProfileUserId(user._id);
    try {
      await upsertWorkerPayProfile({
        userId: user._id,
        role: user.role,
        perRoomComboRate,
        unitBonus,
      });
      toast.success(`${user.role === "CLEANER" ? "Cleaner" : "Inspector"} pay profile saved`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save pay profile");
    } finally {
      setSavingPayProfileUserId(null);
    }
  }

  return (
    <div className="animate-fade-in space-y-5">
      <header className={spatial ? "space-y-4 rounded-3xl border border-cyan-200 bg-gradient-to-br from-cyan-50 via-white to-brand-50 p-4 shadow-sm sm:space-y-5 sm:p-6" : "space-y-4 rounded-2xl border border-brand-200 bg-white p-4 shadow-sm"}>
        <div className="flex items-start gap-3 sm:items-center sm:gap-4">
          <DazzleButterfly className="shrink-0" interactive size={spatial ? "lg" : "md"} celebrateKey={celebration} />
          <div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">Staff operations</p>
            <h1 className="break-words text-xl font-bold text-slate-900 sm:text-2xl">Team &amp; Communications Command Center</h1>
            <p className="mt-1 text-sm text-slate-600">Invite your team, manage pay profiles, and check email delivery.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <Card label="Total Staff" value={users?.length} />
          <Card label="Cleaners" value={users?.filter(user => user.role === "CLEANER").length} />
          <Card label="Inspectors" value={users?.filter(user => user.role === "INSPECTOR").length} />
          <Card label="Active Properties" value={stats?.activeProperties} />
        </div>
        <div className="flex flex-col gap-2.5 border-t border-slate-200 pt-4 lg:flex-row lg:flex-wrap lg:items-center">
          <label className="relative w-full min-w-0 lg:w-auto lg:min-w-[220px] lg:flex-1"><span className="sr-only">Search staff by name or email</span><Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"/><input type="search" value={search} onChange={event => setSearch(event.target.value)} className="input min-w-0 max-w-full !pl-9" placeholder="Search name or email" /></label>
          <div role="group" aria-label="Filter staff" className="-mx-1 flex items-center gap-1.5 overflow-x-auto whitespace-nowrap px-1 pb-1 scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0">{staffFilters.map(item => <button type="button" key={item} aria-pressed={filter === item} onClick={() => setFilter(item)} className={filter === item ? "min-h-[44px] shrink-0 rounded-full bg-brand-700 px-3.5 text-xs font-bold text-white" : "min-h-[44px] shrink-0 rounded-full border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700"}>{item}</button>)}</div>
          <a href="#team-roster" className="inline-flex min-h-[44px] shrink-0 items-center gap-1 self-start text-sm font-semibold text-brand-700 lg:self-auto">View team{users && ` (${visibleUsers.length})`} <ArrowRight aria-hidden className="h-4 w-4" /></a>
        </div>
      </header>

      <section className="rounded-2xl border border-border bg-white p-4">
        <div className="mb-3">
          <h2 className="text-lg font-bold">Operations Setup</h2>
          <p className="text-sm text-slate-600">
            Manage property records, recurring service plans, dispatch, the finance module, and the AI operations copilot.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <Link className="focus-ring press-tactile inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] border border-brand-200 bg-gradient-to-r from-brand-50 to-accent-50 px-4 py-2 text-center text-sm font-bold text-brand-800 shadow-sm transition-colors hover:border-brand-300" to="/admin/copilot"><Sparkles aria-hidden className="h-4 w-4 shrink-0" />Open AI Ops Copilot</Link>
          <Link className="field-button secondary inline-flex items-center justify-center px-4 py-2 text-center text-sm" to="/admin/inbox">Work Order Inbox</Link>
          <Link className="field-button secondary inline-flex items-center justify-center px-4 py-2 text-center text-sm" to="/admin/review-changes">Review Changes</Link>
          <Link className="field-button secondary inline-flex items-center justify-center px-4 py-2 text-center text-sm" to="/schedule">
            Open Dispatch Board
          </Link>
          <Link className="field-button secondary inline-flex items-center justify-center px-4 py-2 text-center text-sm" to="/admin/templates">
            Open Checklist Templates
          </Link>
          <Link className="field-button primary inline-flex items-center justify-center px-4 py-2 text-center text-sm" to="/admin/properties">
            Open Property Management
          </Link>
          <Link className="field-button secondary inline-flex items-center justify-center px-4 py-2 text-center text-sm" to="/finance">
            Open Finance Hub
          </Link>
        </div>
      </section>

      <details className="group rounded-2xl border border-brand-200 bg-gradient-to-r from-brand-50 to-white p-4 shadow-sm">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 font-bold text-brand-800"><span className="flex min-w-0 items-center gap-2"><UserPlus className="h-5 w-5 shrink-0" aria-hidden />Invite New Team Member</span><ChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden /></summary>
        <div className="mb-4">
          <p className="text-sm text-slate-600">
            Create cleaner, inspector, and admin accounts, then email a password setup link instead of sharing temporary credentials manually.
          </p>
        </div>

        <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={handleCreateUser}>
          <label className="min-w-0 text-sm font-medium text-slate-700">
            Full name
            <input className="input mt-1 min-w-0 max-w-full" name="name" placeholder="Alex Rivera" required />
          </label>

          <label className="min-w-0 text-sm font-medium text-slate-700">
            Email
            <input
              className="input mt-1 min-w-0 max-w-full"
              name="email"
              type="email"
              placeholder="alex@dazzledivas.com"
              required
            />
          </label>

          <label className="min-w-0 text-sm font-medium text-slate-700">
            Initial role
            <select className="input mt-1 min-w-0 max-w-full" defaultValue="CLEANER" name="role">
              <option value="CLEANER">CLEANER</option>
              <option value="INSPECTOR">INSPECTOR</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </label>

          <label className="min-w-0 text-sm font-medium text-slate-700">
            Activation state
            <select className="input mt-1 min-w-0 max-w-full" defaultValue="ACTIVE" name="status">
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </label>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600 md:col-span-2 xl:col-span-4">
            New active users receive an email invite with a secure password setup link. Inactive users are created without sending the invite until you activate them.
          </div>

          <div className="md:col-span-2 xl:col-span-4">
            <button className="field-button primary w-full px-5 sm:w-auto" disabled={creatingUser} type="submit">
              {creatingUser ? "Creating..." : "Create Staff Account"}
            </button>
          </div>
        </form>
      </details>

      <CommunicationsCenter spatial={spatial} onSent={celebrate} />

      <section id="team-roster" className="scroll-mt-20 space-y-3">
        <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-brand-700">People &amp; pay</p><h2 className="text-xl font-bold">Team roster</h2></div>

        {users === undefined ? (
          <div className="space-y-3">
            <div className="skeleton h-16 rounded-xl" />
            <div className="skeleton h-16 rounded-xl" />
            <div className="skeleton h-16 rounded-xl" />
          </div>
        ) : visibleUsers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-8 w-8" />}
            heading={sortedUsers.length ? "No matching team members" : "No staff accounts yet"}
            description={sortedUsers.length ? "Change the role filter or search by a different name or email." : "Open Invite New Team Member to create your first staff account."}
          />
        ) : (
          <div className={spatial ? "grid items-start gap-3 xl:grid-cols-2" : "grid gap-3"}>
            {visibleUsers.map((user) => {
              const payProfile =
                user.role === "CLEANER" || user.role === "INSPECTOR"
                  ? payProfileByUserRole.get(`${user._id}:${user.role}`)
                  : undefined;

              return (
                <article key={user._id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm [&_button]:min-h-[44px] [&_input]:min-h-[44px] [&_select]:min-h-[44px]">
                  <div className="grid gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-3"><span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-100 to-cyan-100 font-bold text-brand-800">{user.name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase() || user.email.charAt(0).toUpperCase()}</span><div className="min-w-0 flex-1"><h3 className="break-words font-bold text-slate-900">{user.name}</h3><p className="break-all text-sm text-slate-600">{user.email}</p></div></div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          user.role === "ADMIN"
                            ? "bg-brand-100 text-brand-700"
                            : user.role === "CLEANER"
                              ? "bg-cyan-100 text-cyan-700"
                              : "bg-slate-100 text-slate-600"
                        }`}>
                          {user.role}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          user.isActive ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
                        }`}>
                          {user.isActive ? "Active" : "Inactive"}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${onboardingTone(user.passwordSetupStatus)}`}>
                          {onboardingLabel(user.passwordSetupStatus)}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-xs text-slate-500">
                        {user.provisionedByAdmin ? "Admin provisioned" : "Self-signup"}
                        {user.createdAt ? ` | ${new Date(user.createdAt).toLocaleDateString()}` : ""}
                        {user.inviteSentAt ? ` | invite sent ${new Date(user.inviteSentAt).toLocaleString()}` : ""}
                      </p>
                      {user.inviteDeliveryError ? (
                        <p className="mt-2 flex items-start gap-2 break-words rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0">Last invite error: {user.inviteDeliveryError}</span></p>
                      ) : null}

                      {user.role === "CLEANER" || user.role === "INSPECTOR" ? (
                        <form
                          key={`${user._id}:${payProfile?._id ?? "none"}:${payProfile?.perRoomComboRate ?? ""}:${payProfile?.unitBonus ?? ""}`}
                          className="mt-3 rounded-xl border border-border bg-slate-50 p-3"
                          onSubmit={(event) => void handleSavePayProfile(event, user)}
                        >
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            {user.role === "CLEANER" ? "Cleaner" : "Inspector"} Pay Profile
                          </p>
                          <div className="mt-2 grid gap-2 sm:grid-cols-3">
                            <label className="min-w-0 text-sm font-medium text-slate-700">
                              Per-room combo rate
                              <input
                                className="input mt-1 min-w-0 max-w-full"
                                defaultValue={payProfile ? String(payProfile.perRoomComboRate) : ""}
                                name="perRoomComboRate"
                                step="0.01"
                                type="number"
                              />
                            </label>
                            <label className="min-w-0 text-sm font-medium text-slate-700">
                              Unit bonus
                              <input
                                className="input mt-1 min-w-0 max-w-full"
                                defaultValue={payProfile ? String(payProfile.unitBonus) : "15"}
                                name="unitBonus"
                                step="0.01"
                                type="number"
                              />
                            </label>
                            <div className="flex min-w-0 items-end">
                              <button
                                className="field-button secondary w-full px-4"
                                disabled={savingPayProfileUserId === user._id}
                                type="submit"
                              >
                                {savingPayProfileUserId === user._id ? "Saving..." : "Save Pay Profile"}
                              </button>
                            </div>
                          </div>
                          <p className="mt-2 text-xs text-slate-500">
                            Current formula: room combo units x worker rate + unit bonus.
                          </p>
                        </form>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end sm:gap-3">
                      <label className="min-w-0 text-sm font-medium text-slate-700">
                        Role
                        <select
                          className="input mt-1 min-w-0 max-w-full"
                          value={user.role}
                          disabled={savingUserId === user._id}
                          onChange={(event) =>
                            void handleUserUpdate(
                              user._id,
                              { role: event.target.value as UserRole },
                              "Role updated"
                            )
                          }
                        >
                          <option value="ADMIN">ADMIN</option>
                          <option value="CLEANER">CLEANER</option>
                          <option value="INSPECTOR">INSPECTOR</option>
                        </select>
                      </label>

                      <label className="min-w-0 text-sm font-medium text-slate-700">
                        Status
                        <select
                          className="input mt-1 min-w-0 max-w-full"
                          value={user.isActive ? "ACTIVE" : "INACTIVE"}
                          disabled={savingUserId === user._id}
                          onChange={(event) =>
                            void handleUserUpdate(
                              user._id,
                              { isActive: event.target.value === "ACTIVE" },
                              "Status updated"
                            )
                          }
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="INACTIVE">INACTIVE</option>
                        </select>
                      </label>

                      {user.passwordSetupStatus === "INVITED" ? (
                        <button
                          className="field-button secondary col-span-2 inline-flex w-full items-center justify-center gap-2 px-4 sm:col-span-1 sm:w-auto"
                          disabled={sendingInviteUserId === user._id || !user.isActive}
                          onClick={() => void handleResendInvite(user)}
                          type="button"
                        >
                          <Mail className="h-4 w-4 shrink-0" />
                          {sendingInviteUserId === user._id ? "Sending..." : "Resend Invite"}
                        </button>
                      ) : null}
                      {user.isActive && (user.role === "CLEANER" || user.role === "INSPECTOR") && <button type="button" className="field-button secondary col-span-2 inline-flex w-full items-center justify-center gap-2 px-4 text-sm sm:col-span-1 sm:w-auto" disabled={sendingBriefId !== null} onClick={() => void handleScheduleBrief(user)}><CalendarClock className="h-4 w-4 shrink-0" aria-hidden />{sendingBriefId === user._id ? "Sending brief…" : "Send Schedule Brief"}</button>}
                      {!user.isActive && deleteCandidateId !== user._id ? (
                        <button
                          className="field-button danger col-span-2 inline-flex w-full items-center justify-center gap-2 px-4 sm:col-span-1 sm:w-auto"
                          disabled={deletingUserId === user._id}
                          onClick={() => setDeleteCandidateId(user._id)}
                          type="button"
                        >
                          <Trash2 className="h-4 w-4 shrink-0" /> Delete User
                        </button>
                      ) : null}
                      {!user.isActive && deleteCandidateId === user._id ? (
                        <div className="col-span-2 min-w-0 rounded-xl border border-rose-200 bg-rose-50 p-3 sm:min-w-72">
                          <p className="text-xs text-rose-800">
                            Permanently delete this unused account? Accounts with business history are protected.
                          </p>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <button
                              className="field-button danger w-full px-3"
                              disabled={deletingUserId === user._id}
                              onClick={() => void handleDeleteInactiveUser(user)}
                              type="button"
                            >
                              {deletingUserId === user._id ? "Deleting..." : "Confirm Delete"}
                            </button>
                            <button
                              className="field-button ghost w-full px-3"
                              disabled={deletingUserId === user._id}
                              onClick={() => setDeleteCandidateId(null)}
                              type="button"
                            >
                              Keep User
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function ConnectionBadge({ configured }: { configured?: boolean }) {
  const tone = configured === undefined ? "bg-slate-100 text-slate-600" : configured ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800";
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />{configured === undefined ? "Checking…" : configured ? "Configured" : "Setup needed"}</span>;
}

function CommunicationsCenter({ spatial, onSent }: { spatial: boolean; onSent: () => void }) {
  const status = useQuery(api.workOrderUpdates.mailboxesStatus, {}) as MailboxesStatus | undefined;
  const sendTest = useAction(api.users.sendResendTestEmail);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const resend = status?.resend;
  const privateEmail = status?.privateEmail;
  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const toEmail = String(new FormData(event.currentTarget).get("toEmail") ?? "").trim();
    setSending(true);
    setFeedback(null);
    try {
      const result = await sendTest(toEmail ? { toEmail } : {});
      setFeedback({ ok: result.ok, message: result.message || (result.ok ? `Test email sent to ${result.recipientEmail}.` : "Test email could not be sent.") });
      if (result.ok) onSent();
    } catch (error) {
      setFeedback({ ok: false, message: error instanceof Error ? error.message : "Could not send test email." });
    } finally { setSending(false); }
  }

  const inboxLink = <Link className="mt-auto inline-flex min-h-[44px] items-center gap-1 text-sm font-bold text-brand-700 hover:underline" to="/admin/inbox">Open work order inbox <ArrowRight className="h-4 w-4" aria-hidden /></Link>;
  return <section aria-labelledby="communications-title" className="space-y-3">
    <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-700">Communications center</p><h2 id="communications-title" className="text-xl font-bold text-slate-900">Email channels &amp; delivery</h2></div>
    <div className={spatial ? "grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]" : "grid gap-3 md:grid-cols-2"}>
      <article className={spatial ? "min-w-0 rounded-2xl border border-brand-200 bg-gradient-to-br from-brand-50 to-white p-4 shadow-sm md:col-span-2 xl:col-span-1" : "min-w-0 rounded-2xl border border-brand-200 bg-white p-4 md:col-span-2"}>
        <div className="flex flex-wrap items-center justify-between gap-2"><Send className="h-5 w-5 text-brand-700" aria-hidden /><ConnectionBadge configured={resend?.configured} /></div>
        <h3 className="mt-2 font-bold text-slate-900">ResendJS Transactional Email</h3>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 break-words text-sm text-slate-700">
          <dt className="font-semibold">RESEND_API_KEY</dt><dd className="min-w-0 break-words">{!resend ? "Checking…" : resend.configured ? "Configured" : "Not configured"}</dd>
          <dt className="font-semibold">From</dt><dd className="min-w-0 break-all">{resend?.fromEmail ?? (resend ? "Not specified" : "Checking…")}</dd>
          <dt className="font-semibold">Reply-To</dt><dd className="min-w-0 break-all">{resend?.replyToEmail ?? (resend ? "Not specified" : "Checking…")}</dd>
        </dl>
        <p className="mt-2 break-words text-xs text-slate-600">Signed inbound webhook <code className="break-all">/webhooks/resend</code>: {!resend ? "Checking…" : resend.webhookConfigured ? "Configured" : "Setup needed"}</p>
        <form onSubmit={handleSend} className="mt-4 flex flex-col gap-2 border-t border-brand-100 pt-3 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-xs font-semibold text-slate-700">Test recipient (optional)<input type="email" name="toEmail" className="input mt-1 min-w-0 max-w-full" placeholder="Use my account email" /></label>
          <button type="submit" className="field-button primary w-full px-4 text-sm sm:w-auto" disabled={sending || !resend?.configured}>{sending ? "Sending…" : "Send Test Email"}</button>
        </form>
        <div role="status">{feedback && <p className={feedback.ok ? "mt-2 break-words rounded-lg bg-emerald-50 p-2 text-sm text-emerald-800" : "mt-2 break-words rounded-lg bg-amber-50 p-2 text-sm text-amber-800"}>{feedback.message}</p>}</div>
      </article>
      <article className="flex min-w-0 flex-col rounded-2xl border border-cyan-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><Mail className="h-5 w-5 text-cyan-700" aria-hidden /><ConnectionBadge configured={privateEmail?.configured} /></div>
        <h3 className="mt-2 font-bold text-slate-900">Business Private Email</h3><p className="text-xs text-cyan-700">privateemail.com</p>
        <div className="my-3 break-words text-sm text-slate-600"><p>IMAP: {privateEmail?.imapHost ?? "mail.privateemail.com"} · Port {privateEmail?.imapPort ?? 993} · {privateEmail?.encryption ?? "SSL"}</p><p>SMTP: {privateEmail?.smtpHost ?? "mail.privateemail.com"} · Port {privateEmail?.smtpPort ?? 465}</p>{privateEmail?.accountHint && <p className="break-all">{privateEmail.accountHint}</p>}</div>
        {inboxLink}
      </article>
      <article className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><Inbox className="h-5 w-5 text-brand-700" aria-hidden /><ConnectionBadge configured={status?.gmail.configured} /></div>
        <h3 className="mt-2 font-bold text-slate-900">Great Ocean Gmail</h3><p className="my-3 break-words text-sm text-slate-600">{status?.gmail.detail ?? "OAuth 2.0 · Breezeway & Track"}</p>
        {inboxLink}
      </article>
    </div>
  </section>;
}

function Card({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-white p-3.5 sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">{label}</p>
      <p className="mt-1.5 text-2xl font-bold tabular-nums sm:mt-2 sm:text-3xl">{value ?? "..."}</p>
    </div>
  );
}
