// Trace gap engine: pure functions, no Forge or network code.
//
// Input is a normalised snapshot of a project:
//   issues: [{
//     key, summary, status, labels: [string], description: string,
//     links: [{ key, type, direction: 'outward'|'inward', label }],   // Jira issue links
//     remoteLinks: [{ url, title }],                                  // Jira remote links
//   }]
//   pages (optional): [{ id, title, url }]  known Confluence pages, used for titles
//
// Conventions (kept deliberately simple for v0). Every label below is the
// default; a project can map each role to its own labels (src/settings.js),
// and the functions here take those settings as their last argument:
//   - a requirement carries the label "req", a verification test the label "test"
//   - a test's last result comes from, in order of precedence:
//       1. a Confluence test record page linked from the test (page labels
//          "test-record" plus "result-pass" or "result-fail"); the most recently
//          updated record wins if there are several
//       2. the Jira "Test result" select field (Pass / Fail / Not run)
//       3. the Jira label "result-pass" or "result-fail"
//     The Confluence record wins because it is the signed execution record
//     (objective evidence); the Jira field is a status summary. If the record
//     and the Jira value disagree, Trace raises a RESULT_CONFLICT gap.
//     Snapshot fields: issue.testRecords [{ url, title, result, updated }],
//     issue.resultField ('Pass' | 'Fail' | 'Not run' | null)
//   - a requirement's safety class is the label class-a, class-b or class-c
//   - any issue link between a test and a requirement counts as "verifies"
//   - a design doc is a Confluence page URL (contains "/wiki/") in a remote link
//     or in the requirement's description

import { DEFAULT_SETTINGS, SETTING_KEYS, SETTING_NAMES, isDefault, labelIn, anyLabelIn } from './settings.js';

export const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

// Clause references to IEC 62304:2006+A1:2015. They are guidance for where an
// auditor is likely to look, not legal or regulatory advice.
export const STANDARD = 'IEC 62304:2006+A1:2015';
export const DISCLAIMER =
  'Clause references are guidance to IEC 62304:2006+A1:2015, not legal or regulatory advice. ' +
  'Trace is decision support; a qualified reviewer must confirm traceability and compliance.';

export const GAP_INFO = {
  REQ_NO_TEST: {
    severity: 'high',
    title: 'Requirement has no verification test',
    clause: '5.2 (software requirements must be verifiable) and 5.7.1 (establish tests for software requirements)',
  },
  TEST_FAILED: {
    severity: 'high',
    title: 'Verification test last result failed',
    clause: '5.7.2 and clause 9 (anomalies from testing enter software problem resolution)',
  },
  REQ_NO_DESIGN: {
    severity: 'medium',
    title: 'Requirement has no linked design document',
    clause: '5.1 (development planning: traceability between requirements, design and tests)',
  },
  TEST_NO_REQ: {
    severity: 'medium',
    title: 'Test does not verify any requirement',
    clause: '5.1 (traceability) and 5.7.4 (evaluate software system testing against requirements)',
  },
  RESULT_CONFLICT: {
    severity: 'medium',
    title: 'Test result differs between Jira and the Confluence test record',
    clause: '5.7.5 (record software system test results)',
  },
  TEST_NOT_RUN: {
    severity: 'low',
    title: 'Test has no recorded result',
    clause: '5.7.5 (record software system test results)',
  },
};

// Readiness score: start at 100 and deduct per open gap. A simple, explainable
// heuristic for the dashboard, not a regulatory metric.
export const SCORE_PENALTY = { high: 12, medium: 6, low: 2 };

const CONFLUENCE_URL = /https?:\/\/[^\s"'<>|\]\[)]+\/wiki\/[^\s"'<>|\]\[)]+/g;

// Labels of an issue or page, and "does it carry any of these" (ignoring case).
const lowerLabels = (x) => (x?.labels || []).map((l) => String(l).toLowerCase());
const hasAny = (labels, wanted) => anyLabelIn(labels, wanted);

/** Return 'requirement', 'test' or null for an issue. */
export function classify(issue, settings = DEFAULT_SETTINGS) {
  const labels = lowerLabels(issue);
  if (hasAny(labels, settings.requirement)) return 'requirement';
  if (hasAny(labels, settings.test)) return 'test';
  return null;
}

const normResult = (v) => {
  const t = String(v ?? '').trim().toLowerCase();
  if (['pass', 'passed', 'result-pass'].includes(t)) return 'pass';
  if (['fail', 'failed', 'result-fail'].includes(t)) return 'fail';
  return null;
};

/**
 * The last result of a test and where it came from.
 * Returns { result: 'pass'|'fail'|'not-run', source, record, jiraResult, conflict }.
 */
export function testEvidence(issue, settings = DEFAULT_SETTINGS) {
  const labels = lowerLabels(issue);
  const labelResult = hasAny(labels, settings.fail) ? 'fail' : hasAny(labels, settings.pass) ? 'pass' : null;
  const fieldResult = normResult(issue.resultField);
  const jiraResult = fieldResult || labelResult;
  const jiraSource = fieldResult ? 'Jira field' : labelResult ? 'Jira label' : null;

  const records = (issue.testRecords || []).filter((r) => normResult(r.result));
  records.sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  const record = records[0] || null;
  const recordResult = record ? normResult(record.result) : null;

  if (recordResult) {
    return {
      result: recordResult, source: 'Confluence test record', record, jiraResult,
      conflict: Boolean(jiraResult && jiraResult !== recordResult),
    };
  }
  if (jiraResult) return { result: jiraResult, source: jiraSource, record: null, jiraResult, conflict: false };
  return { result: 'not-run', source: null, record: null, jiraResult: null, conflict: false };
}

/** 'pass' | 'fail' | 'not-run' (see testEvidence for precedence). */
export function testResult(issue, settings = DEFAULT_SETTINGS) {
  return testEvidence(issue, settings).result;
}

/** Safety class 'A' | 'B' | 'C' from a class label (default class-a/b/c), else null. */
export function safetyClass(issue, settings = DEFAULT_SETTINGS) {
  // The first class label on the issue wins, as before settings existed.
  for (const l of lowerLabels(issue)) {
    if (labelIn(l, settings.classA)) return 'A';
    if (labelIn(l, settings.classB)) return 'B';
    if (labelIn(l, settings.classC)) return 'C';
  }
  return null;
}

const STOPWORDS = new Set(('the a an and or of to in on for with when within shall pump software test tests verify verifies ' +
  'requirement confirm is are be by from at as it its this that than over any all each between unit units mg dl min').split(' '));
/** Meaningful words of a text, for matching orphan tests to requirements. */
export function terms(text) {
  return new Set(String(text || '').toLowerCase()
    .replace(/\b[a-z]{2,5}-\d+\b/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .map((w) => w.replace(/(ing|ed|s)$/, '')));
}

/** Extract a document id like SRS-004 or VT-010 from the summary, else the issue key. */
export function docId(issue) {
  const m = /^([A-Z]{2,5}-\d{1,4})\b/.exec(issue.summary || '');
  return m ? m[1] : issue.key;
}

/** Confluence page id from a URL, or null. */
export function pageIdFromUrl(url) {
  const m = /\/pages\/(\d+)/.exec(url || '') || /[?&]pageId=(\d+)/.exec(url || '');
  return m ? m[1] : null;
}

/** All design docs (Confluence pages) a requirement points to, de-duplicated. */
export function designLinks(issue, pages = [], settings = DEFAULT_SETTINGS) {
  const byId = new Map(pages.map((p) => [String(p.id), p]));
  const found = new Map();
  const add = (url, title, via) => {
    const id = pageIdFromUrl(url);
    const k = id || url;
    if (found.has(k)) return;
    const known = id ? byId.get(id) : null;
    if (known && hasAny(lowerLabels(known), settings.testRecord)) return; // a test record is not a design doc
    found.set(k, { url, title: (known && known.title) || title || (id ? `Confluence page ${id}` : url), pageId: id, via });
  };
  for (const r of issue.remoteLinks || []) {
    if (r.url && r.url.includes('/wiki/')) add(r.url, r.title, 'remote link');
  }
  for (const raw of (issue.description || '').match(CONFLUENCE_URL) || []) {
    add(raw.replace(/[.,;:!?]+$/, ''), null, 'description'); // drop sentence punctuation
  }
  return [...found.values()];
}

function makeGap(type, issue, message, relatedKeys = []) {
  const info = GAP_INFO[type];
  return {
    type,
    severity: info.severity,
    title: info.title,
    clause: `${STANDARD} ${info.clause}`,
    issueKey: issue.key,
    docId: docId(issue),
    summary: issue.summary,
    message,
    relatedKeys,
  };
}

/**
 * Analyse a project snapshot.
 * settings: the project's label mapping (src/settings.js); defaults if omitted.
 * Returns { requirements, tests, gaps, summary }.
 */
export function analyze({ issues = [], pages = [] } = {}, settings = DEFAULT_SETTINGS) {
  const byKey = new Map(issues.map((i) => [i.key, i]));
  const kind = new Map(issues.map((i) => [i.key, classify(i, settings)]));

  // Neighbours of an issue that are of a given kind, via any link direction.
  const linked = (issue, wanted) => {
    const keys = new Set();
    for (const l of issue.links || []) {
      if (kind.get(l.key) === wanted) keys.add(l.key);
    }
    return [...keys].map((k) => byKey.get(k));
  };

  const gaps = [];
  const requirements = [];
  const tests = [];

  for (const issue of issues) {
    if (kind.get(issue.key) !== 'test') continue;
    const reqs = linked(issue, 'requirement');
    const ev = testEvidence(issue, settings);
    const result = ev.result;
    const row = {
      key: issue.key, docId: docId(issue), summary: issue.summary, status: issue.status,
      result, resultSource: ev.source, record: ev.record ? { url: ev.record.url, title: ev.record.title, updated: ev.record.updated } : null,
      verifies: reqs.map((r) => r.key),
    };
    tests.push(row);
    if (reqs.length === 0) {
      gaps.push(makeGap('TEST_NO_REQ', issue,
        `${row.docId} (${issue.key}) is not linked to any requirement, so its evidence supports no claim. Link it to the requirement it verifies or retire it.`));
    }
    if (result === 'fail') {
      gaps.push(makeGap('TEST_FAILED', issue,
        `${row.docId} (${issue.key}) last result is FAIL. ${reqs.length ? `Requirement(s) ${reqs.map((r) => r.key).join(', ')} are not verified until it passes or the anomaly is resolved.` : ''}`.trim(),
        reqs.map((r) => r.key)));
    }
    if (ev.conflict) {
      gaps.push(makeGap('RESULT_CONFLICT', issue,
        `${row.docId} (${issue.key}): the Confluence test record says ${ev.result.toUpperCase()} but Jira says ${ev.jiraResult.toUpperCase()}. Trace uses the record; update Jira or re-run the test.`,
        reqs.map((r) => r.key)));
    }
    if (result === 'not-run') {
      gaps.push(makeGap('TEST_NOT_RUN', issue, `${row.docId} (${issue.key}) has no recorded result.`, reqs.map((r) => r.key)));
    }
  }
  const testByKey = new Map(tests.map((t) => [t.key, t]));

  for (const issue of issues) {
    if (kind.get(issue.key) !== 'requirement') continue;
    const reqTests = linked(issue, 'test').map((t) => testByKey.get(t.key));
    const designs = designLinks(issue, pages, settings);
    const id = docId(issue);

    let state;
    if (reqTests.length === 0) state = 'untested';
    else if (reqTests.some((t) => t.result === 'fail')) state = 'failing';
    else if (reqTests.every((t) => t.result === 'pass')) state = 'verified';
    else state = 'pending';

    requirements.push({
      key: issue.key, docId: id, summary: issue.summary, status: issue.status,
      tests: reqTests.map((t) => ({ key: t.key, docId: t.docId, result: t.result, resultSource: t.resultSource })),
      safetyClass: safetyClass(issue, settings),
      designs, state, traced: reqTests.length > 0 && designs.length > 0,
    });

    if (reqTests.length === 0) {
      gaps.push(makeGap('REQ_NO_TEST', issue,
        `${id} (${issue.key}) has no linked verification test. There is no objective evidence that it is met.`));
    }
    if (designs.length === 0) {
      gaps.push(makeGap('REQ_NO_DESIGN', issue,
        `${id} (${issue.key}) does not link to a design document in Confluence, so it cannot be traced into the architecture or detailed design.`));
    }
  }

  gaps.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true }));
  requirements.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  tests.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));

  // Suggested links: an orphan test whose wording matches a requirement,
  // preferring requirements that have no test yet.
  const suggestions = [];
  for (const t of tests.filter((x) => x.verifies.length === 0)) {
    const tTerms = terms(`${byKey.get(t.key).summary} ${byKey.get(t.key).description || ''}`);
    let best = null;
    for (const r of requirements) {
      const shared = [...terms(`${r.summary} ${byKey.get(r.key).description || ''}`)].filter((w) => tTerms.has(w));
      const score = shared.length + (r.state === 'untested' ? 1 : 0);
      if (shared.length >= 3 && (!best || score > best.score)) best = { score, r, shared };
    }
    if (best) {
      suggestions.push({
        testKey: t.key, testDocId: t.docId, reqKey: best.r.key, reqDocId: best.r.docId,
        sharedTerms: best.shared.slice(0, 6), reqUntested: best.r.state === 'untested',
      });
    }
  }

  const byClass = {};
  for (const r of requirements) {
    const c = r.safetyClass || 'Unclassified';
    byClass[c] = byClass[c] || { total: 0, verified: 0, untested: 0, failing: 0 };
    byClass[c].total += 1;
    if (r.state === 'verified') byClass[c].verified += 1;
    if (r.state === 'untested') byClass[c].untested += 1;
    if (r.state === 'failing') byClass[c].failing += 1;
  }

  const count = (sev) => gaps.filter((g) => g.severity === sev).length;
  const verified = requirements.filter((r) => r.state === 'verified').length;
  const untested = requirements.filter((r) => r.state === 'untested');
  const failing = requirements.filter((r) => r.state === 'failing');
  const score = Math.max(0, 100 - gaps.reduce((s, g) => s + SCORE_PENALTY[g.severity], 0));
  const auditReady = requirements.length > 0 && count('high') === 0 && count('medium') === 0;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const parts = [];
  if (untested.length) parts.push(`${plural(untested.length, 'requirement has', 'requirements have')} no verification evidence (${untested.map((r) => `${r.docId} ${r.key}`).join(', ')})`);
  if (failing.length) parts.push(`${plural(failing.length, 'requirement has', 'requirements have')} a failing test (${failing.map((r) => `${r.docId} ${r.key}`).join(', ')})`);
  const otherMedium = gaps.filter((g) => g.severity === 'medium').length;
  if (otherMedium) parts.push(`${plural(otherMedium, 'other traceability gap', 'other traceability gaps')}`);
  const headline = requirements.length === 0
    ? `No requirements found (label work items "${settings.requirement[0]}").`
    : auditReady
      ? `Audit-ready: all ${requirements.length} requirements traced to design and passing tests.`
      : `Not audit-ready: ${parts.join('; ')}.`;
  const summary = {
    requirements: requirements.length,
    tests: tests.length,
    verifiedRequirements: verified,
    untestedRequirements: untested.length,
    failingRequirements: failing.length,
    tracedRequirements: requirements.filter((r) => r.traced).length,
    coveragePercent: requirements.length ? Math.round((verified / requirements.length) * 100) : 0,
    readinessScore: requirements.length ? score : 0,
    gaps: gaps.length,
    high: count('high'),
    medium: count('medium'),
    low: count('low'),
    auditReady,
    headline,
    byClass,
  };
  return { requirements, tests, gaps, suggestions, summary };
}

/** Everything known about one issue, for explanations and the issue panel. */
export function explainIssue(analysis, issueKey) {
  const req = analysis.requirements.find((r) => r.key === issueKey);
  const test = analysis.tests.find((t) => t.key === issueKey);
  const gaps = analysis.gaps.filter((g) => g.issueKey === issueKey || g.relatedKeys.includes(issueKey));
  if (req) return { kind: 'requirement', ...req, gaps };
  if (test) return { kind: 'test', ...test, gaps };
  return { kind: 'other', key: issueKey, gaps: [] };
}

/**
 * Link suggestions that involve one issue: for a requirement, the orphan tests
 * whose wording matches it; for a test, the requirement it seems to verify.
 * These are the suggestions analyze() made, so the sidebar, dashboard and the
 * suggest-links Rovo action always agree.
 */
export function suggestionsFor(analysis, issueKey) {
  return (analysis.suggestions || []).filter((x) => x.testKey === issueKey || x.reqKey === issueKey);
}

// ---------- Confluence matrix rendering ----------

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const STATE_LOZENGE = {
  verified: ['Green', 'VERIFIED'],
  failing: ['Red', 'FAILING'],
  untested: ['Red', 'UNTESTED'],
  pending: ['Yellow', 'PENDING'],
};
const lozenge = (colour, text) =>
  `<ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${colour}</ac:parameter><ac:parameter ac:name="title">${escapeHtml(text)}</ac:parameter></ac:structured-macro>`;

/**
 * Render the traceability matrix as Confluence storage format.
 * meta: { projectKey, siteUrl, generatedAt, settings? }. When the project uses
 * custom labels (settings differ from the defaults), the page lists them so a
 * reader knows how requirements, tests and results were identified.
 */
export function matrixToStorage(analysis, meta) {
  const { summary } = analysis;
  const issueUrl = (k) => `${meta.siteUrl}/browse/${k}`;
  const issueLink = (k, label) => `<a href="${escapeHtml(issueUrl(k))}">${escapeHtml(label || k)}</a>`;
  const verdict = summary.auditReady
    ? `<ac:structured-macro ac:name="tip"><ac:rich-text-body><p><strong>Audit-ready:</strong> no high or medium traceability gaps.</p></ac:rich-text-body></ac:structured-macro>`
    : `<ac:structured-macro ac:name="warning"><ac:rich-text-body><p><strong>${escapeHtml(summary.headline)}</strong></p><p>${summary.high} high and ${summary.medium} medium traceability gaps. Readiness score ${summary.readinessScore}/100.</p></ac:rich-text-body></ac:structured-macro>`;

  const rows = analysis.requirements.map((r) => {
    const tests = r.tests.length
      ? r.tests.map((t) => `${issueLink(t.key, `${t.docId} (${t.key})`)} ${lozenge(t.result === 'pass' ? 'Green' : t.result === 'fail' ? 'Red' : 'Grey', t.result.toUpperCase())}`).join('<br/>')
      : '<em>none</em>';
    const designs = r.designs.length
      ? r.designs.map((d) => `<a href="${escapeHtml(d.url)}">${escapeHtml(d.title)}</a>`).join('<br/>')
      : '<em>none</em>';
    const [c, t] = STATE_LOZENGE[r.state];
    return `<tr><td>${issueLink(r.key, `${r.docId} (${r.key})`)}</td><td>${escapeHtml(r.summary.replace(/^\S+\s/, ''))}</td><td>${designs}</td><td>${tests}</td><td>${lozenge(c, t)}${r.designs.length ? '' : ' ' + lozenge('Yellow', 'NO DESIGN')}</td></tr>`;
  }).join('');

  const gapRows = analysis.gaps.map((g) =>
    `<tr><td>${lozenge(g.severity === 'high' ? 'Red' : g.severity === 'medium' ? 'Yellow' : 'Grey', g.severity.toUpperCase())}</td><td>${issueLink(g.issueKey, `${g.docId} (${g.issueKey})`)}</td><td>${escapeHtml(g.title)}</td><td>${escapeHtml(g.message)}</td><td>${escapeHtml(g.clause)}</td></tr>`).join('');

  const orphans = analysis.tests.filter((t) => t.verifies.length === 0);
  const labelNote = meta.settings && !isDefault(meta.settings)
    ? `<p>Project label settings: ${SETTING_KEYS.map((k) => `${escapeHtml(SETTING_NAMES[k])} <code>${escapeHtml(meta.settings[k].join(', '))}</code>`).join('; ')}.</p>`
    : '';

  return [
    `<p>Generated by <strong>Trace</strong> from Jira project <strong>${escapeHtml(meta.projectKey)}</strong> on ${escapeHtml(meta.generatedAt)}. Regenerate it by asking Trace to build the matrix; manual edits will be overwritten.</p>`,
    ...(labelNote ? [labelNote] : []),
    verdict,
    `<h2>Summary</h2><ul><li>Requirements: ${summary.requirements} (verified ${summary.verifiedRequirements}, coverage ${summary.coveragePercent}%)</li><li>Verification tests: ${summary.tests}</li><li>Gaps: ${summary.gaps} (high ${summary.high}, medium ${summary.medium}, low ${summary.low})</li></ul>`,
    `<h2>Requirement to design to verification</h2>`,
    `<table><tbody><tr><th>Requirement</th><th>Title</th><th>Design document</th><th>Verification tests</th><th>Status</th></tr>${rows}</tbody></table>`,
    `<h2>Gaps</h2>`,
    analysis.gaps.length
      ? `<table><tbody><tr><th>Severity</th><th>Item</th><th>Gap</th><th>Detail</th><th>Reference</th></tr>${gapRows}</tbody></table>`
      : '<p>No gaps found.</p>',
    orphans.length ? `<h2>Tests without a requirement</h2><ul>${orphans.map((t) => `<li>${issueLink(t.key, `${t.docId} (${t.key})`)} ${escapeHtml(t.summary)}</li>`).join('')}</ul>` : '',
    `<p><em>${escapeHtml(DISCLAIMER)}</em></p>`,
  ].join('\n');
}

// ---------- Viewer redaction ----------

/**
 * Hide what a viewer may not see in a cached analysis (which may have been
 * computed as the app). visible: Map of issue key -> summary, read as the
 * viewer. Issues missing from it keep their key and counts but lose their
 * title, SRS/VT id, gap detail and design-doc titles.
 */
export function redactForViewer(analysis, visible) {
  const a = structuredClone(analysis);
  const hidden = (k) => !visible.has(k);
  const HIDDEN = 'Hidden work item (no permission)';
  for (const r of a.requirements) {
    if (hidden(r.key)) {
      Object.assign(r, { summary: HIDDEN, docId: r.key, designs: [], hidden: true });
    } else {
      r.summary = visible.get(r.key);
    }
    for (const t of r.tests) if (hidden(t.key)) t.docId = t.key;
  }
  for (const t of a.tests) {
    if (hidden(t.key)) Object.assign(t, { summary: HIDDEN, docId: t.key, record: null, hidden: true });
    else t.summary = visible.get(t.key);
  }
  for (const g of a.gaps) {
    if (hidden(g.issueKey)) {
      Object.assign(g, { summary: HIDDEN, docId: g.issueKey, message: `${g.issueKey}: details hidden because you do not have permission to view this work item.` });
    }
  }
  a.suggestions = (a.suggestions || []).filter((s) => !hidden(s.testKey) && !hidden(s.reqKey));
  if (a.requirements.some((r) => r.hidden) || a.tests.some((t) => t.hidden)) {
    a.summary = { ...a.summary, headline: a.summary.headline.replace(/\(([^)]*)\)/g, (m, inner) =>
      `(${inner.split(', ').map((part) => (hidden(part.split(' ').pop()) ? part.split(' ').pop() : part)).join(', ')})`) };
  }
  return a;
}

/** Page ids of every design doc and test record in an analysis or item. */
export function pageIdsOf(x) {
  const ids = [];
  for (const r of x.requirements || []) for (const d of r.designs || []) if (d.pageId) ids.push(d.pageId);
  for (const d of x.designs || []) if (d.pageId) ids.push(d.pageId);
  for (const t of x.tests || []) if (t.record?.url) ids.push(pageIdFromUrl(t.record.url));
  if (x.record?.url) ids.push(pageIdFromUrl(x.record.url));
  return ids.filter(Boolean);
}

/**
 * Copy of an analysis (or explained item) with Confluence page titles the
 * viewer can see. titles: Map pageId -> title, read as the viewer. Pages the
 * viewer cannot see keep their Jira link title or page id.
 */
export function applyPageTitles(x, titles) {
  const out = structuredClone(x);
  const fix = (d) => { if (d?.pageId && titles.has(String(d.pageId))) d.title = titles.get(String(d.pageId)); };
  const fixRecord = (rec) => {
    const id = rec?.url && pageIdFromUrl(rec.url);
    if (id && titles.has(id)) rec.title = titles.get(id);
  };
  for (const r of out.requirements || []) (r.designs || []).forEach(fix);
  (out.designs || []).forEach(fix);
  for (const t of out.tests || []) fixRecord(t.record);
  fixRecord(out.record);
  return out;
}
