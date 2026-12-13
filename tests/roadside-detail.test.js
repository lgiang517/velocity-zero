import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CoastTrack} from '../src/track.js';
import {steelRail} from '../src/roadside-detail.js';
import {BARRIER} from '../src/road-boundaries.js';
import {buildChinaTerrain} from '../src/china-terrain.js';
import {buildDukuScenery} from '../src/duku-scenery.js';
import {passGroundCover} from '../src/scenery.js';

const track=new CoastTrack();

test('both steel profiles remain inside the collision envelope on the complete route',()=>{
 for(const side of [-1,1]){
  const g=steelRail(track,side),p=g.attributes.position,n=g.attributes.normal;
  const stride=p.count/track.samples.length;
  assert.ok(Number.isInteger(stride)&&stride>4&&stride<=10);
  for(const [i,q] of track.samples.entries()){
   let inner=Infinity,outer=-Infinity;
   for(let j=0;j<stride;j++){
    const k=i*stride+j;
    const d=side*((p.getX(k)-q.p.x)*q.right.x+(p.getZ(k)-q.p.z)*q.right.z)-q.barrierOffset;
    const h=p.getY(k)-q.p.y;
    assert.ok(h>=BARRIER.bottom-.0001&&h<=BARRIER.top+.0001);
    assert.ok(Math.hypot(n.getX(k),n.getY(k),n.getZ(k))>.99);
    inner=Math.min(d,inner);outer=Math.max(d,outer);
   }
   assert.ok(Math.abs(inner+BARRIER.halfThickness)<.0004);
   assert.ok(Math.abs(outer-BARRIER.halfThickness)<.0004);
  }
  g.dispose();
 }
});

test('rockfall and tufts leave every switchback clear, including the adjacent road',()=>{
 const world={scene:new THREE.Scene(),track,uniforms:{},groundHeight:()=>10};
 const terrain=buildChinaTerrain(world),pass=buildDukuScenery(world);
 const {rocks,grass}=passGroundCover(track,terrain,pass);
 assert.ok(rocks.length>100&&rocks.length<520&&grass.length>250);
 for(const {p,x,z} of rocks.concat(grass)){
  assert.ok(Number.isFinite(p.x+p.y+p.z));
  const q=pass.landforms.nearestRoad(p.x,p.z);
  assert.ok(q.distance-Math.max(x,z)*1.3>BARRIER.offset+1);
  for(const span of [pass.features.gallery,...pass.features.snowWalls]){
   assert.ok(q.s<span.startS||q.s>span.endS);
  }
 }
});
