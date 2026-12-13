import {clamp} from './physics.js';

const DT=1/120;
// Even at 112 m/s with the physics model's largest road-coordinate correction
// (1/.65), a tick advances less than 1.5 m.
const MAX_STEP=1.6;

/** One attempt per complete bend, tracked in absolute race metres. */
export class CornerChallenge {
  constructor(bends,length){
    this.bends=bends;
    this.length=length;
    this.reset(0);
  }

  reset(startS){
    this.clean=this.streak=this.bestStreak=this.attempts=0;
    this.lastFailure=null;
    this.s=startS;
    this.impact=this.collisions=0;
    this.#seek(startS);
  }

  // Only select a bend whose entrance is still ahead. Driving backwards never
  // moves this cursor, even after a failed attempt.
  #seek(from){
    if(!this.bends.length||this.length<=0){this.bend=null;return;}
    let lap=Math.floor(from/this.length)*this.length;
    let next=this.bends.find(b=>lap+b.startS>=from);
    if(!next){lap+=this.length;next=this.bends[0];}
    const {startS,endS,peakCurvature}=next;
    const minPace=clamp(Math.sqrt(3.6/Math.abs(peakCurvature)),9,18);
    this.bend={startS:lap+startS,endS:lap+endS,maxTime:(endS-startS)/minPace,elapsed:0,failure:null};
  }

  invalidate(reason="RESET"){
    this.streak=0;
    if(this.bend&&this.s>=this.bend.startS)this.bend.failure??=reason;
  }

  step({s,speed,d,asphaltHalfWidth=8.4,impact=0,collisions=0,finishS=Infinity}){
    if(!this.bend)return null;
    const previous=this.s,advance=s-previous;
    // Impact decays for several ticks. Only a fresh hit can spoil a new bend.
    const hit=collisions>this.collisions||(impact>.1&&impact>this.impact);
    const foul=hit?'CONTACT':Math.abs(d)>asphaltHalfWidth-.3?'OFF ROAD':advance<0||speed<0?'REVERSE':null;
    if(foul||advance>MAX_STEP)this.invalidate(foul||'RESET');
    this.s=s;this.impact=impact;this.collisions=collisions;
    if(advance>MAX_STEP){
      if(s>this.bend.startS)this.#seek(s);
      return null;
    }

    let reward=null;
    // Two adjoining bends can share a physics tick. Charge each only for
    // its fraction of the tick, requiring both forward speed and road progress.
    while(s>=this.bend.startS&&this.bend.endS<=finishS){
      const bend=this.bend;
      if(foul||advance<=0||speed<6)this.invalidate(foul||'TOO SLOW');
      else {
        const distance=Math.min(s,bend.endS)-Math.max(previous,bend.startS);
        bend.elapsed+=distance*Math.max(DT/advance,1/speed);
      }
      if(s<bend.endS)break;
      this.attempts++;
      this.lastFailure=bend.failure||(bend.elapsed>bend.maxTime+1e-9?'TOO SLOW':null);
      if(this.lastFailure)this.streak=0;
      else {
        this.clean++;
        this.streak++;
        this.bestStreak=Math.max(this.bestStreak,this.streak);
        reward={streak:this.streak,bonus:Math.min(12,4+2*this.streak)};
      }
      this.#seek(bend.endS);
    }
    return reward;
  }
}
