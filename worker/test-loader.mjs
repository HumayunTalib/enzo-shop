/* Lets Node import the Worker the way Wrangler bundles it: .json as data, admin .html / .ui.js / .ui.css as text.
   Used by test-signin.mjs: node --import ./test-loader.mjs test-signin.mjs */
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
import { readFile } from 'node:fs/promises';
export async function load(url, context, next) {
  if (/\\.json$/.test(url)) return { format: 'module', shortCircuit: true, source: 'export default ' + await readFile(new URL(url), 'utf8') };
  if (/\\.(html|ui\\.js|ui\\.css)$/.test(url)) return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(await readFile(new URL(url), 'utf8')) };
  return next(url, context);
}`));
