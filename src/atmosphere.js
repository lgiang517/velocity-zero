import {environmentAssets} from './environment-assets.js';
import * as THREE from 'three';
// Tileable density baked once. Three filtered texture reads replace the old
// full-screen eight-octave sine noise; no ray marching or extra render passes.
export function createCloudDensity(size=256){
 const data=new Uint8Array(size*size*4),sum=new Float32Array(size*size);
 let weightSum=0;
 for(let octave=0;octave<6;octave++){
  const period=4*2**octave,weight=2**(-octave*.7),grid=new Float32Array(period*period);
  for(let i=0;i<grid.length;i++){const n=Math.sin(i*127.1+octave*311.7+17)*43758.5453;grid[i]=n-Math.floor(n);}
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const px=x/size*period,py=y/size*period,ix=Math.floor(px),iy=Math.floor(py);let u=px-ix,v=py-iy;u=u*u*(3-2*u);v=v*v*(3-2*v);
   const at=(dx,dy)=>grid[((iy+dy)%period)*period+(ix+dx)%period];
   const value=(at(0,0)*(1-u)+at(1,0)*u)*(1-v)+(at(0,1)*(1-u)+at(1,1)*u)*v;
   const i=y*size+x;sum[i]+=value*weight;
   // Keep the last three octaves in GBA for independent cloud-edge detail.
   if(octave>=3)data[i*4+octave-2]=Math.round(value*255);
  }weightSum+=weight;
 }
 for(let i=0;i<size*size;i++)data[i*4]=Math.round(sum[i]/weightSum*255);
 const map=new THREE.DataTexture(data,size,size);map.wrapS=map.wrapT=THREE.RepeatWrapping;map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;map.generateMipmaps=true;map.needsUpdate=true;return map;
}
// Linear radiance. The horizon is also the fog colour seen by road and terrain.
const palette={
 dusk:new THREE.Color(.92,.435,.144),day:new THREE.Color(.42,.66,.87),
 rain:new THREE.Color(.31,.415,.49),fog:new THREE.Color(.54,.62,.64),night:new THREE.Color(.021,.045,.092),
 warm:new THREE.Color('#ffcf93'),sun:new THREE.Color('#fff3df'),overcast:new THREE.Color('#d3e5f3'),moon:new THREE.Color('#90baff'),
 diffuse:new THREE.Color('#bedaef'),cloud:new THREE.Color('#cae2ec'),starlight:new THREE.Color('#9fbaff')
};

export function updateAtmosphere(world,garage=false){
 const {scene,uniforms,ambient,sun,renderer,wet,night,cloud,tunnelAmount,daylightScale}=world;
 const day=uniforms.daylight.value,air=scene.fog.density;
 const mist=THREE.MathUtils.smoothstep(air,.0007,.0036),overcast=Math.max(wet,mist,THREE.MathUtils.smoothstep(cloud,.32,.9));
 uniforms.airDensity.value=air;
 scene.fog.color.copy(palette.dusk).lerp(palette.day,day).lerp(palette.rain,overcast).lerp(palette.fog,mist*.88).lerp(palette.night,night);
 sun.color.copy(palette.warm).lerp(palette.sun,day).lerp(palette.overcast,overcast).lerp(palette.moon,night);
 ambient.color.copy(palette.diffuse).lerp(palette.cloud,overcast).lerp(palette.starlight,night);
 // Return some skylight as the sun drops or its direct beam is scattered.
 sun.intensity=(4.3-.7*day)*(1-night*.94)*(1-overcast*.8)*daylightScale*(1-tunnelAmount*.9)*(garage?.72:1);
 ambient.intensity=(1.63-.36*day+.18*overcast)*(1-night*.75)*daylightScale*(1-tunnelAmount*.68);
 scene.environmentIntensity=.33*(1-night*.78)*(1-tunnelAmount*.60)*(1-overcast*.32);
 renderer.toneMappingExposure=1.02-.04*day+.13*night;
}

export function buildAtmosphere(world){
 world.uniforms.daylight={value:0};
 world.uniforms.horizon={value:world.scene.fog.color};
 world.uniforms.airDensity={value:world.scene.fog.density};
 world.uniforms.cloudDensity={value:createCloudDensity()};
 const mat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{...world.uniforms},
  // Rotation only, including the six reflection views. Test at far depth so
  // covered pixels skip the sky shader after opaque scenery and water.
  vertexShader:'varying vec3 vDirection;void main(){vDirection=position;gl_Position=(projectionMatrix*viewMatrix*vec4(position,0.)).xyww;}',
  fragmentShader:`varying vec3 vDirection;uniform float time,wet,night,daylight,cloud,airDensity;uniform vec3 sunDir,horizon;uniform sampler2D cloudDensity;
  void main(){
   vec3 d=normalize(vDirection);float h=max(d.y,0.);
   float sun=clamp(dot(d,sunDir),0.,1.),facing=pow(sun,6.);
   float mist=smoothstep(.0007,.0036,airDensity);
   float overcast=max(max(wet,mist),smoothstep(.32,.9,cloud));
   vec3 zenith=mix(vec3(.016,.144,.33),vec3(.022,.137,.37),daylight);
   zenith=mix(mix(zenith,vec3(.084,.14,.198),overcast),vec3(.002,.006,.024),night);
   vec3 color=mix(horizon,zenith,1.-exp(-h*mix(8.2,3.1,daylight)));
   vec3 glow=mix(vec3(1.,.371,.068),vec3(.77,.88,1.),daylight);
   color+=glow*facing*(.66-.44*daylight)*exp(-h*3.)*(1.-night)*(1.-overcast);
   vec2 plane=d.xz/max(.065,d.y+.055);
   vec2 cloudUV=plane*.16+vec2(time*.00011,0.);
   vec2 field=texture2D(cloudDensity,cloudUV).rg;
   vec4 highCloud=texture2D(cloudDensity,plane*vec2(.57,.83)+vec2(.42,time*.000035));
   float fringe=dot(highCloud.gba-.5,vec3(.54,.3,.16));
   float density=field.r+fringe*.114;
   float cover=smoothstep(.56-max(wet,cloud)*.20,.65-max(wet,cloud)*.11,density);
   cover*=smoothstep(.025,.12,h);
   // Sunward density difference gives the cloud body a shaded base and lit rim.
   float sunward=texture2D(cloudDensity,cloudUV+normalize(sunDir.xz)*.017).r;
   float lighting=clamp(.54+(density-sunward)*3.8+field.g*.18+fringe*.33,0.,1.);
   vec3 shade=mix(vec3(.17,.19,.22),vec3(.17,.29,.47),daylight);
   vec3 lit=mix(vec3(1.32,.635,.24),vec3(1.1,1.14,1.18),daylight);
   vec3 cloudColor=mix(shade,lit,lighting*lighting);
   cloudColor+=glow*facing*(1.-cover)*1.65;
   cloudColor=mix(cloudColor,vec3(.06,.11,.17)+vec3(.27,.32,.34)*lighting,overcast);
   cloudColor=mix(cloudColor,vec3(.008,.014,.027)+vec3(.025,.04,.065)*lighting,night);
   float veil=smoothstep(.55,.72,highCloud.r)*smoothstep(.06,.3,h)*.18;
   color=mix(color,lit,veil*(1.-overcast)*(1.-night));
   color=mix(color,cloudColor,cover*.97);
   float disc=smoothstep(.99991-fwidth(sun),.99994+fwidth(sun),sun);
   vec3 corona=mix(glow,vec3(.12,.23,.44),night);
   color+=(corona*(.36*pow(sun,55.)+1.1*pow(sun,620.))+mix(vec3(8.,5.5,3.),vec3(1.5,2.,3.),night)*disc)
          *(1.-overcast)*(1.-cover*.97);
   if(night>.2){
    vec2 cell=d.xz/max(.16,d.y)*260.;
    float star=fract(sin(dot(floor(cell),vec2(127.1,311.7)))*43758.5453);
    float point=1.-smoothstep(.025,.21,length(fract(cell)-.5));
    color+=smoothstep(.983,1.,star)*point*smoothstep(.12,.55,h)*night*(1.-cover)*.58;
   }
   float visibility=smoothstep(0.,.065,h)*(1.-mist*(1.-.46*smoothstep(.03,.56,h)));
   gl_FragColor=vec4(mix(horizon,color,visibility),1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
  }`});
 world.sky=new THREE.Mesh(new THREE.SphereGeometry(1,32,16),mat);world.sky.frustumCulled=false;world.sky.renderOrder=100;world.scene.add(world.sky);
}

export {buildCoastalOcean} from './ocean.js';

export function createOutdoorEnvironment(renderer){
 const generator=new THREE.PMREMGenerator(renderer);
 const env=generator.fromEquirectangular(environmentAssets.sky);
 generator.dispose();return env;
}
