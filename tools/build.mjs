// Packs the whole game into one HTML file that runs from disk with a double-click.
import { build } from 'esbuild'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), at = (...p) => path.join(root, ...p);
const js = (await build({ entryPoints: [at('src/main.js')], bundle: true, format: 'iife', minify: true, target: 'es2022', write: false, legalComments: 'inline' })).outputFiles[0].text;
const mime = { '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.bin': 'application/octet-stream' }, pack = {};
for (const f of fs.readdirSync(at('assets')).sort()) if (mime[path.extname(f)]) pack[f] = `data:${mime[path.extname(f)]};base64,${fs.readFileSync(at('assets', f)).toString('base64')}`;
// the web page loads the models as base64 text, because some hosts will not serve .bin files
{ const b = fs.readFileSync(at('assets', 'models.bin')), n = 4, step = Math.ceil(b.length / n / 3) * 3; for (let i = 0; i < n; i++) fs.writeFileSync(at('assets', `models-${i + 1}.txt`), b.subarray(i * step, (i + 1) * step).toString('base64')); }
for (const f of fs.readdirSync(at('assets')).sort()) if (/^car-\w+\.txt$/.test(f)) pack[f] = fs.readFileSync(at('assets', f), 'utf8'); // modelled cars are base64 text already
const safe = s => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
let html = fs.readFileSync(at('index.html'), 'utf8').replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '').replace(/<script>globalThis\.__HAYATE_PARTS__[^\n]*\n/, '');
html = html.replace('<script type="module" src="./src/main.js"></script>', () => `<script>globalThis.__HAYATE_ASSETS__=${safe(JSON.stringify(pack))}</script>\n<script>${safe(js)}</script>`);
if (!html.includes('__HAYATE_ASSETS__=')) throw new Error('index.html: script tag not found');
fs.mkdirSync(at('dist'), { recursive: true }); const out = at('dist', 'hayate-coast.html'); fs.writeFileSync(out, html); console.log(out, (html.length / 1e6).toFixed(1) + ' MB');
