// The Gauntlet runs on the main game's page (src/index.html). While it is being
// played the help, tricks and control names are reworded for an obstacle run;
// the returned function puts everything back.
const $ = (id) => document.getElementById(id);
export function dress({ menus, pads, glyph, ACTION_NAMES, TRICK_LIST }) {
  const names = { ...ACTION_NAMES }, tricks = [...TRICK_LIST], was = menus.key;
  Object.assign(ACTION_NAMES, { steer: 'Drive', tuck: 'Hop (tap on the beat), flip in the air', brake: 'Stop / backflip', map: 'See the whole course' });
  TRICK_LIST.splice(0, TRICK_LIST.length, ['Front flip', 'Hop, then press hop again in the air'], ['Backflip', 'In the air: hold stop'], ['Spin 180 / 360…', 'While a plunger or flipper throws you: steer'], ['Star grab', 'In the air: press water cannon'], ['On-beat landing ×1.5', 'Touch down on the beat']);
  const K = (t) => `<kbd class="g k">${t}</kbd>`, key = was.bind(menus);
  menus.key = (a) => {
    const d = menus.device, b = pads.binds();
    if (a === 'tuck') return d === 'pad' ? glyph(pads.fam, b.tuck) : d === 'touch' ? '<kbd class="g pill">HOP</kbd>' : K('Space');
    if (a === 'steer') return d === 'pad' ? '<kbd class="g pill">L-stick</kbd>' : d === 'touch' ? 'your left thumb' : `${K('↑')}${K('↓')}${K('←')}${K('→')} or ${K('W')}${K('A')}${K('S')}${K('D')}`;
    if (a === 'brake') return d === 'pad' ? glyph(pads.fam, b.brake) : d === 'touch' ? '<kbd class="g pill">STOP</kbd>' : K('↓');
    return key(a);
  };
  const tuck = $('tb-tuck').textContent, brake = $('tb-brake').textContent;
  $('tb-tuck').textContent = 'HOP'; $('tb-brake').textContent = 'STOP';
  const p = $('help').querySelector('.panel'), back = p.querySelector('[data-back]'), old = [...p.querySelectorAll('p')], mine = [];
  old.forEach((x) => { x.hidden = true; });
  for (const t of ['<b>The goal:</b> be first through the finish ring. You drive, stop and hop wherever you like. Nothing carries you along.',
    '<b>Drive:</b> <span data-act="steer"></span>. Let go to stop.',
    '<b>Hop:</b> <span data-act="tuck"></span>. Hold it to go higher. Press again in the air to flip and push forward. Hop on the beat, as the ring closes on your tube, to go higher still.',
    '<b>Orange and white stripes</b> knock you off. Fall in the water and you go back to the last checkpoint.',
    '<b>Plunger and flippers</b> fire on the beat. Sit on one and it throws you across.',
    '<b>Water cannon</b> <span data-act="cannon"></span> knocks rivals off. <b>Power orbs</b> hold one power, used with the same button: shield, magnet, wave or rocket.',
    '<b>Slow motion:</b> hold <span data-act="slow"></span>. <b>Hype</b> <span data-act="hype"></span> makes you fast and lets you smash through anything.',
    '<b>Map:</b> <span data-act="map"></span>. <b>Camera:</b> <span data-act="camera"></span>. <b>Pause:</b> <span data-act="pause"></span>.']) { const e = document.createElement('p'); e.innerHTML = t; p.insertBefore(e, back); mine.push(e); }
  menus.prompts();
  return () => {
    Object.assign(ACTION_NAMES, names); TRICK_LIST.splice(0, TRICK_LIST.length, ...tricks); delete menus.key;
    $('tb-tuck').textContent = tuck; $('tb-brake').textContent = brake;
    mine.forEach((e) => e.remove()); old.forEach((x) => { x.hidden = false; }); menus.prompts();
  };
}
