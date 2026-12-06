// Run a Trace Rovo action locally against the real site, with @forge/api
// replaced by a basic-auth shim and @forge/kvs by an in-memory map. Example:
//   node scripts/local/run.mjs findGaps '{"projectKey":"IPMP"}'
// Note: the shim calls the APIs as the FORGE_EMAIL user, not through Forge.
import { registerHooks } from 'node:module';
const shims = {
  '@forge/api': new URL('./forge-api-shim.js', import.meta.url).href,
  '@forge/kvs': new URL('./forge-kvs-shim.js', import.meta.url).href,
};
registerHooks({
  resolve(specifier, context, next) {
    return shims[specifier] ? { url: shims[specifier], shortCircuit: true } : next(specifier, context);
  },
});
const [name, json = '{}'] = process.argv.slice(2);
console.log = console.error; // handler logs go to stderr, the result to stdout
const actions = await import('../../src/index.js');
if (!actions[name]) { console.error(`unknown action ${name}`); process.exit(1); }
const out = await actions[name](JSON.parse(json));
process.stdout.write(JSON.stringify(out ?? null, null, 2) + String.fromCharCode(10));
