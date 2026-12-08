// Per-project label settings for Trace: pure functions, no Forge or network
// code, so they can be unit tested and shared by the engine, the data layer
// and the resolvers.
//
// Trace recognises requirements, tests, safety classes, test results and
// Confluence test records by labels. Teams name these differently, so each
// role can be mapped to one or more labels per Jira project. The defaults are
// the labels Trace has always used, so a project with no saved settings
// behaves exactly as before.
//
// Shape (every value is a non-empty array of labels). Labels keep the case
// the user typed, because Jira label search in JQL can be case-sensitive;
// Trace compares labels case-insensitively (see labelIn).
// Defaults:
//   {
//     requirement: ['req', 'requirement'],  // Jira labels of a software requirement
//     test:        ['test', 'verification'],// Jira labels of a verification test
//     classA:      ['class-a'],             // IEC 62304 safety class labels
//     classB:      ['class-b'],
//     classC:      ['class-c'],
//     pass:        ['result-pass'],         // result labels (Jira issue or Confluence page)
//     fail:        ['result-fail'],
//     testRecord:  ['test-record'],         // Confluence label of a test record page
//   }

export const DEFAULT_SETTINGS = Object.freeze({
  requirement: ['req', 'requirement'],
  test: ['test', 'verification'],
  classA: ['class-a'],
  classB: ['class-b'],
  classC: ['class-c'],
  pass: ['result-pass'],
  fail: ['result-fail'],
  testRecord: ['test-record'],
});

/** Human names of each setting, used in validation messages and the UI. */
export const SETTING_NAMES = {
  requirement: 'Requirement label',
  test: 'Test label',
  classA: 'Safety class A label',
  classB: 'Safety class B label',
  classC: 'Safety class C label',
  pass: 'Pass result label',
  fail: 'Fail result label',
  testRecord: 'Confluence test record label',
};

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS);

// A label we accept: letters, digits and - _ . : only. Jira labels cannot hold
// spaces, and this keeps every label safe to quote inside JQL.
const LABEL = /^[a-z0-9][a-z0-9_.:-]{0,49}$/i;
const MAX_LABELS_PER_SETTING = 5;

// Pairs of settings that must not share a label, or Trace could not tell the
// roles apart (for example a label meaning both "pass" and "fail", or a
// requirement label that is also a safety class label).
const MUST_DIFFER = [
  ['requirement', 'test'], ['pass', 'fail'], ['classA', 'classB'], ['classA', 'classC'], ['classB', 'classC'],
  ...['requirement', 'test'].flatMap((a) => ['pass', 'fail', 'classA', 'classB', 'classC'].map((b) => [a, b])),
];

/** True if label is in list, ignoring case. */
export function labelIn(label, list) {
  const l = String(label).toLowerCase();
  return list.some((w) => String(w).toLowerCase() === l);
}

/** True if any of labels is in list, ignoring case. */
export function anyLabelIn(labels = [], list) {
  return labels.some((l) => labelIn(l, list));
}

/**
 * Split "req, Requirement" or ['req'] into trimmed labels, keeping their case
 * and dropping repeats that differ only in case.
 */
function toLabels(value) {
  const parts = Array.isArray(value) ? value : String(value ?? '').split(',');
  const out = [];
  for (const p of parts.map((x) => String(x).trim()).filter(Boolean)) {
    if (!labelIn(p, out)) out.push(p);
  }
  return out;
}

/**
 * Validate user input and return complete settings.
 * input: an object with any of SETTING_KEYS, each a comma separated string or
 * an array. Missing or empty settings fall back to the default.
 * Throws an Error with a readable message when a label is not allowed.
 */
export function normalizeSettings(input = {}) {
  const out = {};
  for (const key of SETTING_KEYS) {
    const labels = toLabels(input?.[key]);
    if (labels.length === 0) {
      out[key] = [...DEFAULT_SETTINGS[key]];
      continue;
    }
    if (labels.length > MAX_LABELS_PER_SETTING) {
      throw new Error(`${SETTING_NAMES[key]}: at most ${MAX_LABELS_PER_SETTING} labels`);
    }
    const bad = labels.find((l) => !LABEL.test(l));
    if (bad) {
      throw new Error(`${SETTING_NAMES[key]}: "${bad}" is not a valid label (use letters, digits, - _ . : and no spaces)`);
    }
    out[key] = labels;
  }
  for (const [a, b] of MUST_DIFFER) {
    const shared = out[a].find((l) => labelIn(l, out[b]));
    if (shared) throw new Error(`"${shared}" is used for both ${SETTING_NAMES[a]} and ${SETTING_NAMES[b]}`);
  }
  return out;
}

/**
 * Settings as stored, made safe to use: anything stored that no longer
 * validates (or nothing stored) gives the defaults.
 */
export function settingsOrDefault(stored) {
  if (!stored) return normalizeSettings({});
  try {
    return normalizeSettings(stored);
  } catch (e) {
    console.warn(`ignoring invalid stored settings: ${e.message}`);
    return normalizeSettings({});
  }
}

/** True when settings equal the defaults (nothing customised). */
export function isDefault(settings) {
  return settingsFingerprint(settings) === settingsFingerprint(DEFAULT_SETTINGS);
}

/** A stable string for comparing settings, stored with cached results. */
export function settingsFingerprint(settings) {
  const s = settingsOrDefault(settings);
  return SETTING_KEYS.map((k) => `${k}=${s[k].join(',')}`).join(';');
}

/** Every Jira label that marks an issue as one Trace checks. */
export function traceLabels(settings) {
  return [...settings.requirement, ...settings.test];
}

/** The JQL list for traceLabels, e.g. ("req", "test"). Labels are validated above. */
export function traceLabelsJql(settings) {
  return `(${traceLabels(settings).map((l) => `"${l}"`).join(', ')})`;
}

/** Settings as comma separated strings, for text fields in the UI. */
export function settingsToForm(settings) {
  const s = settingsOrDefault(settings);
  return Object.fromEntries(SETTING_KEYS.map((k) => [k, s[k].join(', ')]));
}
