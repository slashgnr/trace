// Backend for the UI Kit modules (issue context panel and project dashboard).
// The frontends call these through @forge/bridge invoke(). Nothing here needs
// Rovo, so the UI works on sites without it.

import ResolverModule from '@forge/resolver';
import { DISCLAIMER } from '../trace.js';
import { getIssueStatus, getStatus, buildMatrixPage } from '../service.js';

// @forge/resolver is CommonJS (exports.default). Under "type": "module" the
// default import is the whole module object, so unwrap it.
const Resolver = ResolverModule.default ?? ResolverModule;

const resolver = new Resolver();

// Wrap a resolver so errors come back as { ok: false, error } for the UI.
const safe = (name, fn) => async (req) => {
  try {
    return { ok: true, disclaimer: DISCLAIMER, ...(await fn(req)) };
  } catch (err) {
    console.error(`${name}: ${err.stack || err.message}`);
    return { ok: false, error: err.message };
  }
};

const issueKeyOf = (context) => {
  const key = context?.extension?.issue?.key;
  if (!key) throw new Error('No issue in context');
  return key;
};
const projectKeyOf = (context) => {
  const key = context?.extension?.project?.key;
  if (!key) throw new Error('No project in context');
  return key;
};

resolver.define('getTrace', safe('getTrace', async ({ context, payload }) => {
  const issueKey = issueKeyOf(context);
  const status = await getIssueStatus(issueKey, { refresh: Boolean(payload?.refresh) });
  console.log(`getTrace ${issueKey}: ${status.kind}, ${status.gaps.length} gaps (module ${context?.moduleKey})`);
  return { issueKey, ...status };
}));

resolver.define('getProjectStatus', safe('getProjectStatus', async ({ context, payload }) => {
  const projectKey = projectKeyOf(context);
  const entry = await getStatus(projectKey, { refresh: Boolean(payload?.refresh) });
  console.log(`getProjectStatus ${projectKey}: checked ${entry.checkedAt} (${entry.trigger})`);
  return entry;
}));

resolver.define('buildMatrix', safe('buildMatrix', async ({ context }) => {
  const m = await buildMatrixPage(projectKeyOf(context));
  return { projectKey: m.projectKey, analysis: m.analysis, checkedAt: m.checkedAt, trigger: 'matrix', matrix: { url: m.url, title: m.title, created: m.created } };
}));

export const handler = resolver.getDefinitions();
