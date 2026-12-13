import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CoastTrack} from '../src/track.js';
import {BARRIER} from '../src/road-boundaries.js';
import {createDukuLandforms} from '../src/duku-landforms.js';
import {planCurveSigns} from '../src/curve-signs.js';
import {buildRouteSigns, planRouteSigns} from '../src/route-signs.js';

const track = new CoastTrack(), dukuScenery = createDukuLandforms(track);
const {gallery} = dukuScenery.features;
const plan = planRouteSigns(track, gallery), sign = id => plan.find(item => item.id === id);

test('through directions lead to real regions and leave Kaze and bend warnings clear', () => {
  const targets = {
    coast: 'PACIFIC COAST HIGHWAY', city: 'SOLSTICE CITY', port: 'EASTERN PORT',
    highland: 'HIGHLAND EXPRESSWAY', hzmb: 'HONG KONG-ZHUHAI-MACAO BRIDGE',
    sichuan: 'WESTERN SICHUAN VIADUCT', duku: 'DUKU HIGHWAY'
  };
  for (const [id, region] of Object.entries(targets)) {
    const item = sign(id);
    assert.equal(track.region(item.targetS + 1), region);
    assert.ok(item.targetS >= item.s && item.targetS - item.s <= 120);
    assert.equal(item.icon, id === 'duku' ? 'G217' : 'ahead');
  }
  const {warnings, chevrons} = planCurveSigns(track);
  for (const item of plan) {
    assert.ok(item.s < track.legacyLength * .22 - 200 || item.s > track.legacyLength * .26 + 60);
    assert.ok([...warnings, ...chevrons].every(b => Math.abs(b.s - item.s) > 30));
  }
  const original = planRouteSigns(new CoastTrack({legacy: true}));
  assert.deepEqual(original.map(b => b.id), ['coast', 'climb', 'pass-descent', 'city', 'port', 'highland']);
});

test('grade, divider, narrowing and gallery warnings match the actual road ahead', () => {
  for (const [id, direction] of [['climb', 1], ['pass-descent', -1], ['coastal-descent', -1]]) {
    const {s, icon, posts} = sign(id);
    assert.equal(icon, direction > 0 ? 'up' : 'down');
    assert.ok((track.sample(s + 400).p.y - track.sample(s).p.y) * direction > 32);
    assert.ok(posts.length === 1 && posts[0] < 0);
  }
  const divider = sign('median'), narrow = sign('narrow'), snow = sign('gallery');
  assert.equal(track.sample(divider.s).medianHalfWidth, 0);
  assert.ok(track.sample(divider.s + 150).medianHalfWidth > 1);
  assert.ok(track.sample(narrow.s).asphaltHalfWidth - track.sample(narrow.s + 460).asphaltHalfWidth > 5);
  assert.ok(gallery.startS - snow.s > 20 && gallery.startS - snow.s < 50);
  assert.ok(snow.en.includes(gallery.length + ' m'));
  assert.ok(!planRouteSigns(track).some(b => b.id === 'gallery'));
});

test('actual low geometry stays outside the rails or inside the concrete median at both ends', () => {
  const built = buildRouteSigns({track, dukuScenery, scene: new THREE.Scene()});
  const noses = [];
  built.meshes.forEach((mesh, index) => {
    const {s, icon, travel, id} = built.plan[index], q = track.sample(s), section = track.sectionAt(s);
    if (icon === 'stripes') {
      noses.push(travel);
      assert.equal(track.sample(s - 20 * travel).medianHalfWidth, 0);
      assert.ok(track.sample(s + 20 * travel).medianHalfWidth > 1);
    } else if (section?.elevated) {
      const fromLamp = (s - section.startS - 14) % 42;
      assert.ok(Math.min(fromLamp, 42 - fromLamp) > 5);
    }
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const d = Math.abs(p.getX(i));
      if (icon === 'stripes') {
        assert.ok(d < track.roadProfile(s - p.getZ(i) * travel).medianHalfWidth, id);
      } else if (p.getY(i) < 5.4) {
        assert.ok(d > q.barrierOffset + BARRIER.halfThickness, id);
        assert.ok(d < (section?.elevated ? THREE.MathUtils.lerp(12.65, 16.47, q.widthMix) : 10.3), id);
      }
    }
  });
  assert.deepEqual(noses, [1, -1]);
  built.dispose();
});

test('one night-visible atlas paints only the forward side, upright and without mirrored lettering', () => {
  const scene = new THREE.Scene(), previous = globalThis.document, labels = [], polygons = [];
  let canvases = 0, path, cell = -1;
  const ctx = new Proxy({
    save() { polygons[++cell] = []; },
    fillText(text) { labels.push(text); },
    beginPath() { path = []; }, moveTo(x, y) { path.push([x, y]); },
    lineTo(x, y) { path.push([x, y]); }, fill() { polygons[cell].push(path); }
  }, {get: (object, k) => object[k] ?? (() => {})});
  globalThis.document = {createElement(tag) {
    assert.equal(tag, 'canvas'); canvases++;
    return {getContext: () => ctx};
  }};
  let built;
  try { built = buildRouteSigns({track, dukuScenery, scene}); }
  finally { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; }
  assert.equal(canvases, 1);
  assert.ok(!labels.some(t => /[↗→↖←]|KAZE|TUNNEL/i.test(t)));
  const material = built.meshes[0].material, {image} = material.map;
  assert.equal(material.emissiveMap, material.map);
  assert.ok(material.emissiveIntensity > 0 && image.width * image.height <= 1310720);
  assert.ok(built.stats.triangles < 3000 && built.meshes.length <= 15);
  assert.equal(typeof built.update, 'undefined');
  scene.updateMatrixWorld();
  built.meshes.forEach((mesh, index) => {
    assert.equal(mesh.material, material);
    const {s, travel, zh, en, icon} = built.plan[index];
    if (icon !== 'stripes') assert.ok(labels.includes(zh) && labels.includes(en));
    if (icon === 'ahead') {
      const [tip, , , right, left] = polygons[index].find(points => points.length === 7);
      assert.equal(tip[0], (right[0] + left[0]) / 2);
      assert.ok(tip[1] < left[1]);
    }
    const {uv, normal, position} = mesh.geometry.attributes;
    const right = track.sample(s).right.multiplyScalar(-travel), corners = [];
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      if (u === .75 && v === .0625) continue; // unprinted metal
      assert.equal(Math.floor((1 - v) * 8) * 2 + Math.floor(u * 2), index);
      const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const n = new THREE.Vector3().fromBufferAttribute(normal, i).transformDirection(mesh.matrixWorld);
      assert.ok(n.dot(track.point(s - travel * 35, 0, 2).sub(p)) > 0);
      corners.push({u, v, x: p.dot(right), y: p.y});
    }
    assert.equal(corners.length, 4);
    for (const a of corners) for (const b of corners) {
      if (a.u < b.u) assert.ok(a.x < b.x);
      if (a.v < b.v) assert.ok(a.y < b.y);
    }
  });
  built.dispose();
  assert.equal(scene.children.length, 0);
});
