import { FIELD_ROLES, JOB_PRIORITIES, JOB_STATUSES, SERVICE_PLAN_TYPES } from "./constants/domain";

type Field =
  | { type: "string"; enum?: readonly string[]; minLength?: number; maxLength?: number }
  | { type: "boolean" }
  | { type: "number" | "integer"; minimum?: number; maximum?: number }
  | { type: "array"; items: { type: "string"; minLength: number; maxLength: number }; maxItems: number };

const id = { type: "string", minLength: 1, maxLength: 128 } as const;
const text = { type: "string", minLength: 1, maxLength: 240 } as const;
const notes = { type: "string", maxLength: 4_000 } as const;
const timestamp = { type: "integer", minimum: 0, maximum: 253402300799999 } as const;
const flag = { type: "boolean" } as const;
const crew = { type: "array", items: id, maxItems: 8 } as const;
const options = <const Choices extends readonly string[]>(values: Choices) => ({ type: "string", enum: values } as const);
const invoiceStatus = options(["DRAFT", "OPEN", "PAID", "VOID"]);
const window = { fromMs: timestamp, toMs: timestamp };
const jobWindow = { scheduledStart: timestamp, scheduledEnd: timestamp, isBackToBack: flag };

function defineTool<
  const Name extends string,
  const Properties extends Record<string, Field>,
  const Required extends ReadonlyArray<keyof Properties & string>,
>(name: Name, title: string, description: string, properties: Properties, required: Required,
  mode: "read" | "write" | "destructive" | "sync" = "read") {
  return {
    name, title, description,
    inputSchema: { type: "object", properties, required, additionalProperties: false } as const,
    isMutating: mode === "write" || mode === "destructive",
    annotations: {
      readOnlyHint: mode === "read",
      destructiveHint: mode === "destructive",
      idempotentHint: mode === "read" || mode === "sync",
      openWorldHint: mode === "sync",
    },
  };
}

export const DAZZLE_TOOLS = [
  defineTool("dazzle_ops_overview", "Operations overview", "Summarize today's dispatch, inbox, checklists and integration readiness.", {}, []),
  defineTool("dazzle_list_schedule", "List schedule", "List jobs by scheduled start in an epoch-millisecond range (default yesterday through the next seven days). Cancelled jobs are excluded by default.", {
    ...window, propertyId: id, status: options(JOB_STATUSES), onlyUnassigned: flag, onlyBackToBack: flag, onlyVictoriaHeld: flag, includeCancelled: flag,
  }, []),
  defineTool("dazzle_find_available_staff", "Find available staff", "Check active staff against overlapping jobs and active checklist limits. Times are epoch milliseconds; role defaults to CLEANER.", {
    startMs: timestamp, endMs: timestamp, role: options(FIELD_ROLES),
  }, ["startMs", "endMs"]),
  defineTool("dazzle_list_properties", "List properties", "Search active properties by name, address or client. Access details require explicit opt-in.", {
    includeArchived: flag, search: text, includeAccessDetails: flag,
  }, []),
  defineTool("dazzle_get_property", "Get property", "Read one property by ID or name, including its crew, service plans and upcoming jobs. Access details require explicit opt-in.", {
    propertyId: id, name: text, includeAccessDetails: flag,
  }, []),
  defineTool("dazzle_sync_mailboxes", "Sync mailboxes", "Import and process new work orders using the existing intake workflow. Defaults to both mailboxes.", {
    channel: options(["both", "gmail", "private-email"]),
  }, [], "sync"),
  defineTool("dazzle_list_work_orders", "List work-order updates", "List work-order updates for the selected inbox view (defaults to inbox).", {
    view: options(["today", "inbox", "pending", "history"]),
  }, []),
  defineTool("dazzle_decide_work_order", "Approve work-order update", "Approve a pending update. Only Victoria schedule items can take an optional cleaner override.", {
    updateId: id, assigneeId: id,
  }, ["updateId"], "destructive"),
  defineTool("dazzle_schedule_job", "Schedule job", "Create a manual job with up to eight workers. Use epoch milliseconds and only mark CLEANING jobs back-to-back.", {
    propertyId: id, jobType: options(SERVICE_PLAN_TYPES), ...jobWindow, assigneeIds: crew, priority: options(JOB_PRIORITIES), notes,
  }, ["propertyId", "jobType", "scheduledStart", "scheduledEnd"], "write"),
  defineTool("dazzle_reassign_job", "Reassign job", "Replace the crew on an open job; the first worker is primary. An empty list unassigns everyone.", {
    jobId: id, assigneeIds: crew,
  }, ["jobId", "assigneeIds"], "destructive"),
  defineTool("dazzle_reschedule_job", "Reschedule job", "Move an open job using epoch milliseconds without changing its crew. Only CLEANING jobs can be back-to-back.", {
    jobId: id, ...jobWindow,
  }, ["jobId", "scheduledStart", "scheduledEnd"], "destructive"),
  defineTool("dazzle_list_checklists", "List checklists", "List active and recent completed checklists, optionally filtering to those with issues or to one property.", {
    hasIssuesOnly: flag, propertyId: id, limit: { type: "integer", minimum: 1, maximum: 100 },
  }, []),
  defineTool("dazzle_get_checklist_review", "Review checklist", "Read room-by-room completion, flagged tasks, issue and room notes, and photo counts.", {
    inspectionId: id,
  }, ["inspectionId"]),
  defineTool("dazzle_finance_summary", "Finance summary", "Summarize operations finance and receivables for an epoch-millisecond range. Approved payroll is not a payout.", window, ["fromMs", "toMs"]),
  defineTool("dazzle_list_invoices", "List invoices", "Read invoices and count eligible uninvoiced approved cleaning jobs. Never issue or email invoices.", {
    status: invoiceStatus,
  }, []),
] as const;

export type DazzleTool = (typeof DAZZLE_TOOLS)[number];
export type DazzleToolName = DazzleTool["name"];
type FieldValue<Definition> = Definition extends { enum: readonly (infer Choice)[] } ? Choice
  : Definition extends { type: "string" } ? string
    : Definition extends { type: "boolean" } ? boolean
      : Definition extends { type: "array" } ? string[] : number;
type ToolInput<Schema extends DazzleTool["inputSchema"]> = {
  [Key in Schema["required"][number] & keyof Schema["properties"]]: FieldValue<Schema["properties"][Key]>;
} & {
  [Key in Exclude<keyof Schema["properties"], Schema["required"][number]>]?: FieldValue<Schema["properties"][Key]>;
};
export type DazzleToolArgs<Name extends DazzleToolName> = ToolInput<Extract<DazzleTool, { name: Name }>["inputSchema"]>;
export type DazzleCall = { [Name in DazzleToolName]: { name: Name; args: DazzleToolArgs<Name> } }[DazzleToolName];

export function getDazzleTool(name: string): DazzleTool | undefined {
  return DAZZLE_TOOLS.find((tool) => tool.name === name);
}

function validField(field: Field, value: unknown): boolean {
  switch (field.type) {
    case "string": return typeof value === "string" && value.length >= (field.minLength ?? 0)
      && value.length <= (field.maxLength ?? Infinity) && (!field.enum || field.enum.includes(value));
    case "boolean": return typeof value === "boolean";
    case "integer":
    case "number": return typeof value === "number" && Number.isFinite(value)
      && (field.type !== "integer" || Number.isSafeInteger(value))
      && value >= (field.minimum ?? -Infinity) && value <= (field.maximum ?? Infinity);
    case "array": return Array.isArray(value) && value.length <= field.maxItems
      && value.every((item) => validField(field.items, item));
  }
}

export function parseDazzleCall(name: string, value: unknown): DazzleCall | null {
  const tool = getDazzleTool(name);
  if (!tool || !value || typeof value !== "object" || Array.isArray(value)) return null;
  const properties: Record<string, Field> = tool.inputSchema.properties;
  if (tool.inputSchema.required.some((key) => !Object.hasOwn(value, key))) return null;
  for (const [key, fieldValue] of Object.entries(value)) {
    if (!Object.hasOwn(properties, key) || !validField(properties[key], fieldValue)) return null;
  }
  return { name: tool.name, args: value } as DazzleCall;
}
