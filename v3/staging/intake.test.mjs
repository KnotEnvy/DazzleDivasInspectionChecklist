import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureDeliveries, matchDelivery } from './intake.mjs';

function makeSeedJobs() {
  const firstJob = {
    id: 'job-6',
    clientId: 'great-ocean',
    propertyId: 'go-507',
    unit: '507',
    provider: 'track',
    providerJobId: 'go-wo-6',
    version: 1,
    providerJobVersion: 1,
    status: 'SCHEDULED',
    workDate: '2026-12-06',
    assignedTo: null,
    kind: 'workOrder',
  };
  return [
    firstJob,
    { ...firstJob, id: 'job-8', workDate: '2026-12-08', providerJobId: 'go-wo-8' },
    {
      ...firstJob,
      id: 'other-6',
      clientId: 'coastal',
      propertyId: 'coastal-507',
      provider: 'breezeway',
      providerJobId: 'co-6',
    },
    {
      ...firstJob,
      id: 'inspection-6',
      unit: '312',
      kind: 'inspection',
      propertyId: 'go-312',
      providerJobId: 'inspection-312',
      assignedTo: 'Synthetic inspector',
    },
  ];
}

function assertResultShape(result) {
  assert.deepEqual(
    Object.keys(result).sort(),
    ['deliveryId', 'disposition', 'mailboxId', 'proposal', 'summary'],
  );
  assert.equal(typeof result.mailboxId, 'string');
  assert.equal(typeof result.deliveryId, 'string');
  assert.ok(['matched', 'review', 'ignored'].includes(result.disposition));
  assert.equal(typeof result.summary, 'string');
  assert.ok(result.summary.length > 0);
  if (result.disposition === 'matched') {
    assert.ok(result.proposal && typeof result.proposal === 'object');
    assert.deepEqual(
      Object.keys(result.proposal).sort(),
      ['action', 'expectedStatus', 'expectedVersion', 'jobId', 'workDate'],
    );
    assert.equal(result.proposal.action, 'cancel');
  } else {
    assert.equal(result.proposal, null);
  }
}

test('fixtureDeliveries[0] matches Great Ocean Gmail Dec 6 2026 unit 507 work-order cancellation', () => {
  const jobs = makeSeedJobs();
  assert.ok(Array.isArray(fixtureDeliveries));
  assert.ok(fixtureDeliveries.length >= 6);
  assert.ok(Object.isFrozen(fixtureDeliveries));

  const result = matchDelivery(fixtureDeliveries[0], jobs);
  assertResultShape(result);
  assert.equal(result.mailboxId, 'great-ocean-gmail');
  assert.equal(result.disposition, 'matched');
  assert.deepEqual(result.proposal, {
    jobId: 'job-6',
    expectedVersion: 1,
    expectedStatus: 'SCHEDULED',
    workDate: '2026-12-06',
    action: 'cancel',
  });
});

test('all fixtureDeliveries have unique (mailboxId, deliveryId) keys and slice(1) never auto-match seed jobs', () => {
  const jobs = makeSeedJobs();
  const seenKeys = new Set();

  for (const [index, delivery] of fixtureDeliveries.entries()) {
    const result = matchDelivery(delivery, jobs);
    assertResultShape(result);

    const key = JSON.stringify([result.mailboxId, result.deliveryId]);
    assert.equal(seenKeys.has(key), false, `duplicate idempotency key at index ${index}: ${key}`);
    seenKeys.add(key);

    if (index === 0) {
      assert.equal(result.disposition, 'matched');
    } else {
      assert.notEqual(
        result.disposition,
        'matched',
        `fixtureDeliveries[${index}] (${delivery.deliveryId}) must not auto-match`,
      );
      assert.equal(result.proposal, null);
    }

    if (delivery.from) assert.match(delivery.from, /\.invalid$/);
    if (delivery.to) assert.match(delivery.to, /\.invalid$/);
  }

  const byId = new Map(
    fixtureDeliveries.map(delivery => [delivery.deliveryId, matchDelivery(delivery, jobs)]),
  );
  assert.equal(byId.get('nc-mail-20261206-domain-notice').disposition, 'ignored');
  assert.equal(byId.get('nc-mail-20261206-wo6-misrouted').disposition, 'review');
  assert.equal(byId.get('go-gmail-20261206-u507-arrival-notice').disposition, 'ignored');
  assert.equal(byId.get('go-gmail-20261206-u507-arrival-cancel').disposition, 'review');
  assert.equal(byId.get('go-gmail-20261206-u507-ambiguous-dates').disposition, 'review');
  assert.equal(byId.get('go-gmail-20261206-u507-slash-date').disposition, 'review');
  assert.equal(byId.get('go-gmail-20261206-u507-other-client').disposition, 'review');
  assert.equal(byId.get('go-gmail-20261206-wo6-created').disposition, 'ignored');
});

test('no raw mail fields, headers, addresses, or body canaries leak into matchDelivery output', () => {
  const jobs = makeSeedJobs();

  for (const delivery of fixtureDeliveries) {
    const result = matchDelivery(delivery, jobs);
    const serialized = JSON.stringify(result);

    assert.equal(serialized.includes('@'), false, 'email address leaked');
    assert.equal(serialized.includes('.invalid'), false, 'raw domain leaked');
    assert.equal(serialized.includes('SYNTHETIC-'), false, 'raw body canary leaked');
    assert.equal(serialized.includes(delivery.subject), false, 'raw subject leaked');
    assert.equal(serialized.includes(delivery.body), false, 'raw body leaked');
    assert.equal(serialized.includes('message-id'), false, 'raw header key leaked');
  }

  const adversarial = {
    mailboxId: 'evil@leak.invalid\nX-Injected: yes',
    deliveryId: '<raw-header-secret@leak.invalid>',
    from: 'secret-sender@leak.invalid',
    to: 'secret-recipient@leak.invalid',
    subject: 'RAW_SUBJECT_SECRET_999',
    body: 'RAW_BODY_SECRET_999 door code 7744',
    html: '<p>RAW_HTML_SECRET_999</p>',
    raw: 'From: raw@leak.invalid\r\n\r\nRAW_MIME_SECRET_999',
  };
  const advResult = matchDelivery(adversarial, jobs);
  assertResultShape(advResult);
  assert.equal(advResult.disposition, 'review');
  const advSerialized = JSON.stringify(advResult);
  for (const forbidden of [
    'evil@leak.invalid',
    'X-Injected',
    'raw-header-secret',
    'secret-sender',
    'RAW_SUBJECT_SECRET_999',
    'RAW_BODY_SECRET_999',
    'RAW_HTML_SECRET_999',
    'RAW_MIME_SECRET_999',
    '7744',
  ]) {
    assert.equal(advSerialized.includes(forbidden), false, `leaked ${forbidden}`);
  }
});

test('matchDelivery is pure, deterministic, and never mutates inputs', () => {
  const jobs = makeSeedJobs();
  const delivery = {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-raw-text-only-wo6',
    subject: 'Track Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO go-wo-6)',
    body: 'Work Order go-wo-6 for property go-507, Unit 507 on 2026-12-06 has been cancelled.',
  };
  const deliverySnapshot = structuredClone(delivery);
  const jobsSnapshot = structuredClone(jobs);

  const first = matchDelivery(delivery, jobs);
  const second = matchDelivery(delivery, jobs);

  assert.deepEqual(first, second);
  assert.deepEqual(delivery, deliverySnapshot);
  assert.deepEqual(jobs, jobsSnapshot);
  assert.equal(first.disposition, 'matched');
  assert.deepEqual(first.proposal, {
    jobId: 'job-6',
    expectedVersion: 1,
    expectedStatus: 'SCHEDULED',
    workDate: '2026-12-06',
    action: 'cancel',
  });
});

test('mailbox separation fails closed for Namecheap, unknown mailboxes, and channel conflicts', () => {
  const jobs = makeSeedJobs();

  const namecheapCancel = matchDelivery(
    {
      mailboxId: 'namecheap-mail',
      deliveryId: 'nc-cancel-attempt',
      subject: 'Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO go-wo-6)',
      body: 'Work Order go-wo-6 for property go-507 Unit 507 on 2026-12-06 cancelled.',
      metadata: {
        clientId: 'great-ocean',
        propertyId: 'go-507',
        provider: 'track',
        providerJobId: 'go-wo-6',
        unit: '507',
        workDate: '2026-12-06',
        kind: 'workOrder',
        action: 'cancel',
      },
    },
    jobs,
  );
  assert.equal(namecheapCancel.disposition, 'review');
  assert.equal(namecheapCancel.proposal, null);

  const unknownMailbox = matchDelivery(
    {
      mailboxId: 'personal-gmail',
      deliveryId: 'unknown-mb-1',
      subject: 'Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO go-wo-6)',
      body: 'Work Order go-wo-6 for Unit 507 on 2026-12-06 cancelled.',
    },
    jobs,
  );
  assert.equal(unknownMailbox.disposition, 'review');
  assert.equal(unknownMailbox.proposal, null);

  const channelConflict = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'channel-conflict-1',
      mailboxProvider: 'namecheap',
      subject: 'Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO go-wo-6)',
      body: 'Work Order go-wo-6 for Unit 507 on 2026-12-06 cancelled.',
    },
    jobs,
  );
  assert.equal(channelConflict.disposition, 'review');
  assert.equal(channelConflict.proposal, null);
});

test('arrival, inspection, and mixed-kind deliveries stay strictly separated from work orders', () => {
  const jobs = [
    ...makeSeedJobs(),
    {
      id: 'arrival-6',
      clientId: 'great-ocean',
      propertyId: 'go-507',
      unit: '507',
      provider: 'track',
      providerJobId: 'go-arr-6',
      version: 1,
      status: 'SCHEDULED',
      workDate: '2026-12-06',
      assignedTo: null,
      kind: 'arrival',
    },
  ];

  // Work-order cancellation ignores the arrival job on the same unit/date and matches job-6.
  const woMatch = matchDelivery(fixtureDeliveries[0], jobs);
  assert.equal(woMatch.disposition, 'matched');
  assert.equal(woMatch.proposal.jobId, 'job-6');

  // Arrival cancellation never matches either job-6 or arrival-6.
  const arrivalCancel = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'arrival-cancel-only',
      subject: 'Guest Arrival Cancelled - Unit 507 - Dec 6, 2026',
      body: 'Reservation check-in for Unit 507 on 2026-12-06 was cancelled.',
    },
    jobs,
  );
  assert.equal(arrivalCancel.disposition, 'review');
  assert.equal(arrivalCancel.proposal, null);

  // Mixed arrival + work order fails closed to review.
  const mixedKind = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'mixed-arrival-wo',
      subject: 'Arrival and Work Order Cancelled - Unit 507 - Dec 6, 2026',
      body: 'Both arrival and work order go-wo-6 for Unit 507 on 2026-12-06 cancelled.',
    },
    jobs,
  );
  assert.equal(mixedKind.disposition, 'review');
  assert.equal(mixedKind.proposal, null);

  // Inspection cancellation fails closed to review.
  const inspectionCancel = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'inspection-cancel',
      subject: 'Inspection Cancelled - Unit 312 - Dec 6, 2026',
      body: 'Inspection for Unit 312 on 2026-12-06 was cancelled.',
    },
    jobs,
  );
  assert.equal(inspectionCancel.disposition, 'review');
  assert.equal(inspectionCancel.proposal, null);

  // Work-order cancellation never auto-cancels an arrival job even when no workOrder job exists.
  const arrivalOnlyJobs = jobs.filter(job => job.kind === 'arrival');
  const noWoMatch = matchDelivery(fixtureDeliveries[0], arrivalOnlyJobs);
  assert.equal(noWoMatch.disposition, 'review');
  assert.equal(noWoMatch.proposal, null);
});

test('ambiguous, partial, relative, conflicting, or invalid dates fail closed to review', () => {
  const jobs = makeSeedJobs();

  const cases = [
    [
      'conflicting-subject-body',
      'Work Order Cancelled - Unit 507 - Dec 6, 2026',
      'Work Order go-wo-6 for Unit 507 on Dec 8, 2026 cancelled.',
      undefined,
    ],
    [
      'conflicting-metadata',
      'Work Order Cancelled - Unit 507 - Dec 6, 2026',
      'Work Order go-wo-6 for Unit 507 on 2026-12-06 cancelled.',
      { workDate: '2026-12-08' },
    ],
    [
      'slash-date-dmy-mdy',
      'Work Order Cancelled - Unit 507 - 06/12/2026',
      'Work Order go-wo-6 for Unit 507 on 06/12/2026 cancelled.',
      undefined,
    ],
    [
      'slash-date-us-ambiguous',
      'Work Order Cancelled - Unit 507 - 12/06/2026',
      'Work Order go-wo-6 for Unit 507 on 12/06/2026 cancelled.',
      undefined,
    ],
    [
      'date-range',
      'Work Order Cancelled - Unit 507 - Dec 6-8, 2026',
      'Work Order go-wo-6 for Unit 507 cancelled.',
      undefined,
    ],
    [
      'partial-missing-year',
      'Work Order Cancelled - Unit 507 - Dec 6',
      'Work Order go-wo-6 for Unit 507 cancelled.',
      undefined,
    ],
    [
      'relative-date',
      'Work Order Cancelled - Unit 507 - tomorrow',
      'Work Order go-wo-6 for Unit 507 cancelled for tomorrow.',
      undefined,
    ],
    [
      'invalid-calendar-date',
      'Work Order Cancelled - Unit 507 - 2026-02-30',
      'Work Order go-wo-6 for Unit 507 on 2026-02-30 cancelled.',
      undefined,
    ],
    [
      'missing-date',
      'Work Order Cancelled - Unit 507',
      'Work Order go-wo-6 for Unit 507 cancelled.',
      undefined,
    ],
  ];

  for (const [id, subject, body, metadata] of cases) {
    const result = matchDelivery(
      {
        mailboxId: 'great-ocean-gmail',
        deliveryId: `date-case-${id}`,
        subject,
        body,
        ...(metadata ? { metadata } : {}),
      },
      jobs,
    );
    assertResultShape(result);
    assert.equal(result.disposition, 'review', `expected review for ${id}`);
    assert.equal(result.proposal, null);
  }

  // Unambiguous consistent formats of the same date match cleanly.
  const consistent = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'date-case-consistent-formats',
      subject: 'Work Order Cancelled - Unit 507 - 6 December 2026',
      body: 'Work Order go-wo-6 for property go-507 Unit 507 on Dec 6, 2026 (2026-12-06) cancelled.',
    },
    jobs,
  );
  assert.equal(consistent.disposition, 'matched');
  assert.equal(consistent.proposal.jobId, 'job-6');
});

test('same-unit client isolation and multi-candidate ambiguity fail closed', () => {
  const jobs = makeSeedJobs();

  // Delivery on Great Ocean Gmail referencing unit 507 without providerJobId uniquely matches great-ocean job-6,
  // ignoring coastal other-6 on the same unit and workDate.
  const scoped = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'scoped-unit-507',
      subject: 'Track Work Order Cancelled - Unit 507 - Dec 6, 2026',
      body: 'Work order for Unit 507 on 2026-12-06 has been cancelled.',
    },
    jobs,
  );
  assert.equal(scoped.disposition, 'matched');
  assert.equal(scoped.proposal.jobId, 'job-6');

  // If delivery text mentions another client ('coastal'), fail closed to review.
  const textOtherClient = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'text-coastal-507',
      subject: 'Work Order Cancelled - Coastal Unit 507 - Dec 6, 2026',
      body: 'Work order for Unit 507 on 2026-12-06 has been cancelled.',
    },
    jobs,
  );
  assert.equal(textOtherClient.disposition, 'review');
  assert.equal(textOtherClient.proposal, null);

  // Two Great Ocean work orders on the same unit and date without disambiguation -> review.
  const duplicateGreatOceanJobs = [
    ...jobs,
    {
      ...jobs[0],
      id: 'job-6b',
      propertyId: 'go-north-507',
      providerJobId: 'go-wo-6b',
    },
  ];
  const ambiguousUnit = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'dup-go-unit-507',
      subject: 'Track Work Order Cancelled - Unit 507 - Dec 6, 2026',
      body: 'Work order for Unit 507 on 2026-12-06 has been cancelled.',
    },
    duplicateGreatOceanJobs,
  );
  assert.equal(ambiguousUnit.disposition, 'review');
  assert.equal(ambiguousUnit.proposal, null);

  // Providing providerJobId + propertyId disambiguates cleanly to job-6.
  const disambiguated = matchDelivery(fixtureDeliveries[0], duplicateGreatOceanJobs);
  assert.equal(disambiguated.disposition, 'matched');
  assert.equal(disambiguated.proposal.jobId, 'job-6');

  // Provider job ID contradicting work date fails closed.
  const conflictingWoId = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'wo8-on-dec6',
      subject: 'Track Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO go-wo-8)',
      body: 'Work Order go-wo-8 for Unit 507 on 2026-12-06 cancelled.',
    },
    jobs,
  );
  assert.equal(conflictingWoId.disposition, 'review');
  assert.equal(conflictingWoId.proposal, null);

  // Conflicting units in subject vs body fails closed.
  const conflictingUnits = matchDelivery(
    {
      mailboxId: 'great-ocean-gmail',
      deliveryId: 'conflicting-units',
      subject: 'Track Work Order Cancelled - Unit 507 - Dec 6, 2026',
      body: 'Work Order go-wo-6 for Unit 312 on 2026-12-06 cancelled.',
    },
    jobs,
  );
  assert.equal(conflictingUnits.disposition, 'review');
  assert.equal(conflictingUnits.proposal, null);
});

test('negated, rescheduled, or contradictory cancel intent fails closed', () => {
  const jobs = makeSeedJobs();

  for (const [id, body, metadata] of [
    ['do-not-cancel', 'Do not cancel Work Order go-wo-6 for Unit 507 on 2026-12-06.', undefined],
    [
      'rescheduled',
      'Work Order go-wo-6 for Unit 507 on 2026-12-06 was rescheduled, not cancelled.',
      undefined,
    ],
    ['reopened', 'Work Order go-wo-6 for Unit 507 on 2026-12-06 cancelled earlier, now reopened.', undefined],
    [
      'meta-conflict',
      'Work Order go-wo-6 for Unit 507 on 2026-12-06 is scheduled.',
      { action: 'cancel', kind: 'workOrder' },
    ],
  ]) {
    const result = matchDelivery(
      {
        mailboxId: 'great-ocean-gmail',
        deliveryId: `intent-${id}`,
        subject: 'Track Work Order Update - Unit 507 - Dec 6, 2026',
        body,
        ...(metadata ? { metadata } : {}),
      },
      jobs,
    );
    assert.equal(result.disposition, 'review', `expected review for ${id}`);
    assert.equal(result.proposal, null);
  }
});

test('job status, version validation, and malformed inputs fail closed safely', () => {
  const baseJobs = makeSeedJobs();

  // Already cancelled -> ignored
  const cancelledJobs = structuredClone(baseJobs);
  cancelledJobs[0].status = 'CANCELLED';
  const alreadyCancelled = matchDelivery(fixtureDeliveries[0], cancelledJobs);
  assert.equal(alreadyCancelled.disposition, 'ignored');
  assert.equal(alreadyCancelled.proposal, null);

  // Non-scheduled active/terminal statuses -> review
  for (const status of ['IN_PROGRESS', 'COMPLETED', 'BLOCKED']) {
    const mutated = structuredClone(baseJobs);
    mutated[0].status = status;
    const result = matchDelivery(fixtureDeliveries[0], mutated);
    assert.equal(result.disposition, 'review', `expected review for status ${status}`);
    assert.equal(result.proposal, null);
  }

  // Bumped version on SCHEDULED job propagates into expectedVersion
  const v2Jobs = structuredClone(baseJobs);
  v2Jobs[0].version = 2;
  const v2Match = matchDelivery(fixtureDeliveries[0], v2Jobs);
  assert.equal(v2Match.disposition, 'matched');
  assert.equal(v2Match.proposal.expectedVersion, 2);

  v2Jobs[0].providerJobVersion = 2;
  const staleDelivery = matchDelivery(fixtureDeliveries[0], v2Jobs);
  assert.equal(staleDelivery.disposition, 'review');
  assert.equal(staleDelivery.proposal, null);

  // Invalid job version -> excluded -> review
  const badVersionJobs = structuredClone(baseJobs);
  badVersionJobs[0].version = 0;
  const badVersion = matchDelivery(fixtureDeliveries[0], badVersionJobs);
  assert.equal(badVersion.disposition, 'review');
  assert.equal(badVersion.proposal, null);

  // Non-array jobs & malformed/empty deliveries -> review
  for (const badDelivery of [
    null,
    undefined,
    'raw',
    42,
    [],
    {},
    { mailboxId: 'great-ocean-gmail' },
    { mailboxId: 'great-ocean-gmail', deliveryId: 'empty-payload' },
  ]) {
    const result = matchDelivery(badDelivery, baseJobs);
    assertResultShape(result);
    assert.equal(result.disposition, 'review');
    assert.equal(result.proposal, null);
  }

  const badJobsResult = matchDelivery(fixtureDeliveries[0], null);
  assertResultShape(badJobsResult);
  assert.equal(badJobsResult.disposition, 'review');
  assert.equal(badJobsResult.proposal, null);
});
