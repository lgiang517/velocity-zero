import test from 'node:test';
import assert from 'node:assert/strict';
import {CoastTrack} from '../src/track.js';
import {VehiclePhysics} from '../src/physics.js';

const dt=1/120,track=new CoastTrack(),bridge=track.section('hzmb');
const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
const straights=track.parts.filter(part=>part.straight);
function drive(p,assists){
  p.step(dt,{throttle:1},{...track.sample(p.s),wet:0,track},assists);
}

test('an aligned car keeps its own offset from the first metre of each bridge and Duku straight',()=>{
  for(const id of ['hzmb','sichuan','duku-first-ascent','duku-shelf-1','duku-high-ascent','duku-shelf-2','duku-descent']){
    const {startS,endS}=track.parts.find(part=>part.id===id);
    const p=new VehiclePhysics(),offset=id==='hzmb'?-7.475:-2.6;
    p.reset(startS,offset);p.u=55;
    let drift=0;
    for(let i=0;i<9000&&p.s<endS;i++){
      drift=Math.max(drift,Math.abs(p.d-offset));
      drive(p,false);
    }
    assert.ok(p.s>=endS);
    assert.ok(drift<1e-6,id+' drifted '+drift+' m without steering');
    assert.equal(p.collisions,0);
  }
});

test('the exact straight tangent reaches both joins, including the last fraction of a sample',()=>{
  assert.ok(straights.length>0);
  for(const part of straights){
    const tangent=part.curve.getTangentAt(.5),heading=Math.atan2(tangent.x,tangent.z);
    for(const s of [part.startS,part.startS+.001,part.endS-.001,part.endS]){
      assert.ok(Math.abs(wrap(track.sample(s).heading-heading))<1e-10,part.id);
      assert.ok(Math.abs(wrap(track.headingAt(s+track.length)-heading))<1e-10,part.id);
    }
  }
});

test('world heading stays fixed through actual joins, the lap line and a ±π crossing on lap two',()=>{
  const split=track.samples.find((q,i)=>i&&Math.abs(q.heading-track.samples[i-1].heading)>Math.PI);
  const joins=straights.flatMap(part=>[part.startS,part.endS]);
  let crossedPi=false;
  for(const s of [0,track.length,track.length+split.s,...joins]){
    const p=new VehiclePhysics();
    p.reset(s-5);p.u=42;
    const initial=track.sample(p.s).heading;
    let previous=initial;
    for(let i=0;i<36;i++){
      drive(p,false);
      const heading=track.sample(p.s).heading;
      if(Math.abs(heading-previous)>Math.PI)crossedPi=true;
      previous=heading;
      assert.ok(Math.abs(wrap(heading+p.yaw-initial))<1e-10,'world yaw changed at '+p.s);
    }
    assert.ok(p.s>s);
    assert.equal(p.collisions,0);
  }
  assert.ok(crossedPi);
});

test('high-speed stability damps a tiny residual angle without seeking the centre or a lane',()=>{
  function run(offset,assists){
    const p=new VehiclePhysics();
    p.reset(bridge.startS+300,offset);p.u=55;p.yaw=.006;
    for(let i=0;i<360;i++)drive(p,assists);
    assert.equal(p.steer,0);
    return {yaw:p.yaw,drift:p.d-offset};
  }
  const manual=run(-7.475,false),left=run(7.475,true),right=run(-7.475,true);
  assert.ok(Math.abs(manual.yaw-.006)<1e-12&&manual.drift>1);
  assert.ok(Math.abs(left.yaw)<.0001&&left.drift>0&&left.drift<manual.drift*.5);
  assert.ok(Math.abs(left.drift-right.drift)<1e-10);
});

test('large heading changes, low speed, deliberate inputs and impacts are left alone',()=>{
  const flat={curvature:0,heading:0,slope:0,wet:0},straight={...flat,track:{headingAt:()=>0}};
  for(const [state,input] of [
    [{yaw:.02},{}],[{yaw:-.02},{}],[{u:25},{}],[{impact:1},{}],
    [{},{steer:.0001}],[{},{steer:1}],[{},{brake:1}],[{},{handbrake:true}]
  ]){
    const a=new VehiclePhysics(),b=new VehiclePhysics();
    for(const p of [a,b])Object.assign(p,{u:55,yaw:.006},state);
    for(let i=0;i<24;i++){
      a.step(dt,input,straight,true);
      b.step(dt,input,flat,true);
      assert.deepEqual([a.yaw,a.r,a.steer,a.d],[b.yaw,b.r,b.steer,b.d]);
    }
  }
});

test('assists cannot turn an unsteered car around a real hairpin',()=>{
  const hairpin=track.parts.find(p=>p.id==='duku-hairpin-1'),p=new VehiclePhysics();
  p.reset(hairpin.startS+40);p.u=40;p.yaw=.006;
  const initial=track.sample(p.s).heading+p.yaw;
  for(let i=0;i<36;i++)drive(p,true);
  assert.ok(Math.abs(p.yaw)>.15);
  assert.ok(Math.abs(wrap(track.sample(p.s).heading+p.yaw-initial))<1e-10);
  assert.equal(p.r,0);
});

test('roads without a track retain curvature integration and do not settle headings',()=>{
  for(const curvature of [0,.0015,-.0015]){
    const p=new VehiclePhysics();p.u=55;p.yaw=.006;
    for(let i=0;i<120;i++)p.step(dt,{},{curvature,slope:0,wet:0},true);
    assert.ok(Math.abs(p.yaw+curvature*p.s-.006)<1e-10);
    assert.equal(p.r,0);
  }
});
