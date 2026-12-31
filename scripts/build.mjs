// One self-contained page: dist/index.html. The same page is the app, the hosted version and the shell of every portable export.
import { build } from 'esbuild'; import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname; mkdirSync(root + 'dist', { recursive: true });
const o = { bundle: true, minify: true, format: 'esm', write: false, target: 'es2022', legalComments: 'none', absWorkingDir: root };
const r = await build({ ...o, entryPoints: ['src/ui/app.js'], outdir: 'dist', external: ['./web-ifc.js'] }), js = r.outputFiles.find(f => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'), css = r.outputFiles.find(f => f.path.endsWith('.css')).text;
writeFileSync(root + 'dist/index.html', readFileSync(root + 'src/ui/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js));
// The IFC reader is large, so it is a separate file loaded only when a model is imported.
const w = await build({ ...o, stdin: { contents: "export * from 'web-ifc'", resolveDir: root }, external: ['module', 'fs', 'path', 'perf_hooks', 'os', 'worker_threads', 'crypto', 'url'], outfile: 'dist/web-ifc.js' }); writeFileSync(root + 'dist/web-ifc.js', w.outputFiles[0].text); copyFileSync(root + 'node_modules/web-ifc/web-ifc.wasm', root + 'dist/web-ifc.wasm');
console.log('dist/index.html', (js.length / 1024 | 0) + ' KB script');
