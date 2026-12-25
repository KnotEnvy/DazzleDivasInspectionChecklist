export const fixtureDeliveries: ReadonlyArray<{ readonly mailboxId: string; readonly deliveryId: string; readonly body: string }>;

export function matchDelivery(delivery: unknown, jobs: unknown[]): {
  mailboxId: string;
  deliveryId: string;
  disposition: 'matched' | 'review' | 'ignored';
  summary: string;
  proposal: { jobId: string; expectedVersion: number; expectedStatus: string; workDate: string; action: 'cancel' } | null;
};

export function normalizeDeliveryId(
  rawDeliveryId: unknown,
  mailboxId?: string,
  messageText?: string,
): string;

export function normalizeProviderJobId(rawValue: unknown): string | null;

export interface WorkOrderEmailProperty {
  id: string;
  name: string;
  propertyKey?: string;
  unit?: string;
  clientLabel?: string;
  clientId?: string;
  isActive?: boolean;
  isArchived?: boolean;
}

export interface WorkOrderEmailJob {
  id: string;
  propertyId: string;
  propertyKey?: string;
  propertyName?: string;
  clientId?: string;
  clientLabel?: string;
  provider?: string;
  providerJobId?: string;
  unit?: string;
  workDate: string;
  status: string;
  version?: number;
  providerJobVersion?: number;
  kind?: string;
  intakeSource?: string;
  linkedInspectionId?: string | null;
}

export interface WorkOrderEmailContext {
  jobs?: ReadonlyArray<WorkOrderEmailJob>;
  properties?: ReadonlyArray<WorkOrderEmailProperty>;
}

export type WorkOrderEmailProposal =
  | {
      action: 'schedule';
      propertyId: string;
      propertyName: string;
      propertyKey: string;
      unit: string;
      providerJobId: string;
      workDate: string;
    }
  | {
      action: 'reschedule';
      jobId: string;
      propertyId: string;
      unit?: string;
      previousWorkDate: string;
      workDate: string;
      providerJobId?: string;
    }
  | {
      action: 'cancel';
      jobId: string;
      propertyId: string;
      unit?: string;
      workDate: string;
      expectedVersion: number;
      expectedStatus: string;
    };

export interface WorkOrderEmailMatchResult {
  mailboxId: string;
  deliveryId: string;
  disposition: 'matched' | 'review' | 'ignored';
  action?: 'schedule' | 'reschedule' | 'cancel';
  provider?: string;
  summary: string;
  proposal: WorkOrderEmailProposal | null;
}

export function matchWorkOrderEmail(
  delivery: unknown,
  context?: WorkOrderEmailContext,
): WorkOrderEmailMatchResult;
