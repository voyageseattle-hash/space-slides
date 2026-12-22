// This page is the main game's own page (src/index.html). Here its title,
// help and control names are reworded for an obstacle run, and the modes this
// test doesn't have are taken off the menu.
const $ = (id) => document.getElementById(id);
export function dress({ menus, pads, glyph, ACTION_NAMES, TRICK_LIST, CREDITS }) {
  $('title').querySelector('.tag').textContent = 'The Gauntlet: a pinball and marble run obstacle course.';
  $('play').innerHTML = 'Run the Gauntlet ▶<small class="mg">9 obstacles · 3 rivals · 3 medals</small>';
  for (const id of ['endless', 'party-open', 'level-pick', 'party']) $(id).hidden = true;
  document.querySelectorAll('.vr-btn').forEach((b) => b.remove());
  $('title').querySelector('.title-opts .label').textContent = 'Obstacle test course';
  ACTION_NAMES.steer = 'Drive'; ACTION_NAMES.tuck = 'Hop (tap on the beat), flip in the air'; ACTION_NAMES.brake = 'Stop / backflip'; ACTION_NAMES.map = 'See the whole course';
  TRICK_LIST.splice(0, TRICK_LIST.length, ['Front flip', 'Hop, then press hop again in the air'], ['Backflip', 'In the air: hold stop'], ['Spin 180 / 360…', 'While a plunger or flipper throws you: steer'], ['Star grab', 'In the air: press water cannon'], ['On-beat landing ×1.5', 'Touch down on the beat']);
  const was = menus.key.bind(menus), K = (t) => `<kbd class="g k">${t}</kbd>`;
  menus.key = (a) => {
    const d = menus.device, b = pads.binds();
    if (a === 'tuck') return d === 'pad' ? glyph(pads.fam, b.tuck) : d === 'touch' ? '<kbd class="g pill">HOP</kbd>' : K('Space');
    if (a === 'steer') return d === 'pad' ? '<kbd class="g pill">L-stick</kbd>' : d === 'touch' ? 'your left thumb' : `${K('↑')}${K('↓')}${K('←')}${K('→')} or ${K('W')}${K('A')}${K('S')}${K('D')}`;
    if (a === 'brake') return d === 'pad' ? glyph(pads.fam, b.brake) : d === 'touch' ? '<kbd class="g pill">STOP</kbd>' : K('↓');
    return was(a);
  };
  $('tb-tuck').textContent = 'HOP'; $('tb-brake').textContent = 'STOP';
  const p = $('help').querySelector('.panel'), back = p.querySelector('[data-back]'); p.querySelectorAll('p').forEach((x) => x.remove());
  for (const t of ['<b>The goal:</b> be first through the finish ring. You drive, stop and hop wherever you like. Nothing carries you along.',
    '<b>Drive:</b> <span data-act="steer"></span>. Let go to stop.',
    '<b>Hop:</b> <span data-act="tuck"></span>. Hold it to go higher. Press again in the air to flip and push forward. Hop on the beat, as the ring closes on your tube, to go higher still.',
    '<b>Orange and white stripes</b> knock you off. Fall in the water and you go back to the last checkpoint.',
    '<b>Plunger and flippers</b> fire on the beat. Sit on one and it throws you across.',
    '<b>Water cannon</b> <span data-act="cannon"></span> knocks rivals off. <b>Power orbs</b> hold one power, used with the same button: shield, magnet, wave or rocket.',
    '<b>Slow motion:</b> hold <span data-act="slow"></span>. <b>Hype</b> <span data-act="hype"></span> makes you fast and lets you smash through anything.',
    '<b>Map:</b> <span data-act="map"></span>. <b>Camera:</b> <span data-act="camera"></span>. <b>Pause:</b> <span data-act="pause"></span>.']) { const e = document.createElement('p'); e.innerHTML = t; p.insertBefore(e, back); }
  $('credit-list').innerHTML = CREDITS.filter((c) => c.key === 'title' || c.key === 'l2').map((c) => `<li><b>${c.title}</b> · ${c.bpm} BPM</li>`).join('');
  const st = document.createElement('style');
  st.textContent = `#title{background:none!important}#title-art{display:none!important}#title .title-opts{align-items:center}#minimap{display:block!important;width:104px;height:160px;background:#06122a99;border:2px solid #ffffff33;cursor:pointer}body.dev-touch #minimap{width:52px;height:80px;top:12px;right:78px}@media(orientation:portrait){body.dev-touch #minimap{display:none!important}}#help .panel{width:min(900px,94vw);max-width:none;display:grid;grid-template-columns:1fr 1fr;gap:10px 28px;align-content:start}#help h2,#help .big{grid-column:1/-1}#help p{margin:0}@media(max-width:700px){#help .panel{display:block}#help p{margin:0 0 10px}}[hidden]{display:none!important}`;
  document.head.append(st); menus.prompts();
}
