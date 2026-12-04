export const fixtureDeliveries: ReadonlyArray<{ readonly mailboxId: string; readonly deliveryId: string; readonly body: string }>;
export function matchDelivery(delivery: unknown, jobs: unknown[]): {
  mailboxId: string;
  deliveryId: string;
  disposition: 'matched' | 'review' | 'ignored';
  summary: string;
  proposal: { jobId: string; expectedVersion: number; expectedStatus: string; workDate: string; action: 'cancel' } | null;
};
