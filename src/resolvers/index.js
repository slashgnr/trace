// Backend for the UI Kit modules (issue context panel and project dashboard).
// The frontends call these through @forge/bridge invoke(). Nothing here needs
// Rovo, so the UI works on sites without it.

import ResolverModule from '@forge/resolver';
import { DISCLAIMER } from '../trace.js';
import { getIssueStatus, getStatus, buildMatrixPage, getSettings, saveSettings } from '../service.js';
import { canAdministerProject } from '../data.js';
import { settingsToForm, isDefault, DEFAULT_SETTINGS } from '../settings.js';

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

// ---------- Project label settings (dashboard "Settings" section) ----------

// Settings as the form shows them: comma separated labels per field, plus the
// defaults (for placeholders and "Reset") and whether this user may save.
async function settingsView(projectKey, settings) {
  return {
    projectKey,
    settings: settingsToForm(settings),
    defaults: settingsToForm(DEFAULT_SETTINGS),
    isDefault: isDefault(settings),
    canEdit: await canAdministerProject(projectKey),
  };
}

resolver.define('getSettings', safe('getSettings', async ({ context }) => {
  const projectKey = projectKeyOf(context);
  return settingsView(projectKey, await getSettings(projectKey));
}));

// Only project administrators (or Jira administrators) may change settings.
// The check runs as the current user through Jira's "Get my permissions" API,
// which needs no scope beyond read:jira-work.
resolver.define('saveSettings', safe('saveSettings', async ({ context, payload }) => {
  const projectKey = projectKeyOf(context);
  if (!(await canAdministerProject(projectKey))) {
    throw new Error('Only administrators of this project can change Trace settings.');
  }
  const settings = await saveSettings(projectKey, payload?.settings || {});
  console.log(`saveSettings ${projectKey}: ${isDefault(settings) ? 'defaults' : 'custom labels'} by account ${context?.accountId}`);
  return settingsView(projectKey, settings);
}));

export const handler = resolver.getDefinitions();
