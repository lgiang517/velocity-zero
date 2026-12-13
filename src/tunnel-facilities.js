import * as THREE from 'three';
import {BARRIER} from './road-boundaries.js';

// Stationing is shared with the shell cuts. Positive lateral is screen-left
// for the forward driver. The small walking arrows are read facing the wall.
export function tunnelPlan(start,end){
 const steps=96,step=(end-start)/steps;
 const passages=[15,41,72].map((bay,i)=>({
  bay,id:i+1,from:start+step*bay,to:start+step*(bay+1),s:start+step*(bay+.5)
 }));
 const cabinets=[20,61,98,138,188,229].map(x=>start+x);
 const destinations=[start,...passages.map(p=>p.s),end];
 const guides=[];
 for(let i=1;i<destinations.length;i++){
  const a=destinations[i-1],b=destinations[i],n=Math.ceil((b-a)/23);
  for(let j=0;j<n;j++){
   const s=a+(j+.5)*(b-a)/n,target=s-a<b-s?a:b;
   if(cabinets.some(c=>Math.abs(c-s)<3))continue;
   guides.push({s,target,metres:Math.round(Math.abs(target-s))});
  }
 }
 // Keep a steady visual edge at speed. Tighten spacing near portals
 // and both sides of a gate, leaving the swinging leaves clear.
 const markers=[];
 let from=start;
 for(const {from:to,to:next} of [...passages,{from:end}]){
  const intervals=Math.ceil((to-from-8)/6);
  markers.push(from+1.3);
  for(let i=0;i<=intervals;i++)markers.push(from+4+i*(to-from-8)/intervals);
  markers.push(to-1.3);
  from=next;
 }
 return {start,end,steps,passages,cabinets,guides,markers};
}

// One shared, locally drawn atlas for all lettering, pictograms and details.
function tunnelAtlas(plan){
 const width=2048,height=1024,rects={};
 const canvas=typeof document==='undefined'?null:document.createElement('canvas');
 if(canvas){canvas.width=width;canvas.height=height;}
 const c=canvas?.getContext('2d');
 function tile(key,x,y,w,h,bg,draw){
  rects[key]=[(x+2)/width,1-(y+h-2)/height,(x+w-2)/width,1-(y+2)/height];
  if(!c)return;
  c.save();c.translate(x,y);c.beginPath();c.rect(0,0,w,h);c.clip();
  c.fillStyle=bg;c.fillRect(0,0,w,h);
  c.lineCap='round';c.lineJoin='round';c.textAlign='center';c.textBaseline='middle';
  draw(w,h);c.restore();
 }
 function text(value,x,y,size,max,color='#f6fffd'){
  c.font='bold '+size+'px "PingFang SC","Microsoft YaHei",Arial,sans-serif';
  c.fillStyle=color;c.fillText(value,x,y,max);
 }
 function line(color,weight,...v){
  c.strokeStyle=color;c.lineWidth=weight;c.beginPath();c.moveTo(v[0],v[1]);
  for(let i=2;i<v.length;i+=2)c.lineTo(v[i],v[i+1]);
  c.stroke();
 }
 function disk(x,y,r,color){c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();}
 function border(w,h){
  c.strokeStyle='#d7f8e9';c.lineWidth=4;c.strokeRect(9,9,w-18,h-18);
 }
 function runner(x,y,k){
  c.save();c.translate(x,y);c.scale(k,k);
  line('white',5,5,92,5,7,53,7,53,29);
  disk(66,21,9,'white');
  line('white',11,58,36,41,57,62,66,54,91);
  line('white',9,53,40,35,34,23,46);
  line('white',9,55,39,70,53,86,49);
  line('white',10,41,58,26,76,10,76);
  c.restore();
 }
 tile('name',0,0,1024,192,'#103f40',(w,h)=>{
  border(w,h);
  c.fillStyle='#dfb368';c.fillRect(40,34,10,124);
  text('疾  风  隧  道',355,75,94,555);
  text('K A Z E    T U N N E L',351,145,37,535,'#c3ded3');
  line('#97b4af',3,665,34,665,158);
  text(Math.round(plan.end-plan.start)+' m',836,99,78,284);
 });
 tile('lights',1024,0,768,192,'#135a99',(w,h)=>{
  border(w,h);line('#fff',11,118,46,118,145);
  c.beginPath();c.ellipse(119,95,62,50,0,-Math.PI/2,Math.PI/2);c.stroke();
  for(let i=0;i<4;i++)line('#fff',8,40,77+i*22,94,58+i*22);
  text('前方隧道  开启车灯',468,73,58,505);text('TUNNEL   •   LIGHTS ON',466,139,32,490);
 });
 tile('open',1792,0,192,192,'#061e23',(w,h)=>{
  line('#175c41',39,96,38,96,143);line('#175c41',39,40,91,96,147,152,91);
  line('#5aff99',23,96,38,96,143);line('#5aff99',23,40,91,96,147,152,91);
 });
 tile('opposing',576,640,192,192,'#151a1c',()=>{
  line('#ff5347',24,45,45,147,147);line('#ff5347',24,45,147,147,45);
 });
 for(let i=0;i<3;i++)tile('exit'+(i+1),i*512,192,512,144,'#008958',(w,h)=>{
  border(w,h);runner(25,18,1.08);
  text('消防通道',315,53,60,307);text('E X I T    0'+(i+1),311,110,31,305);
 });
 tile('fire',1536,192,512,144,'#be201c',(w,h)=>{
  border(w,h);text('消  防  箱',160,55,54,253);text('F I R E',160,110,31,236);
  line('white',4,300,26,300,118);text('SOS',403,77,69,164);
 });
 tile('blade',0,336,208,208,'#00855a',(w,h)=>{border(w,h);runner(30,20,1.73);});
 tile('reel',208,336,208,208,'#cf241d',(w,h)=>{
  border(w,h);disk(95,93,58,'white');disk(95,93,42,'#b32522');disk(95,93,22,'white');
  line('white',12,41,116,41,148,148,148,153,119);line('white',13,141,103,165,100);
 });
 tile('cabinet',416,336,192,304,'#832622',(w,h)=>{
  c.fillStyle='#b83026';c.fillRect(6,6,w-12,h-12);text('消 火 栓',95,37,29,167);
  c.fillStyle='#291b1c';c.fillRect(13,61,166,177);
  for(let i=0;i<6;i++)disk(96,147,70-i*10,i%2?'#76221d':'#cc4435');
  disk(96,147,18,'#bcb199');line('#c5ad84',7,28,165,28,219,145,219,146,200);
  text('F I R E',95,271,26,155);
 });
 tile('stripe',608,336,128,304,'#ffbb27',(w,h)=>{
  for(let i=-2;i<=6;i++)line('#151d20',32,-14,i*82,142,i*82-97);
 });
 // High contrast, non-flashing fluorescent bands. Both rail faces are
 // viewed from the road, so the sign normal always points inwards.
 tile('reflector',0,640,576,144,'#101e20',(w,h)=>{
  c.fillStyle='#dfff37';c.fillRect(12,12,w-24,h-24);
  for(let x=105;x<w;x+=176)line('#162126',63,x-32,127,x+41,16);
  for(const x of [27,w-27])disk(x,h/2,7,'#798575');
 });
 const distances=[...new Set(plan.guides.map(g=>g.metres))];
 distances.forEach((m,i)=>{for(const dir of [-1,1]){
  const j=i*2+(dir===1?1:0);
  tile('walk'+dir+':'+m,768+(j%4)*320,336+Math.floor(j/4)*96,320,96,'#00744e',()=>{
   c.save();c.translate(160,0);c.scale(dir,1);runner(-148,7,.83);
   line('white',9,68,48,140,48);line('white',9,117,24,140,48,117,72);c.restore();
   text(m+' m',160,51,45,118);
  });
 }});
 const map=canvas?new THREE.CanvasTexture(canvas):null;
 if(map){map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;}
 return {rects,map};
}

export function buildTunnelFacilities(world,plan){
 const {track,scene}=world,{start,end,passages,cabinets,guides}=plan;
 const {rects,map}=tunnelAtlas(plan);
 const masonry=[],light=[],positions=[],uv=[],idx=[];
 // Local X follows the lateral axis, Z the horizontal tangent. All vertical
 // offsets are relative to the actual grade at each station.
 function box(s,d,y,w,h,l,color,lit=false,pitch=0){
  const q=track.sample(s);
  (lit?light:masonry).push({p:track.point(s,d,y),heading:q.heading,pitch,w,h,l,color});
 }
 function sign(key,s,d,y,w,h,turn,grade=0){
  const p=track.point(s,d,y),angle=track.sample(s).heading+turn;
  const dx=Math.cos(angle)*w/2,dz=-Math.sin(angle)*w/2,b=positions.length/3;
  const [u0,v0,u1,v1]=rects[key];
  for(const [x,v] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
   positions.push(p.x+x*dx,p.y+v*h/2+x*grade*w/2,p.z+x*dz);
   uv.push(x<0?u0:u1,v<0?v0:v1);
  }
  idx.push(b,b+1,b+2,b+2,b+1,b+3);
 }
 function blade(s,side,key){
  // The higher exit panels need a longer bracket to clear the arch.
  const exit=key==='blade',h=exit?4.08:3.33,d=exit?9.98:10.43;
  box(s,side*d,h,1.04,1.04,.18,'#14232a');
  box(s,side*(d+.52+11.32)/2,h,11.32-d-.52,.15,.14,'#586260');
  for(const dir of [-1,1])sign(key,s-dir*.13,side*d,h,.96,.96,dir>0?Math.PI:0);
 }
 for(const side of [-1,1]){
  const wall=-side*Math.PI/2;
  const rail=side*BARRIER.offset;
  // A thin continuous top strip bridges the spaces between warning plates.
  // Both use the static emissive batch, independent of headlight range.
  for(let i=0;i<plan.steps;i++){
   if(passages.some(p=>p.bay===i))continue;
   const step=(end-start)/plan.steps,s=start+(i+.5)*step;
   const span=track.point(s-step/2,rail).distanceTo(track.point(s+step/2,rail));
   box(s,rail,.939,.12,.054,span+.035,'#bccd63',true,-Math.asin(track.sample(s).slope));
  }
  for(const s of plan.markers){
   const slope=track.sample(s).slope;
   box(s,rail,.79,.15,.34,1.40,'#1c2524',false,-Math.asin(slope));
   sign('reflector',s,rail-side*.11,.79,1.36,.33,wall,side*slope);
  }
  for(const {s,id,from,to} of passages){
   // A closed, hinged pedestrian gate replaces the fixed rail in each bay.
   const width=track.point(from,rail).distanceTo(track.point(to,rail));
   const rate=track.sample(s).slope;
   for(const at of [from,to]){
    box(at,rail,.61,.14,1.22,.16,'#4d5f60');
    box(at,rail,1.1,.15,.18,.17,'#dfff37',true);
    box(at,rail,.78,.15,.14,.17,'#dfff37',true);
   }
   for(const y of [.38,.96])box(s,rail,y,.12,.11,width,'#bdcbbe',false,-Math.asin(rate));
   for(const x of [-.56,-.06,.06,.56])box(s+x,rail,.66,.09,.57,.09,'#9caea7');
   box(s,rail,.69,.13,.51,.55,'#17352a');
   sign('blade',s,rail-side*.08,.69,.5,.49,wall);
   // Walkable return behind the cut in the lining, terminated by fire doors.
   const q=track.sample(s),pitch=-Math.asin(q.slope);
   const span=track.point(from,side*11.6).distanceTo(track.point(to,side*11.6));
   box(s,side*13.32,.165,3.86,.19,span+.16,'#889894',false,pitch);
   box(s,side*13.32,2.68,3.86,.23,span+.26,'#485956',false,pitch);
   box(s,side*14.92,1.41,.15,2.45,span+.9,'#1b282b');
   for(const edge of [-1,1]){
    const at=edge>0?to:from;
    box(at,side*13.26,1.42,3.6,2.55,.24,'#344c4a',true);
    box(at,side*11.48,1.43,.26,2.47,.23,'#009467',true);
    box(s+edge*.51,side*14.8,1.4,.1,2.27,1.0,'#146451',true);
    box(s+edge*.51,side*14.72,1.22,.08,.075,.87,'#dee5d9',true);
   }
   box(s,side*12.42,2.52,.28,.06,span*.75,'#a7ffe7',true,pitch);
   box(s,side*11.21,3.01,.21,.82,3.22,'#162c2d',false,pitch);
   sign('exit'+id,s,side*11.075,3.01,3.04,.82,wall);
   blade(s,side,'blade');
  }
  for(const s of cabinets){
   box(s,side*11.4,1.18,.39,1.77,1.28,'#962317');
   sign('cabinet',s,side*11.19,1.18,1.14,1.7,wall);
   box(s,side*11.41,2.55,.12,1.14,.12,'#bc3f2b');
   sign('fire',s,side*11.29,2.44,2.04,.57,wall);
   blade(s,side,'reel');
  }
  for(const g of guides){
   const dir=Math.sign(g.target-g.s)*side;
   sign('walk'+dir+':'+g.metres,g.s,side*11.55,1.56,2.24,.67,wall);
  }
  for(let s=start+5;s<end-3;s+=6){
   if(passages.some(p=>Math.abs(s-p.s)<2.2)||cabinets.some(x=>Math.abs(s-x)<1.5))continue;
   box(s,side*11.54,.59,.14,.095,1.55,'#b8f5d9',true,-Math.asin(track.sample(s).slope));
  }
 }
 for(const travel of [-1,1]){
  const s=travel===1?start:end,face=travel===1?Math.PI:0;
  box(s,0,11.95,12.4,2.46,.26,'#14262d');
  sign('name',s-travel*.16,0,11.95,12.12,2.27,face);
  for(const side of [-1,1]){
   sign('stripe',s-travel*.12,side*13.37,2.6,1.66,5.15,face);
   box(s-travel*.08,side*13.37,5.32,1.69,.14,.3,'#ffad37',true);
  }
  // Two lanes per direction, as indicated by the double yellow centreline.
  for(const lane of [-5.75,-1.92,1.92,5.75]){
   const d=-travel*lane;
   box(s+travel*2,d,6.26,1.45,1.45,.25,'#111a21');
   box(s+travel*2,d,8.15,.11,3.7,.11,'#414644');
   sign(lane>0?'open':'opposing',s+travel*1.83,d,6.26,1.36,1.36,face);
   sign(lane<0?'open':'opposing',s+travel*2.17,d,6.26,1.36,1.36,face+Math.PI);
  }
  const approach=s-travel*118;
  box(approach,-travel*10.32,4.48,.22,8.98,.22,'#87999b');
  box(approach,-travel*6.11,8.6,8.64,.2,.2,'#87999b');
  box(approach,-travel*5.45,7.58,8.82,2.26,.18,'#566468');
  sign('lights',approach-travel*.12,-travel*5.45,7.58,8.64,2.16,face);
 }
 const panels=new THREE.BufferGeometry();
 panels.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 panels.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));panels.setIndex(idx);
 const signs=new THREE.Mesh(panels,new THREE.MeshBasicMaterial({map,toneMapped:false}));
 signs.name='Kaze emergency and portal signs';scene.add(signs);
 for(const [items,material,name] of [
  [masonry,new THREE.MeshStandardMaterial({roughness:.74,metalness:.14}),'Kaze recesses and cabinets'],
  [light,new THREE.MeshBasicMaterial({toneMapped:false}),'Kaze walkway lighting']
 ]){
  const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),material,items.length);
  const obj=new THREE.Object3D();
  items.forEach((item,i)=>{
   obj.position.copy(item.p);obj.rotation.set(item.pitch,item.heading,0,'YXZ');
   obj.scale.set(item.w,item.h,item.l);obj.updateMatrix();
   mesh.setMatrixAt(i,obj.matrix);mesh.setColorAt(i,new THREE.Color(item.color));
  });
  mesh.name=name;mesh.computeBoundingSphere();scene.add(mesh);
 }
 return {plan,signs};
}
