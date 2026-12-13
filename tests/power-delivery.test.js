import test from 'node:test';
import assert from 'node:assert/strict';
import {CARS,VehiclePhysics} from '../src/physics.js';

const dt=1/120,flat={curvature:0,slope:0,wet:0};

function launch(config,wet){
  const p=new VehiclePhysics(config);
  for(let i=1;i<=6/dt;i++){
    p.step(dt,{throttle:1},{...flat,wet});
    if(p.u*3.6>=100)return i*dt;
  }
  assert.fail(config.id+' did not reach 100 km/h');
}

test('all cars retain brisk dry launches and AWD puts power down better in rain',()=>{
  const wetTimes=CARS.map(config=>{
    const dry=launch(config,0),wet=launch(config,1);
    assert.ok(dry>2.7&&dry<3.4,config.id+' dry '+dry);
    assert.ok(wet>dry+.4&&wet<4.5,config.id+' wet '+wet);
    return wet;
  });
  const awd=wetTimes[CARS.findIndex(c=>c.drive==='AWD')];
  for(const [i,config] of CARS.entries())if(config.drive==='RWD')assert.ok(awd<wetTimes[i]);
});

function accelerate(config,{wet=0,v=0,nitro=false,handbrake=false,throttle=1}={}){
  const p=new VehiclePhysics(config);
  p.u=16;p.v=v;p.throttle=throttle;
  p.step(dt,{throttle,nitro,handbrake},{...flat,wet});
  return {accel:(p.u-16)/dt,boost:p.boost,nitro:p.nitro};
}

test('lateral tyre load reduces drive at the limit, including with nitro requested',()=>{
  for(const config of CARS){
    const straight=accelerate(config,{wet:1});
    const slide=accelerate(config,{wet:1,v:2});
    assert.ok(slide.accel>0&&slide.accel<straight.accel-1);
    assert.deepEqual(accelerate(config,{wet:1,v:-2,nitro:true}),slide);
    assert.deepEqual(accelerate(config,{wet:1,nitro:true}),straight);
    const handbrake=accelerate(config,{handbrake:true});
    assert.deepEqual(accelerate(config,{handbrake:true,nitro:true}),handbrake);
    assert.ok(handbrake.accel<straight.accel);
  }
});

test('drive rolls smoothly into the grip limit and charges nitro only for usable acceleration',()=>{
  for(const config of CARS){
    const normal=accelerate(config),boosted=accelerate(config,{nitro:true});
    const extra=boosted.accel-normal.accel;
    assert.ok(boosted.boost&&extra>0&&extra<6.3);
    assert.ok(Math.abs((100-boosted.nitro)-25*dt*extra/6.3)<1e-9);
    let previous=0,lastIncrement;
    for(let i=1;i<=100;i++){
      const {accel}=accelerate(config,{throttle:i/100,wet:1});
      const increment=accel-previous;
      if(i>1)assert.ok(increment>=-1e-9);
      if(i>2)assert.ok(Math.abs(increment-lastIncrement)<.02);
      previous=accel;lastIncrement=increment;
    }
  }
});

test('holding nitro through depletion cannot pulse the boost as charge trickles back',()=>{
  for(const config of CARS){
    const p=new VehiclePhysics(config),held={throttle:1,nitro:true};
    p.u=45;p.throttle=1;p.nitro=1.5;
    let bursts=0;
    for(let i=0;i<360;i++){
      const wasBoosting=p.boost;
      p.step(dt,held,flat);
      if(p.boost&&!wasBoosting)bursts++;
      assert.ok(p.nitro>=0&&p.nitro<=100);
    }
    assert.equal(bursts,1);
    assert.ok(!p.boost&&p.nitro>3);
    p.step(dt,{throttle:1},flat);
    p.step(dt,held,flat);
    assert.equal(p.boost,true);
    p.step(dt,{...held,brake:1},flat);
    assert.equal(p.boost,false);
  }
});

test('wet upshifts cannot produce short nitro bursts while the tyres are saturated',()=>{
  for(const config of CARS){
    const p=new VehiclePhysics(config);
    let bursts=0;
    for(let i=0;i<10/dt;i++){
      const previous=p.boost;
      p.step(dt,{throttle:1,nitro:true},{...flat,wet:1});
      if(!previous&&p.boost){
        assert.equal(p.shifting,0);
        bursts++;
      }
    }
    assert.equal(bursts,1);
  }
});

test('grip changes progressively across water, speed and wetness thresholds',()=>{
  for(const config of CARS)for(const speed of [180,216,270]){
    const p=new VehiclePhysics(config);
    let low=Infinity,high=0;
    for(let i=0;i<360;i++){
      const last=p.grip;
      p.u=speed/3.6;
      p.step(dt,{},{...flat,wet:1});
      if(i)assert.ok(Math.abs(p.grip/last-1)<.05);
      low=Math.min(low,p.grip);high=Math.max(high,p.grip);
    }
    // 180 km/h is still within the onset range, higher speeds reach full film.
    const expected=speed===180?.941:.70;
    assert.ok(Math.abs(low/high-expected)<.002);
    const grip=(u,wet)=>{
      p.reset(Math.PI/(2*.078));p.u=u;p.step(dt,{},{...flat,wet});return p.grip;
    };
    assert.ok(Math.abs(grip(48,1)-grip(48.01,1))<.001);
    assert.ok(Math.abs(grip(60,.7)-grip(60,.701))<.001);
  }
});

test('lifting in reverse slows to rest on the flat and on an 8% incline',()=>{
  for(const config of CARS)for(const slope of [0,.08]){
    const p=new VehiclePhysics(config);
    for(let i=0;i<1200&&p.u>-9;i++)p.step(dt,{brake:1},flat);
    assert.equal(p.u,-9);
    const origin=p.s;
    for(let i=0;i<360;i++)p.step(dt,{},{...flat,slope});
    assert.equal(p.u,0);assert.equal(p.reverseHold,0);
    assert.ok(origin-p.s>8&&origin-p.s<12);
  }
});

test('the traction cue reflects limited drive, clears on lift, and resets for a new start',()=>{
  const p=new VehiclePhysics();
  for(let i=0;i<120;i++)p.step(dt,{throttle:1},{...flat,wet:1});
  assert.ok(p.tractionLoss>.1);
  for(let i=0;i<60;i++)p.step(dt,{},flat);
  assert.ok(p.tractionLoss<.04);
  p.reset();assert.equal(p.tractionLoss,0);
});
