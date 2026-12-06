// Stand-in for @forge/api when running Trace's handlers locally against the
// real site with basic auth (FORGE_EMAIL / FORGE_API_TOKEN). Local testing only.
const SITE = `https://${process.env.TRACE_SITE || 'one-atlas-xjss.atlassian.net'}`;
const AUTH = 'Basic ' + Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64');

export function route(strings, ...values) {
  return strings.reduce((acc, s, i) => acc + s + (i < values.length ? encodeURIComponent(values[i]) : ''), '');
}
const request = (path, opts = {}) =>
  fetch(SITE + path, { ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}), Authorization: AUTH } });
const client = { requestJira: request, requestConfluence: request };
export default { asUser: () => client, asApp: () => client };
