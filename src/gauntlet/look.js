// How the Gauntlet looks: glossy padded pads with chasing edge lamps, pinball
// bumpers, and pools of lit water to fall into. One rule keeps it readable at
// speed: anything striped orange and white will knock you off.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ENV, GLSL_LIB } from '../tubes.js';
import { MU } from '../music.js';
import { buildPath } from '../track.js';
import { clearTube, clamps, waterFor, glowMat, sign, mats, CYAN, PURPLE } from '../wheel/look.js';
import { LEGS, SECTIONS, GRAV, RAD, throwVel } from './course.js';

export { mats };
const track = (m) => { mats.push(m); return m; };
const VS = `varying vec3 vP, vL, vN, vW; varying vec2 vUv; void main(){ vP=position; vL=normal; vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const LIT = `uniform samplerCube uEnv; uniform float uTime, uBeat, uBeatT; varying vec3 vP, vL, vN, vW; varying vec2 vUv;
  vec3 gloss(vec3 c, float k){ vec3 n=normalize(vN), V=normalize(cameraPosition-vW); if(dot(n,V)<0.) n=-n; vec3 L=normalize(vec3(.4,.85,.35)), r=reflect(-V,n);
    float f=pow(max(1. - max(dot(n, V), 0.), 0.),3.); return c*(.5+.5*max(dot(n,L),0.)+.12*n.y) + textureCube(uEnv,r).rgb*(.1+.55*f)*k + pow(max(dot(r,L),0.),46.)*.5*k + c*f*.35; }`;
const base = (o) => ({ uTime: { value: 0 }, uEnv: ENV, uHit: { value: 0 }, ...MU, ...o });

// pads: colour, a pattern on top, and lamps chasing round the edge on the beat
const PATTERN = { deck: 0, plank: 1, alley: 2, table: 3, chute: 4, rail: 5, disc: 6 };
function padMat(c) {
  const round = c.type === 'cyl';
  return track(new THREE.ShaderMaterial({
    uniforms: base({ uC: { value: new THREE.Color(c.col || '#7a4dff') }, uH: { value: round ? new THREE.Vector3(c.r, c.h, c.r) : new THREE.Vector3(c.hx, c.hy, c.hz) } }),
    defines: { PAT: PATTERN[c.look] ?? 0, ...(round ? { ROUND: 1 } : {}) }, vertexShader: VS,
    fragmentShader: GLSL_LIB + LIT + /* glsl */`uniform vec3 uC, uH; uniform float uHit;
      void main(){
        #ifdef ROUND
        float rr=length(vP.xz), e=uH.x-rr, along=atan(vP.z,vP.x)*uH.x;
        #else
        float ex=uH.x-abs(vP.x), ez=uH.z-abs(vP.z), e=min(ex,ez), along=ex<ez?vP.z:vP.x+uH.z;
        #endif
        vec3 c=uC, glow=vec3(0.); float top=step(.6,vL.y);
        #if PAT==0
        vec2 g=floor(vP.xz/2.); c*=mix(1.,.8,mod(g.x+g.y,2.)*top);
        #elif PAT==1
        c=mix(c,vec3(.93,.95,1.),top*smoothstep(.06,.0,abs(fract(vP.z/3.)-.5)-.2)*.55);
        #elif PAT==2
        c=mix(c,c*1.7,top*step(.5,fract((-vP.z+abs(vP.x))/4.5)));
        #elif PAT==3
        { float lane=smoothstep(.10,.04,abs(fract(vP.x/5.7+.5)-.5)-.0); c*=.62+.25*n3(vec3(vP.xz*.12,1.));
          float ring=smoothstep(.5,.15,abs(length(vP.xz-vec2(0.,4.))-9.))+smoothstep(.4,.1,abs(length(vP.xz-vec2(0.,4.))-13.5));
          float ch=smoothstep(.1,.02,abs(fract((vP.z+abs(vP.x)*.8)/9.+uBeatT*.25)-.5)-.04)*smoothstep(6.,3.,abs(abs(vP.x)-6.));
          glow+=top*(vec3(.2,.8,1.)*ring*(.35+.5*uBeat)+vec3(1.,.35,.8)*ch*.6+vec3(.5,.4,1.)*lane*.12); }
        #elif PAT==4
        { float w=n3(vec3(vP.x*.8,vP.z*.22+uTime*3.4,uTime*.5))*.6+n3(vec3(vP.x*2.2,vP.z*.6+uTime*6.,uTime))*.4;
          c=mix(c*.55,vec3(.7,.95,1.),smoothstep(.55,.85,w)*top*.8); float ch=smoothstep(.12,.04,abs(fract((vP.z+abs(vP.x))/7.+uBeatT*.5)-.5)-.05); glow+=top*ch*vec3(.3,.9,1.)*.45; }
        #elif PAT==5
        c=mix(c,vec3(1.),step(.5,fract(vP.z/6.))*.75);
        #else
        { float a=atan(vP.z,vP.x), r=length(vP.xz); c*=mix(1.,.62,step(.5,fract(a*8./6.2832))*top); glow+=top*vec3(1.,.4,.8)*smoothstep(.25,.05,abs(r-9.))*(.5+.6*uBeat); }
        #endif
        vec3 col=gloss(c,1.);
        float lamp=smoothstep(.27,.17,length(vec2(e-.55,(fract(along/1.6)-.5)*1.6)))*step(.55,vL.y);
        float run=.35+1.5*pow(.5+.5*cos((along/12.8-uBeatT*.5)*6.2832),4.);
        #if PAT!=5
        col=mix(col,mix(vec3(1.,.85,.45),vec3(.5,.95,1.),step(.5,fract(along/3.2)))*(run+.5*uBeat),lamp);
        #endif
        gl_FragColor=vec4(col+glow+uC*uHit*.8,1.); }`,
  }));
}
// orange and white: keep clear
const danger = () => track(new THREE.ShaderMaterial({ uniforms: base({}), vertexShader: VS,
  fragmentShader: LIT + `void main(){ float k=step(.5,fract((vP.x+vP.y*.5)/2.4)); vec3 c=mix(vec3(1.,.36,.05),vec3(.96,.97,1.),k); gl_FragColor=vec4(gloss(c,.9)+vec3(1.,.3,.05)*(1.-k)*(.12+.35*uBeat),1.); }` }));
const drumMat = () => track(new THREE.ShaderMaterial({ uniforms: base({}), vertexShader: VS,
  fragmentShader: LIT + `void main(){ float a=atan(vP.z,vP.y)/6.2832; float k=fract(a*6.+vP.x*.09); vec3 c=mix(vec3(.42,.22,1.),vec3(.1,.62,1.),step(.5,k)); float l=smoothstep(.05,.02,min(abs(k-.5),min(k,1.-k))); gl_FragColor=vec4(gloss(c,1.)+vec3(.6,.95,1.)*l*(.5+.7*uBeat),1.); }` }));
const solid = (color, k = 0.7) => new THREE.ShaderMaterial({ uniforms: base({ uC: { value: new THREE.Color(color) } }), vertexShader: VS, fragmentShader: LIT + `uniform vec3 uC; void main(){ gl_FragColor=vec4(gloss(uC,${k.toFixed(2)}),1.); }` });

function bumperMesh(c) {
  const g = new THREE.Group(), r = c.r, h = c.h;
  const m = track(new THREE.ShaderMaterial({ uniforms: base({}), vertexShader: VS, fragmentShader: LIT + `uniform float uHit; void main(){ float a=length(vP.xz)/${r.toFixed(2)}; float star=smoothstep(.02,.0,a-.42-.2*cos(atan(vP.z,vP.x)*5.)); vec3 c=mix(vec3(1.,.2,.6),vec3(1.,.92,.55),star);
    gl_FragColor=vec4(gloss(c,1.)*(.8+.3*uBeat)+c*uHit*1.6,1.); }` }));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 1.02, 32, 12, 0, 7, 0, Math.PI / 2), m); cap.scale.y = 0.45; cap.position.y = h * 0.55;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.8, h * 2, 28), solid('#eef4ff'));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.95, 0.24, 10, 40), glowMat(CYAN, { core: 2, power: 1.25 })); ring.rotation.x = Math.PI / 2; ring.position.y = -0.15;
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.3, 28), solid('#5a2bd6')); skirt.position.y = -h + 0.2;
  g.add(cap, body, ring, skirt); g.userData.hit = m; return g;
}

// ---------------------------------------------------------------- one mesh per collider
export function makeMeshes(run) {
  const g = new THREE.Group(), hz = danger(), dr = drumMat(), steel = solid('#8a97b8', 1);
  for (const c of run.cols) {
    let m;
    if (c.look === 'bar') {
      m = new THREE.Group(); const b = new THREE.Mesh(new THREE.CapsuleGeometry(c.r, c.hl * 2, 8, 20).rotateZ(Math.PI / 2), hz); m.add(b);
    } else if (c.look === 'hammer') {
      m = new THREE.Group();
      const head = new THREE.Mesh(new THREE.CapsuleGeometry(c.r, c.hl * 2, 10, 24).rotateZ(Math.PI / 2), hz), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 10, 10), steel); rod.position.y = 5; m.add(head, rod);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(9.6, 0.4, 10, 48, Math.PI), glowMat(c.i % 2 ? PURPLE : CYAN, { core: 0.12 })); arch.matrixAutoUpdate = false;
      arch.matrix.makeTranslation(0, c.hang - 9.6, -c.f).premultiply(LEGS[c.leg].m); g.add(arch);
      for (const s of [-9.6, 9.6]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 14, 12), steel); LEGS[c.leg].at(c.f, s, c.hang - 16.6, leg.position); g.add(leg); }
    } else if (c.look === 'drum') m = new THREE.Mesh(new THREE.CapsuleGeometry(c.r, c.hl * 2, 16, 48).rotateZ(Math.PI / 2), dr);
    else if (c.look === 'bumper') m = bumperMesh(c);
    else if (c.look === 'sling') m = new THREE.Mesh(new THREE.CapsuleGeometry(c.r, c.hl * 2, 8, 20).rotateZ(Math.PI / 2), glowMat('#ff4fa6', { core: 0.1, body: 0.55 }));
    else if (c.look === 'funnel') m = funnel(c);
    else if (c.look === 'plunger') m = plungerMesh(c);
    else if (c.look === 'flipper') m = flipperMesh(c);
    else if (c.type === 'cyl') m = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r * 0.94, c.h * 2, 72, 1), padMat(c));
    else m = new THREE.Mesh(new RoundedBoxGeometry(c.hx * 2, c.hy * 2, c.hz * 2, 4, Math.min(0.55, c.hx * 0.7, c.hy * 0.8)), padMat(c));
    m.matrixAutoUpdate = false; m.matrix.copy(c.m); c.mesh = m; g.add(m);
    if (c.look === 'plank') { // the pivot it rocks on
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, c.axis === 'x' ? c.hx * 2.2 : c.hz * 1.6, 20), glowMat('#ffd05e', { core: 0.1 }));
      LEGS[c.leg].at(c.f, c.s, -1.7, p.position); p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.axis === 'x' ? LEGS[c.leg].right : LEGS[c.leg].fwd); g.add(p);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 11, 16), steel); LEGS[c.leg].at(c.f, c.s, -7.6, post.position); g.add(post);
    }
  }
  return g;
}
// throwers glow brighter as their beat comes round, then snap
const chargeMat = (col) => track(new THREE.ShaderMaterial({ uniforms: base({ uC: { value: new THREE.Color(col) }, uCharge: { value: 0 } }), vertexShader: VS,
  fragmentShader: LIT + `uniform vec3 uC; uniform float uCharge; void main(){ float r=length(vP.xz); float k=smoothstep(.12,.0,abs(fract(r*.5-uCharge*2.)-.5)-.12); vec3 c=mix(uC*.6,vec3(1.,.95,.7),k*uCharge); gl_FragColor=vec4(gloss(c,.8)+uC*uCharge*uCharge*1.1,1.); }` }));
function plungerMesh(c) {
  const g = new THREE.Group(), m = chargeMat('#ffb020'), top = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r, 0.6, 48), m); g.add(top);
  const pts = []; for (let i = 0; i <= 160; i++) { const a = i / 160 * 5 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * 2, -i / 160 * 5 - 0.4, Math.sin(a) * 2)); }
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.2, 8), solid('#c9d6f5', 1)));
  g.userData = { move: top, charge: m }; return g;
}
function flipperMesh(c) {
  const g = new THREE.Group(), m = chargeMat('#ff3f7f'), arm = new THREE.Group(), b = new THREE.Mesh(new RoundedBoxGeometry(c.hx * 2, 1, c.hz * 2, 4, 0.45), m);
  b.position.z = -c.hz; arm.position.z = c.hz; arm.add(b);
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, c.hx * 2.1, 20).rotateZ(Math.PI / 2), glowMat('#ffd05e', { core: 0.1 })); arm.add(hinge); g.add(arm);
  g.userData = { arm, charge: m }; return g;
}
function funnel(c) {
  const p = []; for (let i = 0; i <= 24; i++) { const r = c.r0 + (c.r1 - c.r0) * i / 24; p.push(new THREE.Vector2(r, (r - c.r0) * c.k)); }
  const m = track(new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: base({}), vertexShader: VS,
    fragmentShader: GLSL_LIB + LIT + `void main(){ float r=length(vP.xz), a=atan(vP.z,vP.x)/6.2832; float s=fract(a*6.+log(r)*2.6+uTime*.35); float w=n3(vec3(a*40.,r*1.4-uTime*2.,0.)); vec3 c=mix(vec3(.10,.22,.85),vec3(.45,.2,1.),smoothstep(.45,.55,s)); c=mix(c,vec3(.75,.95,1.),smoothstep(.62,.9,w)*.45);
      float l=smoothstep(.04,.01,abs(s-.5))+smoothstep(.35,.1,abs(r-${c.r1.toFixed(2)}+.4))+smoothstep(.3,.1,abs(r-${c.r0.toFixed(2)}-.3)); gl_FragColor=vec4(gloss(c,1.)+vec3(.4,.95,1.)*l*(.6+.8*uBeat),1.); }` }));
  return new THREE.Mesh(new THREE.LatheGeometry(p, 96), m);
}

// ---------------------------------------------------------------- scenery
function pool(leg, f, s, y, len, w) {
  const m = track(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: base({ uS: { value: new THREE.Vector2(w / 2, len / 2) } }), vertexShader: VS,
    fragmentShader: GLSL_LIB + LIT + /* glsl */`uniform vec2 uS;
      float web(vec2 p){ vec2 q=p+vec2(n3(vec3(p*.12,uTime*.25)),n3(vec3(p*.12+7.,uTime*.25)))*7.; float a=abs(sin(q.x*.32)+sin(q.y*.36+q.x*.12)); return smoothstep(.22,.0,a); }
      void main(){ vec2 e=uS-abs(vP.xy); float ed=min(e.x,e.y); float w=web(vP.xy)+.6*web(vP.yx*1.7+20.);
        vec3 V=normalize(cameraPosition-vW), n=normalize(vec3(n3(vec3(vP.xy*.4,uTime*.7))-.5,3.,n3(vec3(vP.yx*.4,uTime*.7))-.5)); float f=pow(max(1. - max(dot(n, V), 0.), 0.),3.);
        vec3 c=mix(vec3(.02,.16,.55),vec3(.05,.45,.8),n3(vec3(vP.xy*.05,uTime*.1)))+vec3(.3,.85,1.)*w*(.22+.14*uBeat)+textureCube(uEnv,reflect(-V,n)).rgb*(.15+f*.8);
        c+=vec3(.5,.95,1.)*smoothstep(1.,.3,abs(ed-.8))*(.7+.5*uBeat); gl_FragColor=vec4(c,.9*smoothstep(0.,.2,ed)); }` }));
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, len), m); p.rotation.set(-Math.PI / 2, 0, LEGS[leg].yaw); LEGS[leg].at(f, s, y, p.position); p.renderOrder = -1; return p;
}
export function scenery(run) {
  const g = new THREE.Group();
  g.add(pool(0, 58, 0, -11.5, 150, 64), pool(0, 190, 0, 1.5, 104, 76), pool(1, 34, 10, -12.5 + 0, 74, 56), pool(2, 48, 0, -12.5, 130, 66), pool(2, 200, 0, -31, 170, 90));
  // the start of each part: a lit arch with its name
  SECTIONS.forEach((c, i) => {
    if (i === 3) return;
    const L = LEGS[c.leg], w = i === 0 ? 9.5 : 7.4, f = i === 0 ? 9 : c.f + 3.4, y = c.y - LEGS[c.leg].m.elements[13];
    const a = new THREE.Mesh(new THREE.TorusGeometry(w, 0.42, 12, 56, Math.PI), glowMat(i % 2 ? CYAN : PURPLE, { core: 0.14 })); L.at(f, 0, y, a.position); a.rotation.y = L.yaw; g.add(a);
    const t = sign(c.name.toUpperCase(), '#ffffff', 12); L.at(f, 0, y + w + 1.8, t.position); t.material.depthTest = true; g.add(t);
  });
  const big = sign('PINBALL TABLE', '#ffd05e', 38); LEGS[0].at(213, 0, 37, big.position); big.material.depthTest = true; g.add(big);
  // clear slides weave round the course, water running through them
  const ways = [
    [[-70, -30, 40], [-52, 4, -10], [-34, 22, -70], [-30, 10, -130], [-46, -6, -190], [-20, 2, -250], [40, 34, -280], [110, 44, -262], [150, 20, -210], [146, -8, -140], [160, -30, -60], [130, -60, 10]],
    [[60, 70, 30], [38, 52, -20], [24, 34, -64], [44, 24, -110], [62, 38, -150], [44, 54, -196], [-10, 58, -224], [-60, 40, -200], [-84, 8, -150], [-70, -40, -90], [-90, -70, -20]],
  ];
  for (const w of ways) {
    const p = buildPath(w), t = clearTube(p, false); t.material.uniforms.uFull.value = 1; g.add(t, waterFor(p, 40), clamps(p, 8, p.len - 8, 18));
  }
  return g;
}
export function hoopMesh(finish) {
  const g = new THREE.Group(), r = finish ? 9 : 5;
  g.add(new THREE.Mesh(new THREE.TorusGeometry(r, finish ? 0.7 : 0.42, 14, 72), glowMat(finish ? '#ffd05e' : CYAN, { core: 2, power: 1.35 })));
  if (finish) { g.add(new THREE.Mesh(new THREE.TorusGeometry(r + 1.7, 0.4, 12, 72), glowMat('#ff4fa6', { core: 2, power: 1.2 }))); const t = sign('FINISH', '#ffd05e', 16); t.position.y = r + 4.6; g.add(t); }
  return g;
}
// where a thrower's rider is, a share of the way through the flight
export function arcPoint(c, k, pos, dir) {
  const p0 = new THREE.Vector3().setFromMatrixPosition(c.m); p0.y += RAD; const v = throwVel(c, p0, new THREE.Vector3()), t = k * c.T;
  pos.copy(p0).addScaledVector(v, t); pos.y -= GRAV * t * t / 2; dir.copy(v); dir.y -= GRAV * t; return pos;
}
