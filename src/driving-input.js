import {clamp} from './physics.js';
const smooth=v=>{const t=clamp(v,0,1);return t*t*(3-2*t);};
/** Digital keys turn the steering rack; road position and preview never affect controls. */
export class DrivingInput{
 constructor(){this.reset();}
 reset(){this.steer=0;this.lastDirection=0;this.neutralTime=Infinity;this.holdTime=0;this.reversal=0;}
 sample(input,speed,dt,config,vehicle){
  const target=clamp(input.steer||0,-1,1),velocity=Math.abs(speed);
  // The physical rack retains inertia. Stop requesting the old direction
  // as soon as the player releases the key or asks for opposite lock.
  if(target===0){this.steer=0;this.neutralTime+=dt;return {...input,steer:0};}
  const opposite=target*this.lastDirection<0;
  if(opposite||this.neutralTime>0){
   // Reserve extra lock for a sustained turn followed by a prompt correction.
   // Taps and parking manoeuvres use the ordinary progressive rate.
   const sustained=smooth((this.holdTime-.18)/.24),recent=smooth((.6-this.neutralTime)/.2);
   this.reversal=opposite?sustained*recent*smooth((velocity-9)/6):0;
   this.steer=0;this.holdTime=0;
  }
  this.holdTime+=dt;this.lastDirection=Math.sign(target);this.neutralTime=0;
  const gain=this.reversal*smooth((.65-this.holdTime)/.16);
  // The city-speed tap boost fades as lock builds and by 90 km/h.
  const tapRate=8+2*(1-smooth((velocity-12)/13))*(1-smooth(Math.abs(this.steer)/.65));
  const rate=16*gain+(1-gain)*tapRate/(1+velocity/160);
  this.steer+=clamp(target-this.steer,-rate*dt,rate*dt);
  const shaped=this.steer*(.85+.15*Math.abs(this.steer));
  const available=config.steer/(1+velocity/32);
  // Match tyre capacity, including steady-state understeer, without a speed switch.
  const mu=vehicle?.grip||config.grip;
  const recovery=input.handbrake?1:gain;
  const accel=clamp(mu*9.81*(.78+.3*recovery),4,8.5+3.5*recovery);
  const a=config.wheelbase*.49,b=config.wheelbase*.51;
  const understeer=Math.max(0,config.mass/config.wheelbase*(b/75000-a/78000));
  const corner=Math.atan(config.wheelbase*accel/(velocity*velocity+1))+understeer*accel;
  let limit=1+(Math.min(1,corner/available)-1)*smooth((velocity-5)/10);
  // A sliding car needs enough opposite lock; this only widens the player's requested range.
  if(target*this.steer>0 && target*(vehicle?.r||0)*(speed<0?-1:1)<0){
   const slip=Math.abs(Math.atan2(vehicle?.v||0,Math.max(4,velocity)));
   limit=Math.min(1,limit+slip/available);
  }
  return {...input,steer:shaped*(input.handbrake?Math.min(1,limit*1.7):limit)};
 }
}


