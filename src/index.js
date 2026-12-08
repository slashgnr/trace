// Rovo action handlers for Trace. Each handler loads data (src/data.js), runs
// the pure gap engine (src/trace.js) and returns a compact JSON result that the
// Rovo agent turns into an answer. Errors are returned, not thrown, so the agent
// can explain them to the user instead of failing silently.

import { analyze, explainIssue, DISCLAIMER } from './trace.js';
import { loadIssueContext, cleanProjectKey } from './data.js';
import { checkProject, buildMatrixPage, forViewer, withPageTitles, getSettings, getLinkSuggestions } from './service.js';

export { onIssueChange, recheckConsumer } from './triggers.js';

// Rovo passes action inputs on the payload, and context (such as the issue the
// user is looking at) on payload.context.
function projectKeyFrom(payload) {
  const ctx = payload?.context?.jira || {};
  const fromIssue = (ctx.issueKey || '').split('-')[0];
  return payload?.projectKey || ctx.projectKey || fromIssue || null;
}

function compactGap(g) {
  return { severity: g.severity, issue: g.issueKey, id: g.docId, gap: g.title, detail: g.message, reference: g.clause };
}

function fail(action, e) {
  console.error(`${action} failed: ${e.stack || e.message}`);
  return { ok: false, error: e.message };
}

export async function findGaps(payload) {
  try {
    const key = projectKeyFrom(payload);
    if (!key) return { ok: false, error: 'No project key given. Ask the user which Jira project to check (for example IPMP).' };
    // The project's label settings (defaults if none are saved) drive the check.
    const settings = await getSettings(key);
    const entry = await forViewer(await checkProject(key, { trigger: 'rovo', settings }), settings);
    const a = entry.analysis;
    console.log(`findGaps ${entry.projectKey}: ${a.gaps.length} gaps`);
    return {
      ok: true,
      projectKey: entry.projectKey,
      headline: a.summary.headline,
      summary: a.summary,
      gaps: a.gaps.map(compactGap),
      suggestedLinks: (a.suggestions || []).map((x) => ({
        test: `${x.testDocId} (${x.testKey})`, requirement: `${x.reqDocId} (${x.reqKey})`, sharedTerms: x.sharedTerms,
        note: 'Wording match only; a person must confirm the test really verifies the requirement before linking.',
      })),
      requirements: a.requirements.map((r) => ({ issue: r.key, id: r.docId, class: r.safetyClass, state: r.state, tests: r.tests.map((t) => `${t.key}:${t.result}${t.resultSource ? ` (${t.resultSource})` : ''}`), designs: r.designs.map((d) => d.title) })),
      coverageBySafetyClass: a.summary.byClass,
      disclaimer: DISCLAIMER,
    };
  } catch (e) {
    return fail('findGaps', e);
  }
}

export async function buildMatrix(payload) {
  try {
    const key = projectKeyFrom(payload);
    if (!key) return { ok: false, error: 'No project key given. Ask the user which Jira project to build the matrix for.' };
    const m = await buildMatrixPage(key, payload?.spaceKey);
    return {
      ok: true, projectKey: m.projectKey, spaceKey: m.spaceKey, title: m.title, url: m.url, created: m.created, version: m.version,
      headline: m.analysis.summary.headline, summary: m.analysis.summary, gaps: m.analysis.gaps.map(compactGap), disclaimer: DISCLAIMER,
    };
  } catch (e) {
    return fail('buildMatrix', e);
  }
}

/** Issue key from the action input or the Rovo context, validated. */
function issueKeyFrom(payload) {
  const issueKey = String(payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(issueKey)) return null;
  cleanProjectKey(issueKey.split('-')[0]);
  return issueKey;
}

const SUGGESTION_NOTE =
  'Wording match only, not proof. A person must confirm the test really verifies the requirement, then link the two ' +
  "work items with Jira's own Link work item form. Trace never creates links.";

/**
 * Read-only: link suggestions for a requirement or test (orphan tests whose
 * wording matches a requirement), the same ones the issue sidebar shows.
 */
export async function suggestLinks(payload) {
  try {
    const issueKey = issueKeyFrom(payload);
    if (!issueKey) return { ok: false, error: 'Give a Jira issue key such as IPMP-9.' };
    const r = await getLinkSuggestions(issueKey);
    console.log(`suggestLinks ${issueKey}: ${r.kind}, ${r.suggestions.length} suggestion(s)`);
    if (r.kind === 'other') {
      return {
        ok: true, issue: issueKey, kind: 'other', suggestions: [],
        message: `${issueKey} is not a requirement or verification test under this project's Trace labels, or you cannot see it.`,
      };
    }
    return {
      ok: true,
      issue: issueKey,
      kind: r.kind,
      checkedAt: r.checkedAt,
      suggestions: r.suggestions.map((x) => ({
        test: `${x.testDocId} (${x.testKey})`,
        requirement: `${x.reqDocId} (${x.reqKey})`,
        sharedTerms: x.sharedTerms,
        requirementHasNoTest: x.reqUntested,
        confidence: SUGGESTION_NOTE,
      })),
      message: r.suggestions.length ? SUGGESTION_NOTE : `No link suggestions for ${issueKey}.`,
    };
  } catch (e) {
    return fail('suggestLinks', e);
  }
}

export async function explainRequirement(payload) {
  try {
    const issueKey = String(payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(issueKey)) return { ok: false, error: 'Give a Jira issue key such as IPMP-9.' };
    const settings = await getSettings(cleanProjectKey(issueKey.split('-')[0]));
    const snapshot = await loadIssueContext(issueKey, 'user', settings);
    const e = await withPageTitles(explainIssue(analyze(snapshot, settings), snapshot.focusKey));
    const focus = snapshot.issues[0];
    return {
      ok: true,
      issue: focus.key,
      summary: focus.summary,
      status: focus.status,
      description: focus.description.slice(0, 1500),
      kind: e.kind,
      state: e.state,
      result: e.result,
      resultSource: e.resultSource,
      testRecord: e.record,
      tests: e.tests,
      verifies: e.verifies,
      designs: e.designs?.map((d) => ({ title: d.title, url: d.url, via: d.via })),
      gaps: e.gaps.map(compactGap),
      disclaimer: DISCLAIMER,
    };
  } catch (e) {
    return fail('explainRequirement', e);
  }
}
