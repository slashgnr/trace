import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze, classify, testResult, testEvidence, safetyClass, docId, designLinks, pageIdFromUrl, explainIssue,
  matrixToStorage, escapeHtml, redactForViewer,
} from '../src/trace.js';
import { REQUIREMENTS, TESTS, DESIGN_PAGES } from '../scripts/seed-data.js';

const SITE = 'https://example.atlassian.net';
const failedClause = (a) => a.gaps.find((g) => g.type === 'TEST_FAILED').clause;

// Build the same snapshot the seed script creates, in the engine's input shape.
function seededSnapshot() {
  const pageId = Object.fromEntries(DESIGN_PAGES.map((p, i) => [p.id, String(1000 + i)]));
  const pageUrl = (id) => `${SITE}/wiki/spaces/IPMP/pages/${pageId[id]}`;
  const keyOf = {};
  REQUIREMENTS.forEach((r, i) => { keyOf[r.id] = `IPMP-${i + 1}`; });
  TESTS.forEach((t, i) => { keyOf[t.id] = `IPMP-${REQUIREMENTS.length + i + 1}`; });

  const issues = [];
  for (const r of REQUIREMENTS) {
    issues.push({
      key: keyOf[r.id], summary: `${r.id} ${r.title}`, status: 'To Do', labels: ['req', `class-${r.cls.toLowerCase()}`],
      description: r.text + (r.designVia === 'description' ? `\nDesign: ${pageUrl(r.design)}` : ''),
      remoteLinks: r.designVia === 'remote' ? [{ url: pageUrl(r.design), title: r.design }] : [],
      links: TESTS.filter((t) => t.verifies.includes(r.id)).map((t) => ({ key: keyOf[t.id], type: 'Verifies', direction: 'inward' })),
    });
  }
  for (const t of TESTS) {
    issues.push({
      key: keyOf[t.id], summary: `${t.id} ${t.title}`, status: 'Done', labels: ['test'],
      description: t.text, remoteLinks: [],
      resultField: t.source === 'field' ? (t.result === 'fail' ? 'Fail' : 'Pass') : null,
      testRecords: t.source === 'record' ? [{ url: `${SITE}/wiki/spaces/IPMP/pages/9${t.id.slice(3)}`, title: `${t.id} Test Record`, result: t.result, updated: '2026-11-28T10:00:00Z' }] : [],
      links: t.verifies.map((r) => ({ key: keyOf[r], type: 'Verifies', direction: 'outward' })),
    });
  }
  const pages = DESIGN_PAGES.map((p) => ({ id: pageId[p.id], title: p.title, url: pageUrl(p.id) }));
  return { issues, pages, keyOf };
}

test('classify, testResult and docId read labels and summaries', () => {
  assert.equal(classify({ labels: ['req'] }), 'requirement');
  assert.equal(classify({ labels: ['Test'] }), 'test');
  assert.equal(classify({ labels: ['bug'] }), null);
  assert.equal(testResult({ labels: ['result-fail'] }), 'fail');
  assert.equal(testResult({ labels: ['result-pass'] }), 'pass');
  assert.equal(testResult({ labels: [] }), 'not-run');
  assert.equal(docId({ key: 'X-1', summary: 'SRS-004 Occlusion' }), 'SRS-004');
  assert.equal(docId({ key: 'X-1', summary: 'no id here' }), 'X-1');
});

test('designLinks finds remote links and description URLs, de-duplicated', () => {
  const url = `${SITE}/wiki/spaces/IPMP/pages/42/Some+Page`;
  const links = designLinks({
    remoteLinks: [{ url, title: 'Remote title' }, { url: 'https://github.com/x', title: 'code' }],
    description: `See ${url} and ${SITE}/wiki/spaces/IPMP/pages/43.`,
  }, [{ id: '43', title: 'Known page' }]);
  assert.equal(links.length, 2);
  assert.equal(links[0].title, 'Remote title');
  assert.equal(links[1].title, 'Known page');
  assert.equal(links[1].url.endsWith('/43'), true, 'trailing full stop is not part of the URL');
  assert.equal(pageIdFromUrl(`${SITE}/wiki/pages/viewpage.action?pageId=77`), '77');
});

test('seeded project matches the demo story: 3 untested, 1 failing, 1 orphan, 1 missing design', () => {
  const { issues, pages, keyOf } = seededSnapshot();
  const a = analyze({ issues, pages });
  const byType = (t) => a.gaps.filter((g) => g.type === t).map((g) => g.docId);

  assert.deepEqual(byType('REQ_NO_TEST'), ['SRS-003', 'SRS-008', 'SRS-009']);
  assert.deepEqual(byType('REQ_NO_DESIGN'), ['SRS-012']);
  assert.deepEqual(byType('TEST_NO_REQ'), ['VT-010']);
  assert.deepEqual(byType('TEST_FAILED'), ['VT-004']);
  assert.equal(a.gaps.length, 6);

  const failed = a.gaps.find((g) => g.type === 'TEST_FAILED');
  assert.deepEqual(failed.relatedKeys, [keyOf['SRS-004']]);

  assert.equal(a.summary.requirements, 12);
  assert.equal(a.summary.tests, 10);
  assert.equal(a.summary.verifiedRequirements, 8); // 12 minus 3 untested minus failing SRS-004
  assert.equal(a.summary.untestedRequirements, 3);
  assert.equal(a.summary.failingRequirements, 1);
  assert.equal(a.summary.high, 4);
  assert.equal(a.summary.readinessScore, 100 - 4 * 12 - 2 * 6);
  assert.match(a.summary.headline, /^Not audit-ready: 3 requirements have no verification evidence \(SRS-003 IPMP-3, SRS-008 IPMP-8, SRS-009 IPMP-9\); 1 requirement has a failing test \(SRS-004 IPMP-4\)/);
  assert.match(failedClause(a), /IEC 62304:2006\+A1:2015 5\.7\.2 and clause 9/);
  assert.equal(a.summary.medium, 2);
  assert.equal(a.summary.auditReady, false);
  assert.equal(a.gaps[0].severity, 'high', 'gaps are sorted by severity');

  const srs011 = a.requirements.find((r) => r.docId === 'SRS-011');
  assert.equal(srs011.designs[0].via, 'description');
  assert.equal(srs011.designs[0].title, 'SDS-04 Data Logging and Communication');
});

test('a fully traced project is audit-ready', () => {
  const issues = [
    { key: 'P-1', summary: 'SRS-1 A', labels: ['req'], links: [{ key: 'P-2' }], remoteLinks: [{ url: `${SITE}/wiki/spaces/D/pages/1` }] },
    { key: 'P-2', summary: 'VT-1 A', labels: ['test', 'result-pass'], links: [{ key: 'P-1' }] },
  ];
  const a = analyze({ issues });
  assert.equal(a.gaps.length, 0);
  assert.equal(a.summary.auditReady, true);
  assert.equal(a.summary.coveragePercent, 100);
  assert.equal(a.summary.readinessScore, 100);
  assert.match(a.summary.headline, /^Audit-ready/);
  assert.equal(a.requirements[0].state, 'verified');
});

test('empty project is not audit-ready and does not throw', () => {
  const a = analyze({ issues: [] });
  assert.equal(a.summary.auditReady, false);
  assert.equal(a.gaps.length, 0);
});

test('a test that was never run is a low gap and keeps its requirement pending', () => {
  const issues = [
    { key: 'P-1', summary: 'SRS-1', labels: ['req'], links: [{ key: 'P-2' }], description: `${SITE}/wiki/x/pages/5` },
    { key: 'P-2', summary: 'VT-1', labels: ['test'], links: [{ key: 'P-1' }] },
  ];
  const a = analyze({ issues });
  assert.deepEqual(a.gaps.map((g) => g.type), ['TEST_NOT_RUN']);
  assert.equal(a.requirements[0].state, 'pending');
  assert.equal(a.summary.auditReady, true, 'low gaps do not block audit readiness');
});

test('explainIssue returns requirement detail with related failing-test gap', () => {
  const { issues, pages, keyOf } = seededSnapshot();
  const a = analyze({ issues, pages });
  const e = explainIssue(a, keyOf['SRS-004']);
  assert.equal(e.kind, 'requirement');
  assert.equal(e.state, 'failing');
  assert.deepEqual(e.gaps.map((g) => g.type), ['TEST_FAILED']);
  assert.equal(explainIssue(a, 'NOPE-1').kind, 'other');
});

test('matrixToStorage renders every requirement, escapes text and states the verdict', () => {
  const { issues, pages } = seededSnapshot();
  issues[0].summary = 'SRS-001 Basal <delivery> & accuracy';
  const a = analyze({ issues, pages });
  const html = matrixToStorage(a, { projectKey: 'IPMP', siteUrl: SITE, generatedAt: '2026-12-06' });
  for (const r of REQUIREMENTS) assert.ok(html.includes(r.id), `${r.id} in matrix`);
  assert.ok(html.includes('Basal &lt;delivery&gt; &amp; accuracy'));
  assert.ok(html.includes('Not audit-ready'));
  assert.ok(html.includes('not legal or regulatory advice'));
  assert.ok(html.includes('UNTESTED'));
  assert.equal(escapeHtml(`"'`), '&quot;&#39;');
});

test('result precedence: Confluence record, then Jira field, then label; conflicts are flagged', () => {
  const rec = (result, updated) => ({ url: 'u', title: 'r', result, updated });
  assert.deepEqual(
    [testEvidence({ labels: ['result-pass'] }).source, testEvidence({ labels: ['result-pass'], resultField: 'Fail' }).source],
    ['Jira label', 'Jira field']);
  assert.equal(testResult({ labels: ['result-pass'], resultField: 'Fail' }), 'fail', 'field beats label');
  const e = testEvidence({ labels: [], resultField: 'Pass', testRecords: [rec('fail', '2026-11-01')] });
  assert.equal(e.result, 'fail');
  assert.equal(e.source, 'Confluence test record');
  assert.equal(e.conflict, true);
  assert.equal(testResult({ testRecords: [rec('fail', '2026-11-01'), rec('pass', '2026-11-20')] }), 'pass', 'latest record wins');
  assert.equal(testResult({ resultField: 'Not run' }), 'not-run');

  const issues = [
    { key: 'P-1', summary: 'SRS-1', labels: ['req'], links: [{ key: 'P-2' }], description: `${SITE}/wiki/x/pages/5` },
    { key: 'P-2', summary: 'VT-1', labels: ['test'], resultField: 'Pass', testRecords: [rec('fail', '2026-11-01')], links: [{ key: 'P-1' }] },
  ];
  const a = analyze({ issues });
  assert.deepEqual(a.gaps.map((g) => g.type).sort(), ['RESULT_CONFLICT', 'TEST_FAILED']);
});

test('safety class coverage and link suggestions on the seeded project', () => {
  const { issues, pages, keyOf } = seededSnapshot();
  const a = analyze({ issues, pages });
  assert.equal(safetyClass({ labels: ['class-c'] }), 'C');
  assert.deepEqual(a.summary.byClass.C, { total: 8, verified: 4, untested: 3, failing: 1 });
  assert.deepEqual(a.summary.byClass.B, { total: 4, verified: 4, untested: 0, failing: 0 });
  assert.equal(a.suggestions.length, 1);
  assert.equal(a.suggestions[0].testKey, keyOf['VT-010']);
  assert.equal(a.suggestions[0].reqKey, keyOf['SRS-009']);
  const vt4 = a.tests.find((t) => t.docId === 'VT-004');
  assert.equal(vt4.resultSource, 'Confluence test record');
  assert.equal(a.tests.find((t) => t.docId === 'VT-001').resultSource, 'Jira field');
});

test('linking the suggested test fixes SRS-009 and raises the score', () => {
  const { issues, pages, keyOf } = seededSnapshot();
  const before = analyze({ issues, pages }).summary.readinessScore;
  issues.find((i) => i.key === keyOf['VT-010']).links.push({ key: keyOf['SRS-009'] });
  issues.find((i) => i.key === keyOf['SRS-009']).links.push({ key: keyOf['VT-010'] });
  const after = analyze({ issues, pages }).summary;
  assert.equal(before, 40);
  assert.equal(after.readinessScore, 58);
  assert.equal(after.coveragePercent, 75);
  assert.equal(after.untestedRequirements, 2);
});

test('redactForViewer hides titles and details of issues the viewer cannot see, keeps keys and counts', () => {
  const { issues, pages, keyOf } = seededSnapshot();
  const a = analyze({ issues, pages });
  const visible = new Map(issues.filter((i) => i.key !== keyOf['SRS-009']).map((i) => [i.key, i.summary]));
  const r = redactForViewer(a, visible);
  const req = r.requirements.find((x) => x.key === keyOf['SRS-009']);
  assert.equal(req.docId, keyOf['SRS-009']);
  assert.match(req.summary, /Hidden/);
  const gap = r.gaps.find((g) => g.issueKey === keyOf['SRS-009']);
  assert.doesNotMatch(gap.message, /SRS-009|suspend/i);
  assert.doesNotMatch(r.summary.headline, /SRS-009/);
  assert.equal(r.summary.gaps, a.summary.gaps);
  assert.equal(r.suggestions.length, 0, 'suggestion involving a hidden issue is dropped');
  assert.equal(a.requirements.find((x) => x.key === keyOf['SRS-009']).docId, 'SRS-009', 'original is not mutated');
});

test('applyPageTitles fills viewer-visible page titles without mutating the cached analysis', async () => {
  const { applyPageTitles, pageIdsOf } = await import('../src/trace.js');
  const { issues } = seededSnapshot();
  const a = analyze({ issues }); // no pages given: SRS-011 falls back to its page id
  const srs011 = (x) => x.requirements.find((r) => r.docId === 'SRS-011').designs[0];
  assert.match(srs011(a).title, /^Confluence page \d+$/);
  const ids = pageIdsOf(a);
  assert.ok(ids.includes(srs011(a).pageId));
  const titled = applyPageTitles(a, new Map([[srs011(a).pageId, 'SDS-04 Data Logging and Communication']]));
  assert.equal(srs011(titled).title, 'SDS-04 Data Logging and Communication');
  assert.match(srs011(a).title, /^Confluence page/, 'input untouched');
  const vt4 = titled.tests.find((t) => t.docId === 'VT-004');
  assert.equal(vt4.record.title, 'VT-004 Test Record', 'unknown pages keep their link title');
});

test('suggestionsFor returns the seeded VT-010 to SRS-009 suggestion from either side', async () => {
  const { suggestionsFor } = await import('../src/trace.js');
  const { issues, pages, keyOf } = seededSnapshot();
  const a = analyze({ issues, pages });
  const [fromReq] = suggestionsFor(a, keyOf['SRS-009']);
  assert.equal(fromReq.testKey, keyOf['VT-010']);
  assert.deepEqual(suggestionsFor(a, keyOf['VT-010']), [fromReq]);
  assert.deepEqual(suggestionsFor(a, keyOf['SRS-001']), []);
});
