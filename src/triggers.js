// Event triggers: when an issue or issue link changes, re-run the gap check for
// its project and refresh the cache that the issue panel and dashboard read.
//
// Batching: the first change for a project stores a "pending" marker and
// queues one re-check 30 seconds later (Forge async events, delayInSeconds).
// Further changes inside that window only bump a counter on the marker, so a
// burst of edits causes a single rescan. The consumer clears the marker before
// scanning, so a change made during the scan schedules a new one.
//
// Triggers run without a user, so they read Jira as the app. To avoid doing
// work for every project on the site, a project is re-checked only if Trace
// has checked it before (it has a cache entry) or the changed issue carries a
// Trace label.

import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { checkProject, getCached, getSettings } from './service.js';
import { traceLabels, anyLabelIn } from './settings.js';
import { projectKeyOfIssue } from './data.js';

export const BATCH_SECONDS = 30;
const STALE_MS = 5 * 60 * 1000; // a marker older than this is ignored (lost job)
const queue = new Queue({ key: 'trace-recheck' });
const pendingKey = (projectKey) => `pending:${projectKey}`;

// The labels that make an issue one Trace checks come from the project's
// settings (default req, requirement, test, verification).
const hasTraceLabel = (labels = [], settings) => anyLabelIn(labels, traceLabels(settings));

/** Work out the project (and labels) an event is about. */
async function projectOf(event) {
  if (event.issue) {
    const key = event.issue.fields?.project?.key || String(event.issue.key || '').split('-')[0];
    let labels = event.issue.fields?.labels;
    // Event payloads may omit labels; read them unless the issue was deleted.
    if (!labels && !String(event.eventType).includes('deleted')) {
      labels = (await projectKeyOfIssue(event.issue.id || event.issue.key, 'app'))?.labels;
    }
    return { projectKey: key, labels: labels || [] };
  }
  // Issue link events carry issue ids only. The source may already be deleted,
  // so fall back to the destination.
  const link = event.issueLink || event;
  for (const id of [link.sourceIssueId, link.destinationIssueId]) {
    if (!id) continue;
    const found = await projectKeyOfIssue(id, 'app');
    if (found?.projectKey) return found;
  }
  return null;
}

export async function onIssueChange(event) {
  const type = event.eventType || 'unknown event';
  try {
    const target = await projectOf(event);
    if (!target?.projectKey) {
      console.log(`${type}: no project found, skipped`);
      return;
    }
    const settings = await getSettings(target.projectKey);
    const cached = await getCached(target.projectKey, settings);
    if (!cached && !hasTraceLabel(target.labels, settings)) {
      console.log(`${type}: ${target.projectKey} is not a Trace project, skipped`);
      return;
    }
    const key = pendingKey(target.projectKey);
    const pending = await kvs.get(key);
    if (pending && Date.now() - pending.since < STALE_MS) {
      await kvs.set(key, { ...pending, count: (pending.count || 1) + 1, lastEvent: type });
      console.log(`${type}: ${target.projectKey} re-check already pending, batched (${(pending.count || 1) + 1} changes)`);
      return;
    }
    await kvs.set(key, { since: Date.now(), count: 1, firstEvent: type, lastEvent: type });
    await queue.push({ body: { projectKey: target.projectKey }, delayInSeconds: BATCH_SECONDS });
    console.log(`${type}: ${target.projectKey} re-check queued in ${BATCH_SECONDS}s`);
  } catch (e) {
    console.error(`${type}: scheduling re-check failed: ${e.stack || e.message}`);
  }
}

/** Queue consumer: run the batched re-check for one project. */
export async function recheckConsumer(event) {
  const projectKey = event?.body?.projectKey;
  if (!projectKey) return;
  try {
    const key = pendingKey(projectKey);
    const pending = (await kvs.get(key)) || {};
    await kvs.delete(key);
    const trigger = pending.lastEvent || 'avi:jira:updated:issue';
    const entry = await checkProject(projectKey, { as: 'app', trigger });
    const s = entry.analysis.summary;
    console.log(`recheck ${projectKey}: ${pending.count || 1} change(s) batched, ${s.gaps} gaps, score ${s.readinessScore}`);
  } catch (e) {
    console.error(`recheck ${projectKey} failed: ${e.stack || e.message}`);
  }
}
