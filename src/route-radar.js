// Heading-up projection. +Z is forward and +road.right is left on the screen.
// Sample the nearby ribbon, not a whole 16 km loop shrunk to a few pixels.
export function radarPoint(origin,p,scale){
 const x=p.x-origin.p.x,z=p.z-origin.p.z;
 return [110-(x*origin.right.x+z*origin.right.z)*scale,
         125-(z*origin.right.x-x*origin.right.z)*scale];
}

export function drawRadar(canvas,track,player,opponents,traffic,finishS,note){
 const ctx=canvas.getContext('2d'),origin=track.sample(player.s);
 const scale=.49-Math.min(80,Math.abs(player.u))*.0013;
 ctx.setTransform(canvas.width/220,0,0,canvas.height/180,0,0);
 ctx.clearRect(0,0,220,180);
 const project=p=>radarPoint(origin,p,scale);
 const samples=track.samples,count=track.count,step=track.step;
 const road=(a,b,color,width)=>{
  if(b<=a)return;
  ctx.beginPath();
  ctx.moveTo(...project(track.sample(a).p));
  for(let i=Math.floor(a/step)+1;i*step<b;i+=2){
   ctx.lineTo(...project(samples[(i%count+count)%count].p));
  }
  ctx.lineTo(...project(track.sample(b).p));
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
 };
 ctx.lineCap='round';ctx.lineJoin='round';
 const horizon=Math.min(player.s+490,finishS);
 road(player.s-100,horizon,'#07111acc',14);
 road(player.s-100,horizon,'#718384',8);
 road(player.s,horizon,'#fff7dd',8);
 if(note)road(Math.max(player.s,note.startS),Math.min(horizon,note.endS),note.brake?'#ff542e':'#ffb352',8);
 function dot(car,r,color){
  let delta=car.s-player.s;
  if(Math.abs(delta)>track.length/2)delta-=Math.sign(delta)*track.length;
  if(delta< -105||delta>490)return;
  const [x,y]=project(track.point(car.s,car.d));
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
  ctx.strokeStyle='#12222a';ctx.lineWidth=2;ctx.stroke();
 }
 for(const o of traffic)dot(o.p,3,'#c2d4d4');
 for(const o of opponents)dot(o.p,5,'#f76d41');
 if(finishS-player.s<490){
  const [x,y]=project(track.sample(finishS).p);
  for(let i=0;i<5;i++)for(let j=0;j<2;j++){
   ctx.fillStyle=(i+j)%2?'#fff':'#12222a';ctx.fillRect(x-10+4*i,y+4*j,4,4);
  }
 }
 ctx.save();ctx.translate(110-player.d*scale,125);ctx.rotate(-player.yaw);
 ctx.beginPath();ctx.moveTo(0,-13);ctx.lineTo(-9,10);ctx.lineTo(0,6);ctx.lineTo(9,10);ctx.closePath();
 ctx.lineWidth=4;ctx.strokeStyle='#0c242c';ctx.stroke();ctx.fillStyle='#62ffe0';ctx.fill();ctx.restore();
}
