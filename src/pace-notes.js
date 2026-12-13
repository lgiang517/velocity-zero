import {clamp} from './physics.js';

const LINK_DISTANCE=130;

// Sample once at load time. Long, gentle sweeps can require steering well before
// the first roadside warning, especially on the original coast road.
export function buildPaceBends(track){
  const bends=[];
  let bend=null;
  function finish(){
    // The opening left sweeps just over five degrees. Keep it and discard
    // isolated curvature peaks at short joins.
    if(bend&&bend.endS-bend.startS>=18&&bend.headingChange>=.09)bends.push(bend);
    bend=null;
  }
  for(let i=0;i<track.samples.length-1;i++){
    const {s,curvature}=track.samples[i],k=Math.abs(curvature),turn=Math.sign(curvature);
    if(k<.0018){finish();continue;}
    // A long approach can tighten without changing direction. Keep its faster
    // entry separate from the slow apex (e.g. through the mountain tunnel).
    if(bend&&(turn!==bend.turn||(s-bend.startS>100&&bend.peakCurvature<.009&&k>=.009)))finish();
    if(!bend)bend={startS:s,endS:s,turn,peakCurvature:0,headingChange:0};
    bend.endS=track.samples[i+1].s;
    bend.peakCurvature=Math.max(bend.peakCurvature,k);
    bend.headingChange+=k*(bend.endS-s);
  }
  finish();
  return bends;
}

// Data only. Like the road signs, positive curvature points left on screen.
// Input positions are unwrapped metres, speed is forward m/s. Bends are sorted
// by station on one lap. This also accepts the existing curve-sign plan.
export function paceNote({bends,length,s,speed,wet=0,config,finishS=Infinity}){
  if(!bends?.length||length<=0||speed<=3||s>=finishS)return null;
  let lap=Math.floor(s/length)*length;
  // The last bend may continue beyond the lap line.
  if(bends.at(-1).endS-length>s-lap)lap-=length;
  let index=bends.findIndex(b=>lap+b.endS>s);
  if(index===-1){index=0;lap+=length;}
  const moisture=clamp(wet,0,1),grip=config.grip*(1-.31*moisture)*9.81;
  const brakeDecel=Math.min(config.brake*(1-.25*moisture),grip);
  const reaction=.65*speed;
  function deceleration(target){
    // Average the game's closed-throttle and aerodynamic drag over the stop.
    const mean=(speed+target)/2;
    return brakeDecel+1.69+.044*mean+config.drag*mean*mean/config.mass;
  }

  function describe(bend,offset){
    const startS=offset+bend.startS,endS=offset+bend.endS;
    if(startS>=finishS)return null;
    const distance=Math.max(0,startS-s),hairpin=bend.headingChange>=2.3;
    const severity=hairpin?'hairpin':bend.peakCurvature>=.0062?'sharp':'bend';
    // Leave steering margin below the keyboard's .78 g-factor and reserve
    // extra grip for long switchbacks, even with a broad apex.
    const radius=Math.min(1/bend.peakCurvature,hairpin?60:Infinity);
    const targetKmh=Math.floor(3.6*Math.min(config.maxSpeed,Math.sqrt(.60*grip*radius)));
    const target=targetKmh/3.6;
    const brakeDistance=Math.max(0,(speed*speed-target*target)/(2*deceleration(target)))+reaction;
    return {direction:bend.turn>0?'left':'right',distance,targetKmh,severity,startS,endS,
      inCorner:s>=startS,brake:speed>target+1&&distance<=brakeDistance,brakeDistance};
  }

  const note=describe(bends[index],lap);
  if(!note)return null;
  const following=(index+1)%bends.length;
  const nextLap=following===0?lap+length:lap;
  const next=describe(bends[following],nextLap);
  note.next=next&&(next.startS-note.endS<=LINK_DISTANCE||next.brake)?next:null;
  // If a tighter second bend requires slowing before the first one ends,
  // preserve the current arrow and work back from the next entry speed.
  if(note.next&&next.targetKmh<note.targetKmh){
    const between=next.distance-note.distance,target=next.targetKmh/3.6;
    const available=Math.max(0,between-reaction);
    const limit=Math.sqrt(target*target+2*deceleration(target)*available);
    note.targetKmh=Math.min(note.targetKmh,Math.floor(limit*3.6));
    note.brakeDistance=Math.max(note.brakeDistance,next.brakeDistance-between);
    note.brake=note.brake||next.brake;
  }
  // Keep the second cue visible as it takes over at the first bend's exit.
  if(note.distance>Math.max(LINK_DISTANCE,speed*3.5,note.brakeDistance+speed*1.25))return null;
  return note;
}
