import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {buildAtmosphere,buildCoastalOcean,updateAtmosphere} from '../src/atmosphere.js';
import {GameWorld} from '../src/world.js';
import {CoastTrack} from '../src/track.js';
import {SunShadows} from '../src/lighting.js';
import {RoadLighting} from '../src/road-lighting.js';
import {DrivingCamera} from '../src/driving-camera.js';
import {VehiclePhysics} from '../src/physics.js';

const track=new CoastTrack();
function daylightScene(){
 const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0,.00058);
 const world={track,scene,time:0,weather:'sunset',night:0,wet:0,cloud:.14,tunnelAmount:0,daylightScale:1,
  camera:new THREE.PerspectiveCamera(48,16/9,.1,9000),sun:new THREE.DirectionalLight(),ambient:new THREE.HemisphereLight(),
  renderer:{shadowMap:{enabled:false},capabilities:{getMaxAnisotropy:()=>8}},
  uniforms:{time:{value:0},wet:{value:0},night:{value:0},cloud:{value:.14},sunDir:{value:new THREE.Vector3(-.56,.32,.77).normalize()}}};
 buildAtmosphere(world);updateAtmosphere(world);
 return world;
}

test('sea and sky share the live fog colour, density and cloud lookup across weather changes',()=>{
 const w=daylightScene();buildCoastalOcean(w);
 for(const key of ['horizon','airDensity','cloudDensity','sunDir']){
  assert.equal(w.sky.material.uniforms[key],w.uniforms[key]);
  assert.equal(w.ocean.material.uniforms[key],w.uniforms[key]);
 }
 assert.ok(w.sky.renderOrder>w.ocean.renderOrder);
 assert.equal(w.sky.material.depthWrite,false);
 for(const mesh of [w.sky,w.ocean]){
  const fragment=mesh.material.fragmentShader;
  assert.match(fragment,/#include <tonemapping_fragment>\s+#include <colorspace_fragment>/);
 }
 const horizon=w.scene.fog.color,sunset=w.sun.intensity;
 assert.ok(horizon.r>horizon.b);
 updateAtmosphere(w,true);assert.ok(w.sun.intensity<sunset*.8);
 updateAtmosphere(w,false);assert.equal(w.sun.intensity,sunset);
 w.uniforms.daylight.value=1;updateAtmosphere(w);assert.ok(horizon.b>horizon.r);
 w.scene.fog.density=.004;updateAtmosphere(w);
 assert.equal(w.ocean.material.uniforms.airDensity.value,.004);
 assert.equal(w.sky.material.uniforms.horizon.value,horizon);
 assert.ok(w.sun.intensity<sunset*.3);
 w.night=1;updateAtmosphere(w);assert.ok(horizon.b>horizon.r&&horizon.b<.1);
});

test('golden-hour sun lands above the road in the 16:9 chase view and matches the shadow direction',()=>{
 const w=daylightScene(),shadows=new SunShadows(w),rig=new DrivingCamera(w.camera);
 const car={root:new THREE.Group(),body:new THREE.Group(),setInterior(){}};
 car.root.position.copy(track.point(45,-2.6,.025));
 rig.update(1/60,car,{s:45,yaw:0},track.sample(45),'race',0,()=>-5);
 w.camera.updateMatrixWorld();shadows.update();
 const direction=w.uniforms.sunDir.value;
 assert.ok(shadows.csm.lightDirection.dot(direction)<-.999);
 const ndc=w.camera.position.clone().addScaledVector(direction,5000).project(w.camera);
 assert.ok(Math.abs(ndc.x)<.97&&ndc.y>0&&ndc.y<.97&&ndc.z<1);
 shadows.csm.remove();shadows.csm.dispose();
});

test('road retains its filtered grain and uses continuous physics distance for standing water across laps',()=>{
 const w=daylightScene();GameWorld.prototype.buildRoad.call(w);
 const {material}=w.scene.children.find(m=>m.name.startsWith('Driving surface'));
 assert.equal(material.bumpMap.image.data.byteLength,256*256);
 assert.ok(material.bumpMap.generateMipmaps);
 // Correlated rows produced conspicuous alternating bands in the chase view.
 const texels=material.bumpMap.image.data;
 for(const offset of [1,256,768]){
  let covariance=0,variance=0;
  for(let i=offset;i<texels.length;i++){
   const sample=texels[i]-140;covariance+=sample*(texels[i-offset]-140);variance+=sample*sample;
  }
  assert.ok(Math.abs(covariance/variance)<.03);
 }
 const shader={...THREE.ShaderLib.standard,uniforms:{}};
 material.onBeforeCompile(shader,{});
 assert.equal(shader.uniforms.uRoadState.value,w.roadState);
 assert.equal(shader.uniforms.uWet,w.uniforms.wet);
 assert.equal(shader.uniforms.uNoise,w.sky.material.uniforms.cloudDensity);
 assert.match(shader.fragmentShader,/floor\(\(uRoadState.x-vRoad.y\)\/uRoadState.y\+\.5\)/);
 const frequency=Number(shader.fragmentShader.match(/float waterLine=sin\(s\*([.\d]+)\)/)[1]);
 const period=w.roadState.y;
 const grip=s=>{
  const car=new VehiclePhysics();car.reset(s,-2.6);car.u=55;
  car.step(1/120,{},{curvature:0,slope:0,wet:1});
  return car.grip;
 };
 for(const cameraS of [-12,period-6,period+7,period*2+15]){
  for(let ahead=-20;ahead<=120;ahead+=2){
   const physical=cameraS+ahead,uv=THREE.MathUtils.euclideanModulo(physical,period);
   const visible=uv+period*Math.floor((cameraS-uv)/period+.5);
   assert.ok(Math.abs(visible-physical)<1e-7);
   assert.equal(Math.sin(visible*frequency)>.84,grip(physical)<grip(0)*.85);
  }
 }
});

test('daylight skips drawing and searching streetlight pools and night reactivates them immediately',()=>{
 const w=daylightScene(),position=track.point(55);
 w.streetLampFixtures=[{position:track.point(55,7,6),s:55,roadPoint:track.point(55,3,.06)}];
 const lights=new RoadLighting(w);
 lights.update(.01,position,0);assert.equal(lights.poolMaterial.visible,false);assert.equal(lights.selected.length,0);
 lights.update(.01,position,1);assert.equal(lights.poolMaterial.visible,true);assert.equal(lights.stats.activeStreet,1);
 lights.update(.01,position,0);assert.equal(lights.poolMaterial.visible,false);
 assert.ok(lights.street.every(l=>l.intensity===0));
 lights.update(.01,track.point(500),1);assert.equal(lights.stats.activeStreet,0);
});

test('rain reuses paired vertices, scales within its draw budget and disappears under cover',()=>{
 const w=Object.assign(Object.create(GameWorld.prototype),daylightScene(),{rainAmount:1,renderBudget:{pixelRatio:1}});
 const position=track.point(45,-2.6);
 w.buildRain();w.updateRain(position);
 const geometry=w.rain.geometry,p=geometry.attributes.position.array;
 assert.equal(geometry.drawRange.count,1000);
 for(let i=0;i<p.length;i+=6)for(let axis=0;axis<3;axis++)assert.equal(p[i+axis],p[i+3+axis]);
 const shader={vertexShader:THREE.ShaderLib.basic.vertexShader,uniforms:{}};
 w.rain.material.onBeforeCompile(shader,{});
 assert.equal(shader.uniforms.uRainTime,w.uniforms.time);
 assert.match(shader.vertexShader,/mod\(position\+uRainTime\*wind-origin/);
 w.renderBudget.pixelRatio=2;w.updateRain(position);assert.equal(geometry.drawRange.count,1800);
 const opacity=w.rain.material.opacity;
 w.tunnelAmount=.3;w.updateRain(position);assert.ok(w.rain.visible&&w.rain.material.opacity<opacity);
 w.tunnelAmount=.75;w.updateRain(position);assert.equal(w.rain.visible,false);
 w.tunnelAmount=0;w.updateRain(position);assert.equal(w.rain.visible,true);
 assert.equal(w.rain.geometry.attributes.position.array,p);
});
