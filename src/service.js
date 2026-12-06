// Shared logic for Rovo actions, UI resolvers and event triggers: run the gap
// check for a project, cache the result in Forge storage, build the matrix.

import { kvs } from '@forge/kvs';
import { analyze, matrixToStorage, explainIssue, redactForViewer, pageIdsOf, applyPageTitles } from './trace.js';
import { loadProject, getSiteUrl, upsertPage, guessSpaceKey, cleanProjectKey, visibleSummaries, pageTitlesForViewer } from './data.js';

const cacheKey = (projectKey) => `analysis:${projectKey}`;

/**
 * Run the gap check now and store the result.
 * as: 'user' (UI and Rovo) or 'app' (triggers). trigger: what caused the check.
 */
export async function checkProject(projectKey, { as = 'user', trigger = 'manual' } = {}) {
  const snapshot = await loadProject(projectKey, as);
  const analysis = analyze(snapshot);
  const entry = { projectKey: snapshot.projectKey, analysis, checkedAt: new Date().toISOString(), trigger };
  try {
    await kvs.set(cacheKey(snapshot.projectKey), entry);
  } catch (e) {
    console.warn(`cache write failed for ${snapshot.projectKey}: ${e.message}`);
  }
  return entry;
}

/** Cached result, or null. */
export async function getCached(projectKey) {
  try {
    return (await kvs.get(cacheKey(cleanProjectKey(projectKey)))) || null;
  } catch (e) {
    console.warn(`cache read failed for ${projectKey}: ${e.message}`);
    return null;
  }
}

/** Cached result if there is one, otherwise a fresh check. Not redacted. */
async function getStatusRaw(projectKey, opts = {}) {
  return (await getCached(projectKey)) || checkProject(projectKey, { ...opts, trigger: 'first view' });
}

/**
 * A cache entry made safe for the current viewer: titles are re-read as the
 * viewer, and anything they cannot see is reduced to its key (see
 * redactForViewer). Counts and keys are kept.
 */
export async function forViewer(entry) {
  const visible = await visibleSummaries(entry.projectKey);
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
  const entry = refresh ? await checkProject(projectKey, { trigger: 'refresh' }) : await getStatusRaw(projectKey);
  return forViewer(entry);
}

/** Trace status of one issue, read from the project cache. */
export async function getIssueStatus(issueKey, { refresh = false } = {}) {
  const projectKey = issueKey.split('-')[0];
  const entry = await getStatus(projectKey, { refresh });
  const e = explainIssue(entry.analysis, issueKey);
  const titles = {};
  for (const r of entry.analysis.requirements) titles[r.key] = r.summary;
  for (const t of entry.analysis.tests) titles[t.key] = t.summary;
  const suggestions = (entry.analysis.suggestions || []).filter((x) => x.testKey === issueKey || x.reqKey === issueKey);
  return { ...e, titles, suggestions, checkedAt: entry.checkedAt, trigger: entry.trigger };
}

/** Build or update the matrix page from a fresh check. */
export async function buildMatrixPage(projectKey, spaceKeyInput) {
  const [entry, siteUrl] = await Promise.all([checkProject(projectKey, { trigger: 'matrix' }), getSiteUrl()]);
  const a = entry.analysis;
  const spaceKey = spaceKeyInput ? String(spaceKeyInput).trim() : guessSpaceKey(a, entry.projectKey);
  const title = `${entry.projectKey} Traceability Matrix (IEC 62304)`;
  const titled = applyPageTitles(a, await pageTitlesForViewer(pageIdsOf(a)));
  const storage = matrixToStorage(titled, {
    projectKey: entry.projectKey,
    siteUrl,
    generatedAt: entry.checkedAt.replace('T', ' ').slice(0, 16) + ' UTC',
  });
  const page = await upsertPage(spaceKey, title, storage);
  const url = page.webui ? `${page.base || `${siteUrl}/wiki`}${page.webui}` : `${siteUrl}/wiki/spaces/${spaceKey}/pages/${page.id}`;
  console.log(`buildMatrix ${entry.projectKey}: ${page.created ? 'created' : 'updated'} ${url}`);
  const safe = await forViewer(entry);
  return { projectKey: entry.projectKey, spaceKey, title, url, created: page.created, version: page.version, analysis: safe.analysis, checkedAt: entry.checkedAt };
}
