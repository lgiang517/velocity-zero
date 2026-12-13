import {createVehicleGrounding} from './vehicle-grounding.js';
import {paintOptions,resolvePaint,restorePaintSelections} from './vehicle-paints.js';
import {captureVehiclePoses,resolveVehicleContacts,vehicleOverlap} from './vehicle-contacts.js';
import {renderPose,snapshotPose} from './driving-camera.js';
import {loadEnvironmentAssets} from './environment-assets.js';
import {t,initLanguage,getLanguage,changeLanguage} from './i18n.js';
import './style.css';
import './racing.css';
import {buildPaceBends} from './pace-notes.js';
import {CornerChallenge} from './corner-challenge.js';
import {createCourseMarkers} from './course-markers.js';
import {drawGuidance} from './driving-hud.js';
import {raceRoute,betterRun,loadPassRecord,racePosition,crossingTime} from './race-route.js';
import * as THREE from 'three';
import {CoastTrack} from './track.js';
import {VehiclePhysics,DriverAI,CARS,MODES,clamp} from './physics.js';
import {createCar,loadCarModels,loadCarModel,raceCarConfig} from './car.js';
import {DrivingInput} from './driving-input.js';
import {observeViewport} from './viewport.js';
import {InputState,bindTouchButtons,bindOrbitPointer,bindTouchAction} from './touch-input.js';
import {GameWorld} from './world.js';
import {DriveAudio} from './audio.js';

const $=id=>document.getElementById(id),show=(id,visible)=>$(id).classList.toggle('hidden',!visible);
const fmt=seconds=>{const n=Math.max(0,Math.round(seconds*1000)/1000);return `${String(Math.floor(n/60)).padStart(2,'0')}:${(n%60).toFixed(3).padStart(6,'0')}`;};
let bends,challenge,markers,pace=null;
let world,track,player,car,state='menu',pausedState='race',config=CARS[0],raceMode=MODES[0],cameraMode=0,paint=paintOptions(CARS[0].id)[0].color;
let opponents=[],traffic=[],raceTime=0,countdown=3.7,lastCount=4,startS=45,finishS=0,score=0,nearMisses=0,collisionCooldown=0,noticeTime=0,assist=true,bust=0,sessionBest=null;
const inputState=new InputState(),audio=new DriveAudio(),drivingInput=new DrivingInput();let accumulator=0,lastFrame=0,frames=0,frameTime=0,fps=60;
const rpmBars=Array.from({length:24},()=>{const el=document.createElement('i');$('rpm-bars').append(el);return el;});
let previousPose=null,touchBindings=null,cancelOrbit=()=>{};
function clearDrivingControls(){inputState.clear();touchBindings?.clear();cancelOrbit();drivingInput.reset();}
function drivingActive(){return state==='race'||state==='countdown';}
function resetPlayer(){if(state!=='race')return;challenge.invalidate();clearDrivingControls();previousPose=null;player.steer=0;player.d=-2.6;player.yaw=0;player.v=0;player.r=0;player.u=Math.min(player.u,12);raceTime+=3;notice(t('BACK ON THE ROAD  +3 SEC'));world.initializedCamera=false;}
let storage={};try{storage=JSON.parse(localStorage.getItem('velocity-zero-settings')||'{}');}catch{}
const paintSelections=restorePaintSelections(storage);
let preferredCar=CARS.find(c=>c.id===storage.car)||CARS[0];
function saveSettings(){try{localStorage.setItem('velocity-zero-settings',JSON.stringify({car:preferredCar.id,paint:paintSelections[preferredCar.id],paints:paintSelections,camera:cameraMode,cameraVersion:2,weather:$('weather').value,assists:$('assists').value,guidance:$('guidance').value,quality:$('quality').value,volume:$('volume').value,music:$('music').value,musicTrack:audio.musicTrack}));}catch{}}
let loadingCar=null,carLoadSequence=0,garageMessage='';
function cameraLabel(){return cameraMode===0?'ORBIT CAM':car?.cameraKind==='bonnet'?'BONNET CAM':'DRIVER CAM';}
function refreshCameraLabels(){
 $('camera-label').textContent=t(cameraLabel());
 $('camera').querySelector('option[value="1"]').textContent=t(car?.cameraKind==='bonnet'?'Exterior model · bonnet view':'Driver · inside the cockpit');
}
function setCamera(mode){cancelOrbit();cameraMode=Number(mode)===1?1:0;$('camera').value=String(cameraMode);document.body.classList.toggle('driver-view',cameraMode===1);refreshCameraLabels();for(const id of ['touch-zoom-in','touch-zoom-out'])if($(id))$(id).disabled=cameraMode===1;$('touch-camera')?.setAttribute('aria-pressed',String(cameraMode===1));world.initializedCamera=false;saveSettings();}
function fail(error){
 console.error(error);show('loading',false);show('error',true);
 const message=/WebGL/i.test(error.message)
  ?'WebGL 2 is unavailable. Open the game in a browser with hardware acceleration enabled.'
  :'Game assets could not load. Check your connection or switch networks, then reload.';
 $('error-message').textContent=t(message);
}
function selectPanel(name){document.querySelectorAll('.menu-panel').forEach(p=>p.classList.add('hidden'));$(name+'-panel').classList.remove('hidden');document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.panel===name));}
function attachVehicle(mesh){world.scene.add(mesh.root);world.prepareShadows(mesh.root);mesh.grounding=createVehicleGrounding(mesh,track);world.scene.add(mesh.grounding.root);const dispose=mesh.dispose;mesh.dispose=()=>{mesh.grounding.dispose();dispose();};}
function rebuildCar(){
  const nextCar=createCar(config,paint);
  if(car){world.scene.remove(car.root);car.dispose();}
  clearDrivingControls();previousPose=null;player=new VehiclePhysics(config);player.reset(startS,-2.6);car=nextCar;attachVehicle(car);
  $('selected-name').innerHTML=config.name.replace(/ (GT|R|V8)$/,' <i>$1</i>');$('selected-specs').innerHTML=`${config.hp} HP <span>/</span> ${config.drive} <span>/</span> ${config.mass.toLocaleString('en-US')} KG`;
  refreshCameraLabels();world.initializedCamera=false;
}
async function selectCar(next){
 const sequence=++carLoadSequence;loadingCar=next.id;garageMessage=t('Loading vehicle…');refreshGarage();
 try{
  await loadCarModel(next);
  if(sequence!==carLoadSequence||state!=='menu')return;
  const previous=config,previousPaint=paint;config=next;paint=paintSelections[next.id];
  try{rebuildCar();}catch(error){config=previous;paint=previousPaint;throw error;}
  preferredCar=config;garageMessage='';saveSettings();
 }catch(error){if(sequence===carLoadSequence){garageMessage=t('Vehicle could not load. Your current car is retained. Select it again to retry.');console.warn('Vehicle selection failed',error);}}
 finally{if(sequence===carLoadSequence){loadingCar=null;refreshGarage();}}
}
function refreshPaintOptions(){
  const label=p=>getLanguage()==='zh'?`${p.zh} · ${p.name}`:p.name;
  $('paint-options').setAttribute('aria-label',t('PAINT FINISH'));
  $('paint-options').innerHTML=paintOptions(config.id).map(p=>`<button type="button" data-paint="${p.color}" style="--paint:${p.color}" class="swatch ${p.color===paint?'selected':''}" aria-label="${label(p)}" title="${label(p)}" aria-pressed="${p.color===paint}" ${loadingCar?'disabled':''}></button>`).join('');
  $('paint-name').textContent=label(resolvePaint(config.id,paint));
}
function refreshGarage(){
  refreshPaintOptions();
  $('car-options').innerHTML=CARS.map((c,i)=>`<button class="car-option ${c.id===config.id?'selected':''}" aria-pressed="${c.id===config.id}" aria-busy="${c.id===loadingCar}" data-car="${c.id}"><span>0${i+1} / ${t(c.type)}</span><strong>${c.name}</strong><p>${t(c.description)}${c.nativeCabin===false?' · '+t('Exterior model · bonnet view'):''}</p><div class="car-stats">${c.hp} HP &nbsp; / &nbsp; ${c.mass.toLocaleString('en-US')} KG &nbsp; / &nbsp; ${Math.round(c.maxSpeed*3.6)} KM/H</div></button>`).join('');
  document.querySelectorAll('[data-car]').forEach(b=>b.addEventListener('click',()=>void selectCar(CARS.find(c=>c.id===b.dataset.car))));
  document.querySelector('.vehicle-caption .micro span').textContent=`0${CARS.indexOf(config)+1} / ${String(CARS.length).padStart(2,'0')}`;
  document.querySelector('#garage-panel .panel-title span').textContent=t('03 MACHINES. THREE CHARACTERS.');
  let status=$('car-load-status');if(!status){status=document.createElement('p');status.id='car-load-status';status.setAttribute('role','status');$('car-options').before(status);}status.textContent=garageMessage;
  $('car-options').setAttribute('aria-busy',String(!!loadingCar));$('quick-pass').disabled=$('start').disabled=!!loadingCar;
}
function refreshModes(){
  $('mode-options').innerHTML=MODES.map((m,i)=>`<button class="mode-option ${m.id===raceMode.id?'selected':''}" data-mode="${m.id}"><b>0${i+1}</b><span><strong>${t(m.name)}</strong><small>${t(m.desc)}</small></span></button>`).join('');
  document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{raceMode=MODES.find(m=>m.id===b.dataset.mode);refreshModes();}));
  const pass=raceMode.id==='duku',mountain=raceMode.id==='touge'||raceMode.id==='drift';
  const route=raceRoute(track,raceMode,bends);
  document.querySelector('.route-number').textContent=String(MODES.indexOf(raceMode)+1).padStart(2,'0');
  document.querySelector('.tag').textContent=t(raceMode.name);
  document.querySelector('.route-info strong').textContent=t(pass?'DUKU HIGHWAY':mountain?'THE MOUNTAIN PASS':'COAST & CHINA SCENIC RUN');
  const meta=document.querySelector('.route-meta').children;
  meta[0].textContent=raceMode.timer?raceMode.timer+' s':((route.finishS-route.startS)/1000).toFixed(2)+(getLanguage()==='zh'?' 公里':' KM');
  meta[1].textContent=t(pass?'4 HAIRPINS':mountain?'MOUNTAIN PASS':'8 REGIONS');
  meta[2].textContent=pass?t('SOLO'):raceMode.timer?t('TIME LIMIT'):raceMode.laps+' '+(getLanguage()==='zh'?'圈':raceMode.laps===1?'LAP':'LAPS');
  $('quick-pass').hidden=pass;

}
function notice(text){$('reward').textContent=t(text);$('reward').style.opacity='1';noticeTime=2.4;}
function clearOpponents(){for(const o of[...opponents,...traffic]){world.scene.remove(o.mesh.root);o.mesh.dispose();}opponents=[];traffic=[];}
function addOpponent(s,d,index,patrol=false){const cfg=raceCarConfig(CARS[patrol?0:1],config),p=new VehiclePhysics(cfg);p.reset(s,d);const mesh=createCar(cfg,patrol?'#202d37':paintOptions(cfg.id)[index%paintOptions(cfg.id).length].color,true);attachVehicle(mesh);if(patrol){const light=new THREE.Mesh(new THREE.BoxGeometry(.85,.1,.25),new THREE.MeshStandardMaterial({color:'#438bff',emissive:'#235dff',emissiveIntensity:3}));light.position.set(0,1.57,-.2);mesh.root.add(light);mesh.siren=light;}opponents.push({p,mesh,ai:new DriverAI(p,patrol?'aggressor':['precision','risk','drifter'][index%3],index+1),finished:false});}
function startRace(){
  if(loadingCar)return;
  if(state!=='menu'&&state!=='finished'&&state!=='paused')return;
  // Unlock streaming media inside the trusted gesture, before building rival cars.
  audio.resetMusic();void audio.init().catch(error=>console.warn('Audio initialization unavailable.',error));audio.setEnabled(true);
  clearOpponents();clearDrivingControls();previousPose=null;
  const route=raceRoute(track,raceMode,bends);
  ({startS,finishS}=route);
  if(!raceMode.timer)markers.build(track,finishS,raceMode.id==='duku'?route.gates:[]);
  markers.mesh.visible=raceMode.id==='duku';
  challenge=new CornerChallenge(route.gates,track.length);
  challenge.reset(startS);pace=null;sessionBest=null;world.lastSkids=null;
  $('reward').style.opacity='0';$('reward').textContent='';
  $('sectors').replaceChildren();
  if(raceMode.id==='duku')for(const gate of route.gates){
    const flag=document.createElement('i');
    flag.style.left=(gate.endS-startS)/(finishS-startS)*100+'%';
    $('sectors').append(flag);
  }
  $('place-label').textContent=t(raceMode.id==='duku'?'CLEAN CORNERS':'POSITION');
  $('place').parentElement.hidden=!raceMode.rivals&&raceMode.id!=='duku';
  player.reset(startS,-2.6);raceTime=0;countdown=3.7;lastCount=4;score=0;nearMisses=0;bust=0;collisionCooldown=0;noticeTime=0;accumulator=0;
  for(let i=0;i<raceMode.rivals;i++)addOpponent(startS+(raceMode.id==='pursuit'?-35-i*24:8+i*10),i%2?-2.7:2.7,i,raceMode.id==='pursuit');
  const trafficCar=raceCarConfig(CARS[1],config),colors=paintOptions(trafficCar.id);
  for(let i=0;i<raceMode.traffic;i++){const p=new VehiclePhysics(trafficCar);p.reset(startS+100+i*(track.length-150)/raceMode.traffic,i%2?-5.6:5.6);p.u=18+(i%4)*3;const mesh=createCar(trafficCar,colors[i%colors.length].color,true);attachVehicle(mesh);const ai=new DriverAI(p,'precision',i+31);ai.lane=p.d;traffic.push({p,mesh,ai,cruiseSpeed:p.u,passed:false});}
  if(raceMode.id==='midnight')world.weather='night';else world.weather=$('weather').value;
  state='countdown';document.body.classList.add('racing');show('menu',false);show('results',false);show('pause-screen',false);show('hud',true);
  $('hud-mode').textContent=raceMode.id==='sprint'?t('COASTAL SPRINT'):t(raceMode.name);refreshCameraLabels();$('countdown').textContent='';world.initializedCamera=false;
  void audio.playStart();$('audio-toggle').setAttribute('aria-label',t('Mute audio'));document.querySelector('.audio-slash').style.display='none';
}
function pause(){if(state==='race'||state==='countdown'){pausedState=state;state='paused';audio.stopStart();audio.pauseMusic();clearDrivingControls();show('pause-screen',true);}else if(state==='paused'){void audio.resumeFromGesture();clearDrivingControls();state=pausedState;show('pause-screen',false);lastFrame=performance.now();}}
function toMenu(){state='menu';markers.mesh.visible=false;$('impact').style.opacity='0';$('rain-glass').style.opacity='0';audio.stopStart();audio.pauseMusic();clearDrivingControls();clearOpponents();show('hud',false);show('pause-screen',false);show('results',false);show('menu',true);document.body.classList.remove('racing');startS=45;player.reset(startS,-2.6);world.weather=$('weather').value;world.initializedCamera=false;selectPanel('drive');}
function finish(caught=false,crossedAt=Infinity){
  if(state!=='race')return;state='finished';audio.stopStart();audio.pauseMusic();clearDrivingControls();show('results',true);show('hud',false);
  const position=racePosition(opponents,player.s,crossedAt),total=opponents.length+1;
  const key=`velocity-best-${track.routeId||'coast-v1'}-${raceMode.id}-${config.id}-${world.weather}-${assist}`;const pass=raceMode.id==='duku',run={clean:challenge.clean,time:raceTime};
  let best=null;
  try{const saved=localStorage.getItem(key);best=pass?loadPassRecord(saved):Number(saved)||null;}catch{}
  const metric=raceMode.id==='drift'?Math.round(player.score+score):raceTime;const record=pass?betterRun(run,best):!caught&&(best===null||(raceMode.id==='drift'?metric>best:metric<best));
  if(record){best=pass?run:metric;try{localStorage.setItem(key,JSON.stringify(best));}catch{}}
  sessionBest=pass?best.time:best;
  $('result-eyebrow').textContent=caught?t('THE PATROL CAUGHT UP'):record?t('A NEW PERSONAL BEST'):t('THE COAST IS YOURS');
  $('result-title').innerHTML=caught?t('END OF<br>THE ROAD.'):raceMode.id==='pursuit'?t('YOU GOT<br>AWAY.'):raceMode.id==='drift'?t('SIDEWAYS.<br>SMILING.'):position===1?t('WHAT<br>A DRIVE.'):t('NICE<br>DRIVING.');
  const rows=[[t('RACE TIME'),fmt(raceTime)],[t('FINISH'),raceMode.id==='pursuit'?(caught?t('CAUGHT'):t('ESCAPED')):raceMode.id==='drift'?`${metric.toLocaleString()} PTS`:raceMode.rivals?`${position} / ${total}`:t('COMPLETE')],[t('TOP SPEED'),`${Math.round(player.topSpeed)} KM/H`],[t('CLEAN PASSES'),String(nearMisses)],[t('PERSONAL BEST'),raceMode.id==='drift'?`${Math.round(record?metric:best||0)} PTS`:fmt(record?metric:best||metric)]];
  if(pass){
    $('result-title').innerHTML=t(run.clean===4?'FOUR FOR<br>FOUR.':'PASS<br>COMPLETE.');
    rows[1]=[t('CLEAN CORNERS'),run.clean+' / 4'];
    rows[3]=[t('BEST STREAK'),'×'+challenge.bestStreak];
    rows[4]=[t('PERSONAL BEST'),best.clean+'/4 · '+fmt(best.time)];
  }else if(challenge.attempts){
    rows.splice(3,0,[t('CLEAN CORNERS'),challenge.clean+' / '+challenge.attempts+'  ·  ×'+challenge.bestStreak]);
  }
  $('result-stats').innerHTML=rows.map(([a,b])=>`<div class="result-row"><span>${t(a)}</span><strong>${t(b)}</strong></div>`).join('');audio.reward();
}
function readInput(){return {steer:(inputState.has('KeyA')||inputState.has('ArrowLeft')?1:0)-(inputState.has('KeyD')||inputState.has('ArrowRight')?1:0),throttle:inputState.has('KeyW')||inputState.has('ArrowUp')?1:0,brake:inputState.has('KeyS')||inputState.has('ArrowDown')?1:0,handbrake:inputState.has('Space'),nitro:inputState.has('ShiftLeft')||inputState.has('ShiftRight')};}
function step(dt){
  if(state==='countdown'){
    countdown-=dt;const n=Math.ceil(countdown);if(n!==lastCount){lastCount=n;if(n>0&&n<=3){$('countdown').textContent=n;audio.count();}else if(n===0){$('countdown').textContent=t('GO');audio.count(true);}}
    player.rpm=900+readInput().throttle*3500;if(countdown<=0){state='race';if(raceMode.id==='duku')notice(t('NO HITS · STAY ON THE ROAD'));}
    return;
  }
  if(state!=='race')return;
  raceTime+=dt;if(raceTime>.7)$('countdown').textContent='';
  previousPose=snapshotPose(player);
  for(const o of [...opponents,...traffic])o.previousPose=snapshotPose(o.p);
  const contactVehicles=[player,...opponents.map(o=>o.p),...traffic.map(o=>o.p)],previousContacts=captureVehiclePoses(contactVehicles);
  const q=track.sample(player.s);
  const input=drivingInput.sample(readInput(),player.u,dt,player.config,{yaw:player.yaw,v:player.v,r:player.r,grip:player.grip,assists:assist});
  player.step(dt,input,{track,heading:q.heading,curvature:q.curvature,slope:q.slope,wet:world.wet,medianHalfWidth:q.medianHalfWidth||0,barrierOffset:q.barrierOffset,asphaltHalfWidth:q.asphaltHalfWidth},assist);
  const all=contactVehicles;
  for(const o of opponents){if(o.finished&&o.p.s>=finishS+80)continue;const q=track.sample(o.p.s);const input=o.ai.controls(track,player,all,raceTime);o.p.step(dt,input,{track,heading:q.heading,curvature:q.curvature,slope:q.slope,wet:world.wet,medianHalfWidth:q.medianHalfWidth||0,barrierOffset:q.barrierOffset,asphaltHalfWidth:q.asphaltHalfWidth},true);if(o.finished&&o.p.s>=finishS+80)o.p.u=0;}
  for(const o of traffic){const q=track.sample(o.p.s),input=o.ai.controls(track,player,all,raceTime);
    input.throttle=Math.min(input.throttle,clamp((o.cruiseSpeed-o.p.u)*.3,0,1));input.brake=Math.max(input.brake,clamp((o.p.u-o.cruiseSpeed)*.15,0,.8));input.nitro=false;input.handbrake=false;
    o.p.step(dt,input,{track,heading:q.heading,curvature:q.curvature,slope:q.slope,wet:world.wet,medianHalfWidth:q.medianHalfWidth||0,barrierOffset:q.barrierOffset,asphaltHalfWidth:q.asphaltHalfWidth},true);
    if(o.p.s-player.s<-160){o.p.s+=track.length;o.passed=false;o.previousPose=null;previousContacts.delete(o.p);}
  }
  const contacts=resolveVehicleContacts(contactVehicles,{previous:previousContacts,dt});
  // Rail constraints and vehicle constraints both apply, including during audio cooldown.
  for(let pass=0;pass<3;pass++){for(const p of contactVehicles){const road=track.sample(p.s);p.resolveBarrier(road.curvature,dt,road.barrierOffset);p.resolveMedian(road.medianHalfWidth||0,road.curvature,dt);}resolveVehicleContacts(contactVehicles);}
  if(raceMode.id!=='pursuit'){
    for(const o of opponents)if(!o.finished&&o.p.s>=finishS){
      o.crossedAt=crossingTime(o.previousPose.s,o.p.s,finishS,raceTime,dt);
      o.finished=true;
    }
  }
  collisionCooldown=Math.max(0,collisionCooldown-dt);
  const playerContacts=contacts.filter(c=>c.a===player||c.b===player),strongest=playerContacts.reduce((n,c)=>Math.max(n,c.strength),0);
  if(strongest>.03){player.impact=Math.max(player.impact,strongest);if(collisionCooldown<=0){player.collisions++;player.combo=1;collisionCooldown=.35;audio.collision(strongest);world.emit(car.root.position,'#ffc373',Math.ceil(strongest*18));}}
  for(const o of[...opponents,...traffic]){
    const gap=o.p.s-player.s,lateral=o.p.d-player.d;

    if(traffic.includes(o)&&gap< -4&&!o.passed){o.passed=true;if(Math.abs(lateral)>1.95&&Math.abs(lateral)<3.7&&player.u-o.p.u>15){nearMisses++;score+=250;player.nitro=clamp(player.nitro+13,0,100);notice(t('NEAR MISS  +250'));audio.reward();}}
    if(gap>5&&gap<25&&Math.abs(lateral)<1.5&&player.u>30){player.nitro=clamp(player.nitro+dt*3,0,100);player.u+=dt*.25;}
  }
  for(const p of[player,...opponents.map(o=>o.p)]){const q=track.sample(p.s);p.resolveBarrier(q.curvature,undefined,q.barrierOffset);p.resolveMedian(q.medianHalfWidth||0,q.curvature);}
  if(player.impact>.75&&collisionCooldown===0){collisionCooldown=.3;audio.collision(player.impact);world.emit(car.root.position,'#ffd383',12);}
  const before=challenge.attempts;
  const clean=challenge.step({s:player.s,speed:player.u,d:player.d,asphaltHalfWidth:q.asphaltHalfWidth,
    impact:player.impact,collisions:player.collisions,finishS});
  if(challenge.attempts!==before&&raceMode.id==='duku'){
    const flag=$('sectors').children[challenge.attempts-1];
    if(flag)flag.className=clean?'clean':'missed';
  }
  if(clean){
    const added=Math.min(100-player.nitro,clean.bonus);
    player.nitro+=added;
    notice(t('CLEAN CORNER')+'  ×'+clean.streak+(added>=1?'  ·  N₂O +'+Math.floor(added):''));
    if(audio.enabled&&audio.volume>0)audio.tone(670+Math.min(clean.streak,5)*65,.14,.11*audio.volume);
  }else if(challenge.attempts!==before&&raceMode.id==='duku'){
    notice(t('CORNER MISSED')+' · '+t(challenge.lastFailure));
  }
  if(raceMode.id==='pursuit'){const close=opponents.some(o=>Math.abs(o.p.s-player.s)<12);bust=clamp(bust+(close&&player.u<9?dt:-dt*.5),0,3);if(bust>1)notice(t('KEEP MOVING  ·  PATROL CLOSE'));if(bust>=3)finish(true);}
  if(raceMode.timer&&raceTime>=raceMode.timer)finish();else if(!raceMode.timer&&player.s>=finishS)finish(false,crossingTime(previousPose.s,player.s,finishS,raceTime,dt));
}
function updateMesh(o,dt){const p=state==='race'?renderPose(o.p,o.previousPose,accumulator*120):o.p,q=track.sample(p.s);o.mesh.root.position.copy(q.p).addScaledVector(q.right,p.d);o.mesh.root.position.y+=.025;o.mesh.root.rotation.set(-Math.asin(q.slope),q.heading+p.yaw,0,'YXZ');o.mesh.update(p,dt);o.mesh.setLighting?.({night:world.night,tunnel:track.inTunnel(p.s)?1:0,wet:world.wet});o.mesh.root.visible=Math.abs(o.p.s-player.s)<650;o.mesh.grounding?.update(p.s,p.d,p.yaw,{night:world.night,quality:world.quality});if(o.mesh.siren)o.mesh.siren.material.emissive.set(Math.sin(raceTime*18)>0?'#326dff':'#ff3224');}
function updateHUD(dt){
  markers.mesh.visible=!raceMode.timer&&(raceMode.id==='duku'||finishS-player.s<500);
  const progress=clamp(raceMode.timer?raceTime/raceMode.timer:(player.s-startS)/(finishS-startS),0,1);$('speed').textContent=String(Math.round(Math.abs(player.u)*3.6)).padStart(3,'0');$('gear').textContent=player.gear===-1?'R':player.gear===0?'N':player.gear;
  $('race-time').textContent=fmt(raceMode.timer?raceMode.timer-raceTime:raceTime);const pass=raceMode.id==='duku';
  const position=pass?challenge.clean:racePosition(opponents,player.s);
  const rank=position+'<small>/ '+(pass?4:opponents.length+1)+'</small>';
  if($('place').innerHTML!==rank)$('place').innerHTML=rank;
  $('hud-region').textContent=t(track.region(player.s));$('progress-fill').style.width=progress*100+'%';$('nitro-fill').style.width=player.nitro+'%';$('nitro-value').textContent=Math.floor(player.nitro);
  const left=Math.max(0,finishS-player.s);
  const region=raceMode.timer?t('TIME LIMIT'):raceMode.id==='circuit'?`LAP ${clamp(Math.floor((player.s-startS)/track.length)+1,1,2)} / 2`:left<500?Math.ceil(left)+' M TO FINISH':(left/1000).toFixed(1)+' KM TO FINISH';$('remaining').textContent=getLanguage()==='zh'?region.replace(/LAP (\d+) \/ (\d+)/,'第 $1 / $2 圈').replace(' KM TO FINISH',' 公里后到达终点').replace(' M TO FINISH',' 米后到达终点'):region;
  const gripCue=player.slip>.1?'TIRES SLIDING':player.boostSpent?'RELEASE N₂O':
    player.tractionLoss>.1?'TRACTION LIMIT':world.wet>.4?'WET SURFACE':'GRIP OPTIMAL';
  $('grip-status').textContent=t(gripCue);
  $('grip-status').style.color=player.slip>.1||player.tractionLoss>.1||player.boostSpent?'#ffa060':'';
  rpmBars.forEach((b,i)=>b.classList.toggle('lit',i<player.rpm/8000*24));$('drift-score').textContent=player.driftTime>.4?`${Math.round(player.score).toLocaleString()}  ×${player.combo}`:raceMode.id==='drift'?`${Math.round(player.score).toLocaleString()} PTS`:'';
  noticeTime-=dt;if(noticeTime<0)$('reward').style.opacity='0';$('impact').style.opacity=state==='race'?player.impact*.5:0;$('rain-glass').style.opacity=world.rainAmount*(1-world.tunnelAmount)*.65;
  pace=drawGuidance({track,bends,player,opponents,traffic,finishS:raceMode.timer?Infinity:finishS,
    wet:world.wet,active:state==='race',challenge,enabled:$('guidance').value==='on'});
}
function frame(time){
  const rawDt=(time-(lastFrame||time))/1000,dt=Math.min(.05,rawDt);lastFrame=time;frames++;frameTime+=rawDt;if(frameTime>1){fps=Math.round(frames/frameTime);frames=0;frameTime=0;}
  world.trackFrameTime(rawDt,state==='race'&&!document.hidden);
  if(state!=='paused'&&state!=='finished'){accumulator+=dt;while(accumulator>=1/120){step(1/120);accumulator-=1/120;}}
  if(state!=='paused'){
    const moving=state==='race'||state==='countdown',visualPlayer=state==='race'?renderPose(player,previousPose,accumulator*120):player;car.update(visualPlayer,moving?dt:0);for(const o of[...opponents,...traffic])updateMesh(o,moving?dt:0);
    world.update(dt,visualPlayer,car,state==='menu'?'menu':state==='race'?'race':'idle',cameraMode,assist);
    world.roadLighting.updateTraffic([...opponents,...traffic],car.root.position,world.night,world.tunnelAmount);
    if(state==='race'||state==='countdown')updateHUD(dt);
  }
  audio.update(player,track,opponents.map(o=>o.p),state==='race',clamp((player.s-startS)/(finishS-startS),0,1));world.render();
  requestAnimationFrame(frame);
}
function controls(open){show('controls',open);}
function bindUI(){
  const canvas=$('world'),orbitBinding=bindOrbitPointer(canvas,{enabled:()=>cameraMode===0&&drivingActive(),onDrag:(dx,dy)=>world.cameraRig.drag(dx,dy)});
  cancelOrbit=orbitBinding.clear;
  canvas.addEventListener('wheel',e=>{if(cameraMode!==0||!['race','countdown'].includes(state))return;e.preventDefault();world.cameraRig.zoom(e.deltaY);},{passive:false});
  canvas.addEventListener('dblclick',()=>{if(cameraMode===0)world.cameraRig.resetOrbit();});
  $('language').value=getLanguage();$('language').onchange=()=>{changeLanguage($('language').value);refreshGarage();refreshModes();$('world-weather').textContent=t(({sunset:'GOLDEN HOUR',clear:'CLEAR SKIES',night:'MIDNIGHT',rain:'LIGHT RAIN',storm:'STORM FRONT',fog:'COASTAL FOG',dynamic:'CHANGING SKIES'})[world.weather]);refreshCameraLabels();};
  document.querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>selectPanel(b.dataset.panel));document.querySelector('.brand').onclick=e=>{e.preventDefault();selectPanel('drive');};document.querySelectorAll('.return-drive').forEach(b=>b.onclick=()=>selectPanel('drive'));
  $('change-car').onclick=()=>selectPanel('garage');$('route-open').onclick=()=>selectPanel('routes');$('start').onclick=startRace;
  $('quick-pass').onclick=()=>{raceMode=MODES.find(m=>m.id==='duku');refreshModes();startRace();};
  $('guidance').onchange=saveSettings;
  for(const id of['show-controls','controls-footer'])$(id).onclick=()=>controls(true);for(const id of['close-controls','controls-done'])$(id).onclick=()=>controls(false);
  bindTouchAction($('pause-button'),pause);$('resume').onclick=pause;$('restart').onclick=startRace;$('quit').onclick=toMenu;$('race-again').onclick=startRace;$('result-menu').onclick=toMenu;
  $('audio-toggle').onclick=()=>{const desired=!audio.enabled;if(!audio.ready)void audio.init().catch(error=>console.warn('Audio initialization unavailable.',error));audio.setEnabled(desired);document.querySelector('.audio-slash').style.display=audio.enabled?'none':'';$('audio-toggle').setAttribute('aria-label',audio.enabled?t('Mute audio'):t('Enable audio'));};
  $('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{}};
  $('paint-options').onclick=e=>{const b=e.target.closest('[data-paint]');if(!b||loadingCar)return;paint=resolvePaint(config.id,b.dataset.paint).color;paintSelections[config.id]=paint;car.setPaint(paint);refreshPaintOptions();saveSettings();};
  $('weather').onchange=()=>{world.weather=$('weather').value;const labels={sunset:t('GOLDEN HOUR'),clear:t('CLEAR SKIES'),night:t('MIDNIGHT'),rain:t('LIGHT RAIN'),storm:t('STORM FRONT'),fog:t('COASTAL FOG'),dynamic:t('CHANGING SKIES')};$('world-weather').textContent=t(labels[world.weather]);$('world-temp').textContent=world.weather==='clear'?'24°C':world.weather==='night'?'14°C':'19°C';saveSettings();};
  $('camera').onchange=()=>setCamera($('camera').value);
  bindTouchAction($('touch-camera'),()=>{if(drivingActive())setCamera((cameraMode+1)%2);});
  bindTouchAction($('touch-reset'),resetPlayer);
  for(const [id,delta] of [['touch-zoom-in',-120],['touch-zoom-out',120]])bindTouchAction($(id),()=>{if(cameraMode===0&&drivingActive())world.cameraRig.zoom(delta);});
  $('assists').onchange=()=>{assist=$('assists').value==='on';saveSettings();};$('quality').onchange=()=>{world.setQuality($('quality').value);saveSettings();};$('volume').oninput=()=>{audio.volume=$('volume').value/100;saveSettings();};$('music').oninput=()=>{audio.musicVolume=$('music').value/100;saveSettings();};$('music-track').onchange=()=>{$('music-track').value=audio.setMusicTrack($('music-track').value);saveSettings();};
  window.addEventListener('keydown',e=>{
    if(['INPUT','SELECT'].includes(document.activeElement.tagName))return;
    if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Tab'].includes(e.code)&&state!=='menu'&&e.code!=='Tab')e.preventDefault();
    if(e.repeat){if(drivingActive())inputState.setKey(e.code,true);return;}
    if(e.code==='Escape'){if(!$('controls').classList.contains('hidden'))controls(false);else pause();return;}
    if(e.code==='Enter'&&state==='menu'&&$('controls').classList.contains('hidden'))startRace();
    if(e.code==='KeyC'&&(state==='race'||state==='countdown')){setCamera((cameraMode+1)%2);}
    if(e.code==='KeyR'&&state==='race'){resetPlayer();return;}
    if(drivingActive())inputState.setKey(e.code,true);
  });
  window.addEventListener('keyup',e=>inputState.setKey(e.code,false));
  const interruptInput=()=>{clearDrivingControls();if(drivingActive())pause();};
  window.addEventListener('blur',interruptInput);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)interruptInput();});
  window.addEventListener('orientationchange',interruptInput);window.screen?.orientation?.addEventListener('change',interruptInput);
  observeViewport($('world'),()=>world.resize());
  touchBindings=bindTouchButtons(document.querySelectorAll('[data-key]'),inputState,{enabled:drivingActive});
  $('world').addEventListener('webglcontextlost',e=>{e.preventDefault();if(state==='race'||state==='countdown')pause();show('error',true);$('error-message').textContent='The graphics connection was interrupted. Reload to get back on the road.';});
}
async function init(){
  try{
    initLanguage();await loadEnvironmentAssets();track=new CoastTrack();bends=buildPaceBends(track);world=new GameWorld($('world'),track);
    markers=createCourseMarkers();world.scene.add(markers.mesh);
    config=await loadCarModels(preferredCar);
    if(config!==preferredCar)garageMessage=t('Your saved car is temporarily unavailable. Select it again to retry.');
    paint=paintSelections[config.id];rebuildCar();refreshGarage();refreshModes();bindUI();
    for(const id of['weather','assists','quality','volume','music','guidance'])if(storage[id]!==undefined)$(id).value=storage[id];
    $('music-track').value=audio.setMusicTrack(storage.musicTrack);
    setCamera(storage.cameraVersion===2?storage.camera:storage.camera===2?1:0);world.weather=$('weather').value;$('weather').onchange();assist=$('assists').value==='on';world.setQuality($('quality').value);audio.volume=$('volume').value/100;audio.musicVolume=$('music').value/100;
    refreshPaintOptions();
    finishS=startS+track.length-40;world.update(.016,player,car,'menu');
    await world.landmarksReady;
    // Warm both cabin-light shader variants while the loading screen still covers the canvas.
    for(const inside of [true,false]){car.setInterior(inside);await world.renderer.compileAsync(world.scene,world.camera);world.render();}
    $('loading').style.opacity='0';setTimeout(()=>show('loading',false),650);requestAnimationFrame(frame);
    window.__velocity={getState:()=>({state,pace:pace?{...pace,next:pace.next?{...pace.next}:null}:null,
    challenge:challenge?{clean:challenge.clean,streak:challenge.streak,attempts:challenge.attempts,bestStreak:challenge.bestStreak}:null,
    fov:world.camera.fov,boost:player.boost,tireEffects:{...world.tireEffects.stats},viewport:{width:world.renderer.domElement.clientWidth,height:world.renderer.domElement.clientHeight,bufferWidth:world.renderer.domElement.width,bufferHeight:world.renderer.domElement.height,cameraAspect:world.camera.aspect},neighborhood:world.neighborhood?.stats,vehicleAppearance:{source:car.body.userData.source,cameraKind:car.cameraKind||'driver',wheels:car.wheels.length,wheelRotation:car.wheels.map(w=>w.userData.rollAngle),contactShading:car.grounding?.stats,cabin:car.cabinInterior.stats(),reflections:{...world.vehicleReflections.stats},glazing:car.glass?.name},renderQuality:{...world.renderBudget,shadowMaps:world.sunShadows.csm.lights.map(l=>l.shadow.map?.width||0),bloomWidth:world.bloom.renderTargetsHorizontal[0].width},landmarks:world.landmarks?.stats??null,roadside:world.roadsideStats??null,input:readInput(),touchPointers:inputState.pointers.size,throttle:player.throttle,brake:player.brake,assists:assist,s:player.s,d:player.d,speed:player.u*3.6,yaw:player.yaw,yawRate:player.r,steer:player.steer,lateralSpeed:player.v,roll:player.roll,pitch:player.pitch,collisions:player.collisions,slip:player.slip,rpm:player.rpm,nitro:player.nitro,weather:world.weather,wet:world.wet,night:world.night,routeWeather:world.routeWeather,lighting:{...world.roadLighting.stats,car:car.lightState},curveSigns:world.curveSigns?.stats,camera:cameraMode,cameraPosition:world.camera.position.toArray(),cameraOrbit:{...world.cameraRig.orbit},sunDirection:world.uniforms.sunDir.value.toArray(),shadowCascades:world.sunShadows.csm.lights.length,renderPosition:car.root.position.toArray(),mode:raceMode.id,car:config.id,paint,paintName:resolvePaint(config.id,paint).name,time:raceTime,fps,drawCalls:world.renderer.info.render.calls,triangles:world.renderer.info.render.triangles,geometries:world.renderer.info.memory.geometries,textures:world.renderer.info.memory.textures,ignitionPlaying:!!audio.startSource,ignitionReady:!!audio.startBuffer,ignitionDuration:audio.startBuffer?.duration,musicTrack:audio.musicTrack,musicStatus:audio.musicStatus,musicPlaying:!!audio.musicSource,musicTime:audio.musicElement?.currentTime||0,musicMediaReady:audio.musicElement?.readyState||0,musicPaused:audio.musicElement?.paused??true,musicVolume:audio.musicVolume,audioMix:audio.getMixState(),audioEnabled:audio.enabled,audioReady:audio.ready,audioState:audio.ctx?.state,trackLength:track.length,routeId:track.routeId,routeSections:track.sections||null,startS,finishS,opponents:opponents.map(o=>({s:o.p.s,d:o.p.d,speed:o.p.u*3.6,yaw:o.p.yaw,steer:o.p.steer,renderPosition:o.mesh.root.position.toArray()})),best:sessionBest})};
    // Explicit local verification hook; omitted from production builds.
    if(import.meta.env.DEV&&new URLSearchParams(location.search).has('test'))window.__velocity.test={setPlayer:values=>{Object.assign(player,values);previousPose=null;world.initializedCamera=false;world.lastSkids=null;},setOpponent:(index,values)=>{const o=opponents[index]||traffic[index];if(o){Object.assign(o.p,values);o.previousPose=null;}},contactOverlaps:()=>[...opponents,...traffic].map(o=>vehicleOverlap(player,o.p)),setTime:t=>{raceTime=t;},advance:seconds=>{for(let i=0;i<seconds*120;i++)step(1/120);},input:(code,on)=>inputState.setKey(code,on)};
  }catch(error){fail(error);}
}
init();
