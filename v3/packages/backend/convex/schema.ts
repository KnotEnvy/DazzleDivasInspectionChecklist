import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { propertyChecklistOverrideValidator } from "./lib/checklistTemplates";
import { billingModeValidator } from "./lib/validators";

const schema = defineSchema({
  ...authTables,

  users: defineTable({
    name: v.string(),
    email: v.string(),
    emailVerificationTime: v.optional(v.number()),
    image: v.optional(v.string()),
    isAnonymous: v.optional(v.boolean()),
    role: v.union(v.literal("ADMIN"), v.literal("CLEANER"), v.literal("INSPECTOR")),
    isActive: v.boolean(),
    createdAt: v.optional(v.number()),
    createdById: v.optional(v.id("users")),
    provisionedByAdmin: v.optional(v.boolean()),
    passwordSetupStatus: v.optional(
      v.union(
        v.literal("SELF_SIGNUP"),
        v.literal("ADMIN_BOOTSTRAP"),
        v.literal("INVITED"),
        v.literal("PASSWORD_SET")
      )
    ),
    inviteSentAt: v.optional(v.number()),
    inviteDeliveryError: v.optional(v.string()),
  })
    .index("by_email", ["email"])
    .index("by_role", ["role"])
    .index("by_created_by", ["createdById"]),

  userAdminEvents: defineTable({
    actorId: v.id("users"),
    targetUserId: v.id("users"),
    eventType: v.string(),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_target_user", ["targetUserId", "createdAt"])
    .index("by_actor", ["actorId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  properties: defineTable({
    name: v.string(),
    address: v.string(),
    clientLabel: v.optional(v.string()),
    description: v.optional(v.string()),
    propertyType: v.union(v.literal("RESIDENTIAL"), v.literal("COMMERCIAL")),
    bedrooms: v.optional(v.number()),
    bathrooms: v.optional(v.number()),
    notes: v.optional(v.string()),
    timezone: v.optional(v.string()),
    accessInstructions: v.optional(v.string()),
    entryMethod: v.optional(v.string()),
    serviceNotes: v.optional(v.string()),
    activeCleanerAssignments: v.optional(v.number()),
    activeInspectorAssignments: v.optional(v.number()),
    activeServicePlans: v.optional(v.number()),
    checklistOverrides: v.optional(propertyChecklistOverrideValidator),
    billingMode: v.optional(billingModeValidator),
    isArchived: v.optional(v.boolean()),
    isActive: v.boolean(),
  })
    .index("by_active", ["isActive"])
    .index("by_archived", ["isArchived"])
    .searchIndex("search_name", { searchField: "name" })
    .searchIndex("search_address", { searchField: "address" }),

  propertyAssignments: defineTable({
    propertyId: v.id("properties"),
    userId: v.id("users"),
    assignmentRole: v.union(v.literal("CLEANER"), v.literal("INSPECTOR")),
    startDate: v.number(),
    endDate: v.optional(v.number()),
    isActive: v.boolean(),
  })
    .index("by_property", ["propertyId"])
    .index("by_user", ["userId"])
    .index("by_property_user_role_active", [
      "propertyId",
      "userId",
      "assignmentRole",
      "isActive",
    ])
    .index("by_user_role_active", ["userId", "assignmentRole", "isActive"]),

  servicePlans: defineTable({
    propertyId: v.id("properties"),
    planType: v.union(
      v.literal("CLEANING"),
      v.literal("INSPECTION"),
      v.literal("DEEP_CLEAN"),
      v.literal("MAINTENANCE")
    ),
    frequency: v.union(
      v.literal("DAILY"),
      v.literal("WEEKLY"),
      v.literal("BIWEEKLY"),
      v.literal("MONTHLY"),
      v.literal("CUSTOM_RRULE")
    ),
    daysOfWeek: v.optional(v.array(v.number())),
    timeWindowStart: v.string(),
    timeWindowEnd: v.string(),
    defaultDurationMinutes: v.number(),
    defaultAssigneeRole: v.union(v.literal("CLEANER"), v.literal("INSPECTOR")),
    defaultAssigneeId: v.optional(v.id("users")),
    priority: v.optional(
      v.union(v.literal("LOW"), v.literal("MEDIUM"), v.literal("HIGH"), v.literal("URGENT"))
    ),
    notes: v.optional(v.string()),
    customRrule: v.optional(v.string()),
    anchorDate: v.optional(v.number()),
    isActive: v.boolean(),
  })
    .index("by_property", ["propertyId"])
    .index("by_active", ["isActive"])
    .index("by_default_assignee", ["defaultAssigneeId"])
    .index("by_property_active", ["propertyId", "isActive"]),

  jobs: defineTable({
    providerWorkOrder: v.optional(v.object({
      provider: v.string(), clientId: v.string(), propertyKey: v.string(),
      unit: v.string(), providerJobId: v.string(), revision: v.number(),
    })),
    propertyId: v.id("properties"),
    servicePlanId: v.optional(v.id("servicePlans")),
    // Set when a plan job is moved: the start time of the plan slot it was generated for
    planOccurrenceStart: v.optional(v.number()),
    jobType: v.union(
      v.literal("CLEANING"),
      v.literal("INSPECTION"),
      v.literal("DEEP_CLEAN"),
      v.literal("MAINTENANCE")
    ),
    scheduledStart: v.number(),
    scheduledEnd: v.number(),
    assigneeId: v.optional(v.id("users")),
    additionalAssigneeIds: v.optional(v.array(v.id("users"))),
    status: v.union(
      v.literal("SCHEDULED"),
      v.literal("IN_PROGRESS"),
      v.literal("COMPLETED"),
      v.literal("CANCELLED"),
      v.literal("BLOCKED")
    ),
    priority: v.optional(
      v.union(v.literal("LOW"), v.literal("MEDIUM"), v.literal("HIGH"), v.literal("URGENT"))
    ),
    intakeSource: v.optional(
      v.union(
        v.literal("EMAIL"),
        v.literal("TEXT"),
        v.literal("PHONE"),
        v.literal("MANUAL")
      )
    ),
    clientLabel: v.optional(v.string()),
    isBackToBack: v.optional(v.boolean()),
    arrivalDeadline: v.optional(v.number()),
    notes: v.optional(v.string()),
    createdById: v.id("users"),
    completedAt: v.optional(v.number()),
    linkedInspectionId: v.optional(v.id("inspections")),
  })
    .index("by_property", ["propertyId"])
    .index("by_property_start", ["propertyId", "scheduledStart"])
    .index("by_service_plan", ["servicePlanId"])
    .index("by_service_plan_start", ["servicePlanId", "scheduledStart"])
    .index("by_service_plan_occurrence", ["servicePlanId", "planOccurrenceStart"])
    .index("by_provider_order", ["providerWorkOrder.providerJobId"])
    .index("by_assignee", ["assigneeId"])
    .index("by_assignee_start", ["assigneeId", "scheduledStart"])
    .index("by_assignee_status_start", ["assigneeId", "status", "scheduledStart"])
    .index("by_created_by", ["createdById"])
    .index("by_status_start", ["status", "scheduledStart"])
    .index("by_status_completed_at", ["status", "completedAt"])
    .index("by_scheduled_start", ["scheduledStart"])
    .index("by_linked_inspection", ["linkedInspectionId"]),

  workOrderUpdates: defineTable({
    mailboxId: v.string(), deliveryId: v.string(), summary: v.string(),
    state: v.union(v.literal('pending'), v.literal('approved'), v.literal('stale'), v.literal('review'), v.literal('ignored')),
    action: v.optional(v.union(v.literal('schedule'), v.literal('reschedule'), v.literal('cancel'))),
    provider: v.optional(v.string()),
    propertyId: v.optional(v.id('properties')),
    jobId: v.optional(v.id('jobs')), previousWorkDate: v.optional(v.string()), workDate: v.optional(v.string()), unit: v.optional(v.string()),
    expectedState: v.optional(v.string()), proposedBy: v.optional(v.id('users')),
    reviewedBy: v.optional(v.id('users')), reviewedAt: v.optional(v.number()),
  }).index('by_delivery', ['mailboxId', 'deliveryId']).index('by_state', ['state']).index('by_reviewed', ['reviewedAt']).index('by_job', ['jobId']),

  jobEvents: defineTable({
    jobId: v.id("jobs"),
    eventType: v.string(),
    actorId: v.id("users"),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_job", ["jobId"])
    .index("by_actor", ["actorId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  adminNotifications: defineTable({
    recipientUserId: v.id("users"),
    jobId: v.id("jobs"),
    eventType: v.union(v.literal("JOB_STARTED"), v.literal("JOB_COMPLETED")),
    title: v.string(),
    message: v.string(),
    actorId: v.id("users"),
    createdAt: v.number(),
    readAt: v.optional(v.number()),
  })
    .index("by_recipient_created", ["recipientUserId", "createdAt"])
    .index("by_recipient_read", ["recipientUserId", "readAt"])
    .index("by_actor", ["actorId", "createdAt"])
    .index("by_job", ["jobId"]),

  rooms: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    sortOrder: v.number(),
    generationMode: v.optional(
      v.union(
        v.literal("SINGLE"),
        v.literal("PER_BEDROOM"),
        v.literal("PER_BATHROOM")
      )
    ),
    isActive: v.boolean(),
  }).index("by_sort_order", ["sortOrder"]),

  tasks: defineTable({
    roomId: v.id("rooms"),
    checklistType: v.union(v.literal("CLEANING"), v.literal("INSPECTION")),
    description: v.string(),
    sortOrder: v.number(),
    requiredPhotoMin: v.optional(v.number()),
  })
    .index("by_room", ["roomId"])
    .index("by_room_type_sort", ["roomId", "checklistType", "sortOrder"]),

  inspections: defineTable({
    propertyId: v.id("properties"),
    propertyName: v.string(),
    type: v.union(v.literal("CLEANING"), v.literal("INSPECTION")),
    assigneeId: v.id("users"),
    assigneeName: v.string(),
    createdById: v.id("users"),
    status: v.union(v.literal("IN_PROGRESS"), v.literal("COMPLETED")),
    notes: v.optional(v.string()),
    issueCount: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    sourceInspectionId: v.optional(v.id("inspections")),
  })
    .index("by_assignee_status", ["assigneeId", "status"])
    .index("by_created_by", ["createdById"])
    .index("by_property", ["propertyId"])
    .index("by_status", ["status"])
    .index("by_type_status", ["type", "status"]),

  roomInspections: defineTable({
    inspectionId: v.id("inspections"),
    roomId: v.optional(v.id("rooms")),
    roomName: v.string(),
    status: v.union(v.literal("PENDING"), v.literal("COMPLETED")),
    notes: v.optional(v.string()),
    totalTasks: v.optional(v.number()),
    completedTasks: v.optional(v.number()),
    issueCount: v.optional(v.number()),
    photoCount: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    requiredPhotoMin: v.number(),
  })
    .index("by_inspection", ["inspectionId"])
    .index("by_room", ["roomId"]),

  taskResults: defineTable({
    taskId: v.optional(v.id("tasks")),
    inspectionId: v.optional(v.id("inspections")),
    roomInspectionId: v.id("roomInspections"),
    taskDescription: v.string(),
    completed: v.boolean(),
    hasIssue: v.optional(v.boolean()),
    issueNotes: v.optional(v.string()),
  })
    .index("by_room_inspection", ["roomInspectionId"])
    .index("by_inspection", ["inspectionId"])
    .index("by_task", ["taskId"]),

  photos: defineTable({
    storageId: v.id("_storage"),
    roomInspectionId: v.id("roomInspections"),
    inspectionId: v.id("inspections"),
    uploadedById: v.optional(v.id("users")),
    localPhotoId: v.optional(v.string()),
    fileName: v.string(),
    fileSize: v.number(),
    mimeType: v.string(),
    kind: v.optional(
      v.union(
        v.literal("BEFORE"),
        v.literal("AFTER"),
        v.literal("ISSUE"),
        v.literal("GENERAL")
      )
    ),
  })
    .index("by_room_inspection", ["roomInspectionId"])
    .index("by_inspection", ["inspectionId"])
    .index("by_storage_id", ["storageId"])
    .index("by_room_actor_local_photo", [
      "roomInspectionId",
      "uploadedById",
      "localPhotoId",
    ]),


  financePropertyConfigs: defineTable({
    propertyId: v.id("properties"),
    cleaningRevenuePerJob: v.number(),
    roomComboUnits: v.number(),
    notes: v.optional(v.string()),
    updatedAt: v.number(),
    updatedById: v.id("users"),
  })
    .index("by_property", ["propertyId"])
    .index("by_updated_by", ["updatedById"]),

  workerPayProfiles: defineTable({
    userId: v.id("users"),
    role: v.union(v.literal("CLEANER"), v.literal("INSPECTOR")),
    perRoomComboRate: v.number(),
    unitBonus: v.number(),
    effectiveStart: v.number(),
    effectiveEnd: v.optional(v.number()),
    isActive: v.boolean(),
    updatedAt: v.number(),
    updatedById: v.id("users"),
  })
    .index("by_user", ["userId"])
    .index("by_updated_by", ["updatedById"])
    .index("by_user_role_active", ["userId", "role", "isActive"]),

  jobFinancials: defineTable({
    jobId: v.id("jobs"),
    inspectionId: v.optional(v.id("inspections")),
    propertyId: v.id("properties"),
    assigneeId: v.optional(v.id("users")),
    jobType: v.union(
      v.literal("CLEANING"),
      v.literal("INSPECTION"),
      v.literal("DEEP_CLEAN"),
      v.literal("MAINTENANCE")
    ),
    financialScope: v.union(v.literal("CLEANING"), v.literal("INSPECTION")),
    revenueAmountSnapshot: v.optional(v.number()),
    roomComboUnitsSnapshot: v.optional(v.number()),
    perRoomComboRateSnapshot: v.optional(v.number()),
    unitBonusSnapshot: v.optional(v.number()),
    payrollAmountSnapshot: v.optional(v.number()),
    billingModeOverride: v.optional(billingModeValidator),
    adminNotes: v.optional(v.string()),
    status: v.union(v.literal("DRAFT"), v.literal("PENDING_REVIEW"), v.literal("APPROVED")),
    approvedAt: v.optional(v.number()),
    approvedById: v.optional(v.id("users")),
    unlockedAt: v.optional(v.number()),
    unlockedById: v.optional(v.id("users")),
    unlockReason: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_job", ["jobId"])
    .index("by_inspection", ["inspectionId"])
    .index("by_status", ["status"])
    .index("by_property_status", ["propertyId", "status"])
    .index("by_property", ["propertyId"])
    .index("by_assignee", ["assigneeId"])
    .index("by_approved_by", ["approvedById"])
    .index("by_unlocked_by", ["unlockedById"]),

  financeEvents: defineTable({
    jobFinancialId: v.id("jobFinancials"),
    jobId: v.id("jobs"),
    actorId: v.id("users"),
    eventType: v.string(),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_job_financial", ["jobFinancialId"])
    .index("by_actor", ["actorId", "createdAt"])
    .index("by_job", ["jobId"]),

  invoiceClients: defineTable({
    name: v.string(),
    billingContactName: v.optional(v.string()),
    billingEmail: v.optional(v.string()),
    billingAddress: v.string(),
    paymentTerms: v.string(),
    defaultDueDays: v.number(),
    notes: v.optional(v.string()),
    isActive: v.boolean(),
    updatedAt: v.number(),
    updatedById: v.id("users"),
  })
    .index("by_active", ["isActive"])
    .index("by_updated_by", ["updatedById"]),

  invoiceClientProperties: defineTable({
    clientId: v.id("invoiceClients"),
    propertyId: v.id("properties"),
  })
    .index("by_client", ["clientId"])
    .index("by_property", ["propertyId"]),

  invoiceSequences: defineTable({
    key: v.string(),
    nextNumber: v.number(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  invoices: defineTable({
    invoiceNumber: v.string(),
    clientId: v.id("invoiceClients"),
    clientName: v.string(),
    billingContactName: v.optional(v.string()),
    billingEmail: v.optional(v.string()),
    billingAddress: v.string(),
    issueDate: v.number(),
    dueDate: v.number(),
    paymentTerms: v.string(),
    status: v.union(
      v.literal("DRAFT"),
      v.literal("OPEN"),
      v.literal("PAID"),
      v.literal("VOID")
    ),
    notes: v.optional(v.string()),
    paymentInstructions: v.string(),
    termsText: v.string(),
    websiteUrl: v.string(),
    termsUrl: v.string(),
    taxRatePercent: v.number(),
    subtotal: v.number(),
    taxAmount: v.number(),
    total: v.number(),
    issuedAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    paidAmount: v.optional(v.number()),
    paymentMethod: v.optional(v.string()),
    paymentReference: v.optional(v.string()),
    voidedAt: v.optional(v.number()),
    voidReason: v.optional(v.string()),
    createdById: v.id("users"),
    updatedById: v.id("users"),
    updatedAt: v.number(),
  })
    .index("by_invoice_number", ["invoiceNumber"])
    .index("by_client", ["clientId", "issueDate"])
    .index("by_status", ["status", "issueDate"])
    .index("by_due_date", ["dueDate"])
    .index("by_created_by", ["createdById"])
    .index("by_updated_by", ["updatedById"]),

  invoiceLineItems: defineTable({
    invoiceId: v.id("invoices"),
    jobId: v.optional(v.id("jobs")),
    description: v.string(),
    serviceDate: v.optional(v.number()),
    quantity: v.number(),
    rate: v.number(),
    amount: v.number(),
    sortOrder: v.number(),
  })
    .index("by_invoice", ["invoiceId", "sortOrder"])
    .index("by_job", ["jobId"]),

  invoiceEvents: defineTable({
    invoiceId: v.id("invoices"),
    actorId: v.id("users"),
    eventType: v.string(),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_invoice", ["invoiceId", "createdAt"])
    .index("by_actor", ["actorId", "createdAt"]),

  deletedHistoryAudits: defineTable({
    inspectionId: v.id("inspections"),
    jobId: v.optional(v.id("jobs")),
    propertyId: v.id("properties"),
    propertyName: v.string(),
    checklistType: v.union(v.literal("CLEANING"), v.literal("INSPECTION")),
    assigneeId: v.id("users"),
    assigneeName: v.string(),
    completedAt: v.optional(v.number()),
    deletedById: v.id("users"),
    deletedByName: v.string(),
    reason: v.string(),
    deletedAt: v.number(),
  })
    .index("by_deleted_at", ["deletedAt"])
    .index("by_assignee", ["assigneeId"])
    .index("by_deleted_by", ["deletedById"])
    .index("by_property", ["propertyId"]),

  mcpAuditLogs: defineTable({
    toolName: v.string(),
    source: v.union(v.literal("mcp"), v.literal("ops_copilot")),
    actorId: v.id("users"),
    argsSummary: v.string(),
    outcome: v.union(v.literal("ok"), v.literal("proposed"), v.literal("error")),
    errorMessage: v.optional(v.string()),
    durationMs: v.number(),
    createdAt: v.number(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_actor", ["actorId", "createdAt"]),

  opsAgentThreads: defineTable({
    adminUserId: v.id("users"),
    title: v.string(),
    provider: v.union(v.literal("anthropic"), v.literal("openai")),
    model: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_admin_updated", ["adminUserId", "updatedAt"]),

  opsAgentMessages: defineTable({
    threadId: v.id("opsAgentThreads"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    provider: v.optional(v.string()),
    model: v.optional(v.string()),
    toolCallsSummary: v.optional(v.array(v.object({ toolName: v.string(), status: v.string(), detail: v.string() }))),
    createdAt: v.number(),
  }).index("by_thread_created", ["threadId", "createdAt"]),

  opsAgentPendingActions: defineTable({
    threadId: v.id("opsAgentThreads"),
    messageId: v.optional(v.id("opsAgentMessages")),
    adminUserId: v.id("users"),
    toolName: v.string(),
    title: v.string(),
    summary: v.string(),
    argsJson: v.string(),
    status: v.union(v.literal("PENDING"), v.literal("EXECUTED"), v.literal("REJECTED"), v.literal("FAILED")),
    resultSummary: v.optional(v.string()),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
    resolvedById: v.optional(v.id("users")),
  })
    .index("by_thread", ["threadId", "createdAt"])
    .index("by_status", ["status", "createdAt"]),

  proofReportShares: defineTable({
    inspectionId: v.id("inspections"),
    token: v.string(),
    createdById: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index("by_token", ["token"])
    .index("by_inspection", ["inspectionId"]),
});

export default schema;
