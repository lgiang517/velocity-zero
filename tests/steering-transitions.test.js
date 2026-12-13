import test from 'node:test';
import assert from 'node:assert/strict';
import {DrivingInput} from '../src/driving-input.js';
import {CARS,VehiclePhysics} from '../src/physics.js';

const dt=1/120;
function press(keys,steer,ticks,speed=30){
 const values=[];
 for(let i=0;i<ticks;i++)values.push(keys.sample({steer},speed,dt,CARS[0]).steer);
 return values;
}

test('a direct reversal requests the new direction immediately while the physical rack unwinds',()=>{
 for(const config of CARS)for(const wet of [0,.9])for(const kmh of [60,100,180])for(const side of [-1,1]){
  const p=new VehiclePhysics(config),keys=new DrivingInput();
  p.u=kmh/3.6;
  for(let i=0;i<75;i++){
   const steer=i<60?side:-side;
   const cmd=keys.sample({steer},p.u,dt,config,p);
   assert.ok(steer*cmd.steer>0,'held key must never ask for the old lock');
   p.step(dt,cmd,{curvature:0,slope:0,wet},true);
   if(i===60)assert.ok(p.steer*side>0,'wheel angle must not jump across centre');
  }
  assert.ok(side*p.r<0&&side*p.steer<0);
  assert.equal(p.collisions,0);
 }
});

test('brief taps, even repeated or alternating, cannot arm a full countersteer',()=>{
 const keys=new DrivingInput();
 for(const side of [1,-1,1,-1])for(const gap of [0,1,18,48]){
  press(keys,side,12);
  assert.ok(press(keys,0,gap).every(v=>v===0));
  assert.deepEqual(press(keys,-side,12),press(new DrivingInput(),-side,12));
  press(keys,0,1);
 }
 // A new press in the same direction should not inherit a previous boost.
 press(keys,1,60);
 assert.ok(Math.abs(press(keys,-1,1)[0])>1.5*Math.abs(press(new DrivingInput(),-1,1)[0]));
 for(let i=0;i<5;i++){
  assert.equal(press(keys,0,1)[0],0);
  assert.deepEqual(press(keys,-1,10),press(new DrivingInput(),-1,10));
 }
 assert.deepEqual(press(keys,1,12),press(new DrivingInput(),1,12));
});

test('the correction fades continuously with time on and off the key',()=>{
 const fresh=press(new DrivingInput(),1,1)[0];
 let previous;
 for(let pause=48;pause<=73;pause++){
  const keys=new DrivingInput();
  press(keys,1,60);press(keys,0,pause);
  const value=-press(keys,-1,1)[0];
  if(previous!==undefined)assert.ok(previous>=value&&previous-value<fresh*.2);
  previous=value;
 }
 assert.equal(previous,fresh);
 const keys=new DrivingInput();
 press(keys,-1,60);
 const held=press(keys,1,100),steady=press(new DrivingInput(),1,100).at(-1);
 for(let i=48;i<held.length;i++)assert.ok(Math.abs(held[i]-held[i-1])<steady*.05);
 assert.equal(held.at(-1),steady);
});

test('parking and reverse use ordinary steering after a long opposite hold',()=>{
 for(const speed of [-9,-4,0,4,9]){
  const keys=new DrivingInput();
  press(keys,1,60,speed);
  assert.deepEqual(press(keys,-1,24,speed),press(new DrivingInput(),-1,24,speed));
 }
});

test('low-speed reversing changes yaw in the requested direction with or without stability control',()=>{
 for(const config of CARS)for(const wet of [0,.9])for(const assists of [true,false])for(const speed of [2,5]){
  const p=new VehiclePhysics(config),keys=new DrivingInput();
  p.u=-speed;p.reverseHold=1;
  for(let i=0;i<90;i++){
   const cmd=keys.sample({steer:i<60?1:-1,brake:1},p.u,dt,config,p);
   p.step(dt,cmd,{curvature:0,slope:0,wet},assists);
   if(i===59)assert.ok(p.r<0);
  }
  assert.ok(p.r>0&&p.u<0);
  assert.equal(p.collisions,0);
 }
});

test('a pair of 100 ms opposite taps keeps a straight-road correction small after two seconds',()=>{
 for(const config of CARS)for(const wet of [0,.7,.95])for(const kmh of [60,100,140,180,220])for(const throttle of [0,1]){
  const p=new VehiclePhysics(config),keys=new DrivingInput();
  p.u=kmh/3.6;p.throttle=throttle;
  for(let i=0;i<240;i++){
   const steer=i<12?1:i>=30&&i<42?-1:0;
   const cmd=keys.sample({steer,throttle,brake:0},p.u,dt,config,p);
   assert.equal(cmd.throttle,throttle);
   assert.equal(cmd.brake,0);
   if(!steer)assert.equal(cmd.steer,0);
   p.step(dt,cmd,{curvature:0,slope:0,wet},true);
  }
  assert.ok(Math.abs(p.d)<.2&&Math.abs(p.yaw)<.005,
   config.id+' '+kmh+' km/h wet='+wet+' throttle='+throttle+' d='+p.d+' yaw='+p.yaw);
 }
});
