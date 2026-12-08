import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, normalizeSettings, settingsOrDefault, isDefault, settingsFingerprint, traceLabelsJql, settingsToForm,
} from '../src/settings.js';
import { analyze, classify, testEvidence, safetyClass, designLinks, matrixToStorage } from '../src/trace.js';

const SITE = 'https://example.atlassian.net';

// A custom mapping like a team with its own naming might use.
const CUSTOM = normalizeSettings({
  requirement: 'SW-Requirement, srs',
  test: 'verification-test',
  classA: 'sw-class-a', classB: 'sw-class-b', classC: 'sw-class-c',
  pass: 'passed', fail: 'failed',
  testRecord: 'vt-record',
});

// A small project labelled with the custom mapping above.
function customSnapshot() {
  const design = `${SITE}/wiki/spaces/X/pages/100`;
  const record = `${SITE}/wiki/spaces/X/pages/200`;
  return {
    issues: [
      { key: 'X-1', summary: 'SRS-001 Alarm', labels: ['SW-Requirement', 'sw-class-c'], description: `Design: ${design}`, remoteLinks: [], links: [{ key: 'X-3' }] },
      { key: 'X-2', summary: 'SRS-002 Dose', labels: ['srs', 'sw-class-b'], description: '', remoteLinks: [{ url: design, title: 'SDS' }], links: [{ key: 'X-4' }] },
      { key: 'X-3', summary: 'VT-001 Alarm test', labels: ['verification-test', 'passed'], description: '', remoteLinks: [], links: [{ key: 'X-1' }] },
      { key: 'X-4', summary: 'VT-002 Dose test', labels: ['verification-test'], description: '', remoteLinks: [{ url: record, title: 'VT-002 record' }],
        testRecords: [{ url: record, title: 'VT-002 record', result: 'fail', updated: '2026-12-01T00:00:00Z' }], links: [{ key: 'X-2' }] },
      // Default labels mean nothing in this project once it is customised.
      { key: 'X-5', summary: 'SRS-003 Ignored', labels: ['req', 'class-c'], description: '', remoteLinks: [], links: [] },
    ],
    pages: [{ id: '100', title: 'SDS' }, { id: '200', title: 'VT-002 record', labels: ['vt-record'] }],
  };
}

test('defaults are the labels Trace has always used', () => {
  assert.deepEqual(normalizeSettings({}), {
    requirement: ['req', 'requirement'], test: ['test', 'verification'],
    classA: ['class-a'], classB: ['class-b'], classC: ['class-c'],
    pass: ['result-pass'], fail: ['result-fail'], testRecord: ['test-record'],
  });
  assert.deepEqual(settingsOrDefault(null), normalizeSettings(DEFAULT_SETTINGS));
  assert.equal(isDefault(normalizeSettings({ requirement: '  ' })), true); // empty field falls back
  assert.equal(traceLabelsJql(DEFAULT_SETTINGS), '("req", "requirement", "test", "verification")');
  assert.equal(settingsToForm(null).requirement, 'req, requirement');
});

test('engine functions behave as before when given no settings or the defaults', () => {
  for (const s of [undefined, DEFAULT_SETTINGS]) {
    assert.equal(classify({ labels: ['Requirement'] }, s), 'requirement');
    assert.equal(classify({ labels: ['verification'] }, s), 'test');
    assert.equal(safetyClass({ labels: ['CLASS-B'] }, s), 'B');
    assert.equal(testEvidence({ labels: ['result-fail', 'result-pass'] }, s).result, 'fail');
    assert.equal(designLinks({ remoteLinks: [{ url: `${SITE}/wiki/x/pages/7` }] }, [{ id: '7', labels: ['test-record'] }], s).length, 0);
  }
});

test('custom settings are validated and normalised', () => {
  assert.deepEqual(CUSTOM.requirement, ['SW-Requirement', 'srs']); // case kept for JQL
  assert.deepEqual(normalizeSettings({ test: 'VT, vt, Vt' }).test, ['VT']); // repeats differing in case dropped
  assert.equal(isDefault(CUSTOM), false);
  assert.notEqual(settingsFingerprint(CUSTOM), settingsFingerprint(DEFAULT_SETTINGS));
  assert.equal(traceLabelsJql(CUSTOM), '("SW-Requirement", "srs", "verification-test")');
  assert.throws(() => normalizeSettings({ requirement: 'has space' }), /not a valid label/);
  assert.throws(() => normalizeSettings({ requirement: 'a"b' }), /not a valid label/);
  assert.throws(() => normalizeSettings({ requirement: 'x', test: 'x' }), /used for both/);
  assert.throws(() => normalizeSettings({ pass: 'done', fail: 'done' }), /used for both/);
  assert.throws(() => normalizeSettings({ requirement: 'X', test: 'x' }), /used for both/); // case-insensitive
  // Requirement and test labels must differ from result and class labels.
  for (const other of ['pass', 'fail', 'classA', 'classB', 'classC']) {
    assert.throws(() => normalizeSettings({ requirement: 'shared', [other]: 'shared' }), /used for both/);
    assert.throws(() => normalizeSettings({ test: 'shared', [other]: 'Shared' }), /used for both/);
  }
  assert.throws(() => normalizeSettings({ classA: 'a,b,c,d,e,f' }), /at most 5/);
  // Bad stored data never breaks a check: it falls back to the defaults.
  assert.equal(isDefault(settingsOrDefault({ requirement: 'bad label' })), true);
});

test('analyze uses a custom label mapping end to end', () => {
  const a = analyze(customSnapshot(), CUSTOM);
  assert.deepEqual(a.requirements.map((r) => r.key), ['X-1', 'X-2']);
  assert.deepEqual(a.tests.map((t) => t.key), ['X-3', 'X-4']);
  const [r1, r2] = a.requirements;
  assert.equal(r1.safetyClass, 'C');
  assert.equal(r1.state, 'verified'); // "passed" label
  assert.equal(r2.safetyClass, 'B');
  assert.equal(r2.state, 'failing'); // record from a "vt-record" page
  assert.equal(a.tests[1].resultSource, 'Confluence test record');
  assert.equal(a.summary.byClass.C.verified, 1);

  // With the defaults the same project has only the "req" issue, untested.
  const d = analyze(customSnapshot());
  assert.deepEqual(d.requirements.map((r) => r.key), ['X-5']);
  assert.equal(d.tests.length, 0);
});

test('a test record label from settings keeps the record out of design docs', () => {
  const issue = { remoteLinks: [{ url: `${SITE}/wiki/x/pages/200`, title: 'rec' }] };
  const pages = [{ id: '200', labels: ['vt-record'] }];
  assert.equal(designLinks(issue, pages, CUSTOM).length, 0);
  assert.equal(designLinks(issue, pages).length, 1); // not a record under the defaults
});

test('headline and matrix mention custom labels; default matrix is unchanged', () => {
  const empty = analyze({ issues: [] }, CUSTOM);
  assert.match(empty.summary.headline, /label work items "SW-Requirement"/);
  const a = analyze(customSnapshot(), CUSTOM);
  const meta = { projectKey: 'X', siteUrl: SITE, generatedAt: 'now' };
  const custom = matrixToStorage(a, { ...meta, settings: CUSTOM });
  assert.match(custom, /Project label settings: Requirement label <code>SW-Requirement, srs<\/code>/);
  assert.equal(matrixToStorage(a, { ...meta, settings: normalizeSettings({}) }), matrixToStorage(a, meta));
  assert.doesNotMatch(matrixToStorage(a, meta), /Project label settings/);
});
