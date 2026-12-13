import test from 'node:test';
import assert from 'node:assert/strict';
import {CoastTrack} from '../src/track.js';
import {detectSharpBends} from '../src/curve-signs.js';
import {VehiclePhysics,CARS} from '../src/physics.js';
import {buildPaceBends,paceNote} from '../src/pace-notes.js';

const track=new CoastTrack(),length=track.length;
const bends=Object.freeze(buildPaceBends(track).map(Object.freeze));
const duku=bends.filter(b=>track.sectionAt(b.startS)?.id==='duku');
const read=(s,speed,options={})=>paceNote({bends,length,s,speed,wet:0,config:CARS[0],...options});

test('the launch starts inside a gentle left before the first right',()=>{
  for(const s of [45,48,65,80]){
    const launch=read(s,16);
    assert.ok(track.sample(s).curvature>0);
    assert.equal(launch.direction,'left');
    assert.equal(launch.inCorner,true);
    assert.equal(launch.next.direction,'right');
    assert.equal(launch.next.startS,read(launch.endS,25).startS);
  }
});

test('the first right and later sharp left are distinct, without cues on the open bridge',()=>{
  const first=read(90,25);
  assert.equal(first.direction,'right');
  assert.ok(first.distance>30&&first.distance<40);
  assert.equal(first.inCorner,false);
  assert.equal(first.brake,false);
  assert.equal(first.next,null);
  const approaching=read(first.startS-8,24),inside=read(first.startS+1,24);
  assert.equal(approaching.distance,8);
  assert.equal(inside.distance,0);
  assert.equal(inside.inCorner,true);
  assert.equal(read(first.endS,24),null);
  const sharp=read(700,48);
  assert.equal(sharp.direction,'left');
  assert.equal(sharp.severity,'sharp');
  assert.ok(sharp.targetKmh<first.targetKmh&&sharp.brake);
  assert.equal(read(track.sectionS('hzmb',.5),95),null);
});

test('an upcoming tight bend can call for braking before the current turn ends',()=>{
  const linked=read(670,42),isolated=read(670,42,{finishS:700});
  assert.equal(isolated.brake,false);
  assert.equal(isolated.next,null);
  assert.equal(linked.direction,isolated.direction);
  assert.ok(linked.inCorner&&linked.brake&&linked.next.brake);
  assert.ok(linked.targetKmh<42*3.6&&linked.targetKmh>linked.next.targetKmh);
  assert.equal(read(670,32).brake,false);
});

test('all notes match driver-facing road geometry and include the signed sharp bends',()=>{
  let lastEnd=0;
  for(const bend of bends){
    assert.ok(bend.startS>=lastEnd&&bend.endS>bend.startS);
    lastEnd=bend.endS;
    const s=(bend.startS+bend.endS)/2,q=track.sample(s);
    const roadAhead=track.point(s+12).sub(q.p);
    // track.right is screen-left when looking down the forward tangent.
    assert.equal(read(s,28).direction,roadAhead.dot(q.right)>0?'left':'right');
  }
  const signs=detectSharpBends(track).bends;
  for(const bend of signs){
    const s=(bend.startS+bend.endS)/2;
    const cue=read(s,28);
    assert.equal(cue.inCorner,true);
    assert.equal(cue.direction,read(s,28,{bends:signs}).direction);
  }
  const samples=[0,0,.08,0,0].map((curvature,i)=>({s:i*3,curvature}));
  assert.deepEqual(buildPaceBends({samples}),[]);
});

test('consecutive switchbacks keep their directions, next distance and individual entry speeds',()=>{
  assert.deepEqual(duku.map(b=>read(b.startS-20,22).direction),['right','left','right','left']);
  const [first,second]=duku;
  const s=first.endS-8,note=read(s,18);
  assert.equal(note.severity,'hairpin');
  assert.equal(note.inCorner,true);
  assert.equal(note.brake,false);
  assert.equal(note.next.direction,'left');
  assert.equal(note.next.distance,second.startS-s);
  assert.equal(read(first.endS,25).startS,second.startS);
  assert.equal(read(s,18,{finishS:second.startS}).next,null);
  assert.equal(read(second.startS,25).next,null);
  const broad={...first,headingChange:Math.PI,peakCurvature:1/150};
  assert.ok(read(s,25,{bends:[broad]}).targetKmh<=75);
});

test('faster, wetter and weaker braking approaches give earlier warnings without driver input',()=>{
  const entry=duku[0].startS,s=entry-165;
  const dry=read(s,56),wet=read(s,56,{wet:1});
  assert.equal(dry.brake,false);
  assert.equal(wet.brake,true);
  assert.ok(wet.targetKmh<dry.targetKmh&&wet.brakeDistance>dry.brakeDistance);
  assert.equal(read(s,72).brake,true);
  assert.equal(read(s,20),null);
  assert.ok(read(s,56,{config:CARS[2]}).brakeDistance<dry.brakeDistance);
  assert.equal(read(entry-5,dry.targetKmh/3.6).brake,false);
  assert.equal(read(entry+5,46).brake,true);
  const frozen=Object.freeze({bends,length,s,speed:56,config:Object.freeze({...CARS[0]})});
  assert.deepEqual(paceNote(frozen),dry);
});

test('lap two, finishes, stopped cars and reverse never reuse a stale note',()=>{
  const from=length-12,secondLap=read(from,55,{finishS:2*length});
  assert.equal(secondLap.startS,length+bends[0].startS);
  assert.equal(secondLap.distance,secondLap.startS-from);
  assert.equal(read(from,55,{finishS:length+5}),null);
  assert.equal(read(length,55).inCorner,false);
  assert.equal(read(length,55).startS,secondLap.startS);
  const across={...bends[0],startS:length-20,endS:length+20};
  const spanning=read(length+2,25,{bends:[across]});
  assert.equal(spanning.startS,across.startS);
  assert.equal(spanning.inCorner,true);
  assert.equal(read(length+145,30).inCorner,true);
  assert.equal(read(145,30,{finishS:144}),null);
  assert.equal(read(145,0),null);
  assert.equal(read(145,-9),null);
  assert.equal(read(145,45,{bends:[]}),null);
});

test('predicted braking distances follow the live physics across vehicles, speeds and wetness',()=>{
  for(const config of CARS)for(const wet of [0,.7,1])for(const speed of [36,56,85])for(const radius of [40,60,110]){
    const curve={startS:50,endS:150,turn:1,headingChange:1,peakCurvature:1/radius};
    const note=read(30,speed,{bends:[curve],config,wet});
    const p=new VehiclePhysics(config);
    p.u=speed;p.throttle=1;
    for(let i=0;i<1800&&p.u>note.targetKmh/3.6;i++)p.step(1/120,{brake:1},{curvature:0,slope:0,wet});
    assert.ok(p.u<=note.targetKmh/3.6);
    const predicted=note.brakeDistance-speed*.65;
    assert.ok(Math.abs(predicted-p.s)<=1+p.s*.06,config.id+' wet='+wet+' speed='+speed+' radius='+radius);
  }
});
