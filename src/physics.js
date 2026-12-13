import {BARRIER,barrierLimit,lateralExtent} from './road-boundaries.js';
const GEAR_RATIOS=[3.3,2.35,1.72,1.31,1.06,.87];
const REVERSE_DELAY=.46;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth=v=>{const t=clamp(v,0,1);return t*t*(3-2*t);};
export const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

// Round off the traction limit over its last 8% on either side. The slope
// falls continuously from 1 to 0, leaving small throttle inputs unchanged.
function limitDrive(request,limit){
  const band=.08*limit;
  const overlap=Math.max(0,band-Math.abs(request-limit));
  return Math.min(request,limit)-overlap*overlap/(4*band);
}

export const CARS = [
  // Driving values below are game tuning, not manufacturer performance claims.
  {id:'db12',name:'ASTON MARTIN DB12',type:'GRAND TOURER / REAR-WHEEL DRIVE',description:'Sculpted grand touring. Original cockpit and four-wheel assembly.',mass:1788,hp:680,power:445000,drive:'RWD',grip:1.18,response:18,steer:.47,wheelbase:2.805,drag:.44,maxSpeed:90,brake:8.2,rearGrip:1.08,length:4.726,width:2.134,nativeCabin:true},
  {id:'gtc4lusso',name:'FERRARI GTC4LUSSO',type:'SHOOTING BRAKE / ALL-WHEEL DRIVE',description:'Four-seat GT silhouette. Exterior model with bonnet view.',mass:1920,hp:690,power:450000,drive:'AWD',grip:1.2,response:17,steer:.46,wheelbase:2.99,drag:.46,maxSpeed:91,brake:8.1,rearGrip:1.1,length:4.921,width:2.060,nativeCabin:false},
  {id:'f812',name:'FERRARI 812 COMPETIZIONE',type:'V12 SUPERCAR / REAR-WHEEL DRIVE',description:'Focused V12 performance. Wide stance and sculpted aero.',mass:1630,hp:830,power:510000,drive:'RWD',grip:1.22,response:19,steer:.46,wheelbase:2.721,drag:.43,maxSpeed:94,brake:8.5,rearGrip:1.08,length:4.710,width:2.155,nativeCabin:true},
];
export const MODES = [
  {id:'sprint',name:'SPRINT',desc:'One coast. One rival. First to the finish.',rivals:1,laps:1,traffic:0},
  {id:'duku',name:'DUKU FOUR',desc:'Four hairpins. Stay on the asphalt, carry speed and avoid hits. Ties go to the faster run.',rivals:0,laps:1,traffic:0},
  {id:'circuit',name:'CIRCUIT',desc:'Two laps around the island. Three rivals.',rivals:3,laps:2,traffic:0},
  {id:'touge',name:'TOUGE',desc:'A technical mountain duel. Every apex counts.',rivals:1,laps:1,traffic:0,start:.25,length:.33},
  {id:'midnight',name:'MIDNIGHT RUN',desc:'After dark. Thread your way through traffic.',rivals:2,laps:1,traffic:12},
  {id:'time',name:'TIME ATTACK',desc:'A clean road. Just you and the clock.',rivals:0,laps:1,traffic:0},
  {id:'drift',name:'DRIFT',desc:'Ninety seconds to make the mountain yours.',rivals:0,laps:1,traffic:0,start:.25,timer:90},
  {id:'pursuit',name:'PURSUIT',desc:'Keep moving. Outrun the patrol to the coast.',rivals:2,laps:1,traffic:14},
];

/** Dynamic single-track model in road coordinates. SI units; positive steering follows the positive road lateral axis. */
export class VehiclePhysics {
  constructor(config=CARS[0]) { this.config=config; this.reset(); }
  reset(s=0,d=0) { Object.assign(this,{s,d,u:0,v:0,yaw:0,r:0,steer:0,throttle:0,brake:0,roll:0,pitch:0,nitro:100,boost:false,boostSpent:false,tractionLoss:0,rpm:900,gear:0,temperature:55,brakeHeat:0,slip:0,grip:1,impact:0,score:0,combo:1,driftTime:0,distance:0,topSpeed:0,collisions:0,lastAccel:0,reverseHold:0,shifting:0,shiftEvent:false,medianSide:0}); }
  step(dt, input, road={curvature:0,slope:0,wet:0}, assists=true) {
    const c=this.config, oldU=this.u,oldD=this.d;
    // The driver brake pedal overrides engine torque even when W is still held.
    const driveThrottle=(input.brake||0)>0?0:(input.throttle||0);
    const backing=this.u<0;
    const reverseRequested=(input.brake||0)>.7&&!(input.throttle>0);
    const reverseDrive=backing&&reverseRequested&&this.reverseHold>REVERSE_DELAY;
    this.impact=Math.max(0,this.impact-dt*2.7);
    // More steering travel for parking, tapering to the normal lock at 9 m/s.
    const lock=backing?1+.22*(1-smooth((-this.u-4)/5)):1;
    const steerTarget=clamp(input.steer||0,-1,1)*c.steer/(1+Math.abs(this.u)/32)*lock;
    const rackRate=steerTarget*this.steer<0?c.response*1.8:c.response;
    this.steer=damp(this.steer,steerTarget,backing?1.4*rackRate:rackRate,dt);
    this.throttle=damp(this.throttle,driveThrottle,driveThrottle>0?7:24,dt);
    this.brake=damp(this.brake,input.brake||0,28,dt);
    const serviceBrake=reverseDrive?0:this.brake;
    this.temperature=clamp(this.temperature+(this.slip*17+serviceBrake*Math.abs(this.u)*.11-(this.temperature-60)*.025)*dt,20,125);
    this.brakeHeat=clamp(this.brakeHeat+(serviceBrake*Math.abs(this.u)*.018-this.brakeHeat*.2)*dt,0,1);
    const tireTemp=1-Math.abs(this.temperature-78)*.0016;
    const shoulderT=clamp((Math.abs(this.d)-((road.asphaltHalfWidth??8.4)-.3))/1.1,0,1);
    const shoulder=1-.18*shoulderT*shoulderT*(3-2*shoulderT);
    // The water film follows the same patches as the road shader. Blend
    // through entry and exit instead of switching tyre grip in one tick.
    const film=smooth((road.wet-.7)/.17)*smooth((this.u-48)/7);
    // Half of the maximum loss at the visible water boundary (0.84).
    const aquaplane=1-.30*film*smooth((Math.sin(this.s*.078)-.68)/.32);
    const mu=c.grip*(1-road.wet*.31)*tireTemp*shoulder*aquaplane;
    this.grip=mu;
    const brakeLock=!assists && this.brake>.85 && Math.abs(this.u)>18 ? .59:1;
    const mass=c.mass, g=9.81;
    const speed=Math.max(4,Math.abs(this.u));
    const transfer=clamp(-this.lastAccel*.018,-.14,.16);
    const frontLoad=mass*g*(.5+transfer)+this.u*this.u*.65;
    const rearLoad=mass*g*(.5-transfer)+this.u*this.u*.65;
    const a=c.wheelbase*.49,b=c.wheelbase*.51;
    // Tyre lateral velocity is measured in body coordinates. Reversing changes
    // the steering contribution sign; lateral/yaw damping still opposes slip.
    const travelDirection=this.u<0?-1:1;
    const frontSlip=travelDirection*this.steer-Math.atan2(this.v+a*this.r,speed);
    const rearSlip=-Math.atan2(this.v-b*this.r,speed);
    const handbrake=input.handbrake? .32:1;
    const powerSlip=c.drive==='RWD' ? 1-this.throttle*clamp(Math.abs(this.steer)*(assists?.45:2),0,assists?.04:.18):1;
    const frontLimit=frontLoad*mu*brakeLock*(1-serviceBrake*.16);
    const rearLimit=rearLoad*mu*c.rearGrip*handbrake*powerSlip*brakeLock;
    const frontForce=frontLimit*Math.tanh(frontSlip*75000/frontLimit);
    const rearForce=rearLimit*Math.tanh(rearSlip*78000/rearLimit);
    // Keep a kinematic contribution across the reverse range. Pure tyre
    // dynamics can sustain the old yaw through a full reversal of the rack.
    const dynamicWeight=smooth((Math.abs(this.u)-2)/(backing?12:8));
    const parkingRate=backing?20:12;
    const maxYaw=mu*g/speed;
    const wheelYaw=this.u*Math.tan(this.steer)/c.wheelbase;
    const kinematicR=backing?clamp(wheelYaw,-maxYaw,maxYaw):wheelYaw;
    const kinematicV=b*kinematicR;
    const dynamicV=this.v+((frontForce+rearForce)/mass-this.u*this.r)*dt;
    const dynamicR=this.r+(a*frontForce-b*rearForce)/(mass*c.wheelbase*c.wheelbase*.24)*dt;
    this.v=damp(this.v,kinematicV,parkingRate,dt)*(1-dynamicWeight)+dynamicV*dynamicWeight;
    this.r=damp(this.r,kinematicR,parkingRate,dt)*(1-dynamicWeight)+dynamicR*dynamicWeight;
    // ESC uses the actual front wheels and local tyre state, never road heading or a target lane.
    if(assists&&!input.handbrake){
      const understeer=Math.max(0,mass/c.wheelbase*(b/75000-a/78000));
      const requestedYaw=clamp(this.u*Math.tan(this.steer)/(c.wheelbase+understeer*this.u*this.u),-maxYaw,maxYaw);
      // Remove extra rear rotation; do not manufacture yaw before the tyres respond.
      if(Math.abs(this.r)>Math.abs(requestedYaw)||this.r*requestedYaw<0){
        this.r=damp(this.r,requestedYaw,10,dt);
      }
      // The rear axle should follow the front without accumulating an unrecoverable side slide.
      const slipEnvelope=Math.max(.25,Math.abs(this.u)*.04);
      const balancedV=clamp(b*this.r-mass*a/c.wheelbase*this.u*this.u*this.r/78000,-slipEnvelope,slipEnvelope);
      const slipError=this.v-balancedV;
      const stability=clamp((Math.abs(slipError)-Math.max(.4,Math.abs(this.u)*.025))/Math.max(1,Math.abs(this.u)*.05),0,1);
      this.v=damp(this.v,balancedV,7*stability*dynamicWeight,dt);
    }
    let engine=Math.min(c.power/Math.max(14,Math.abs(this.u))/mass, c.drive==='AWD'?9.8:10.6)*(driveThrottle>0?this.throttle:0);
    if(this.u>c.maxSpeed)engine*=clamp(1-(this.u-c.maxSpeed)/6,0,1);
    this.shifting=Math.max(0,this.shifting-dt);
    if(this.shifting>0)engine*=.4;
    // A fourth-power grip envelope allows power through moderate turns and
    // reserves traction for steering close to saturation. Only the driven
    // axles put torque down, so AWD retains front drive with the rear locked.
    const capacity=(frontLoad+rearLoad)*mu;
    const cornering=Math.min(.98,(Math.abs(frontForce)+Math.abs(rearForce))/capacity);
    const driven=c.drive==='AWD'?(1+handbrake)*.5:.96*handbrake;
    const limit=capacity/mass*driven*Math.pow(1-cornering**4,.25);
    let drive=limitDrive(engine,limit);
    // Filter short transients such as gear changes out of the grip cue.
    const loss=engine>0?1-drive/engine:0;
    this.tractionLoss=damp(this.tractionLoss,loss,loss>this.tractionLoss?14:5,dt);
    // A held button cannot spend each tiny refill after the tank runs dry.
    // Meter charge by the extra acceleration that reaches the road.
    if(!input.nitro)this.boostSpent=false;
    else if(this.nitro===0)this.boostSpent=true;
    // A shift's brief torque cut alone must not trigger a burst on wet tyres.
    const canBoost=!this.shifting||this.boost;
    this.boost=false;
    if(canBoost&&input.nitro&&!this.boostSpent&&!input.handbrake&&driveThrottle>0&&this.u>8&&this.throttle>.4){
      const boosted=limitDrive(engine+6.3,limit);
      const used=Math.min((boosted-drive)/6.3,this.nitro/(25*dt));
      this.boost=used>0;
      drive+=used*6.3;
      this.nitro-=used*25*dt;
      if(this.nitro<1e-6){this.nitro=0;this.boostSpent=true;}
    }
    if(!this.boost)this.nitro=Math.min(100,this.nitro+(Math.abs(this.u)>40?1.6:.18)*dt);
    const direction=this.u>=0?1:-1;
    // Sport-gear overrun: compression drag starts at lift-off, then builds as the throttle closes.
    // Resistance depends only on local speed and throttle; slope still acts independently.
    const engineBraking=(driveThrottle>0||reverseDrive?0:1-.15*this.throttle)*(1.5+Math.abs(this.u)*.044)*clamp(Math.abs(this.u)/2,0,1);
    // Stronger overrun in the short reverse gear. Only lift-off after
    // deliberate selection gets this drag, never uncommanded rollback.
    const reverseDrag=this.reverseHold>REVERSE_DELAY&&!input.brake&&!input.throttle?2.2*clamp(-this.u/.38,0,1):0;
    const drag=(.19+c.drag*this.u*this.u/mass+engineBraking+reverseDrag)*direction;
    let braking=serviceBrake*Math.min(c.brake*(1-road.wet*.25),mu*g*(assists?1:brakeLock));
    if(input.handbrake)braking+=3.3;
    let acc=drive-drag-braking*direction-road.slope*g;
    // S selects reverse only after the initial stop-and-hold. Once engaged,
    // retain it while coasting backwards so another S press does not brake first.
    // Rest, forward throttle, and uncommanded rollback must not retain that intent.
    if((this.u===0||reverseDrive)&&this.throttle<.05&&reverseRequested){
      if(this.brake>.7)this.reverseHold+=dt;
      if(this.reverseHold>REVERSE_DELAY)acc=-3.6-drag;
    }else if(this.u>=-.18 || input.throttle>0 || this.reverseHold<=REVERSE_DELAY)this.reverseHold=0;
    this.u+=acc*dt;
    if(oldU>=0&&this.u<0&&this.reverseHold<=REVERSE_DELAY)this.u=0;
    // Settle a release or uncommanded rollback before counting a fresh hold.
    if(backing&&!reverseDrive&&!driveThrottle&&this.u>-.15){this.u=0;this.reverseHold=0;}
    this.u=clamp(this.u,-9,c.maxSpeed+18);
    if(Math.abs(this.u)<.18&&this.throttle<.02&&this.brake<.1){this.u=0;this.reverseHold=0;}
    this.lastAccel=damp(this.lastAccel,(this.u-oldU)/dt,8,dt);
    const along=this.u*Math.cos(this.yaw)-this.v*Math.sin(this.yaw);
    const lateral=this.u*Math.sin(this.yaw)+this.v*Math.cos(this.yaw);
    const advance=along/Math.max(.65,1-road.curvature*this.d)*dt;
    this.s+=advance;this.distance+=Math.max(0,advance);
    this.d+=lateral*dt;
    // Relative yaw is measured in the sampled road frame. Integrating the
    // smoothed curvature across a join used to rotate even a coasting car.
    const turn=road.track?.headingAt
      ? road.track.headingAt(this.s)-(road.heading??road.track.headingAt(this.s-advance))
      : road.curvature*advance;
    // With stability enabled only, damp tiny release errors on a true
    // straight. No lateral target, curve preview, or input override.
    if(assists&&road.track&&Math.abs(turn)<1e-9&&Math.abs(road.curvature)<1e-7&&
       this.u>28&&!input.steer&&!input.handbrake&&!input.brake&&!this.impact&&
       Math.abs(this.steer)<.0006&&Math.abs(this.v)<.24&&Math.abs(this.r)<.04){
      const settle=smooth((this.u-28)/12)*smooth((.016-Math.abs(this.yaw))/.008);
      this.r=damp(this.r,-this.yaw*4,16*settle,dt);
    }
    this.yaw+=this.r*dt-turn;
    this.yaw=Math.atan2(Math.sin(this.yaw),Math.cos(this.yaw));
    this.slip=Math.abs(Math.atan2(this.v,Math.max(3,Math.abs(this.u))));
    this.roll=damp(this.roll,clamp(-((frontForce+rearForce)/mass*dynamicWeight+this.u*this.r*(1-dynamicWeight))*.010,-.09,.09),8,dt);
    this.pitch=damp(this.pitch,clamp(this.lastAccel*.004,-.045,.035),5,dt);
    this.resolveBarrier(road.curvature,dt,road.barrierOffset??BARRIER.offset);
    this.resolveMedian(road.medianHalfWidth||0,road.curvature,dt,Math.sign(oldD)||-1);
    this.topSpeed=Math.max(this.topSpeed,this.u*3.6);
    const shaftRpm=Math.abs(this.u)/(.375*2*Math.PI)*60*3.75;
    let gear=this.u<-.5?-1:this.u<1?0:clamp(this.gear,1,6);
    if(gear>0){
      if(this.gear<=0){
        while(gear<6&&shaftRpm*GEAR_RATIOS[gear-1]>7000)gear++;
      }else if(this.shifting===0){
        if(gear<6&&shaftRpm*GEAR_RATIOS[gear-1]>7000)gear++;
        else if(gear>1&&shaftRpm*GEAR_RATIOS[gear-1]<2800)gear--;
      }
    }
    this.shiftEvent=gear>this.gear&&this.gear>0;
    if(gear!==this.gear&&this.gear>0&&gear>0)this.shifting=.13;
    this.gear=gear;
    const clutchRpm=900+this.throttle*1500;
    const wheelRpm=gear===0?0:shaftRpm*GEAR_RATIOS[Math.max(0,gear-1)];
    this.rpm=damp(this.rpm,clamp(Math.max(clutchRpm,wheelRpm),900,8000),12,dt);
    if(this.slip>.09&&this.u>12){this.driftTime+=dt;this.score+=this.slip*this.u*dt*10*this.combo;this.combo=Math.min(5,1+Math.floor(this.driftTime/2));this.nitro=clamp(this.nitro+dt*4.5,0,100);}else{this.driftTime=Math.max(0,this.driftTime-dt*2);if(this.driftTime===0)this.combo=1;}
  }
  resolveBarrier(curvature=0,dt=1/120,offset=BARRIER.offset){
    const limit=barrierLimit(this.config,this.yaw,curvature,offset);
    if(Math.abs(this.d)<=limit)return false;
    const side=Math.sign(this.d),cos=Math.cos(this.yaw),sin=Math.sin(this.yaw);
    let along=this.u*cos-this.v*sin;
    const outward=side*(this.u*sin+this.v*cos);
    if(outward>.6){this.collide(Math.min(1,outward/16));along*=1-Math.min(.35,outward*.012);}
    // Resolve the normal velocity in road space, including the heading contribution.
    // Simply reversing body-space v lets a yawed car drive straight through the rail.
    // A rear corner may still touch while the driver is already steering away.
    // Preserve inward velocity and yaw; only stop motion pushing farther into the rail.
    const lateral=side*(outward>0?-outward*.025:outward);
    const roadRate=curvature*along;
    if(outward>0 && side*this.yaw>0)this.yaw=damp(this.yaw,0,9,dt);
    // Unwinding a rear-corner contact reduces the footprint even though yaw
    // turns towards the rail. Constrain only rotation that grows that footprint;
    // otherwise a valid correction is cancelled during every contact pass.
    const relativeRate=this.r-roadRate;
    const growsFootprint=lateralExtent(this.config,this.yaw+relativeRate*dt,curvature)>lateralExtent(this.config,this.yaw,curvature)+1e-10;
    if(side*relativeRate>0&&growsFootprint)this.r=roadRate;
    this.u=along*Math.cos(this.yaw)+lateral*Math.sin(this.yaw);
    this.v=-along*Math.sin(this.yaw)+lateral*Math.cos(this.yaw);
    this.d=side*Math.min(limit,barrierLimit(this.config,this.yaw,curvature,offset));
    return true;
  }
  resolveMedian(halfWidth=0,curvature=0,dt=1/120,entrySide=0){
    if(halfWidth<=0){this.medianSide=0;return false;}
    const side=this.medianSide||entrySide||Math.sign(this.d)||-1;this.medianSide=side;
    const clearance=halfWidth+.09+lateralExtent(this.config,this.yaw,curvature);
    if(side*this.d>=clearance)return false;
    const cos=Math.cos(this.yaw),sin=Math.sin(this.yaw);
    let along=this.u*cos-this.v*sin,lateral=this.u*sin+this.v*cos;
    const toward=-side*lateral;
    if(toward>.6){this.collide(Math.min(1,toward/16));along*=1-Math.min(.35,toward*.012);}
    if(toward>0)lateral=side*toward*.025;
    if(toward>0&&side*this.yaw<0)this.yaw=damp(this.yaw,0,9,dt);
    if(side*(this.r-curvature*along)<0)this.r=curvature*along;
    this.u=along*Math.cos(this.yaw)+lateral*Math.sin(this.yaw);
    this.v=-along*Math.sin(this.yaw)+lateral*Math.cos(this.yaw);
    this.d=side*(halfWidth+.09+lateralExtent(this.config,this.yaw,curvature));return true;
  }
  collide(strength=.4){if(this.impact<.1){this.collisions++;this.impact=clamp(.15+strength,0,1);this.u*=1-clamp(strength*.4,.04,.45);this.combo=1;this.score=Math.max(0,this.score-80);}}
}

export class DriverAI {
  constructor(car, personality='precision',seed=1){this.car=car;this.personality=personality;this.seed=seed;this.lane=(seed%2? -1:1)*2.8;this.error=0;}
  controls(track,player,others,time){
    const p=this.car;const look=clamp(p.u*1.05+12,16,90);
    let curvature=0;
    for(let i=0;i<5;i++){const k=track.sample(p.s+look*i*.55).curvature;if(Math.abs(k)>Math.abs(curvature))curvature=k;}
    const aggressive=this.personality==='risk'||this.personality==='aggressor';
    let targetSpeed=Math.min(p.config.maxSpeed*.84,Math.sqrt(8.2/Math.max(.0014,Math.abs(curvature))));
    if(aggressive)targetSpeed*=1.065;
    if(this.personality==='drifter')targetSpeed*=.96;
    let targetLane=this.lane;
    const gap=player.s-p.s;
    if(gap>0&&gap<38)targetLane=player.d+(player.d>0?-3.6:3.6);
    if(this.personality==='aggressor'&&gap<0&&gap>-28)targetLane=clamp(player.d,-4,4);
    for(const other of others){if(other===p)continue;const distance=other.s-p.s;if(distance>0&&distance<28&&Math.abs(other.d-targetLane)<2.2){targetLane=other.d>0?-3.7:3.7;if(distance<10)targetSpeed=Math.min(targetSpeed,Math.max(12,other.u-3));}}
    const road=track.sample(p.s),ahead=track.sample(p.s+look);
    // Begin lane changes only in space already available, but move inward early
    // when the exit narrows. The three 3.75 m lanes have real metre centres.
    const widthMix=Math.min(road.widthMix||0,ahead.widthMix||0),side=p.medianSide||Math.sign(p.d)||Math.sign(this.lane)||-1;
    const laneMax=5.6+(11.225-5.6)*widthMix;
    if(widthMix>0){
      const base=Math.abs(this.lane),centres=[3.725,7.475,11.225].map(d=>side*(base+(d-base)*widthMix));
      const preferred=base>4.5?2:Math.abs(this.seed)%3;targetLane=centres[preferred];
      const lead=others.filter(other=>other!==p&&other.s>p.s&&other.s-p.s<38&&Math.abs(other.d-targetLane)<2.5).sort((a,b)=>a.s-b.s)[0];
      if(lead){
        const clear=centres.filter(lane=>Math.abs(lane-lead.d)>2.6&&others.every(other=>other===p||Math.abs(other.s-p.s)>18||Math.abs(other.d-lane)>2.6));
        if(clear.length)targetLane=clear.sort((a,b)=>Math.abs(a-p.d)-Math.abs(b-p.d))[0];
        else targetSpeed=Math.min(targetSpeed,Math.max(8,lead.u-2));
      }
    }
    this.error=aggressive?Math.sin(time*.63+this.seed*7)*.4:Math.sin(time*.2+this.seed)*.09;
    targetLane=clamp(targetLane+this.error,-laneMax,laneMax);
    const median=Math.max(road.medianHalfWidth||0,ahead.medianHalfWidth||0);
    if(median>0)targetLane=side*clamp(side*targetLane,median+1.9,laneMax);
    this.targetLane=targetLane;
    const desiredYaw=clamp((targetLane-p.d)/Math.max(12,look),-.20,.20);
    const localK=track.sample(p.s+look*.36).curvature;
    const wheelAngle=Math.atan(p.config.wheelbase*localK)+(desiredYaw-p.yaw)*.95-p.r*.06;
    return {steer:clamp(wheelAngle/(p.config.steer/(1+p.u/32)),-1,1),throttle:clamp((targetSpeed-p.u)*.3,0,1),brake:clamp((p.u-targetSpeed)*.19,0,.9),handbrake:this.personality==='drifter'&&Math.abs(curvature)>.018&&p.u>27,nitro:aggressive&&Math.abs(curvature)<.002&&gap>12};
  }
}

