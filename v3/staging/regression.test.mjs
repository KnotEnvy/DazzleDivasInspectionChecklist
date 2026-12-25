import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateApprovedPayrollShare, calculateCleanerPayroll } from '../packages/backend/convex/lib/finance.ts';
import { calculateInvoiceTotals } from '../packages/backend/convex/lib/invoices.ts';
import { shouldReopenCompletedRoomInspection } from '../packages/backend/convex/lib/inspectionMetrics.ts';
import { getJobDeleteBlockReason } from '../packages/backend/convex/lib/jobDeletion.ts';
import { getPayStubPeriod, summarizePay } from '../apps/web/src/lib/payHistory.ts';
import { getUploadPhotoDimensions, getOptimizedUploadFileName } from '../apps/web/src/lib/photoUploadOptimization.ts';
import { getNextHydratedDraft } from '../apps/web/src/lib/draftHydration.ts';
import { stashPasswordSetupCodeFromUrl, getStoredPasswordSetupCode, clearStoredPasswordSetupCode } from '../apps/web/src/lib/passwordSetupCode.ts';

test('existing cleaner payroll and worker My Pay retain team shares and calendar statements', () => {
  const payrollAmount = calculateCleanerPayroll({ roomComboUnits: 3, perRoomComboRate: 10, unitBonus: 6 });
  const share = calculateApprovedPayrollShare({ payrollAmount, splitCount: 2 });
  assert.equal(share, 18);
  const summary = summarizePay([{ jobId: 'synthetic', comboRooms: 1.5, unitCount: 0.5, payrollAmount: share, paidHours: 2, actualHoursWorked: 1.5 }]);
  assert.equal(summary.totalPay, 18);
  assert.equal(summary.actualHourlyWage, 12);
  for (const [type, start] of [['month', new Date(2026, 11, 1)], ['year', new Date(2026, 0, 1)]]) {
    assert.equal(getPayStubPeriod(type, String(start.getTime())).periodEnd, new Date(2027, 0, 1).getTime());
  }
});

test('existing invoice calculation preserves line amounts and tax', () => {
  assert.deepEqual(calculateInvoiceTotals([{ quantity: 2, rate: 27.50 }, { quantity: 1, rate: 5 }], 5), { subtotal: 60, taxAmount: 3, total: 63 });
});

test('existing cleaner checklist enforces photo minimums and protects linked history', () => {
  const room = { totalTasks: 3, completedTasks: 3, photoCount: 0, requiredPhotoMin: 1 };
  assert.equal(shouldReopenCompletedRoomInspection(room), true);
  assert.equal(shouldReopenCompletedRoomInspection({ ...room, photoCount: 1 }), false);
  assert.ok(getJobDeleteBlockReason({ status: 'CANCELLED', linkedInspectionId: 'fixture-inspection' }));
});

test('existing field helpers retain unsynced notes and prepare resized photo evidence', () => {
  assert.equal(getNextHydratedDraft({ currentDraft: 'local note', lastHydratedDraft: '', nextSourceDraft: 'server note', sourceKeyChanged: false }), 'local note');
  assert.deepEqual(getUploadPhotoDimensions(4000, 3000), { width: 1600, height: 1200 });
  assert.equal(getOptimizedUploadFileName('fixture.heic', 'image/jpeg'), 'fixture.jpg');
});

test('existing password setup stashes a synthetic code, strips it from the URL and clears it', () => {
  const storage = new Map();
  let location;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      location: { href: 'http://127.0.0.1/set-password?code=fixture&next=pay' },
      sessionStorage: { setItem: storage.set.bind(storage), getItem: key => storage.get(key) ?? null, removeItem: storage.delete.bind(storage) },
      history: { replaceState: (_state, _title, url) => { location = url; } },
    } });
    stashPasswordSetupCodeFromUrl();
    assert.equal(location, '/set-password?next=pay');
    assert.equal(getStoredPasswordSetupCode(), 'fixture');
    clearStoredPasswordSetupCode();
    assert.equal(getStoredPasswordSetupCode(), null);
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else delete globalThis.window;
  }
});
