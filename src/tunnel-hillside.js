import * as THREE from 'three';
import {terrainMaterial} from './terrain.js';
import {mountainNoise} from './china-mountain-material.js';
import {LANDMARK_SITES} from './coastal-landmarks.js';

const {clamp,lerp,smoothstep}=THREE.MathUtils;

// At the approach outcrop the existing hillside falls away under the
// downslope edge of the scanned rock. Carry the bedrock out to its footprint.
function approachShelf(world,start,positions,indices){
 const site=LANDMARK_SITES.find(o=>o.s<start&&o.s>start-100);
 if(!site||!world.groundHeight)return;
 const origin=world.track.point(site.s,site.d),heading=world.track.sample(site.s).heading+site.turn;
 const cos=Math.cos(heading),sin=Math.sin(heading),top=world.groundHeight(origin.x,origin.z);
 for(let i=-6;i<=6;i++)for(let j=-9;j<=9;j++){
  const across=j*1.7,along=i*1.7;
  const x=origin.x+across*cos+along*sin,z=origin.z+along*cos-across*sin;
  const edge=smoothstep(Math.hypot(across/11,along/6.4),1.05,1.38);
  const level=top+.03*across+.6*mountainNoise(x/4,z/5);
  const a=positions.length/3;
  positions.push(x,lerp(level,world.groundHeight(x,z)-5,edge),z);
  if(i<6&&j<9)indices.push(a,a+19,a+1,a+1,a+19,a+20);
 }
}

// One open-bottom terrain patch. At each end its boundary runs up the
// back of the portal, across the lintel and down into the opposite verge.
export function buildTunnelHillside(world,start,end){
 const {track,scene}=world,positions=[],indices=[];
 const inset=.65,span=end-start-2*inset,rows=Math.ceil(span/2.5);
 const half=28,stride=half*2+1;
 for(let i=0;i<=rows;i++){
  const t=i/rows,depth=Math.min(t,1-t)*span;
  const open=smoothstep(depth,0,20),rise=smoothstep(depth,0,12)*.33+smoothstep(depth,0,52)*.67;
  for(let j=-half;j<=half;j++){
   const n=Math.abs(j),side=Math.sign(j),crown=Math.min(1,n/7);
   const jamb=clamp((n-7)/5,0,1),flank=Math.max(0,(n-12)/(half-12));
   // The inside of the tightest turn has a 64 m radius. Keep that slope
   // shorter than the outside one so its contour lines never fold back.
   const width=side>0?54:88;
   const d=side*lerp(15.2*crown+jamb*(.12+8*open),width,flank);
   // Let the flanks reach around the entrances, with a wider uphill cut.
   const apron=(side>0?51:37)*smoothstep(flank,0,.58);
   const s=lerp(start+inset-apron,end-inset+apron,t);
   const p=track.point(s,d),{x,y,z}=p;
   const ridge=mountainNoise(x/55,z/42),fold=mountainNoise((x+.45*z)/14,z/27);
   const detail=mountainNoise(x/5,z/5);
   const relief=18+22*ridge+11*(fold-.5)+3*(detail-.5)+d*.14;
   p.y+=13.8+rise*relief;
   // The outer edge is buried beneath the existing terrain. The inner
   // edge stays inside the concrete wall's 15.6 x 14.2 m outline.
   const skirt=1-(1-smoothstep(flank,0,1))*(1-jamb*(1-open));
   if(skirt>0){
    const ground=world.groundHeight?.(x,z)??y-2;
    p.y=lerp(p.y,ground-6,skirt);
   }
   positions.push(x,p.y,z);
  }
 }
 for(let i=0;i<rows;i++)for(let j=0;j<stride-1;j++){
  const a=i*stride+j,b=a+stride;
  indices.push(a,b,a+1,a+1,b,b+1);
 }
 approachShelf(world,start,positions,indices);
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingSphere();
 const hill=new THREE.Mesh(geometry,terrainMaterial());
 hill.name='Mountain pass tunnel overburden';
 hill.castShadow=true;hill.receiveShadow=true;
 scene.add(hill);
 return hill;
}
