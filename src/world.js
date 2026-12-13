import {createTireEffects} from './tire-effects.js';
import {sampleRouteWeather} from './route-weather.js';
import {buildRouteSigns} from './route-signs.js';
import {buildCurveSigns} from './curve-signs.js';
import {RoadLighting} from './road-lighting.js';
import {addRoadChunks} from './world-chunks.js';
import {buildChinaTerrain} from './china-terrain.js';
import {buildChinaBridges} from './china-bridges.js';
import {buildDukuScenery} from './duku-scenery.js';
import {loadCoastalLandmarks} from './coastal-landmarks.js';
import {renderQuality,setComposerSamples,MobileResolution} from './render-quality.js';
import {QualityBloomPass} from './quality-bloom.js';
import {VehicleReflections} from './vehicle-reflections.js';
import {SunShadows} from './lighting.js';
import {DrivingCamera} from './driving-camera.js';
import {buildCoastalScenery} from './scenery.js';
import {buildDetailedTunnel} from './structures.js';
import {tunnelPlan} from './tunnel-facilities.js';
import {steelRail,shoulderMaterial} from './roadside-detail.js';
import {BARRIER} from './road-boundaries.js';
import * as THREE from 'three';
import {buildAtmosphere,updateAtmosphere,buildCoastalOcean,createOutdoorEnvironment} from './atmosphere.js';
import {buildCoastalTerrain} from './terrain.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {clamp,damp} from './physics.js';

// A signed remainder separates positive and negative sine lobes into two
// brightness bands. Take the fractional part to keep adjacent texels independent.
function seeded(n){const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v);}
function material(color,roughness=.8,metalness=0){return new THREE.MeshStandardMaterial({color,roughness,metalness});}
const dummy=new THREE.Object3D();
function instance(scene,geometry,mat,items){if(items.length>350){const buckets=new Map();for(const item of items){const k=Math.floor(item.p.x/320)+':'+Math.floor(item.p.z/320);if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(item);}if(buckets.size>1)return [...buckets.values()].map(group=>instance(scene,geometry,mat,group));}const m=new THREE.InstancedMesh(geometry,mat,items.length);dummy.rotation.order='YXZ';items.forEach((q,i)=>{dummy.position.copy(q.p);dummy.rotation.set(q.rx||0,q.ry||0,q.rz||0);dummy.scale.set(q.x||1,q.y||1,q.z||1);dummy.updateMatrix();m.setMatrixAt(i,dummy.matrix);if(q.color)m.setColorAt(i,new THREE.Color(q.color));});m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere();m.castShadow=true;m.receiveShadow=true;scene.add(m);return m;}

export class GameWorld {
  constructor(canvas,track){
    this.track=track;this.time=0;this.wet=0;this.night=0;this.cloud=0;this.snow=0;this.rainAmount=0;this.daylightScale=1;this.weather='sunset';this.quality='balanced';this.mobileResolution=new MobileResolution();
    this.renderer=new THREE.WebGLRenderer({canvas,antialias:!matchMedia('(pointer:coarse)').matches,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,matchMedia('(pointer:coarse)').matches?1:1.5));this.renderer.setSize(canvas.clientWidth||innerWidth,canvas.clientHeight||innerHeight,false);
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=.94;this.renderer.info.autoReset=false;
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.scene=new THREE.Scene();this.scene.fog=new THREE.FogExp2('#bbac96',.00058);
    this.camera=new THREE.PerspectiveCamera(48,innerWidth/innerHeight,.1,9000);
    this.scene.add(new THREE.HemisphereLight('#bedaef','#876d5b',1.63));
    this.ambient=this.scene.children[0];
    this.sun=new THREE.DirectionalLight('#ffe2b7',3.3);this.sun.position.set(-450,450,700);this.sun.castShadow=true;this.sun.shadow.mapSize.set(2048,2048);Object.assign(this.sun.shadow.camera,{left:-28,right:28,top:28,bottom:-28,near:1,far:1400});this.sun.shadow.bias=-.00010;this.sun.shadow.normalBias=.018;this.scene.add(this.sun,this.sun.target);
    this.env=createOutdoorEnvironment(this.renderer);this.scene.environment=this.env.texture;this.vehicleReflections=new VehicleReflections(this.renderer);
    this.uniforms={time:{value:0},wet:{value:0},cloud:{value:0},night:{value:0},sunDir:{value:new THREE.Vector3(-.56,.32,.77).normalize()}};
    this.buildSky();this.buildRoad();this.buildTerrain();this.buildOcean();this.dukuScenery=buildDukuScenery(this);this.buildScenery();this.buildBridge();this.buildTunnel();this.buildSigns();this.curveSigns=buildCurveSigns(this);this.buildParticles();this.roadLighting=new RoadLighting(this);
    this.headlight=new THREE.SpotLight('#f4edce',100,95,.45,.7,1.5);this.scene.add(this.headlight,this.headlight.target);
    const target=new THREE.WebGLRenderTarget(innerWidth,innerHeight,{type:THREE.HalfFloatType,samples:2});
    this.composer=new EffectComposer(this.renderer,target);this.composer.addPass(new RenderPass(this.scene,this.camera));
    this.bloom=new QualityBloomPass(new THREE.Vector2(innerWidth,innerHeight),.18,.35,1.2);this.composer.addPass(this.bloom);this.composer.addPass(new OutputPass());
    this.cameraRig=new DrivingCamera(this.camera);this.initializedCamera=false;this.sunShadows=new SunShadows(this);this.setQuality(this.quality);
    this.landmarks=null;this.landmarksReady=loadCoastalLandmarks(this).then(x=>this.landmarks=x).catch(error=>console.warn('Coastal landmarks unavailable',error));
  }
  prepareShadows(root){this.sunShadows.prepare(root);}
  buildSky(){buildAtmosphere(this);}
  buildOcean(){buildCoastalOcean(this);}
  buildRoad(){
    const grain=new Uint8Array(256*256);
    for(let i=0;i<grain.length;i++)grain[i]=Math.round(95+seeded(i*1.73)*90);
    const aggregate=new THREE.DataTexture(grain,256,256,THREE.RedFormat);
    aggregate.magFilter=THREE.LinearFilter;aggregate.minFilter=THREE.LinearMipmapLinearFilter;aggregate.generateMipmaps=true;aggregate.needsUpdate=true;
    aggregate.wrapS=aggregate.wrapT=THREE.RepeatWrapping;aggregate.repeat.set(.25,.25);aggregate.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy());
    const length=this.track.legacyLength;
    this.tunnelPlan=tunnelPlan(length*.22,length*.26);
    const {start,end,passages}=this.tunnelPlan;
    this.roadState=new THREE.Vector3(0,this.track.length,0);
    const roadMat=new THREE.MeshStandardMaterial({roughness:.9,metalness:.015,bumpMap:aggregate,bumpScale:.016});
    roadMat.onBeforeCompile=shader=>{
      shader.uniforms.uTunnel={value:new THREE.Vector2(start,end)};
      shader.uniforms.uWet=this.uniforms.wet;shader.uniforms.uRoadState={value:this.roadState};
      shader.uniforms.uNoise=this.uniforms.cloudDensity;shader.uniforms.uHorizon=this.uniforms.horizon;
      shader.vertexShader='attribute float roadWidthMix;varying float vRoadWidth;varying vec2 vRoad;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvRoad=uv;vRoadWidth=roadWidthMix;');
      shader.fragmentShader=`varying float vRoadWidth;varying vec2 vRoad;uniform float uWet;
        uniform vec3 uRoadState,uHorizon;uniform vec2 uTunnel;uniform sampler2D uNoise;
        float lineCoverage(float offset,float radius,float pixel){
          return min(clamp((radius-abs(offset))/pixel+.5,0.,1.),2.*radius/pixel);
        }
      `+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        // Filter grain and repairs with the same mip chains as the existing relief and clouds.
        float grain=(texture2D(bumpMap,vBumpMapUv).r-.55)*(1.-smoothstep(.035,.14,fwidth(vRoad.y)));
        vec2 patchField=texture2D(uNoise,vRoad*vec2(.043,.014)).rg;
        vec2 aggregateField=texture2D(uNoise,vRoad*vec2(.21,.081)).rg;
        vec3 asphalt=vec3(.055,.061,.066)+grain*.091+(patchField.r-.5)*.049+(aggregateField.g-.5)*.012;
        // Integrate subpixel paint coverage; MSAA only filters geometry silhouettes.
        float roadPixel=max(fwidth(vRoad.x),.001);
        float edge=lineCoverage(abs(vRoad.x)-mix(7.65,13.1,vRoadWidth),.064,roadPixel);
        float center=lineCoverage(abs(vRoad.x)-.12,.039,roadPixel)*(1.-smoothstep(.1,.8,vRoadWidth));
        float alongPixel=max(fwidth(vRoad.y),.001),dashPhase=mod(vRoad.y,13.);
        float dash=clamp((dashPhase-5.)/alongPixel+.5,0.,1.)*clamp((13.-dashPhase)/alongPixel+.5,0.,1.);
        dash=mix(dash,8./13.,smoothstep(3.,13.,alongPixel));
        float lane1=lineCoverage(abs(vRoad.x)-mix(3.85,9.35,vRoadWidth),.06,roadPixel);
        float lane2=lineCoverage(abs(vRoad.x)-mix(2.1,5.6,vRoadWidth),.06,roadPixel)*smoothstep(.1,.9,vRoadWidth);
        float innerEdge=lineCoverage(abs(vRoad.x)-1.85,.064,roadPixel)*smoothstep(.85,1.,vRoadWidth);
        edge=max(edge,innerEdge);float lane=max(lane1,lane2)*dash;
        float repair=smoothstep(.666,.69,patchField.r);
        float seam=(1.-smoothstep(.004,.014,abs(patchField.r-.68)))*(1.-smoothstep(.035,.15,roadPixel));
        float laneWidth=mix(3.825,3.75,vRoadWidth);
        float wheel=abs(mod(abs(vRoad.x)-1.85*vRoadWidth,laneWidth)-.5*laneWidth);
        float polished=(1.-smoothstep(.04,.45,abs(wheel-.83)))*(.62+patchField.g*.38);
        asphalt*=1.-seam*.35-repair*.19-polished*.22;
        float paint=clamp(.91+grain*.55+(aggregateField.g-.5)*.17,0.,1.);
        asphalt=mix(asphalt,vec3(.75,.77,.73),max(edge,lane)*paint);
        asphalt=mix(asphalt,vec3(.96,.62,.155),center*paint);
        // VehiclePhysics uses continuous s. Select the nearest lap for each fragment
        // so the water patch ahead also lines up while crossing the start line.
        float s=vRoad.y+uRoadState.y*floor((uRoadState.x-vRoad.y)/uRoadState.y+.5);
        float waterLine=sin(s*.078)+(aggregateField.r-.5)*.56+(patchField.g-.5)*.21;
        float basin=smoothstep(.35,.65,patchField.r+(aggregateField.g-.5)*.19-.05*polished);
        float puddle=smoothstep(.7,.83,uWet)*smoothstep(.74,.94,waterLine)*(.12+.88*basin);
        float marking=max(max(edge,lane),center);
        diffuseColor.rgb=asphalt*(1.-uWet*mix(.37,.12,marking));`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        float dry=mix(.90-.12*polished,.49,marking);
        float dampRoad=.24+.17*aggregateField.r-.08*polished;
        roughnessFactor=mix(mix(dry,dampRoad,uWet),.14,puddle);`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        normal=normalize(mix(normal,nonPerturbedNormal,puddle*.91));`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float grazing=1.-abs(dot(normal,normalize(vViewPosition)));
        float sheen=puddle*(.055+.20*grazing*grazing)*(1.-marking*.86)*(1.-uRoadState.z);
        outgoingLight+=uHorizon*sheen;
        float bore=smoothstep(0.,6.,min(vRoad.y-uTunnel.x,uTunnel.y-vRoad.y));
        if(bore>0.){
          float lamp=.5+.5*cos((vRoad.y-uTunnel.x-2.)*.523599);
          outgoingLight+=diffuseColor.rgb*vec3(.92,.98,1.)*bore*(.27+.16*lamp);
        }
        #include <opaque_fragment>`);
    };
    addRoadChunks(this.scene,this.track.roadRibbon(-8.4,8.4,.025),roadMat,{name:'Driving surface'});
    const gravel=shoulderMaterial(aggregate,this.uniforms.wet);
    for(const side of[-1,1]){
      const shoulder=this.track.ribbon(side<0?-10.3:8.4,side<0?-8.4:10.3,0);
      const uv=shoulder.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setX(i,side<0?1-i%2:i%2);
      addRoadChunks(this.scene,shoulder,gravel,{name:'Road shoulder'});
      // Continuous drainage and the painted boundary keep the carriageway readable at speed.
      const drain=new THREE.Mesh(this.track.ribbon(side*9.05-.12,side*9.05+.12,.012),material('#384441'));addRoadChunks(this.scene,drain.geometry,drain.material,{name:'Road drainage',receive:false});
    }
    const studs=[];
    for(let s=0;s<this.track.length;s+=12){const q=this.track.sample(s);for(const d of[-7.68,...(q.medianHalfWidth>0?[]:[0]),7.68])studs.push({p:this.track.point(s,(d===0?0:Math.sign(d)*(7.68+(13.13-7.68)*q.widthMix)),.052),x:.095,y:.045,z:.13,ry:q.heading,color:d===0?'#e9bb66':'#dddccb'});}
    instance(this.scene,new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:0xffffff,roughness:.32,metalness:.12,emissive:'#bb7d33',emissiveIntensity:.10}),studs);
    const posts=[],reflectors=[];
    const steel=new THREE.MeshStandardMaterial({color:'#b2b7b8',metalness:.62,roughness:.44,side:THREE.DoubleSide,vertexColors:true});
    for(const side of [-1,1])addRoadChunks(this.scene,steelRail(this.track,side,passages),steel,{name:'Continuous guardrail',shadow:true});
    for(let s=0;s<this.track.length;s+=7){
     if(passages.some(g=>s>g.from-.2&&s<g.to+.2))continue;
     const q=this.track.sample(s);for(const side of[-1,1]){
      posts.push({p:this.track.point(s,this.track.roadLateral(s,side*(BARRIER.offset+.06)),.46),x:.13,y:.92,z:.15,ry:q.heading});
      if((s<start||s>end)&&Math.round(s/7)%2===0)reflectors.push({p:this.track.point(s,this.track.roadLateral(s,side*(BARRIER.offset-.11)),.84),x:.04,y:.1,z:.13,ry:q.heading,color:side<0?'#f4e8c4':'#f58542'});
    }}
    instance(this.scene,new THREE.BoxGeometry(1,1,1),material('#5e6760',.45,.65),posts);
    instance(this.scene,new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:'#fff3cb',emissive:'#dd9f56',emissiveIntensity:.35}),reflectors);
  }
  buildTerrain(){buildCoastalTerrain(this);if(this.track.legacyTrack)buildChinaTerrain(this);}
  buildScenery(){buildCoastalScenery(this);}
  buildBridge(){this.chinaBridges=buildChinaBridges(this);}
  buildTunnel(){buildDetailedTunnel(this);}
  buildSigns(){this.routeSigns=buildRouteSigns(this);}
  buildRain(){
    const positions=new Float32Array(900*6);
    // Both vertices share a head position so a wrapped drop never stretches across the sky.
    for(let i=0;i<900;i++){
      const x=seeded(i+2)*100,y=seeded(i+5)*34,z=seeded(i+9)*100;
      positions.set([x,y,z,x,y,z],i*6);
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
    const streaks=new THREE.LineBasicMaterial({color:'#bed0c8',transparent:true,opacity:.35,depthWrite:false});
    streaks.onBeforeCompile=shader=>{
      shader.uniforms.uRainTime=this.uniforms.time;
      shader.vertexShader='uniform float uRainTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        vec3 origin=modelMatrix[3].xyz;
        vec3 wind=vec3(-4.,-22.,0.);
        vec3 offset=vec3(50.,6.,50.);
        vec3 transformed=mod(position+uRainTime*wind-origin+offset,vec3(100.,34.,100.))-offset;
        float fade=smoothstep(1.5,5.,length(transformed+origin-cameraPosition));
        transformed+=float(gl_VertexID%2)*wind*.046*fade;`);
    };
    this.rain=new THREE.LineSegments(geometry,streaks);
    this.rain.frustumCulled=false;this.rain.visible=false;this.scene.add(this.rain);
  }
  updateRain(position){
    const rain=this.rainAmount*(1-THREE.MathUtils.smoothstep(this.tunnelAmount,.02,.6));
    this.rain.visible=rain>.08;
    if(!this.rain.visible)return;
    this.rain.position.copy(position);this.rain.material.opacity=rain*.32;
    this.rain.geometry.setDrawRange(0,Math.round((this.renderBudget?.pixelRatio<=1?500:900)*rain)*2);
  }
  buildParticles(){
    const count=250,positions=new Float32Array(count*3),colors=new Float32Array(count*3);this.particleLife=new Float32Array(count);this.particleVelocity=new Float32Array(count*3);this.particleCursor=0;
    this.particleGeometry=new THREE.BufferGeometry();this.particleGeometry.setAttribute('position',new THREE.BufferAttribute(positions,3));this.particleGeometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    this.particles=new THREE.Points(this.particleGeometry,new THREE.PointsMaterial({size:.12,vertexColors:true,transparent:true,opacity:.7,depthWrite:false,blending:THREE.AdditiveBlending}));this.particles.frustumCulled=false;this.scene.add(this.particles);
    // Sparks keep their bright core, but no longer expose square point corners.
    this.particles.material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nfloat sparkEdge=1.-smoothstep(.12,.5,length(gl_PointCoord-.5));diffuseColor.a*=sparkEdge;if(diffuseColor.a<.01)discard;');};
    this.tireEffects=createTireEffects(this.track,{coarse:matchMedia('(pointer:coarse)').matches});this.scene.add(this.tireEffects.root);
    this.buildRain();
    const flakes=new Float32Array(450*3);for(let i=0;i<450;i++)flakes.set([(seeded(i+7)-.5)*70,seeded(i+41)*30,(seeded(i+88)-.5)*70],i*3);const snowGeometry=new THREE.BufferGeometry();snowGeometry.setAttribute('position',new THREE.BufferAttribute(flakes,3));this.snowParticles=new THREE.Points(snowGeometry,new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uTime:this.uniforms.time,uSnow:{value:0}},vertexShader:'uniform float uTime;void main(){vec3 p=position;p.y=mod(p.y-uTime*3.1,30.)-4.;p.x+=sin(uTime*.7+p.z)*.8;vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(38./max(1.,-mv.z),1.3,4.);}',fragmentShader:'uniform float uSnow;void main(){float a=1.-smoothstep(.18,.5,length(gl_PointCoord-.5));gl_FragColor=vec4(.88,.93,1.,a*uSnow*.8);}'}));this.snowParticles.frustumCulled=false;this.snowParticles.visible=false;this.scene.add(this.snowParticles);
    const markGeo=new THREE.BufferGeometry();this.skidPositions=new Float32Array(1600*6);markGeo.setAttribute('position',new THREE.BufferAttribute(this.skidPositions,3));this.skids=new THREE.LineSegments(markGeo,new THREE.LineBasicMaterial({color:'#182123',transparent:true,opacity:.45}));this.skids.frustumCulled=false;this.scene.add(this.skids);this.skidCursor=0;this.lastSkids=null;
  }
  emit(p,color,count=8){const positions=this.particleGeometry.attributes.position.array,colors=this.particleGeometry.attributes.color.array,col=new THREE.Color(color);for(let j=0;j<count;j++){const i=this.particleCursor++%this.particleLife.length;positions.set([p.x,p.y+.3,p.z],i*3);colors.set([col.r,col.g,col.b],i*3);this.particleLife[i]=.5+Math.random()*.5;this.particleVelocity.set([(Math.random()-.5)*7,Math.random()*4,(Math.random()-.5)*7],i*3);}this.particleGeometry.attributes.color.needsUpdate=true;}
  setQuality(value){this.quality=value;this.mobileResolution.reset();this.resize();}
  trackFrameTime(dt,active){
    const enabled=active&&this.quality==='balanced'&&matchMedia('(pointer:coarse)').matches;
    if(this.mobileResolution.sample(dt,enabled))this.resize();
  }
  resize(){
    const canvas=this.renderer.domElement,width=Math.max(1,canvas.clientWidth),height=Math.max(1,canvas.clientHeight);
    const budget=renderQuality(this.quality,{coarse:matchMedia('(pointer:coarse)').matches,dpr:devicePixelRatio,maxSamples:this.renderer.capabilities.maxSamples,width,height});
    budget.resolutionScale=this.quality==='balanced'&&matchMedia('(pointer:coarse)').matches?this.mobileResolution.scale:1;budget.pixelRatio*=budget.resolutionScale;
    this.quality=budget.name;this.renderBudget=budget;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.bloom.enabled=budget.bloomScale>0;this.bloom.resolutionScale=budget.bloomScale||.5;
    this.renderer.shadowMap.enabled=budget.shadowSize>0;this.sunShadows.setQuality(budget);
    setComposerSamples(this.composer,budget.samples);
    this.camera.aspect=width/height;this.camera.updateProjectionMatrix();this.renderer.setPixelRatio(budget.pixelRatio);this.renderer.setSize(width,height,false);
    this.composer.setPixelRatio(budget.pixelRatio);this.composer.setSize(width,height);
  }
  update(dt,player,car,mode='menu',cameraMode=0,assists=true){
    this.reflectionCar=car;this.reflectionDt=dt;this.reflectionInside=cameraMode===1&&mode!=='menu';
    this.time+=dt;this.uniforms.time.value=this.time;
    this.tunnelAmount=damp(this.tunnelAmount,this.track.inTunnel(player.s)?1:0,3,dt);
    this.roadState.set(player.s,this.track.length,this.tunnelAmount);
    let targetWet=this.weather==='rain'?.7:this.weather==='storm'?1:0,targetNight=this.weather==='night'?1:this.weather==='storm'?.55:0;
    if(this.weather==='dynamic'){targetWet=clamp(Math.sin(this.time/60)*.9,0,1);targetNight=(Math.sin(this.time/110-.8)+1)*.42;}
    const routeWeather=sampleRouteWeather(this.track,player.s,{mode:this.weather,wet:targetWet,night:targetNight},this.time);this.routeWeather=routeWeather;
    this.wet=damp(this.wet,routeWeather.wet,.45,dt);this.night=damp(this.night,routeWeather.night,.7,dt);this.cloud=damp(this.cloud,routeWeather.cloud,.7,dt);this.snow=damp(this.snow,routeWeather.snow,.7,dt);this.rainAmount=damp(this.rainAmount,routeWeather.rain,.7,dt);this.daylightScale=damp(this.daylightScale,routeWeather.daylightScale,.7,dt);
    this.uniforms.wet.value=this.wet;this.uniforms.night.value=this.night;this.uniforms.cloud.value=this.cloud;
    const daylight=this.weather==='dynamic'?1-this.night:this.weather==='clear'?1:0;
    this.uniforms.daylight.value=damp(this.uniforms.daylight.value,daylight,1.5,dt);
    this.scene.fog.density=damp(this.scene.fog.density,routeWeather.fog,.7,dt);
    updateAtmosphere(this,mode==='menu');
    this.bloom.strength=mode==='menu'?.065:.16;
    this.buildingMaterial.emissiveIntensity=.05+this.night*.9;this.lampMaterial.emissiveIntensity=.08+this.night*3.2;
    const q=this.track.sample(player.s);car.root.position.copy(q.p);car.root.position.y+=.025;car.root.rotation.set(-Math.asin(q.slope),q.heading+player.yaw,0,'YXZ');
    const pos=car.root.position,forward=new THREE.Vector3(Math.sin(q.heading+player.yaw),0,Math.cos(q.heading+player.yaw));
    car.root.position.addScaledVector(q.right,player.d);car.grounding?.update(player.s,player.d,player.yaw,{night:this.night,quality:this.quality});car.setWetness(this.wet);car.setLighting?.({night:this.night,tunnel:this.tunnelAmount,wet:this.wet});if(car.brakeGlow)car.brakeGlow.intensity*=.06+this.night*.50;
    this.headlight.position.copy(pos).addScaledVector(forward,2).add(new THREE.Vector3(0,.7,0));this.headlight.target.position.copy(pos).addScaledVector(forward,50);this.headlight.intensity=10+Math.max(this.night,this.tunnelAmount,this.wet*.35)*200;
    this.tunnelFill.position.copy(this.track.point(player.s+9,0,6));this.tunnelFill.intensity=this.tunnelAmount*230;
    this.tunnelFill2.position.copy(this.track.point(player.s-13,0,5));this.tunnelFill2.intensity=this.tunnelAmount*160;
    if(!this.initializedCamera)this.cameraRig.reset();
    this.cameraRig.update(dt,car,player,q,mode,cameraMode,this.groundHeight);this.initializedCamera=true;this.updateVegetationLod?.(this.camera);this.landmarks?.update(this.camera,this.quality);this.neighborhood?.update(this.camera,this.time,this.quality);this.sunShadows.update();
    this.roadLighting.update(dt,pos,this.night);
    this.updateRain(pos);
    this.snowParticles.visible=this.snow>.03;this.snowParticles.position.copy(pos);this.snowParticles.material.uniforms.uSnow.value=this.snow;this.snowParticles.geometry.setDrawRange(0,Math.round((this.renderBudget?.pixelRatio<=1?240:450)*this.snow));
    for(const rotor of this.turbines)rotor.rotation.z+=dt*.34;
    const a=this.particleGeometry.attributes.position.array;for(let i=0;i<this.particleLife.length;i++){if(this.particleLife[i]>0){this.particleLife[i]-=dt;this.particleVelocity[i*3+1]-=dt*9;for(let j=0;j<3;j++)a[i*3+j]+=this.particleVelocity[i*3+j]*dt;}else a[i*3+1]=-50;}this.particleGeometry.attributes.position.needsUpdate=true;
    const lockedWheels=!assists&&player.brake>.85&&Math.abs(player.u)>18;
    if(mode==='race'&&player.u>15&&(player.slip>.10||lockedWheels)){
      const marks=[this.track.point(player.s-1.35,player.d-.8,.06),this.track.point(player.s-1.35,player.d+.8,.06)];if(this.lastSkids)for(let i=0;i<2;i++){const k=this.skidCursor++%1600;this.skidPositions.set([...this.lastSkids[i].toArray(),...marks[i].toArray()],k*6);}this.lastSkids=marks;this.skids.geometry.attributes.position.needsUpdate=true;
    }else this.lastSkids=null;
    this.tireEffects.update(dt,{player,car,active:mode==='race',wet:this.wet,night:this.night,tunnel:this.tunnelAmount,lockedWheels});
  }
  render(){this.renderer.info.reset();if(this.reflectionCar)this.vehicleReflections.update(this,this.reflectionCar,this.reflectionDt,this.reflectionInside);if(this.quality==='low')this.renderer.render(this.scene,this.camera);else this.composer.render();}
}


