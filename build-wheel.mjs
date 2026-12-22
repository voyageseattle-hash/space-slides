// Builds the Big Wheel test ride (src/wheel) into dist-wheel/, apart from the
// main game. The rider model is embedded because some hosts can't serve .glb.
import * as esbuild from 'esbuild';
import fs from 'node:fs';

const r = await esbuild.build({ entryPoints: ['src/wheel/main.js'], bundle: true, minify: true, format: 'esm', write: false, loader: { '.json': 'json' }, target: 'es2020' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const glb = fs.readFileSync('public/models/rider.glb').toString('base64');
const html = fs.readFileSync('src/wheel/index.html', 'utf8')
  .replace('<script type="module">/*BUNDLE*/', () => `<script>window.__RIDER_GLB_B64="${glb}";</script>\n<script type="module">${js}`);
fs.mkdirSync('dist-wheel/music', { recursive: true });
fs.writeFileSync('dist-wheel/index.html', html);
for (const s of ['base', 'groove', 'top']) fs.copyFileSync(`public/music/l2_${s}.mp3`, `dist-wheel/music/l2_${s}.mp3`);
console.log('dist-wheel/index.html', (html.length / 1024).toFixed(0), 'KB');
