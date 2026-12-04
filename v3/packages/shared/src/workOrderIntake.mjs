const SAFE_ID_RE = /^[a-z0-9][a-z0-9._:/-]{0,119}$/i;
const SAFE_UNIT_RE = /^[a-z0-9][a-z0-9-]{0,15}$/i;
const SAFE_TOKEN_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const ISO_DATE_EXACT_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MAILBOX_ROUTES = new Map([
  [
    'great-ocean-gmail',
    Object.freeze({
      channel: 'gmail',
      clientId: 'great-ocean',
      provider: 'track',
      autoMatchCancel: true,
    }),
  ],
  [
    'namecheap-mail',
    Object.freeze({
      channel: 'namecheap',
      clientId: null,
      provider: null,
      autoMatchCancel: false,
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

  const route = MAILBOX_ROUTES.get(mailboxId);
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
