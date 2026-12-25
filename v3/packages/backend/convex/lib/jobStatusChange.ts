export function describeJobStatusChange<Status extends string>(previousStatus: Status, nextStatus: Status) {
  return {
    patch: { status: nextStatus },
    event: { eventType: "JOB_STATUS_UPDATED", metadata: { previousStatus, nextStatus } },
  };
}
