// Data access for Trace: reads Jira and Confluence through Forge's product
// APIs and turns the responses into the plain snapshot the gap engine
// (src/trace.js) expects. All network code lives here; trace.js stays pure.

import api, { route } from '@forge/api';
import { DEFAULT_SETTINGS, traceLabelsJql, anyLabelIn } from './settings.js';

// Product API client. 'user' (default) calls as the person asking, so Trace
// only sees what they may see. 'app' is used by event triggers, where there is
// no user; its results are cached and shown only inside the same project.
const client = (as = 'user') => (as === 'app' ? api.asApp() : api.asUser());

async function json(res, what) {
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${what} failed: ${res.status} ${body.slice(0, 300)}`);
  }
  return res.status === 204 ? null : res.json();
}

/** Flatten Atlassian Document Format (Jira v3 descriptions) into plain text. */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  let out = '';
  if (node.type === 'text') out += node.text || '';
  // Links carry the URL in a mark, and inline cards carry it in attrs.
  for (const m of node.marks || []) if (m.type === 'link' && m.attrs?.href) out += ` ${m.attrs.href} `;
  if (node.attrs?.url) out += ` ${node.attrs.url} `;
  for (const child of node.content || []) out += adfToText(child);
  if (['paragraph', 'heading', 'listItem'].includes(node.type)) out += '\n';
  return out;
}

/** The site's base URL, e.g. https://example.atlassian.net */
export async function getSiteUrl(as = 'user') {
  const info = await json(await client(as).requestJira(route`/rest/api/3/serverInfo`), 'serverInfo');
  return info.baseUrl;
}

function toSnapshotIssue(raw, remoteLinks = [], fieldId = null) {
  const f = raw.fields;
  return {
    resultField: fieldId ? f[fieldId]?.value ?? null : null,
    key: raw.key,
    summary: f.summary || '',
    status: f.status?.name || '',
    labels: f.labels || [],
    description: adfToText(f.description),
    links: (f.issuelinks || []).map((l) => {
      const other = l.outwardIssue || l.inwardIssue;
      return {
        key: other.key,
        type: l.type?.name,
        direction: l.outwardIssue ? 'outward' : 'inward',
        label: l.outwardIssue ? l.type?.outward : l.type?.inward,
      };
    }),
    remoteLinks,
  };
}

const FIELDS = ['summary', 'status', 'labels', 'description', 'issuelinks'];
const RESULT_FIELD_NAME = 'Test result';

/** Id of the Jira "Test result" custom field, or null if the site has none. */
export async function getResultFieldId(as = 'user') {
  const res = await client(as).requestJira(route`/rest/api/3/field`);
  if (!res.ok) return null;
  const fields = await res.json();
  return fields.find((f) => f.custom && f.name === RESULT_FIELD_NAME)?.id || null;
}

async function searchAll(jql, as, extraFields = []) {
  const out = [];
  let nextPageToken;
  do {
    const res = await client(as).requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql, fields: [...FIELDS, ...extraFields], maxResults: 100, nextPageToken }),
    });
    const data = await json(res, 'search');
    out.push(...data.issues);
    nextPageToken = data.nextPageToken;
  } while (nextPageToken && out.length < 1000); // v0 safety cap
  return out;
}

async function getRemoteLinks(issueKey, as) {
  const res = await client(as).requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);
  const data = await json(res, `remote links of ${issueKey}`);
  return (data || []).map((r) => ({ url: r.object?.url, title: r.object?.title }));
}

/**
 * Look up Confluence pages we found as links: title, labels (test records carry
 * "test-record" and "result-pass"/"result-fail") and last update time.
 * Privacy: page titles are never kept. Results are cached and shown to other
 * viewers, so design docs are named by the Jira remote link title (visible to
 * anyone who can see the issue) or by page id, never by a page title read
 * with someone else's (or the app's) permissions.
 */
async function getPages(ids, as) {
  const pages = [];
  await Promise.all([...new Set(ids)].map(async (id) => {
    try {
      const [pr, lr] = await Promise.all([
        client(as).requestConfluence(route`/wiki/api/v2/pages/${id}`),
        client(as).requestConfluence(route`/wiki/api/v2/pages/${id}/labels`),
      ]);
      if (!pr.ok) return;
      const p = await pr.json();
      const labels = lr.ok ? ((await lr.json()).results || []).map((l) => l.name) : [];
      pages.push({
        id: String(p.id),
        spaceId: p.spaceId,
        labels,
        updated: p.version?.createdAt || null,
      });
    } catch (e) {
      console.warn(`could not read page ${id}: ${e.message}`);
    }
  }));
  return pages;
}

/**
 * Give each test the Confluence test records it links to. settings supplies
 * the test, test record and result labels (src/settings.js).
 */
function attachTestRecords(issues, pages, settings = DEFAULT_SETTINGS) {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const has = anyLabelIn; // case-insensitive label match
  for (const issue of issues) {
    const isTest = has(issue.labels, settings.test);
    if (!isTest) continue;
    issue.testRecords = [];
    for (const r of issue.remoteLinks) {
      const m = /\/pages\/(\d+)/.exec(r.url || '');
      const page = m && byId.get(m[1]);
      if (!page || !has(page.labels, settings.testRecord)) continue;
      const result = has(page.labels, settings.fail) ? 'fail' : has(page.labels, settings.pass) ? 'pass' : null;
      issue.testRecords.push({ url: r.url, title: r.title || `Confluence page ${page.id}`, result, updated: page.updated });
    }
  }
}

const PAGE_ID = /\/pages\/(\d+)/g;
function pageIdsIn(issue) {
  const text = [issue.description, ...issue.remoteLinks.map((r) => r.url)].join(' ');
  return [...text.matchAll(PAGE_ID)].map((m) => m[1]);
}

/** Validate a Jira project key before putting it into JQL. */
export function cleanProjectKey(key) {
  const k = String(key || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,19}$/.test(k)) throw new Error(`"${key}" is not a valid Jira project key`);
  return k;
}

/**
 * Snapshot of every requirement and test in a project.
 * settings: the project's label mapping (validated by src/settings.js, so the
 * labels are safe to quote in JQL).
 */
export async function loadProject(projectKey, as = 'user', settings = DEFAULT_SETTINGS) {
  const key = cleanProjectKey(projectKey);
  const fieldId = await getResultFieldId(as);
  const raw = await searchAll(`project = "${key}" AND labels in ${traceLabelsJql(settings)} ORDER BY key`, as, fieldId ? [fieldId] : []);
  // Remote links give requirements their design docs and tests their records.
  const issues = await Promise.all(raw.map(async (r) => toSnapshotIssue(r, await getRemoteLinks(r.key, as), fieldId)));
  const pages = await getPages(issues.flatMap(pageIdsIn), as);
  attachTestRecords(issues, pages, settings);
  return { projectKey: key, issues, pages };
}

/**
 * Snapshot of one issue and its direct neighbours, for the issue panel and
 * explainRequirement. Neighbours get only the back-link to the focus issue, so
 * the engine never reports gaps about them that we did not load data for.
 */
export async function loadIssueContext(issueKey, as = 'user', settings = DEFAULT_SETTINGS) {
  const fieldId = await getResultFieldId(as);
  const extra = fieldId ? [fieldId] : [];
  const res = await client(as).requestJira(route`/rest/api/3/issue/${issueKey}?fields=${[...FIELDS, ...extra].join(',')}`);
  const raw = await json(res, `issue ${issueKey}`);
  const focus = toSnapshotIssue(raw, await getRemoteLinks(raw.key, as), fieldId);
  const neighbourKeys = [...new Set(focus.links.map((l) => l.key))];
  let neighbours = [];
  if (neighbourKeys.length) {
    const found = await searchAll(`key in (${neighbourKeys.map((k) => `"${k}"`).join(',')})`, as, extra);
    // Neighbours need their remote links too: a linked test's result may live
    // in a Confluence test record.
    neighbours = await Promise.all(found.map(async (n) => ({
      ...toSnapshotIssue(n, await getRemoteLinks(n.key, as), fieldId),
      links: [{ key: focus.key }],
    })));
  }
  const issues = [focus, ...neighbours];
  const pages = await getPages(issues.flatMap(pageIdsIn), as);
  attachTestRecords(issues, pages, settings);
  return { focusKey: focus.key, issues, pages };
}

// ---------- Confluence writes ----------

async function getSpace(spaceKey, as) {
  const res = await client(as).requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`);
  const data = await json(res, `space ${spaceKey}`);
  if (!data.results?.length) throw new Error(`Confluence space ${spaceKey} not found or not visible to you`);
  return data.results[0];
}

/** Create the page, or update it in place if one with this title exists. */
export async function upsertPage(spaceKey, title, storage, as = 'user') {
  const space = await getSpace(spaceKey, as);
  const found = await json(
    await client(as).requestConfluence(route`/wiki/api/v2/pages?space-id=${space.id}&title=${title}`),
    'page lookup',
  );
  const existing = found.results?.[0];
  let page;
  if (existing) {
    const current = await json(await client(as).requestConfluence(route`/wiki/api/v2/pages/${existing.id}`), 'page read');
    page = await json(await client(as).requestConfluence(route`/wiki/api/v2/pages/${existing.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        id: existing.id, status: 'current', title,
        body: { representation: 'storage', value: storage },
        version: { number: current.version.number + 1, message: 'Regenerated by Trace' },
      }),
    }), 'page update');
  } else {
    page = await json(await client(as).requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ spaceId: space.id, status: 'current', title, body: { representation: 'storage', value: storage } }),
    }), 'page create');
  }
  return { id: page.id, created: !existing, version: page.version?.number, webui: page._links?.webui, base: page._links?.base };
}

/** Pick the Confluence space for the matrix: the space most design docs live in. */
export function guessSpaceKey(analysis, fallback) {
  const counts = {};
  for (const r of analysis.requirements) {
    for (const d of r.designs) {
      const m = /\/wiki\/spaces\/([^/]+)\//.exec(d.url);
      if (m) counts[m[1]] = (counts[m[1]] || 0) + 1;
    }
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : fallback;
}

/**
 * True if the current user may administer the project (project admin or Jira
 * admin). Uses "Get my permissions", whose documented OAuth scope is
 * read:jira-work (Jira REST v3 OpenAPI spec), so no new scope is needed.
 */
export async function canAdministerProject(projectKey) {
  const key = cleanProjectKey(projectKey);
  const res = await client('user').requestJira(
    route`/rest/api/3/mypermissions?projectKey=${key}&permissions=ADMINISTER_PROJECTS,ADMINISTER`,
  );
  if (!res.ok) {
    console.warn(`mypermissions for ${key} failed: ${res.status}`);
    return false;
  }
  const p = (await res.json()).permissions || {};
  return Boolean(p.ADMINISTER_PROJECTS?.havePermission || p.ADMINISTER?.havePermission);
}

/** Project key of an issue by id or key (used by link triggers, which only carry ids). */
export async function projectKeyOfIssue(idOrKey, as = 'app') {
  const res = await client(as).requestJira(route`/rest/api/3/issue/${idOrKey}?fields=project,labels`);
  if (!res.ok) return null;
  const data = await res.json();
  return { projectKey: data.fields?.project?.key, labels: data.fields?.labels || [] };
}

/** Map of key -> summary for Trace issues in a project that the viewer can see. */
export async function visibleSummaries(projectKey, settings = DEFAULT_SETTINGS) {
  const key = cleanProjectKey(projectKey);
  const out = new Map();
  let nextPageToken;
  do {
    const res = await client('user').requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql: `project = "${key}" AND labels in ${traceLabelsJql(settings)}`, fields: ['summary'], maxResults: 100, nextPageToken }),
    });
    const data = await json(res, 'visibility search');
    for (const i of data.issues) out.set(i.key, i.fields.summary);
    nextPageToken = data.nextPageToken;
  } while (nextPageToken && out.size < 1000);
  return out;
}

/**
 * Titles of Confluence pages the current viewer can see, in one batched v2
 * call per 250 ids, read as the user. Pages they cannot see are simply absent
 * from the result. Never cached.
 */
export async function pageTitlesForViewer(ids) {
  const unique = [...new Set(ids.map(String).filter((id) => /^\d+$/.test(id)))];
  const titles = new Map();
  for (let i = 0; i < unique.length; i += 250) {
    const batch = unique.slice(i, i + 250).join(',');
    try {
      const res = await client('user').requestConfluence(route`/wiki/api/v2/pages?id=${batch}&limit=250`);
      if (!res.ok) continue;
      for (const p of (await res.json()).results || []) titles.set(String(p.id), p.title);
    } catch (e) {
      console.warn(`page title lookup failed: ${e.message}`);
    }
  }
  return titles;
}
