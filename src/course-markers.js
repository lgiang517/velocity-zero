import * as THREE from 'three';

// Trackside timing flags and a physical finish line. One atlas, one draw call,
// no light sources or per-frame geometry rebuilds. The posts sit outside rails.
export function createCourseMarkers(){
 const canvas=document.createElement('canvas');
 canvas.width=1024;canvas.height=512;
 const ctx=canvas.getContext('2d');
 const ink='#101f28',orange='#ff742f',ivory='#fffce4';
 function checkers(x,y,n,m,side){
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){
   ctx.fillStyle=(i+j)%2?ivory:ink;ctx.fillRect(x+side*i,y+side*j,side,side);
  }
 }
 ctx.fillStyle=ink;ctx.fillRect(0,0,1024,512);
 ctx.fillStyle=orange;ctx.fillRect(0,0,1024,9);ctx.fillRect(0,118,1024,10);
 checkers(16,16,8,4,24);checkers(816,16,8,4,24);
 ctx.textAlign='center';ctx.fillStyle=ivory;ctx.font='italic 900 95px Arial, sans-serif';ctx.fillText('FINISH',512,97);
 for(let i=0;i<4;i++){
  const x=i*128;
  ctx.fillStyle=orange;ctx.fillRect(x,128,128,384);
  ctx.fillStyle=ink;ctx.font='900 74px Impact, sans-serif';ctx.fillText('0'+(i+1),x+64,223,116);
  ctx.font='italic 900 42px Arial, sans-serif';ctx.fillText('V/Z',x+64,304);
  checkers(x,384,4,4,32);
 }
 checkers(512,128,32,3,16);
 ctx.fillStyle=orange;ctx.fillRect(512,200,180,180);
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
 map.anisotropy=4;map.wrapS=map.wrapT=THREE.ClampToEdgeWrapping;
 const material=new THREE.MeshBasicMaterial({map,side:THREE.DoubleSide});
 const mesh=new THREE.Mesh(new THREE.BufferGeometry(),material);
 mesh.name='Roadside timing flags';mesh.visible=false;

 function build(track,finishS,gates){
  const positions=[],uv=[];
  function quad(q,x1,y1,z1,x2,y2,z2,x,y,w,h){
   const put=(i,j)=>{
    const d=i?x2:x1,z=j?z2:z1;
    positions.push(q.p.x+q.right.x*d+q.tan.x*z,q.p.y+(j?y2:y1)+q.tan.y*z,q.p.z+q.right.z*d+q.tan.z*z);
    uv.push((x+(i?w-1:1))/1024,1-(y+(j?1:h-1))/512);
   };
   put(0,0);put(1,0);put(0,1);put(0,1);put(1,0);put(1,1);
  }
  const q=track.sample(finishS),span=q.barrierOffset+1.05,road=q.asphaltHalfWidth;
  quad(q,span+.26,5.6,0,-span-.26,8.2,0,0,0,1024,128);
  quad(q,road,.055,-.73,-road,.055,.73,512,128,512,48);
  for(const side of [-1,1]){
   const x=side*span;
   quad(q,x+.26,-.35,0,x-.26,5.6,0,528,230,54,24);
   quad(q,x+.08,-.35,-.44,x+.08,5.6,.44,740,230,54,24);
   gates.forEach((bend,index)=>{
    const gate=track.sample(bend.endS),d=side*(gate.barrierOffset+1.24);
    quad(gate,d+.067,-.48,0,d-.067,2,0,740,230,54,24);
    quad(gate,d+.61,1.45,0,d-.61,5.10,0,index*128,128,128,384);
   });
  }
  mesh.geometry.dispose();
  mesh.geometry=new THREE.BufferGeometry();
  mesh.geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  mesh.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  mesh.geometry.computeBoundingSphere();
 }
 return {mesh,build};
}
