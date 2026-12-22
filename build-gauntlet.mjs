// Builds the Gauntlet obstacle course (src/gauntlet) into dist-gauntlet/, on
// the main game's own page so its HUD and menus match. The rider model is
// embedded because some hosts can't serve .glb.
import * as esbuild from 'esbuild';
import fs from 'node:fs';

const r = await esbuild.build({ entryPoints: ['src/gauntlet/main.js'], bundle: true, minify: true, format: 'esm', write: false, loader: { '.jpg': 'dataurl', '.json': 'json' }, target: 'es2020' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const glb = fs.readFileSync('public/models/rider.glb').toString('base64');
const html = fs.readFileSync('src/index.html', 'utf8')
  .replace(/<title>.*?<\/title>/, '<title>Space Slides: The Gauntlet</title>')
  .replace(/(<meta name="claude:search" content=")[^"]*/, '$1A playable 3D obstacle course from the game Space Slides, part pinball table and part marble run. Drive an inflatable tube across moving pads, spinning bars, a plunger launch, bumpers and flippers, seesaws, a funnel, rolling drums and hammers against three rivals. Keyboard, gamepad and touch.')
  .replace('<!--BOOT-->', () => fs.readFileSync('src/boot.html', 'utf8'))
  .replace('<script type="module">/*BUNDLE*/', () => `<script>window.__RIDER_GLB_B64="${glb}";</script>\n<script type="module">${js}`);
fs.mkdirSync('dist-gauntlet/music', { recursive: true });
fs.writeFileSync('dist-gauntlet/index.html', html);
for (const s of fs.readdirSync('public/music')) if (/^(l2_|title)/.test(s)) fs.copyFileSync(`public/music/${s}`, `dist-gauntlet/music/${s}`);
console.log('dist-gauntlet/index.html', (html.length / 1024).toFixed(0), 'KB');
