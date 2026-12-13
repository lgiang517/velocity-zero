import * as THREE from 'three';
import {BARRIER} from './road-boundaries.js';

// Folded steel follows the same stations, clearances and abutments as
// the collision rail, including the wider section on the sea crossing.
const profile=[
  [.07,0,.46],[.01,.08,.60],[-.07,.21,.84],[-.07,.31,1],
  [.011,.50,.52],[-.07,.69,.80],[-.07,.79,1],[.01,.94,1],[.07,1,.90]
];
export function steelRail(track,side,gates=[]){
 const pos=[],color=[],idx=[],n=profile.length;
 // End each fixed rail at the gate posts, even between road samples.
 const stations=gates.length?track.samples.filter(q=>!gates.some(g=>q.s>=g.from&&q.s<=g.to)):track.samples;
 for(const {from,to} of gates)stations.push(track.sample(from),{...track.sample(to),restart:true});
 if(gates.length)stations.sort((a,b)=>a.s-b.s);
 for(const [i,q] of stations.entries()){
  for(const [j,[offset,t,shade]] of profile.entries()){
   const d=side*(q.barrierOffset+offset*BARRIER.halfThickness/.07);
   pos.push(q.p.x+q.right.x*d,q.p.y+THREE.MathUtils.lerp(BARRIER.bottom,BARRIER.top,t),q.p.z+q.right.z*d);
   color.push(shade,shade,shade);
   if(!i||!j||q.restart)continue;
   const b=i*n+j,a=b-n;
   idx.push(a-1,b-1,a,a,b-1,b);
  }
 }
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
 g.setIndex(idx);g.computeVertexNormals();
 return g;
}

// Gravel gets denser at the foot of the posts. Use the road's existing
// aggregate texture, and normalized lateral distance across wider shoulders.
export function shoulderMaterial(aggregate,wet){
 const mat=new THREE.MeshStandardMaterial({bumpMap:aggregate,bumpScale:.024,roughness:.96});
 mat.onBeforeCompile=shader=>{
  shader.uniforms.vergeWet=wet;
  shader.vertexShader='varying vec2 vShoulder;\n'+shader.vertexShader.replace('#include <uv_vertex>',
   '#include <uv_vertex>\nvShoulder=uv;');
  shader.fragmentShader='varying vec2 vShoulder;uniform float vergeWet;\n'+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float grit=texture2D(bumpMap,vBumpMapUv*.42).r-.54;
   float dirt=texture2D(bumpMap,vBumpMapUv*.032).r-.54;
   float edge=smoothstep(.03,.93,vShoulder.x+grit*.68+dirt*.62);
   vec3 shoulder=mix(vec3(.075,.072,.067),vec3(.21,.177,.122),edge);
   float post=length(vec2(vShoulder.x-.8,mod(vShoulder.y+3.5,7.)-3.5)*vec2(1.8,1.));
   diffuseColor.rgb=shoulder*(.88+grit*2.1+dirt*1.25)*(.52+.48*smoothstep(.04,.55,post))*(1.-vergeWet*.42);`);
 };
 return mat;
}
