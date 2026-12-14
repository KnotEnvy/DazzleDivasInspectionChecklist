import type { Id } from "convex/_generated/dataModel";
import type { PhotoKind } from "@/lib/offlineOutbox";
import type { InspectionFinanceReview } from "@/components/InspectionFinancePanel";

export type JobStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "BLOCKED";
export type JobType = "CLEANING" | "INSPECTION" | "DEEP_CLEAN" | "MAINTENANCE";
export type IntakeSource = "EMAIL" | "TEXT" | "PHONE" | "MANUAL";
export type WorkerEditableStatus = "IN_PROGRESS" | "BLOCKED";

export interface WorkerScheduleJob {
  _id: Id<"jobs">;
  _creationTime?: number;
  propertyId: Id<"properties">;
  scheduledStart: number;
  scheduledEnd: number;
  assigneeId?: Id<"users">;
  linkedInspectionId?: Id<"inspections">;
  propertyName: string;
  propertyAddress: string;
  /** Present on the worker's own schedule (jobs.listMyUpcoming). */
  propertyEntryMethod?: string;
  propertyAccessInstructions?: string;
  propertyBedrooms?: number;
  propertyBathrooms?: number;
  status: JobStatus;
  jobType: JobType;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  assigneeName?: string | null;
  assigneeNames?: string[];
  isBackToBack?: boolean;
  arrivalDeadline?: number;
  checklistType: "CLEANING" | "INSPECTION" | null;
  canStartChecklist: boolean;
  checklistStartBlockReason?: string;
  /** Admin viewers: whether starting on the assignee's behalf would pass backend checks. */
  canStartChecklistForAssignee?: boolean;
  /** Admin viewers: informational note (early start, unassigned, capped worker). */
  checklistStartNote?: string;
}

export interface WorkerJobDetail {
  _id: Id<"jobs">;
  propertyId: Id<"properties">;
  assigneeId?: Id<"users">;
  assigneeIds?: Id<"users">[];
  assigneeNames?: string[];
  scheduledStart: number;
  scheduledEnd: number;
  status: JobStatus;
  jobType: JobType;
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  intakeSource?: IntakeSource;
  clientLabel?: string;
  arrivalDeadline?: number;
  isBackToBack?: boolean;
  notes?: string;
  linkedInspectionId?: Id<"inspections">;
  checklistType: "CLEANING" | "INSPECTION" | null;
  property?: {
    name: string;
    address: string;
    bedrooms?: number;
    bathrooms?: number;
    timezone?: string;
    serviceNotes?: string;
    accessInstructions?: string;
    entryMethod?: string;
  } | null;
  assignee?: {
    _id: Id<"users">;
    name: string;
    role: "ADMIN" | "CLEANER" | "INSPECTOR";
    isActive: boolean;
  } | null;
}

/** Entry details for a job card, read from the offline job-detail cache (or the live focused job). */
export interface JobEntryInfo {
  address?: string;
  entryMethod?: string;
  accessInstructions?: string;
}

export interface ActiveInspectionSummary {
  _id: string;
  propertyName: string;
  type: "CLEANING" | "INSPECTION" | string;
  status: "IN_PROGRESS" | "COMPLETED" | string;
  assigneeName?: string;
}

export interface AssignedPropertyItem {
  _id: string;
  property?: {
    name?: string;
    address?: string;
  } | null;
}

export interface RoomSummaryItem {
  _id: Id<"roomInspections">;
  roomName: string;
  status: "PENDING" | "COMPLETED";
  notes?: string;
  requiredPhotoMin: number;
  completedTasks: number;
  totalTasks: number;
  issueCount?: number;
  photoCount: number;
}

export interface InspectionDetailView {
  _id: Id<"inspections">;
  propertyName: string;
  type: "CLEANING" | "INSPECTION";
  status: "IN_PROGRESS" | "COMPLETED";
  notes?: string;
  canStop: boolean;
  roomInspections: RoomSummaryItem[];
}

export interface RoomTaskItem {
  _id: Id<"taskResults">;
  taskDescription: string;
  completed: boolean;
  hasIssue?: boolean;
  issueNotes?: string;
}

export interface RoomPhotoItem {
  _id: Id<"photos"> | string;
  fileName: string;
  mimeType: string;
  kind?: PhotoKind;
  url: string | null;
  localPhotoId?: string;
  isPendingUpload?: boolean;
  hasConflict?: boolean;
  blob?: Blob;
}

export interface RoomDetailView {
  _id: Id<"roomInspections">;
  roomName: string;
  status: "PENDING" | "COMPLETED";
  notes?: string;
  requiredPhotoMin: number;
  taskResults: RoomTaskItem[];
  photos: RoomPhotoItem[];
}

export interface CompletedReviewData {
  property_name: string;
  property_address: string;
  checklist_type: "CLEANING" | "INSPECTION";
  assignee_name?: string;
  inspection_date: string;
  status: "COMPLETED";
  notes: string | null;
  issue_count: number;
  photo_count: number;
  rooms: Array<{
    room_inspection_id: Id<"roomInspections">;
    room_name: string;
    status: "PENDING" | "COMPLETED";
    notes: string | null;
    required_photo_min: number;
    issue_count: number;
    photo_count: number;
    tasks: Array<{
      description: string;
      completed: boolean;
      has_issue: boolean;
      issue_notes: string | null;
    }>;
    photos: Array<{
      photo_id: Id<"photos">;
      room_inspection_id: Id<"roomInspections">;
      room_name: string;
      file_name: string;
      file_size: number;
      mime_type: string;
      kind: PhotoKind | null;
      url: string | null;
      captured_at: string;
      export_file_name: string;
    }>;
  }>;
}

export interface CelebrationSignal {
  seq: number;
  kind: "task" | "photo-min" | "room" | "checklist" | "dispatch";
  message: string;
}

export interface AdminDispatchJob {
  _id: string;
  propertyId: string;
  propertyName: string;
  propertyAddress: string;
  scheduledStart: number;
  scheduledEnd: number;
  status: JobStatus;
  jobType: string;
  linkedInspectionId?: string;
  assigneeId?: string;
  assigneeIds?: string[];
  assigneeName?: string | null;
  assigneeNames?: string[];
  priority?: string;
  isBackToBack?: boolean;
  arrivalDeadline?: number;
  checklistType: string | null;
  canStartChecklist?: boolean;
  canStartChecklistForAssignee?: boolean;
  checklistStartNote?: string;
}

export interface StaffUser {
  _id: string;
  name: string;
  role: "CLEANER" | "INSPECTOR";
  isActive: boolean;
}

export interface StaffWithDayCounts extends StaffUser {
  dayJobCount: number;
  inProgressCount: number;
}

export interface CompletedInspectionSummary {
  _id: string;
  _creationTime: number;
  completedAt?: number;
  propertyName: string;
  type: string;
  assigneeName?: string;
  assigneeNames?: string[];
  issueCount?: number;
  financialApproved?: boolean;
}

export interface AdminStatsSummary {
  users: number;
  activeProperties: number;
  activeInspections: number;
  completedInspections: number;
}

export interface FinanceOverviewSummary {
  forecastRevenue: number;
  upcomingForecastRevenue: number;
  pendingReviewRevenue: number;
  realizedRevenue: number;
  approvedPayroll: number;
  grossMargin: number;
  pendingReviewCount: number;
  totalCleaningJobs: number;
}

export interface InvoiceFinanceSummary {
  outstandingAmount: number;
  overdueAmount: number;
  paidThisMonthAmount: number;
  openCount: number;
  overdueCount: number;
  draftCount: number;
}

export type PulseFilter = "ALL" | "HOLDER" | "NEEDS_DISPATCH" | "ACTIVE" | "COMPLETED";

export type { InspectionFinanceReview, PhotoKind };
