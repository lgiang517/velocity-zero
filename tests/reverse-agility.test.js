import test from 'node:test';
import assert from 'node:assert/strict';
import {CARS,VehiclePhysics} from '../src/physics.js';
import {DrivingInput} from '../src/driving-input.js';

const dt=1/120;
// Room to reverse at full lock without a guardrail influencing the turn.
const pad={curvature:0,slope:0,wet:0,asphaltHalfWidth:80,barrierOffset:82};
const reverse={brake:1};

test('deliberate reverse engages promptly, without applying overrun or heating the brakes',()=>{
  for(const config of CARS){
    const p=new VehiclePhysics(config);
    let moving=0;
    for(let i=1;i<=240;i++){
      p.step(dt,reverse,pad);
      if(!moving&&p.u<0)moving=i*dt;
    }
    assert.ok(moving>.4&&moving<.6);
    assert.equal(p.gear,-1);
    assert.ok(p.u< -5&&p.u> -5.5);
    assert.equal(p.brakeHeat,0);
    for(let i=0;i<240;i++)p.step(dt,{},pad);
    assert.equal(p.u,0);
    assert.equal(p.reverseHold,0);
  }
});

test('the hold starts at a complete stop after either forward travel or rollback',()=>{
  for(const config of CARS)for(const speed of [15,-6]){
    const p=new VehiclePhysics(config);
    p.u=speed;
    for(let i=0;i<360&&p.u!==0;i++)p.step(dt,reverse,pad);
    assert.equal(p.u,0);
    for(let i=0;i<48;i++){
      p.step(dt,reverse,pad);
      assert.equal(p.u,0);
    }
    for(let i=0;i<24;i++)p.step(dt,reverse,pad);
    assert.ok(p.u<-.2);
  }
});

test('lifting immediately after engagement cannot push the car farther into reverse',()=>{
  for(const config of CARS){
    const p=new VehiclePhysics(config);
    for(let i=0;i<100&&p.u===0;i++)p.step(dt,reverse,pad);
    assert.ok(p.u<0);
    for(let i=0;i<30;i++){
      const before=p.u;
      p.step(dt,{},pad);
      assert.ok(p.u>=before&&p.u<=0);
    }
    assert.equal(p.u,0);
  }
});

test('full lock at 5 m/s gives a tight reverse turn that still reflects the wheelbase',()=>{
  const radii=CARS.map(config=>{
    const p=new VehiclePhysics(config),keys=new DrivingInput();
    p.reverseHold=1;
    for(let i=0;i<120;i++){
      // Hold the longitudinal speed constant to measure steering in isolation.
      p.u=-5;
      p.step(dt,keys.sample({steer:1,brake:1},p.u,dt,config,p),pad);
    }
    const radius=Math.hypot(p.u,p.v)/Math.abs(p.r);
    assert.ok(radius>4.9&&radius<6.2,config.id+' radius '+radius);
    return radius;
  });
  assert.ok(Math.max(...radii)-Math.min(...radii)>.4);
});

test('full-speed reverse responds to opposite lock and settles on release, even wet without assists',()=>{
  for(const config of CARS)for(const wet of [0,1])for(const assists of [true,false])for(const side of [-1,1]){
    const p=new VehiclePhysics(config),keys=new DrivingInput();
    p.u=-9;p.reverseHold=1;
    for(let i=0;i<300;i++){
      const steer=i<120?side:i<240?-side:0;
      p.step(dt,keys.sample({steer,brake:1},p.u,dt,config,p),{...pad,wet},assists);
      assert.ok(Math.abs(p.v)<2.5);
      if(i===119)assert.ok(side*p.r<-.75);
      if(i===141)assert.ok(side*p.r>0,'direction must change within 185 ms');
      if(i===239)assert.ok(side*p.r>.75);
    }
    assert.ok(Math.abs(p.r)<.015&&Math.abs(p.v)<.04);
    assert.equal(p.collisions,0);
  }
});
