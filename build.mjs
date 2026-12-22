// Bundles the game into one self-contained HTML file (dist/index.html).
import * as esbuild from 'esbuild';
import fs from 'node:fs';

const r = await esbuild.build({
  entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false,
  loader: { '.jpg': 'dataurl', '.json': 'json' }, target: 'es2020',
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('src/index.html', 'utf8').replace('/*BUNDLE*/', () => js)
  .replace('<!--BOOT-->', () => fs.readFileSync('src/boot.html', 'utf8'));
// INLINE_MODELS=1 embeds public/models/rider.glb as base64 (for hosts that can't serve .glb files),
// placed after the page body so the loading logo can paint first.
const inlineModels = process.env.INLINE_MODELS === '1';
const modelTag = inlineModels ? `<script>window.__RIDER_GLB_B64="${fs.readFileSync('public/models/rider.glb').toString('base64')}";</script>` : '';
const htmlOut = modelTag ? html.replace('<script type="module">', () => modelTag + '<script type="module">') : html;
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', htmlOut);
console.log('dist/index.html', (htmlOut.length / 1024).toFixed(0), 'KB');
fs.cpSync('public', 'dist', { recursive: true });
console.log('copied public/ (music)');
