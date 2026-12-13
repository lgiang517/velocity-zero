// Positions stay unwrapped, including the second lap. Select the same window
// for route preview, placement, scoring, navigation and the finish trigger.
export function raceRoute(track,mode,bends){
 if(mode.id==='duku'){
  const pass=track.section('duku');
  const gates=bends.filter(b=>b.startS>=pass.startS&&b.endS<=pass.endS&&b.headingChange>2.3);
  return {startS:gates[0].startS-185,finishS:gates.at(-1).endS+135,gates};
 }
 const original=track.legacyLength||track.length;
 const startS=mode.start?original*mode.start:45;
 const finishS=startS+(mode.length?original*mode.length:track.length*mode.laps)-40;
 return {startS,finishS,gates:bends};
}

// On the pass every clean hairpin counts, then use elapsed time to break ties.
export function betterRun(run,previous){
 return !previous||run.clean>previous.clean||(run.clean===previous.clean&&run.time<previous.time);
}

export function loadPassRecord(value){
 try{
  const r=JSON.parse(value);
  if(Number.isInteger(r?.clean)&&r.clean>=0&&r.clean<=4&&Number.isFinite(r.time)&&r.time>0)return r;
 }catch{}
 return null;
}

// Interpolate within the same fixed tick. Comparing parked cars' final
// positions would turn a later crossing with a larger overshoot into a win.
export function crossingTime(from,to,line,time,dt){
 if(to<line)return Infinity;
 const overshoot=to>from?Math.min(1,(to-line)/(to-from)):0;
 return time-overshoot*dt;
}
export function racePosition(rivals,s,crossedAt=Infinity){
 return 1+rivals.filter(o=>o.finished?o.crossedAt<crossedAt:o.p.s>s).length;
}
