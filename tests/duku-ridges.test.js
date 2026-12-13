import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {CoastTrack} from '../src/track.js';
import {buildChinaTerrain} from '../src/china-terrain.js';
import {buildDukuScenery} from '../src/duku-scenery.js';

const track=new CoastTrack(),world={track,scene:new THREE.Scene(),groundHeight:()=>0,uniforms:{}};
const terrain=buildChinaTerrain(world),duku=buildDukuScenery(world);
const mountains=duku.meshes.filter(m=>m.userData.source.kind==='landform');
world.scene.updateMatrixWorld(true);

test('the shelves facing 13281 m and 14670 m stay continuous across changes of nearest switchback',()=>{
 const height=(x,z)=>duku.landforms.heightAt(x,z,terrain.surfaceHeight(x,z));
 for(const [cx,cz] of [[-1820,-450],[-1310,-228]]){
  let transitions=0;
  for(let x=cx-14;x<=cx+14;x+=3){
   for(let z=cz-14;z<cz+14;z+=.4){
    const a=duku.landforms.nearestRoad(x,z),b=duku.landforms.nearestRoad(x,z+.4);
    if(Math.abs(a.s-b.s)<150)continue;
    transitions++;
    assert.ok(Math.abs(height(x,z)-height(x,z+.4))<1,`height jump at ${x}, ${z}`);
   }
  }
  assert.ok(transitions>=8);
 }
 // The former nearest-road discontinuity was 80 metres here.
 assert.ok(Math.abs(height(-1310,-230)-height(-1310,-225))<10);
});

test('all shared bedrock edges agree in height, normal and material data',()=>{
 const samples=new Map();let edges=0;
 for(const mesh of mountains){
  const {position:p,normal:n,mountainData:d}=mesh.geometry.attributes;
  for(let i=0;i<p.count;i++){
   const key=p.getX(i)+':'+p.getZ(i);
   const values=[p.getY(i),n.getX(i),n.getY(i),n.getZ(i),d.getX(i),d.getY(i),d.getZ(i)];
   if(samples.has(key)){assert.deepEqual(values,samples.get(key));edges++;}
   else samples.set(key,values);
  }
 }
 assert.ok(edges>600);
});

test('combined rendered rock, terrain and berms keep the full carriageway and both shoulders clear',()=>{
 const surfaces=[...terrain.meshes,...mountains];
 const ray=new THREE.Raycaster(),down=new THREE.Vector3(0,-1,0);
 let samples=0;
 for(let s=duku.section.startS;s<duku.section.endS;s+=5){
  const q=track.sample(s);
  for(const lateral of [-10.3,-8.4,-3.85,0,3.85,8.4,10.3]){
   ray.set(track.point(s,lateral,800),down);
   const first=ray.intersectObjects(surfaces,false)[0];
   assert.ok(first&&first.point.y<q.p.y-.08,`clearance at ${s}, lateral ${lateral}`);
   samples++;
  }
 }
 assert.ok(samples>3500);
});

test('rock shader corrects reversed shading normals before lighting and limits specular glare at the skyline',()=>{
 const shader={...THREE.ShaderLib.standard,uniforms:{}};
 world.chinaMountainMaterial.onBeforeCompile(shader);
 const source=shader.fragmentShader;
 const correction=source.indexOf('minFacing-dot(normal,eye)');
 assert.ok(correction>0&&correction<source.indexOf('#include <lights_fragment_begin>'));
 const attenuation=source.indexOf('reflectedLight.directSpecular*=');
 assert.ok(attenuation>source.indexOf('#include <lights_fragment_end>'));
 assert.ok(attenuation<source.indexOf('vec3 totalSpecular'));
});
