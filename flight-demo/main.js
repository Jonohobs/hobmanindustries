import * as THREE from 'three';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const liftBar = document.getElementById('liftBar');
const fieldBar = document.getElementById('fieldBar');
const helpEl = document.getElementById('help');
if (matchMedia('(pointer: coarse)').matches) {
    statusEl.textContent = 'Left stick flies; drag right to look. LIFT grabs, PULSE throws, HOVER brakes.';
}

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const PLAYER_RADIUS = 0.55;
const PLAYER_HALF_HEIGHT = 0.9;
const CARRIER_SPREAD = 3.6; // close together, so the lift lines hang near vertical
const CARRIER_ABOVE_AVATAR = 14;
const CARRIER_ROOF_CLEARANCE = 3.2;
const CHASE_DISTANCE = 8.6;
// With the mechanism shown, the camera sits far enough back and up to frame all four drones and the blimps.
const REVEAL_DISTANCE = 48;
const REVEAL_ELEVATION = 0.32;
// The blimps lift. Four winch drones sit far out to the front, back, left and right, small as
// distant birds and barely above the pilot, so their lines pull almost horizontally.
const DRONE_REACH = 30;
const DRONE_HEIGHT = 2;
const DRONE_SCALE = 1.4;
// Buildings get in the way: a drone climbs or swings round to keep its line clear, and lets go
// when neither works.
const LINE_CLEARANCE = 0.4;
const LOWEST_STRING = 0.9;
const DRONE_MAX_CLIMB_ANGLE = 0.85; // steeper than this, a line can't pull usefully sideways
const DRONE_CLIMB_SPEED = 32;
const DRONE_SWING_SPEED = 1.2; // radians a second
const DRONE_SWINGS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05];
const DRONE_PULL_STEP = 1.6; // extra reach of the drone doing the pulling
const DRONE_MAX_PITCH = 0.42;
const DRONE_MAX_ROLL = 0.3;
// Reproducible city layout and grouped motion tuning; units are illustrative.
const seed = Number(new URLSearchParams(location.search).get('seed') || 260926) >>> 0;
let randomState = seed;
function random() { randomState = (1664525 * randomState + 1013904223) >>> 0; return randomState / 4294967296; }
// Peter Pan turns to fly head first any way at one speed. Superman faces the gaze, strafes, and reverses quickly.
const motion = { panSpeed: 12, heroSpeed: 21, strafeSpeed: 12, heroReverseSpeed: 16, boost: 1.7, pull: 7, response: 2.8, brake: 7, maxHeight: 62, radius: 115 };
const experience = { style: 'pan', reveal: true };
const telemetry = document.getElementById('telemetry');
const mechanismNote = document.getElementById('mechanismNote');
function syncExperience() {
  document.getElementById('flightStyle').textContent = `Flight: ${experience.style === 'pan' ? 'Peter Pan' : 'Superman'}`;
  document.getElementById('revealWeb').setAttribute('aria-pressed', String(experience.reveal));
  document.getElementById('revealWeb').textContent = experience.reveal ? 'Hide mechanism' : 'Reveal mechanism';
  mechanismNote.textContent = experience.reveal
    ? 'Illustrative load path: blimps hold you up → four outlying drones pull you sideways → harness / object. Buildings can block a drone’s line, which weakens the pull. Brightness shows relative load, not measured force.'
    : 'Hover, climb, then soar. Reveal the mechanism to see the hidden load path.';
}
document.getElementById('flightStyle').onclick = () => { experience.style = experience.style === 'pan' ? 'hero' : 'pan'; syncExperience(); };
document.getElementById('revealWeb').onclick = () => { experience.reveal = !experience.reveal; syncExperience(); };
const helpButton = document.getElementById('helpToggle');
helpButton.onclick = () => {
  const open = helpEl.classList.toggle('open');
  helpButton.setAttribute('aria-expanded', String(open));
  helpButton.textContent = open ? 'Fewer controls' : 'All controls';
};
document.getElementById('restart').onclick = () => pressed.add('KeyR');
syncExperience();

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c1a2c);
scene.fog = new THREE.FogExp2(0x0a1626, 0.006);

const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 400);
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

scene.add(new THREE.HemisphereLight(0xb8d2f2, 0x11203a, 1.5));
const sun = new THREE.DirectionalLight(0x9ec8ff, 1.1);
sun.position.set(-30, 60, -20);
scene.add(sun);

// ---------- materials ----------
const towerMat = new THREE.MeshStandardMaterial({ color: 0x27435f, roughness: 0.85, metalness: 0.25, emissive: 0x14273d, emissiveIntensity: 0.5, transparent: true, opacity: 0.95 });
const towerEdgeMat = new THREE.LineBasicMaterial({ color: 0x7eb8ff, transparent: true, opacity: 0.35 });
const cargoMats = {};
function cargoMat(hex) {
  if (!cargoMats[hex]) cargoMats[hex] = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.22, roughness: 0.55, metalness: 0.3 });
  return cargoMats[hex];
}

// ---------- ground ----------
const grid = new THREE.GridHelper(160, 32, 0x33608e, 0x1c3a58);
grid.material.transparent = true; grid.material.opacity = 0.5;
scene.add(grid);
const groundPlane = new THREE.Mesh(
  new THREE.CircleGeometry(90, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x0a1626, roughness: 1 })
);
groundPlane.position.y = -0.02;
scene.add(groundPlane);

// ---------- stars ----------
{
  const n = 500, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = random() * TAU, r = 150 + random() * 120, y = 25 + random() * 140;
    pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9ec8ff, size: 0.55, transparent: true, opacity: 0.75, sizeAttenuation: true })));
}

// ---------- towers ----------
const towers = [];
for (let i = 0; i < 32; i++) {
  const ring = 30 + (i % 8) * 9, a = (i * 2.399) % TAU;
  const h = 6 + random() * 18, w = 1.4 + random() * 2.6;
  const x = Math.cos(a) * ring, z = Math.sin(a) * ring + 22;
  const geo = new THREE.BoxGeometry(w * 2, h, w * 2);
  const mesh = new THREE.Mesh(geo, towerMat);
  mesh.position.set(x, h / 2, z);
  scene.add(mesh);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), towerEdgeMat);
  edges.position.copy(mesh.position);
  scene.add(edges);
  if (i % 4 === 0) { // rooftop antenna
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3), new THREE.MeshBasicMaterial({ color: 0x7eb8ff }));
    ant.position.set(x, h + 1.5, z);
    scene.add(ant);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.16), new THREE.MeshBasicMaterial({ color: 0xff5d7a }));
    tip.position.set(x, h + 3, z);
    tip.userData.blink = random() * TAU;
    scene.add(tip);
    towers.push({ blinkTip: tip });
  }
  towers.push({ x, z, h, w, mesh });
}
const buildingTowers = towers.filter(t => t.mesh);
const towerMeshes = buildingTowers.map(t => t.mesh);
const tallestBuildingTop = buildingTowers.reduce((top, tower) => Math.max(top, tower.h), 0);
const rooftopDrones = [];
const cameraRaycaster = new THREE.Raycaster();
// Buildings between the wide camera and the rig turn to glass, so they never hide how it works.
const glassTowerMat = towerMat.clone();
glassTowerMat.depthWrite = false;
const glassUntil = new Map();
const reticle = document.getElementById('reticle');
let revealAim = -0.15;
// Whatever the window size, any panel that would sit over the pilot fades until they are clear of it.
const panels = ['mission', 'hud', 'experience', 'help', 'mechanismNote'].map(id => document.getElementById(id));
let panelCheck = 0;
function keepPilotUncovered() {
  if (panelCheck++ % 6) return;
  const middle = avatar.position.clone().project(camera);
  const x = (middle.x + 1) / 2 * innerWidth, y = (1 - middle.y) / 2 * innerHeight;
  const reach = 1.5 * innerHeight / (2 * Math.tan(camera.fov * Math.PI / 360) * camera.position.distanceTo(avatar.position)) + 6;
  for (const panel of panels) {
    const box = panel.getBoundingClientRect();
    const covered = Math.hypot(x - clamp(x, box.left, box.right), y - clamp(y, box.top, box.bottom)) < reach;
    panel.classList.toggle('pilot-behind', covered);
  }
}
function showRigThroughBuildings(now) {
  glassTowerMat.color.copy(towerMat.color);
  glassTowerMat.emissive.copy(towerMat.emissive);
  glassTowerMat.opacity = 0.12;
  if (experience.reveal) {
    const targets = [avatar.position, ...rooftopDrones.map(drone => drone.position), ...carrierBlimps.map(blimp => blimp.position)];
    if (player.grabbed) targets.push(player.grabbed.mesh.position);
    for (const target of targets) {
      const ray = target.clone().sub(camera.position);
      cameraRaycaster.far = ray.length();
      cameraRaycaster.set(camera.position, ray.normalize());
      for (const hit of cameraRaycaster.intersectObjects(towerMeshes, false)) glassUntil.set(hit.object, now + 300);
    }
    for (const tower of buildingTowers) {
      if (camera.position.y < tower.h + 4 && Math.hypot(tower.x - camera.position.x, tower.z - camera.position.z) < 14) glassUntil.set(tower.mesh, now + 300);
    }
  }
  for (const mesh of towerMeshes) mesh.material = experience.reveal && glassUntil.get(mesh) > now ? glassTowerMat : towerMat;
}

// ---------- pads ----------
const padPositions = [V(-16, 0.04, 16), V(0, 0.04, 24), V(16, 0.04, 16)];
for (const p of padPositions) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.1, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7dffcf }));
  ring.position.copy(p);
  scene.add(ring);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.4, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7dffcf, transparent: true, opacity: 0.10 }));
  disc.position.copy(p).y += 0.01;
  scene.add(disc);
}

// ---------- blimp drone hubs ----------
function makeBlimp(carrier = false) {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16).scale(2.6, 1, 1),
    carrier
      ? new THREE.MeshStandardMaterial({ color: 0xa9cdec, roughness: 0.55, metalness: 0.1, emissive: 0x3d6f9c, emissiveIntensity: 0.55 })
      : new THREE.MeshStandardMaterial({ color: 0x24405e, roughness: 0.6, metalness: 0.35, emissive: 0x0d1e33, emissiveIntensity: 0.6 })
  );
  g.add(hull);
  const stripe = new THREE.Mesh(new THREE.SphereGeometry(1.004, 24, 16).scale(2.6, 1, 1),
    new THREE.MeshBasicMaterial({ color: carrier ? 0xe7f6ff : 0x7eb8ff, wireframe: true, transparent: true, opacity: carrier ? 0.22 : 0.10 }));
  g.add(stripe);
  const finMat = new THREE.MeshStandardMaterial(carrier
    ? { color: 0x4f86b8, roughness: 0.7, emissive: 0x24507a, emissiveIntensity: 0.6 }
    : { color: 0x30567e, roughness: 0.7 });
  for (const [ry, rz] of [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.7), finMat);
    fin.position.set(-2.3, ry, rz);
    fin.rotation.x = rz !== 0 ? Math.PI / 2 : 0;
    g.add(fin);
  }
  const gondola = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.4, 0.5), finMat);
  gondola.position.y = -1.15;
  g.add(gondola);
  const nav = new THREE.Mesh(new THREE.SphereGeometry(0.12), new THREE.MeshBasicMaterial({ color: 0x7dffcf }));
  nav.position.set(2.55, 0, 0);
  g.add(nav);
  g.userData.nav = nav;
  // load-bearing winch and pulley under the gondola
  const winch = new THREE.Group();
  winch.position.y = -1.35;
  const winchWheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.055, 8, 22),
    new THREE.MeshStandardMaterial({ color: 0xc8efff, emissive: 0x2c7898, emissiveIntensity: 0.85, metalness: 0.8, roughness: 0.28 })
  );
  winch.add(winchWheel);
  const winchAxle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 0.25, 10).rotateX(Math.PI / 2),
    finMat
  );
  winch.add(winchAxle);
  g.add(winch);
  g.userData.winchWheel = winchWheel;
  return g;
}
const blimps = [];
for (let i = 0; i < 5; i++) {
  const b = makeBlimp(i < 2);
  const a = (i / 5) * TAU;
  if (i < 2) b.scale.setScalar(1.6);
  b.userData.orbit = i < 2
    ? { role: 'carrier', side: i === 0 ? -1 : 1, bob: i * Math.PI }
    : { role: 'patrol', a, r: 31 + (i % 3) * 10, y: 44 + (i % 2) * 7, speed: 0.018 + i * 0.004, bob: i * 1.7 };
  scene.add(b);
  blimps.push(b);
}
const carrierBlimps = blimps.slice(0, 2);
function blimpAnchor(b) { return b.localToWorld(V(0, -1.35, 0)); }
function nearestBlimps(p, count = 2) {
  return blimps.map(b => ({ b, d: blimpAnchor(b).distanceTo(p) })).sort((x, y) => x.d - y.d).slice(0, count).map(x => x.b);
}
function fieldAnchorPoint(anchor) {
  return anchor.userData.fieldPoint
    ? anchor.userData.fieldPoint.getWorldPosition(V())
    : blimpAnchor(anchor);
}
function telekinesisAnchorNodes() {
  // The trolley under the blimps takes the weight; front, left and right drones steer.
  return [pulleyTrolley, rooftopDrones[0], rooftopDrones[2], rooftopDrones[3]];
}

// ---------- player ----------
const player = {
  pos: V(0, 5.5, -14), vel: V(), yaw: 0.12, pitch: -0.18,
  lift: 1, field: 1, grabbed: null, fieldAnchors: [], grabDistance: 7, load: 0
};
const avatar = new THREE.Group();
const flightRig = new THREE.Group();
flightRig.rotation.order = 'ZXY';
const heading = { yaw: 0.12, offset: 0, rate: 0 }; // where the body points; the camera keeps player.yaw
const limbs = {};
const suspensionAnchors = {};
const suspensionSwing = V();
const bodyPoints = {}; // name -> [left, right], each with its fan of fine strand ends
{
  avatar.add(flightRig);
  const suitMat = new THREE.MeshStandardMaterial({ color: 0x3f9f83, roughness: 0.7, emissive: 0x123d38, emissiveIntensity: 0.38 });
  const leggingsMat = new THREE.MeshStandardMaterial({ color: 0x789a6a, roughness: 0.78 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe5c4a9, roughness: 0.75 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x49392f, roughness: 0.86 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x91f2c8, roughness: 0.6, emissive: 0x1b5b4d, emissiveIntensity: 0.45 });

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.9, 7), suitMat);
  torso.position.y = 0.02;
  flightRig.add(torso);
  const tunic = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.48, 0.38, 7), suitMat);
  tunic.position.y = -0.46;
  tunic.rotation.y = Math.PI / 5;
  flightRig.add(tunic);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.405, 0.405, 0.09, 16), bootMat);
  belt.position.y = -0.29;
  flightRig.add(belt);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.18, 10), skinMat);
  neck.position.y = 0.56;
  flightRig.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), skinMat);
  head.scale.set(0.92, 1.08, 0.94);
  head.position.set(0, 0.78, 0.02);
  flightRig.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.285, 14, 9, 0, TAU, 0, Math.PI * 0.56), bootMat);
  hair.position.set(0, 0.85, -0.01);
  flightRig.add(hair);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.72, 7), suitMat);
  cap.position.set(0, 0.98, -0.28);
  cap.rotation.x = -Math.PI / 2;
  flightRig.add(cap);
  const capBand = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.035, 5, 16).rotateX(Math.PI / 2), accentMat);
  capBand.position.set(0, 0.97, -0.01);
  capBand.rotation.x = 0.18;
  flightRig.add(capBand);

  function makeLimb(radius, length, material) {
    const pivot = new THREE.Group();
    const limb = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 5, 9), material);
    limb.position.y = -(length * 0.5 + radius);
    pivot.add(limb);
    pivot.userData.endY = -(length + radius * 2);
    return pivot;
  }
  limbs.leftArm = makeLimb(0.11, 0.70, suitMat);
  limbs.rightArm = makeLimb(0.11, 0.70, suitMat);
  limbs.leftArm.position.set(-0.31, 0.39, 0);
  limbs.rightArm.position.set(0.31, 0.39, 0);
  for (const arm of [limbs.leftArm, limbs.rightArm]) {
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8), skinMat);
    hand.position.y = arm.userData.endY - 0.04;
    arm.add(hand);
  }
  flightRig.add(limbs.leftArm, limbs.rightArm);
  limbs.leftLeg = makeLimb(0.13, 0.82, leggingsMat);
  limbs.rightLeg = makeLimb(0.13, 0.82, leggingsMat);
  limbs.leftLeg.position.set(-0.17, -0.48, 0);
  limbs.rightLeg.position.set(0.17, -0.48, 0);
  flightRig.add(limbs.leftLeg, limbs.rightLeg);
  for (const leg of [limbs.leftLeg, limbs.rightLeg]) {
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.3, 4, 8), bootMat);
    boot.position.set(0, -1.02, -0.08);
    boot.rotation.x = Math.PI / 2.8;
    leg.add(boot);
  }

  const capeShape = new THREE.Shape();
  capeShape.moveTo(-0.29, 0.38);
  capeShape.lineTo(0.29, 0.38);
  capeShape.lineTo(0.12, -0.62);
  capeShape.lineTo(-0.12, -0.55);
  capeShape.closePath();
  const cape = new THREE.Mesh(
    new THREE.ShapeGeometry(capeShape),
    new THREE.MeshStandardMaterial({ color: 0x247069, roughness: 0.8, side: THREE.DoubleSide })
  );
  cape.position.set(0, 0.24, -0.34);
  cape.rotation.x = -0.16;
  flightRig.add(cape);
  const harness = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.045, 6, 20).rotateX(Math.PI / 2), accentMat);
  harness.position.y = 0.3;
  flightRig.add(harness);

  function addSuspensionAnchor(name, x, y) {
    const anchor = new THREE.Group();
    anchor.name = name;
    anchor.position.set(x, y, -0.12);
    const eyelet = new THREE.Mesh(
      new THREE.TorusGeometry(0.09, 0.025, 6, 14),
      new THREE.MeshBasicMaterial({ color: 0xc9f3ff })
    );
    anchor.add(eyelet);
    flightRig.add(anchor);
    suspensionAnchors[name] = anchor;
  }
  addSuspensionAnchor('leftShoulder', 0.36, 0.4);
  addSuspensionAnchor('leftHip', 0.34, -0.31);
  addSuspensionAnchor('rightShoulder', -0.36, 0.4);
  addSuspensionAnchor('rightHip', -0.34, -0.31);
  flightRig.scale.setScalar(1.1);
  // Where strings can latch on. Each point is given for the pilot's left (+x) and mirrored.
  // The normal says which way the body faces there, so the fine strands fan out along it.
  const addBodyPoint = (name, parents, [x, y, z], normal) => {
    bodyPoints[name] = [1, -1].map((side, i) => {
      const spread = normal === 'side' ? V(0, 0, 0.13) : V(0.11, 0, 0);
      return {
        parent: parents[i],
        centre: V(x * side, y, z),
        fan: [V(0, 0.13, 0), spread.clone().setY(-0.08), spread.clone().negate().setY(-0.08)].map(o => o.add(V(x * side, y, z)))
      };
    });
  };
  const torsoPair = [flightRig, flightRig], legPair = [limbs.rightLeg, limbs.leftLeg]; // rightLeg sits at +x
  addBodyPoint('shoulder', torsoPair, [0.36, 0.4, -0.12], 'back');
  addBodyPoint('chest', torsoPair, [0.17, 0.25, 0.3], 'front');
  addBodyPoint('upperBack', torsoPair, [0.17, 0.2, -0.36], 'back');
  addBodyPoint('hipFront', torsoPair, [0.18, -0.36, 0.4], 'front');
  addBodyPoint('hipSide', torsoPair, [0.43, -0.36, 0], 'side');
  addBodyPoint('hipBack', torsoPair, [0.18, -0.36, -0.4], 'back');
  addBodyPoint('thighFront', legPair, [0, -0.3, 0.14], 'front');
  addBodyPoint('thighOuter', legPair, [0.14, -0.3, 0], 'side');
  addBodyPoint('thighBack', legPair, [0, -0.3, -0.14], 'back');
  addBodyPoint('calfFront', legPair, [0, -0.8, 0.14], 'front');
  addBodyPoint('calfBack', legPair, [0, -0.8, -0.14], 'back');
}
scene.add(avatar);

// Layered fall-arrest system: helium bladders slow the first drop, then a
// canopy opens if descent continues. Both remain visually attached to the harness.
const safetySystem = { helium: 0, chute: 0, phase: 'stowed' };
const bladderMat = new THREE.MeshStandardMaterial({
  color: 0xffd27d, emissive: 0x8a4b16, emissiveIntensity: 0.45,
  roughness: 0.48, metalness: 0.08, transparent: true, opacity: 0.9
});
const heliumBladders = [];
for (const side of [-1, 1]) {
  const bladder = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12).scale(0.62, 0.9, 0.46), bladderMat.clone());
  bladder.position.set(side * 0.72, 0.24, -0.12);
  bladder.scale.setScalar(0.01);
  bladder.visible = false;
  avatar.add(bladder);
  heliumBladders.push(bladder);
}
const parachute = new THREE.Group();
const canopy = new THREE.Mesh(
  new THREE.SphereGeometry(1, 28, 12, 0, TAU, 0, Math.PI / 2).scale(2.3, 0.78, 2.3),
  new THREE.MeshStandardMaterial({ color: 0xe4f5ff, emissive: 0x2d6680, emissiveIntensity: 0.5, roughness: 0.65, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
);
parachute.add(canopy);
const canopyBand = new THREE.Mesh(
  new THREE.TorusGeometry(2.28, 0.055, 7, 36).rotateX(Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x8fe9ff })
);
parachute.add(canopyBand);
parachute.scale.setScalar(0.01);
parachute.visible = false;
scene.add(parachute);

const ATTACHED = { swing: 0, swung: 0, grip: 1, loadGrip: 1, clearFor: 1, connected: true };
function makeRooftopDrone(index) {
  const drone = new THREE.Group();
  drone.userData.anchorKind = 'rooftop-drone';
  drone.userData.index = index;
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0x4177a6, roughness: 0.55, metalness: 0.48,
    emissive: 0x102d47, emissiveIntensity: 0.7
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x8fe9ff });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10).scale(1.25, 0.58, 1), shellMat);
  drone.add(core);
  for (const [x, z] of [[-0.42, 0], [0.42, 0], [0, -0.34], [0, 0.34]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.055, 0.07), shellMat);
    arm.position.set(x * 0.55, 0, z * 0.55);
    arm.rotation.y = z ? Math.PI / 2 : 0;
    drone.add(arm);
  }
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.035, 6, 20).rotateX(Math.PI / 2), glowMat);
  halo.position.y = 0.02;
  drone.add(halo);
  // Line spool: the drone is a flying winch. Drum turns as line pays out / winds in.
  const spool = new THREE.Group();
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x9fdcff, emissive: 0x1d5a80, emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.6 });
  spool.add(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 16).rotateZ(Math.PI / 2), drumMat));
  for (const x of [-0.18, 0.18]) {
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.03, 20).rotateZ(Math.PI / 2), shellMat);
    flange.position.x = x;
    spool.add(flange);
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.2, 0.05), glowMat);
    tick.position.set(x * 1.12, 0.12, 0);
    spool.add(tick);
  }
  spool.position.y = -0.22;
  drone.add(spool);
  drone.userData.spool = spool;
  drone.userData.drumMat = drumMat;
  drone.userData.materials = [shellMat, glowMat, drumMat];
  for (const material of drone.userData.materials) material.transparent = true;
  drone.userData.halo = halo;
  const fieldPoint = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), glowMat);
  fieldPoint.position.y = -0.38;
  drone.add(fieldPoint);
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), glowMat);
  beacon.position.y = 0.42;
  drone.add(beacon);
  drone.userData.fieldPoint = fieldPoint;
  drone.rotation.order = 'YXZ'; // heading first, then the shared formation tilt
  drone.scale.setScalar(DRONE_SCALE);
  Object.assign(drone.userData, ATTACHED);
  scene.add(drone);
  return drone;
}
// Station bearings from straight ahead, positive to the right: front, back, left, right.
// The side pair sits a little forward, where the camera can see it.
const DRONE_BEARINGS = [0, Math.PI, -1.32, 1.32];
DRONE_BEARINGS.forEach((_, i) => rooftopDrones.push(makeRooftopDrone(i)));

// Beam and travelling winch between the two blimps. The blimps carry the weight; the drones
// below steer it. The winch stays small and dim until something is being carried.
const beamMetal = new THREE.MeshStandardMaterial({
  color: 0x9bc8df, emissive: 0x24586f, emissiveIntensity: 0.8,
  metalness: 0.7, roughness: 0.35, transparent: true
});
const winchGlow = new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true });
function makePulleyTrolley() {
  const trolley = new THREE.Group();
  trolley.userData.wheels = [];
  for (const x of [-0.28, 0.28]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 8, 24), beamMetal);
    wheel.position.x = x;
    trolley.add(wheel);
    trolley.userData.wheels.push(wheel);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.08, 0.12), beamMetal);
  frame.position.y = -0.2;
  trolley.add(frame);
  const hook = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 8, 20), winchGlow);
  hook.position.y = -0.5;
  trolley.add(hook);
  trolley.userData.hook = trolley.userData.fieldPoint = hook;
  scene.add(trolley);
  return trolley;
}
const pulleyTrolley = makePulleyTrolley();

function resolveTowerCollision(position, velocity, horizontalRadius, halfHeight, restitution = 0) {
  let collided = false;
  for (const tower of towers) {
    if (tower.x === undefined) continue;
    const minX = tower.x - tower.w - horizontalRadius;
    const maxX = tower.x + tower.w + horizontalRadius;
    const minY = -halfHeight;
    const maxY = tower.h + halfHeight;
    const minZ = tower.z - tower.w - horizontalRadius;
    const maxZ = tower.z + tower.w + horizontalRadius;
    if (position.x <= minX || position.x >= maxX ||
        position.y <= minY || position.y >= maxY ||
        position.z <= minZ || position.z >= maxZ) continue;

    const faces = [
      { depth: position.x - minX, normal: V(-1, 0, 0), axis: 'x', value: minX },
      { depth: maxX - position.x, normal: V(1, 0, 0), axis: 'x', value: maxX },
      { depth: position.y - minY, normal: V(0, -1, 0), axis: 'y', value: minY },
      { depth: maxY - position.y, normal: V(0, 1, 0), axis: 'y', value: maxY },
      { depth: position.z - minZ, normal: V(0, 0, -1), axis: 'z', value: minZ },
      { depth: maxZ - position.z, normal: V(0, 0, 1), axis: 'z', value: maxZ }
    ];
    const hit = faces.reduce((best, face) => face.depth < best.depth ? face : best);
    position[hit.axis] = hit.value;
    const inwardSpeed = velocity.dot(hit.normal);
    if (inwardSpeed < 0) velocity.addScaledVector(hit.normal, -(1 + restitution) * inwardSpeed);
    collided = true;
  }
  return collided;
}

// ---------- objects ----------
let objects = [];
function cube(name, x, y, z, hex, scale = 1) {
  const r = 1.2 * scale;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(r * 2, r * 2, r * 2), cargoMat(hex).clone());
  mesh.position.set(x, y, z);
  const hook = new THREE.Mesh(
    new THREE.TorusGeometry(r * 0.24, Math.max(0.035, r * 0.045), 7, 20),
    new THREE.MeshStandardMaterial({ color: 0xd9f6ff, emissive: 0x3b8eaa, emissiveIntensity: 0.9, metalness: 0.75, roughness: 0.25 })
  );
  hook.position.y = r + 0.13;
  hook.rotation.x = Math.PI / 2;
  mesh.add(hook);
  scene.add(mesh);
  return { name, mesh, hook, vel: V(), spin: (random() - 0.5) * 1.6, r, held: false, scored: false };
}
function objectHookPoint(object) {
  return object.hook.getWorldPosition(V());
}
function resetObjects() {
  for (const o of objects) {
    scene.remove(o.mesh);
    o.mesh.traverse(node => { node.geometry?.dispose(); node.material?.dispose(); });
  }
  objects = [
    cube('CARGO-01', -13, 3, 4, 0x7eb8ff), cube('CARGO-02', 3, 2.5, 10, 0x9ee6ff), cube('CARGO-03', 14, 3.8, 2, 0x79a8ff),
    cube('DEBRIS-A', -8, 1.8, 22, 0xb6c4d6, 0.7), cube('DEBRIS-B', 9, 1.6, 20, 0xb6c4d6, 0.55), cube('DEBRIS-C', 0, 1.4, 5, 0xb6c4d6, 0.45)
  ];
}
resetObjects();

// target highlight diamond
const highlight = new THREE.Mesh(new THREE.OctahedronGeometry(0.4), new THREE.MeshBasicMaterial({ color: 0xe7f6ff, transparent: true, opacity: 0.9 }));
highlight.visible = false;
scene.add(highlight);

// ---------- filament strings ----------
const SEGS = 18;
function makeString() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEGS + 1) * 3), 3));
  const m = new THREE.LineBasicMaterial({ transparent: true });
  const line = new THREE.Line(g, m);
  line.frustumCulled = false;
  scene.add(line);
  return line;
}
const slackColor = new THREE.Color(0x2a5580), tautColor = new THREE.Color(0xbfe9ff);
// tension 0..1: sagging dim slack -> straight bright taut
function updateString(line, from, to, tension) {
  const attr = line.geometry.attributes.position;
  const sag = (1 - tension) * from.distanceTo(to) * 0.16;
  const mid = from.clone().lerp(to, 0.5); mid.y -= sag;
  const tmp = V();
  for (let i = 0; i <= SEGS; i++) {
    const t = i / SEGS;
    // quadratic bezier through sagged midpoint (approximates catenary)
    tmp.set(0, 0, 0)
      .addScaledVector(from, (1 - t) * (1 - t))
      .addScaledVector(mid, 2 * (1 - t) * t)
      .addScaledVector(to, t * t);
    attr.setXYZ(i, tmp.x, tmp.y, tmp.z);
  }
  attr.needsUpdate = true;
  line.material.color.copy(slackColor).lerp(tautColor, tension);
  line.material.opacity = lerp(0.28, 0.95, tension);
  line.visible = true;
}
// Beam between the blimps. A slack cable here would pull them together under load.
const carrierSpar = new THREE.Mesh(
  new THREE.CylinderGeometry(0.05, 0.05, 1, 8),
  beamMetal
);
scene.add(carrierSpar);

// Control strings, drawn in one batch. Counts and places follow the first-pass engineering
// review: 24 per pose, each splitting into fine strands at the body. Every name below is a
// mirrored pair of strings, so edit these lists to change how many there are and where they go.
const BODY_STRINGS = {
  upright: {
    blimps: ['shoulder', 'chest', 'upperBack', 'thighOuter'],
    head: ['shoulder', 'hipFront', 'thighFront'], // front drone when upright
    feet: ['shoulder', 'hipBack', 'thighBack'], // rear drone when upright
    sides: ['hipSide', 'thighOuter']
  },
  faceDown: {
    blimps: ['shoulder', 'hipBack', 'thighBack', 'thighOuter'],
    head: ['shoulder', 'hipSide', 'hipBack'],
    feet: ['hipBack', 'thighBack', 'calfBack'],
    sides: ['shoulder', 'thighOuter']
  },
  faceUp: {
    blimps: ['chest', 'hipFront', 'thighFront', 'thighOuter'],
    head: ['shoulder', 'hipSide', 'hipFront'],
    feet: ['hipFront', 'thighFront', 'calfFront'],
    sides: ['shoulder', 'thighOuter']
  }
};
const RELATCH_SECONDS = 0.3;
const MAX_SEGMENTS = 160;
const stringGeometry = new THREE.BufferGeometry();
const stringPositions = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 6), 3);
const stringColors = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 6), 3);
stringGeometry.setAttribute('position', stringPositions);
stringGeometry.setAttribute('color', stringColors);
const controlStrings = new THREE.LineSegments(stringGeometry, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true }));
controlStrings.frustumCulled = false;
scene.add(controlStrings);
const latch = { pose: 'upright', key: '', points: [], previous: [], time: 10, quarter: 0, mirrored: false };

// Picks the body points for the current pose, always on the side of the body facing each source.
function chooseLatchPoints() {
  const turn = flightRig.getWorldQuaternion(new THREE.Quaternion());
  const facing = V(0, 0, 1).applyQuaternion(turn).y;
  const hold = 0.1; // keeps the choice steady near a threshold
  if (facing < (latch.pose === 'faceDown' ? -0.5 : -0.5 - hold)) latch.pose = 'faceDown';
  else if (facing > (latch.pose === 'faceUp' ? 0.5 : 0.5 + hold)) latch.pose = 'faceUp';
  else latch.pose = 'upright';
  // The drones keep to the camera, so which one is at the head, feet or sides depends on the quarter he faces.
  const off = heading.offset - latch.quarter * Math.PI / 2;
  if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > Math.PI / 4 + 0.15) latch.quarter = (Math.round(heading.offset / (Math.PI / 2)) + 4) % 4;
  if (latch.quarter % 2 === 0) latch.mirrored = latch.quarter === 2; // turned sideways, the lift strings stay as they were
  const key = `${latch.pose}${latch.quarter}${latch.mirrored}`;
  if (key === latch.key) return;
  const set = BODY_STRINGS[latch.pose];
  const pair = latch.mirrored ? [1, 0] : [0, 1]; // body side facing the left and right blimps
  const points = [];
  const add = (source, names, sides) => {
    for (const side of sides) for (const name of names) points.push({ source, point: bodyPoints[name][side] });
  };
  add(0, set.blimps, [pair[0]]);
  add(1, set.blimps, [pair[1]]);
  // Sources 2 to 5 are the front, back, left and right drones: [at the head, at the feet, on his left, on his right].
  const [head, feet, left, right] = [[2, 3, 4, 5], [4, 5, 3, 2], [3, 2, 5, 4], [5, 4, 2, 3]][latch.quarter];
  add(head, set.head, [0, 1]);
  add(feet, set.feet, [0, 1]);
  add(left, set.sides, [0]);
  add(right, set.sides, [1]);
  latch.previous = latch.points;
  latch.points = points;
  latch.time = latch.key ? 0 : 10;
  latch.key = key;
}
function updateControlStrings(leftWinch, rightWinch, dt) {
  let count = 0;
  const add = (from, to, brightness) => {
    if (count >= MAX_SEGMENTS) return;
    stringPositions.setXYZ(count * 2, from.x, from.y, from.z);
    stringPositions.setXYZ(count * 2 + 1, to.x, to.y, to.z);
    for (const end of [0, 1]) stringColors.setXYZ(count * 2 + end, tautColor.r * brightness, tautColor.g * brightness, tautColor.b * brightness);
    count++;
  };
  avatar.updateWorldMatrix(true, true);
  chooseLatchPoints();
  latch.time += dt;
  const sources = [leftWinch, rightWinch, ...rooftopDrones.map(fieldAnchorPoint)];
  const lift = 0.6 + player.load * 0.4;
  const tension = [lift, lift, ...rooftopDrones.map(drone => clamp(0.5 + drone.userData.pull * 0.5, 0.18, 1))];
  latch.points.forEach(({ source, point }, i) => {
    const from = sources[source];
    const end = point.parent.localToWorld(point.centre.clone());
    const grip = source < 2 ? 1 : rooftopDrones[source - 2].userData.grip;
    if (grip < 0.97) { // let go: the line reels back to its drone
      if (grip > 0.03) add(from, end.lerp(from, 1 - grip), 0.3);
      return;
    }
    // Strings let go and re-latch one after another, so most of them always hold.
    const progress = clamp((latch.time - i * 0.012) / RELATCH_SECONDS, 0, 1);
    if (progress < 1 && latch.previous[i]) {
      const old = latch.previous[i].point;
      end.lerp(old.parent.localToWorld(old.centre.clone()), 1 - progress * progress * (3 - 2 * progress));
      end.addScaledVector(from.clone().sub(end).normalize(), Math.sin(progress * Math.PI) * 0.7);
      add(from, end, 0.3);
      return;
    }
    const split = end.clone().addScaledVector(from.clone().sub(end).normalize(), 0.45);
    add(from, split, tension[source]);
    for (const tip of point.fan) add(split, point.parent.localToWorld(tip.clone()), tension[source] * 0.7);
  });
  if (player.grabbed) {
    // 16 strings on a load: four to each corner of its top, and of the side faces the drones look at.
    const { mesh, r, vel } = player.grabbed;
    const strain = clamp(0.5 + vel.length() / 18, 0, 1);
    mesh.updateWorldMatrix(true, false);
    const corners = [-0.85 * r, 0.85 * r];
    player.fieldAnchors.forEach((anchor, i) => {
      const from = fieldAnchorPoint(anchor);
      if ((anchor.userData.loadGrip ?? 1) < 0.5) return;
      const local = mesh.worldToLocal(from.clone());
      const alongX = Math.abs(local.x) > Math.abs(local.z);
      const face = Math.sign(alongX ? local.x : local.z) * r;
      for (const u of corners) for (const v of corners) {
        add(from, mesh.localToWorld(i === 0 ? V(u, r, v) : (alongX ? V(face, v, u) : V(u, v, face))), strain);
      }
    });
  }
  stringPositions.needsUpdate = stringColors.needsUpdate = true;
  stringGeometry.setDrawRange(0, count * 2);
  controlStrings.material.opacity = 0.75;
}
const safetyStrings = [makeString(), makeString(), makeString(), makeString()];
const padStrings = padPositions.map(() => makeString()); // ambient web flavor

// ---------- input ----------
const keys = new Set(), pressed = new Set();
addEventListener('keydown', e => {
  if (e.target.closest?.('input, select, textarea')) return;
  if (['Space', 'Enter'].includes(e.code) && e.target.closest?.('button, a')) return;
  keys.add(e.code); if (!e.repeat) pressed.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));

let mouseLocked = false, mouseDownL = false, mouseDownR = false;
canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') canvas.requestPointerLock?.(); });
document.addEventListener('pointerlockchange', () => mouseLocked = document.pointerLockElement === canvas);
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mousedown', e => { if (!mouseLocked) return; if (e.button === 0) mouseDownL = true; if (e.button === 2) { mouseDownR = true; pressed.add('KeyE'); } });
addEventListener('mouseup', e => { if (e.button === 0) mouseDownL = false; if (e.button === 2) mouseDownR = false; });

let invertY = localStorage.getItem('hobmanInvertY') === '1';
addEventListener('mousemove', e => {
  if (!mouseLocked) return;
  player.yaw -= e.movementX * 0.0022;
  const dy = invertY ? e.movementY : -e.movementY;
  player.pitch = clamp(player.pitch + dy * 0.0018, -1.05, 0.72);
});
addEventListener('wheel', e => {
  player.grabDistance = clamp(player.grabDistance + Math.sign(e.deltaY) * 0.7, 3, 16);
}, { passive: true });

const touchMove = { x: 0, y: 0, pointerId: null };
const touchLook = { x: 0, y: 0, pointerId: null };
function clearInput() {
  keys.clear(); pressed.clear(); mouseDownL = mouseDownR = false;
  touchMove.x = touchMove.y = 0; touchMove.pointerId = touchLook.pointerId = null;
  document.querySelectorAll('.touch-actions .active').forEach(button => button.classList.remove('active'));
  const knob = document.getElementById('stickKnob');
  if (knob) knob.style.transform = 'translate(-50%, -50%)';
}
addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) clearInput(); });
const touchStick = document.getElementById('touchStick');
const stickKnob = document.getElementById('stickKnob');
function updateTouchStick(e) {
  const rect = touchStick.getBoundingClientRect();
  const dx = e.clientX - (rect.left + rect.width / 2);
  const dy = e.clientY - (rect.top + rect.height / 2);
  const radius = rect.width * 0.34;
  const length = Math.hypot(dx, dy) || 1;
  const scale = Math.min(1, radius / length);
  const x = dx * scale, y = dy * scale;
  touchMove.x = clamp(x / radius, -1, 1);
  touchMove.y = clamp(y / radius, -1, 1);
  stickKnob.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
}
touchStick?.addEventListener('pointerdown', e => {
  touchMove.pointerId = e.pointerId;
  touchStick.setPointerCapture(e.pointerId);
  updateTouchStick(e);
  e.preventDefault();
});
touchStick?.addEventListener('pointermove', e => { if (touchMove.pointerId === e.pointerId) updateTouchStick(e); });
function releaseTouchStick(e) {
  if (touchMove.pointerId !== e.pointerId) return;
  touchMove.pointerId = null;
  touchMove.x = 0;
  touchMove.y = 0;
  stickKnob.style.transform = 'translate(-50%, -50%)';
}
touchStick?.addEventListener('pointerup', releaseTouchStick);
touchStick?.addEventListener('pointercancel', releaseTouchStick);

canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' || e.clientX < innerWidth * 0.42) return;
  touchLook.pointerId = e.pointerId;
  touchLook.x = e.clientX;
  touchLook.y = e.clientY;
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
});
canvas.addEventListener('pointermove', e => {
  if (touchLook.pointerId !== e.pointerId) return;
  const dx = e.clientX - touchLook.x;
  const dy = e.clientY - touchLook.y;
  touchLook.x = e.clientX;
  touchLook.y = e.clientY;
  player.yaw -= dx * 0.007;
  player.pitch = clamp(player.pitch - dy * 0.005, -1.05, 0.72);
});
const releaseTouchLook = e => { if (touchLook.pointerId === e.pointerId) touchLook.pointerId = null; };
canvas.addEventListener('pointerup', releaseTouchLook);
canvas.addEventListener('pointercancel', releaseTouchLook);

document.querySelectorAll('[data-hold]').forEach(button => {
  const code = button.dataset.hold;
  const stop = e => { keys.delete(code); button.classList.remove('active'); e.preventDefault(); };
  button.addEventListener('pointerdown', e => {
    button.setPointerCapture(e.pointerId);
    keys.add(code);
    button.classList.add('active');
    e.preventDefault();
  });
  button.addEventListener('pointerup', stop);
  button.addEventListener('pointercancel', stop);
});
document.querySelectorAll('[data-press]').forEach(button => {
  button.addEventListener('pointerdown', e => {
    pressed.add(button.dataset.press);
    button.classList.add('active');
    setTimeout(() => button.classList.remove('active'), 130);
    e.preventDefault();
  });
});

const forward = () => V(Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), Math.cos(player.yaw) * Math.cos(player.pitch));
const flatForward = () => V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
const right = () => { const f = flatForward(); return V(-f.z, 0, f.x); };

let droneAssistStrength = 0;
const droneTilt = { pitch: 0, roll: 0 };
// drive: commanded pull in the pilot's frame, each -1..1 (ahead / side).
function updateRooftopDrones(dt, now, drive) {
  const leftWinch = blimpAnchor(carrierBlimps[0]);
  const rightWinch = blimpAnchor(carrierBlimps[1]);
  const bridge = rightWinch.clone().sub(leftWinch);
  const bridgeLengthSq = Math.max(0.001, bridge.lengthSq());
  const focus = player.grabbed ? objectHookPoint(player.grabbed) : player.pos;
  // The winch follows a held load along the beam and parks in the middle otherwise.
  const wanted = player.grabbed
    ? clamp(focus.clone().sub(leftWinch).dot(bridge) / bridgeLengthSq, 0.16, 0.84)
    : 0.5;
  const previousTravel = pulleyTrolley.userData.travel ?? wanted;
  const working = lerp(pulleyTrolley.userData.working ?? 0, player.grabbed ? 1 : 0, 1 - Math.exp(-6 * dt));
  pulleyTrolley.userData.working = working;
  pulleyTrolley.scale.setScalar(lerp(0.4, 0.65, working));
  beamMetal.opacity = lerp(0.75, 0.95, working);
  winchGlow.opacity = lerp(0.3, 0.9, working);
  const travel = lerp(previousTravel, wanted, 1 - Math.exp(-6 * dt));
  pulleyTrolley.position.copy(leftWinch).lerp(rightWinch, travel);
  pulleyTrolley.position.y -= 0.08;
  pulleyTrolley.rotation.y = player.yaw;
  pulleyTrolley.userData.travel = travel;
  for (const wheel of pulleyTrolley.userData.wheels) wheel.rotation.z -= (travel - previousTravel) * bridge.length() / (0.22 * pulleyTrolley.scale.x);
  carrierSpar.position.copy(leftWinch).lerp(rightWinch, 0.5);
  carrierSpar.scale.y = bridge.length();
  carrierSpar.quaternion.setFromUnitVectors(V(0, 1, 0), bridge.clone().normalize());

  const ahead = flatForward(), side = right();
  const tiltResponse = 1 - Math.exp(-10 * dt);
  droneTilt.pitch = lerp(droneTilt.pitch, drive.ahead * DRONE_MAX_PITCH, tiltResponse);
  droneTilt.roll = lerp(droneTilt.roll, drive.side * DRONE_MAX_ROLL, tiltResponse);
  const pilotYaw = Math.atan2(ahead.x, ahead.z);
  rooftopDrones.forEach((drone, i) => {
    const data = drone.userData;
    const command = Math.sin(DRONE_BEARINGS[i]) * drive.side + Math.cos(DRONE_BEARINGS[i]) * drive.ahead;
    data.pull = command;
    const reach = DRONE_REACH + Math.max(0, command) * DRONE_PULL_STEP;
    // Compare going over a building with going round it, a moment ahead of where the pilot is.
    const low = player.pos.clone().add(V(0, -LOWEST_STRING, 0)); // the thigh strings run below the pilot's middle
    const from = low.clone().addScaledVector(player.vel, 0.25);
    let best = null;
    for (const swing of DRONE_SWINGS) {
      const heading = pilotYaw - DRONE_BEARINGS[i] - swing;
      const x = Math.sin(heading) * reach, z = Math.cos(heading) * reach;
      const end = V(from.x + x, 0, from.z + z);
      const roof = supportSurfaceHeight(end, 4);
      const height = Math.max(player.pos.y + DRONE_HEIGHT, roof ? roof + 1.6 : 1, lineHeightOver(low, player.pos.x + x, player.pos.z + z), lineHeightOver(from, end.x, end.z));
      const climb = Math.atan2(height - player.pos.y, reach);
      if (climb > DRONE_MAX_CLIMB_ANGLE) continue;
      const cost = Math.abs(swing) + climb * 1.2 - (swing === data.swing ? 0.25 : 0);
      if (!best || cost < best.cost) best = { swing, height, cost };
    }
    data.swing = best ? best.swing : 0;
    data.swung += clamp(data.swing - data.swung, -DRONE_SWING_SPEED * dt, DRONE_SWING_SPEED * dt);
    const heading = pilotYaw - DRONE_BEARINGS[i] - data.swung;
    const height = (best ? best.height : player.pos.y + reach * 0.5) - player.pos.y;
    // Smooth the station, not the world position, so the drones never trail behind the pilot.
    data.heading ??= heading;
    data.reach ??= reach;
    data.height ??= height;
    const turn = heading - data.heading;
    data.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-5 * dt));
    data.reach = lerp(data.reach, reach, 1 - Math.exp(-8 * dt));
    const climb = (height - data.height) * (1 - Math.exp(-(height > data.height ? 6 : 2.5) * dt));
    data.height += clamp(climb, -DRONE_CLIMB_SPEED * dt, DRONE_CLIMB_SPEED * dt);
    drone.position.copy(player.pos).add(V(
      Math.sin(data.heading) * data.reach,
      data.height + Math.sin(now / 470 + i * 2.1) * 0.1,
      Math.cos(data.heading) * data.reach
    ));
    const roofBelow = supportSurfaceHeight(drone.position);
    if (roofBelow) drone.position.y = Math.max(drone.position.y, roofBelow + 1.2);
    // A line that meets a building lets go at once, and re-attaches after a moment in the clear.
    drone.updateMatrixWorld();
    const anchor = fieldAnchorPoint(drone);
    const clear = lineIsClear(player.pos, drone.position) && latch.points.every(({ source, point }) =>
      source !== i + 2 || lineIsClear(point.parent.localToWorld(point.centre.clone()), anchor));
    data.clearFor = clear ? data.clearFor + dt : 0;
    data.connected = data.clearFor > 0.25;
    data.grip = lerp(data.grip, data.connected ? 1 : 0, 1 - Math.exp(-(data.connected ? 7 : 14) * dt));
    const loadClear = !player.grabbed || lineIsClear(player.grabbed.mesh.position.clone().setY(player.grabbed.mesh.position.y - player.grabbed.r * 0.85), anchor);
    data.loadGrip = lerp(data.loadGrip, loadClear ? 1 : 0, 1 - Math.exp(-10 * dt));
    drone.rotation.set(droneTilt.pitch, player.yaw, droneTilt.roll);
    data.halo.rotation.y += dt * (6 + i);
  });
}
// How much of the usual sideways pull the attached drones can give in a horizontal direction, 0..1.
function dronePull(direction) {
  let pull = 0;
  for (const drone of rooftopDrones) {
    const line = drone.position.clone().sub(player.pos).normalize();
    pull += Math.max(0, line.x * direction.x + line.z * direction.z) * drone.userData.grip;
  }
  return clamp(pull / 0.95, 0, 1);
}
// Where a straight ground track crosses each building, as fractions of its length.
function* buildingCrossings(from, toX, toZ) {
  const dx = toX - from.x, dz = toZ - from.z;
  for (const tower of buildingTowers) {
    let enter = 0, leave = 1;
    for (const [start, delta, centre] of [[from.x, dx, tower.x], [from.z, dz, tower.z]]) {
      const low = centre - tower.w - 0.2 - start, high = centre + tower.w + 0.2 - start;
      if (Math.abs(delta) < 1e-6) { if (low > 0 || high < 0) enter = 2; continue; }
      enter = Math.max(enter, Math.min(low / delta, high / delta));
      leave = Math.min(leave, Math.max(low / delta, high / delta));
    }
    if (enter < leave) yield { top: tower.h, enter, leave };
  }
}
// Lowest height for the far end of a line that keeps the whole line above the roofs it crosses.
function lineHeightOver(from, toX, toZ) {
  let height = 0;
  for (const { top, enter, leave } of buildingCrossings(from, toX, toZ)) {
    const rise = top + LINE_CLEARANCE - from.y;
    height = Math.max(height, from.y + rise / Math.max(1e-3, rise > 0 ? enter : leave));
  }
  return height;
}
function lineIsClear(from, to) {
  for (const { top, enter, leave } of buildingCrossings(from, to.x, to.z)) {
    if (Math.min(lerp(from.y, to.y, enter), lerp(from.y, to.y, leave)) < top) return false;
  }
  return true;
}
// Blimp stations over the pilot as [ahead, side], best first. The later ones keep the lift lines
// off a wall beside or in front of the pilot.
const CARRIER_STATIONS = [[5, 0], [0, 0], [-5, 0], [0, -5], [0, 5], [-5, -5], [-5, 5]];
const carrierOffset = { ahead: 5, side: 0 };
function updateCarrierStation(dt, altitude) {
  const ahead = flatForward(), side = right();
  const clear = CARRIER_STATIONS.find(([a, b]) => [-1, 1].every(end => {
    const winch = player.pos.clone().addScaledVector(ahead, a).addScaledVector(side, b + end * CARRIER_SPREAD).setY(altitude - 2);
    return lineIsClear(player.pos, winch);
  })) ?? CARRIER_STATIONS[0];
  const blend = 1 - Math.exp(-9 * dt);
  carrierOffset.ahead = lerp(carrierOffset.ahead, clear[0], blend);
  carrierOffset.side = lerp(carrierOffset.side, clear[1], blend);
}
function supportSurfaceHeight(position, padding = 1.2) {
  let top = 0;
  for (const tower of buildingTowers) {
    if (Math.abs(position.x - tower.x) <= tower.w + padding &&
        Math.abs(position.z - tower.z) <= tower.w + padding) {
      top = Math.max(top, tower.h);
    }
  }
  return top;
}

function nearestTeleTarget() {
  const f = forward(); let best = null, bestScore = 999;
  for (const o of objects) {
    if (o.scored) continue;
    const to = o.mesh.position.clone().sub(player.pos); const d = to.length();
    if (d > 24) continue;
    const alignment = to.normalize().dot(f);
    const score = d + (1 - alignment) * 22;
    if (alignment > 0.72 && score < bestScore) { best = o; bestScore = score; }
  }
  return best;
}

// ---------- update ----------
function update(dt, now) {
  if (pressed.has('KeyP')) document.getElementById('flightStyle').click();
  if (pressed.has('KeyH')) helpButton.click();
  if (pressed.has('KeyV')) document.getElementById('revealWeb').click();
  if (keys.has('KeyQ')) player.grabDistance = Math.max(3, player.grabDistance - dt * 5);
  if (keys.has('KeyC')) player.grabDistance = Math.min(16, player.grabDistance + dt * 5);
  // Only climb for roofs nearby, so the blimps stay low enough to see.
  const safeAltitude = Math.max(
    player.pos.y + CARRIER_ABOVE_AVATAR,
    supportSurfaceHeight(player.pos, 12) + CARRIER_ROOF_CLEARANCE
  );
  updateCarrierStation(dt, safeAltitude);
  // blimps drift + bob
  for (const b of blimps) {
    const o = b.userData.orbit;
    if (o.role === 'carrier') {
      const target = player.pos.clone()
        .addScaledVector(right(), o.side * CARRIER_SPREAD + carrierOffset.side)
        .addScaledVector(flatForward(), carrierOffset.ahead)
        .setY(safeAltitude + Math.sin(now / 1500 + o.bob) * 0.18);
      target.x += player.vel.x * 0.12; // cancels the follow lag, so the lift lines stay upright
      target.z += player.vel.z * 0.12;
      b.position.lerp(target, 1 - Math.exp(-8 * dt));
      const roofBelow = supportSurfaceHeight(b.position, 2);
      if (roofBelow) b.position.y = Math.max(b.position.y, roofBelow + CARRIER_ROOF_CLEARANCE);
      b.userData.safeAltitude = safeAltitude;
      b.rotation.y = player.yaw + Math.PI / 2;
    } else {
      o.a += o.speed * dt;
      b.position.set(Math.cos(o.a) * o.r, o.y + Math.sin(now / 1900 + o.bob) * 0.7, Math.sin(o.a) * o.r + 22);
      b.rotation.y = -o.a;
    }
    b.userData.nav.material.color.setHex((now / 500 | 0) % 2 ? 0x7dffcf : 0x1c3a58);
  }
  for (const t of towers) if (t.blinkTip) t.blinkTip.material.color.setHex(Math.sin(now / 700 + t.blinkTip.userData.blink) > 0 ? 0xff5d7a : 0x3a1c28);

  // flight
  const f = experience.style === 'hero' ? forward() : flatForward(), r = right();
  let inForward = -touchMove.y, inStrafe = touchMove.x, inUp = 0;
  if (keys.has('KeyW')) inForward += 1;
  if (keys.has('KeyS')) inForward -= 1;
  if (keys.has('KeyD')) inStrafe += 1;
  if (keys.has('KeyA')) inStrafe -= 1;
  if (keys.has('Space') || keys.has('ArrowUp')) inUp += 1;
  if (keys.has('ArrowDown') || keys.has('KeyZ')) inUp -= 1;
  // Measured in world space, because a Superman-mode gaze already has a vertical part.
  const inputDir = f.clone().multiplyScalar(inForward).addScaledVector(r, inStrafe).add(V(0, inUp, 0));
  const inputScale = 1 / Math.max(1, inputDir.length());
  const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? motion.boost : 1;
  const braking = keys.has('KeyX');
  const cruise = (experience.style === 'hero' ? motion.heroSpeed : motion.panSpeed) * boost;
  const acc = V()
    .addScaledVector(f, inForward * (inForward < 0 && experience.style === 'hero' ? motion.heroReverseSpeed : cruise))
    .addScaledVector(r, inStrafe * (experience.style === 'hero' ? motion.strafeSpeed : cruise))
    .add(V(0, inUp * cruise, 0))
    .multiplyScalar(inputScale);
  if (braking) acc.set(0, 0, 0);
  // Velocity response gives a gentle takeoff and settles to a hover at any height.
  // The drones pull sideways straight away; the blimps change height more gently.
  // With a line blocked by a building, the pull that way is slower and weaker.
  const wantedPull = V(acc.x, 0, acc.z);
  const driving = wantedPull.length() > 0.1;
  if (!driving) wantedPull.set(-player.vel.x, 0, -player.vel.z);
  const available = dronePull(wantedPull.normalize());
  const pullBlend = 1 - Math.exp(-motion.pull * lerp(0.25, 1, available) * dt);
  const topPull = driving ? lerp(0.35, 1, available) : 1;
  player.vel.x = lerp(player.vel.x, acc.x * topPull, pullBlend);
  player.vel.z = lerp(player.vel.z, acc.z * topPull, pullBlend);
  player.vel.y = lerp(player.vel.y, acc.y, 1 - Math.exp(-(braking ? motion.brake : motion.response) * dt));
  player.pos.addScaledVector(player.vel, dt);
  player.pos.y = clamp(player.pos.y, 1.5, motion.maxHeight);
  if ((player.pos.y === 1.5 && player.vel.y < 0) || (player.pos.y === motion.maxHeight && player.vel.y > 0)) player.vel.y = 0;
  const radial = V(player.pos.x, 0, player.pos.z);
  if (radial.length() > motion.radius) {
    radial.setLength(motion.radius); player.pos.x = radial.x; player.pos.z = radial.z;
    const normal = radial.normalize(); player.vel.addScaledVector(normal, -Math.max(0, player.vel.dot(normal)));
  }
  const hitBuilding = resolveTowerCollision(player.pos, player.vel, PLAYER_RADIUS, PLAYER_HALF_HEIGHT);
  if (hitBuilding && player.vel.lengthSq() > 9) player.vel.multiplyScalar(0.86);
  updateRooftopDrones(dt, now, braking ? { ahead: 0, side: 0 } : { ahead: inForward * inputScale, side: inStrafe * inputScale });
  const surfaceClearance = player.pos.y - supportSurfaceHeight(player.pos) - PLAYER_HALF_HEIGHT;
  const descentRisk = clamp((-player.vel.y - 5) / 11, 0, 1);
  const proximityRisk = surfaceClearance < 2.4 && player.vel.y < -0.8
    ? clamp((2.4 - surfaceClearance) / 2.4, 0, 1)
    : 0;

  // F is a deliberate fall test; normal high-speed descents trigger the same system.
  if (pressed.has('KeyF')) {
    player.pos.y = Math.max(player.pos.y, supportSurfaceHeight(player.pos) + 18);
    player.vel.y = -18;
    statusEl.textContent = 'Fall detected: emergency lift system armed.';
  }
  // Releasing a descend key leaves downward momentum; keep treating it as deliberate for a moment
  // so a controlled descent doesn't fire the fall-arrest system.
  if (acc.y < -1) player.lastDescentCmdAt = now;
  const commandedDescent = acc.y < -1 || now - (player.lastDescentCmdAt ?? -1e9) < 1500;
  const fallSeverity = commandedDescent ? 0 : clamp((-player.vel.y - 3.5) / 11, 0, 1);
  const heliumTarget = fallSeverity > 0.08 ? clamp(fallSeverity * 1.45, 0, 1) : 0;
  const chuteTarget = !commandedDescent && (player.vel.y < -9 || (surfaceClearance < 7 && player.vel.y < -5)) ? 1 : 0;
  safetySystem.helium = lerp(safetySystem.helium, heliumTarget, 1 - Math.pow(heliumTarget > safetySystem.helium ? 0.00008 : 0.12, dt));
  safetySystem.chute = lerp(safetySystem.chute, chuteTarget, 1 - Math.pow(chuteTarget > safetySystem.chute ? 0.000001 : 0.08, dt));
  const nextSafetyPhase = safetySystem.chute > 0.18 ? 'parachute' : (safetySystem.helium > 0.08 ? 'helium' : 'stowed');
  if (nextSafetyPhase !== safetySystem.phase) {
    safetySystem.phase = nextSafetyPhase;
    statusEl.textContent = nextSafetyPhase === 'parachute'
      ? 'Emergency canopy deployed. Helium bladders stabilising descent.'
      : (nextSafetyPhase === 'helium' ? 'Helium fall-arrest bladders inflating.' : 'Fall-arrest system recovered.');
  }
  if (safetySystem.helium > 0.02) {
    player.vel.y += 12 * safetySystem.helium * dt;
  }
  if (safetySystem.chute > 0.02) {
    player.vel.y += 23 * safetySystem.chute * dt;
    player.vel.x *= Math.pow(0.36, safetySystem.chute * dt);
    player.vel.z *= Math.pow(0.36, safetySystem.chute * dt);
  }
  heliumBladders.forEach((bladder, i) => {
    bladder.visible = safetySystem.helium > 0.015;
    const pulse = 1 + Math.sin(now / 230 + i * Math.PI) * 0.025 * safetySystem.helium;
    bladder.scale.setScalar(Math.max(0.01, safetySystem.helium * pulse));
  });
  parachute.visible = safetySystem.chute > 0.015;
  parachute.scale.setScalar(Math.max(0.01, safetySystem.chute));
  const canopyTarget = player.pos.clone().add(V(0, 4.8 + safetySystem.chute * 0.5, 0));
  parachute.position.lerp(canopyTarget, 1 - Math.pow(0.0005, dt));

  droneAssistStrength = Math.max(commandedDescent ? 0 : descentRisk, proximityRisk, hitBuilding ? 0.72 : 0);
  if (droneAssistStrength > 0.01) {
    const assistTarget = carrierBlimps[0].position.clone().lerp(carrierBlimps[1].position, 0.5);
    const pull = assistTarget.sub(player.pos);
    pull.y = Math.max(5, pull.y);
    player.vel.addScaledVector(pull.normalize(), 12 * droneAssistStrength * dt);
    player.vel.y += 10 * droneAssistStrength * dt;
  }
  player.lift = clamp(1 - Math.abs(player.vel.y) / 42 + (boost > 1 ? -0.12 : 0), 0.12, 1);
  // string tension follows how hard the web is working
  player.load = lerp(player.load, clamp(0.18 + Math.abs(acc.y) / 45 + player.vel.length() / 34 + (boost > 1 ? 0.2 : 0), 0, 1), 1 - Math.pow(0.002, dt));

  const swingTarget = player.vel.clone().setY(0).multiplyScalar(-0.025);
  swingTarget.y = -clamp(Math.max(0, -player.vel.y) * 0.10 + swingTarget.length() * 0.07, 0, 2.3);
  suspensionSwing.lerp(swingTarget, 1 - Math.pow(0.08, dt));
  avatar.position.copy(player.pos).add(suspensionSwing);
  const horizontalSpeed = Math.hypot(player.vel.x, player.vel.z);
  const forwardSpeed = player.vel.dot(flatForward());
  const lateralSpeed = player.vel.dot(right());
  const flightAmount = clamp(horizontalSpeed / 18 + Math.max(0, player.vel.y) / 30, 0, 1);
  const poseResponse = 1 - Math.pow(0.002, dt);
  const hero = experience.style === 'hero';
  const reversing = forwardSpeed < -0.8 && -forwardSpeed > Math.abs(lateralSpeed) * 0.45;
  // Peter Pan turns to face the way he is going and stays that way; Superman always faces the gaze.
  if (hero) heading.offset *= Math.exp(-8 * dt);
  else {
    const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
    const toward = driving ? Math.atan2(acc.x, acc.z)
      : horizontalSpeed < 1 && player.grabbed ? player.yaw : heading.yaw;
    const turned = wrap(toward - heading.yaw) * (1 - Math.exp(-7 * dt));
    heading.rate = lerp(heading.rate, turned / Math.max(dt, 1e-3), poseResponse);
    heading.offset = wrap(heading.yaw + turned - player.yaw);
  }
  heading.yaw = avatar.rotation.y = player.yaw + heading.offset;
  // Superman backs away upright: a slight lean back, arms open and one leg tucked, like the Peter Pan stance.
  const heroBack = hero && reversing ? clamp(-forwardSpeed / (motion.heroReverseSpeed * 0.5), 0, 1) : 0;
  const heroProne = flightAmount * (1 - heroBack);
  const travelPitch = Math.atan2(player.vel.y, Math.max(0.1, horizontalSpeed));
  // Peter Pan leads with his head: level flight with the chest a little raised, upright going up, a dive going down.
  const panLean = clamp((player.vel.length() - 0.8) / 7, 0, 1);
  const targetPitchX = hero
    ? lerp(lerp(0.10, -0.26, heroBack), Math.PI / 2 - travelPitch, heroProne)
    : lerp(-0.04, clamp(Math.PI / 2 - 0.28 - travelPitch, 0, 2.3), panLean);
  flightRig.rotation.x = lerp(flightRig.rotation.x, targetPitchX, poseResponse);
  flightRig.rotation.z = lerp(flightRig.rotation.z, clamp(hero ? lateralSpeed / 30 : -heading.rate * 0.1, -0.5, 0.5), poseResponse);
  limbs.leftArm.rotation.z = lerp(limbs.leftArm.rotation.z, hero ? lerp(-0.12, -0.8, heroBack) : -1.15, poseResponse);
  limbs.rightArm.rotation.z = lerp(limbs.rightArm.rotation.z, hero ? lerp(0.12, 0.8, heroBack) : 1.15, poseResponse);
  limbs.leftArm.rotation.x = lerp(limbs.leftArm.rotation.x, hero ? -Math.PI * heroProne - 0.15 * heroBack : -0.15, poseResponse);
  limbs.rightArm.rotation.x = lerp(limbs.rightArm.rotation.x, player.grabbed ? -1.8 : (hero ? -Math.PI * heroProne - 0.15 * heroBack : -0.15), poseResponse);
  const stride = Math.sin(now / 260) * 0.12 * flightAmount;
  limbs.leftLeg.rotation.x = lerp(limbs.leftLeg.rotation.x, (hero ? lerp(0.06, 0.42, heroBack) : 0.24) + stride, poseResponse);
  limbs.rightLeg.rotation.x = lerp(limbs.rightLeg.rotation.x, (hero ? lerp(0.04, -0.14, heroBack) : -0.10) - stride, poseResponse);
  limbs.leftLeg.rotation.z = lerp(limbs.leftLeg.rotation.z, 0.18, poseResponse);
  limbs.rightLeg.rotation.z = lerp(limbs.rightLeg.rotation.z, -0.18, poseResponse);

  // grab / release
  const grabPressed = pressed.has('KeyE');
  if (grabPressed && !player.grabbed) {
    const t = nearestTeleTarget();
    if (t && player.field > 0.12) {
      player.grabbed = t;
      player.fieldAnchors = telekinesisAnchorNodes();
      t.held = true;
      player.grabDistance = clamp(player.pos.distanceTo(t.mesh.position), 3, 16);
      statusEl.textContent = `Four-point field lock: ${t.name}. Scroll reels, LMB throws.`;
    }
  } else if (pressed.has('KeyE') && player.grabbed) {
    player.grabbed.held = false;
    player.grabbed = null;
    player.fieldAnchors = [];
    statusEl.textContent = 'Field released.';
  }

  if (player.grabbed) {
    const o = player.grabbed;
    // The trolley line carries the weight and the drones around it steer it to where you look.
    const target = player.pos.clone().addScaledVector(forward(), player.grabDistance);
    target.y = clamp(target.y, o.r + 0.1, pulleyTrolley.position.y - 4);
    const spring = target.sub(objectHookPoint(o));
    const steady = player.fieldAnchors.reduce((sum, anchor) => sum + (anchor.userData.loadGrip ?? 1), 0) / player.fieldAnchors.length;
    o.vel.addScaledVector(spring, 14 * lerp(0.3, 1, steady) * dt).multiplyScalar(Math.exp(-6 * dt));
    // Held on all sides, the load turns to face you instead of spinning and winding its strands.
    const turn = 4 * (player.yaw - o.mesh.rotation.y);
    o.mesh.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) / 4 * (1 - Math.exp(-6 * dt));
    player.field = clamp(player.field - dt * 0.055, 0.05, 1);
    if (mouseDownL || pressed.has('TouchPulse')) {
      o.vel.addScaledVector(forward(), 32);
      o.held = false;
      player.grabbed = null;
      player.fieldAnchors = [];
      player.field = clamp(player.field - 0.18, 0, 1);
      mouseDownL = false; statusEl.textContent = 'Impulse thrown.';
    }
  } else {
    player.field = clamp(player.field + dt * 0.16, 0, 1);
    if ((mouseDownL || pressed.has('TouchPulse')) && player.field > 0.18) {
      const t = nearestTeleTarget();
      if (t) { t.vel.addScaledVector(forward(), 22); player.field -= 0.18; statusEl.textContent = `Impulse pulse hit ${t.name}.`; }
      mouseDownL = false;
    }
  }

  // object physics
  for (const o of objects) {
    if (!o.held) o.vel.y -= 13 * dt;
    o.vel.multiplyScalar(Math.pow(0.55, dt));
    o.mesh.position.addScaledVector(o.vel, dt);
    if (!o.held) o.mesh.rotation.y += o.spin * dt;
    resolveTowerCollision(o.mesh.position, o.vel, o.r, o.r, 0.16);
    if (o.mesh.position.y < o.r) {
      o.mesh.position.y = o.r;
      o.vel.y = Math.abs(o.vel.y) * 0.32; o.vel.x *= 0.82; o.vel.z *= 0.82;
    }
    for (const p of padPositions) {
      if (!o.scored && !o.held && o.name.startsWith('CARGO') &&
          Math.hypot(o.mesh.position.x - p.x, o.mesh.position.z - p.z) < 2.5 && o.mesh.position.y < 2.6) {
        o.scored = true;
        o.mesh.material.color.setHex(0x7dffcf); o.mesh.material.emissive.setHex(0x7dffcf);
        statusEl.textContent = `${o.name} secured on filament pad.`;
      }
    }
    o.mesh.material.emissiveIntensity = o.held ? 0.6 : (o.scored ? 0.35 : 0.22);
  }

  // strings
  const leftWinch = blimpAnchor(carrierBlimps[0]);
  const rightWinch = blimpAnchor(carrierBlimps[1]);

  const safetyAttachments = [
    suspensionAnchors.leftShoulder,
    suspensionAnchors.rightShoulder,
    suspensionAnchors.leftHip,
    suspensionAnchors.rightHip
  ];
  const canopyRigPoints = [V(-1.65, 0.08, 0.72), V(1.65, 0.08, 0.72), V(-1.65, 0.08, -0.72), V(1.65, 0.08, -0.72)];
  safetyStrings.forEach((line, i) => {
    if (safetySystem.chute > 0.04) {
      updateString(
        line,
        parachute.localToWorld(canopyRigPoints[i].clone()),
        safetyAttachments[i].getWorldPosition(V()),
        clamp(0.65 + safetySystem.chute * 0.35, 0, 1)
      );
    } else {
      line.visible = false;
    }
  });
  // Spools turn by the line they pay out (+) or wind in (-), and glow while reeling.
  rooftopDrones.forEach((drone, i) => {
    const length = fieldAnchorPoint(drone).distanceTo(avatar.position);
    const prev = drone.userData.lineLength;
    const delta = prev === undefined || Math.abs(length - prev) > 6 ? 0 : length - prev;
    drone.userData.lineLength = length;
    drone.userData.spool.rotation.x += delta / 0.14;
    const rate = dt > 0 ? Math.min(1, Math.abs(delta) / dt / 4) : 0;
    drone.userData.drumMat.emissiveIntensity = lerp(drone.userData.drumMat.emissiveIntensity, 0.6 + rate * 1.6, 1 - Math.pow(0.001, dt));
  });
  padStrings.forEach((s, i) => updateString(s, blimpAnchor(nearestBlimps(padPositions[i], 1)[0]), padPositions[i], 0.06));
  updateControlStrings(leftWinch, rightWinch, dt);
  // Reveal changes presentation only; the simulated load path remains the same.
  for (const line of [...padStrings, controlStrings]) {
    line.material.opacity *= experience.reveal ? 1 : 0.035;
  }
  for (const craft of [...blimps, ...rooftopDrones, pulleyTrolley, carrierSpar]) craft.visible = experience.reveal;

  // highlight
  const target2 = player.grabbed ? null : nearestTeleTarget();
  highlight.visible = !!target2;
  if (target2) {
    highlight.position.copy(target2.mesh.position); highlight.position.y += target2.r * 1.9;
    highlight.rotation.y = now / 400;
  }

  if (pressed.has('KeyI')) {
    invertY = !invertY;
    localStorage.setItem('hobmanInvertY', invertY ? '1' : '0');
    statusEl.textContent = `Mouse look: ${invertY ? 'inverted' : 'standard'}.`;
  }
  if (pressed.has('KeyR')) {
    resetObjects();
    player.pos.set(0, 5.5, -14); player.vel.set(0, 0, 0);
    player.yaw = 0.12; player.pitch = -0.18; player.field = 1;
    player.grabDistance = 7; suspensionSwing.set(0, 0, 0);
    Object.assign(heading, { yaw: player.yaw, offset: 0, rate: 0 });
    safetySystem.helium = safetySystem.chute = 0; safetySystem.phase = 'stowed';
    player.grabbed = null;
    player.fieldAnchors = [];
    for (const drone of rooftopDrones) Object.assign(drone.userData, { ...ATTACHED, heading: undefined, reach: undefined, height: undefined });
    statusEl.textContent = 'Simulation reset.';
  }

  liftBar.style.transform = `scaleX(${player.lift})`;
  fieldBar.style.transform = `scaleX(${player.field})`;
  // The help panel would cover the right-hand drone, so it fades while you fly or carry, unless you opened the full list.
  helpEl.classList.toggle('load-active', !helpEl.classList.contains('open') && (!!player.grabbed || player.vel.length() > 3));
  pressed.clear();

  // chase camera
  const carrierCenter = carrierBlimps[0].position.clone().lerp(carrierBlimps[1].position, 0.5);
  const flat = flatForward();
  const halfWidth = Math.tan(camera.fov * Math.PI / 360) * camera.aspect;
  // Narrow screens need more distance to fit the left and right drones.
  const revealDistance = clamp(DRONE_REACH / (0.86 * halfWidth) - 7, REVEAL_DISTANCE, 118);
  // Close up, narrow windows sit further back and more directly behind, clear of the panels at the side.
  const tight = clamp((1.9 - camera.aspect) / 1.1, 0, 1);
  const elevation = REVEAL_ELEVATION - player.pitch * 0.12;
  let camPos = experience.reveal
    ? player.pos.clone().addScaledVector(flat, -Math.cos(elevation) * revealDistance).add(V(0, Math.sin(elevation) * revealDistance, 0))
    : player.pos.clone().addScaledVector(forward(), -(CHASE_DISTANCE + player.vel.length() * 0.065) * (1 + 0.45 * tight)).addScaledVector(right(), 3.2 * (1 - 0.9 * tight)).add(V(0, 4.8, 0));
  camPos.y = Math.max(camPos.y, 1.2);
  const cameraTarget = avatar.position.clone().addScaledVector(forward(), 2.2);
  if (player.grabbed) cameraTarget.lerp(objectHookPoint(player.grabbed), 0.24 * (1 - 0.5 * tight));
  const cameraRay = camPos.clone().sub(cameraTarget);
  const desiredCameraDistance = cameraRay.length();
  cameraRay.normalize();
  cameraRaycaster.set(cameraTarget, cameraRay);
  cameraRaycaster.far = desiredCameraDistance;
  const cameraHit = experience.reveal ? null : cameraRaycaster.intersectObjects(towerMeshes, false)[0];
  if (cameraHit) {
    camPos = cameraTarget.clone().addScaledVector(cameraRay, Math.max(1.5, cameraHit.distance - 0.8));
  }
  camera.position.lerp(camPos, 1 - Math.pow(0.0001, dt));
  if (experience.reveal) {
    // The camera trails a quick turn, so look along its own line to the pilot.
    const view = avatar.position.clone().sub(camera.position).setY(0).normalize();
    // Tilt so the rear drone, lowest in view, and the blimps, highest, sit evenly in the picture.
    const slope = point => Math.atan2(point.y - camera.position.y, Math.max(4, point.clone().sub(camera.position).dot(view)));
    const pilot = slope(avatar.position);
    const low = Math.min(pilot, slope(rooftopDrones[1].position)), high = Math.max(...carrierBlimps.map(b => slope(b.position) + 0.06));
    // Portrait screens sit it lower, clear of the panels.
    const wanted = clamp((low + high) / 2, pilot - 0.35, pilot + 0.35) + (camera.aspect < 1 ? 0.12 : 0);
    revealAim = lerp(revealAim, wanted, 1 - Math.exp(-5 * dt));
    camera.lookAt(camera.position.clone().add(view).add(V(0, Math.tan(revealAim), 0)));
  } else camera.lookAt(cameraTarget);
  showRigThroughBuildings(now);
  // The camera isn't in line with the pilot's gaze, so the marker goes where they are really aiming.
  camera.updateMatrixWorld();
  keepPilotUncovered();
  const aimDistance = player.grabbed ? player.grabDistance : target2 ? target2.mesh.position.distanceTo(player.pos) : 12;
  const gaze = player.pos.clone().addScaledVector(forward(), aimDistance).project(camera);
  reticle.style.left = `${(gaze.x + 1) * 50}%`;
  reticle.style.top = `${(1 - gaze.y) * 50}%`;
  // A drone that comes between the camera and the pilot turns ghostly instead of hiding them.
  const sight = avatar.position.clone().sub(camera.position);
  const sightLength = sight.length();
  sight.normalize();
  for (const drone of rooftopDrones) {
    const toDrone = drone.position.clone().sub(camera.position);
    const along = toDrone.dot(sight);
    const clear = along > 0 && along < sightLength - 1
      ? clamp((toDrone.addScaledVector(sight, -along).length() / Math.max(0.2, along / sightLength) - 2) / 2, 0, 1)
      : 1;
    for (const material of drone.userData.materials) {
      material.opacity = lerp(0.12, 1, clear);
      material.depthWrite = clear > 0.9;
    }
  }
  camera.fov = lerp(camera.fov, 64 + clamp(player.vel.length() / 36, 0, 1) * 12, 1 - Math.exp(-3 * dt));
  camera.updateProjectionMatrix();
  const aim = player.grabbed || target2;
  telemetry.textContent = `${Math.round(player.vel.length())} u/s · ${player.pos.y.toFixed(1)} u high · ${rooftopDrones.filter(drone => drone.userData.connected).length}/4 lines · ${aim ? aim.name : 'Aim at a core'} · ${objects.filter(o => o.scored).length}/3`;

  const done = objects.filter(o => o.scored).length;
  if (done === 3) statusEl.textContent = 'All cargo cores secured. Free-flight sandbox unlocked — throw debris around.';
}

const diagnostics = { paused: false, time: 0 };
let last = performance.now();
function loop(now) {
  const dt = clamp((now - last) / 1000, 0.001, 0.05); last = now;
  if (!diagnostics.paused) { diagnostics.time += dt; update(dt, diagnostics.time * 1000); }
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.__hobmanDemo = {
  experience, motion, seed, renderer, flightRig, heading, limbs, keys, pressed, update, syncExperience, diagnostics,
  step(seconds = 1, hz = 60) {
    for (let i = 0; i < Math.round(seconds * hz); i++) { diagnostics.time += 1 / hz; update(1 / hz, diagnostics.time * 1000); }
    renderer.render(scene, camera);
  },
  player,
  avatar,
  camera,
  suspensionAnchors,
  objects: () => objects,
  resetObjects,
  blimps,
  carrierBlimps,
  pulleyTrolley,
  carrierSpar,
  safetySystem,
  heliumBladders,
  parachute,
  safetyStrings,
  tallestBuildingTop,
  rooftopDrones,
  controlStrings,
  latch,
  dronePull,
  lineIsClear,
  droneAssistStrength: () => droneAssistStrength,
  towers,
  resolveTowerCollision,
  supportSurfaceHeight,
  telekinesisAnchorNodes,
  nearestTeleTarget,
  objectHookPoint,
  hookObject(index = 0) {
    const object = objects[index];
    if (!object) return false;
    if (player.grabbed) player.grabbed.held = false;
    player.grabbed = object;
    player.fieldAnchors = telekinesisAnchorNodes();
    object.held = true;
    statusEl.textContent = `Pulley web hooked to ${object.name}.`;
    return true;
  }
};
