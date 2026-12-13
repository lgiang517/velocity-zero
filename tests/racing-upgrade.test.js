import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CoastTrack} from '../src/track.js';
import {CARS,MODES,VehiclePhysics} from '../src/physics.js';
import {DrivingInput} from '../src/driving-input.js';
import {CornerChallenge} from '../src/corner-challenge.js';
import {DrivingCamera} from '../src/driving-camera.js';
import {buildPaceBends,paceNote} from '../src/pace-notes.js';
import {raceRoute,betterRun,loadPassRecord} from '../src/race-route.js';
import {radarPoint} from '../src/route-radar.js';

const track=new CoastTrack(),bends=buildPaceBends(track);
const route=id=>raceRoute(track,MODES.find(m=>m.id===id),bends);

test('the short stage includes exactly four complete hairpins with space to launch and finish',()=>{
 const {startS,finishS,gates}=route('duku');
 assert.equal(gates.length,4);
 assert.deepEqual(gates.map(b=>b.turn),[-1,1,-1,1]);
 assert.ok(startS>track.section('duku').startS&&finishS<track.section('duku').endS);
 assert.ok(gates[0].startS-startS>150&&finishS-gates.at(-1).endS>100);
 assert.equal(((finishS-startS)/1000).toFixed(2),'1.78');
 assert.ok(Math.abs(route('circuit').finishS-route('sprint').finishS-track.length)<.01);
 assert.equal(route('touge').startS,track.legacyLength*.25);
 for(const m of MODES)assert.ok(route(m.id).finishS>route(m.id).startS);
});

test('the pass record rewards accuracy before time and survives missing or damaged saves',()=>{
 const best={clean:3,time:92};
 assert.ok(betterRun(best,null));
 assert.ok(betterRun({clean:4,time:113},best));
 assert.ok(!betterRun({clean:2,time:85},best));
 assert.ok(betterRun({clean:3,time:91.99},best));
 assert.ok(!betterRun(best,best));
 assert.deepEqual(loadPassRecord(JSON.stringify(best)),best);
 for(const invalid of ['null','[','123','{"time":1,"clean":5}','{"time":-1,"clean":4}'])assert.equal(loadPassRecord(invalid),null);
});

test('local map shows turns on the driver side and places the road ahead above the car',()=>{
 for(const b of route('duku').gates){
  const start=track.sample(b.startS),[x,y]=radarPoint(start,track.sample(b.startS+50).p,.5);
  assert.equal(Math.sign(x-110),-b.turn);assert.ok(y<125);
 }
});

test('the dry first hairpin can be completed at the displayed entry speed with digital inputs',()=>{
 const config=CARS[0],p=new VehiclePhysics(config),input=new DrivingInput();
 const {gates,finishS}=route('duku'),game=new CornerChallenge(gates,track.length);
 const start=gates[0].startS-.84;
 p.reset(start,-2.6);game.reset(start);
 p.u=paceNote({bends,length:track.length,s:start,speed:27,config,finishS}).targetKmh/3.6;
 let reward=null;
 for(let i=0;i<1120;i++){
  const q=track.sample(p.s);
  const keys={steer:i<1050?-1:0,throttle:i<1050&&i%150>=90?1:0};
  p.step(1/120,input.sample(keys,p.u,1/120,config,p),{...q,wet:0},true);
  reward=game.step({s:p.s,d:p.d,speed:p.u,collisions:p.collisions,impact:p.impact,finishS})||reward;
 }
 assert.equal(p.collisions,0);
 assert.deepEqual(reward,{streak:1,bonus:6});
});

test('chase lens increases with speed and active nitro, and settles on release',()=>{
 const camera=new THREE.PerspectiveCamera(58,16/9,.1,9000),rig=new DrivingCamera(camera);
 const car={root:new THREE.Group(),body:{},setInterior(){}},q=track.sample(45);
 car.root.position.copy(q.p);
 const drive=(u,boost)=>{for(let i=0;i<120;i++)rig.update(1/60,car,{u,boost,s:45,yaw:0},q,'race',0,()=>0);return camera.fov;};
 const still=drive(0,false),fast=drive(75,false),boosted=drive(75,true);
 assert.ok(fast>still+5&&boosted>fast+4&&boosted<=69);
 assert.ok(Math.abs(drive(0,false)-still)<.01);
 rig.reduced={matches:true};assert.equal(drive(75,true),still);
});

test('finish order uses actual crossings even if the later driver overshoots further',async()=>{
 const {crossingTime,racePosition}=await import('../src/race-route.js');
 const dt=1/120,first=crossingTime(99.98,100.05,100,80,dt);
 const later=crossingTime(99.7,100.3,100,80,dt);
 const rival={p:{s:100.05},finished:true,crossedAt:first};
 assert.ok(first<later);
 assert.equal(racePosition([rival],100.3,later),2);
 assert.equal(racePosition([rival],100.3,90),2);
 assert.equal(racePosition([rival],100.01,79.99),1);
 assert.equal(racePosition([{p:{s:90}},rival],91),2);
});

test('seeking from sea level to a climbing hairpin never puts the chase camera below the road',()=>{
 const camera=new THREE.PerspectiveCamera(58,16/9,.1,9000),rig=new DrivingCamera(camera);
 const car={root:new THREE.Group(),body:{},setInterior(){}};
 for(const s of [45,13026,13281,13317,13980,14670,45]){
  const q=track.sample(s);
  car.root.position.copy(q.p);
  car.root.rotation.set(-Math.asin(q.slope),q.heading,0,'YXZ');
  rig.update(1/60,car,{s,yaw:0,u:18},q,'race',0,()=>-20);
  assert.ok(camera.position.y>q.p.y+.75);
  assert.ok(camera.getWorldDirection(new THREE.Vector3()).dot(q.tan)>.95);
 }
});
