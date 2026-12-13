import * as THREE from 'three';
import {clamp,damp} from './physics.js';
const UP=new THREE.Vector3(0,1,0);
const angleDifference=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
// Envelope includes the longest variant, mirrors and physical plates.
const ORBIT_FRAME=[];
for(const x of[-1.16,1.16])for(const y of[.05,1.50])for(const z of[-2.55,2.55])ORBIT_FRAME.push(new THREE.Vector3(x,y,z));
const ORBIT_TARGET_HEIGHT=.775;
const HOME={yaw:0,pitch:.202,distance:6.95};
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};

function fittedOrbitDistance(car,direction,fov,aspect,requested){
 const right=new THREE.Vector3().crossVectors(UP,direction).normalize();
 const up=new THREE.Vector3().crossVectors(direction,right).normalize();
 const vertical=Math.tan(THREE.MathUtils.degToRad(fov*.5))*.91,horizontal=vertical*aspect;
 const origin=car.root.position.clone().add(new THREE.Vector3(0,ORBIT_TARGET_HEIGHT,0));
 car.root.updateMatrixWorld(true);
 let distance=requested;
 for(const corner of ORBIT_FRAME){
  const p=corner.clone().applyMatrix4(car.root.matrixWorld).sub(origin),depth=p.dot(direction);
  distance=Math.max(distance,depth+Math.abs(p.dot(right))/horizontal,depth+Math.abs(p.dot(up))/vertical);
 }
 return distance;
}

/** Two camera rigs. The cockpit is rigidly attached; orbit follows an interpolated car pose. */
export class DrivingCamera {
 constructor(camera){this.camera=camera;this.orbit={...HOME};this.initialized=false;this.lastMode=-1;this.heading=0;this.height=0;
  this.speedLift=0;this.boost=0;this.lean=0;this.menuTime=0;
  this.handheld=globalThis.matchMedia?.('(pointer:coarse)');
  this.reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
 }
 reset(){this.initialized=false;}
 resetOrbit(){Object.assign(this.orbit,HOME);this.reset();}
 drag(dx,dy){this.orbit.yaw-=dx*.006;this.orbit.pitch=clamp(this.orbit.pitch+dy*.004,.12,1.15);}
 zoom(delta){this.orbit.distance=clamp(this.orbit.distance+delta*.008,3.4,17);}
 update(dt,car,player,road,mode,view,groundHeight){
  const camera=this.camera,pos=car.root.position,heading=road.heading+player.yaw;
  // A replay seek or respawn must not spend a frame below the new road.
  const jumped=Math.abs(player.s-this.lastStation)>Math.max(10,dt*180);
  const reset=jumped||!this.initialized||this.lastMode!==view||this.inMenu!==(mode==='menu');
  this.lastStation=player.s;
  this.inMenu=mode==='menu';
  const fixed=this.reduced?.matches;
  const compact=this.handheld?.matches&&globalThis.innerHeight<=540&&camera.aspect>1;
  const shortPhone=camera.aspect<.8&&globalThis.innerHeight<680;
  const speed=Math.max(0,player.u||0),boosting=!!player.boost;
  const chase=view===0&&!this.inMenu;
  const follow=chase?(1-smooth(.04,.68,Math.abs(angleDifference(this.orbit.yaw,0))))*
   smooth(4.5,6.8,this.orbit.distance)*(1-smooth(.24,.52,this.orbit.pitch)):0;
  // Lens reacts to sustained speed and the actual boost state, never raw button input.
  const lift=fixed||!chase?0:smooth(6,76,speed);
  this.speedLift=reset||fixed?lift:damp(this.speedLift,lift,4,dt);
  this.boost=fixed||!chase?0:damp(reset?0:this.boost,boosting?1:0,boosting?7:4,dt);
  const lean=clamp((player.r||0)*speed,-10,10)*.0022;
  this.lean=reset||fixed?0:damp(this.lean,lean,5,dt);
  let offsetX=0,offsetY=0;
  const eye=new THREE.Vector3(),aim=new THREE.Vector3();let fov=camera.aspect<.8?70:58;
  car.body.visible=true;car.setInterior(view===1&&mode!=='menu');
  if(mode==='menu'){
   // A low, long-lens three-quarter shot. Offset the film plane so the
   // car keeps its proportions while leaving room for the title and controls.
   this.menuTime+=dt;
   const aspect=camera.aspect,portrait=aspect<.88;
   const phase=fixed?0:Math.sin(this.menuTime*.12);
   const angle=.64+phase*.069;
   fov=portrait?53:38;
   const distance=(portrait?5.15/aspect:compact?Math.max(8.15,15/aspect):Math.max(7.45,11/aspect))+phase*.16;
   const height=portrait?distance*.235:1.69;
   eye.copy(pos).addScaledVector(road.right,Math.sin(angle)*distance)
    .addScaledVector(road.tan,-Math.cos(angle)*distance);
   eye.y=pos.y+height;
   aim.copy(pos).addScaledVector(road.tan,-.32);aim.y+=.79;
   offsetX=portrait?0:compact?(globalThis.innerWidth<=670?.175:.134):-.13*smooth(.9,1.55,aspect);
   offsetY=portrait?(shortPhone?.103:.063):compact?.014:-.053;
  }else if(view===1){
   // Transform both eye and gaze through the same chassis frame, including road grade.
   car.root.updateMatrixWorld(true);
   const driverEye=car.driverEye||[.35,1.03,-.40],frame=car.driverCameraFrame||car.root;
   eye.fromArray(driverEye).applyMatrix4(frame.matrixWorld);
   aim.set(driverEye[0],driverEye[1],driverEye[2]+32).applyMatrix4(frame.matrixWorld);fov=camera.aspect<.8?82:67;
  }else{
   fov+=follow*((camera.aspect<.8?3:6)*this.speedLift+this.boost*5);
   this.heading=reset?heading:this.heading+angleDifference(heading,this.heading)*(1-Math.exp(-7*dt));
   const azimuth=this.heading+Math.PI+this.orbit.yaw;
   // Maintain sight of the far edge of the tarmac on crests and descents.
   const pitch=this.orbit.pitch-follow*(clamp(road.slope||0,-.16,.16)*.82+.022*this.speedLift);
   const direction=new THREE.Vector3(Math.sin(azimuth)*Math.cos(pitch),Math.sin(pitch),Math.cos(azimuth)*Math.cos(pitch));
   const r=fittedOrbitDistance(car,direction,fov,camera.aspect,this.orbit.distance);
   aim.copy(pos).add(new THREE.Vector3(0,ORBIT_TARGET_HEIGHT,0));
   eye.copy(aim).addScaledVector(direction,r);
   const minY=groundHeight(eye.x,eye.z)+.70;
   // Smooth the height relative to the road. Smoothing absolute world Y lags
   // behind a fast climb and points the lens into the underside of a crest.
   const clearance=Math.max(eye.y,minY)-aim.y;
   this.height=reset?clearance:damp(this.height,clearance,14,dt);
   eye.y=Math.max(aim.y+this.height,minY);
   offsetY=-follow*(compact?.058:shortPhone?-.023:camera.aspect<.8?.024:.137);
   // Rotating or zooming in smoothly restores centered inspection framing.
  }
  // Do not interpolate world-space position again: that introduces acceleration lag/jitter.
  camera.position.copy(eye);camera.up.copy(UP);camera.lookAt(aim);
  if(follow)camera.rotateZ(this.lean*follow);
  camera.fov=fov;
  if(offsetX||offsetY)camera.setViewOffset(camera.aspect,1,offsetX*camera.aspect,offsetY,camera.aspect,1);
  else if(camera.view?.enabled)camera.clearViewOffset();
  else camera.updateProjectionMatrix();
  this.initialized=true;this.lastMode=view;
 }
}

export function renderPose(current,previous,alpha){
 if(!previous)return current;
 const pose={...current},t=clamp(alpha,0,1);
 for(const key of['s','d','u','v','steer','roll','pitch'])pose[key]=previous[key]+(current[key]-previous[key])*t;
 pose.yaw=previous.yaw+angleDifference(current.yaw,previous.yaw)*t;
 return pose;
}
export const snapshotPose=p=>Object.fromEntries(['s','d','u','v','steer','roll','pitch','yaw'].map(k=>[k,p[k]]));
