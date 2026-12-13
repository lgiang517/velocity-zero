import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {CoastTrack} from '../src/track.js';
import {buildCoastalTerrain} from '../src/terrain.js';
import {legacySceneWorld} from '../src/legacy-world.js';
import {placeLandmarks} from '../src/coastal-landmarks.js';
import {buildTunnelHillside} from '../src/tunnel-hillside.js';

const route=new CoastTrack(),world={track:route,scene:new THREE.Scene()};
buildCoastalTerrain(world);
const coast=legacySceneWorld(world),track=coast.track,start=track.length*.22,end=track.length*.26;
const original=world.scene.children.length,mesh=buildTunnelHillside(coast,start,end);
const geometry=mesh.geometry,indices=geometry.index.array,positions=geometry.attributes.position;
const point=i=>new THREE.Vector3().fromBufferAttribute(positions,i);

test('one static terrain patch has consistently upward, non-degenerate faces',()=>{
 assert.equal(world.scene.children.length,original+1);
 assert.ok(mesh.castShadow&&mesh.receiveShadow);
 assert.ok(indices.length/3<15000);
 for(let i=0;i<indices.length;i+=3){
  const a=point(indices[i]),b=point(indices[i+1]),c=point(indices[i+2]);
  assert.ok(b.sub(a).cross(c.sub(a)).y>0,'the hillside must not fold back on tight turns');
 }
});

test('boundary edges terminate underground or within the concrete portal backs',()=>{
 const boundary=new Map();
 for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++){
  const a=indices[i+j],b=indices[i+(j+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);
  if(boundary.has(key))boundary.delete(key);else boundary.set(key,[a,b]);
 }
 const ends=[track.sample(start),track.sample(end)];
 let buried=0,portal=0;
 for(const i of new Set([...boundary.values()].flat())){
  const p=point(i);
  if(p.y<world.groundHeight(p.x,p.z)-1){buried++;continue;}
  const inside=ends.some((q,side)=>{
   const delta=p.clone().sub(q.p),forward=q.tan.clone().setY(0).normalize();
   const depth=delta.dot(forward)*(side?-1:1),d=Math.abs(delta.dot(q.right));
   return depth>.1&&depth<2&&d<15.6&&delta.y<14.2&&(d>13||delta.y>11);
  });
  assert.ok(inside,'exposed terrain edge at '+p.toArray());
  portal++;
 }
 assert.ok(buried>0&&portal>0);
});

test('road and emergency recesses stay clear under continuous mountain cover',()=>{
 const down=new THREE.Vector3(0,-1,0);
 for(let s=start+1;s<end-1;s+=4){
  const inside=s-start>40&&end-s>40;
  for(const d of [-15,-12,0,12,15]){
   const origin=track.point(s,d,90),hits=new THREE.Raycaster(origin,down,0,95).intersectObject(mesh);
   assert.ok(hits.length,'missing cover at '+s+', '+d);
   const clearance=90-hits[0].distance;
   assert.ok(clearance>(inside?25:12.5),'insufficient clearance at '+s+', '+d);
  }
 }
});

test('approach lanes, portal faces and neighbouring roads stay unobstructed',()=>{
 geometry.computeBoundingBox();
 const box=geometry.boundingBox,down=new THREE.Vector3(0,-1,0);
 const check=s=>{
  for(const d of [-10,0,10]){
   const origin=track.point(s,d,90);
   assert.equal(new THREE.Raycaster(origin,down,0,91).intersectObject(mesh).length,0,'road intrusion at '+s);
  }
 };
 for(const q of track.samples){
  if(q.s>=start&&q.s<=end)continue;
  if(q.p.x<box.min.x-11||q.p.x>box.max.x+11||q.p.z<box.min.z-11||q.p.z>box.max.z+11)continue;
  check(q.s);
 }
 for(const s of [start,end]){
  for(const d of [-15.55,-12,0,12,15.55]){
   const origin=track.point(s,d,90);
   assert.equal(new THREE.Raycaster(origin,down,0,91).intersectObject(mesh).length,0,'portal face occluded');
  }
 }
});

test('the approach rock is supported across its footprint on the downhill side',()=>{
 const file=readFileSync(new URL('../public/models/coastal-rock/coastal-rock-lods.glb',import.meta.url));
 const size=file.readUInt32LE(12),doc=JSON.parse(file.subarray(20,20+size));
 const lods=doc.meshes.map(m=>doc.accessors[m.primitives[0].attributes.POSITION]);
 const {min,max}=lods[0],footprint={x:(max[0]-min[0])*1.2,z:max[2]-min[2]};
 const site=placeLandmarks(route,world.groundHeight,footprint).find(o=>o.s===1440);
 const up=new THREE.Vector3(0,1,0),down=new THREE.Vector3(0,-1,0);
 // The footprint is irregular, so sample actual basal vertices at every LOD.
 for(const lod of lods){
  const view=doc.bufferViews[lod.bufferView],base=28+size+(view.byteOffset||0)+(lod.byteOffset||0);
  let samples=0;
  for(let i=0;i<lod.count;i++){
   const at=base+i*(view.byteStride||12),y=file.readFloatLE(at+4)*site.scale*.75;
   if(y>.2)continue;
   const point=new THREE.Vector3(file.readFloatLE(at)*site.scale*1.2,y,file.readFloatLE(at+8)*site.scale);
   point.applyAxisAngle(up,site.heading).add(site.p);
   const hit=new THREE.Raycaster(point.clone().addScaledVector(up,10),down,0,10).intersectObject(mesh)[0];
   assert.ok(hit&&hit.point.y<site.p.y+2.5,'unsupported or buried outcrop');
   samples++;
  }
  assert.ok(samples>0);
 }
});
