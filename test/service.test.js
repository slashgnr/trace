// Service-level tests for project settings: storage, cache invalidation and
// the labels used in JQL. @forge/api and @forge/kvs are replaced by fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const shims = {
  '@forge/api': new URL('./fakes/forge-api-fake.js', import.meta.url).href,
  '@forge/kvs': new URL('../scripts/local/forge-kvs-shim.js', import.meta.url).href,
};
registerHooks({
  resolve(specifier, context, next) {
    return shims[specifier] ? { url: shims[specifier], shortCircuit: true } : next(specifier, context);
  },
});
const { fake, calls } = await import('./fakes/forge-api-fake.js');
const { kvs } = await import('@forge/kvs');
const service = await import('../src/service.js');
const { canAdministerProject } = await import('../src/data.js');

const link = (key) => ({ type: { name: 'Relates', outward: 'relates to', inward: 'relates to' }, outwardIssue: { key } });
fake.issues = [
  { key: 'PX-1', summary: 'SRS-001 Default req', labels: ['req'] },
  { key: 'PX-2', summary: 'SRS-002 Custom req', labels: ['srs', 'sw-c'], issuelinks: [link('PX-3')] },
  { key: 'PX-3', summary: 'VT-001 Custom test', labels: ['vt', 'ok'], issuelinks: [link('PX-2')] },
];
const searchedJql = () => calls.filter((c) => c.path.startsWith('/rest/api/3/search/jql')).map((c) => c.body.jql);

test('no saved settings: defaults are used and the cache is reused', async () => {
  const s = await service.getSettings('PX');
  assert.deepEqual(s.requirement, ['req', 'requirement']);
  calls.length = 0;
  const first = await service.getStatus('PX');
  assert.deepEqual(first.analysis.requirements.map((r) => r.key), ['PX-1']);
  assert.match(searchedJql()[0], /labels in \("req", "requirement", "test", "verification"\)/);
  calls.length = 0;
  await service.getStatus('PX');
  assert.equal(searchedJql().filter((j) => j.includes('ORDER BY key')).length, 0, 'second view comes from the cache');
});

test('saving custom settings clears the cache and re-checks with the new labels', async () => {
  await service.saveSettings('PX', { requirement: 'SRS', test: 'vt', classC: 'SW-C', pass: 'ok' });
  assert.equal(await kvs.get('analysis:PX'), undefined, 'cached result dropped');
  calls.length = 0;
  const entry = await service.getStatus('PX');
  assert.match(searchedJql()[0], /labels in \("SRS", "vt"\)/); // typed case kept in JQL
  const [r] = entry.analysis.requirements;
  assert.equal(r.key, 'PX-2');
  assert.equal(r.safetyClass, 'C');
  assert.equal(r.state, 'verified');
});

test('a cached result made with other labels is ignored', async () => {
  const entry = await kvs.get('analysis:PX');
  await kvs.set('analysis:PX', { ...entry, settingsFingerprint: 'something else' });
  assert.equal(await service.getCached('PX'), null);
  // An entry from before settings existed (no fingerprint) counts as defaults.
  await kvs.set('analysis:PX', { ...entry, settingsFingerprint: undefined });
  assert.equal(await service.getCached('PX'), null); // project is customised
  await service.saveSettings('PX', {}); // back to defaults: stored settings removed
  assert.equal(await kvs.get('settings:PX'), undefined);
  await kvs.set('analysis:PX', { ...entry, settingsFingerprint: undefined });
  assert.notEqual(await service.getCached('PX'), null);
});

test('invalid settings are rejected and nothing is stored', async () => {
  await assert.rejects(service.saveSettings('PX', { requirement: 'bad label' }), /not a valid label/);
  assert.equal(await kvs.get('settings:PX'), undefined);
});

test('project admin check reads Get my permissions as the user', async () => {
  fake.admin = true;
  assert.equal(await canAdministerProject('PX'), true);
  fake.admin = false;
  assert.equal(await canAdministerProject('PX'), false);
  fake.permissionsStatus = 403; // a failed check denies saving
  fake.admin = true;
  assert.equal(await canAdministerProject('PX'), false);
  fake.permissionsStatus = 200;
  assert.ok(calls.some((c) => c.path === '/rest/api/3/mypermissions?projectKey=PX&permissions=ADMINISTER_PROJECTS,ADMINISTER'));
});

test('suggest-links Rovo action returns the sidebar suggestions, read-only, with project labels', async () => {
  const { suggestLinks } = await import('../src/index.js');
  fake.issues = [
    { key: 'PX-11', summary: 'SRS-011 Occlusion alarm sounds within thirty seconds of a blocked infusion line', labels: ['srs'] },
    { key: 'PX-12', summary: 'VT-012 Blocked infusion line raises occlusion alarm within thirty seconds', labels: ['vt'] },
  ];
  await service.saveSettings('PX', { requirement: 'srs', test: 'vt' });
  calls.length = 0;
  const fromReq = await suggestLinks({ issueKey: 'px-11' });
  assert.equal(fromReq.ok, true);
  assert.equal(fromReq.kind, 'requirement');
  assert.equal(fromReq.suggestions.length, 1);
  assert.equal(fromReq.suggestions[0].test, 'VT-012 (PX-12)');
  assert.equal(fromReq.suggestions[0].requirement, 'SRS-011 (PX-11)');
  assert.ok(fromReq.suggestions[0].sharedTerms.length >= 3);
  assert.equal(fromReq.suggestions[0].requirementHasNoTest, true);
  assert.match(fromReq.suggestions[0].confidence, /person must confirm/);
  const fromTest = await suggestLinks({ issueKey: 'PX-12' });
  assert.equal(fromTest.kind, 'test');
  assert.equal(fromTest.suggestions.length, 1);
  // Read-only: only GET requests and searches, never a write.
  assert.ok(calls.every((c) => !c.body || c.path.startsWith('/rest/api/3/search/jql')));
  // Under the default labels these issues are not Trace items.
  await service.saveSettings('PX', {});
  const other = await suggestLinks({ issueKey: 'PX-11' });
  assert.equal(other.kind, 'other');
  assert.deepEqual(other.suggestions, []);
  assert.equal((await suggestLinks({ issueKey: 'nonsense' })).ok, false);
});
