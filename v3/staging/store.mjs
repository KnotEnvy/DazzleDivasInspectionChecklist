import { randomUUID } from 'node:crypto';
import { describeJobStatusChange } from '../packages/backend/convex/lib/jobStatusChange.ts';
import { fixtureDeliveries, matchDelivery } from './intake.mjs';

export class StageError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const firstJob = { id: 'job-6', clientId: 'great-ocean', propertyId: 'go-507', unit: '507', provider: 'track', providerJobId: 'go-wo-6', providerJobVersion: 1, version: 1, status: 'SCHEDULED', workDate: '2026-12-06', assignedTo: null, kind: 'workOrder' };
export const seedJobs = [firstJob,
  { ...firstJob, id: 'job-8', workDate: '2026-12-08', providerJobId: 'go-wo-8' },
  { ...firstJob, id: 'other-6', clientId: 'coastal', propertyId: 'coastal-507', provider: 'breezeway', providerJobId: 'co-6' },
  { ...firstJob, id: 'inspection-6', unit: '312', kind: 'inspection', propertyId: 'go-312', providerJobId: 'inspection-312', assignedTo: 'Synthetic inspector' },
];

function requireRole(actor, roles) {
  if (!actor) throw new StageError(401, 'Select a synthetic session first.');
  if (!roles.includes(actor.role)) throw new StageError(403, 'This persona cannot access that operation.');
}

const reviewers = ['owner', 'admin'];
const proposers = [...reviewers, 'agent'];
const identityFields = ['clientId', 'propertyId', 'provider', 'providerJobId', 'providerJobVersion', 'unit', 'kind'];

export function createStore(jobs = structuredClone(seedJobs)) {
  const inbox = new Map();
  const deliveries = new Map();
  const proposals = new Map();
  const history = [];
  function audit(actor, action, fields) {
    history.push({ actorId: actor.id, action, at: new Date().toISOString(), ...fields });
  }
  function ingest(delivery) {
    const facts = matchDelivery(delivery, jobs);
    const key = JSON.stringify([facts.mailboxId, facts.deliveryId]);
    if (deliveries.has(key)) return { inboxId: deliveries.get(key), duplicate: true };
    const id = randomUUID();
    const job = facts.proposal && jobs.find(candidate => candidate.id === facts.proposal.jobId);
    const expectedIdentity = job && Object.fromEntries(identityFields.map(field => [field, job[field]]));
    inbox.set(id, { ...facts, id, expectedIdentity });
    deliveries.set(key, id);
    return { inboxId: id, duplicate: false };
  }
  for (const sample of fixtureDeliveries.slice(1)) ingest(sample);
  return {
    view(actor) {
      requireRole(actor, proposers);
      const agent = actor.role === 'agent';
      return {
        jobs: agent ? [] : jobs.map(({ id, unit, workDate, status, assignedTo, kind }) => ({ id, unit, workDate, status, assignedTo, kind })),
        inbox: [...inbox.values()].filter(row => !agent || row.disposition === 'matched').map(({ id, summary, disposition }) => ({ id, summary, disposition })),
        proposals: [...proposals.values()].map(({ id, jobId, expectedVersion, workDate, status }) => ({ id, jobId, expectedVersion, workDate, status })),
        history: agent ? [] : structuredClone(history),
      };
    },
    intake(actor, sample) {
      requireRole(actor, reviewers);
      if (sample !== 'cancel-507') throw new StageError(400, 'Unknown synthetic delivery.');
      const result = ingest(fixtureDeliveries[0]);
      if (!result.duplicate) audit(actor, 'DELIVERY_RECEIVED', { inboxId: result.inboxId });
      return result;
    },
    propose(actor, inboxId) {
      requireRole(actor, proposers);
      const row = inbox.get(inboxId);
      if (row?.disposition !== 'matched' || row.proposal?.action !== 'cancel' || !row.expectedIdentity) throw new StageError(409, 'A matched cancellation is required.');
      const previous = [...proposals.values()].find(proposal => proposal.inboxId === inboxId || (proposal.jobId === row.proposal.jobId && proposal.expectedVersion === row.proposal.expectedVersion));
      if (previous) return { proposalId: previous.id, duplicate: true };
      const id = randomUUID();
      const proposal = { ...row.proposal, expectedIdentity: row.expectedIdentity, id, inboxId, status: 'pending' };
      proposals.set(id, proposal);
      audit(actor, 'CHANGE_PROPOSED', { proposalId: id, jobId: proposal.jobId, inboxId, mailboxId: row.mailboxId, deliveryId: row.deliveryId });
      return { proposalId: id, duplicate: false };
    },
    approve(actor, proposalId) {
      requireRole(actor, reviewers);
      const proposal = proposals.get(proposalId);
      if (!proposal) throw new StageError(404, 'Proposal not found.');
      if (proposal.status !== 'pending') throw new StageError(409, 'Proposal is no longer pending.');
      const job = jobs.find(candidate => candidate.id === proposal.jobId);
      if (!job || job.version !== proposal.expectedVersion || job.status !== 'SCHEDULED' || job.status !== proposal.expectedStatus || job.workDate !== proposal.workDate || identityFields.some(field => job[field] !== proposal.expectedIdentity[field])) {
        proposal.status = 'stale';
        audit(actor, 'STALE_APPROVAL_REJECTED', { jobId: proposal.jobId, proposalId });
        throw new StageError(409, 'Job changed; cancellation was not applied.');
      }
      const change = describeJobStatusChange(job.status, 'CANCELLED');
      Object.assign(job, change.patch, { version: job.version + 1 });
      proposal.status = 'approved';
      audit(actor, change.event.eventType, { jobId: job.id, proposalId, ...change.event, previousVersion: proposal.expectedVersion, nextVersion: job.version });
      return { proposalId, status: 'approved' };
    },
  };
}
