// Shared logic for Rovo actions, UI resolvers and event triggers: run the gap
// check for a project, cache the result in Forge storage, build the matrix,
// and read or save the project's label settings.

import { kvs } from '@forge/kvs';
import { analyze, matrixToStorage, explainIssue, redactForViewer, pageIdsOf, applyPageTitles, suggestionsFor } from './trace.js';
import { loadProject, getSiteUrl, upsertPage, guessSpaceKey, cleanProjectKey, visibleSummaries, pageTitlesForViewer } from './data.js';
import { normalizeSettings, settingsOrDefault, settingsFingerprint, isDefault, DEFAULT_SETTINGS } from './settings.js';

const cacheKey = (projectKey) => `analysis:${projectKey}`;
const settingsKey = (projectKey) => `settings:${projectKey}`;
const DEFAULT_FINGERPRINT = settingsFingerprint(DEFAULT_SETTINGS);

// ---------- Settings ----------

/**
 * The project's label settings, or the defaults if none are saved (or storage
 * cannot be read, so Trace keeps working with its original labels).
 */
export async function getSettings(projectKey) {
  const key = cleanProjectKey(projectKey);
  try {
    return settingsOrDefault(await kvs.get(settingsKey(key)));
  } catch (e) {
    console.warn(`settings read failed for ${key}: ${e.message}`);
    return settingsOrDefault(null);
  }
}

/**
 * Validate and save a project's label settings, then drop its cached result so
 * the next view re-checks with the new labels. Saving the defaults deletes the
 * stored entry. Callers must check that the user may change settings.
 */
export async function saveSettings(projectKey, input) {
  const key = cleanProjectKey(projectKey);
  const settings = normalizeSettings(input); // throws a readable error on bad input
  if (isDefault(settings)) await kvs.delete(settingsKey(key));
  else await kvs.set(settingsKey(key), settings);
  await kvs.delete(cacheKey(key));
  return settings;
}

// ---------- Checks and cache ----------

/**
 * Run the gap check now and store the result.
 * as: 'user' (UI and Rovo) or 'app' (triggers). trigger: what caused the check.
 * settings: the project's label settings; read from storage if not given.
 */
export async function checkProject(projectKey, { as = 'user', trigger = 'manual', settings } = {}) {
  const labels = settings || (await getSettings(projectKey));
  const snapshot = await loadProject(projectKey, as, labels);
  const analysis = analyze(snapshot, labels);
  // The settings fingerprint lets getCached ignore a result computed with
  // other labels (for example if a re-check raced with a settings change).
  const entry = {
    projectKey: snapshot.projectKey, analysis, checkedAt: new Date().toISOString(), trigger,
    settingsFingerprint: settingsFingerprint(labels),
  };
  try {
    await kvs.set(cacheKey(snapshot.projectKey), entry);
  } catch (e) {
    console.warn(`cache write failed for ${snapshot.projectKey}: ${e.message}`);
  }
  return entry;
}

/**
 * Cached result, or null. A result computed with labels other than the
 * project's current settings counts as no result. Entries written before
 * settings existed have no fingerprint and were made with the defaults.
 */
export async function getCached(projectKey, settings) {
  try {
    const entry = (await kvs.get(cacheKey(cleanProjectKey(projectKey)))) || null;
    if (!entry) return null;
    const labels = settings || (await getSettings(projectKey));
    const made = entry.settingsFingerprint || DEFAULT_FINGERPRINT;
    return made === settingsFingerprint(labels) ? entry : null;
  } catch (e) {
    console.warn(`cache read failed for ${projectKey}: ${e.message}`);
    return null;
  }
}

/** Cached result if there is one, otherwise a fresh check. Not redacted. */
async function getStatusRaw(projectKey, settings) {
  return (await getCached(projectKey, settings)) || checkProject(projectKey, { trigger: 'first view', settings });
}

/**
 * A cache entry made safe for the current viewer: titles are re-read as the
 * viewer, and anything they cannot see is reduced to its key (see
 * redactForViewer). Counts and keys are kept.
 */
export async function forViewer(entry, settings) {
  const labels = settings || (await getSettings(entry.projectKey));
  const visible = await visibleSummaries(entry.projectKey, labels);
  const redacted = redactForViewer(entry.analysis, visible);
  // Page titles are not cached; read the ones this viewer may see now.
  const titles = await pageTitlesForViewer(pageIdsOf(redacted));
  return { ...entry, analysis: applyPageTitles(redacted, titles) };
}

/** An explained item (from a live, as-user load) with viewer-visible page titles. */
export async function withPageTitles(item) {
  return applyPageTitles(item, await pageTitlesForViewer(pageIdsOf(item)));
}

/** Project status for the UI, from the cache, redacted for the viewer. */
export async function getStatus(projectKey, { refresh = false } = {}) {
  const settings = await getSettings(projectKey);
  const entry = refresh ? await checkProject(projectKey, { trigger: 'refresh', settings }) : await getStatusRaw(projectKey, settings);
  return forViewer(entry, settings);
}

/** Trace status of one issue, read from the project cache. */
export async function getIssueStatus(issueKey, { refresh = false } = {}) {
  const projectKey = issueKey.split('-')[0];
  const entry = await getStatus(projectKey, { refresh });
  const e = explainIssue(entry.analysis, issueKey);
  const titles = {};
  for (const r of entry.analysis.requirements) titles[r.key] = r.summary;
  for (const t of entry.analysis.tests) titles[t.key] = t.summary;
  const suggestions = suggestionsFor(entry.analysis, issueKey);
  return { ...e, titles, suggestions, checkedAt: entry.checkedAt, trigger: entry.trigger };
}

/**
 * Link suggestions for one requirement or test, as the issue sidebar shows
 * them: from the project's cached result (re-checked if there is none), with
 * the project's label settings, redacted for the viewer. Read-only.
 * Returns { projectKey, issueKey, kind, suggestions, checkedAt }.
 */
export async function getLinkSuggestions(issueKey) {
  const projectKey = cleanProjectKey(String(issueKey).split('-')[0]);
  const entry = await getStatus(projectKey);
  const a = entry.analysis;
  const kind = a.requirements.some((r) => r.key === issueKey) ? 'requirement'
    : a.tests.some((t) => t.key === issueKey) ? 'test' : 'other';
  return { projectKey, issueKey, kind, suggestions: suggestionsFor(a, issueKey), checkedAt: entry.checkedAt };
}

/** Build or update the matrix page from a fresh check. */
export async function buildMatrixPage(projectKey, spaceKeyInput) {
  const settings = await getSettings(projectKey);
  const [entry, siteUrl] = await Promise.all([checkProject(projectKey, { trigger: 'matrix', settings }), getSiteUrl()]);
  const a = entry.analysis;
  const spaceKey = spaceKeyInput ? String(spaceKeyInput).trim() : guessSpaceKey(a, entry.projectKey);
  const title = `${entry.projectKey} Traceability Matrix (IEC 62304)`;
  const titled = applyPageTitles(a, await pageTitlesForViewer(pageIdsOf(a)));
  const storage = matrixToStorage(titled, {
    projectKey: entry.projectKey,
    siteUrl,
    generatedAt: entry.checkedAt.replace('T', ' ').slice(0, 16) + ' UTC',
    settings,
  });
  const page = await upsertPage(spaceKey, title, storage);
  const url = page.webui ? `${page.base || `${siteUrl}/wiki`}${page.webui}` : `${siteUrl}/wiki/spaces/${spaceKey}/pages/${page.id}`;
  console.log(`buildMatrix ${entry.projectKey}: ${page.created ? 'created' : 'updated'} ${url}`);
  const safe = await forViewer(entry, settings);
  return { projectKey: entry.projectKey, spaceKey, title, url, created: page.created, version: page.version, analysis: safe.analysis, checkedAt: entry.checkedAt };
}
