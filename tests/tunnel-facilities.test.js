import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CoastTrack} from '../src/track.js';
import {buildDetailedTunnel} from '../src/structures.js';
import {steelRail} from '../src/roadside-detail.js';
import {tunnelPlan} from '../src/tunnel-facilities.js';

const track = new CoastTrack(), scene = new THREE.Scene(), world = {track, scene};
buildDetailedTunnel(world);
scene.updateMatrixWorld(true);
const {plan, signs} = world.tunnelFacilities;
const shell = scene.getObjectByName('Kaze cut tunnel lining');

function outward(s, side, height = 1.3, objects = scene.children, lateral = 10.4) {
  const origin = track.point(s, side * lateral, height);
  const direction = track.sample(s).right.multiplyScalar(side);
  return new THREE.Raycaster(origin, direction, 0, 5).intersectObjects(objects)[0];
}

test('six real openings reach recessed double doors and retain the lining around each cut', () => {
  assert.equal(plan.passages.length, 3);
  for (const {from, s, to} of plan.passages) for (const side of [-1, 1]) {
    assert.equal(outward(s, side, 1.3, [shell]), undefined);
    // The centre ray can hit the backing through the seam between the leaves.
    const hits = [-.5, 0, .5].map(offset => outward(s + offset, side));
    for (const hit of hits) {
      assert.ok(hit?.object.isInstancedMesh && hit.distance > 4.2 && hit.distance < 4.6,
        'blocked or missing passage at ' + s + ', side ' + side);
    }
    for (const leaf of [hits[0], hits[2]]) {
      const matrix = new THREE.Matrix4();
      leaf.object.getMatrixAt(leaf.instanceId, matrix);
      const size = new THREE.Vector3().setFromMatrixScale(matrix);
      assert.ok(size.x < .2 && size.y > 2 && size.z > .8 && size.z < 1.2);
    }
    assert.notEqual(hits[0].instanceId, hits[2].instanceId);
    for (const at of [from - .8, to + .8]) {
      const hit = outward(at, side, 1.3, [shell]);
      assert.ok(hit?.object === shell && Math.abs(hit.distance - 1.24) < .08);
    }
    assert.ok(outward(s, side, 3.6, [shell])?.object === shell);
  }
});

test('reflectors follow both rail faces with clear gaps for the pedestrian gates', () => {
  let last = plan.start;
  for (const s of plan.markers) {
    assert.ok(s > last && s - last <= 6.001);
    assert.ok(plan.passages.every(p => s < p.from - .7 || s > p.to + .7));
    for (const side of [-1, 1]) {
      const hit = outward(s, side, .79, [signs], 8.5);
      assert.ok(hit && hit.distance < 1.5);
    }
    last = s;
  }
  assert.ok(plan.end > last && plan.end - last <= 6);
});

test('fixed rails end at the gate posts, while both gate faces remain marked', () => {
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(steelRail(track, side, plan.passages), new THREE.MeshBasicMaterial({side: THREE.DoubleSide}));
    for (const {from, s, to} of plan.passages) {
      assert.equal(outward(s, side, .79, [rail], 8.5), undefined);
      assert.ok(outward(s, side, .69, [signs], 8.5)?.distance < 1.5);
      for (const at of [from - .4, to + .4]) {
        assert.ok(outward(at, side, .79, [rail], 8.5)?.distance < 1.5);
      }
    }
  }
});

test('walkway guides select the nearest portal or passage, with opposite wall arrows and valid UVs', () => {
  assert.deepEqual(plan, tunnelPlan(track.legacyLength * .22, track.legacyLength * .26));
  const exits = [plan.start, ...plan.passages.map(p => p.s), plan.end];
  const {uv, position} = signs.geometry.attributes;
  assert.equal(uv.count, position.count);
  assert.ok(uv.array.every(v => v > 0 && v < 1));
  assert.deepEqual(new Set(plan.guides.map(g => g.target)), new Set(exits));
  for (const {s, target, metres} of plan.guides) {
    const nearest = Math.min(...exits.map(exit => Math.abs(exit - s)));
    assert.equal(Math.abs(target - s), nearest);
    assert.equal(metres, Math.round(nearest));
    const a = outward(s, -1, 1.56), b = outward(s, 1, 1.56);
    assert.ok(a?.object === signs && b?.object === signs);
    // Each distance occupies a pair of adjacent left/right tiles in the atlas.
    assert.ok(Math.abs(a.uv.y - b.uv.y) < .001);
    assert.equal(Math.sign(b.uv.x - a.uv.x), Math.sign(target - s));
  }
});

test('fire cabinets are spaced along both walls without blocking an opening or walking guide', () => {
  const {cabinets, start, end, passages, guides} = plan;
  const stations = [start, ...cabinets, end];
  for (let i = 1; i < stations.length; i++) {
    const gap = stations[i] - stations[i - 1];
    assert.ok(gap > 0 && gap <= 50, 'unexpected cabinet interval of ' + gap + ' m');
  }
  for (const s of cabinets) {
    assert.ok(passages.every(p => s < p.from - 1 || s > p.to + 1));
    assert.ok(guides.every(g => Math.abs(g.s - s) >= 3));
    for (const side of [-1, 1]) {
      const hit = outward(s, side);
      assert.ok(hit?.object === signs && hit.distance < 1);
    }
  }
});
