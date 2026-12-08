// Fake @forge/api for service tests: answers the few Jira/Confluence routes
// Trace reads from an in-memory project, and records every request path.
export const calls = [];
export const fake = { issues: [], admin: true, permissionsStatus: 200 };

export function route(strings, ...values) {
  return strings.reduce((acc, s, i) => acc + s + (i < values.length ? encodeURIComponent(values[i]) : ''), '');
}
const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

async function request(path, opts = {}) {
  calls.push({ path, body: opts.body ? JSON.parse(opts.body) : null });
  if (path.startsWith('/rest/api/3/field')) return reply([]);
  if (path.startsWith('/rest/api/3/serverInfo')) return reply({ baseUrl: 'https://example.atlassian.net' });
  if (path.startsWith('/rest/api/3/mypermissions')) {
    if (fake.permissionsStatus !== 200) return reply({ errorMessages: ['denied'] }, fake.permissionsStatus);
    return reply({ permissions: { ADMINISTER_PROJECTS: { havePermission: fake.admin }, ADMINISTER: { havePermission: false } } });
  }
  if (path.startsWith('/rest/api/3/search/jql')) {
    // Honour the label list in the JQL so tests see which labels were asked for.
    const jql = JSON.parse(opts.body).jql;
    const wanted = [...jql.matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase()).slice(1);
    const issues = fake.issues
      .filter((i) => i.labels.some((l) => wanted.includes(l.toLowerCase())))
      .map((i) => ({ key: i.key, fields: { summary: i.summary, status: { name: 'Done' }, labels: i.labels, description: null, issuelinks: i.issuelinks || [] } }));
    return reply({ issues });
  }
  if (/\/remotelink$/.test(path)) return reply([]);
  return reply({}, 404);
}
const client = { requestJira: request, requestConfluence: request };
export default { asUser: () => client, asApp: () => client };
