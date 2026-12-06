const SAFE_ID_RE = /^[a-z0-9][a-z0-9._:/-]{0,119}$/i;
const SAFE_UNIT_RE = /^[a-z0-9][a-z0-9-]{0,15}$/i;
const SAFE_TOKEN_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const ISO_DATE_EXACT_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const LEGACY_MAILBOX_ROUTES = new Map([
  [
    'great-ocean-gmail',
    Object.freeze({
      channel: 'gmail',
      clientId: 'great-ocean',
      provider: 'track',
      autoMatchCancel: true,
      autoMatchEmailIntake: true,
    }),
  ],
  [
    'namecheap-mail',
    Object.freeze({
      channel: 'namecheap',
      clientId: null,
      provider: null,
      autoMatchCancel: false,
      autoMatchEmailIntake: true,
    }),
  ],
  [
    'namecheap',
    Object.freeze({
      channel: 'namecheap',
      clientId: null,
      provider: null,
      autoMatchCancel: false,
    }),
  ],
  [
    'namecheap-ops',
    Object.freeze({
      channel: 'namecheap',
      clientId: null,
      provider: null,
      autoMatchCancel: false,
    }),
  ],
]);

const MONTHS = new Map([
  ['jan', 1],
  ['january', 1],
  ['feb', 2],
  ['february', 2],
  ['mar', 3],
  ['march', 3],
  ['apr', 4],
  ['april', 4],
  ['may', 5],
  ['jun', 6],
  ['june', 6],
  ['jul', 7],
  ['july', 7],
  ['aug', 8],
  ['august', 8],
  ['sep', 9],
  ['sept', 9],
  ['september', 9],
  ['oct', 10],
  ['october', 10],
  ['nov', 11],
  ['november', 11],
  ['dec', 12],
  ['december', 12],
]);

const MONTH_PATTERN =
  'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';

const ISO_DATE_TEXT_RE = /(?<![0-9a-zA-Z-])(\d{4})-(\d{2})-(\d{2})(?![0-9a-zA-Z-])/g;
const MONTH_DAY_YEAR_RE = new RegExp(
  `\\b(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,\\s*|\\s+)(\\d{4})\\b`,
  'gi',
);
const DAY_MONTH_YEAR_RE = new RegExp(
  `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_PATTERN})\\.?(?:\\s*,\\s*|\\s+)(\\d{4})\\b`,
  'gi',
);
const MONTH_RANGE_RE = new RegExp(
  `\\b(?:${MONTH_PATTERN})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\s*(?:-|–|—|to|through|thru)\\s*\\d{1,2}(?:st|nd|rd|th)?\\b`,
  'gi',
);
const PARTIAL_MONTH_DAY_RE = new RegExp(
  `\\b(?:${MONTH_PATTERN})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`,
  'gi',
);
const NUMERIC_DATE_RE = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/g;
const SHORT_SLASH_DATE_RE = /(?<![0-9/])(\d{1,2})\/(\d{1,2})(?![0-9/])/g;
const RELATIVE_DATE_RE =
  /\b(?:today|tomorrow|yesterday|next\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week)|this\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend))\b/i;

const WORK_ORDER_TEXT_RE = /\b(?:work\s*-?\s*orders?|wo\s*#?\s*[a-z0-9][a-z0-9-]*|go-wo-[a-z0-9-]+)\b/i;
const ARRIVAL_TEXT_RE = /\b(?:arriv(?:al|als|ing)|check\s*-?\s*in|guest\s+stay|reservation|booking)\b/i;
const INSPECTION_TEXT_RE = /\binspections?\b/i;

const CANCEL_TEXT_RE = /\b(?:cancel(?:led|ed|lation|s)?|void(?:ed)?)\b/i;
const CANCEL_NEGATION_OR_CONFLICT_RE =
  /\b(?:(?:do\s+not|don't|not|no\s+longer|never)\s+cancel(?:led|ed|ing|lation)?|uncancel(?:led|ed)?|reinstat(?:e|ed|ing)|reopen(?:ed|ing)?|reschedul(?:e|ed|ing)|postpon(?:e|ed|ing)|moved?\s+to|maybe\s+cancel|might\s+cancel|possibly\s+cancel|pending\s+cancel(?:lation)?|confirm\s+if\s+cancel(?:led|ed)?)\b/i;

const UNIT_TEXT_RE = /\b(?:unit|apt|suite|condo)\s*#?\s*((?=[a-z0-9-]*\d)[a-z0-9][a-z0-9-]{0,15})\b/gi;
const PROPERTY_ID_TEXT_RE = /\bproperty(?:\s+id)?\s*[:#]?\s*([a-z][a-z0-9]*-[a-z0-9-]+)\b/gi;
const PROVIDER_JOB_ID_EXPLICIT_RE =
  /\bprovider\s+job(?:\s+id)?\s*[:#]?\s*([a-z0-9][a-z0-9_-]*-[a-z0-9_-]+)\b/gi;
const PROVIDER_JOB_ID_WO_RE =
  /\b(?:work\s*-?\s*order|wo)(?:\s+id)?\s*[:#]?\s*([a-z]{2,12}-[a-z0-9_-]*\d[a-z0-9_-]*)\b/gi;
const CLIENT_TEXT_RE = /\bclient(?:\s+id\s*[:#]?|\s*[:#])\s*([a-z][a-z0-9-]{1,31})\b/gi;
const NON_TRACK_PROVIDER_RE = /\b(breezeway|turno|operto|guesty|streamline|hostaway)\b/gi;

const NON_CANCEL_ACTIONS = new Set([
  'create',
  'created',
  'assign',
  'assigned',
  'update',
  'updated',
  'complete',
  'completed',
  'confirm',
  'confirmed',
  'notice',
  'reminder',
  'schedule',
  'scheduled',
]);

const KNOWN_KINDS = new Map([
  ['workorder', 'workOrder'],
  ['work_order', 'workOrder'],
  ['work-order', 'workOrder'],
  ['arrival', 'arrival'],
  ['inspection', 'inspection'],
  ['notice', 'other'],
  ['other', 'other'],
]);

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze(value[key]);
    }
  }
  return value;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeSafeId(value) {
  if (typeof value !== 'string') return null;
  if (!SAFE_ID_RE.test(value)) return null;
  return value;
}

function normalizeToken(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (!SAFE_TOKEN_RE.test(trimmed)) return null;
  return trimmed;
}

function normalizeUnit(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value).trim().toUpperCase();
  if (!SAFE_UNIT_RE.test(normalized)) return null;
  return normalized;
}

function formatIsoDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseIsoDateExact(value) {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE_EXACT_RE.exec(value.trim());
  if (!match) return null;
  return formatIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function stripHtml(value) {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&[mn]dash;|&#45;/gi, '-');
}

function collectTextParts(delivery) {
  const parts = [];
  if (typeof delivery.subject === 'string' && delivery.subject.trim()) {
    parts.push(delivery.subject);
  }
  if (typeof delivery.body === 'string' && delivery.body.trim()) {
    parts.push(delivery.body);
  }
  if (typeof delivery.text === 'string' && delivery.text.trim()) {
    parts.push(delivery.text);
  }
  if (typeof delivery.html === 'string' && delivery.html.trim()) {
    parts.push(stripHtml(delivery.html));
  }
  return parts;
}

function collectStructuredField(delivery, keys) {
  const values = [];
  const sources = [delivery];
  if (isPlainObject(delivery.metadata)) {
    sources.push(delivery.metadata);
  }
  for (const source of sources) {
    for (const key of keys) {
      if (Object.hasOwn(source, key) && source[key] !== undefined && source[key] !== null) {
        values.push(source[key]);
      }
    }
  }
  return values;
}

function extractDates(textParts, structuredWorkDates) {
  const validDates = new Set();
  let hasAmbiguousDate = false;
  let hasInvalidDate = false;

  for (const raw of structuredWorkDates) {
    const parsed = parseIsoDateExact(raw);
    if (!parsed) {
      hasInvalidDate = true;
    } else {
      validDates.add(parsed);
    }
  }

  for (const rawPart of textParts) {
    let remaining = rawPart;

    if (MONTH_RANGE_RE.test(remaining)) {
      hasAmbiguousDate = true;
    }
    MONTH_RANGE_RE.lastIndex = 0;

    remaining = remaining.replace(ISO_DATE_TEXT_RE, (full, y, m, d) => {
      const iso = formatIsoDate(Number(y), Number(m), Number(d));
      if (iso) {
        validDates.add(iso);
      } else {
        hasInvalidDate = true;
      }
      return ' ';
    });

    remaining = remaining.replace(MONTH_DAY_YEAR_RE, (full, monthName, day, year) => {
      const month = MONTHS.get(monthName.toLowerCase());
      const iso = formatIsoDate(Number(year), month, Number(day));
      if (iso) {
        validDates.add(iso);
      } else {
        hasInvalidDate = true;
      }
      return ' ';
    });

    remaining = remaining.replace(DAY_MONTH_YEAR_RE, (full, day, monthName, year) => {
      const month = MONTHS.get(monthName.toLowerCase());
      const iso = formatIsoDate(Number(year), month, Number(day));
      if (iso) {
        validDates.add(iso);
      } else {
        hasInvalidDate = true;
      }
      return ' ';
    });

    if (NUMERIC_DATE_RE.test(remaining)) {
      hasAmbiguousDate = true;
    }
    NUMERIC_DATE_RE.lastIndex = 0;

    for (const match of remaining.matchAll(SHORT_SLASH_DATE_RE)) {
      const first = Number(match[1]);
      const second = Number(match[2]);
      if (first >= 1 && first <= 31 && second >= 1 && second <= 31) {
        hasAmbiguousDate = true;
      }
    }

    if (PARTIAL_MONTH_DAY_RE.test(remaining)) {
      hasAmbiguousDate = true;
    }
    PARTIAL_MONTH_DAY_RE.lastIndex = 0;

    if (RELATIVE_DATE_RE.test(remaining)) {
      hasAmbiguousDate = true;
    }
  }

  if (hasInvalidDate) return { status: 'invalid', workDate: null };
  if (hasAmbiguousDate || validDates.size > 1) return { status: 'ambiguous', workDate: null };
  if (validDates.size === 0) return { status: 'missing', workDate: null };
  return { status: 'ok', workDate: [...validDates][0] };
}

function classifyKind(combinedText, structuredKinds) {
  const kinds = new Set();

  for (const raw of structuredKinds) {
    if (typeof raw !== 'string') return 'ambiguous';
    const mapped = KNOWN_KINDS.get(raw.trim().toLowerCase());
    if (!mapped) return 'ambiguous';
    kinds.add(mapped);
  }

  const hasWorkOrderText = WORK_ORDER_TEXT_RE.test(combinedText);
  const hasArrivalText = ARRIVAL_TEXT_RE.test(combinedText);
  const hasInspectionText = INSPECTION_TEXT_RE.test(combinedText);

  if (hasWorkOrderText) kinds.add('workOrder');
  if (hasArrivalText) kinds.add('arrival');
  if (hasInspectionText) kinds.add('inspection');

  if (kinds.size === 0) return 'other';
  if (kinds.size > 1) return 'ambiguous';
  return [...kinds][0];
}

function classifyAction(combinedText, structuredActions) {
  let sawCancelMeta = false;
  let sawNonCancelMeta = false;

  for (const raw of structuredActions) {
    if (typeof raw !== 'string') return 'ambiguous';
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'cancel' || normalized === 'cancelled' || normalized === 'canceled') {
      sawCancelMeta = true;
    } else if (NON_CANCEL_ACTIONS.has(normalized)) {
      sawNonCancelMeta = true;
    } else {
      return 'ambiguous';
    }
  }

  const hasText = combinedText.trim().length > 0;
  const hasCancelText = CANCEL_TEXT_RE.test(combinedText);
  const hasConflictText = CANCEL_NEGATION_OR_CONFLICT_RE.test(combinedText);

  if (hasConflictText) return 'ambiguous';
  if (sawCancelMeta && sawNonCancelMeta) return 'ambiguous';
  if (sawCancelMeta && hasText && !hasCancelText) return 'ambiguous';
  if (sawNonCancelMeta && hasCancelText) return 'ambiguous';
  if (sawCancelMeta || hasCancelText) return 'cancel';
  return 'non-cancel';
}

function extractSingleToken(textMatches, structuredValues, normalizer) {
  const values = new Set();
  for (const raw of structuredValues) {
    const normalized = normalizer(raw);
    if (!normalized) return { status: 'invalid', value: null };
    values.add(normalized);
  }
  for (const raw of textMatches) {
    const normalized = normalizer(raw);
    if (normalized) values.add(normalized);
  }
  if (values.size === 0) return { status: 'missing', value: null };
  if (values.size > 1) return { status: 'ambiguous', value: null };
  return { status: 'ok', value: [...values][0] };
}

function matchAllGroup1(text, regex) {
  const results = [];
  for (const match of text.matchAll(regex)) {
    if (match[1]) results.push(match[1]);
  }
  return results;
}

function buildResult(mailboxId, deliveryId, disposition, summary, proposal = null) {
  return {
    mailboxId,
    deliveryId,
    disposition,
    summary,
    proposal,
  };
}

function isValidJob(job) {
  return (
    isPlainObject(job) &&
    typeof job.id === 'string' &&
    SAFE_ID_RE.test(job.id) &&
    typeof job.clientId === 'string' &&
    SAFE_TOKEN_RE.test(job.clientId.trim().toLowerCase()) &&
    typeof job.propertyId === 'string' &&
    SAFE_TOKEN_RE.test(job.propertyId.trim().toLowerCase()) &&
    normalizeUnit(job.unit) !== null &&
    typeof job.provider === 'string' &&
    SAFE_TOKEN_RE.test(job.provider.trim().toLowerCase()) &&
    typeof job.providerJobId === 'string' &&
    SAFE_TOKEN_RE.test(job.providerJobId.trim().toLowerCase()) &&
    Number.isInteger(job.version) &&
    job.version >= 1 &&
    typeof job.status === 'string' &&
    SAFE_TOKEN_RE.test(job.status.trim().toLowerCase()) &&
    parseIsoDateExact(job.workDate) !== null &&
    typeof job.kind === 'string' &&
    SAFE_TOKEN_RE.test(job.kind.trim().toLowerCase())
  );
}

/**
 * Pure, fail-closed delivery normalization and matching against synthetic/staging jobs.
 * Never leaks raw email headers, addresses, subjects, or body text into its return value.
 */
export function matchDelivery(delivery, jobs) {
  if (!isPlainObject(delivery)) {
    return buildResult(
      'unknown-mailbox',
      'unknown-delivery',
      'review',
      'Held for review: malformed delivery payload.',
    );
  }

  const mailboxId = normalizeSafeId(delivery.mailboxId);
  const deliveryId = normalizeSafeId(delivery.deliveryId);

  if (!mailboxId || !deliveryId) {
    return buildResult(
      mailboxId ?? 'unknown-mailbox',
      deliveryId ?? 'unknown-delivery',
      'review',
      'Held for review: missing or invalid mailbox or delivery identifier.',
    );
  }

  const route = LEGACY_MAILBOX_ROUTES.get(mailboxId);
  if (!route) {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: unrecognized mailbox route.',
    );
  }

  const structuredChannels = collectStructuredField(delivery, ['mailboxProvider', 'channel']);
  for (const rawChannel of structuredChannels) {
    const channel = normalizeToken(rawChannel);
    if (!channel || channel !== route.channel) {
      return buildResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: mailbox channel metadata conflicts with mailbox route.',
      );
    }
  }

  const textParts = collectTextParts(delivery);
  const combinedText = textParts.join('\n');

  const structuredKinds = collectStructuredField(delivery, ['kind', 'eventKind']);
  const structuredActions = collectStructuredField(delivery, ['action', 'intent']);

  if (
    combinedText.trim().length === 0 &&
    structuredKinds.length === 0 &&
    structuredActions.length === 0
  ) {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: delivery contained no readable content.',
    );
  }

  const kind = classifyKind(combinedText, structuredKinds);
  const action = classifyAction(combinedText, structuredActions);

  if (!route.autoMatchCancel) {
    if (action === 'cancel' || action === 'ambiguous' || kind === 'workOrder') {
      return buildResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: Namecheap mailbox delivery mentions a work order or cancellation and cannot auto-match Great Ocean Track.',
      );
    }
    return buildResult(
      mailboxId,
      deliveryId,
      'ignored',
      'Ignored Namecheap mailbox notice outside Great Ocean Track work-order intake.',
    );
  }

  if (kind === 'arrival') {
    if (action === 'non-cancel') {
      return buildResult(
        mailboxId,
        deliveryId,
        'ignored',
        'Ignored Great Ocean Gmail guest arrival notice (not a work order).',
      );
    }
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: guest arrival cancellation is separate from a work order and cannot auto-cancel.',
    );
  }

  if (kind === 'inspection') {
    if (action === 'non-cancel') {
      return buildResult(
        mailboxId,
        deliveryId,
        'ignored',
        'Ignored Great Ocean Gmail inspection notice (not a work order).',
      );
    }
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: inspection cancellation cannot auto-cancel a work order.',
    );
  }

  if (kind === 'other') {
    if (action === 'non-cancel') {
      return buildResult(
        mailboxId,
        deliveryId,
        'ignored',
        'Ignored non-work-order Great Ocean Gmail notice.',
      );
    }
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: cancellation notice did not clearly identify a work order.',
    );
  }

  if (kind === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: delivery mixes arrival, inspection, or work-order signals.',
    );
  }

  if (action === 'non-cancel') {
    return buildResult(
      mailboxId,
      deliveryId,
      'ignored',
      'Ignored non-cancellation Great Ocean Track work-order notification.',
    );
  }

  if (action === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: work-order cancellation intent is ambiguous or negated.',
    );
  }

  const clientMatches = matchAllGroup1(combinedText, CLIENT_TEXT_RE);
  const structuredClients = collectStructuredField(delivery, ['clientId', 'clientHint', 'client']);
  const clientInfo = extractSingleToken(clientMatches, structuredClients, normalizeToken);
  if (clientInfo.status === 'invalid' || clientInfo.status === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: conflicting or invalid client reference.',
    );
  }
  if (clientInfo.status === 'ok' && clientInfo.value !== route.clientId) {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: client reference does not match Great Ocean Gmail mailbox.',
    );
  }

  const providerMatches = matchAllGroup1(combinedText, NON_TRACK_PROVIDER_RE);
  const structuredProviders = collectStructuredField(delivery, ['provider']);
  const providerInfo = extractSingleToken(providerMatches, structuredProviders, normalizeToken);
  if (providerInfo.status === 'invalid' || providerInfo.status === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: conflicting or invalid provider reference.',
    );
  }
  if (providerInfo.status === 'ok' && providerInfo.value !== route.provider) {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: provider reference does not match Great Ocean Track.',
    );
  }

  const dateInfo = extractDates(
    textParts,
    collectStructuredField(delivery, ['workDate']),
  );
  if (dateInfo.status === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: work date is ambiguous across delivery fields.',
    );
  }
  if (dateInfo.status !== 'ok') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: missing or invalid work date.',
    );
  }

  const unitMatches = matchAllGroup1(combinedText, UNIT_TEXT_RE);
  const structuredUnits = collectStructuredField(delivery, ['unit']);
  const unitInfo = extractSingleToken(unitMatches, structuredUnits, normalizeUnit);
  if (unitInfo.status === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: multiple conflicting unit references found.',
    );
  }
  if (unitInfo.status !== 'ok') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: missing or invalid unit reference.',
    );
  }

  const propertyMatches = matchAllGroup1(combinedText, PROPERTY_ID_TEXT_RE);
  const structuredProperties = collectStructuredField(delivery, ['propertyId']);
  const propertyInfo = extractSingleToken(propertyMatches, structuredProperties, normalizeToken);
  if (propertyInfo.status === 'invalid' || propertyInfo.status === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: conflicting or invalid property identifier.',
    );
  }

  const providerJobMatches = [
    ...matchAllGroup1(combinedText, PROVIDER_JOB_ID_EXPLICIT_RE),
    ...matchAllGroup1(combinedText, PROVIDER_JOB_ID_WO_RE),
  ];
  const structuredProviderJobs = collectStructuredField(delivery, ['providerJobId']);
  const providerJobInfo = extractSingleToken(
    providerJobMatches,
    structuredProviderJobs,
    normalizeToken,
  );
  if (providerJobInfo.status === 'invalid' || providerJobInfo.status === 'ambiguous') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: conflicting or invalid provider job identifier.',
    );
  }

  if (!Array.isArray(jobs)) {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: job schedule unavailable for matching.',
    );
  }

  const validJobs = jobs.filter(isValidJob);

  const otherClientIds = new Set(
    validJobs
      .map(job => job.clientId.trim().toLowerCase())
      .filter(id => id.length >= 3 && id !== route.clientId),
  );
  for (const otherClientId of otherClientIds) {
    const escaped = otherClientId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(combinedText)) {
      return buildResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: delivery references another client on the Great Ocean mailbox.',
      );
    }
  }

  const candidates = validJobs.filter(job => {
    if (job.clientId.trim().toLowerCase() !== route.clientId) return false;
    if (job.provider.trim().toLowerCase() !== route.provider) return false;
    if (job.kind !== 'workOrder') return false;
    if (normalizeUnit(job.unit) !== unitInfo.value) return false;
    if (job.workDate !== dateInfo.workDate) return false;
    if (
      propertyInfo.status === 'ok' &&
      job.propertyId.trim().toLowerCase() !== propertyInfo.value
    ) {
      return false;
    }
    if (
      providerJobInfo.status === 'ok' &&
      job.providerJobId.trim().toLowerCase() !== providerJobInfo.value
    ) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      `Held for review: no matching Great Ocean Track work order for unit ${unitInfo.value} on ${dateInfo.workDate}.`,
    );
  }

  if (candidates.length > 1) {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      `Held for review: multiple Great Ocean Track work orders match unit ${unitInfo.value} on ${dateInfo.workDate}.`,
    );
  }

  const matched = candidates[0];
  const providerVersions = collectStructuredField(delivery, ['jobVersion', 'providerJobVersion']);
  if (providerVersions.some(version => !Number.isSafeInteger(version) || version < 1 || version !== matched.providerJobVersion)) {
    return buildResult(mailboxId, deliveryId, 'review', 'Held for review: provider work-order revision does not match.');
  }
  if (matched.status === 'CANCELLED') {
    return buildResult(
      mailboxId,
      deliveryId,
      'ignored',
      `Ignored cancellation: Great Ocean Track work order ${matched.id} is already cancelled.`,
    );
  }

  if (matched.status !== 'SCHEDULED') {
    return buildResult(
      mailboxId,
      deliveryId,
      'review',
      `Held for review: work order ${matched.id} has status ${matched.status} and cannot be auto-cancelled.`,
    );
  }

  return buildResult(
    mailboxId,
    deliveryId,
    'matched',
    `Matched Great Ocean Track work-order cancellation for unit ${unitInfo.value} on ${matched.workDate} (${matched.id}).`,
    {
      jobId: matched.id,
      expectedVersion: matched.version,
      expectedStatus: matched.status,
      workDate: matched.workDate,
      action: 'cancel',
    },
  );
}

const MAX_EMAIL_MESSAGE_LENGTH = 32000;
const MAILBOX_ROUTES = new Map([
  ...LEGACY_MAILBOX_ROUTES,
  ['private-email', Object.freeze({
    channel: 'privateemail',
    clientId: null,
    provider: null,
    autoMatchCancel: false,
    autoMatchEmailIntake: true,
  })],
]);

const EMAIL_UNSUPPORTED_PROVIDER_RE = /\b(turno|operto|guesty|streamline|hostaway)\b/gi;
const EMAIL_BREEZEWAY_RE = /\bbreezeway\b/i;
const EMAIL_TRACK_RE = /\btrack\b|\bgo-wo-[a-z0-9-]+/i;
const EMAIL_BREEZEWAY_CUE_RE = /\b(?:departure\s+clean(?:ing)?|turnover|task)\b/i;

const EMAIL_WORK_ORDER_RE =
  /\b(?:work\s*-?\s*orders?|wo\s*#?\s*[a-z0-9][a-z0-9-]*|go-wo-[a-z0-9-]+|departure\s+clean(?:ing)?|turnover\s+clean(?:ing)?|turnover\s+task|cleaning\s+task|housekeeping\s+task|breezeway\s+task|new\s+clean(?:ing)?|please\s+clean|clean(?:ing)?\s+(?:needed|scheduled|assigned|rescheduled|moved|cancelled|canceled|voided|removed))\b|\bbreezeway\b[\s\S]{0,80}\btask\b|\btask(?:\s+id)?\s*[:#]\s*#?(?:[a-z]{1,8}[\s-])?\d[a-z0-9-]*\b|(?<![a-z0-9])#?bw[\s-]+\d[a-z0-9-]*\b|(?<![a-z0-9])#?bw-\d[a-z0-9-]*\b/i;

const EMAIL_CANCEL_RE = /\b(?:cancel(?:led|ed|lation|s)?|void(?:ed)?|removed)\b/i;
const EMAIL_CANCEL_NEGATION_RE =
  /\b(?:(?:do\s+not|don't|not|no\s+longer|never)\s+cancel(?:led|ed|ing|lation)?|uncancel(?:led|ed)?|reinstat(?:e|ed|ing)|reopen(?:ed|ing)?|maybe\s+cancel|might\s+cancel|possibly\s+cancel|pending\s+cancel(?:lation)?|confirm\s+if\s+cancel(?:led|ed)?)\b/i;
const EMAIL_RESCHEDULE_RE =
  /\b(?:reschedul(?:e|ed|ing)|moved?(?:\s+(?:to|from|back|up))?|date\s+changed?|shifted|postpon(?:e|ed|ing)|new\s+date)\b/i;
const EMAIL_SCHEDULE_RE =
  /\b(?:scheduled|new\s+clean(?:ing)?|new\s+work\s*-?\s*order|new\s+task|departure\s+clean(?:ing)?|turnover\s+clean(?:ing)?|assigned|created|please\s+clean|clean(?:ing)?\s+needed)\b/i;
const BUSINESS_CLEAN_RE = /\b(?:cancel|reschedule|move|schedule|book|arrange|request)(?:\s+\w+){0,4}\s+clean(?:ing)?\b|\bcleaning\s+(?:appointment|request|service|booking)\b/i;
const BUSINESS_SCHEDULE_RE = /\b(?:schedule|book|arrange|request)(?:\s+\w+){0,4}\s+clean(?:ing)?\b|\bcleaning\s+request\b/i;
const BUSINESS_SCHEDULE_NEGATION_RE = /\b(?:do\s+not|don['’]t|never|not)\s+(?:schedule|book|arrange|request|assign|clean)\b/i;

const EMAIL_TASK_JOB_ID_RE =
  /\b(?:breezeway\s+)?task(?:\s+id)?\s*(?:#\s*|:\s*#?)((?:[a-z]{1,8}[\s-])?\d[a-z0-9_-]*)\b/gi;
const EMAIL_BW_JOB_ID_RE = /(?<![a-z0-9])#?(bw[\s-]+\d[a-z0-9-]*)\b/gi;
const EMAIL_GOWO_JOB_ID_RE = /\b(go-wo-[a-z0-9-]+)\b/gi;

function filterMonthDateFalsePositives(matches) {
  return matches.filter(raw => {
    const firstWord = raw.trim().split(/[\s-]+/)[0]?.toLowerCase() ?? '';
    return !MONTHS.has(firstWord);
  });
}

function fnv1a64Hex(input) {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

export function normalizeDeliveryId(rawDeliveryId, mailboxId = 'unknown-mailbox', messageText = '') {
  if (typeof rawDeliveryId === 'string') {
    const unwrapped = rawDeliveryId.trim().replace(/^<+|>+$/g, '').trim();
    if (unwrapped.length > 0) {
      let cleaned = unwrapped
        .replace(/[^a-zA-Z0-9._:/-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '');
      if (cleaned.length > 120) {
        cleaned = `${cleaned.slice(0, 103).replace(/[^a-zA-Z0-9]+$/g, '')}-${fnv1a64Hex(unwrapped)}`;
      }
      if (cleaned.length > 0 && SAFE_ID_RE.test(cleaned)) {
        return cleaned;
      }
    }
  }
  const seed = `${String(mailboxId ?? 'unknown-mailbox')}\n${String(messageText ?? '').trim()}`;
  return `auto-${fnv1a64Hex(seed)}`;
}

export function normalizeProviderJobId(rawValue) {
  if (typeof rawValue !== 'string') return null;
  const stripped = rawValue.trim().replace(/^#+\s*/, '');
  if (!stripped) return null;
  const normalized = stripped
    .replace(/\s+/g, '-')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .slice(0, 64);
  if (!normalized || !SAFE_TOKEN_RE.test(normalized)) return null;
  return normalized;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTokenBoundary(haystack, needle) {
  if (!needle) return false;
  const escaped = escapeRegExp(needle);
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(haystack);
}

function extractDatesAndTransitions(textParts, structuredWorkDates, structuredPreviousDates) {
  const validDates = new Set();
  const transitions = [];
  let hasAmbiguousDate = false;
  let hasInvalidDate = false;

  const parsedStructuredWork = [];
  for (const raw of structuredWorkDates) {
    const parsed = parseIsoDateExact(raw);
    if (!parsed) {
      hasInvalidDate = true;
    } else {
      validDates.add(parsed);
      parsedStructuredWork.push(parsed);
    }
  }

  const parsedStructuredPrev = [];
  for (const raw of structuredPreviousDates) {
    const parsed = parseIsoDateExact(raw);
    if (!parsed) {
      hasInvalidDate = true;
    } else {
      validDates.add(parsed);
      parsedStructuredPrev.push(parsed);
    }
  }

  if (parsedStructuredPrev.length === 1 && parsedStructuredWork.length === 1) {
    transitions.push([parsedStructuredPrev[0], parsedStructuredWork[0]]);
  }

  for (const rawPart of textParts) {
    const tokens = [];
    const registerDate = iso => {
      validDates.add(iso);
      const idx = tokens.length;
      tokens.push(iso);
      return ` __DATE_${idx}__ `;
    };

    let remaining = rawPart;

    if (MONTH_RANGE_RE.test(remaining)) {
      hasAmbiguousDate = true;
    }
    MONTH_RANGE_RE.lastIndex = 0;

    remaining = remaining.replace(ISO_DATE_TEXT_RE, (full, y, m, d) => {
      const iso = formatIsoDate(Number(y), Number(m), Number(d));
      if (iso) return registerDate(iso);
      hasInvalidDate = true;
      return ' ';
    });

    remaining = remaining.replace(MONTH_DAY_YEAR_RE, (full, monthName, day, year) => {
      const month = MONTHS.get(monthName.toLowerCase());
      const iso = formatIsoDate(Number(year), month, Number(day));
      if (iso) return registerDate(iso);
      hasInvalidDate = true;
      return ' ';
    });

    remaining = remaining.replace(DAY_MONTH_YEAR_RE, (full, day, monthName, year) => {
      const month = MONTHS.get(monthName.toLowerCase());
      const iso = formatIsoDate(Number(year), month, Number(day));
      if (iso) return registerDate(iso);
      hasInvalidDate = true;
      return ' ';
    });

    const transitionRegexes = [
      /\bfrom\s+__DATE_(\d+)__\s*(?:to|->|=>|→)\s*__DATE_(\d+)__/gi,
      /\b(?:was|originally|previously)\b[\s\S]{0,60}?__DATE_(\d+)__[\s\S]{0,120}?\b(?:now|to|moved\s+to|rescheduled\s+(?:to|for)|new\s+date(?:\s+is)?)\s*:?\s*__DATE_(\d+)__/gi,
      /__DATE_(\d+)__\s*(?:->|=>|→)\s*__DATE_(\d+)__/g,
      /\bold\s+date\s*:?\s*__DATE_(\d+)__[\s\S]{0,120}?\bnew\s+date\s*:?\s*__DATE_(\d+)__/gi,
    ];
    for (const re of transitionRegexes) {
      for (const match of remaining.matchAll(re)) {
        const fromIso = tokens[Number(match[1])];
        const toIso = tokens[Number(match[2])];
        if (fromIso && toIso) {
          transitions.push([fromIso, toIso]);
        }
      }
    }

    const withoutPlaceholders = remaining.replace(/__DATE_\d+__/g, ' ');

    if (NUMERIC_DATE_RE.test(withoutPlaceholders)) {
      hasAmbiguousDate = true;
    }
    NUMERIC_DATE_RE.lastIndex = 0;

    for (const match of withoutPlaceholders.matchAll(SHORT_SLASH_DATE_RE)) {
      const first = Number(match[1]);
      const second = Number(match[2]);
      if (first >= 1 && first <= 31 && second >= 1 && second <= 31) {
        hasAmbiguousDate = true;
      }
    }

    if (PARTIAL_MONTH_DAY_RE.test(withoutPlaceholders)) {
      hasAmbiguousDate = true;
    }
    PARTIAL_MONTH_DAY_RE.lastIndex = 0;

    if (RELATIVE_DATE_RE.test(withoutPlaceholders)) {
      hasAmbiguousDate = true;
    }
  }

  const uniqueTransitions = [];
  const seenPairs = new Set();
  for (const [prev, next] of transitions) {
    const key = `${prev}->${next}`;
    if (!seenPairs.has(key)) {
      seenPairs.add(key);
      uniqueTransitions.push([prev, next]);
    }
  }

  return {
    validDates: [...validDates],
    transitions: uniqueTransitions,
    hasAmbiguousDate,
    hasInvalidDate,
  };
}

function classifyEmailKind(combinedText, structuredKinds, isBusinessMailbox) {
  const kinds = new Set();

  for (const raw of structuredKinds) {
    if (typeof raw !== 'string') return 'ambiguous';
    const mapped = KNOWN_KINDS.get(raw.trim().toLowerCase());
    if (!mapped) return 'ambiguous';
    kinds.add(mapped);
  }

  if (kinds.size > 1) return 'ambiguous';
  if (kinds.size === 1) return [...kinds][0];

  if (EMAIL_WORK_ORDER_RE.test(combinedText)) return 'workOrder';
  if (ARRIVAL_TEXT_RE.test(combinedText)) return 'arrival';
  if (INSPECTION_TEXT_RE.test(combinedText)) return 'inspection';
  if (isBusinessMailbox && BUSINESS_CLEAN_RE.test(combinedText)) return 'workOrder';
  return 'other';
}

function classifyEmailAction(combinedText, structuredActions, hasDateTransition, isBusinessMailbox) {
  const structuredSet = new Set();
  for (const raw of structuredActions) {
    if (typeof raw !== 'string') return 'ambiguous';
    const norm = raw.trim().toLowerCase();
    if (norm === 'cancel' || norm === 'cancelled' || norm === 'canceled' || norm === 'void' || norm === 'voided') {
      structuredSet.add('cancel');
    } else if (norm === 'reschedule' || norm === 'rescheduled' || norm === 'move' || norm === 'moved') {
      structuredSet.add('reschedule');
    } else if (
      norm === 'schedule' ||
      norm === 'scheduled' ||
      norm === 'create' ||
      norm === 'created' ||
      norm === 'assign' ||
      norm === 'assigned'
    ) {
      structuredSet.add('schedule');
    } else if (NON_CANCEL_ACTIONS.has(norm)) {
      structuredSet.add('other');
    } else {
      return 'ambiguous';
    }
  }

  if (structuredSet.size > 1) return 'ambiguous';
  const structuredIntent = structuredSet.size === 1 ? [...structuredSet][0] : null;

  const hasText = combinedText.trim().length > 0;
  const hasCancelNegation = EMAIL_CANCEL_NEGATION_RE.test(combinedText);
  const hasCancelText = EMAIL_CANCEL_RE.test(combinedText);
  const hasRescheduleText = EMAIL_RESCHEDULE_RE.test(combinedText) || hasDateTransition;
  const hasScheduleText = EMAIL_SCHEDULE_RE.test(combinedText) ||
    (isBusinessMailbox && BUSINESS_SCHEDULE_RE.test(combinedText));

  if (hasCancelNegation) return 'ambiguous';
  if (isBusinessMailbox && BUSINESS_SCHEDULE_NEGATION_RE.test(combinedText)) return 'ambiguous';
  if (hasCancelText && hasRescheduleText) return 'ambiguous';

  let textIntent = 'other';
  if (hasCancelText) {
    textIntent = 'cancel';
  } else if (hasRescheduleText) {
    textIntent = 'reschedule';
  } else if (hasScheduleText) {
    textIntent = 'schedule';
  }

  if (structuredIntent) {
    if (structuredIntent === 'cancel') {
      if (hasText && !hasCancelText) return 'ambiguous';
      return 'cancel';
    }
    if (structuredIntent === 'reschedule') {
      if (hasCancelText) return 'ambiguous';
      return 'reschedule';
    }
    if (structuredIntent === 'schedule') {
      if (hasCancelText || hasRescheduleText) return 'ambiguous';
      return 'schedule';
    }
    if (structuredIntent === 'other') {
      if (hasCancelText || hasRescheduleText) return 'ambiguous';
      return 'other';
    }
  }

  return textIntent;
}

function detectEmailProvider(combinedText, structuredProviders, providerJobId, isBusinessMailbox) {
  const unsupportedMatches = matchAllGroup1(combinedText, EMAIL_UNSUPPORTED_PROVIDER_RE);
  if (unsupportedMatches.length > 0) {
    return { status: 'unsupported', provider: null };
  }

  const structuredValues = new Set();
  for (const raw of structuredProviders) {
    const norm = normalizeToken(raw);
    if (!norm) return { status: 'invalid', provider: null };
    if (norm !== 'breezeway' && norm !== 'track' && !(isBusinessMailbox && norm === 'direct')) {
      return { status: 'unsupported', provider: null };
    }
    structuredValues.add(norm);
  }

  if (structuredValues.size > 1) {
    return { status: 'ambiguous', provider: null };
  }
  if (structuredValues.size === 1) {
    return { status: 'ok', provider: [...structuredValues][0] };
  }

  const mentionsBreezeway = EMAIL_BREEZEWAY_RE.test(combinedText);
  const mentionsTrack =
    EMAIL_TRACK_RE.test(combinedText) ||
    (typeof providerJobId === 'string' && providerJobId.startsWith('go-wo-'));
  const mentionsBreezewayCue = EMAIL_BREEZEWAY_CUE_RE.test(combinedText);

  if (mentionsBreezeway && !mentionsTrack) {
    return { status: 'ok', provider: 'breezeway' };
  }
  if (mentionsTrack && !mentionsBreezeway) {
    return { status: 'ok', provider: 'track' };
  }
  if (isBusinessMailbox) {
    if (mentionsTrack && mentionsBreezeway) return { status: 'ambiguous', provider: null };
    return { status: 'ok', provider: providerJobId?.startsWith('bw-') ? 'breezeway' : 'direct' };
  }
  if (mentionsBreezewayCue) {
    return { status: 'ok', provider: 'breezeway' };
  }
  return { status: 'ok', provider: 'breezeway' };
}

function normalizePropertyRecord(raw) {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : typeof raw._id === 'string' ? raw._id : null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id || !name) return null;
  if (raw.isActive === false || raw.isArchived === true) return null;
  return {
    id,
    name,
    propertyKey: normalizeToken(raw.propertyKey ?? ''),
    unit: normalizeUnit(raw.unit ?? ''),
    clientLabel: typeof raw.clientLabel === 'string' ? raw.clientLabel : '',
    clientId: normalizeToken(raw.clientId ?? ''),
  };
}

function normalizeContextJob(raw) {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : typeof raw._id === 'string' ? raw._id : null;
  const propertyId = typeof raw.propertyId === 'string' ? raw.propertyId : null;
  const workDate = parseIsoDateExact(raw.workDate);
  const status = typeof raw.status === 'string' ? raw.status.trim().toUpperCase() : null;
  if (!id || !propertyId || !workDate || !status) return null;
  return {
    id,
    propertyId,
    propertyKey: normalizeToken(raw.propertyKey ?? ''),
    propertyName: typeof raw.propertyName === 'string' ? raw.propertyName : '',
    clientId: normalizeToken(raw.clientId ?? ''),
    clientLabel: typeof raw.clientLabel === 'string' ? raw.clientLabel : '',
    provider: normalizeToken(raw.provider ?? ''),
    providerJobId: normalizeProviderJobId(raw.providerJobId ?? ''),
    unit: normalizeUnit(raw.unit ?? ''),
    workDate,
    status,
    version: Number.isInteger(raw.version) ? raw.version : 1,
    providerJobVersion: Number.isInteger(raw.providerJobVersion)
      ? raw.providerJobVersion
      : Number.isInteger(raw.version)
        ? raw.version
        : 1,
    kind: typeof raw.kind === 'string' ? raw.kind : 'workOrder',
    intakeSource: typeof raw.intakeSource === 'string' ? raw.intakeSource.toUpperCase() : null,
    linkedInspectionId: raw.linkedInspectionId ? String(raw.linkedInspectionId) : null,
  };
}

function extractUnitFromPropertyName(name) {
  if (typeof name !== 'string') return null;
  const unitMatch = /\b(?:unit|apt|suite|condo)\s*#?\s*((?=[a-z0-9-]*\d)[a-z0-9][a-z0-9-]{0,15})\b/i.exec(name);
  if (unitMatch) return normalizeUnit(unitMatch[1]);
  const stripped = name.replace(/^\[[^\]]+\]\s*/, '').split('·')[0].trim();
  const trailing = /\b(\d[a-z0-9-]{0,7})$/i.exec(stripped);
  if (trailing) return normalizeUnit(trailing[1]);
  return null;
}

function isGreatOceanProperty(property, jobsByPropertyId) {
  if (property.clientId === 'great-ocean') return true;
  if (/great\s*ocean/i.test(property.clientLabel) || /great\s*ocean/i.test(property.name)) {
    return true;
  }
  const propJobs = jobsByPropertyId.get(property.id) ?? [];
  return propJobs.some(
    job => job.clientId === 'great-ocean' || /great\s*ocean/i.test(job.clientLabel),
  );
}

function matchPropertyFromEmail(combinedText, propertyKey, unit, properties, jobsByPropertyId, preferGreatOcean) {
  if (properties.length === 0) return { status: 'missing', property: null };

  // 1. Match by explicit propertyKey
  if (propertyKey) {
    const byKey = properties.filter(prop => {
      if (prop.propertyKey === propertyKey) return true;
      const propJobs = jobsByPropertyId.get(prop.id) ?? [];
      return propJobs.some(job => job.propertyKey === propertyKey);
    });
    if (byKey.length === 1) return { status: 'ok', property: byKey[0] };
    if (byKey.length > 1) return { status: 'ambiguous', property: null };
  }

  // 2. Match by exact or base property name substring (case-insensitive, token-bounded)
  const nameMatches = [];
  for (const prop of properties) {
    const variants = new Set();
    const full = prop.name.trim();
    if (full.length >= 3) variants.add(full);
    const noPrefix = full.replace(/^\[[^\]]+\]\s*/, '').trim();
    if (noPrefix.length >= 3) variants.add(noPrefix);
    const basePart = noPrefix.split('·')[0].trim();
    if (basePart.length >= 3) variants.add(basePart);

    let bestLen = 0;
    for (const variant of variants) {
      if (containsTokenBoundary(combinedText, variant) && variant.length > bestLen) {
        bestLen = variant.length;
      }
    }
    if (bestLen > 0) {
      nameMatches.push({ property: prop, specificity: bestLen });
    }
  }

  if (nameMatches.length > 0) {
    const maxSpecificity = Math.max(...nameMatches.map(m => m.specificity));
    const topMatches = nameMatches.filter(m => m.specificity === maxSpecificity);
    if (topMatches.length === 1) return { status: 'ok', property: topMatches[0].property };
    const goTop = preferGreatOcean
      ? topMatches.filter(m => isGreatOceanProperty(m.property, jobsByPropertyId)) : [];
    if (goTop.length === 1) return { status: 'ok', property: goTop[0].property };
    return { status: 'ambiguous', property: null };
  }

  // 3. Match by unit number (prefer Great Ocean properties, then any unique active property)
  if (unit) {
    const matchesUnit = prop => {
      if (prop.unit === unit) return true;
      if (extractUnitFromPropertyName(prop.name) === unit) return true;
      return containsTokenBoundary(prop.name, unit);
    };
    const unitMatches = properties.filter(matchesUnit);
    if (unitMatches.length === 1) return { status: 'ok', property: unitMatches[0] };
    if (unitMatches.length > 1) {
      const goUnitMatches = preferGreatOcean
        ? unitMatches.filter(prop => isGreatOceanProperty(prop, jobsByPropertyId)) : [];
      if (goUnitMatches.length === 1) return { status: 'ok', property: goUnitMatches[0] };
      return { status: 'ambiguous', property: null };
    }
  }

  return { status: 'missing', property: null };
}

function buildEmailResult(
  mailboxId,
  deliveryId,
  disposition,
  summary,
  options = {},
) {
  const result = {
    mailboxId,
    deliveryId,
    disposition,
    summary,
    proposal: options.proposal ?? null,
  };
  if (options.action) result.action = options.action;
  if (options.provider) result.provider = options.provider;
  return result;
}

/**
 * Pure, fail-closed Great Ocean Gmail and Business Private Email matcher supporting
 * schedule, reschedule, and cancel intents. Never leaks raw email content into its return value.
 */
export function matchWorkOrderEmail(delivery, context = {}) {
  if (!isPlainObject(delivery)) {
    return buildEmailResult(
      'unknown-mailbox',
      normalizeDeliveryId('', 'unknown-mailbox', ''),
      'review',
      'Held for review: malformed delivery payload.',
    );
  }

  const mailboxId = normalizeSafeId(delivery.mailboxId);
  const textParts = collectTextParts(delivery);
  const combinedText = textParts.join('\n');
  const deliveryId = normalizeDeliveryId(
    delivery.deliveryId,
    mailboxId ?? 'unknown-mailbox',
    combinedText,
  );

  if (!mailboxId) {
    return buildEmailResult(
      'unknown-mailbox',
      deliveryId,
      'review',
      'Held for review: missing or invalid mailbox identifier.',
    );
  }

  if (combinedText.length > MAX_EMAIL_MESSAGE_LENGTH) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: email message exceeded maximum supported length.',
    );
  }

  const route = MAILBOX_ROUTES.get(mailboxId);
  if (!route) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: unrecognized mailbox route.',
    );
  }

  const structuredChannels = collectStructuredField(delivery, ['mailboxProvider', 'channel']);
  for (const rawChannel of structuredChannels) {
    const channel = normalizeToken(rawChannel);
    if (!channel || channel !== route.channel) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: mailbox channel metadata conflicts with mailbox route.',
      );
    }
  }

  const structuredKinds = collectStructuredField(delivery, ['kind', 'eventKind']);
  const structuredActions = collectStructuredField(delivery, ['action', 'intent']);

  if (
    combinedText.trim().length === 0 &&
    structuredKinds.length === 0 &&
    structuredActions.length === 0
  ) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: delivery contained no readable content.',
    );
  }

  const dateAnalysis = extractDatesAndTransitions(
    textParts,
    collectStructuredField(delivery, ['workDate']),
    collectStructuredField(delivery, ['previousWorkDate']),
  );

  const isBusinessMailbox = route.clientId === null;
  const inboxLabel = isBusinessMailbox ? 'Business Private Email' : 'Great Ocean Gmail';
  const kind = classifyEmailKind(combinedText, structuredKinds, isBusinessMailbox);
  const action = classifyEmailAction(
    combinedText,
    structuredActions,
    dateAnalysis.transitions.length > 0,
    isBusinessMailbox,
  );

  if (!route.autoMatchEmailIntake) {
    if (
      action === 'cancel' ||
      action === 'reschedule' ||
      action === 'ambiguous' ||
      kind === 'workOrder'
    ) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: Namecheap mailbox delivery mentions a work order or schedule change and cannot auto-match Great Ocean.',
      );
    }
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'ignored',
      'Ignored Namecheap mailbox notice outside Great Ocean work-order intake.',
    );
  }

  if (kind === 'arrival') {
    if (action === 'cancel' || action === 'reschedule' || action === 'ambiguous') {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: guest arrival change is separate from a work order and cannot auto-apply.',
      );
    }
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'ignored',
      `Ignored ${inboxLabel} guest arrival notice (not a work order).`,
    );
  }

  if (kind === 'inspection') {
    if (action === 'cancel' || action === 'reschedule' || action === 'ambiguous') {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: inspection schedule change cannot auto-apply to a cleaning work order.',
      );
    }
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'ignored',
      `Ignored ${inboxLabel} inspection notice (not a work order).`,
    );
  }

  if (kind === 'other') {
    if (action === 'cancel' || action === 'reschedule' || action === 'ambiguous') {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: schedule change notice did not clearly identify a work order or cleaning task.',
      );
    }
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'ignored',
      `Ignored non-work-order ${inboxLabel} notice.`,
    );
  }

  if (kind === 'ambiguous') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: delivery mixes arrival, inspection, or work-order signals.',
    );
  }

  if (action === 'other') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'ignored',
      `Ignored informational ${isBusinessMailbox ? inboxLabel : 'Great Ocean'} work-order notification with no schedule change.`,
    );
  }

  if (action === 'ambiguous') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: work-order action intent is ambiguous, negated, or conflicting.',
    );
  }

  const clientMatches = matchAllGroup1(combinedText, CLIENT_TEXT_RE);
  const structuredClients = collectStructuredField(delivery, ['clientId', 'clientHint', 'client']);
  const clientInfo = extractSingleToken(clientMatches, structuredClients, normalizeToken);
  if (clientInfo.status === 'invalid' || clientInfo.status === 'ambiguous') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: conflicting or invalid client reference.',
    );
  }
  if (!isBusinessMailbox && clientInfo.status === 'ok' && clientInfo.value !== route.clientId) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: client reference does not match Great Ocean Gmail mailbox.',
    );
  }

  const providerJobMatches = [
    ...matchAllGroup1(combinedText, PROVIDER_JOB_ID_EXPLICIT_RE),
    ...matchAllGroup1(combinedText, PROVIDER_JOB_ID_WO_RE),
    ...filterMonthDateFalsePositives(matchAllGroup1(combinedText, EMAIL_TASK_JOB_ID_RE)),
    ...matchAllGroup1(combinedText, EMAIL_BW_JOB_ID_RE),
    ...matchAllGroup1(combinedText, EMAIL_GOWO_JOB_ID_RE),
  ];
  const structuredProviderJobs = collectStructuredField(delivery, ['providerJobId']);
  const providerJobInfo = extractSingleToken(
    providerJobMatches,
    structuredProviderJobs,
    normalizeProviderJobId,
  );
  if (providerJobInfo.status === 'invalid' || providerJobInfo.status === 'ambiguous') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: conflicting or invalid provider job identifier.',
    );
  }
  const providerJobId = providerJobInfo.status === 'ok' ? providerJobInfo.value : null;

  const providerInfo = detectEmailProvider(
    combinedText,
    collectStructuredField(delivery, ['provider']),
    providerJobId,
    isBusinessMailbox,
  );
  if (providerInfo.status !== 'ok' || !providerInfo.provider) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      isBusinessMailbox
        ? 'Held for review: provider is unsupported or conflicting for Business Private Email.'
        : 'Held for review: provider is unsupported or conflicts with Great Ocean Breezeway/Track.',
    );
  }
  const provider = providerInfo.provider;
  const sourceLabel = isBusinessMailbox ? inboxLabel : `Great Ocean ${provider === 'track' ? 'Track' : 'Breezeway'}`;

  const properties = Array.isArray(context?.properties)
    ? context.properties.map(normalizePropertyRecord).filter(Boolean)
    : [];
  const jobs = Array.isArray(context?.jobs)
    ? context.jobs.map(normalizeContextJob).filter(Boolean)
    : [];

  const otherClientIds = new Set(
    (isBusinessMailbox ? [] : jobs)
      .map(job => job.clientId)
      .filter(id => id && id.length >= 3 && id !== route.clientId),
  );
  for (const otherClientId of otherClientIds) {
    if (containsTokenBoundary(combinedText, otherClientId)) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: delivery references another client on the Great Ocean mailbox.',
        { action, provider },
      );
    }
  }

  const jobsByPropertyId = new Map();
  for (const job of jobs) {
    const list = jobsByPropertyId.get(job.propertyId) ?? [];
    list.push(job);
    jobsByPropertyId.set(job.propertyId, list);
  }

  const unitMatches = matchAllGroup1(combinedText, UNIT_TEXT_RE);
  const structuredUnits = collectStructuredField(delivery, ['unit']);
  const unitInfo = extractSingleToken(unitMatches, structuredUnits, normalizeUnit);
  if (unitInfo.status === 'invalid' || unitInfo.status === 'ambiguous') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: multiple conflicting unit references found.',
      { action, provider },
    );
  }
  const extractedUnit = unitInfo.status === 'ok' ? unitInfo.value : null;

  const propertyMatches = matchAllGroup1(combinedText, PROPERTY_ID_TEXT_RE);
  const structuredProperties = collectStructuredField(delivery, ['propertyId', 'propertyKey']);
  const propertyKeyInfo = extractSingleToken(propertyMatches, structuredProperties, normalizeToken);
  if (propertyKeyInfo.status === 'invalid' || propertyKeyInfo.status === 'ambiguous') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: conflicting or invalid property identifier.',
      { action, provider },
    );
  }
  const extractedPropertyKey = propertyKeyInfo.status === 'ok' ? propertyKeyInfo.value : null;

  const propertyMatch = matchPropertyFromEmail(
    combinedText,
    extractedPropertyKey,
    extractedUnit,
    properties,
    jobsByPropertyId,
    !isBusinessMailbox,
  );
  if (propertyMatch.status === 'ambiguous') {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: email matches multiple active properties.',
      { action, provider },
    );
  }
  const matchedProperty = propertyMatch.status === 'ok' ? propertyMatch.property : null;
  const effectiveUnit =
    extractedUnit ??
    matchedProperty?.unit ??
    (matchedProperty ? extractUnitFromPropertyName(matchedProperty.name) : null);

  if (dateAnalysis.hasInvalidDate) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: invalid work date found in email.',
      { action, provider },
    );
  }

  if (dateAnalysis.hasAmbiguousDate) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: work date format is ambiguous or relative.',
      { action, provider },
    );
  }

  const jobMatchesPropertyOrUnit = job => {
    if (matchedProperty && job.propertyId !== matchedProperty.id) return false;
    if (extractedPropertyKey && job.propertyKey && job.propertyKey !== extractedPropertyKey) {
      return false;
    }
    if (effectiveUnit) {
      const jobUnit = job.unit ?? extractUnitFromPropertyName(job.propertyName);
      if (jobUnit && jobUnit !== effectiveUnit) return false;
      if (!matchedProperty && jobUnit !== effectiveUnit) return false;
    }
    return true;
  };

  const isEligibleWorkOrderJob = job => {
    if (job.kind === 'inspection') return false;
    if (isBusinessMailbox) {
      if (!properties.some(property => property.id === job.propertyId)) return false;
      if (provider !== 'direct' && job.provider && job.provider !== provider) return false;
      if (providerJobId && job.providerJobId && job.providerJobId !== providerJobId) return false;
    } else if (job.clientId && job.clientId !== route.clientId) return false;
    return true;
  };

  // --- ACTION: CANCEL ---
  if (action === 'cancel') {
    if (dateAnalysis.validDates.length > 1) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: work date is ambiguous across cancellation notice.',
        { action, provider },
      );
    }
    const workDate = dateAnalysis.validDates[0] ?? null;
    if (!workDate && !providerJobId) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: missing work date and provider job identifier for cancellation.',
        { action, provider },
      );
    }

    let candidates = [];
    if (providerJobId) {
      candidates = jobs.filter(
        job =>
          isEligibleWorkOrderJob(job) &&
          job.providerJobId === providerJobId &&
          (!workDate || job.workDate === workDate) &&
          jobMatchesPropertyOrUnit(job),
      );
      if (candidates.length === 0 && workDate && (matchedProperty || effectiveUnit)) {
        candidates = jobs.filter(
          job =>
            isEligibleWorkOrderJob(job) &&
            (matchedProperty || !job.providerJobId) &&
            job.workDate === workDate &&
            jobMatchesPropertyOrUnit(job),
        );
      }
    } else if (workDate && (matchedProperty || effectiveUnit)) {
      candidates = jobs.filter(
        job =>
          isEligibleWorkOrderJob(job) &&
          job.workDate === workDate &&
          jobMatchesPropertyOrUnit(job),
      );
    }

    if (candidates.length > 1) {
      const scheduledOnly = candidates.filter(
        job => job.status === 'SCHEDULED' && !job.linkedInspectionId,
      );
      if (scheduledOnly.length === 1) {
        candidates = scheduledOnly;
      }
    }

    if (candidates.length === 0) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        `Held for review: no matching ${sourceLabel} work order found to cancel${workDate ? ` on ${workDate}` : ''}.`,
        { action, provider },
      );
    }

    if (candidates.length > 1) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        `Held for review: multiple ${sourceLabel} work orders match this cancellation notice.`,
        { action, provider },
      );
    }

    const matched = candidates[0];
    const providerVersions = collectStructuredField(delivery, ['jobVersion', 'providerJobVersion']);
    if (
      providerVersions.some(
        version => !Number.isSafeInteger(version) || version < 1 || version !== matched.providerJobVersion,
      )
    ) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: provider work-order revision does not match.',
        { action, provider },
      );
    }

    if (matched.status === 'CANCELLED') {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'ignored',
        `Ignored cancellation: ${sourceLabel} work order ${matched.id} is already cancelled.`,
        { action, provider },
      );
    }

    if (matched.status !== 'SCHEDULED' || matched.linkedInspectionId) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        `Held for review: work order ${matched.id} has status ${matched.status} and cannot be auto-cancelled.`,
        { action, provider },
      );
    }

    const resolvedUnit = matched.unit ?? effectiveUnit ?? undefined;
    const unitLabel = resolvedUnit ? `unit ${resolvedUnit}` : matchedProperty?.name ?? 'scheduled property';

    return buildEmailResult(
      mailboxId,
      deliveryId,
      'matched',
      isBusinessMailbox
        ? `Matched ${sourceLabel} cancellation for ${matchedProperty?.name || matched.propertyName || unitLabel} on ${matched.workDate}.`
        : `Matched ${sourceLabel} work-order cancellation for ${unitLabel} on ${matched.workDate} (${matched.id}).`,
      {
        action: 'cancel',
        provider,
        proposal: {
          action: 'cancel',
          jobId: matched.id,
          propertyId: matched.propertyId,
          unit: resolvedUnit,
          workDate: matched.workDate,
          expectedVersion: matched.version,
          expectedStatus: matched.status,
        },
      },
    );
  }

  // --- ACTION: RESCHEDULE ---
  if (action === 'reschedule') {
    let previousWorkDate = null;
    let targetWorkDate = null;

    if (dateAnalysis.transitions.length > 1) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: conflicting reschedule date transitions found.',
        { action, provider },
      );
    }

    if (dateAnalysis.transitions.length === 1) {
      const [fromIso, toIso] = dateAnalysis.transitions[0];
      const extraDates = dateAnalysis.validDates.filter(d => d !== fromIso && d !== toIso);
      if (extraDates.length > 0 || fromIso === toIso) {
        return buildEmailResult(
          mailboxId,
          deliveryId,
          'review',
          'Held for review: reschedule dates are conflicting or unchanged.',
          { action, provider },
        );
      }
      previousWorkDate = fromIso;
      targetWorkDate = toIso;
    } else if (dateAnalysis.validDates.length === 1) {
      targetWorkDate = dateAnalysis.validDates[0];
    } else {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        'Held for review: reschedule notice requires a clear target date (or from/to date pair).',
        { action, provider },
      );
    }

    let candidates = [];
    if (providerJobId) {
      candidates = jobs.filter(
        job =>
          isEligibleWorkOrderJob(job) &&
          job.providerJobId === providerJobId &&
          jobMatchesPropertyOrUnit(job),
      );
    }

    if (candidates.length === 0 && (matchedProperty || effectiveUnit)) {
      const activeScheduled = jobs.filter(
        job =>
          isEligibleWorkOrderJob(job) &&
          job.status === 'SCHEDULED' &&
          !job.linkedInspectionId &&
          jobMatchesPropertyOrUnit(job),
      );
      if (previousWorkDate) {
        candidates = activeScheduled.filter(job => job.workDate === previousWorkDate);
      } else {
        candidates = isBusinessMailbox ? activeScheduled : activeScheduled.filter(job => job.workDate !== targetWorkDate);
      }
    }

    if (candidates.length > 1) {
      const scheduledOnly = candidates.filter(
        job => job.status === 'SCHEDULED' && !job.linkedInspectionId,
      );
      if (scheduledOnly.length === 1) {
        candidates = scheduledOnly;
      }
    }

    if (candidates.length === 0) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        `Held for review: no matching scheduled ${sourceLabel} job found to reschedule to ${targetWorkDate}.`,
        { action, provider },
      );
    }

    if (candidates.length > 1) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        `Held for review: multiple scheduled ${sourceLabel} jobs could match this reschedule to ${targetWorkDate}.`,
        { action, provider },
      );
    }

    const matched = candidates[0];
    if (matched.status !== 'SCHEDULED' || matched.linkedInspectionId) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        `Held for review: job ${matched.id} has status ${matched.status} and cannot be auto-rescheduled.`,
        { action, provider },
      );
    }

    if (matched.workDate === targetWorkDate) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'ignored',
        `Ignored reschedule: ${sourceLabel} job ${matched.id} is already scheduled on ${targetWorkDate}.`,
        { action, provider },
      );
    }

    if (previousWorkDate && matched.workDate !== previousWorkDate) {
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        `Held for review: matched job ${matched.id} is on ${matched.workDate}, not ${previousWorkDate}.`,
        { action, provider },
      );
    }

    const resolvedUnit = matched.unit ?? effectiveUnit ?? undefined;
    const targetLabel = matchedProperty?.name ?? (resolvedUnit ? `unit ${resolvedUnit}` : matched.id);

    return buildEmailResult(
      mailboxId,
      deliveryId,
      'matched',
      `Matched ${sourceLabel} reschedule for ${targetLabel} from ${matched.workDate} to ${targetWorkDate}.`,
      {
        action: 'reschedule',
        provider,
        proposal: {
          action: 'reschedule',
          jobId: matched.id,
          propertyId: matched.propertyId,
          unit: resolvedUnit,
          previousWorkDate: previousWorkDate ?? matched.workDate,
          workDate: targetWorkDate,
          providerJobId: matched.providerJobId ?? providerJobId ?? undefined,
        },
      },
    );
  }

  // --- ACTION: SCHEDULE ---
  if (dateAnalysis.validDates.length !== 1) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      'Held for review: new schedule email requires one unambiguous work date.',
      { action, provider },
    );
  }
  const workDate = dateAnalysis.validDates[0];

  if (!matchedProperty) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'review',
      `Held for review: could not match an active property for ${sourceLabel} clean on ${workDate}.`,
      { action, provider },
    );
  }

  const activeJobs = jobs.filter(
    job => job.status !== 'CANCELLED' && job.kind !== 'inspection',
  );

  if (providerJobId) {
    const existingByProviderId = activeJobs.find(job => job.providerJobId === providerJobId);
    if (existingByProviderId) {
      if (
        existingByProviderId.propertyId === matchedProperty.id &&
        existingByProviderId.workDate === workDate &&
        (!isBusinessMailbox || !existingByProviderId.provider || existingByProviderId.provider === provider)
      ) {
        return buildEmailResult(
          mailboxId,
          deliveryId,
          'ignored',
          `Ignored duplicate schedule: ${sourceLabel} job ${existingByProviderId.id} already exists for ${matchedProperty.name} on ${workDate}.`,
          { action, provider },
        );
      }
      return buildEmailResult(
        mailboxId,
        deliveryId,
        'review',
        isBusinessMailbox
          ? `Held for review: a job with this provider identifier already exists on ${existingByProviderId.workDate} with conflicting details.`
          : `Held for review: provider job ${providerJobId} already exists on ${existingByProviderId.workDate} with conflicting details.`,
        { action, provider },
      );
    }
  }

  const existingSameDate = activeJobs.find(
    job =>
      job.status === 'SCHEDULED' &&
      job.propertyId === matchedProperty.id &&
      job.workDate === workDate &&
      (isBusinessMailbox || job.intakeSource === 'EMAIL' ||
        job.clientId === route.clientId ||
        /great\s*ocean/i.test(job.clientLabel)),
  );
  if (existingSameDate) {
    return buildEmailResult(
      mailboxId,
      deliveryId,
      'ignored',
      `Ignored duplicate schedule: ${sourceLabel} job ${existingSameDate.id} is already scheduled for ${matchedProperty.name} on ${workDate}.`,
      { action, provider },
    );
  }

  const resolvedUnit = effectiveUnit ?? 'MAIN';
  const resolvedPropertyKey =
    extractedPropertyKey ?? matchedProperty.propertyKey ??
    (isBusinessMailbox ? `business-${fnv1a64Hex(matchedProperty.id)}` : `go-${resolvedUnit.toLowerCase()}`);
  const resolvedProviderJobId =
    providerJobId ?? `${isBusinessMailbox ? 'dd' : 'go'}-${provider}-${resolvedPropertyKey}-${workDate}`;

  return buildEmailResult(
    mailboxId,
    deliveryId,
    'matched',
    `Scheduled ${sourceLabel} clean for ${matchedProperty.name} on ${workDate}.`,
    {
      action: 'schedule',
      provider,
      proposal: {
        action: 'schedule',
        propertyId: matchedProperty.id,
        propertyName: matchedProperty.name,
        propertyKey: resolvedPropertyKey,
        unit: resolvedUnit,
        providerJobId: resolvedProviderJobId,
        workDate,
      },
    },
  );
}

export const fixtureDeliveries = deepFreeze([
  {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-20261206-wo6-cancel',
    mailboxProvider: 'gmail',
    receivedAt: '2026-12-04T14:00:00Z',
    from: 'track-notices@synthetic.invalid',
    to: 'greatocean-intake@synthetic.invalid',
    headers: {
      'message-id': '<go-gmail-20261206-wo6-cancel@synthetic.invalid>',
      'x-synthetic-mailbox': 'great-ocean-gmail',
    },
    subject: 'Track Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO go-wo-6)',
    body: 'Synthetic Track notification for client: great-ocean, property: go-507: Work Order go-wo-6 for Unit 507 scheduled on 2026-12-06 has been cancelled. Synthetic note: SYNTHETIC-RAW-DOOR-CODE-4821.',
    metadata: {
      clientId: 'great-ocean',
      propertyId: 'go-507',
      provider: 'track',
      providerJobId: 'go-wo-6',
      unit: '507',
      workDate: '2026-12-06',
      kind: 'workOrder',
      action: 'cancel',
      jobVersion: 1,
    },
  },
  {
    mailboxId: 'namecheap-mail',
    deliveryId: 'nc-mail-20261206-domain-notice',
    mailboxProvider: 'namecheap',
    receivedAt: '2026-12-04T13:10:00Z',
    from: 'billing@namecheap-synthetic.invalid',
    to: 'ops@dazzle-synthetic.invalid',
    headers: {
      'message-id': '<nc-mail-20261206-domain-notice@synthetic.invalid>',
    },
    subject: 'Synthetic Namecheap Domain Auto-Renew Reminder',
    body: 'Synthetic Namecheap mailbox notice: routine domain auto-renewal reminder for synthetic staging account. SYNTHETIC-NC-RAW-TOKEN-1111.',
  },
  {
    mailboxId: 'namecheap-mail',
    deliveryId: 'nc-mail-20261206-wo6-misrouted',
    mailboxProvider: 'namecheap',
    receivedAt: '2026-12-04T13:20:00Z',
    from: 'forwarded@namecheap-synthetic.invalid',
    to: 'ops@dazzle-synthetic.invalid',
    headers: {
      'message-id': '<nc-mail-20261206-wo6-misrouted@synthetic.invalid>',
    },
    subject: 'Fwd: Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO go-wo-6)',
    body: 'Synthetic forwarded cancellation in Namecheap mailbox for property go-507 Unit 507 on 2026-12-06 (WO go-wo-6). SYNTHETIC-NC-MISROUTE-2222.',
  },
  {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-20261206-u507-arrival-notice',
    mailboxProvider: 'gmail',
    receivedAt: '2026-12-04T13:25:00Z',
    from: 'track-notices@synthetic.invalid',
    to: 'greatocean-intake@synthetic.invalid',
    headers: {
      'message-id': '<go-gmail-20261206-u507-arrival-notice@synthetic.invalid>',
    },
    subject: 'Guest Arrival Confirmation - Unit 507 - Dec 6, 2026',
    body: 'Synthetic reservation check-in notice for property go-507 Unit 507 on 2026-12-06. Guest arrival confirmed. SYNTHETIC-GUEST-NAME-3333.',
    metadata: {
      clientId: 'great-ocean',
      propertyId: 'go-507',
      unit: '507',
      workDate: '2026-12-06',
      kind: 'arrival',
      action: 'confirmed',
    },
  },
  {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-20261206-u507-arrival-cancel',
    mailboxProvider: 'gmail',
    receivedAt: '2026-12-04T13:30:00Z',
    from: 'track-notices@synthetic.invalid',
    to: 'greatocean-intake@synthetic.invalid',
    headers: {
      'message-id': '<go-gmail-20261206-u507-arrival-cancel@synthetic.invalid>',
    },
    subject: 'Guest Arrival Cancelled - Unit 507 - Dec 6, 2026',
    body: 'Synthetic reservation arrival for property go-507 Unit 507 on 2026-12-06 was cancelled. Check whether housekeeping schedule needs manual review. SYNTHETIC-ARRIVAL-CANCEL-4444.',
    metadata: {
      clientId: 'great-ocean',
      propertyId: 'go-507',
      unit: '507',
      workDate: '2026-12-06',
      kind: 'arrival',
      action: 'cancel',
    },
  },
  {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-20261206-u507-ambiguous-dates',
    mailboxProvider: 'gmail',
    receivedAt: '2026-12-04T13:35:00Z',
    from: 'track-notices@synthetic.invalid',
    to: 'greatocean-intake@synthetic.invalid',
    headers: {
      'message-id': '<go-gmail-20261206-u507-ambiguous-dates@synthetic.invalid>',
    },
    subject: 'Track Work Order Cancelled - Unit 507 - Dec 6, 2026',
    body: 'Synthetic Track notice for property go-507 Unit 507: work order cancellation mentions both Dec 6, 2026 and Dec 8, 2026. SYNTHETIC-AMBIG-DATE-5555.',
  },
  {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-20261206-u507-slash-date',
    mailboxProvider: 'gmail',
    receivedAt: '2026-12-04T13:40:00Z',
    from: 'track-notices@synthetic.invalid',
    to: 'greatocean-intake@synthetic.invalid',
    headers: {
      'message-id': '<go-gmail-20261206-u507-slash-date@synthetic.invalid>',
    },
    subject: 'Track Work Order Cancelled - Unit 507 - 06/12/2026',
    body: 'Synthetic Track work order cancellation for property go-507 Unit 507 on 06/12/2026 (ambiguous numeric format). SYNTHETIC-SLASH-DATE-6666.',
  },
  {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-20261206-u507-other-client',
    mailboxProvider: 'gmail',
    receivedAt: '2026-12-04T13:45:00Z',
    from: 'track-notices@synthetic.invalid',
    to: 'greatocean-intake@synthetic.invalid',
    headers: {
      'message-id': '<go-gmail-20261206-u507-other-client@synthetic.invalid>',
    },
    subject: 'Breezeway Work Order Cancelled - Unit 507 - Dec 6, 2026 (WO co-6)',
    body: 'Synthetic notice for client: coastal, property: coastal-507: Work Order co-6 for Unit 507 on 2026-12-06 has been cancelled. SYNTHETIC-OTHER-CLIENT-7777.',
    metadata: {
      clientId: 'coastal',
      propertyId: 'coastal-507',
      provider: 'breezeway',
      providerJobId: 'co-6',
      unit: '507',
      workDate: '2026-12-06',
      kind: 'workOrder',
      action: 'cancel',
    },
  },
  {
    mailboxId: 'great-ocean-gmail',
    deliveryId: 'go-gmail-20261206-wo6-created',
    mailboxProvider: 'gmail',
    receivedAt: '2026-12-04T13:50:00Z',
    from: 'track-notices@synthetic.invalid',
    to: 'greatocean-intake@synthetic.invalid',
    headers: {
      'message-id': '<go-gmail-20261206-wo6-created@synthetic.invalid>',
    },
    subject: 'Track Work Order Scheduled - Unit 507 - Dec 6, 2026 (WO go-wo-6)',
    body: 'Synthetic Track notice for client: great-ocean, property: go-507: Work Order go-wo-6 for Unit 507 is scheduled for 2026-12-06. SYNTHETIC-SCHEDULED-8888.',
    metadata: {
      clientId: 'great-ocean',
      propertyId: 'go-507',
      provider: 'track',
      providerJobId: 'go-wo-6',
      unit: '507',
      workDate: '2026-12-06',
      kind: 'workOrder',
      action: 'scheduled',
    },
  },
]);
