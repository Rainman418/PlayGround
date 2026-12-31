import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';
import { EffectComposer } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/OutputPass.js';
import { buildMagicalForest } from './magical-forest.js';

const canvas = document.querySelector('#world');
const MAX_PIXEL_RATIO=2;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
const isMobileQuality=matchMedia('(max-width: 700px), (pointer: coarse)').matches;
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const maxAnisotropy=Math.max(1,renderer.capabilities.getMaxAnisotropy()||1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, .1, 260);

// Selective bloom: render only the registered emissive elements into a
// reduced-resolution HDR composer, then add that glow back to the full scene.
const bloomComposer = new EffectComposer(renderer);
bloomComposer.renderToScreen = false;
bloomComposer.addPass(new RenderPass(scene,camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth,window.innerHeight),
  .56,
  .62,
  .32
);
bloomComposer.addPass(bloomPass);

// The main composer carries depth textures so the atmosphere pass can layer
// exponential mist and haze over the full scene before ACES tone mapping.
// Each ping-pong target gets its own DepthTexture (clones share texture
// sources, which would make sampling one target's depth while rendering the
// other a WebGL feedback loop).
const mainRenderTarget = new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});
mainRenderTarget.texture.name='Portal.main.color';
const finalComposer = new EffectComposer(renderer,mainRenderTarget);
finalComposer.renderTarget1.depthTexture=new THREE.DepthTexture(1,1);
finalComposer.renderTarget2.depthTexture=new THREE.DepthTexture(1,1);
finalComposer.renderTarget1.depthTexture.name='Portal.main.depthA';
finalComposer.renderTarget2.depthTexture.name='Portal.main.depthB';
finalComposer.addPass(new RenderPass(scene,camera));
const atmospherePass = new ShaderPass(new THREE.ShaderMaterial({
  uniforms:{
    tDiffuse:{value:null},tDepth:{value:finalComposer.renderTarget2.depthTexture},
    uNear:{value:camera.near},uFar:{value:camera.far},uTime:{value:0},
    uNearColor:{value:new THREE.Color('#173049')},uFarColor:{value:new THREE.Color('#0b1830')},
    uNearDensity:{value:.010},uFarDensity:{value:.006},
    uMistAmount:{value:.12},uHazeAmount:{value:.28}
  },
  vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform float uNear; uniform float uFar; uniform float uTime; uniform vec3 uNearColor; uniform vec3 uFarColor; uniform float uNearDensity; uniform float uFarDensity; uniform float uMistAmount; uniform float uHazeAmount; varying vec2 vUv;
    #include <packing>
    void main(){
      vec4 base=texture2D(tDiffuse,vUv);
      float depth=texture2D(tDepth,vUv).x;
      float dist=clamp(-perspectiveDepthToViewZ(depth,uNear,uFar),0.0,uFar);
      // Two exponential layers: low cool mist close in and deep aerial haze beyond it.
      float mistLayer=1.0-exp(-dist*uNearDensity);
      float hazeLayer=1.0-exp(-dist*uFarDensity);
      // A soft mid-distance veil adds depth separation between the layers.
      float horizon=1.0-smoothstep(0.0,0.58,abs(vUv.y-0.56));
      float drift=0.5+0.5*sin(vUv.x*5.0+vUv.y*8.0+uTime*.06);
      float veil=exp(-dist*uNearDensity*.5)*(1.0-exp(-dist*uNearDensity*.8))*(0.6+0.4*horizon);
      vec3 mistColor=uNearColor*(0.94+0.06*drift);
      vec3 col=mix(base.rgb,mistColor,mistLayer*uMistAmount);
      col=mix(col,uFarColor,hazeLayer*uHazeAmount);
      col=mix(col,mix(uNearColor,uFarColor,0.45),veil*0.08);
      gl_FragColor=vec4(col,base.a);
    }`
}));
finalComposer.addPass(atmospherePass);
// EffectComposer ping-pongs buffers between passes. Always sample the depth
// attachment of the buffer that RenderPass just rendered into, so the fog
// pass never reads and writes the same framebuffer (WebGL feedback loop).
const renderAtmospherePass=atmospherePass.render.bind(atmospherePass);
atmospherePass.render=(renderer,writeBuffer,readBuffer,deltaTime,maskActive)=>{
  atmospherePass.uniforms.tDepth.value=readBuffer.depthTexture;
  renderAtmospherePass(renderer,writeBuffer,readBuffer,deltaTime,maskActive);
};
const bloomCompositePass = new ShaderPass(new THREE.ShaderMaterial({
  uniforms:{tDiffuse:{value:null},tBloom:{value:bloomComposer.renderTarget2.texture}},
  vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`uniform sampler2D tDiffuse; uniform sampler2D tBloom; varying vec2 vUv; void main(){vec4 base=texture2D(tDiffuse,vUv); vec3 bloom=texture2D(tBloom,vUv).rgb; gl_FragColor=vec4(base.rgb+bloom,base.a);}`
}));
finalComposer.addPass(bloomCompositePass);
const finalOutputPass = new OutputPass();
finalComposer.addPass(finalOutputPass);

const bloomTargets=[];
const darkMaterial=new THREE.MeshBasicMaterial({color:'#000000'});
const bloomBackground=new THREE.Color(0x000000);
const bloomFog=new THREE.FogExp2(0x000000,0);
const emissiveMask=new Set();
const clock = new THREE.Clock();
const V = (x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const damp=(a,b,k,dt)=>THREE.MathUtils.damp(a,b,k,dt);
const random=(seed)=>{let t=seed>>>0;return()=>{t+=0x6D2B79F5;let x=t;x=Math.imul(x^x>>>15,x|1);x^=x+Math.imul(x^x>>>7,x|61);return((x^x>>>14)>>>0)/4294967296}};
const rand=random(72191);
function isBloomMaterial(material){
  if(!material||material.userData?.bloom===false)return false;
  if(material.userData?.bloom===true)return true;
  if(material.isShaderMaterial)return true;
  return !!(material.emissive&&material.emissive.getHex()!==0&&material.emissiveIntensity>=.45);
}
// -----------------------------------------------------------------------------
// Micro-detail PBR layer. All surfaces stay standard MeshStandardMaterial; a
// tileable micro map (repeated 10x-24x) is sampled through the standard shader
// chunks to add close-up pores, weave, grain, scratches and fibres without raw
// replacement shaders or external assets.
// -----------------------------------------------------------------------------
function addShaderPatch(material,key,patch){
  if(!material||material.isShaderMaterial)return material;
  const patches=material.userData.shaderPatches||(material.userData.shaderPatches=[]);
  if(patches.some(entry=>entry.key===key))return material;
  patches.push({key,patch});
  material.onBeforeCompile=(shader,renderer)=>{for(const entry of patches)entry.patch(shader,renderer)};
  material.customProgramCacheKey=()=>patches.map(entry=>entry.key).join('|');
  material.needsUpdate=true;return material;
}
function createMicroDetailTexture(kind){
  const S=256,c=document.createElement('canvas');c.width=c.height=S;const ctx=c.getContext('2d'),img=ctx.createImageData(S,S);
  const hash=(x,y,s=0)=>{let n=Math.imul((x|0)+17,s*131+23)^Math.imul((y|0)+31,s*173+41);n=Math.imul(n^(n>>>15),2246822519);n=Math.imul(n^(n>>>13),3266489917);return((n^(n>>>16))>>>0)/4294967295};
  const pnoise=(x,y,px,py,s=0)=>{const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi,u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf),w=(a,b)=>hash(((a%px)+px)%px,((b%py)+py)%py,s);const top=w(xi,yi)+(w(xi+1,yi)-w(xi,yi))*u;return top+(w(xi,yi+1)+(w(xi+1,yi+1)-w(xi,yi+1))*u-top)*v};
  const clamp01=v=>v<0?0:v>1?1:v;
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){
    const u=(x+.5)/S,v=(y+.5)/S,i=(y*S+x)*4;let lum=128,rgh=128,height=128;
    if(kind==='weave'){
      const over=Math.sin((u+v)*Math.PI*2*32),warp=Math.sin(u*Math.PI*2*32),weft=Math.sin(v*Math.PI*2*32);
      const fuzz=(pnoise(u*40,v*40,40,40,3)-.5)*34+(pnoise(u*16,v*16,16,16,7)-.5)*18;
      lum=128+over*31+(warp+weft)*9+fuzz;rgh=128+(pnoise(u*32,v*32,32,32,11)-.5)*74-over*18;height=128+over*48+fuzz*.6;
    }else if(kind==='grain'){
      const cells=(pnoise(u*34,v*34,34,34,5)-.5)*58+(pnoise(u*18,v*18,18,18,9)-.5)*32;
      const pores=Math.pow(Math.max(0,1-pnoise(u*64,v*64,64,64,17)*1.55),3)*150;
      lum=128+cells-pores+(hash(x,y,91)-.5)*10;rgh=128-pores*.45+(pnoise(u*24,v*24,24,24,23)-.5)*52;height=128+cells*.7-pores*.45;
    }else if(kind==='pores'){
      const micro=(pnoise(u*52,v*52,52,52,13)-.5)*30+(pnoise(u*116,v*116,116,116,29)-.5)*18;
      const pores=Math.pow(Math.max(0,1-pnoise(u*72,v*72,72,72,37)*1.62),4)*120;
      lum=128+micro-pores*.55;rgh=128+(pnoise(u*44,v*44,44,44,41)-.5)*44+pores*.3;height=128+micro*.8-pores*.5;
    }else if(kind==='wood'){
      const warp=pnoise(u*4,v*6,4,6,2)-.5;
      const fibre=pnoise((u+warp*.08)*10,v*58,10,58,5)-.5;
      const fine=(pnoise(u*48,v*14,48,14,7)-.5)*22;
      const knot=Math.pow(Math.max(0,1-pnoise(u*9,v*15,9,15,11)*1.7),4)*90;
      lum=128+fibre*96+fine-knot*.55;rgh=128+(pnoise(u*20,v*30,20,30,15)-.5)*56-knot*.2;height=128+fibre*86+fine-knot*.4;
    }else if(kind==='bark'){
      const warp=(pnoise(u*5,v*5,5,5,3)-.5)*1.6;
      const ridge=1-Math.abs(Math.sin((u*11+warp)*Math.PI*2));
      const fine=(pnoise(u*44,v*20,44,20,7)-.5)*34;
      lum=128+(ridge-.5)*92+fine;rgh=128+(1-ridge)*56+(pnoise(u*30,v*30,30,30,9)-.5)*30;height=128+(ridge-.5)*110+fine*.7;
    }else{
      const speck=(pnoise(u*56,v*56,56,56,19)-.5)*44+(pnoise(u*142,v*142,142,142,31)-.5)*22;
      const scratch=Math.pow(Math.max(0,1-Math.abs(Math.sin((u*3+v*5+pnoise(u*4,v*4,4,4,7)*.8)*Math.PI*2))),32)*64;
      const crack=Math.pow(Math.max(0,1-Math.abs(pnoise(u*7,v*7,7,7,43)-.5)*16),2)*58;
      lum=128+speck+scratch*.8-crack;rgh=128+(pnoise(u*30,v*30,30,30,47)-.5)*50+scratch*.35+crack*.3;height=128+speck*.8+scratch-crack;
    }
    img.data[i]=Math.round(clamp01(lum/255)*255);img.data[i+1]=Math.round(clamp01(rgh/255)*255);img.data[i+2]=Math.round(clamp01(height/255)*255);img.data[i+3]=255;
  }
  ctx.putImageData(img,0,0);
  const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.NoColorSpace;t.anisotropy=maxAnisotropy;t.needsUpdate=true;return t;
}
const microDetailTextures={};
for(const kind of ['weave','grain','pores','wood','bark','mineral'])microDetailTextures[kind]=createMicroDetailTexture(kind);
function applyMicroDetail(material,kind='mineral',repeat=12,strength=.28,roughness=.3){
  if(!material||material.isShaderMaterial||material.userData.microDetail)return material;
  const texture=microDetailTextures[kind]||microDetailTextures.mineral;
  material.userData.microDetail={kind,repeat,strength,roughness};
  material.defines={...material.defines,USE_UV:''};
  return addShaderPatch(material,`micro-${kind}`,shader=>{
    shader.uniforms.uMicroMap={value:texture};
    shader.uniforms.uMicroRepeat={value:new THREE.Vector2(repeat,repeat)};
    shader.uniforms.uMicroStrength={value:strength};
    shader.uniforms.uMicroRoughness={value:roughness};
    shader.vertexShader='uniform vec2 uMicroRepeat;\nvarying vec2 vMicroUv;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\n\tvMicroUv = uv * uMicroRepeat;');
    shader.fragmentShader='uniform sampler2D uMicroMap;\nuniform float uMicroStrength;\nuniform float uMicroRoughness;\nvarying vec2 vMicroUv;\n'+shader.fragmentShader
      .replace('#include <map_fragment>','#include <map_fragment>\n\tvec4 microTexel = texture2D(uMicroMap, vMicroUv);\n\tdiffuseColor.rgb *= mix(1.0, clamp(0.45 + microTexel.r * 1.1, 0.35, 1.65), uMicroStrength);')
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n\troughnessFactor = clamp(roughnessFactor + (microTexel.g - 0.5) * uMicroRoughness + (0.5 - microTexel.r) * uMicroRoughness * 0.35, 0.04, 1.0);');
  });
}
const mat=(color,roughness=.85,metalness=0,extra={})=>{
  const material=new THREE.MeshStandardMaterial({color,roughness,metalness,...extra});
  if(isBloomMaterial(material)){material.userData.bloom=true;emissiveMask.add(material);}
  return material;
};
const materials={
  bark:mat('#392b24',.82), barkLight:mat('#554034',.78), barkDeep:mat('#251d18',.88), leaf:mat('#203b2e',.72), leaf2:mat('#2a4934',.68), leaf3:mat('#3c5940',.66), moss:mat('#4b6647',.9), mossGlow:mat('#58c58b',.62,0,{emissive:'#35a873',emissiveIntensity:.72}), cyanGlow:mat('#77e8df',.42,0,{emissive:'#55bfc8',emissiveIntensity:1.55}), stone:mat('#485148',.92), stone2:mat('#5f695b',.88), crystal:mat('#66efc9',.22,.12,{emissive:'#26bd96',emissiveIntensity:1.55}), lilac:mat('#a18aff',.24,.08,{emissive:'#6951ea',emissiveIntensity:1.55}), gold:mat('#e4cc8b',.25,.25,{emissive:'#9d7130',emissiveIntensity:.3}),
  swordSteel:mat('#c5d0d5',.25,.85), gunmetal:mat('#343b45',.42,.75), staffWood:mat('#8a5831',.45,.05), staffCrystal:mat('#8cecff',.2,.12,{transparent:true,opacity:.76,emissive:'#41cfff',emissiveIntensity:1.8})
};
// Canvas-generated maps keep the scene self-contained while adding close-up surface detail.
const stoneMapCache=new Map();
function makeStoneMaps(seed){
  if(stoneMapCache.has(seed))return stoneMapCache.get(seed);
  const size=512,albedo=document.createElement('canvas'),roughness=document.createElement('canvas'),bump=document.createElement('canvas');
  albedo.width=albedo.height=roughness.width=roughness.height=bump.width=bump.height=size;
  const a=albedo.getContext('2d'),r=roughness.getContext('2d'),b=bump.getContext('2d'),ai=a.createImageData(size,size),ri=r.createImageData(size,size),bi=b.createImageData(size,size);
  const hash=(x,y)=>{let n=Math.imul(x+seed,374761393)+Math.imul(y-seed,668265263);n=Math.imul(n^(n>>>13),1274126177);return((n^(n>>>16))>>>0)/4294967295};
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,grain=(hash(x,y)-.5)*24,cloud=(Math.sin(x*.075+seed)*Math.sin(y*.061-seed*.7)+1)*.5,moss=Math.max(0,(Math.sin(x*.034+Math.sin(y*.027)*2.1+seed)*Math.cos(y*.039-x*.018)+.12)*.5),crack=hash(Math.floor(x/4),Math.floor(y/4))>.985?-.22:0;
    const base=112+grain+cloud*16+crack*60;
    ai[i]=Math.max(0,base*(1-moss*.38)+moss*29);ai[i+1]=Math.max(0,base*(1-moss*.15)+moss*66);ai[i+2]=Math.max(0,base*(1-moss*.34)+moss*34);ai[i+3]=255;
    const rough=206+hash(x>>1,y>>1)*40-moss*12;ri[i]=ri[i+1]=ri[i+2]=rough;ri[i+3]=255;
    const height=128+grain*.8+cloud*34+moss*42+crack*110;bi[i]=bi[i+1]=bi[i+2]=Math.max(0,Math.min(255,height));bi[i+3]=255;
  }
  a.putImageData(ai,0,0);r.putImageData(ri,0,0);b.putImageData(bi,0,0);
  const texture=(canvas,colorSpace)=>{const t=new THREE.CanvasTexture(canvas);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(2.4,2.4);t.colorSpace=colorSpace;t.anisotropy=maxAnisotropy;t.needsUpdate=true;return t};
  const maps={map:texture(albedo,THREE.SRGBColorSpace),roughnessMap:texture(roughness,THREE.NoColorSpace),bumpMap:texture(bump,THREE.NoColorSpace)};
  stoneMapCache.set(seed,maps);return maps;
}
function weatherStone(material,seed,bumpScale=.075){
  Object.assign(material,makeStoneMaps(seed));material.color.set('#ffffff');material.bumpScale=bumpScale;
  applyMicroDetail(material,'mineral',12,.34,.38);material.needsUpdate=true;
}
weatherStone(materials.stone,21,.065);weatherStone(materials.stone2,47,.055);
for(const [key,kind,repeat,strength,rough] of [['bark','bark',14,.42,.42],['barkLight','bark',12,.4,.4],['barkDeep','bark',14,.42,.44],['moss','grain',18,.36,.4]])applyMicroDetail(materials[key],kind,repeat,strength,rough);
const forest = new THREE.Group(), skyWorld = new THREE.Group();
scene.add(forest,skyWorld);
const hemi=new THREE.HemisphereLight('#a9b5ed','#17152f',1.25);scene.add(hemi);
// Subtle cool-lavender bounce keeps shadowed planes coloured instead of crushing to black.
const hemiFill=new THREE.HemisphereLight('#6c83f2','#2d2148',.34);scene.add(hemiFill);
const sun=new THREE.DirectionalLight('#ffe3b2',3.3);
const sunBaseTargetZ=-9,sunFocus=new THREE.Vector3(0,0,sunBaseTargetZ),sunOffset=new THREE.Vector3(-28,48,18);
sun.target.position.copy(sunFocus);sun.position.copy(sunFocus).add(sunOffset);
sun.castShadow=true;
sun.shadow.mapSize.set(isMobileQuality?1024:2048,isMobileQuality?1024:2048);
sun.shadow.camera.left=-32;sun.shadow.camera.right=32;sun.shadow.camera.top=32;sun.shadow.camera.bottom=-32;
sun.shadow.camera.near=.5;sun.shadow.camera.far=130;sun.shadow.bias=-.00018;sun.shadow.normalBias=.025;
scene.add(sun,sun.target);
function setSunDirection(x,y,z){sunOffset.set(x,y,z-sunBaseTargetZ);sun.position.copy(sunFocus).add(sunOffset);}
function shadowExtentForQuality(){
 if(gameSettings.quality==='low')return 22;
 if(isMobileQuality)return gameSettings.quality==='balanced'?24:28;
 return gameSettings.quality==='balanced'?28:32;
}
function updateShadowFocus(){
 const focus=menuMode?{x:1.5,z:27}:activeCharacter().root.position;
 const half=Math.max(1,sun.shadow.camera.right),size=Math.max(1,sun.shadow.mapSize.x);
 const snap=Math.max((half*2/size)*4,.5);
 const fx=Math.round(focus.x/snap)*snap,fz=Math.round(focus.z/snap)*snap;
 if(Math.abs(fx-sunFocus.x)>.0001||Math.abs(fz-sunFocus.z)>.0001){
  sunFocus.set(fx,0,fz);sun.target.position.copy(sunFocus);sun.position.copy(sunFocus).add(sunOffset);sun.target.updateMatrixWorld();
 }
}
const fill=new THREE.DirectionalLight('#a3d8c0',.72);fill.position.set(16,22,34);scene.add(fill);
const ambientGlow=new THREE.PointLight('#72d9af',2.2,18,2);scene.add(ambientGlow);
const groundMat=mat('#334338');
const forestGround=new THREE.Mesh(new THREE.PlaneGeometry(200,200),groundMat);forestGround.rotation.x=-Math.PI/2;forestGround.position.y=-.12;forestGround.receiveShadow=true;forest.add(forestGround);
const makeMesh=(geo,material,parent=forest)=>{const m=new THREE.Mesh(geo,material);parent.add(m);return m};
const setShadow=(o,receive=true)=>{o.castShadow=true;o.receiveShadow=receive;return o};

// A long, winding dirt trail winds through the forest clearing toward the ancient threshold.
const pathPoints=[V(0,-.045,54),V(-3,-.04,38),V(-1,-.04,24),V(-5,-.04,12),V(1,-.04,3),V(5,-.04,-8),V(1,-.04,-19),V(0,-.04,-29),V(-2,-.04,-43),V(0,-.04,-58),V(3,-.04,-72)];
const pathCurve=new THREE.CatmullRomCurve3(pathPoints);
const pathGeo=new THREE.TubeGeometry(pathCurve,150,2.85,10,false);
const path=makeMesh(pathGeo,mat('#756a50',1));path.position.y=.018;path.scale.y=.038;path.receiveShadow=true;path.visible=false;
// Curve-aware prop placement keeps every rock and fallen log outside the full walking lane.
const pathDistance=(x,z)=>{let closest=Infinity;for(let j=0;j<220;j++){const p=pathCurve.getPoint(j/219);const d=Math.hypot(x-p.x,z-p.z);if(d<closest)closest=d}return closest};
// Moss rocks establish a dense, readable forest edge.
for(let i=0;i<68;i++){
  const x=(rand()-.5)*68,z=(rand()-.5)*80;
  if(pathDistance(x,z)<5.4) continue;
  const r=.18+rand()*.85;const rock=makeMesh(new THREE.DodecahedronGeometry(r,1),i%3?materials.stone:materials.moss);
  rock.position.set(x,r*.38,z);rock.scale.set(1+rand(),.5+rand()*.35,.7+rand()*.5);rock.rotation.set(rand(),rand()*Math.PI,rand());rock.castShadow=true;rock.receiveShadow=true;
}
for(let i=0;i<20;i++){
  let x,z,attempt=0;
  do{x=(rand()-.5)*66;z=(rand()-.5)*72;attempt++}while(pathDistance(x,z)<6.8&&attempt<60);
  if(pathDistance(x,z)<6.8)continue;
  const log=makeMesh(new THREE.CylinderGeometry(.13,.21,2.2+rand()*2.2,8),materials.barkLight);
  log.position.set(x,.26,z);log.rotation.set(0,rand()*Math.PI,Math.PI/2+(rand()-.5)*.25);setShadow(log);
}
// Clear, gently flowing forest streams cross beneath simple wooden plank bridges.
const streamCurve1=new THREE.CatmullRomCurve3([V(-14,-.04,48),V(-12,-.04,30),V(-9,-.04,10),V(-7,-.04,-12),V(-10,-.04,-34),V(-8,-.04,-68)]);
const streamCurve2=new THREE.CatmullRomCurve3([V(12,-.04,-72),V(16,-.04,-50),V(10,-.04,-28),V(13,-.04,-8),V(18,-.04,14),V(15,-.04,44)]);
const streamShader=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{uTime:{value:0}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; varying vec2 vUv; void main(){float ripple=sin(vUv.x*38.0+uTime*2.2)*sin(vUv.y*25.0-uTime*1.7);float edge=smoothstep(0.0,.13,vUv.x)*(1.0-smoothstep(.87,1.0,vUv.x));float glint=pow(max(0.0,ripple*.5+.5),7.0);vec3 c=mix(vec3(.10,.38,.42),vec3(.48,.82,.78),glint*.7);gl_FragColor=vec4(c,edge*(.62+.22*glint));}`});
for(const crossing of [{t:.33,curve:streamCurve1},{t:.65,curve:streamCurve2}]){
  const p=crossing.curve.getPoint(crossing.t),tangent=crossing.curve.getTangent(crossing.t),angle=Math.atan2(tangent.x,tangent.z);
  const bridge=new THREE.Group();bridge.position.set(p.x,.12,p.z);bridge.rotation.y=angle;forest.add(bridge);
  for(let i=-2;i<=2;i++){const plank=makeMesh(new THREE.BoxGeometry(.82,.10,2.15),materials.barkLight,bridge);plank.position.set(i*.78,.02,0);plank.rotation.y=(rand()-.5)*.04;setShadow(plank);}
}
// Procedural character surfaces: 512px tileable cloth weave, worn leather grain
// and skin pores with cached albedo, normal and roughness maps (max anisotropy).
function makeRigSurfaceTextures(){
 const size=512;
 const periodicNoise=(x,y,period,seed)=>{
  const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi;
  const sx=xf*xf*(3-2*xf),sy=yf*yf*(3-2*yf);
  const h=(ix,iy)=>{ix=((ix%period)+period)%period;iy=((iy%period)+period)%period;let n=Math.imul(ix+seed*17,374761393)+Math.imul(iy+seed*31,668265263);n=Math.imul(n^(n>>>13),1274126177);return((n^(n>>>16))>>>0)/4294967295};
  const a=h(xi,yi),b=h(xi+1,yi),c=h(xi,yi+1),d=h(xi+1,yi+1);
  const top=a+(b-a)*sx,bot=c+(d-c)*sx;
  return top+(bot-top)*sy;
 };
 const buildSet=(heightFn,detailFn,strength,repeat)=>{
  const heights=new Float32Array(size*size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)heights[y*size+x]=heightFn(x/size,y/size);
  const detailC=document.createElement('canvas'),normalC=document.createElement('canvas'),roughC=document.createElement('canvas');
  detailC.width=detailC.height=normalC.width=normalC.height=roughC.width=roughC.height=size;
  const dc=detailC.getContext('2d'),nc=normalC.getContext('2d'),rc=roughC.getContext('2d');
  const dimg=dc.createImageData(size,size),nimg=nc.createImageData(size,size),rimg=rc.createImageData(size,size);
  const at=(x,y)=>heights[((y+size)%size)*size+((x+size)%size)];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const i=(y*size+x)*4,d=clamp(detailFn(x/size,y/size,heights[y*size+x]),0,1),v=d*255;
   dimg.data[i]=dimg.data[i+1]=dimg.data[i+2]=v;dimg.data[i+3]=255;
   const rv=Math.round(clamp(.8+(1-d)*1.25,0,1)*255);rimg.data[i]=rimg.data[i+1]=rimg.data[i+2]=rv;rimg.data[i+3]=255;
   const dx=(at(x-1,y)-at(x+1,y))*strength,dy=(at(x,y-1)-at(x,y+1))*strength;
   const len=Math.hypot(dx,dy,1);
   nimg.data[i]=Math.round((dx/len*.5+.5)*255);nimg.data[i+1]=Math.round((dy/len*.5+.5)*255);nimg.data[i+2]=Math.round((1/len*.5+.5)*255);nimg.data[i+3]=255;
  }
  dc.putImageData(dimg,0,0);nc.putImageData(nimg,0,0);rc.putImageData(rimg,0,0);
  const map=new THREE.CanvasTexture(detailC),normalMap=new THREE.CanvasTexture(normalC),roughnessMap=new THREE.CanvasTexture(roughC);
  map.colorSpace=THREE.SRGBColorSpace;roughnessMap.colorSpace=THREE.NoColorSpace;
  for(const t of [map,normalMap,roughnessMap]){t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=maxAnisotropy;t.repeat.set(repeat,repeat);t.needsUpdate=true}
  return {map,normalMap,roughnessMap};
 };
 const clothFold=(u,v)=>Math.sin((u*3+Math.sin(v*Math.PI*2)*.35)*Math.PI*2)*.42+Math.sin((v*4+u*1.2)*Math.PI*2+1.3)*.28;
 const clothSet=buildSet(
  (u,v)=>clothFold(u,v)*.5+Math.sin(u*Math.PI*2*24)*Math.sin(v*Math.PI*2*24)*.24+(periodicNoise(u*14,v*14,14,3)-.5)*.26-Math.pow(Math.abs(Math.sin(u*Math.PI*4)),24)*.26,
  (u,v)=>{const weave=Math.sin(u*Math.PI*2*48)*Math.sin(v*Math.PI*2*48),fold=clothFold(u,v),fuzz=periodicNoise(u*28,v*28,28,3)-.5,stain=periodicNoise(u*3,v*3,3,9)-.5,seam=Math.pow(Math.abs(Math.sin(u*Math.PI*4)),24);return .92+weave*.032+fuzz*.046+stain*.03-fold*.026-Math.pow(Math.abs(fold),2)*.022-seam*.13},
  .9,1.5);
 const leatherCrease=(u,v)=>Math.pow(Math.abs(Math.sin((u*4+Math.sin(v*Math.PI*2)*.5)*Math.PI*2)),8)+Math.pow(Math.abs(Math.sin((v*5+u*.7)*Math.PI*2)),10)*.6;
 const leatherSet=buildSet(
  (u,v)=>(periodicNoise(u*18,v*18,18,5)-.5)*.55+(periodicNoise(u*7,v*7,7,11)-.5)*.35+leatherCrease(u,v)*.5+(periodicNoise(u*64,v*64,64,19)-.5)*.2,
  (u,v)=>{const grain=periodicNoise(u*18,v*18,18,5)-.5,fine=periodicNoise(u*64,v*64,64,19)-.5,scuff=periodicNoise(u*4,v*4,4,23)-.5,crease=leatherCrease(u,v),stitch=Math.pow(Math.abs(Math.sin(v*Math.PI*8)),26)*.22;return .92+grain*.06+fine*.035+scuff*.05-crease*.1+scuff*scuff*.08-stitch*.1},
  1.3,1.35);
 const skinPore=(u,v)=>Math.pow(Math.max(0,1-periodicNoise(u*64,v*64,64,31)*1.55),2);
 const skinSet=buildSet(
  (u,v)=>(periodicNoise(u*26,v*26,26,7)-.5)*.44+(periodicNoise(u*72,v*72,72,13)-.5)*.28-skinPore(u,v)*.5+(periodicNoise(u*9,v*9,9,17)-.5)*.16,
  (u,v)=>{const broad=periodicNoise(u*9,v*9,9,17)-.5,fine=periodicNoise(u*72,v*72,72,13)-.5,pore=skinPore(u,v);return .94+broad*.04+fine*.035-pore*.065},
  .55,1.4);
 return {cloth:clothSet,leather:leatherSet,skin:skinSet};
}
const rigSurfaces=makeRigSurfaceTextures();
const contactShadowTexture=(()=>{
 const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d');
 const g=ctx.createRadialGradient(64,64,3,64,64,62);g.addColorStop(0,'rgba(0,0,0,0.78)');g.addColorStop(.42,'rgba(0,0,0,0.42)');g.addColorStop(.78,'rgba(0,0,0,0.11)');g.addColorStop(1,'rgba(0,0,0,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,128,128);const t=new THREE.CanvasTexture(c);t.anisotropy=maxAnisotropy;t.needsUpdate=true;return t;
})();
const contactShadowMaterial=new THREE.MeshBasicMaterial({map:contactShadowTexture,transparent:true,depthWrite:false,opacity:.55,color:'#020604',polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-1});
const lanternGlowTexture=(()=>{
 const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');
 const g=ctx.createRadialGradient(32,32,1,32,32,32);g.addColorStop(0,'rgba(255,255,255,0.95)');g.addColorStop(.3,'rgba(255,255,255,0.35)');g.addColorStop(1,'rgba(255,255,255,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,64,64);return new THREE.CanvasTexture(c);
})();
function applyRimLight(material,color='#ffe3b8',strength=.3){
 const rimColor=new THREE.Color(color);
 return addShaderPatch(material,`rim-${color}-${strength}`,shader=>{
  shader.uniforms.uRimColor={value:rimColor};shader.uniforms.uRimStrength={value:strength};
  shader.fragmentShader='uniform vec3 uRimColor; uniform float uRimStrength;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',
   `{ float rigRim=pow(1.0-clamp(dot(normalize(normal),normalize(vViewPosition)),0.0,1.0),3.6); outgoingLight+=uRimColor*rigRim*uRimStrength; }\n#include <opaque_fragment>`);
 });
}
const contactShadowGeo=new THREE.PlaneGeometry(1,1);contactShadowGeo.rotateX(-Math.PI/2);
function addContactShadow(parent,w=1,d=1,y=.018,opacity=.5){
 const material=opacity===.5?contactShadowMaterial:contactShadowMaterial.clone();
 material.opacity=opacity;
 const mesh=new THREE.Mesh(contactShadowGeo,material);mesh.position.y=y;mesh.scale.set(w,1,d);mesh.renderOrder=1;mesh.castShadow=false;mesh.receiveShadow=false;parent?.add(mesh);return mesh;
}
function rigPart(parent,geo,material,pos=[0,0,0],rot=[0,0,0],scale=[1,1,1]){
 const m=new THREE.Mesh(geo,material);m.position.set(pos[0],pos[1],pos[2]);m.rotation.set(rot[0],rot[1],rot[2]);m.scale.set(scale[0],scale[1],scale[2]);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
}
function rigLathe(parent,material,profile,{zScale=1,xScale=1,radial=isMobileQuality?9:13,steps=12}={}){
 const curve=new THREE.CatmullRomCurve3(profile.map(([r,y])=>new THREE.Vector3(Math.max(.001,r),y,0)),false,'centripetal');
 const pts=curve.getPoints(steps).map(p=>new THREE.Vector2(Math.max(.001,p.x),p.y));
 const mesh=new THREE.Mesh(new THREE.LatheGeometry(pts,radial),material);mesh.scale.set(xScale,1,zScale);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function rigSegment(parent,material,p0,p1,r0,r1,radial=isMobileQuality?6:8){
 const a=new THREE.Vector3(p0[0],p0[1],p0[2]),b=new THREE.Vector3(p1[0],p1[1],p1[2]),dir=b.clone().sub(a),len=dir.length();
 const mesh=new THREE.Mesh(new THREE.CylinderGeometry(r1,r0,len,radial,1),material);
 mesh.position.copy(a).addScaledVector(dir,.5);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());
 mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function makeTatteredPanelGeometry(widthTop,widthBottom,length,segs=6,jag=.07,foldDepth=.025){
 const cols=4,pos=[],uv=[],idx=[];
 for(let r=0;r<=segs;r++){
  const t=r/segs,y=-length*t,w=widthTop+(widthBottom-widthTop)*Math.pow(t,.85);
  for(let c=0;c<=cols;c++){
   const u=c/cols,x=(u-.5)*w;
   const y2=r===segs?y+((c%2?-1:1)*jag)*(c===0||c===cols?.75:.45):y;
   const z=Math.sin(u*Math.PI*2+t*2.2)*foldDepth*(.35+t);
   pos.push(x,y2,z);uv.push(u,t);
  }
 }
 for(let r=0;r<segs;r++)for(let c=0;c<cols;c++){const a=r*(cols+1)+c,b=a+1,cc=a+cols+1,d=cc+1;idx.push(a,cc,b,b,cc,d)}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;
}
// Merge static meshes per material inside each animated rig node: keeps draw calls low on mobile.
function mergeRigParts(group){
 const buckets=new Map();
 for(const child of [...group.children]){
  if(!child.isMesh||child.userData.noMerge||Array.isArray(child.material))continue;
  if(!buckets.has(child.material))buckets.set(child.material,[]);
  buckets.get(child.material).push(child);
 }
 for(const [material,meshes] of buckets){
  if(meshes.length<2)continue;
  const geos=[];let casts=false;
  for(const m of meshes){
   m.updateMatrix();let g=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();
   g.applyMatrix4(m.matrix);if(!g.attributes.normal)g.computeVertexNormals();
   geos.push(g);casts=casts||m.castShadow;group.remove(m);
  }
  let total=0;for(const g of geos)total+=g.attributes.position.count;
  const pos=new Float32Array(total*3),nor=new Float32Array(total*3),uv=new Float32Array(total*2);let offset=0;
  for(const g of geos){
   pos.set(g.attributes.position.array,offset*3);nor.set(g.attributes.normal.array,offset*3);
   if(g.attributes.uv)uv.set(g.attributes.uv.array,offset*2);
   offset+=g.attributes.position.count;g.dispose();
  }
  const merged=new THREE.BufferGeometry();merged.setAttribute('position',new THREE.BufferAttribute(pos,3));merged.setAttribute('normal',new THREE.BufferAttribute(nor,3));merged.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  merged.computeBoundingSphere();merged.computeBoundingBox();
  const mesh=new THREE.Mesh(merged,material);mesh.castShadow=casts;mesh.receiveShadow=true;group.add(mesh);
 }
}
const staffCrystalMeshes=[];
// -----------------------------------------------------------------------------
// Hero weapons.  Every weapon stays inside the existing hand pivots so outfits,
// map art, HUD, progression and gameplay values are untouched.
// -----------------------------------------------------------------------------
function makeCurvedBladeGeometry(){
 const shape=new THREE.Shape();
 shape.moveTo(0,.02);
 shape.bezierCurveTo(.055,-.08,.082,-.2,.042,-.34);
 shape.lineTo(.014,-.405);
 shape.bezierCurveTo(-.01,-.29,-.02,-.16,-.018,-.02);
 shape.lineTo(0,.02);
 const geo=new THREE.ExtrudeGeometry(shape,{depth:.014,bevelEnabled:true,bevelThickness:.004,bevelSize:.004,bevelSegments:2,steps:1,curveSegments:10});
 geo.translate(0,0,-.007);geo.computeVertexNormals();return geo;
}
function makeCurvedBladeEdgeGeometry(){
 const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(.018,-.04,.008),new THREE.Vector3(.056,-.15,.008),new THREE.Vector3(.044,-.29,.008),new THREE.Vector3(.014,-.395,.008)]);
 return new THREE.TubeGeometry(curve,12,.0045,4,false);
}
function buildRevolver(parent,mats){
 const group=new THREE.Group();parent.add(group);
 const {steel,darkSteel,brass,wood,glow}=mats;
 // Checkered walnut grip with a brass medallion.
 rigPart(group,new THREE.BoxGeometry(.052,.14,.062),wood,[0,-.06,.024],[-.24,0,0]);
 for(let i=0;i<4;i++)rigPart(group,new THREE.BoxGeometry(.056,.004,.004),brass,[0,-.108+i*.026,.054],[-.24,0,0]);
 rigPart(group,new THREE.SphereGeometry(.011,8,5),brass,[0,-.006,.058],[-.24,0,0]);
 // Frame, top strap and recoil shield.
 rigPart(group,new THREE.BoxGeometry(.064,.075,.16),darkSteel,[0,.014,-.045]);
 rigPart(group,new THREE.BoxGeometry(.052,.05,.19),steel,[0,.034,-.06]);
 rigPart(group,new THREE.BoxGeometry(.055,.018,.1),darkSteel,[0,.058,-.035]);
 // Fluted cylinder with six recessed chambers and engraved bands.
 rigPart(group,new THREE.CylinderGeometry(.043,.043,.085,14),steel,[0,.018,-.075],[Math.PI/2,0,0]);
 for(let i=0;i<6;i++){
  const a=i/6*Math.PI*2,cx=Math.cos(a)*.031,cy=Math.sin(a)*.031;
  rigPart(group,new THREE.CylinderGeometry(.009,.009,.092,8),darkSteel,[cx,.018+cy,-.075],[Math.PI/2,0,0]);
 }
 for(const z of [-.038,-.112])rigPart(group,new THREE.TorusGeometry(.043,.003,4,16),brass,[0,.018,z],[Math.PI/2,0,0]);
 // Long barrel, ventilated top rib, underlug and front sight.
 rigPart(group,new THREE.CylinderGeometry(.022,.022,.27,12),steel,[0,.041,-.235],[Math.PI/2,0,0]);
 rigPart(group,new THREE.BoxGeometry(.022,.016,.26),darkSteel,[0,.061,-.235]);
 rigPart(group,new THREE.CylinderGeometry(.009,.009,.29,8),darkSteel,[0,.006,-.235],[Math.PI/2,0,0]);
 rigPart(group,new THREE.BoxGeometry(.012,.028,.032),steel,[0,.078,-.35]);
 rigPart(group,new THREE.TorusGeometry(.023,.0025,4,14),brass,[0,.041,-.32],[Math.PI/2,0,0]);
 // Hammer, trigger, guard and ejector rod.
 rigPart(group,new THREE.BoxGeometry(.02,.045,.03),darkSteel,[0,.061,.034],[.32,0,0]);
 rigPart(group,new THREE.BoxGeometry(.008,.032,.008),brass,[0,-.018,-.034],[.18,0,0]);
 rigPart(group,new THREE.TorusGeometry(.034,.006,5,14,Math.PI),brass,[0,-.034,-.045],[0,0,0]);
 rigPart(group,new THREE.CylinderGeometry(.006,.006,.17,7),brass,[0,-.014,-.205],[Math.PI/2,0,0]);
 rigPart(group,new THREE.BoxGeometry(.004,.028,.09),brass,[.033,.018,-.04]);
 rigPart(group,new THREE.SphereGeometry(.006,6,4),brass,[.034,.018,.005]);
 // Muzzle flash sprite, cone and light.
 const muzzle=new THREE.Object3D();muzzle.position.set(0,.041,-.378);group.add(muzzle);
 const flash=new THREE.Sprite(new THREE.SpriteMaterial({map:lanternGlowTexture,color:'#ffd27a',transparent:true,opacity:0,depthWrite:false,blending:THREE.AdditiveBlending}));flash.scale.set(.44,.44,1);flash.visible=false;muzzle.add(flash);
 const flashCone=rigPart(muzzle,new THREE.ConeGeometry(.052,.22,7),glow,[0,0,-.1],[-Math.PI/2,0,0]);flashCone.visible=false;flashCone.castShadow=false;
 const light=new THREE.PointLight('#ffb45e',0,6,2);light.position.set(0,.041,-.44);light.visible=false;group.add(light);
 mergeRigParts(group);
 return {group,muzzle,flash,flashCone,light,flashTime:0};
}
function buildCurvedDagger(parent,mats,side=1){
 const group=new THREE.Group();group.rotation.y=side===1?0:Math.PI;parent.add(group);
 const {steel,darkSteel,edge,leather,brass}=mats;
 // Wrapped grip, pommel and swept guard.
 rigPart(group,new THREE.CylinderGeometry(.016,.018,.13,9),leather,[0,.035,0]);
 for(let i=0;i<5;i++)rigPart(group,new THREE.TorusGeometry(.017,.0028,4,9),brass,[0,-.01+i*.022,0],[Math.PI/2,0,0]);
 rigPart(group,new THREE.OctahedronGeometry(.021,0),brass,[0,.108,0],[0,.4,0],[1,1.3,1]);
 rigPart(group,new THREE.BoxGeometry(.095,.017,.036),steel,[0,-.034,0],[0,0,-.06]);
 rigPart(group,new THREE.BoxGeometry(.012,.026,.028),edge,[.043,-.045,0]);
 // Curved steel blade with a violet cutting edge and fuller.
 const bladeGroup=new THREE.Group();bladeGroup.scale.setScalar(.8);group.add(bladeGroup);
 rigPart(bladeGroup,makeCurvedBladeGeometry(),steel,[0,-.045,0]);
 const edgeMesh=new THREE.Mesh(makeCurvedBladeEdgeGeometry(),edge);edgeMesh.position.set(0,-.045,0);edgeMesh.castShadow=false;bladeGroup.add(edgeMesh);
 rigPart(bladeGroup,new THREE.BoxGeometry(.008,.2,.004),darkSteel,[0,-.17,.009],[0,0,-.09]);
 const glow=new THREE.Sprite(new THREE.SpriteMaterial({map:lanternGlowTexture,color:'#b56bff',transparent:true,opacity:.22,depthWrite:false,blending:THREE.AdditiveBlending}));glow.scale.set(.085,.085,1);glow.position.set(0,-.03,0);bladeGroup.add(glow);
 mergeRigParts(group);
 return {group,edge:edgeMesh,glow};
}
function buildArcaneStaff(parent,mats){
 const {wood,woodLight,belt,gold,crystalMat,crystalCore}=mats;
 const staff=new THREE.Group();staff.rotation.z=-.05;parent.add(staff);
 const shaftPts=[[0,-.9,0],[-.026,-.68,.006],[.016,-.4,-.005],[-.008,0,0],[-.03,.29,.007],[.012,.56,-.006],[.055,.77,.009],[.024,.95,-.003],[-.038,1.1,.004],[-.03,1.2,0]];
 for(let i=0;i<shaftPts.length-1;i++)rigSegment(staff,i%2?woodLight:wood,shaftPts[i],shaftPts[i+1],i===0?.022:.027-(i*.0013),i===0?.026:.027-((i+1)*.0013),9);
 // Knots, burls and old branch stubs.
 for(const [kx,ky,kz,sx,sy] of [[-.024,-.72,.006,1.3,.8],[.055,.77,.009,1.25,.7],[-.038,1.1,.004,1.1,.9],[.022,.42,-.006,.9,.8],[-.012,.12,0,1.0,.7]]){
  rigPart(staff,new THREE.SphereGeometry(.028,8,6),wood,[kx,ky,kz],[0,0,0],[sx,sy,1.1]);
 }
 rigSegment(staff,wood,[-.026,-.72,.006],[-.09,-.78,.02],.014,.008,6);
 rigSegment(staff,woodLight,[.055,.77,.009],[.1,.82,-.01],.012,.007,6);
 rigSegment(staff,wood,[-.038,1.1,.004],[-.085,1.16,.01],.011,.006,6);
 // Leather grip wrap and brass bands.
 rigPart(staff,new THREE.CylinderGeometry(.033,.035,.17,10),belt,[-.006,.02,0]);
 for(const ty of [.1,-.062])rigPart(staff,new THREE.TorusGeometry(.034,.006,4,10),gold,[-.006,ty,0],[Math.PI/2,0,0]);
 rigPart(staff,new THREE.CylinderGeometry(.027,.021,.045,9),wood,[0,-.912,0]);
 // Three crooked prongs cradle the crystal.
 rigSegment(staff,wood,[-.03,1.2,0],[-.09,1.25,.0],.017,.011,7);rigSegment(staff,wood,[-.09,1.25,0],[-.085,1.36,0],.011,.006,6);
 rigSegment(staff,woodLight,[0,1.21,0],[.075,1.26,.0],.017,.011,7);rigSegment(staff,woodLight,[.075,1.26,0],[.07,1.36,0],.011,.006,6);
 rigSegment(staff,wood,[0,1.21,-.018],[0,1.27,-.082],.015,.009,6);rigSegment(staff,wood,[0,1.27,-.082],[0,1.35,-.075],.009,.005,6);
 // Faceted violet crystal, inner core, halo rings and floating shards.
 crystalMat.flatShading=true;crystalCore.flatShading=true;
 const crystal=rigPart(staff,new THREE.IcosahedronGeometry(.085,0),crystalMat,[0,1.37,0],[0,.4,0],[1,2.05,1]);
 crystal.castShadow=false;crystal.receiveShadow=false;crystal.userData.noMerge=true;
 const core=rigPart(staff,new THREE.OctahedronGeometry(.04,0),crystalCore,[0,1.37,0],[0,.4,0],[1,2.2,1]);
 core.castShadow=false;core.userData.noMerge=true;
 rigPart(staff,new THREE.TorusGeometry(.115,.006,4,24),gold,[0,1.37,0],[Math.PI/2,0,0]);
 rigPart(staff,new THREE.TorusGeometry(.14,.003,4,28),gold,[0,1.37,0],[Math.PI/2+.22,0,.1]);
 const shards=[];
 for(const [sx,sy,sz,rot,scale] of [[-.12,1.4,.01,[.3,0,.2],1.4],[.12,1.45,-.012,[-.2,0,-.3],1.5],[.01,1.54,.02,[0,.8,0],1.35]]){
  const shard=rigPart(staff,new THREE.OctahedronGeometry(.018,0),crystalMat,[sx,sy,sz],rot,[1,scale,1]);
  shard.castShadow=false;shard.userData.noMerge=true;shards.push(shard);
 }
 // Arcane motes orbit the crystal.
 const auraCount=isMobileQuality?10:16,auraPos=new Float32Array(auraCount*3),auraSeeds=new Float32Array(auraCount*2);
 for(let i=0;i<auraCount;i++){auraSeeds[i*2]=i/auraCount*Math.PI*2;auraSeeds[i*2+1]=.06+(i%5)*.022}
 const auraGeo=new THREE.BufferGeometry();auraGeo.setAttribute('position',new THREE.BufferAttribute(auraPos,3));
 const aura=new THREE.Points(auraGeo,new THREE.PointsMaterial({color:'#c58bff',size:.038,transparent:true,opacity:.9,depthWrite:false,blending:THREE.AdditiveBlending,sizeAttenuation:true}));aura.position.y=1.37;staff.add(aura);
 const light=new THREE.PointLight('#a86bff',4.2,4.6,2);light.position.set(0,1.37,0);staff.add(light);
 mergeRigParts(staff);staffCrystalMeshes.push(crystal,core);
 return {group:staff,crystal,core,shards,aura,auraSeeds,light};
}
// Three handcrafted adventurers. Clothing, packs, hats and effects are visual-only; all rig motion stays unchanged.
function makeCharacter(name,coat,hair,accent){
 const root=new THREE.Group(),rig=new THREE.Group();root.add(rig);
 const jackson=name==='JACKSON',james=name==='JAMES',sarah=name==='SARAH';
 const SEG=isMobileQuality?8:12;
 const rimColor=jackson?'#ffd58f':james?'#b293ff':'#dfa2ff';
 const rimStrength=jackson?.22:james?.26:.25;
 const arms=[],legs=[],coatTails=[];
 const rigMat=(color,opts={})=>{
  const {kind='plain',roughness=.85,metalness=0,side=THREE.FrontSide,emissive=null,emissiveIntensity=1,transparent=false,opacity=1,depthWrite=true,rim=rimStrength,rimColorOverride=null,nScale=null}=opts;
  const material=new THREE.MeshStandardMaterial({color,roughness,metalness,side,transparent,opacity,depthWrite});
  if(kind==='cloth'||kind==='leather'||kind==='skin'){
   const surface=rigSurfaces[kind];material.map=surface.map;material.normalMap=surface.normalMap;material.roughnessMap=surface.roughnessMap;
   const strength=nScale??(kind==='cloth'?.34:kind==='skin'?.26:.46);material.normalScale=new THREE.Vector2(strength,strength);
  }
  if(emissive){material.emissive.set(emissive);material.emissiveIntensity=emissiveIntensity}
  const micro=kind==='cloth'?['weave',16,.34,.38]:kind==='leather'?['grain',16,.36,.42]:kind==='skin'?['pores',22,.17,.22]:['mineral',14,.2,.3];
  applyMicroDetail(material,micro[0],micro[1],micro[2],micro[3]);
  if(rim>0)applyRimLight(material,rimColorOverride||rimColor,rim*.6);
  if(isBloomMaterial(material)){material.userData.bloom=true;emissiveMask.add(material);}
  return material;
 };
 const cloth2=(color,opts={})=>rigMat(color,{kind:'cloth',side:THREE.DoubleSide,...opts});
 const skin=rigMat(jackson?'#c99770':james?'#8b7466':'#d8a67f',{kind:'skin',roughness:.74});
 const eyeMat=new THREE.MeshBasicMaterial({color:'#17130f'}),eyeWhite=rigMat('#e6dfd0',{roughness:.45,rim:0}),eyeGlint=new THREE.MeshBasicMaterial({color:'#fff7e8'});
 const soleDark=rigMat('#151311',{kind:'leather',roughness:.9,rim:.06});
 // Ranger palette
 const rJacket=rigMat('#5f7247',{kind:'cloth',roughness:.9}),rJacketDark=rigMat('#435333',{kind:'cloth',roughness:.9}),rCollar=cloth2('#4c5d38',{roughness:.9});
 const rPants=rigMat('#29312c',{kind:'cloth',roughness:.92}),rLeather=rigMat('#7a5032',{kind:'leather',roughness:.76}),rLeatherDark=rigMat('#4a3323',{kind:'leather',roughness:.8});
 const rBoots=rigMat('#5e3e29',{kind:'leather',roughness:.74}),rGlove=rigMat('#4f3624',{kind:'leather',roughness:.8});
 const rPack=rigMat('#68492f',{kind:'leather',roughness:.8}),rPackFlap=rigMat('#7b5839',{kind:'leather',roughness:.78});
 const rBedroll=rigMat('#8a7758',{kind:'cloth',roughness:.94}),rBedrollDark=rigMat('#665842',{kind:'cloth',roughness:.95});
 const rHat=rigMat('#6a4a31',{kind:'leather',roughness:.86}),rHatTrim=rigMat('#432e1f',{kind:'leather',roughness:.84});
 const rBrass=rigMat('#b08548',{roughness:.46,metalness:.55,rim:.18}),rMetal=rigMat('#45494e',{roughness:.48,metalness:.58,rim:.16}),rWood=rigMat('#4b3020',{kind:'leather',roughness:.62});
 const rLanternMetal=rigMat('#7c5b35',{roughness:.4,metalness:.68,rim:.22}),rLanternGlass=rigMat('#ffb257',{roughness:.22,transparent:true,opacity:.88,emissive:'#ff7d1e',emissiveIntensity:1.4,rim:.15});
 const rLanternCore=rigMat('#ffd9a0',{roughness:.3,emissive:'#ffb055',emissiveIntensity:1.7,rim:0});
 const rHair=rigMat('#3a2a20',{kind:'cloth',roughness:.92,nScale:.35});
 // Assassin palette
 const aHood=cloth2('#2b3041',{roughness:.92}),aHoodRim=rigMat('#303546',{kind:'leather',roughness:.86,rim:.1});
 const aArmor=rigMat('#363b4e',{kind:'leather',roughness:.68}),aArmorLame=rigMat('#464b61',{kind:'leather',roughness:.64}),aArmorEdge=rigMat('#5d617b',{kind:'leather',roughness:.6,rim:.24});
 const aUnder=rigMat('#232734',{kind:'cloth',roughness:.92}),aStraps=rigMat('#4c3d34',{kind:'leather',roughness:.8});
 const aBoots=rigMat('#26262e',{kind:'leather',roughness:.74}),aGlove=rigMat('#23242c',{kind:'leather',roughness:.8});
 const aCoat=cloth2('#1b2130',{roughness:.95,rim:0}),aCoatEdge=rigMat('#293146',{kind:'cloth',roughness:.94,rim:0});
 const aSteel=rigMat('#7d8896',{roughness:.52,metalness:.42,rim:.15}),aShadow=rigMat('#0e1017',{kind:'cloth',roughness:.95});
 const aFace=rigMat('#3a302f',{roughness:.9,rim:.1}),aEye=new THREE.MeshBasicMaterial({color:'#c3b0f2'});
 const aLanternMetal=rigMat('#3a4756',{roughness:.4,metalness:.7,rim:.22}),aBlue=rigMat('#4fa6ff',{roughness:.2,transparent:true,opacity:.84,emissive:'#2f78ff',emissiveIntensity:1.35,rim:.15});
 const aBlueCore=rigMat('#bfe2ff',{roughness:.3,emissive:'#7db6ff',emissiveIntensity:1.6,rim:0});
 const aHair=rigMat('#2c2522',{kind:'cloth',roughness:.92,nScale:.35});
 // Mage palette
 const mCowl=rigMat('#a53232',{kind:'cloth',roughness:.9}),mCowlDark=rigMat('#7d2428',{kind:'cloth',roughness:.92});
 const mShirt=rigMat('#d2c6aa',{kind:'cloth',roughness:.9}),mShirtTrim=rigMat('#a8956f',{kind:'cloth',roughness:.9});
 const mBracer=rigMat('#755236',{kind:'leather',roughness:.76}),mBelt=rigMat('#4a2f23',{kind:'leather',roughness:.8});
 const mGold=rigMat('#c29a4a',{roughness:.48,metalness:.48,rim:.22});
 const mSkirt=cloth2('#9e2f30',{roughness:.9}),mSkirtGold=cloth2('#c59a45',{roughness:.56,metalness:.26,rim:.3});
 const mBoots=rigMat('#734b2e',{kind:'leather',roughness:.74}),mPants=rigMat('#43352f',{kind:'cloth',roughness:.92});
 const mPack=rigMat('#5e3d28',{kind:'leather',roughness:.78}),mPackFlap=rigMat('#74502f',{kind:'leather',roughness:.76});
 const mGlove=rigMat('#7a5638',{kind:'leather',roughness:.78}),mHair=rigMat('#64402a',{kind:'cloth',roughness:.9,nScale:.18,rim:.16});
 const mWood=rigMat('#5a3a25',{kind:'leather',roughness:.8,nScale:.9}),mWoodLight=rigMat('#70492d',{kind:'leather',roughness:.76,nScale:.9});
 const mCrystal=rigMat('#b987ff',{roughness:.16,metalness:.06,emissive:'#6a2fe0',emissiveIntensity:1.5,transparent:true,opacity:.92});
 const mCrystalCore=rigMat('#ecd8ff',{roughness:.2,emissive:'#a672ff',emissiveIntensity:1.35,rim:0});
 const mVialGlass=rigMat('#d8ecff',{roughness:.16,transparent:true,opacity:.42,depthWrite:false,rim:.2});
 const mVialViolet=rigMat('#9a62ff',{roughness:.3,emissive:'#6a35e0',emissiveIntensity:1.0,rim:.1});
 const mVialTeal=rigMat('#42c9bc',{roughness:.3,emissive:'#1f9488',emissiveIntensity:.95,rim:.1});
 const mVialRose=rigMat('#e6699a',{roughness:.3,emissive:'#b02f68',emissiveIntensity:.95,rim:.1});
 const mCork=rigMat('#b58d5e',{kind:'leather',roughness:.9});

 // ---- Legs: articulated thigh and knee, sculpted calf, tall boots, buckled straps ----
 const legBoot=jackson?rBoots:james?aBoots:mBoots;
 const legPants=jackson?rPants:james?aUnder:mPants;
 const legStrap=jackson?rLeatherDark:james?aStraps:mBelt;
 const legBuckle=jackson?rBrass:james?aSteel:mGold;
 const knees=[];
 for(const side of [-1,1]){
  const leg=new THREE.Group();leg.position.set(side*.084,1.0,0);rig.add(leg);legs.push(leg);
  // Slim trouser thigh from hip to knee; the top tucks under the tunic/pelvis.
  rigLathe(leg,legPants,[[.069,.03],[.075,-.02],[.074,-.10],[.07,-.20],[.064,-.30],[.057,-.39],[.054,-.46]],{zScale:.93,radial:SEG,steps:11});
  // The knee joint carries the boot so the leg can articulate while walking.
  const knee=new THREE.Group();knee.position.set(0,-.46,0);leg.add(knee);knees.push(knee);
  // Tall boot with a straight cuff just below the knee, shaped calf and ankle.
  const bootTop=-.005;
  rigLathe(knee,legBoot,[[.055,bootTop+.012],[.053,bootTop-.015],[.056,-.09],[.058,-.15],[.052,-.24],[.045,-.34],[.041,-.43],[.041,-.47]],{zScale:.93,radial:SEG,steps:12});
  rigPart(knee,new THREE.TorusGeometry(.054,.008,5,SEG),legBoot,[0,bootTop,0],[Math.PI/2,0,0],[1,.93,1]);
  const strapYs=jackson?[-.075,-.195,-.315]:james?[-.09,-.275]:[-.11,-.275];
  for(let k=0;k<strapYs.length;k++){
   const y=strapYs[k],rad=(y<-.25?.050:y<-.15?.057:.054);
   rigPart(knee,new THREE.TorusGeometry(rad,.0068,5,SEG),legStrap,[0,y,0],[Math.PI/2,0,0],[1,.93,1]);
   rigPart(knee,new THREE.BoxGeometry(.022,.026,.011),legBuckle,[side*(rad+.001),y,-.028],[0,side*.78,0]);
   rigPart(knee,new THREE.BoxGeometry(.011,.014,.014),legStrap,[side*(rad+.006),y,-.028],[0,side*.78,0]);
  }
  // Rounded leather boot vamp, heel, toe and a thin ground-hugging sole.
  rigPart(knee,new THREE.SphereGeometry(.047,SEG,6),legBoot,[0,-.48,.022],[.05,0,0],[.95,.86,1.15]);
  rigPart(knee,new THREE.SphereGeometry(.044,SEG,6),legBoot,[0,-.491,-.06],[.12,0,0],[.9,.6,1.55]);
  rigPart(knee,new THREE.SphereGeometry(.046,SEG,6),legBoot,[0,-.492,-.132],[0,0,0],[.9,.52,.9]);
  rigPart(knee,new THREE.BoxGeometry(.088,.022,.252),soleDark,[0,-.528,-.042]);
  rigPart(knee,new THREE.BoxGeometry(.09,.028,.062),soleDark,[0,-.525,.05]);
  rigPart(knee,new THREE.BoxGeometry(.084,.014,.07),legBoot,[0,-.515,-.048],[.08,0,0]);
 }
 // ---- Pelvis underlayer ----
 rigPart(rig,new THREE.SphereGeometry(.106,SEG,7),jackson?rPants:james?aUnder:mPants,[0,1.02,0],[0,0,0],[.98,.62,.62]);

 // ================= RANGER =================
 if(jackson){
  rigLathe(rig,rJacket,[[.103,.92],[.108,.975],[.103,1.045],[.097,1.10],[.094,1.14],[.103,1.23],[.124,1.34],[.143,1.44],[.15,1.50],[.138,1.55],[.086,1.585],[.06,1.60]],{zScale:.68,radial:SEG,steps:14});
  // Stand collar, lapels, tailored front seam and buttons
  rigPart(rig,new THREE.CylinderGeometry(.064,.086,.085,Math.max(8,SEG),1,true,Math.PI*1.14,Math.PI*1.72),rCollar,[0,1.612,0],[.05,0,0]);
  for(const side of [-1,1]){
   rigPart(rig,new THREE.BoxGeometry(.058,.115,.014),rJacketDark,[side*.047,1.50,-.094],[.12,side*.3,side*-.3]);
   rigPart(rig,new THREE.SphereGeometry(.007,6,4),rBrass,[side*.03,1.472,-.104]);
   // chest patch pockets with flaps
   rigPart(rig,new THREE.BoxGeometry(.064,.068,.014),rJacketDark,[side*.075,1.345,-.078],[.05,side*.55,0]);
   rigPart(rig,new THREE.BoxGeometry(.068,.024,.016),rJacket,[side*.076,1.383,-.079],[.05,side*.55,0]);
   rigPart(rig,new THREE.SphereGeometry(.007,6,4),rBrass,[side*.076,1.378,-.089]);
  }
  const rSeam=new THREE.CatmullRomCurve3([new THREE.Vector3(0,1.08,-.074),new THREE.Vector3(0,1.16,-.072),new THREE.Vector3(0,1.24,-.078),new THREE.Vector3(0,1.33,-.088),new THREE.Vector3(0,1.42,-.10),new THREE.Vector3(0,1.50,-.105)]);
  rigPart(rig,new THREE.TubeGeometry(rSeam,10,.006,4,false),rJacketDark);
  for(const [by,bz] of [[1.17,-.077],[1.27,-.085],[1.36,-.094],[1.44,-.102]])rigPart(rig,new THREE.SphereGeometry(.011,6,5),rBrass,[0,by,bz]);
  // Bullet belt + buckle + brass cartridges
  rigPart(rig,new THREE.TorusGeometry(.098,.02,6,SEG),rLeatherDark,[0,1.10,0],[Math.PI/2,0,0],[1,.7,1]);
  rigPart(rig,new THREE.BoxGeometry(.045,.05,.016),rBrass,[0,1.10,-.087]);
  rigPart(rig,new THREE.BoxGeometry(.026,.03,.018),rLeather,[0,1.10,-.089]);
  for(let i=0;i<9;i++){
   const a=-1.22+i*.19,x=Math.sin(a)*.108,z=-Math.cos(a)*.078;
   rigPart(rig,new THREE.CylinderGeometry(.0085,.0085,.036,6),rBrass,[x,1.102,z]);
   rigPart(rig,new THREE.ConeGeometry(.0085,.016,6),rBrass,[x,1.128,z]);
  }
  // Left hip ammo pouch
  rigPart(rig,new THREE.BoxGeometry(.07,.085,.048),rLeatherDark,[-.124,1.015,-.004],[0,.1,.06]);
  rigPart(rig,new THREE.BoxGeometry(.076,.03,.052),rLeather,[-.124,1.05,-.006],[0,.1,.06]);
  rigPart(rig,new THREE.SphereGeometry(.008,6,4),rBrass,[-.124,1.035,-.036]);
  // Holstered revolver on the right hip
  const holster=new THREE.Group();holster.position.set(.152,1.02,-.005);holster.rotation.set(.16,0,.10);rig.add(holster);
  rigLathe(holster,rLeatherDark,[[.038,-.12],[.036,-.02],[.041,.055],[.036,.075]],{zScale:.72,radial:8,steps:6});
  rigPart(holster,new THREE.TorusGeometry(.039,.008,5,8),rLeather,[0,.058,0],[Math.PI/2,0,0],[1,.74,1]);
  rigPart(holster,new THREE.BoxGeometry(.052,.075,.044),rMetal,[0,.115,.008]);
  rigPart(holster,new THREE.BoxGeometry(.036,.105,.05),rWood,[0,.14,.026],[-.25,0,0]);
  rigPart(holster,new THREE.CylinderGeometry(.025,.025,.046,8),rMetal,[0,.105,.006],[0,0,Math.PI/2]);
  rigPart(holster,new THREE.BoxGeometry(.018,.025,.03),rMetal,[0,.155,.004],[-.2,0,0]);
  rigPart(holster,new THREE.BoxGeometry(.018,.04,.016),rBrass,[.03,.055,-.01],[0,0,-.2]);
  mergeRigParts(holster);
  rigPart(rig,new THREE.BoxGeometry(.02,.12,.018),rLeather,[.128,1.085,.008],[.16,0,.1]);
  // Backpack shoulder straps (front, over shoulder, back)
  for(const side of [-1,1]){
   rigPart(rig,new THREE.BoxGeometry(.036,.44,.016),rLeather,[side*.083,1.36,-.086],[-.1,side*.18,side*.03]);
   rigPart(rig,new THREE.BoxGeometry(.044,.2,.018),rLeather,[side*.078,1.52,-.02],[-.25,side*.1,side*.02]);
   rigPart(rig,new THREE.BoxGeometry(.04,.018,.24),rLeather,[side*.076,1.56,.035]);
   rigPart(rig,new THREE.BoxGeometry(.042,.25,.016),rLeather,[side*.07,1.43,.09],[-.15,side*-.12,side*-.04]);
   rigPart(rig,new THREE.BoxGeometry(.022,.03,.02),rBrass,[side*.083,1.28,-.096]);
  }
  // Multi-pocket leather backpack
  rigPart(rig,new THREE.SphereGeometry(.17,SEG,8),rPack,[0,1.31,.19],[0,0,0],[1,1.18,.64]);
  rigPart(rig,new THREE.BoxGeometry(.27,.25,.10),rPack,[0,1.29,.215]);
  rigPart(rig,new THREE.BoxGeometry(.285,.105,.16),rPackFlap,[0,1.462,.178],[-.12,0,0]);
  for(const side of [-1,1]){
   rigPart(rig,new THREE.BoxGeometry(.028,.27,.016),rLeatherDark,[side*.062,1.335,.292],[-.03,0,0]);
   rigPart(rig,new THREE.BoxGeometry(.034,.028,.018),rBrass,[side*.062,1.25,.302]);
   rigPart(rig,new THREE.BoxGeometry(.082,.11,.05),rPack,[side*.078,1.235,.288],[0,side*-.06,0]);
   rigPart(rig,new THREE.BoxGeometry(.09,.04,.055),rPackFlap,[side*.078,1.29,.291],[0,side*-.06,0]);
   rigPart(rig,new THREE.SphereGeometry(.009,6,4),rBrass,[side*.078,1.278,.321]);
   rigPart(rig,new THREE.CapsuleGeometry(.044,.06,4,SEG),rPackFlap,[side*.165,1.25,.185],[0,0,side*.06]);
  }
  // Rolled bedroll on top with leather ties
  rigPart(rig,new THREE.CylinderGeometry(.062,.062,.44,10,1),rBedroll,[0,1.585,.165],[0,0,Math.PI/2]);
  for(const side of [-1,1])rigPart(rig,new THREE.TorusGeometry(.058,.008,5,10),rBedrollDark,[side*.206,1.585,.165],[0,Math.PI/2,0]);
  for(const tx of [-.11,.11]){
   rigPart(rig,new THREE.TorusGeometry(.065,.01,5,10),rLeatherDark,[tx,1.585,.165],[0,Math.PI/2,0]);
   rigPart(rig,new THREE.BoxGeometry(.026,.028,.018),rBrass,[tx,1.585,.232]);
  }
  // Glowing orange glass lantern hanging from the pack
  const rLantern=new THREE.Group();rLantern.position.set(-.19,1.20,.215);rig.add(rLantern);
  rigPart(rLantern,new THREE.BoxGeometry(.014,.07,.018),rLeatherDark,[0,.105,0]);
  rigPart(rLantern,new THREE.TorusGeometry(.022,.006,4,8),rLanternMetal,[0,.075,0]);
  rigPart(rLantern,new THREE.CylinderGeometry(.043,.037,.028,8),rLanternMetal,[0,.058,0]);
  rigPart(rLantern,new THREE.CylinderGeometry(.036,.042,.028,8),rLanternMetal,[0,-.058,0]);
  const rGlass=rigPart(rLantern,new THREE.CylinderGeometry(.031,.034,.102,10),rLanternGlass,[0,0,0]);rGlass.castShadow=false;
  rigPart(rLantern,new THREE.SphereGeometry(.018,6,5),rLanternCore,[0,-.008,0]);
  for(const [gx,gz] of [[.036,0],[-.036,0],[0,.036],[0,-.036]])rigPart(rLantern,new THREE.BoxGeometry(.007,.108,.007),rLanternMetal,[gx,0,gz]);
  mergeRigParts(rLantern);
  const rGlow=new THREE.Sprite(new THREE.SpriteMaterial({map:lanternGlowTexture,color:'#ffac5e',transparent:true,opacity:.62,depthWrite:false,blending:THREE.AdditiveBlending}));rGlow.scale.set(.34,.34,1);rLantern.add(rGlow);
 }

 // ================= ASSASSIN =================
 if(james){
  rigLathe(rig,aUnder,[[.1,.95],[.104,.99],[.1,1.055],[.094,1.105],[.092,1.145],[.1,1.23],[.121,1.34],[.141,1.44],[.148,1.50],[.134,1.55],[.08,1.585],[.056,1.60]],{zScale:.67,radial:SEG,steps:14});
  // Fitted dark leather cuirass sculpted to the torso, with ribbed abdominal lames and a gorget
  rigLathe(rig,aArmor,[[.099,1.10],[.104,1.16],[.11,1.24],[.128,1.35],[.147,1.445],[.152,1.505],[.136,1.548],[.092,1.575]],{zScale:.73,radial:SEG,steps:12});
  rigPart(rig,new THREE.CylinderGeometry(.074,.09,.07,Math.max(9,SEG),1,true),aArmorLame,[0,1.585,.002]);
  for(const [ly,lr,lw] of [[1.145,.099,.009],[1.205,.105,.009],[1.268,.113,.009]]){
   rigPart(rig,new THREE.TorusGeometry(lr,lw,5,SEG),aArmorLame,[0,ly,0],[Math.PI/2,0,0],[1,.73,1]);
  }
  for(const side of [-1,1])rigPart(rig,new THREE.SphereGeometry(.062,SEG,7),aArmorLame,[side*.053,1.398,-.058],[.05,side*.22,side*-.06],[.96,.82,.36]);
  const aKeel=new THREE.CatmullRomCurve3([new THREE.Vector3(0,1.16,-.077),new THREE.Vector3(0,1.28,-.09),new THREE.Vector3(0,1.4,-.106),new THREE.Vector3(0,1.51,-.104)]);
  rigPart(rig,new THREE.TubeGeometry(aKeel,8,.006,4,false),aArmorEdge);
  // Strapped harness, front + back, with steel buckles
  const aFrontStrap=new THREE.CatmullRomCurve3([new THREE.Vector3(-.108,1.53,-.052),new THREE.Vector3(-.04,1.44,-.105),new THREE.Vector3(.03,1.32,-.098),new THREE.Vector3(.092,1.18,-.072)]);
  rigPart(rig,new THREE.TubeGeometry(aFrontStrap,10,.015,4,false),aStraps);
  const aBackStrap=new THREE.CatmullRomCurve3([new THREE.Vector3(.108,1.53,.06),new THREE.Vector3(.04,1.44,.098),new THREE.Vector3(-.03,1.32,.102),new THREE.Vector3(-.092,1.18,.075)]);
  rigPart(rig,new THREE.TubeGeometry(aBackStrap,10,.015,4,false),aStraps);
  rigPart(rig,new THREE.BoxGeometry(.032,.038,.014),aSteel,[-.004,1.35,-.109],[0,0,-.58]);
  rigPart(rig,new THREE.BoxGeometry(.022,.026,.012),aArmorLame,[-.004,1.35,-.115],[0,0,-.58]);
  rigPart(rig,new THREE.BoxGeometry(.05,.016,.018),aStraps,[0,1.46,-.102],[.1,0,0]);
  rigPart(rig,new THREE.BoxGeometry(.027,.03,.016),aSteel,[0,1.46,-.11]);
  // Double waist straps + buckle, belt pouch
  rigPart(rig,new THREE.TorusGeometry(.091,.018,6,SEG),aStraps,[0,1.10,0],[Math.PI/2,0,0],[1,.72,1]);
  rigPart(rig,new THREE.TorusGeometry(.096,.011,5,SEG),aArmorLame,[0,1.058,0],[Math.PI/2,0,.1],[1,.73,1]);
  rigPart(rig,new THREE.BoxGeometry(.034,.038,.014),aSteel,[0,1.10,-.082]);
  rigPart(rig,new THREE.BoxGeometry(.024,.028,.014),aArmorLame,[0,1.10,-.086]);
  rigPart(rig,new THREE.BoxGeometry(.06,.075,.042),aStraps,[.12,1.02,.03],[0,.2,.08]);
  rigPart(rig,new THREE.BoxGeometry(.064,.026,.046),aArmorLame,[.12,1.055,.03],[0,.2,.08]);
  rigPart(rig,new THREE.SphereGeometry(.008,6,4),aSteel,[.12,1.043,.008]);
  // Hip drape (open at the front) and long tattered V-shaped coat tails that sway on the rig
  rigPart(rig,new THREE.CylinderGeometry(.102,.148,.23,Math.max(9,SEG),1,true,-1.2,2.4),aCoat,[0,1.01,.004]);
  for(const side of [-1,1]){
   const pivot=new THREE.Group();pivot.position.set(side*.076,1.045,.086);rig.add(pivot);
   const baseX=-.16,baseZ=side*.20;
   rigPart(pivot,makeTatteredPanelGeometry(.12,.225,.79,8,.09,.032),aCoat,[0,0,0]);
   rigPart(pivot,makeTatteredPanelGeometry(.115,.15,.46,5,.075,.022),aCoatEdge,[0,-.02,.013]);
   rigPart(pivot,new THREE.BoxGeometry(.11,.035,.03),aArmorLame,[0,-.012,0]);
   mergeRigParts(pivot);pivot.rotation.set(baseX,0,baseZ);
   coatTails.push({pivot,baseX,baseZ,amp:.23,phase:side*1.35});
  }
  // Dual sheathed hip daggers (no vertical back weapon)
  for(const side of [-1,1]){
   const dagger=new THREE.Group();dagger.position.set(side*.152,1.035,-.008);dagger.rotation.set(-.30,side*.12,side*.18);rig.add(dagger);
   rigPart(dagger,new THREE.BoxGeometry(.04,.25,.024),aStraps,[0,-.10,0]);
   rigPart(dagger,new THREE.BoxGeometry(.034,.046,.028),aSteel,[0,-.236,0]);
   rigPart(dagger,new THREE.TorusGeometry(.027,.007,4,8),aSteel,[0,-.018,0],[Math.PI/2,0,0],[1,.7,1]);
   rigPart(dagger,new THREE.BoxGeometry(.072,.014,.032),aSteel,[0,.035,0]);
   rigPart(dagger,new THREE.CylinderGeometry(.011,.013,.075,6),aStraps,[0,.075,0]);
   rigPart(dagger,new THREE.OctahedronGeometry(.017,0),aSteel,[0,.122,0]);
   rigPart(dagger,new THREE.BoxGeometry(.012,.16,.012),aArmorEdge,[side*.026,-.10,.004]);
   mergeRigParts(dagger);
  }
  // Glowing blue lantern at the lower back
  rigPart(rig,new THREE.BoxGeometry(.018,.06,.018),aStraps,[0,1.085,.132]);
  const aLantern=new THREE.Group();aLantern.position.set(0,1.035,.158);rig.add(aLantern);
  rigPart(aLantern,new THREE.TorusGeometry(.02,.006,4,8),aLanternMetal,[0,.072,0]);
  rigPart(aLantern,new THREE.CylinderGeometry(.038,.033,.026,8),aLanternMetal,[0,.05,0]);
  rigPart(aLantern,new THREE.CylinderGeometry(.031,.037,.026,8),aLanternMetal,[0,-.056,0]);
  const aGlass=rigPart(aLantern,new THREE.CylinderGeometry(.027,.03,.095,10),aBlue,[0,0,0]);aGlass.castShadow=false;
  rigPart(aLantern,new THREE.SphereGeometry(.015,6,5),aBlueCore,[0,-.006,0]);
  for(const [gx,gz] of [[.032,0],[-.032,0],[0,.032],[0,-.032]])rigPart(aLantern,new THREE.BoxGeometry(.006,.1,.006),aLanternMetal,[gx,0,gz]);
  mergeRigParts(aLantern);
  const aGlow=new THREE.Sprite(new THREE.SpriteMaterial({map:lanternGlowTexture,color:'#6fb6ff',transparent:true,opacity:.58,depthWrite:false,blending:THREE.AdditiveBlending}));aGlow.scale.set(.32,.32,1);aLantern.add(aGlow);
 }

 // ================= MAGE =================
 if(sarah){
  rigLathe(rig,mShirt,[[.102,.925],[.108,.98],[.103,1.045],[.097,1.105],[.098,1.145],[.104,1.23],[.114,1.32],[.13,1.42],[.138,1.50],[.122,1.55],[.078,1.585],[.054,1.60]],{zScale:.69,radial:SEG,steps:14});
  // Linen toggles down the shirt front
  for(const [ty,tz] of [[1.25,-.086],[1.34,-.095],[1.43,-.101]]){
   rigPart(rig,new THREE.BoxGeometry(.07,.008,.012),mShirtTrim,[0,ty,tz]);
   rigPart(rig,new THREE.SphereGeometry(.009,6,4),mCowl,[0,ty,tz-.006]);
  }
  // Draped red cowl flaring from neck over the shoulders, with a bunched hood roll behind
  rigLathe(rig,mCowl,[[.146,1.482],[.138,1.515],[.122,1.548],[.097,1.578],[.07,1.606],[.062,1.618]],{zScale:.82,radial:Math.max(10,SEG+2),steps:11});
  rigPart(rig,new THREE.TorusGeometry(.123,.013,6,Math.max(10,SEG+2)),mCowlDark,[0,1.523,0],[Math.PI/2+.04,0,0],[1,.82,1]);
  rigPart(rig,makeTatteredPanelGeometry(.155,.058,.145,3,.016,.018),mCowl,[0,1.6,-.09],[.3,0,0]);
  rigPart(rig,new THREE.SphereGeometry(.118,SEG,7),mCowl,[0,1.56,.074],[.1,0,0],[1.04,.58,.7]);
  rigPart(rig,makeTatteredPanelGeometry(.15,.09,.22,4,.055,.024),mCowlDark,[0,1.535,.126],[-.15,0,0]);
  rigPart(rig,new THREE.TorusGeometry(.023,.0075,5,8),mGold,[0,1.565,-.116],[.28,0,0]);
  rigPart(rig,new THREE.SphereGeometry(.015,7,5),mCrystalCore,[0,1.565,-.12]);
  // Red-and-gold waist sash with knot and hanging ends
  rigPart(rig,new THREE.TorusGeometry(.097,.024,6,SEG),mCowlDark,[0,1.105,0],[Math.PI/2,0,0],[1,.7,1]);
  rigPart(rig,new THREE.TorusGeometry(.094,.02,6,SEG),mCowl,[0,1.07,0],[Math.PI/2,0,0],[1,.7,1]);
  rigPart(rig,new THREE.TorusGeometry(.103,.008,5,SEG),mGold,[0,1.137,0],[Math.PI/2,0,0],[1,.7,1]);
  rigPart(rig,new THREE.TorusGeometry(.099,.008,5,SEG),mGold,[0,1.042,0],[Math.PI/2,0,0],[1,.7,1]);
  rigPart(rig,new THREE.SphereGeometry(.042,SEG,6),mCowlDark,[-.086,1.082,-.055],[0,0,.3],[1,.85,.7]);
  rigPart(rig,makeTatteredPanelGeometry(.058,.078,.29,5,.035,.018),cloth2('#8f2b2d',{roughness:.9}),[-.094,1.065,-.076],[.06,.12,.14]);
  rigPart(rig,makeTatteredPanelGeometry(.05,.068,.24,5,.03,.014),cloth2('#7d2428',{roughness:.9}),[-.072,1.068,-.08],[.03,.02,-.1]);
  // Tattered red waist cloth edged in gold (front tabard, side panels, swaying back panel)
  const mClothPanel=(widthTop,widthBottom,length,segs,jag,parent,z)=> {
   const goldW=1.13,goldLen=Math.min(1.02,1+.012);
   rigPart(parent,makeTatteredPanelGeometry(widthTop*goldW,widthBottom*goldW,length*goldLen,segs,jag*1.03,.025),mSkirtGold,[0,0,z]);
   rigPart(parent,makeTatteredPanelGeometry(widthTop,widthBottom,length*.985,segs,jag,.03),mSkirt,[0,0,z-.005]);
  };
  const mFront=new THREE.Group();mFront.position.set(0,1.085,-.073);rig.add(mFront);
  mClothPanel(.17,.23,.5,7,.055,mFront,0);
  mergeRigParts(mFront);mFront.rotation.x=.025;
  for(const side of [-1,1]){
   const sideGroup=new THREE.Group();sideGroup.position.set(side*.108,1.085,.004);sideGroup.rotation.y=-side*Math.PI/2;rig.add(sideGroup);
   mClothPanel(.15,.2,.37,6,.05,sideGroup,0);
   mergeRigParts(sideGroup);
  }
  const backPivot=new THREE.Group();backPivot.position.set(0,1.085,.078);backPivot.rotation.y=Math.PI;rig.add(backPivot);
  mClothPanel(.18,.24,.5,7,.06,backPivot,0);
  mergeRigParts(backPivot);backPivot.rotation.x=-.035;
  coatTails.push({pivot:backPivot,baseX:-.035,baseZ:0,amp:.075,phase:2.2});
  // Compact leather backpack with glowing potion vials
  for(const side of [-1,1]){
   rigPart(rig,new THREE.BoxGeometry(.034,.43,.016),mBracer,[side*.078,1.36,-.086],[-.1,side*.18,side*.03]);
   rigPart(rig,new THREE.BoxGeometry(.04,.19,.018),mBracer,[side*.074,1.52,-.02],[-.25,side*.1,side*.02]);
   rigPart(rig,new THREE.BoxGeometry(.038,.018,.22),mBracer,[side*.072,1.56,.032]);
   rigPart(rig,new THREE.BoxGeometry(.04,.23,.016),mBracer,[side*.066,1.43,.088],[-.15,side*-.12,side*-.04]);
   rigPart(rig,new THREE.BoxGeometry(.016,.022,.014),mGold,[side*.078,1.30,-.097]);
  }
  rigPart(rig,new THREE.CapsuleGeometry(.112,.1,4,SEG),mPack,[0,1.335,.165],[0,0,0],[1,1,.58]);
  rigPart(rig,new THREE.BoxGeometry(.21,.085,.14),mPackFlap,[0,1.452,.16],[-.1,0,0]);
  for(const side of [-1,1]){
   rigPart(rig,new THREE.BoxGeometry(.022,.24,.014),mBelt,[side*.052,1.345,.227],[-.02,0,0]);
   rigPart(rig,new THREE.BoxGeometry(.03,.026,.018),mGold,[side*.052,1.258,.238]);
   rigPart(rig,new THREE.CapsuleGeometry(.034,.06,4,SEG),mPackFlap,[side*.126,1.29,.168],[0,0,side*.08]);
  }
  const vialColors=[mVialViolet,mVialTeal,mVialRose];
  [-.06,0,.06].forEach((vx,i)=>{
   rigPart(rig,new THREE.CylinderGeometry(.02,.021,.085,8),mVialGlass,[vx,1.30,.244]);
   rigPart(rig,new THREE.CylinderGeometry(.016,.017,.056,8),vialColors[i],[vx,1.29,.244]);
   rigPart(rig,new THREE.CylinderGeometry(.011,.014,.022,6),mVialGlass,[vx,1.353,.244]);
   rigPart(rig,new THREE.CylinderGeometry(.012,.012,.018,6),mCork,[vx,1.372,.244]);
  });
  rigPart(rig,new THREE.BoxGeometry(.185,.02,.022),mBelt,[0,1.35,.252]);
  for(const sx of [-.085,.085])rigPart(rig,new THREE.SphereGeometry(.008,6,4),mGold,[sx,1.35,.264]);
 }

 // ---- Arms: articulated shoulders and elbows, class bracers, pauldrons and gloved hands ----
 let weaponPivot=null,leftWeaponPivot=null,weaponFX=null,leftWeaponFX=null;
 const forearms=[];
 for(const side of [-1,1]){
  const arm=new THREE.Group();arm.position.set(side*.169,1.515,0);arm.rotation.z=side*.05;rig.add(arm);arms.push(arm);
  const forearm=new THREE.Group();forearm.position.set(0,-.31,0);arm.add(forearm);forearms.push(forearm);
  if(sarah){
   // Loose short linen sleeve, continuous bare forearm and strapped leather bracer.
   rigLathe(arm,mShirt,[[.026,.034],[.05,.014],[.054,-.02],[.051,-.065],[.053,-.105],[.057,-.128]],{zScale:.94,radial:SEG,steps:8});
   rigPart(arm,new THREE.TorusGeometry(.057,.006,4,Math.max(8,SEG)),mShirtTrim,[0,-.13,0],[Math.PI/2,0,0],[1,.94,1]);
   rigLathe(arm,skin,[[.04,-.1],[.045,-.15],[.044,-.22],[.044,-.28],[.04,-.31]],{zScale:.94,radial:SEG,steps:8});
   rigLathe(forearm,skin,[[.04,0],[.038,-.05],[.036,-.11],[.032,-.19],[.028,-.26]],{zScale:.94,radial:SEG,steps:10});
   rigLathe(forearm,mBracer,[[.041,-.075],[.043,-.095],[.042,-.15],[.038,-.215],[.034,-.265]],{zScale:.94,radial:SEG,steps:9});
   for(const ty of [-.095,-.22])rigPart(forearm,new THREE.TorusGeometry(ty<-.2?.0375:.0435,.0055,4,Math.max(6,SEG-2)),mBelt,[0,ty,0],[Math.PI/2,0,0],[1,.94,1]);
   rigPart(forearm,new THREE.BoxGeometry(.018,.02,.011),mGold,[side*.043,-.158,-.006],[0,side*1.2,0]);
  }else if(jackson){
   // Fitted olive sleeve shaped from rounded shoulder to elbow, leather cuff and brass stud.
   rigLathe(arm,rJacket,[[.026,.036],[.051,.012],[.055,-.03],[.052,-.095],[.047,-.18],[.042,-.265],[.04,-.31]],{zScale:.94,radial:SEG,steps:12});
   rigPart(arm,new THREE.TorusGeometry(.0385,.0048,4,Math.max(6,SEG-2)),rJacketDark,[0,-.292,0],[Math.PI/2,0,0],[1,.94,1]);
   rigLathe(forearm,rJacket,[[.04,0],[.041,-.05],[.039,-.12],[.036,-.19],[.033,-.25],[.032,-.265]],{zScale:.94,radial:SEG,steps:10});
   rigLathe(forearm,rLeather,[[.037,-.212],[.041,-.222],[.041,-.252],[.036,-.264]],{zScale:.94,radial:SEG,steps:5});
   rigPart(forearm,new THREE.TorusGeometry(.042,.0065,4,Math.max(6,SEG-2)),rLeatherDark,[0,-.235,0],[Math.PI/2,0,0],[1,.94,1]);
   rigPart(forearm,new THREE.SphereGeometry(.0075,6,4),rBrass,[side*.039,-.235,-.014]);
  }else{
   // Charcoal sleeve with an armored leather bracer and a riveted, layered shoulder pauldron.
   rigLathe(arm,aUnder,[[.025,.036],[.05,.012],[.054,-.03],[.051,-.095],[.047,-.18],[.043,-.265],[.04,-.31]],{zScale:.94,radial:SEG,steps:12});
   rigLathe(forearm,aUnder,[[.04,0],[.04,-.05],[.037,-.12],[.034,-.19],[.031,-.265]],{zScale:.94,radial:SEG,steps:10});
   rigLathe(forearm,aArmor,[[.041,-.065],[.044,-.088],[.042,-.15],[.037,-.215],[.033,-.265]],{zScale:.94,radial:SEG,steps:9});
   for(const ty of [-.102,-.215])rigPart(forearm,new THREE.TorusGeometry(ty<-.2?.037:.044,.006,4,Math.max(6,SEG-2)),aStraps,[0,ty,0],[Math.PI/2,0,0],[1,.94,1]);
   rigPart(forearm,new THREE.BoxGeometry(.022,.024,.012),aSteel,[side*.043,-.158,-.006],[0,side*1.2,0]);
   rigPart(forearm,new THREE.BoxGeometry(.012,.016,.012),aArmorLame,[side*.043,-.158,-.002],[0,side*1.2,0]);
   // Overlapping curved plates follow the deltoid instead of stacked balls.
   rigPart(arm,new THREE.SphereGeometry(.061,SEG,7),aArmor,[side*.002,.014,0],[0,0,side*-.08],[1.05,.52,1.02]);
   rigPart(arm,new THREE.SphereGeometry(.055,SEG,7),aArmorLame,[side*.008,-.032,0],[0,0,side*-.14],[.98,.4,.94]);
   rigPart(arm,new THREE.SphereGeometry(.0065,6,4),aSteel,[side*.053,.012,-.036]);
  }
  // Tailored leather glove on the articulated forearm.
  const glove=jackson?rGlove:james?aGlove:mGlove;
  rigPart(forearm,new THREE.TorusGeometry(.031,.0055,4,Math.max(6,SEG-2)),glove,[0,-.269,0],[Math.PI/2,0,0],[1,.93,1]);
  rigPart(forearm,new THREE.SphereGeometry(.034,SEG,6),glove,[0,-.303,-.004],[.08,0,0],[.86,1.16,.7]);
  const fingerLen=[.03,.035,.033,.027];
  for(let f=0;f<4;f++)rigPart(forearm,new THREE.CapsuleGeometry(.0082,fingerLen[f],3,6),glove,[-.021+f*.014,-.354+Math.abs(f-1.4)*.003,-.012-(f*.0015)],[.22+f*.07,0,(f-1.5)*-.055]);
  rigPart(forearm,new THREE.CapsuleGeometry(.0095,.022,3,6),glove,[-side*.027,-.313,-.011],[.34,0,side*.58]);
  // Hand pivot lives at the wrist; every class weapon attaches here.
  const handPivot=new THREE.Group();handPivot.position.set(0,-.31,-.03);forearm.add(handPivot);
  if(side===1)weaponPivot=handPivot;else leftWeaponPivot=handPivot;
  if(jackson&&side===1){
   weaponFX=buildRevolver(handPivot,{
    steel:rigMat('#b8c2cc',.22,.9,{rim:.22}),darkSteel:rigMat('#4b5563',.32,.82,{rim:.18}),brass:rigMat('#d1a45c',.34,.78,{rim:.24}),wood:rigMat('#5a3823',.62,.08,{kind:'leather',nScale:.6,rim:.1}),glow:rigMat('#ffcf7a',.2,0,{emissive:'#ff9a3c',emissiveIntensity:2.4,transparent:true,opacity:.9,rim:0})
   });
  }else if(james){
   const daggerMats={steel:rigMat('#c2ccd8',.24,.86,{rim:.22,emissive:'#435165',emissiveIntensity:.55}),darkSteel:rigMat('#596273',.3,.82,{rim:.16}),edge:rigMat('#8d5cff',.18,.25,{emissive:'#7d3cff',emissiveIntensity:1.25,transparent:true,opacity:.8,rim:0}),leather:rigMat('#3a2d2b',.78,.05,{kind:'leather',rim:.08}),brass:rigMat('#9e7c49',.4,.66,{rim:.16})};
   const fx=buildCurvedDagger(handPivot,daggerMats,side);
   if(side===1)weaponFX=fx;else leftWeaponFX=fx;
  }else if(sarah&&side===1){
   weaponFX=buildArcaneStaff(handPivot,{wood:mWood,woodLight:mWoodLight,belt:mBelt,gold:mGold,crystalMat:mCrystal,crystalCore:mCrystalCore});
  }
 }
 // ---- Neck, sculpted head, hair and class headgear ----
 rigLathe(rig,skin,[[.052,1.55],[.048,1.61],[.05,1.67]],{zScale:.9,radial:SEG,steps:6});
 const head=new THREE.Group();head.position.set(0,1.79,-.004);
 if(jackson){
  rigPart(head,new THREE.SphereGeometry(.105,SEG+2,Math.max(7,SEG-2)),skin,[0,0,0],[0,0,0],[.86,1.17,.95]);
  rigPart(head,new THREE.SphereGeometry(.078,SEG,6),skin,[0,-.065,-.028],[0,0,0],[.82,.8,.88]);
  rigPart(head,new THREE.ConeGeometry(.016,.05,5),skin,[0,-.006,-.108],[-Math.PI/2,0,0],[1,1,.8]);
  rigPart(head,new THREE.SphereGeometry(.024,6,5),skin,[0,-.043,-.098],[0,0,0],[1,.65,.7]);
  for(const side of [-1,1]){
   rigPart(head,new THREE.SphereGeometry(.026,7,5),skin,[side*.09,-.002,.006],[0,0,0],[.5,1,.72]);
   rigPart(head,new THREE.SphereGeometry(.013,7,5),eyeWhite,[side*.035,.019,-.089],[0,0,0],[1.08,.78,.34]);
   rigPart(head,new THREE.SphereGeometry(.0075,6,5),rHair,[side*.0345,.019,-.0935],[0,0,0],[1,1,.4]);
   rigPart(head,new THREE.SphereGeometry(.0038,5,4),eyeMat,[side*.0345,.019,-.0962],[0,0,0],[1,1,.35]);
   rigPart(head,new THREE.SphereGeometry(.0019,4,3),eyeGlint,[side*.0325,.0225,-.0972]);
   rigPart(head,new THREE.BoxGeometry(.034,.0065,.009),rHair,[side*.036,.045,-.095],[0,0,side*-.12]);
  }
  rigPart(head,new THREE.BoxGeometry(.028,.005,.008),rigMat('#8a5c49',{roughness:.8}),[0,-.048,-.101]);
  // Short brown hair under the hat
  rigPart(head,new THREE.SphereGeometry(.108,SEG+1,7,0,Math.PI*2,0,Math.PI*.62),rHair,[0,.012,.012],[0,0,0],[.98,1.04,.98]);
  for(const side of [-1,1]){
   rigPart(head,new THREE.CapsuleGeometry(.01,.018,3,6),rHair,[side*.079,-.018,-.01],[.06,0,side*.08]);
   rigPart(head,new THREE.CapsuleGeometry(.014,.036,3,6),rHair,[side*.062,-.06,.04],[.2,0,side*.1]);
  }
  // Wide-brim brown explorer hat
  rigPart(head,new THREE.CylinderGeometry(.238,.252,.018,Math.max(18,SEG+8),1),rHat,[0,.088,0],[-.045,0,0],[1,1,.88]);
  rigPart(head,new THREE.TorusGeometry(.245,.011,5,Math.max(18,SEG+8)),rHatTrim,[0,.083,0],[Math.PI/2,0,0],[1,.88,1]);
  rigLathe(head,rHat,[[.152,.09],[.151,.125],[.137,.188],[.11,.216],[.03,.22]],{zScale:.88,radial:SEG+2,steps:8});
  rigPart(head,new THREE.TorusGeometry(.152,.014,5,Math.max(14,SEG+4)),rHatTrim,[0,.108,0],[Math.PI/2,0,0],[1,.88,1]);
  rigPart(head,new THREE.BoxGeometry(.032,.032,.012),rBrass,[.095,.108,-.106],[0,.72,0]);
  rigPart(head,new THREE.BoxGeometry(.016,.018,.016),rHatTrim,[.095,.108,-.11],[0,.72,0]);
 }
 if(james){
  rigPart(head,new THREE.SphereGeometry(.1,SEG+1,Math.max(7,SEG-2)),aFace,[0,0,0],[0,0,0],[.84,1.12,.92]);
  rigPart(head,new THREE.SphereGeometry(.074,SEG,6),aFace,[0,-.062,-.026],[0,0,0],[.8,.78,.86]);
  for(const side of [-1,1]){
   rigPart(head,new THREE.SphereGeometry(.015,7,5),aShadow,[side*.033,.021,-.086],[0,0,side*.14],[1.25,.5,.4]);
   rigPart(head,new THREE.SphereGeometry(.0062,6,5),aEye,[side*.033,.021,-.09],[0,0,side*.14],[1.25,.58,.45]);
  }
  // Shadowed lower face mask
  rigPart(head,new THREE.SphereGeometry(.09,SEG+1,6),aShadow,[0,-.058,-.05],[0,0,0],[1,.62,.6]);
  rigPart(head,new THREE.BoxGeometry(.128,.016,.026),aShadow,[0,-.02,-.086],[.18,0,0]);
  // Pointed black hood with shadowed face opening
  rigPart(head,new THREE.SphereGeometry(.146,Math.max(12,SEG+2),9,Math.PI*1.75,Math.PI*1.5,.06,Math.PI*.9),aHood,[0,.02,.015],[0,0,0],[1.02,1.18,1.06]);
  rigPart(head,new THREE.ConeGeometry(.078,.285,8),aHood,[0,.19,.068],[.58,0,.08]);
  rigPart(head,new THREE.ConeGeometry(.042,.17,6),aHood,[.03,.17,.08],[.72,0,-.2]);
  // Draped hood cowl around the neck and tattered back edges
  rigPart(head,new THREE.TorusGeometry(.104,.022,6,Math.max(12,SEG+2)),aHood,[0,-.122,.008],[Math.PI/2+.08,0,0],[1,.86,1]);
  rigPart(head,new THREE.SphereGeometry(.12,SEG,6),aHood,[0,-.12,.068],[.1,0,0],[1.06,.56,.8]);
  rigPart(head,makeTatteredPanelGeometry(.13,.05,.115,3,.018,.014),aHood,[0,-.12,-.064],[.24,0,0]);
  for(const side of [-1,1])rigPart(head,makeTatteredPanelGeometry(.07,.035,.15,3,.032,.013),aHood,[side*.078,-.09,.1],[-.18,side*.35,side*.25]);
 }
 if(sarah){
  rigPart(head,new THREE.SphereGeometry(.105,SEG+2,Math.max(7,SEG-2)),skin,[0,0,0],[0,0,0],[.86,1.17,.95]);
  rigPart(head,new THREE.SphereGeometry(.078,SEG,6),skin,[0,-.065,-.028],[0,0,0],[.82,.8,.88]);
  rigPart(head,new THREE.ConeGeometry(.015,.046,5),skin,[0,-.006,-.108],[-Math.PI/2,0,0],[1,1,.8]);
  rigPart(head,new THREE.SphereGeometry(.024,6,5),skin,[0,-.043,-.098],[0,0,0],[1,.65,.7]);
  for(const side of [-1,1]){
   rigPart(head,new THREE.SphereGeometry(.026,7,5),skin,[side*.09,-.002,.006],[0,0,0],[.5,1,.72]);
   rigPart(head,new THREE.SphereGeometry(.013,7,5),eyeWhite,[side*.035,.019,-.089],[0,0,0],[1.08,.78,.34]);
   rigPart(head,new THREE.SphereGeometry(.0075,6,5),mHair,[side*.0345,.019,-.0935],[0,0,0],[1,1,.4]);
   rigPart(head,new THREE.SphereGeometry(.0038,5,4),eyeMat,[side*.0345,.019,-.0962],[0,0,0],[1,1,.35]);
   rigPart(head,new THREE.SphereGeometry(.0019,4,3),eyeGlint,[side*.0325,.0225,-.0972]);
   rigPart(head,new THREE.BoxGeometry(.033,.0065,.009),mHair,[side*.036,.045,-.095],[0,0,side*-.12]);
  }
  rigPart(head,new THREE.BoxGeometry(.028,.005,.008),rigMat('#965f55',{roughness:.8}),[0,-.048,-.101]);
  // Messy shoulder-length brown hair: full crown, swept fringe, side locks and a soft back mass
  rigPart(head,new THREE.SphereGeometry(.112,Math.max(10,SEG+4),10,0,Math.PI*2,0,Math.PI*.45),mHair,[0,.03,.008],[0,0,0],[1.03,1.04,1.03]);
  // Crown locks break up the silhouette of the crown
  rigPart(head,new THREE.SphereGeometry(.1,SEG+1,7),mHair,[0,-.09,.052],[.08,0,0],[1.16,1.24,.64]);
  const lock=(x,y,z,len,rad,rz,rx,rz2=1,ry=0)=>rigPart(head,new THREE.CapsuleGeometry(rad,len,3,6),mHair,[x,y,z],[rx,ry,rz],[1,1,rz2]);
  // Crown locks swept back from a loose side part
  lock(-.034,.128,.004,.05,.022,.5,.12,.8,.3);
  lock(.026,.132,.018,.055,.021,-.42,.15,.8,-.25);
  lock(-.068,.108,.03,.05,.02,.85,.2,.75,.35);
  lock(.072,.106,.04,.052,.019,-.8,.25,.75,-.3);
  // Side-swept bangs lying on the forehead above the brows
  lock(-.058,.078,-.094,.03,.0125,.95,.03,.8,.16);
  lock(-.024,.082,-.099,.034,.013,.85,.02,.82,.12);
  lock(.012,.084,-.1,.034,.013,.78,.02,.82,-.04);
  lock(.048,.08,-.096,.032,.0125,.86,.03,.8,-.14);
  lock(.074,.065,-.086,.03,.012,.6,.05,.8,-.2);
  lock(-.078,.06,-.082,.032,.012,.5,.06,.8,.22);
  // Face-framing shoulder-length locks flare outward over the cowl
  for(const side of [-1,1]){
   lock(side*.089,.01,-.012,.036,.014,side*.06,.06,.84);
   lock(side*.102,-.072,-.018,.108,.017,side*.22,.04,.82);
   lock(side*.128,-.168,-.028,.08,.015,side*.12,.08,.8);
   lock(side*.077,-.076,-.024,.09,.015,side*.05,.02,.8);
  }
 }
 mergeRigParts(head);
 const headPivot=new THREE.Group();headPivot.position.copy(head.position);rig.add(headPivot);head.position.set(0,0,0);headPivot.add(head);

 for(const f of forearms)mergeRigParts(f);
 for(const a of arms)mergeRigParts(a);
 for(const l of legs)mergeRigParts(l);
 mergeRigParts(rig);

 // Soft ground contact shadows: a broad ambient pool plus each boot (root-level so jumps do not lift them).
 addContactShadow(root,1.04,1.32,.008,.34);
 for(const side of [-1,1]){
  const blob=new THREE.Mesh(contactShadowGeo,contactShadowMaterial);blob.position.set(side*.10,.014,-.035);blob.scale.set(.3,1,.44);blob.renderOrder=1;root.add(blob);
 }

 const nameTag=document.createElement('div');nameTag.textContent=name;nameTag.className='character-tag';document.querySelector('#game').appendChild(nameTag);
 return {name,root,rig,arms,legs,forearms,knees,tag:nameTag,walk:0,coat,headPivot,weaponPivot,leftWeaponPivot,weaponFX,leftWeaponFX,pose:{attack:0,spell:0,impact:0},baseRigY:0,moveBlend:0,sprintBlend:0,dodge:0,jump:0,castHop:0,weaponKick:0,coatTails};
}

const jackson=makeCharacter('JACKSON','#617b5b','#392c25','#c9935e');
const james=makeCharacter('JAMES','#344f68','#3c3028','#a6c5a2');
const sarah=makeCharacter('SARAH','#8c6256','#5b382c','#d2ba77');
const party=[jackson,james,sarah];party.forEach(c=>scene.add(c.root));
// One pooled warm/arcane light follows the active weapon and flickers softly.
const weaponAuraLight=new THREE.PointLight('#ffb45e',0,5.5,2);weaponAuraLight.visible=false;scene.add(weaponAuraLight);
const weaponAuraPos=new THREE.Vector3();

// The far end of the trail opens into a monumental ancient portal with a blue-purple vortex.
const portalRig=new THREE.Group();portalRig.position.set(3,4.6,-72);portalRig.scale.setScalar(1.95);forest.add(portalRig);
const portalLift=1.36,portalBaseScale=1.95;
const portalShader=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uTime:{value:0},uColor:{value:new THREE.Color('#715cff')}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
 void main(){
  vec2 p=(vUv-.5)*2.0; float r=length(p); if(r>1.0) discard;
  float a=atan(p.y,p.x), rr=max(r,0.001), spin=uTime*1.55;
  float armA=sin(a*3.0+log(rr+0.11)*5.2-spin);
  float armB=sin(a*5.0-log(rr+0.16)*4.1+spin*0.72+1.3);
  float arms=pow(max(0.0,0.5+0.5*armA),3.0);
  float arms2=pow(max(0.0,0.5+0.5*armB),4.2);
  float fine=0.5+0.5*sin(a*14.0+rr*26.0-spin*2.6);
  float rim=smoothstep(0.70,0.95,r);
  vec3 deep=vec3(0.004,0.012,0.085);
  vec3 mid=vec3(0.012,0.055,0.42);
  vec3 azure=vec3(0.015,0.15,0.92);
  vec3 violet=mix(vec3(0.16,0.035,0.62),uColor*0.3,0.3);
  vec3 ice=vec3(0.34,0.62,0.95);
  vec3 col=mix(deep,mid,smoothstep(0.08,0.86,r));
  col=mix(col,azure,arms*(0.28+0.60*smoothstep(0.08,0.78,r)));
  col=mix(col,violet,arms2*0.46*(1.0-rim*0.3));
  col=mix(col,ice,arms*arms2*rim*0.45+pow(fine,6.0)*0.16*rim);
  float heart=1.0-smoothstep(0.0,0.20,r);
  col=mix(col,vec3(0.08,0.36,0.92),heart*0.55);
  float halo=exp(-pow((r-0.32)*9.0,2.0))*(0.35+0.35*armA);
  col+=vec3(0.05,0.22,0.7)*max(halo,0.0)*0.5;
  col*=mix(1.0,0.7,rim);
  col+=vec3(0.16,0.42,0.9)*smoothstep(0.93,0.985,r)*(1.0-smoothstep(0.993,1.0,r))*0.42;
  float edge=smoothstep(1.0,0.962,r);
  gl_FragColor=vec4(col,edge*0.97);
 }`});
const portalFace=makeMesh(new THREE.CircleGeometry(1.9,64),portalShader,portalRig);portalFace.scale.set(.66,.66,1);portalFace.position.set(0,portalLift,.08);
const portalRingMat=new THREE.MeshBasicMaterial({color:'#4a7cff'});portalRingMat.userData.bloom=true;
const portalRing=makeMesh(new THREE.TorusGeometry(2.02,.13,12,72),portalRingMat,portalRig);portalRing.scale.set(.67,.67,.67);portalRing.position.y=portalLift;
const portalOuterMat=new THREE.MeshBasicMaterial({color:'#77c8ff'});portalOuterMat.userData.bloom=true;
const portalOuter=makeMesh(new THREE.TorusGeometry(2.24,.055,8,72),portalOuterMat,portalRig);portalOuter.scale.set(.655,.655,.655);portalOuter.position.y=portalLift;
const portalStoneMat=mat('#555a51',.9);weatherStone(portalStoneMat,73,.07);portalStoneMat.emissive=new THREE.Color('#13202e');portalStoneMat.emissiveIntensity=.55;portalStoneMat.userData.bloom=false;
const portalLight=new THREE.PointLight('#7186ff',16,28,1.55);portalLight.position.set(0,portalLift,3);portalRig.add(portalLight);
const portalInnerLight=new THREE.PointLight('#ad66ff',7,12,1.8);portalInnerLight.position.set(0,portalLift,1);portalRig.add(portalInnerLight);

// Twilight forest atmosphere: deep blue fog, cyan canopy light and projected god-rays.
scene.fog=new THREE.FogExp2('#081221',.0092);
scene.background=new THREE.Color('#03070f');
hemi.color.set('#a9b5ed');hemi.groundColor.set('#17152f');hemi.intensity=1.12;
hemiFill.color.set('#6c83f2');hemiFill.groundColor.set('#2d2148');hemiFill.intensity=.34;
sun.color.set('#b9d9dd');sun.intensity=2.15;setSunDirection(-32,52,3);
fill.color.set('#67aeca');fill.intensity=.92;
ambientGlow.visible=true;ambientGlow.position.set(2,2,-38);

// Glowing butterflies flutter above the trail and ground foliage.
const forestButterflies=[];
for(let i=0;i<16;i++){
  const t=rand(),p=pathCurve.getPoint(t);const butterfly=new THREE.Group();butterfly.position.set(p.x+(rand()-.5)*4,.8+rand()*1.8,p.z+(rand()-.5)*4);forest.add(butterfly);
  const wingMat=mat(i%3?'#77e7ff':'#c48cff',.35,0,{emissive:i%3?'#3e9fc1':'#7651bd',emissiveIntensity:1.25,side:THREE.DoubleSide});
  for(const side of [-1,1]){const wing=makeMesh(new THREE.CircleGeometry(.12,8),wingMat,butterfly);wing.position.x=side*.11;wing.scale.set(side,.65,.1)}
  forestButterflies.push({mesh:butterfly,base:butterfly.position.clone(),phase:rand()*Math.PI*2,speed:.55+rand()*.5});
}

// Cyan-rune signpost on the approach to the portal.
const sign=new THREE.Group();sign.position.set(-5.7,.05,-56);sign.rotation.y=.42;forest.add(sign);addContactShadow(sign,3.1,.95,.012,.4);
const signPost=makeMesh(new THREE.CylinderGeometry(.12,.18,2.4,8),materials.barkLight,sign);signPost.position.y=1.2;setShadow(signPost);
const signBoard=makeMesh(new THREE.BoxGeometry(2.25,.72,.16),materials.barkLight,sign);signBoard.position.set(.65,2.05,.02);signBoard.rotation.z=.08;setShadow(signBoard);
for(let i=0;i<5;i++){const rune=makeMesh(new THREE.TorusGeometry(.09+i*.018,.012,5,12,Math.PI*1.45),materials.cyanGlow,sign);rune.position.set(.15+i*.35,2.05,.11);rune.rotation.z=.2+i*.12}

// A layered, animated waterfall anchors the right-hand side of the forest approach.
const waterfallShader=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{uTime:{value:0}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; varying vec2 vUv; void main(){float fall=vUv.y*18.0-uTime*5.5;float threads=.45+.55*sin(fall+sin(vUv.x*31.0)*1.7);float fine=.35+.65*sin(vUv.x*82.0+uTime*2.1);float edge=smoothstep(0.0,.075,vUv.x)*(1.0-smoothstep(.925,1.0,vUv.x));float foam=smoothstep(.82,1.0,vUv.y)*(.45+.55*threads);float alpha=edge*(.42+.38*threads)*(.65+foam*.35);vec3 c=mix(vec3(.18,.58,.67),vec3(.82,.95,.88),threads*.62+fine*.14);c=mix(c,vec3(.95,.99,.91),foam*.7);gl_FragColor=vec4(c,alpha);}`});
const waterfall=new THREE.Group();waterfall.position.set(19.2,0,-21.5);forest.add(waterfall);
for(let i=0;i<5;i++){const rock=makeMesh(new THREE.DodecahedronGeometry(.55+rand()*.55,1),i%2?materials.stone:materials.moss,waterfall);rock.position.set(-2.8+i*1.42,4.85+(rand()-.5)*.45,.05);rock.scale.set(1.15,.65,.72);rock.rotation.set(rand(),rand()*4,rand());setShadow(rock)}
const mainFall=makeMesh(new THREE.PlaneGeometry(5.6,5.4,1,1),waterfallShader,waterfall);mainFall.position.set(0,2.65,.18);mainFall.rotation.y=.08;
const rearFall=makeMesh(new THREE.PlaneGeometry(4.2,4.9,1,1),new THREE.MeshBasicMaterial({color:'#75d4d6',transparent:true,opacity:.22,depthWrite:false,side:THREE.DoubleSide}),waterfall);rearFall.position.set(.25,2.62,-.12);rearFall.rotation.y=-.12;
const pool=makeMesh(new THREE.CircleGeometry(3.35,28),streamShader,waterfall);pool.position.set(.2,-.035,.75);pool.rotation.x=-Math.PI/2;pool.scale.set(1.15,.42,1);
for(let i=0;i<3;i++){const foam=makeMesh(new THREE.TorusGeometry(.75+i*.55,.055+i*.018,6,18),mat('#c8eee3',.25,0,{emissive:'#85c9c1',emissiveIntensity:.35,transparent:true,opacity:.7}),waterfall);foam.position.set((i-1)*.25,.08,.72+i*.42);foam.rotation.x=Math.PI/2;foam.scale.set(1.35,.55,1)}
for(const [x,z] of [[16,2],[15,26]]){
  const fall=makeMesh(new THREE.PlaneGeometry(2.1,1.9),new THREE.MeshBasicMaterial({color:'#69dbe4',transparent:true,opacity:.48,depthWrite:false,side:THREE.DoubleSide}),forest);
  fall.position.set(x,.75,z);fall.rotation.y=Math.PI/2;
}

// Mossy stone stairs at the portal, plus rune stones flanking the threshold.
for(let i=0;i<7;i++){const step=makeMesh(new THREE.BoxGeometry(7-i*.18,.38,1.15),i%2?portalStoneMat:materials.moss);step.position.set(3,4.6-i*.42,-67-i*.72);step.castShadow=true;step.receiveShadow=true;forest.add(step)}
for(const side of [-1,1]){
  const standing=makeMesh(new THREE.CylinderGeometry(.48,.64,3.8,7),portalStoneMat);standing.position.set(3+side*5.1,2.15,-72.4);standing.rotation.z=side*.07;standing.castShadow=true;forest.add(standing);
  const standingShadow=addContactShadow(forest,1.85,1.85,.18,.42);standingShadow.position.set(3+side*5.1,.18,-72.4);
  for(let j=0;j<4;j++){const rune=makeMesh(new THREE.BoxGeometry(.055,.34,.025),materials.cyanGlow,forest);rune.position.set(3+side*5.1+(j-1.5)*.18,1.4+j*.55,-71.95);rune.rotation.z=(j%2?-.5:.5)}
}
const portalVortexLight=new THREE.PointLight('#79dfff',15,26,1.4);portalVortexLight.position.set(3,7.4,-71.0);forest.add(portalVortexLight);

// Sky realm: a broad green crown atop a vast floating island, with a sheer stone underside.
function makeIsland(parent,x,z,r,scale=1){
 const group=new THREE.Group();group.position.set(x,0,z);parent.add(group);
 const verts=[],colors=[],indices=[],rings=12,segments=72;
 const palette=[new THREE.Color('#415b44'),new THREE.Color('#50664b'),new THREE.Color('#66704d')];
 for(let j=0;j<=rings;j++){
  const t=j/rings,rad=r*t;
  for(let i=0;i<segments;i++){
   const a=i/segments*Math.PI*2;const wobble=1+.035*Math.sin(a*5+x*.03)+.022*Math.cos(a*11+z*.04);
   const rr=rad*wobble;const edge=Math.pow(t,3.4);const y=.15+Math.sin(a*3+x)*.13*t+Math.cos(a*5+z)*.12*t-edge*1.9;
   verts.push(Math.cos(a)*rr*scale,y,Math.sin(a)*rr*scale);
   const mix=Math.min(.75,t*.5+Math.max(0,y)*.12);const c=palette[0].clone().lerp(palette[1],mix);if(t>.87)c.lerp(palette[2],(t-.87)/.13);colors.push(c.r,c.g,c.b);
  }
 }
 for(let j=0;j<rings;j++)for(let i=0;i<segments;i++){const a=j*segments+i,b=j*segments+(i+1)%segments,c=(j+1)*segments+i,d=(j+1)*segments+(i+1)%segments;indices.push(a,c,b,b,c,d)}
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeVertexNormals();
 const top=makeMesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94}),group);top.receiveShadow=true;top.castShadow=true;
 const undersideRadius=r*.78,undersideDepth=undersideRadius*scale*.55;
 const underside=makeMesh(new THREE.SphereGeometry(undersideRadius,32,20),mat('#3a4541',1),group);
 underside.scale.set(scale,undersideDepth/undersideRadius,scale);underside.position.y=-undersideDepth+.08;
 underside.castShadow=true;underside.receiveShadow=true;
 return group;
}
const mainIsland=makeIsland(skyWorld,0,0,28);
// Broken terraces and smaller floating fragments under the main landmass.
for(let i=0;i<26;i++){
 const a=rand()*Math.PI*2,r=25+rand()*6,s=.45+rand()*1.9;
 const rock=makeMesh(new THREE.DodecahedronGeometry(s,1),i%4?materials.stone:materials.stone2,mainIsland);
 rock.position.set(Math.cos(a)*r,-1.4-rand()*3,Math.sin(a)*r);rock.scale.set(1.4,.8+rand()*1.6,1.2);rock.rotation.set(rand(),rand()*4,rand());rock.castShadow=true;
}
// Mounded grass, paving fragments and old standing stones.
for(let i=0;i<44;i++){
 const a=rand()*Math.PI*2,r=5+rand()*20,x=Math.cos(a)*r,z=Math.sin(a)*r;
 const rock=makeMesh(new THREE.DodecahedronGeometry(.22+rand()*.75,0),i%4?materials.moss:materials.stone2,mainIsland);
 rock.position.set(x,.12+Math.max(0,1-r/28)*.18,z);rock.scale.set(1.4,.6+rand()*.5,1);rock.rotation.set(rand(),rand(),rand());rock.castShadow=true;
}
// Ruined arch, plinths, glyph stones and old crystal growths.
const ruinMat=mat('#747762',.91);weatherStone(ruinMat,91,.06);const crystalMaterials=[materials.crystal,materials.lilac,mat('#8de3e1',.2,.1,{emissive:'#4cb8c0',emissiveIntensity:1.5})];
function pillar(parent,x,z,h=4,w=.65){const body=makeMesh(new THREE.BoxGeometry(w,h,w),ruinMat,parent);body.position.set(x,h/2+.18,z);body.rotation.y=(rand()-.5)*.16;body.castShadow=true;body.receiveShadow=true;const cap=makeMesh(new THREE.BoxGeometry(w*1.3,.28,w*1.3),materials.stone2,parent);cap.position.set(x,h+.3,z);cap.rotation.y=body.rotation.y;const shadow=addContactShadow(parent,w*3.4,w*3.4,.165,.42);shadow.position.x=x;shadow.position.z=z;return body}
for(const [x,z,h] of [[-8,-7,7],[-5,-8,5],[8,-8,6],[11,-4,4],[-12,3,5],[13,7,5],[4,12,3],[-3,14,4]])pillar(mainIsland,x,z,h,.72);
// Crystal blades clustered in the sanctuary.
for(let i=0;i<48;i++){
 const a=rand()*Math.PI*2,r=4+rand()*19,x=Math.cos(a)*r,z=Math.sin(a)*r;
 if(Math.abs(x)<4&&z<5&&z>-11)continue;
 const h=.55+rand()*2.9,cr=makeMesh(new THREE.ConeGeometry(.82,2,5,1),crystalMaterials[Math.floor(rand()*3)],mainIsland);
 cr.scale.set(.32+rand()*.36,h,.32+rand()*.36);cr.position.set(x,.42+h*.74,z);cr.rotation.y=rand()*Math.PI;cr.rotation.x=(rand()-.5)*.16;cr.castShadow=true;
}
// Stone bridges lead toward two smaller sky-isles; missing slabs make the crossing feel ancient.
const eastIsle=makeIsland(skyWorld,52,-7,13,.83),westIsle=makeIsland(skyWorld,-52,5,12,.9),farIsle=makeIsland(skyWorld,4,-68,17,.92);
function bridge(x1,z1,x2,z2,count=15){
 const dx=x2-x1,dz=z2-z1,len=Math.hypot(dx,dz),angle=Math.atan2(-dz,dx);
 for(let i=0;i<count;i++){
  if(i===6||i===count-4)continue;const t=(i+.5)/count;
  const slab=makeMesh(new THREE.BoxGeometry(len/count*.84,.42,2.7),i%4===0?materials.stone2:materials.stone,skyWorld);
  slab.position.set(x1+dx*t,.06+Math.sin(t*Math.PI)*.08,z1+dz*t);slab.rotation.y=angle;slab.castShadow=true;slab.receiveShadow=true;
 }
}
bridge(23,0,42,-5,17);bridge(-23,1,-42,4,17);bridge(2,-24,3,-50,17);
// Walkable footprint for the sky realm: the main isle, both satellite isles, and the bridge decks.
const skyWalkIslands=[{x:0,z:0,r:28.4},{x:52,z:-7,r:12.2},{x:-52,z:5,r:12.2},{x:4,z:-68,r:18.4}];
const skyWalkBridges=[[23,0,42,-5],[-23,1,-42,4],[2,-24,3,-50]];
const skyBridgeWidth=2.2;
function skyWalkable(x,z){
 for(const isle of skyWalkIslands){const dx=x-isle.x,dz=z-isle.z;if(dx*dx+dz*dz<isle.r*isle.r)return true}
 for(const [x1,z1,x2,z2] of skyWalkBridges){
  const dx=x2-x1,dz=z2-z1,len2=dx*dx+dz*dz||1;
  const t=clamp(((x-x1)*dx+(z-z1)*dz)/len2,0,1);
  const px=x1+dx*t,pz=z1+dz*t,ox=x-px,oz=z-pz;
  if(ox*ox+oz*oz<skyBridgeWidth*skyBridgeWidth)return true;
 }
 return false;
}
for(let i=0;i<8;i++){pillar(eastIsle,(rand()-.5)*15,(rand()-.5)*15,2+rand()*4,.6);}
for(let i=0;i<7;i++){const c=makeMesh(new THREE.ConeGeometry(.65,3+rand()*3,5),crystalMaterials[i%3],westIsle);c.position.set((rand()-.5)*14,2,(rand()-.5)*14);c.rotation.z=(rand()-.5)*.2;c.castShadow=true;}
// A far-off monumental ring hints at more of the world beyond this chapter.
const farArch=makeMesh(new THREE.TorusGeometry(7,.45,10,40),mat('#81958b',.72,.1,{emissive:'#315a56',emissiveIntensity:.35}),farIsle);farArch.position.set(0,8,2);farArch.scale.y=1.5;farArch.rotation.x=.06;farArch.castShadow=true;
// Waterfalls are luminous translucent curtains that vanish into layers of cloud.
const waterShader=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{uTime:{value:0}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; varying vec2 vUv; void main(){float bands=.5+.5*sin(vUv.y*44.0-uTime*3.6+sin(vUv.x*11.0)*2.0);float edge=smoothstep(0.0,.12,vUv.x)*(1.0-smoothstep(.88,1.0,vUv.x));float alpha=edge*(.13+.16*bands)*(1.0-smoothstep(.74,1.0,vUv.y));vec3 c=mix(vec3(.29,.64,.65),vec3(.76,.91,.85),bands*.65);gl_FragColor=vec4(c,alpha);}`});
for(let i=0;i<10;i++){
 const a=i/10*Math.PI*2,x=Math.cos(a)*25.3,z=Math.sin(a)*25.3;
 const sheet=makeMesh(new THREE.PlaneGeometry(7+rand()*5,27+rand()*7),waterShader,mainIsland);sheet.position.set(x,-13,z);sheet.rotation.y=a+Math.PI/2;sheet.rotation.x=.04;
}
const cloudMat=new THREE.MeshStandardMaterial({color:'#d9e7dc',roughness:1,transparent:true,opacity:.27,depthWrite:false});
for(let i=0;i<37;i++){
 const cloud=new THREE.Group();skyWorld.add(cloud);const x=(rand()-.5)*150,z=(rand()-.5)*120;
 for(let j=0;j<4;j++){const puff=makeMesh(new THREE.SphereGeometry(1,10,8),cloudMat,cloud);puff.position.set((rand()-.5)*8,rand()*1.8,(rand()-.5)*5);puff.scale.set(3+rand()*4,1.1+rand()*1.6,2+rand()*3)}cloud.position.set(x,-24+rand()*4,z);
}
// Lightweight firefly/spore Points stay in their realm; positions are updated in-place with no per-frame allocations.
const forestMoteCount=isMobileQuality?320:520;
const forestMotePositions=new Float32Array(forestMoteCount*3),forestMoteBaseX=new Float32Array(forestMoteCount),forestMoteBaseY=new Float32Array(forestMoteCount),forestMoteBaseZ=new Float32Array(forestMoteCount);
const forestMoteSeeds=new Float32Array(forestMoteCount*4);
for(let i=0;i<forestMoteCount;i++){
  const j=i*3,k=i*4,x=(rand()-.5)*68,z=rand()*122-68,y=.45+rand()*8.5;
  forestMotePositions[j]=x;forestMotePositions[j+1]=y;forestMotePositions[j+2]=z;forestMoteBaseX[i]=x;forestMoteBaseY[i]=y;forestMoteBaseZ[i]=z;
  forestMoteSeeds[k]=rand()*Math.PI*2;forestMoteSeeds[k+1]=.18+rand()*.42;forestMoteSeeds[k+2]=.28+rand()*1.35;forestMoteSeeds[k+3]=rand()<.14?1:0;
}
const forestMoteGeo=new THREE.BufferGeometry();forestMoteGeo.setAttribute('position',new THREE.BufferAttribute(forestMotePositions,3));
const forestMotePoints=new THREE.Points(forestMoteGeo,new THREE.PointsMaterial({color:'#a3e47d',size:.065,transparent:true,opacity:.72,depthWrite:false,sizeAttenuation:true,blending:THREE.AdditiveBlending}));forest.add(forestMotePoints);
const skyMoteCount=90;
const skyMotePositions=new Float32Array(skyMoteCount*3),skyMoteSeeds=new Float32Array(skyMoteCount*3);
for(let i=0;i<skyMoteCount;i++){
  const j=i*3;skyMotePositions[j]=(rand()-.5)*46;skyMotePositions[j+1]=1+rand()*11;skyMotePositions[j+2]=(rand()-.5)*46;
  skyMoteSeeds[j]=rand()*8;skyMoteSeeds[j+1]=.3+rand()*.6;skyMoteSeeds[j+2]=skyMotePositions[j+1];
}
const skyMoteGeo=new THREE.BufferGeometry();skyMoteGeo.setAttribute('position',new THREE.BufferAttribute(skyMotePositions,3));
const skyMotePoints=new THREE.Points(skyMoteGeo,new THREE.PointsMaterial({color:'#aef4d7',size:.09,transparent:true,opacity:.78,depthWrite:false,sizeAttenuation:true,blending:THREE.AdditiveBlending}));skyWorld.add(skyMotePoints);

// Edge-only instanced vegetation: keeps the center walking lane untouched and uses no colliders or shadows.
const edgeDetailCount=isMobileQuality?420:760;
const grassGeo=new THREE.ConeGeometry(.055,.72,3);grassGeo.translate(0,.36,0);
const pebbleGeo=new THREE.DodecahedronGeometry(.09,0);
const leafGeo=new THREE.OctahedronGeometry(.11,0);
const grassMesh=new THREE.InstancedMesh(grassGeo,mat('#41643d',.78),edgeDetailCount);
const pebbleMesh=new THREE.InstancedMesh(pebbleGeo,materials.stone2,edgeDetailCount);
const leafMesh=new THREE.InstancedMesh(leafGeo,mat('#58784b',.72),edgeDetailCount);
const dummy=new THREE.Object3D();let placed=0;
for(let i=0;i<edgeDetailCount*3&&placed<edgeDetailCount;i++){
  const t=rand(),p=pathCurve.getPoint(t),tan=pathCurve.getTangent(t),n=new THREE.Vector3(-tan.z,0,tan.x).normalize();
  const side=i%2?-1:1,offset=3.25+rand()*3.8;p.addScaledVector(n,side*offset);
  if(pathDistance(p.x,p.z)<3.05)continue;
  dummy.position.set(p.x,.02,p.z);dummy.rotation.set(rand()*.12,rand()*Math.PI*2,rand()*.12);dummy.scale.set(.7+rand(),.7+rand()*.9,.7+rand());dummy.updateMatrix();
  grassMesh.setMatrixAt(placed,dummy.matrix);
  dummy.position.set(p.x+(rand()-.5)*.32,.07,p.z+(rand()-.5)*.32);dummy.rotation.set(rand()*Math.PI,rand()*Math.PI,rand()*Math.PI);dummy.scale.set(.75+rand(),.45+rand()*.35,.75+rand());dummy.updateMatrix();pebbleMesh.setMatrixAt(placed,dummy.matrix);
  dummy.position.set(p.x+(rand()-.5)*.25,.22+rand()*.38,p.z+(rand()-.5)*.25);dummy.rotation.set(rand()*Math.PI,rand()*Math.PI,rand()*Math.PI);dummy.scale.set(.6+rand()*.7,.25+rand()*.35,.6+rand()*.7);dummy.updateMatrix();leafMesh.setMatrixAt(placed,dummy.matrix);placed++;
}
grassMesh.count=pebbleMesh.count=leafMesh.count=placed;grassMesh.castShadow=grassMesh.receiveShadow=false;pebbleMesh.castShadow=pebbleMesh.receiveShadow=false;leafMesh.castShadow=leafMesh.receiveShadow=false;
for(const mesh of [grassMesh,pebbleMesh,leafMesh]){mesh.frustumCulled=true;mesh.computeBoundingSphere()}
forest.add(grassMesh,pebbleMesh,leafMesh);

// Lightweight pooled combat visuals: gun flashes, sword arcs, and spell motes reuse scene meshes.
const combatEffectPools={particles:[],swordArcs:[],glows:[]};
for(let i=0;i<18;i++){
 const particle=makeMesh(new THREE.SphereGeometry(.055,6,4),mat(i%3?'#ffd58a':'#8cecff',.28,0,{transparent:true,opacity:0,depthWrite:false,emissive:i%3?'#ff9d45':'#41cfff',emissiveIntensity:2.2}),scene);
 particle.visible=false;combatEffectPools.particles.push({mesh:particle,life:0,velocity:new THREE.Vector3(),base:new THREE.Vector3()});
}
for(let i=0;i<4;i++){
 const arc=makeMesh(new THREE.TorusGeometry(.48,.018,5,28,Math.PI*.72),mat('#6b28d6',.2,.5,{transparent:true,opacity:0,depthWrite:false,emissive:'#7e35e8',emissiveIntensity:1.25}),scene);
 arc.visible=false;combatEffectPools.swordArcs.push({mesh:arc,life:0});
}
const reusableSpellLight=new THREE.PointLight('#72dfff',0,5,2);reusableSpellLight.visible=false;scene.add(reusableSpellLight);

// PS3-style combat feedback: impact sparks, gun tracers, violet slash ribbons and floating damage.
const combatFx={sparks:[],tracers:[],slashes:[],damage:[]};
for(let i=0;i<34;i++){
 const spark=makeMesh(new THREE.TetrahedronGeometry(.028,0),mat(i%3?'#ffcf7a':'#ff8a3c',.25,0,{transparent:true,opacity:0,depthWrite:false,emissive:i%3?'#ffb04d':'#ff7a2a',emissiveIntensity:1.6}),scene);
 spark.visible=false;combatFx.sparks.push({mesh:spark,life:0,velocity:new THREE.Vector3()});
}
for(let i=0;i<10;i++){
 const tracer=makeMesh(new THREE.CylinderGeometry(.002,.009,1,5,1,true),mat('#ffd89a',.2,0,{transparent:true,opacity:0,depthWrite:false,emissive:'#ffb45e',emissiveIntensity:2.8,blending:THREE.AdditiveBlending}),scene);
 tracer.visible=false;combatFx.tracers.push({mesh:tracer,life:0});
}
for(let i=0;i<10;i++){
 const slash=makeMesh(new THREE.TorusGeometry(.55,.026,5,30,Math.PI*.82),mat('#6b28d6',.18,.1,{transparent:true,opacity:0,depthWrite:false,emissive:'#7e35e8',emissiveIntensity:1.25,blending:THREE.AdditiveBlending}),scene);
 slash.visible=false;combatFx.slashes.push({mesh:slash,life:0,spin:0});
}
const damageLayer=document.createElement('div');damageLayer.id='damage-layer';document.querySelector('#game').appendChild(damageLayer);
for(let i=0;i<16;i++){
 const el=document.createElement('div');el.className='damage-number';el.style.opacity='0';damageLayer.appendChild(el);
 combatFx.damage.push({el,life:0,lifeMax:1,world:new THREE.Vector3(),drift:new THREE.Vector3()});
}
function combatImpactPoint(active,distance=2.4,height=1.2){
 const dir=new THREE.Vector3(0,0,-1).applyQuaternion(active.root.quaternion);
 return active.root.position.clone().addScaledVector(dir,distance).setY(active.root.position.y+height);
}
function spawnSparks(pos,color,count=10,power=1){
 let made=0;
 for(const item of combatFx.sparks){
  if(made>=count)break;if(item.life>0)continue;
  item.life=.22+Math.random()*.22;item.mesh.visible=true;item.mesh.position.copy(pos);
  item.mesh.material.color.set(color);item.mesh.material.emissive.set(color);
  item.velocity.set((Math.random()-.5)*3.4,Math.random()*3.4,(Math.random()-.5)*3.4).multiplyScalar(power);
  item.mesh.scale.setScalar(.6+Math.random()*.9);made++;
 }
}
function spawnTracer(from,dir,color='#ffd89a',length=8){
 const item=combatFx.tracers.find(t=>t.life<=0)||combatFx.tracers[0];
 item.life=.13;item.mesh.visible=true;
 item.mesh.material.color.set(color);item.mesh.material.emissive.set(color);
 const end=from.clone().addScaledVector(dir,length),mid=from.clone().add(end).multiplyScalar(.5);
 item.mesh.position.copy(mid);item.mesh.scale.set(1,length,1);
 item.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.clone().normalize());
 return end;
}
function spawnSlash(pos,dir,color='#8a45ff',side=1,scale=1){
 const item=combatFx.slashes.find(s=>s.life<=0)||combatFx.slashes[0];
 item.life=.3;item.mesh.visible=true;item.mesh.position.copy(pos);
 item.mesh.material.color.set(color);item.mesh.material.emissive.set(color);
 item.mesh.rotation.set(-.35,Math.atan2(dir.x,dir.z)+side*.25,side*.55);
 item.mesh.scale.setScalar(scale);item.spin=side*7;
}
function spawnDamageNumber(pos,amount,kind='melee'){
 const item=combatFx.damage.find(d=>d.life<=0)||combatFx.damage[0];
 item.life=1;item.lifeMax=1;item.world.copy(pos);item.world.x+=(Math.random()-.5)*.5;
 item.drift.set((Math.random()-.5)*.6,1.1,(Math.random()-.5)*.4);
 item.el.textContent=String(Math.max(1,Math.round(amount)));
 item.el.className='damage-number '+kind;
 item.el.style.opacity='1';
}
function triggerHitStop(seconds=.06,shake=.12){
 combatState.hitStop=Math.max(combatState.hitStop||0,seconds);
 combatState.shakeTime=Math.max(combatState.shakeTime||0,.26);
 combatState.shakeStrength=Math.max(combatState.shakeStrength||0,shake);
}

// Register emissive-only bloom targets after scene geometry is built.
const magicalForest=buildMagicalForest({
  forest,skyWorld,scene,portalRig,materials,mat,makeMesh,setShadow,isMobileQuality,pathCurve,pathDistance,streamCurve1,streamCurve2,groundMat,
  maxAnisotropy,contactShadowTexture,applyMicroDetail
});
function registerBloomTarget(root){
  root?.traverse?.(object=>{
    if(!object.isMesh||!object.material)return;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    const bloomMaterials=materials.filter(isBloomMaterial);
    if(bloomMaterials.length){
      bloomTargets.push(object);
      bloomMaterials.forEach(material=>{if(material.emissive)material.userData.bloom=true;emissiveMask.add(material)});
    }
  });
}
// One scene-wide pass covers the portal, bioluminescent flora, character
// crystals/staff, combat effects and the floating crystal ruins.
registerBloomTarget(scene);

// -----------------------------------------------------------------------------
// Main-menu presentation: the live forest is staged around the riverbank and
// portal while the title is open. Every staged transform, color and light is
// restored exactly before gameplay starts, so map geometry, lighting, portal
// position and cutscenes remain untouched once the journey begins.
// -----------------------------------------------------------------------------
function buildMenuStage(){
 const stage=new THREE.Group();stage.visible=false;scene.add(stage);
 const makeGlowTexture=()=>{
  const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
  const grad=g.createRadialGradient(64,64,0,64,64,64);
  grad.addColorStop(0,'rgba(255,255,255,1)');grad.addColorStop(.28,'rgba(255,255,255,.78)');grad.addColorStop(.6,'rgba(255,255,255,.22)');grad.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=grad;g.fillRect(0,0,128,128);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;return t;
 };
 const glowTex=makeGlowTexture();
 const makeMoonTexture=()=>{
  const S=512,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),cx=S/2,cy=S/2,R=S*.466;
  const base=g.createRadialGradient(cx-R*.24,cy-R*.28,R*.06,cx,cy,R);
  base.addColorStop(0,'#fffef2');base.addColorStop(.42,'#f6f4e2');base.addColorStop(.78,'#d8e2e4');base.addColorStop(1,'#aac3d7');
  g.beginPath();g.arc(cx,cy,R,0,Math.PI*2);g.fillStyle=base;g.fill();
  g.save();g.beginPath();g.arc(cx,cy,R,0,Math.PI*2);g.clip();
  const maria=[[-.34,-.29,.25],[.23,-.38,.2],[.4,.05,.19],[-.2,.3,.27],[-.52,.08,.14],[.07,.45,.15],[.52,-.22,.11],[-.08,-.04,.14]];
  for(const [px,py,pr] of maria){
   const x=cx+px*R,y=cy+py*R,r=pr*R,pg=g.createRadialGradient(x-r*.28,y-r*.32,r*.08,x,y,r);
   pg.addColorStop(0,'rgba(142,170,194,.34)');pg.addColorStop(.68,'rgba(146,174,196,.14)');pg.addColorStop(1,'rgba(146,174,196,0)');
   g.fillStyle=pg;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
  }
  const craters=[[-.6,-.12,.065],[-.24,-.56,.052],[.34,-.14,.045],[.17,.62,.055],[-.42,.5,.07],[.59,.32,.05],[.02,-.72,.036],[-.68,.32,.035],[.64,-.48,.04],[-.05,.12,.032]];
  for(const [px,py,pr] of craters){
   const x=cx+px*R,y=cy+py*R,r=pr*R;
   const cg=g.createRadialGradient(x-r*.25,y-r*.25,r*.05,x,y,r);
   cg.addColorStop(0,'rgba(130,157,181,.36)');cg.addColorStop(.75,'rgba(140,168,188,.18)');cg.addColorStop(1,'rgba(175,198,210,0)');
   g.fillStyle=cg;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
   g.strokeStyle='rgba(247,251,242,.3)';g.lineWidth=Math.max(1,R*.012);g.beginPath();g.arc(x-r*.08,y-r*.08,r*.78,Math.PI*.9,Math.PI*1.65);g.stroke();
  }
  const limb=g.createRadialGradient(cx-R*.2,cy-R*.22,R*.42,cx,cy,R);
  limb.addColorStop(0,'rgba(0,0,0,0)');limb.addColorStop(.84,'rgba(20,39,57,.02)');limb.addColorStop(1,'rgba(13,33,52,.34)');
  g.fillStyle=limb;g.fillRect(0,0,S,S);g.restore();
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;return t;
 };
 const moonMat=new THREE.SpriteMaterial({map:makeMoonTexture(),color:'#fffdf2',transparent:true,depthWrite:false,fog:false,toneMapped:false});
 const moon=new THREE.Sprite(moonMat);moon.position.set(24.8,25.6,-47);moon.scale.set(11.4,11.4,1);stage.add(moon);
 const haloMat=new THREE.SpriteMaterial({map:glowTex,color:'#c8ecff',transparent:true,opacity:.34,depthWrite:false,blending:THREE.AdditiveBlending,fog:false,toneMapped:false});
 const moonHalo=new THREE.Sprite(haloMat);moonHalo.position.set(24.8,25.6,-47.2);moonHalo.scale.set(39,39,1);stage.add(moonHalo);
 emissiveMask.add(moonMat);emissiveMask.add(haloMat);

 const ridge=(z,minX,maxX,step,base,amp,seed,color,opacity,renderOrder)=>{
  const shape=new THREE.Shape();shape.moveTo(minX,-14);
  for(let x=minX;x<=maxX;x+=step){
   const n=Math.sin(x*.075+seed)*.48+Math.sin(x*.19+seed*1.7)*.27+Math.sin(x*.43+seed*.6)*.14+Math.sin(x*.91+seed*2.1)*.06;
   shape.lineTo(x,base+amp*n+amp*.18*Math.exp(-Math.pow((x-12)/26,2)));
  }
  shape.lineTo(maxX,-14);shape.closePath();
  const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false,side:THREE.DoubleSide,fog:false}));
  mesh.position.z=z;mesh.renderOrder=renderOrder;mesh.frustumCulled=false;stage.add(mesh);return mesh;
 };
 ridge(-98,-105,115,4.5,23,13,1.7,'#294957',.6,-6);
 ridge(-89,-100,112,4,19,11,4.3,'#1a3642',.86,-5);
 ridge(-79,-98,110,3.6,13,9,8.1,'#0f252b',.95,-4);

 const mistSprites=[];
 const mistSpecs=[[10,7.8,-84,68,14,'#8ec7d0',.13],[27,12,-66,52,14,'#82b9c8',.09],[1,7,-48,42,10,'#75bfb4',.075],[17,5.2,-27,34,8,'#7cd6bf',.06],[11,9,-68,58,12,'#9dd6d2',.075]];
 for(const [x,y,z,sx,sy,color,opacity] of mistSpecs){
  const m=new THREE.SpriteMaterial({map:glowTex,color,transparent:true,opacity,depthWrite:false,blending:THREE.AdditiveBlending,fog:false});
  const s=new THREE.Sprite(m);s.position.set(x,y,z);s.scale.set(sx,sy,1);stage.add(s);
  mistSprites.push({sprite:s,baseX:x,baseY:y,baseOpacity:opacity,phase:x*.37+z*.11,speed:.1+Math.abs(z)*.0007});
 }

 // Drifting emerald fireflies weave between the riverbank, bridge and portal.
 const rng=random(57312);
 const count=isMobileQuality?78:142;
 const baseX=new Float32Array(count),baseY=new Float32Array(count),baseZ=new Float32Array(count),seeds=new Float32Array(count*4),positions=new Float32Array(count*3),colors=new Float32Array(count*3);
 const palette=['#8cffc2','#57f7a4','#c1ffe4','#38de8c','#dcffec','#6dffcb'];
 const col=new THREE.Color();
 for(let i=0;i<count;i++){
  const u=rng(),v=rng(),w=rng();
  let x,y,z;
  if(i%3===0){x=4.8+u*13.5;y=.45+v*7.2;z=-17+w*19}
  else if(i%4===0){x=22+u*7;y=.4+v*5.8;z=-9+w*25}
  else{x=10.6+u*12.5;y=.35+v*5.2;z=2.5+w*21}
  baseX[i]=positions[i*3]=x;baseY[i]=positions[i*3+1]=y;baseZ[i]=positions[i*3+2]=z;
  const k=i*4;seeds[k]=rng()*Math.PI*2;seeds[k+1]=.35+rng()*.85;seeds[k+2]=.4+rng()*1.1;seeds[k+3]=.2+rng()*.55;
  col.set(palette[Math.floor(rng()*palette.length)]);colors[i*3]=col.r;colors[i*3+1]=col.g;colors[i*3+2]=col.b;
 }
 const fireflyGeo=new THREE.BufferGeometry();
 fireflyGeo.setAttribute('position',new THREE.BufferAttribute(positions,3));fireflyGeo.setAttribute('color',new THREE.BufferAttribute(colors,3));
 const fireflyMat=new THREE.PointsMaterial({size:isMobileQuality?.21:.25,map:glowTex,transparent:true,opacity:.96,depthWrite:false,blending:THREE.AdditiveBlending,vertexColors:true,sizeAttenuation:true,fog:false});
 const fireflies=new THREE.Points(fireflyGeo,fireflyMat);fireflies.frustumCulled=false;stage.add(fireflies);
 emissiveMask.add(fireflyMat);

 const fireflyLight=new THREE.PointLight('#4ef0a0',1.7,20,2);fireflyLight.position.set(13.5,2.6,12);stage.add(fireflyLight);
 // Warm key and mint rim lights make the staged party readable in the dark clearing.
 const rosterKeyLight=new THREE.PointLight('#ffe6c0',155,28,2);rosterKeyLight.position.set(1.5,6.6,37.2);stage.add(rosterKeyLight);
 const rosterRimLight=new THREE.PointLight('#7dffd0',70,22,2);rosterRimLight.position.set(-4.2,4.6,27.4);stage.add(rosterRimLight);
 return {stage,mistSprites,moonHalo,fireflies:{geo:fireflyGeo,baseX,baseY,baseZ,seeds,count},fireflyLight,rosterKeyLight,rosterRimLight};
}
const menuStage=buildMenuStage();
const menuPortalShader=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uTime:{value:0},uColor:{value:new THREE.Color('#43ffab')}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
 void main(){
  vec2 p=(vUv-.5)*2.0; float r=length(p); if(r>1.0) discard;
  float a=atan(p.y,p.x), rr=max(r,0.001), spin=uTime*1.55;
  float armA=sin(a*3.0+log(rr+0.11)*5.2-spin);
  float armB=sin(a*5.0-log(rr+0.16)*4.1+spin*0.72+1.3);
  float arms=pow(max(0.0,0.5+0.5*armA),3.0);
  float arms2=pow(max(0.0,0.5+0.5*armB),4.2);
  float fine=0.5+0.5*sin(a*14.0+rr*26.0-spin*2.6);
  float rim=smoothstep(0.70,0.95,r);
  vec3 deep=vec3(0.002,0.035,0.02);
  vec3 mid=vec3(0.006,0.15,0.08);
  vec3 azure=vec3(0.02,0.63,0.32);
  vec3 violet=mix(vec3(0.02,0.38,0.22),uColor*0.32,0.4);
  vec3 ice=vec3(0.55,1.0,0.75);
  vec3 col=mix(deep,mid,smoothstep(0.08,0.86,r));
  col=mix(col,azure,arms*(0.3+0.62*smoothstep(0.08,0.78,r)));
  col=mix(col,violet,arms2*0.44*(1.0-rim*0.3));
  col=mix(col,ice,arms*arms2*rim*0.45+pow(fine,6.0)*0.16*rim);
  float heart=1.0-smoothstep(0.0,0.20,r);
  col=mix(col,vec3(0.16,0.95,0.5),heart*0.58);
  float halo=exp(-pow((r-0.32)*9.0,2.0))*(0.35+0.35*armA);
  col+=vec3(0.05,0.55,0.25)*max(halo,0.0)*0.5;
  col*=mix(1.0,0.7,rim);
  col+=vec3(0.25,0.95,0.55)*smoothstep(0.93,0.985,r)*(1.0-smoothstep(0.993,1.0,r))*0.46;
  float edge=smoothstep(1.0,0.962,r);
  gl_FragColor=vec4(col,edge*0.97);
 }`});
emissiveMask.add(menuPortalShader);

const portalThemeSnapshot=[];
{
 const seen=new Set();
 portalRig.traverse(object=>{
  if(object.isLight){portalThemeSnapshot.push({kind:'light',light:object,color:object.color.clone(),intensity:object.intensity})}
  const list=object.material?(Array.isArray(object.material)?object.material:[object.material]):[];
  for(const material of list){
   if(seen.has(material)||!material.color)continue;seen.add(material);
   portalThemeSnapshot.push({kind:'material',material,color:material.color.clone(),emissive:material.emissive?material.emissive.clone():null,emissiveIntensity:material.emissiveIntensity});
  }
 });
}
const PORTAL_HOME=V(3,4.6,-72),PORTAL_HOME_SCALE=1.95,portalMenuPos=V(10.6,4.58,-12),portalMenuScale=2.12;
function tintThemeColor(source,target){
 const hsl={};source.getHSL(hsl);
 if(hsl.s>.28&&hsl.h>.5&&hsl.h<.86){
  target.setHSL(.41+clamp((hsl.h-.54)*.08,0,.055),clamp(hsl.s*.86,.36,.9),clamp(hsl.l*1.04,.2,.93));
  return true;
 }
 return false;
}
function applyPortalMenuTheme(){
 portalRig.position.copy(portalMenuPos);portalRig.scale.setScalar(portalMenuScale);portalRig.rotation.set(0,0,0);
 portalFace.material=menuPortalShader;
 for(const entry of portalThemeSnapshot){
  if(entry.kind==='light'){
   entry.light.color.copy(entry.color);tintThemeColor(entry.color,entry.light.color);
   entry.light.intensity=entry.intensity*1.12;
  }else{
   entry.material.color.copy(entry.color);tintThemeColor(entry.color,entry.material.color);
   if(entry.emissive){entry.material.emissive.copy(entry.emissive);if(tintThemeColor(entry.emissive,entry.material.emissive))entry.material.emissiveIntensity=Math.max(entry.material.emissiveIntensity||1,.55)}
  }
 }
}
function restorePortalGameplayTheme(){
 portalRig.position.copy(PORTAL_HOME);portalRig.scale.setScalar(PORTAL_HOME_SCALE);portalRig.rotation.set(0,0,0);
 portalFace.material=portalShader;
 for(const entry of portalThemeSnapshot){
  if(entry.kind==='light'){entry.light.color.copy(entry.color);entry.light.intensity=entry.intensity}
  else{entry.material.color.copy(entry.color);if(entry.emissive)entry.material.emissive.copy(entry.emissive);if(Number.isFinite(entry.emissiveIntensity))entry.material.emissiveIntensity=entry.emissiveIntensity}
 }
}
const menuCameraPos=V(-5.3,4.25,42),menuCameraLook=V(4.6,4.5,-20),menuPortraitLook=V(12.4,4.05,-20);
const menuLookTarget=()=>camera.aspect<.85?menuPortraitLook:menuCameraLook;
// Menu-only staging hides near treehouses and distant canopy that would cover
// the moon, mountains, waterfall and bridge from the title camera. Every
// hidden object is restored before gameplay starts.
const menuStagedForest=[];
function stageForestForMenu(){
 if(menuStagedForest.length)return;
 const hiddenTrees=new Set(['11.2,27.6','20.7,17.6','12.8,-13']);
 const hiddenProps=[[14.7,13.9],[18.8,11.8]];
 for(const object of forest.children){
  if(!object.visible)continue;
  const posKey=`${object.position.x.toFixed(1)},${object.position.z.toFixed(1)}`;
  const hide=['treehouse','ropeBridge','farCrowns','farTrunks'].includes(object.name)
   || (object.name==='heroTree'&&hiddenTrees.has(posKey))
   || (!object.name&&object.isGroup&&hiddenProps.some(([x,z])=>Math.hypot(object.position.x-x,object.position.z-z)<.25));
  if(hide){object.visible=false;menuStagedForest.push(object)}
 }
}
function restoreStagedForest(){for(const object of menuStagedForest)object.visible=true;menuStagedForest.length=0}

// -----------------------------------------------------------------------------
// Gameplay state, party movement, camera, portal sequence, and responsive UI.
// -----------------------------------------------------------------------------
const ui={
 title:document.querySelector('#title-screen'),start:document.querySelector('#start-button'),characterSelect:document.querySelector('#character-select'),prompt:document.querySelector('#prompt'),
 cinematic:document.querySelector('#cinematic-ui'),skip:document.querySelector('#skip-button'),cinematicFill:document.querySelector('#cinematic-fill'),caption:document.querySelector('#caption'),
 arrival:document.querySelector('#arrival-card'),continue:document.querySelector('#continue-button'),missionTitle:document.querySelector('#mission-title'),missionNote:document.querySelector('#mission-note'),progress:document.querySelector('#progress-fill'),
 chapter:document.querySelector('#chapter-name'),location:document.querySelector('#location-name'),locationSub:document.querySelector('#location-sub'),toast:document.querySelector('#toast'),complete:document.querySelector('#complete-card'),playAgain:document.querySelector('#play-again'),sound:document.querySelector('#sound-toggle'),pause:document.querySelector('#pause-menu'),resume:document.querySelector('#resume-button'),combatHud:document.querySelector('#combat-hud'),weaponName:document.querySelector('#weapon-name'),weaponDetail:document.querySelector('#weapon-detail'),healthValue:document.querySelector('#health-value'),healthFill:document.querySelector('#health-fill'),manaValue:document.querySelector('#mana-value'),manaFill:document.querySelector('#mana-fill'),potionCount:document.querySelector('#potion-count'),spellOverlay:document.querySelector('#spell-overlay'),aimReticle:document.querySelector('#aim-reticle'),classEmblem:document.querySelector('#class-emblem'),levelValue:document.querySelector('#level-value'),skillLevel:document.querySelector('#skill-level'),xpValue:document.querySelector('#xp-value'),xpFill:document.querySelector('#xp-fill'),classBadge:document.querySelector('#class-badge'),topClassIcon:document.querySelector('#top-class-icon'),topClassName:document.querySelector('#top-class-name'),topLevelValue:document.querySelector('#top-level-value'),
 game:document.querySelector('#game'),continueJourney:document.querySelector('#continue-journey'),continueDetail:document.querySelector('#continue-detail'),sceneTransition:document.querySelector('#scene-transition'),
 settingsToggle:document.querySelector('#settings-toggle'),settingsPopover:document.querySelector('#settings-popover'),settingsClose:document.querySelector('#settings-close'),settingVolume:document.querySelector('#setting-volume'),settingVolumeValue:document.querySelector('#setting-volume-value'),settingQualityValue:document.querySelector('#setting-quality-value')
};
const state={started:false,realm:'forest',cinematic:false,cinematicTime:0,yaw:0,pitch:-.16,nearPortal:false,nearBarrier:false,muted:false,lastToast:0,paused:false,zone:'normal',barrierCutscene:false,barrierSolved:false,soloBarrier:false,completed:false};
const SETTINGS_KEY='thePortalSettings',SAVE_KEY='thePortalState';
const qualityLabels={low:'Low',balanced:'Balanced',high:'High'};
function loadGameSettings(){
 const fallback={volume:70,quality:'high',muted:false};
 try{
  const raw=JSON.parse(localStorage.getItem(SETTINGS_KEY)||'null');
  if(!raw||typeof raw!=='object')return fallback;
  return {
   volume:Number.isFinite(Number(raw.volume))?clamp(Number(raw.volume),0,100):fallback.volume,
   quality:['low','balanced','high'].includes(raw.quality)?raw.quality:fallback.quality,
   muted:!!raw.muted
  };
 }catch(_){return fallback}
}
const gameSettings=loadGameSettings();
state.muted=gameSettings.muted||gameSettings.volume<=0;
let menuMode=true,menuTransitioning=false;
const player=new THREE.Object3D();player.position.set(0,0,54);scene.add(player);
let activeCharacterIndex=0;
const classData=[
 {name:'RANGER',emblem:'◆',color:'#e2b24c',baseHealth:120,baseEnergy:90,baseDamage:18,skills:['Precision Shot','Piercing Round','Tactical Roll'],icons:['◎','➶','↻'],cooldowns:[5,8,6],costs:[12,16,0]},
 {name:'ASSASSIN',emblem:'✦',color:'#a66fe0',baseHealth:100,baseEnergy:110,baseDamage:22,skills:['Shadow Dash','Twin Slash','Smoke Veil'],icons:['⇢','✕','☁'],cooldowns:[7,9,10],costs:[14,18,12]},
 {name:'MAGE',emblem:'✧',color:'#c77dff',baseHealth:90,baseEnergy:140,baseDamage:26,skills:['Arcane Orb','Starburst','Astral Nova'],icons:['●','✴','✸'],cooldowns:[5,9,14],costs:[10,22,32]}
];
party.forEach((c,i)=>{c.level=1;c.levelCap=45;c.classId=i;c.skillDamage=classData[i].baseDamage;c.xp=0});
const abilities={1:{discovered:true,cooldownUntil:0,duration:8},2:{discovered:true,cooldownUntil:0,duration:12},3:{discovered:true,cooldownUntil:0,duration:10}};
const combatState={weaponIndex:0,health:120,mana:100,potions:3,ammo:12,reserve:48,weaponCooldownUntil:0,blockHeld:false,aiming:false,hitStop:0,shakeTime:0,shakeStrength:0};
const weapons=[{name:'GUN',cost:0,cooldown:.22},{name:'SWORD',cost:0,cooldown:.48},{name:'MAGIC STAFF',cost:6,cooldown:.72}];
const activeCharacter=()=>party[activeCharacterIndex];
const levelOf=active=>clamp(active?.level||1,1,active?.levelCap||45);
const maxHealthFor=active=>{const klass=classData[active.classId];return klass.baseHealth+(levelOf(active)-1)*12};
const maxEnergyFor=active=>{const klass=classData[active.classId];return klass.baseEnergy+(levelOf(active)-1)*4};
const skillDamageFor=active=>{const klass=classData[active.classId];return klass.baseDamage+(levelOf(active)-1)*Math.ceil(klass.baseDamage*.055)};
const xpForNextLevel=level=>30+level*8;
function grantXp(amount){
  const active=activeCharacter();if(!amount||levelOf(active)>=active.levelCap)return false;
  active.xp=(active.xp||0)+amount;let leveled=false;
  while(levelOf(active)<active.levelCap&&active.xp>=xpForNextLevel(levelOf(active))){active.xp-=xpForNextLevel(levelOf(active));active.level++;leveled=true}
  if(levelOf(active)>=active.levelCap)active.xp=0;
  if(leveled){
    combatState.health=maxHealthFor(active);combatState.mana=maxEnergyFor(active);
    normalizeActiveResources();updateActionHud();
    showToast(`LEVEL UP · ${classData[active.classId].name} Lv. ${levelOf(active)}`);
  }
  return leveled;
}
function syncActiveCharacterPosition(){const active=activeCharacter();player.position.x=active.root.position.x;player.position.z=active.root.position.z}
const spawnPositions=[-1.2,0,1.2];
party.forEach((c,i)=>{c.root.position.set(spawnPositions[i],0,54);c.root.rotation.y=0;c.tag.classList.toggle('active-character',i===0)});

// -----------------------------------------------------------------------------
// Main-menu flow, persistent journey save, and persisted audio/graphics options.
// -----------------------------------------------------------------------------
let portalCutsceneSeen=false,lastAutoSaveAt=0,saveTimer=0;
const menuRosterPositions=[V(-3.5,0,31.8),V(-2.0,0,31.0),V(-0.5,0,30.2)];
const menuRosterRotations=[-.32,-.29,-.25];

function saveGameSettings(){try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(gameSettings))}catch(_){}}
function pixelRatioCap(){return gameSettings.quality==='low'?1.0:gameSettings.quality==='balanced'?1.4:2.0}
function syncSoundButton(){
 if(!ui.sound)return;
 ui.sound.setAttribute('aria-pressed',state.muted?'true':'false');
 ui.sound.innerHTML=state.muted?'♩ <span>MUTE</span>':'♫ <span>SOUND</span>';
}
function syncSettingsUI(){
 const volume=clamp(Math.round(gameSettings.volume),0,100);
 if(ui.settingVolume)ui.settingVolume.value=String(volume);
 if(ui.settingVolumeValue)ui.settingVolumeValue.textContent=`${volume}%`;
 if(ui.settingQualityValue)ui.settingQualityValue.textContent=qualityLabels[gameSettings.quality]||'High';
 ui.settingsPopover?.querySelectorAll('[data-quality]').forEach(button=>{
  const active=button.dataset.quality===gameSettings.quality;
  button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
 });
 const switchName=document.querySelector('#switch-character-name');if(switchName&&state.started)switchName.textContent=activeCharacter().name;
}
function shadowMapSizeForQuality(){
 const quality=gameSettings.quality;
 if(quality==='low')return 512;
 if(isMobileQuality)return quality==='balanced'?512:1024;
 return quality==='balanced'?1024:2048;
}
function applyShadowQuality(){
 const size=shadowMapSizeForQuality();
 if(sun.shadow.mapSize.x!==size||sun.shadow.mapSize.y!==size){
  sun.shadow.mapSize.set(size,size);
  if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}
  sun.shadow.needsUpdate=true;
 }
 const half=shadowExtentForQuality(),cam=sun.shadow.camera;
 if(cam.right!==half){cam.left=-half;cam.right=half;cam.top=half;cam.bottom=-half;cam.updateProjectionMatrix()}
}
function applyGraphicsQuality(){
 const presets={low:{strength:.3,radius:.44,threshold:.4},balanced:{strength:.4,radius:.5,threshold:.36},high:{strength:.46,radius:.56,threshold:.32}};
 const preset=presets[gameSettings.quality]||presets.high;
 bloomPass.strength=preset.strength;bloomPass.radius=preset.radius;bloomPass.threshold=preset.threshold;
 applyShadowQuality();
 resizeViewport();
}
function setSettingsOpen(open){
 if(!ui.settingsPopover)return;
 ui.settingsPopover.classList.toggle('hidden',!open);
 ui.settingsToggle?.setAttribute('aria-expanded',String(open));
 if(open)syncSettingsUI();
}

function readSavedGame(){
 try{
  const raw=localStorage.getItem(SAVE_KEY);if(!raw)return null;
  if(raw==='sky'){
   return {version:2,legacy:true,started:true,cutsceneSeen:true,realm:'sky',barrierSolved:true,completed:false,activeIndex:0};
  }
  const data=JSON.parse(raw);
  if(!data||typeof data!=='object'||data.version!==2)return null;
  if(!Array.isArray(data.characters)||data.characters.length<3||!Array.isArray(data.positions)||data.positions.length<3)return null;
  return data;
 }catch(_){return null}
}
function refreshContinueJourney(){
 const save=readSavedGame(),available=!!save;
 if(ui.continueJourney){
  ui.continueJourney.disabled=!available;
  ui.continueJourney.setAttribute('aria-disabled',String(!available));
  ui.continueJourney.closest('.menu-button-wrap')?.classList.toggle('is-available',available);
 }
 if(!ui.continueDetail)return;
 if(!available){ui.continueDetail.textContent='NO SAVED JOURNEY FOUND';return}
 if(save.legacy){ui.continueDetail.textContent='THE SHATTERED SKY · LEVEL 1';return}
 const activeIndex=clamp(Number(save.activeIndex)||0,0,2);
 const last=save.characters[activeIndex]||{},level=clamp(Math.floor(Number(last.level)||1),1,45);
 const place=save.completed?'CHAPTER ONE COMPLETE':save.realm==='sky'?'THE SHATTERED SKY':save.barrierSolved?'MAGICAL FOREST':'MOSSGLEN FOREST';
 ui.continueDetail.textContent=`${place} · ${classData[activeIndex].name} LV ${level}`;
}
function saveGame(){
 if(!state.started||menuMode||state.cinematic)return;
 const data={
  version:2,savedAt:Date.now(),started:true,
  activeIndex:activeCharacterIndex,realm:state.realm,yaw:state.yaw,pitch:state.pitch,
  barrierSolved:state.barrierSolved,soloBarrier:state.soloBarrier,zone:state.zone,completed:state.completed,cutsceneSeen:portalCutsceneSeen,
  arrivalOpen:state.realm==='sky'&&!state.completed&&!ui.arrival.classList.contains('hidden'),
  characters:party.map(c=>({level:levelOf(c),xp:Math.max(0,Number(c.xp)||0)})),
  positions:party.map(c=>({x:c.root.position.x,y:c.root.position.y,z:c.root.position.z,ry:c.root.rotation.y})),
  combat:{weaponIndex:combatState.weaponIndex,health:combatState.health,mana:combatState.mana,potions:combatState.potions,ammo:combatState.ammo,reserve:combatState.reserve},
  chapter:ui.chapter?.textContent||'',missionTitle:ui.missionTitle?.textContent||'',missionNote:ui.missionNote?.textContent||'',
  location:ui.location?.textContent||'',locationSub:ui.locationSub?.textContent||'',progress:ui.progress?.style.width||''
 };
 try{localStorage.setItem(SAVE_KEY,JSON.stringify(data))}catch(_){}
}
function queueSave(){
 if(!state.started||menuMode||saveTimer)return;
 saveTimer=window.setTimeout(()=>{saveTimer=0;if(state.started&&!menuMode)saveGame()},140);
}
window.addEventListener('pagehide',()=>{if(state.started&&!menuMode)saveGame()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.started&&!menuMode)saveGame()});

function applyMenuVisuals(){
 scene.fog=new THREE.FogExp2('#081423',.0069);scene.background=new THREE.Color('#02060e');
 hemi.color.set('#8fa7df');hemi.groundColor.set('#12201c');hemi.intensity=1.02;
 hemiFill.color.set('#5b7ef0');hemiFill.groundColor.set('#26324d');hemiFill.intensity=.38;
 sun.color.set('#c9d8ef');sun.intensity=1.85;setSunDirection(22,40,22);
 fill.color.set('#49d6a2');fill.intensity=1.18;groundMat.color.set('#8ba28e');
 ambientGlow.color.set('#35e59c');ambientGlow.intensity=3.6;ambientGlow.position.set(10.6,5.2,-7);ambientGlow.visible=true;
 renderer.toneMappingExposure=1.05;
}
function applyGameplayVisuals(barrierSolved=false){
 forest.visible=true;skyWorld.visible=false;renderer.toneMappingExposure=1.05;
 if(barrierSolved){
  scene.fog=new THREE.FogExp2('#050d1c',.0102);scene.background=new THREE.Color('#02060e');
  hemi.color.set('#7a92d4');hemi.groundColor.set('#0f1320');hemi.intensity=.92;
  hemiFill.color.set('#796bdd');hemiFill.groundColor.set('#342451');hemiFill.intensity=.42;
  sun.color.set('#ffe1be');sun.intensity=2.2;setSunDirection(-24,46,-16);
  fill.color.set('#5690d8');fill.intensity=1.04;groundMat.color.set('#b7c8b5');
  ambientGlow.color.set('#48dfe0');ambientGlow.intensity=3.4;ambientGlow.position.set(2,3,-40);ambientGlow.visible=true;
  barrierLight.intensity=0;barrierRipple.material.opacity=0;barrierRipple.visible=false;
 }else{
  scene.fog=new THREE.FogExp2('#081221',.0092);scene.background=new THREE.Color('#03070f');
  hemi.color.set('#7e95d2');hemi.groundColor.set('#111522');hemi.intensity=.92;
  hemiFill.color.set('#6b83e8');hemiFill.groundColor.set('#2c2048');hemiFill.intensity=.38;
  sun.color.set('#ffe5c6');sun.intensity=2.15;setSunDirection(-28,46,8);
  fill.color.set('#5b93d8');fill.intensity=1.0;groundMat.color.set('#b9c9b4');
  ambientGlow.color.set('#4adbd0');ambientGlow.intensity=3.2;ambientGlow.position.set(2,3,-32);ambientGlow.visible=true;
  barrierLight.intensity=0;barrierRipple.material.opacity=0;barrierRipple.visible=true;
 }
}
function applySkyVisuals(){
 applyGameplayVisuals(true);
 forest.visible=false;skyWorld.visible=true;
 scene.fog=new THREE.FogExp2('#8fb6c8',.0068);scene.background=new THREE.Color('#5d8dac');
 renderer.toneMappingExposure=1.05;
 hemi.color.set('#cfe2f5');hemi.groundColor.set('#455f70');hemi.intensity=1.45;
 hemiFill.color.set('#93c2e8');hemiFill.groundColor.set('#526c88');hemiFill.intensity=.26;
 sun.color.set('#fff0d6');sun.intensity=2.5;fill.color.set('#a6d9d2');fill.intensity=.85;setSunDirection(-24,42,-14);ambientGlow.visible=false;
}
function snapGameplayCamera(){
 if(state.cinematic)return;
 const target=activeCharacter().root.position;
 camera.position.set(target.x+Math.sin(state.yaw)*6.3,target.y+3.2,target.z+Math.cos(state.yaw)*6.3);
 camera.lookAt(target.x-Math.sin(state.yaw)*1.2,target.y+1.25+state.pitch*2,target.z-Math.cos(state.yaw)*1.2);
}

function updateMenuScene(dt,elapsed){
 if(!menuMode)return;
 menuPortalShader.uniforms.uTime.value=elapsed;
 menuStage.moonHalo.material.opacity=.31+Math.sin(elapsed*.55)*.04;
 menuStage.moonHalo.scale.setScalar(38.5+Math.sin(elapsed*.42)*1.6);
 menuStage.fireflyLight.intensity=1.55+Math.sin(elapsed*1.7)*.38;
 menuStage.rosterKeyLight.intensity=148+Math.sin(elapsed*1.4)*10;
 menuStage.rosterRimLight.intensity=66+Math.sin(elapsed*1.1+1.4)*8;
 for(const mist of menuStage.mistSprites){
  mist.sprite.position.x=mist.baseX+Math.sin(elapsed*mist.speed*1.8+mist.phase)*2.3;
  mist.sprite.material.opacity=mist.baseOpacity*(.86+.14*Math.sin(elapsed*mist.speed*2.4+mist.phase));
 }
 const {geo,baseX,baseY,baseZ,seeds,count}=menuStage.fireflies;
 const pos=geo.attributes.position.array;
 for(let i=0;i<count;i++){
  const j=i*3,k=i*4,speed=seeds[k+1],phase=seeds[k],amp=seeds[k+2],lift=seeds[k+3];
  pos[j]=baseX[i]+Math.sin(elapsed*speed*.72+phase)*amp+Math.sin(elapsed*.27+phase*1.7)*.38;
  pos[j+1]=baseY[i]+Math.sin(elapsed*speed*1.25+phase+1.2)*lift*.55+Math.sin(elapsed*.43+phase)*.22;
  pos[j+2]=baseZ[i]+Math.cos(elapsed*speed*.61+phase)*amp*.8;
 }
 geo.attributes.position.needsUpdate=true;
}
function enterMenuPresentation(){
 menuMode=true;
 ui.game?.classList.add('menu-open');
 menuStage.stage.visible=true;
 stageForestForMenu();
 applyPortalMenuTheme();
 applyMenuVisuals();
 party.forEach((c,i)=>{
  const p=menuRosterPositions[i];
  c.root.position.set(p.x,p.y,p.z);c.root.rotation.y=menuRosterRotations[i];c.root.visible=true;
  c.moveBlend=0;c.sprintBlend=0;c.walk=0;c.dodge=0;c.jump=0;c.castHop=0;c.weaponKick=0;
 });
 camera.position.copy(menuCameraPos);camera.lookAt(menuLookTarget());
}
function exitMenuPresentation(){
 menuStage.stage.visible=false;
 restoreStagedForest();
 restorePortalGameplayTheme();
 menuMode=false;
 ui.game?.classList.remove('menu-open');
}

function prepareFreshGame(){
 activeCharacterIndex=0;combatState.weaponIndex=0;
 party.forEach((c,i)=>{
  c.classId=i;c.level=1;c.levelCap=45;c.skillDamage=classData[i].baseDamage;c.xp=0;
  c.root.position.set(spawnPositions[i],0,54);c.root.rotation.y=0;c.root.visible=true;
  c.moveBlend=0;c.sprintBlend=0;c.walk=0;c.dodge=0;c.jump=0;c.castHop=0;c.weaponKick=0;
  c.pose.attack=0;c.pose.spell=0;c.pose.impact=0;
  c.tag.classList.toggle('active-character',i===0);
 });
 Object.assign(combatState,{weaponIndex:0,health:classData[0].baseHealth,mana:classData[0].baseEnergy,potions:3,ammo:12,reserve:48,weaponCooldownUntil:0,blockHeld:false,aiming:false,hitStop:0,shakeTime:0,shakeStrength:0});
 Object.values(abilities).forEach(ability=>{ability.cooldownUntil=0;ability.discovered=true});
 Object.assign(state,{started:true,realm:'forest',cinematic:false,cinematicTime:0,yaw:0,pitch:-.16,nearPortal:false,nearBarrier:false,paused:false,zone:'normal',barrierCutscene:false,barrierSolved:false,soloBarrier:false,completed:false});
 portalCutsceneSeen=false;
 applyGameplayVisuals(false);
 ui.game?.classList.remove('arrival-open','chapter-complete');
 ui.cinematic.classList.add('hidden');ui.arrival.classList.add('hidden');ui.complete.classList.add('hidden');ui.pause.classList.add('hidden');
 ui.characterSelect.classList.add('hidden');ui.prompt.classList.remove('visible');ui.toast.classList.remove('visible');ui.aimReticle?.classList.add('hidden');
 ui.chapter.textContent='THE WHISPERING WOODS';ui.missionTitle.textContent='Find the strange light';ui.missionNote.textContent='The trail grows quiet ahead…';
 ui.progress.style.width='4%';ui.location.textContent='MOSSGLEN FOREST';ui.locationSub.textContent='NORTH TRAIL';
 syncActiveCharacterPosition();
 mobileControls?.classList.add('playing');
 const switchName=document.querySelector('#switch-character-name');if(switchName)switchName.textContent=activeCharacter().name;
 syncSoundButton();updateActionHud();updateTags();snapGameplayCamera();
}
function applySavedGame(save){
 if(!save)return false;
 if(save.legacy){
  prepareFreshGame();
  state.realm='sky';state.barrierSolved=true;state.zone='magical';portalCutsceneSeen=true;
  party.forEach((c,i)=>c.root.position.set([-1.2,0,1.2][i],0,18));
  state.yaw=0;state.pitch=-.16;
  applySkyVisuals();
  ui.chapter.textContent='THE SHATTERED SKY';ui.location.textContent='AETHERIS';ui.locationSub.textContent='THE FIRST ISLE';
  ui.missionTitle.textContent='Explore the shattered sky';ui.missionNote.textContent='Cross the ancient bridges and find the waking ruins.';
  ui.progress.style.width='35%';ui.arrival.classList.add('hidden');
  syncActiveCharacterPosition();mobileControls?.classList.add('playing');
  snapGameplayCamera();updateActionHud();updateTags();return true;
 }
 const safeIndex=clamp(Number.isInteger(save.activeIndex)?save.activeIndex:0,0,party.length-1);
 activeCharacterIndex=safeIndex;
 party.forEach((c,i)=>{
  const record=save.characters[i]||{},level=clamp(Math.floor(Number(record.level)||1),1,45);
  c.classId=i;c.levelCap=45;c.level=level;c.skillDamage=skillDamageFor(c);
  c.xp=level>=45?0:clamp(Number(record.xp)||0,0,Math.max(0,xpForNextLevel(level)-1));
  const pos=save.positions[i];
  if(pos&&Number.isFinite(Number(pos.x))&&Number.isFinite(Number(pos.z))){
   c.root.position.set(Number(pos.x),Number.isFinite(Number(pos.y))?Number(pos.y):0,Number(pos.z));
   c.root.rotation.y=Number.isFinite(Number(pos.ry))?Number(pos.ry):0;
  }else{c.root.position.set(spawnPositions[i],0,save.realm==='sky'?18:54);c.root.rotation.y=0}
  c.root.visible=true;c.moveBlend=0;c.sprintBlend=0;c.walk=0;c.dodge=0;c.jump=0;c.castHop=0;c.weaponKick=0;
  c.pose.attack=0;c.pose.spell=0;c.pose.impact=0;
  c.tag.classList.toggle('active-character',i===safeIndex);
 });
 const combat=save.combat||{},active=activeCharacter();
 Object.assign(combatState,{
  weaponIndex:clamp(Number.isFinite(Number(combat.weaponIndex))?Math.floor(Number(combat.weaponIndex)):safeIndex,0,weapons.length-1),
  health:clamp(Number.isFinite(Number(combat.health))?Number(combat.health):maxHealthFor(active),1,maxHealthFor(active)),
  mana:clamp(Number.isFinite(Number(combat.mana))?Number(combat.mana):maxEnergyFor(active),0,maxEnergyFor(active)),
  potions:clamp(Number.isFinite(Number(combat.potions))?Math.floor(Number(combat.potions)):3,0,9),
  ammo:clamp(Number.isFinite(Number(combat.ammo))?Math.floor(Number(combat.ammo)):12,0,12),
  reserve:clamp(Number.isFinite(Number(combat.reserve))?Math.floor(Number(combat.reserve)):48,0,96),
  weaponCooldownUntil:0,blockHeld:false,aiming:false,hitStop:0,shakeTime:0,shakeStrength:0
 });
 Object.values(abilities).forEach(ability=>{ability.cooldownUntil=0;ability.discovered=true});
 const sky=save.realm==='sky';
 Object.assign(state,{
  started:true,realm:sky?'sky':'forest',cinematic:false,cinematicTime:0,
  yaw:Number.isFinite(Number(save.yaw))?Number(save.yaw):0,pitch:Number.isFinite(Number(save.pitch))?Number(save.pitch):-.16,
  nearPortal:false,nearBarrier:false,paused:false,
  barrierSolved:!!save.barrierSolved||sky,soloBarrier:!!save.soloBarrier,
  zone:save.zone==='magical'||sky?'magical':'normal',
  barrierCutscene:false,completed:!!save.completed&&sky
 });
 portalCutsceneSeen=!!save.cutsceneSeen||sky;
 if(sky)applySkyVisuals();else applyGameplayVisuals(state.barrierSolved);
 ui.cinematic.classList.add('hidden');ui.pause.classList.add('hidden');ui.characterSelect.classList.add('hidden');ui.prompt.classList.remove('visible');ui.toast.classList.remove('visible');ui.aimReticle?.classList.add('hidden');
 ui.chapter.textContent=typeof save.chapter==='string'&&save.chapter?save.chapter:(sky?'THE SHATTERED SKY':'THE WHISPERING WOODS');
 ui.location.textContent=typeof save.location==='string'&&save.location?save.location:(sky?'AETHERIS':'MOSSGLEN FOREST');
 ui.locationSub.textContent=typeof save.locationSub==='string'?save.locationSub:(sky?'THE FIRST ISLE':'NORTH TRAIL');
 ui.missionTitle.textContent=typeof save.missionTitle==='string'&&save.missionTitle?save.missionTitle:(sky?'Explore the shattered sky':'Find the strange light');
 ui.missionNote.textContent=typeof save.missionNote==='string'?save.missionNote:(sky?'Cross the ancient bridges and find the waking ruins.':'The trail grows quiet ahead…');
 ui.progress.style.width=typeof save.progress==='string'&&save.progress?save.progress:(sky?'35%':'4%');
 const arrivalOpen=sky&&!state.completed&&save.arrivalOpen!==false;
 ui.game?.classList.remove('arrival-open','chapter-complete');
 ui.arrival.classList.toggle('hidden',!arrivalOpen);
 ui.complete.classList.toggle('hidden',!state.completed);
 ui.game?.classList.toggle('arrival-open',arrivalOpen);
 ui.game?.classList.toggle('chapter-complete',!!state.completed);
 mobileControls?.classList.toggle('playing',!state.completed);
 syncActiveCharacterPosition();
 const switchName=document.querySelector('#switch-character-name');if(switchName)switchName.textContent=activeCharacter().name;
 syncSoundButton();updateActionHud();updateTags();snapGameplayCamera();
 return true;
}
function leaveMenuIntoGame(setup){
 if(menuTransitioning||!menuMode)return false;
 menuTransitioning=true;setSettingsOpen(false);
 ui.title.classList.add('leaving');ui.sceneTransition?.classList.add('active');
 const finish=()=>{
  exitMenuPresentation();
  setup();
  ui.title.classList.add('hidden');ui.title.classList.remove('leaving');
  ui.game?.classList.remove('menu-open');
  ui.characterSelect?.classList.add('hidden');
  refreshContinueJourney();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{ui.sceneTransition?.classList.remove('active');menuTransitioning=false}));
 };
 if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)finish();
 else window.setTimeout(finish,380);
 return true;
}
function beginJourney(){
 leaveMenuIntoGame(()=>{
  prepareFreshGame();
  lastAutoSaveAt=performance.now();
  saveGame();
  showToast('The journey begins');
 });
}
function continueJourney(){
 const save=readSavedGame();
 if(!save){refreshContinueJourney();return}
 leaveMenuIntoGame(()=>{
  if(!applySavedGame(save))prepareFreshGame();
  lastAutoSaveAt=performance.now();
  saveGame();
  showToast(save.legacy?`${activeCharacter().name} continues in the sky realm`:`${activeCharacter().name} resumes the journey`);
 });
}

// -----------------------------------------------------------------------------
// Two connected forest zones: daylight around the trailhead, twilight beyond.
// The wall is intentionally invisible; a translucent ripple-only feedback appears
// after interaction.  It sits near the start of the ancient trail's twilight end.
// -----------------------------------------------------------------------------
const barrierZ=-20;
const barrierGroup=new THREE.Group();forest.add(barrierGroup);
const barrierRipple=new THREE.Mesh(
  new THREE.RingGeometry(.65,3.8,64),
  new THREE.MeshBasicMaterial({color:'#69ffe0',transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false})
);
barrierRipple.position.set(0,1.55,barrierZ);barrierRipple.rotation.x=-Math.PI/2;barrierGroup.add(barrierRipple);
const barrierLight=new THREE.PointLight('#65d8bb',0,12,2);barrierLight.position.set(0,2,barrierZ);barrierGroup.add(barrierLight);

// Consistent deep-dusk trailhead treatment.  The same twilight palette continues
// across both sides of the barrier; the Magical Forest is revealed only after interaction.
scene.fog=new THREE.FogExp2('#081221',.0092);scene.background=new THREE.Color('#03070f');
hemi.color.set('#7e95d2');hemi.groundColor.set('#111522');hemi.intensity=.92;
hemiFill.color.set('#6b83e8');hemiFill.groundColor.set('#2c2048');hemiFill.intensity=.38;
sun.color.set('#ffe5c6');sun.intensity=2.15;setSunDirection(-28,46,8);
fill.color.set('#5b93d8');fill.intensity=1.0;
groundMat.color.set('#b9c9b4');

const daylightWildlife=[];
function makeDeer(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);forest.add(g);
  const fur=mat('#9a6544',.9),dark=mat('#4a3528',.9);
  const body=makeMesh(new THREE.CapsuleGeometry(.24,.65,5,8),fur,g);body.position.y=.78;body.rotation.z=Math.PI/2;setShadow(body);
  const neck=makeMesh(new THREE.CapsuleGeometry(.13,.45,4,7),fur,g);neck.position.set(.48,1.08,0);neck.rotation.z=.55;setShadow(neck);
  const head=makeMesh(new THREE.SphereGeometry(.18,8,6),fur,g);head.position.set(.65,1.34,0);setShadow(head);
  for(const sx of [-1,1])for(const sz of [-1,1]){const leg=makeMesh(new THREE.CapsuleGeometry(.055,.55,4,6),dark,g);leg.position.set(sx*.22,.32,sz*.2);setShadow(leg,false)}
  addContactShadow(g,1.45,.72,.018,.46);
  return {type:'deer',mesh:g,base:new THREE.Vector3(x,0,z),phase:rand()*8,speed:.10+rand()*.05,range:2.8};
}
function makeRabbit(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);forest.add(g);const fur=mat('#a9a28f',.9),dark=mat('#716a5a',.9);
  const body=makeMesh(new THREE.SphereGeometry(.22,8,6),fur,g);body.position.y=.28;body.scale.set(1.25,.8,1);setShadow(body);
  const head=makeMesh(new THREE.SphereGeometry(.16,8,6),fur,g);head.position.set(.24,.43,0);setShadow(head);
  for(const s of [-1,1]){const ear=makeMesh(new THREE.CapsuleGeometry(.055,.28,4,6),fur,g);ear.position.set(.22+s*.07,.62,0);ear.rotation.z=s*.08;setShadow(ear,false)}
  addContactShadow(g,.66,.46,.014,.44);
  return {type:'rabbit',mesh:g,base:new THREE.Vector3(x,0,z),phase:rand()*10,speed:.55+rand()*.25,range:1.4};
}
for(let i=0;i<5;i++)daylightWildlife.push(makeDeer(-11-rand()*10,20+rand()*24));
for(let i=0;i<9;i++)daylightWildlife.push(makeRabbit(7+rand()*12,20+rand()*28));
for(let i=0;i<12;i++){const g=new THREE.Group();g.position.set((rand()-.5)*28,4+rand()*5,18+rand()*34);forest.add(g);const bird=makeMesh(new THREE.CapsuleGeometry(.07,.22,4,6),mat('#3e4d58',.72),g);const wingL=makeMesh(new THREE.ConeGeometry(.16,.38,5),mat('#52616a',.72),g);wingL.position.x=-.18;wingL.rotation.z=Math.PI/2;const wingR=wingL.clone();wingR.position.x=.18;g.add(wingR);daylightWildlife.push({type:'bird',mesh:g,base:g.position.clone(),phase:rand()*12,speed:.45+rand()*0.35,range:3.5})}

// Connected pond-like water clearings use the existing streams and floor geometry.
const pondWildlife=[];
const pondSpecs=[{x:-8,z:-2,r:4.2},{x:-10,z:-36,r:3.7},{x:14,z:-18,r:4.0},{x:16,z:18,r:3.5}];
for(const pond of pondSpecs){
 const pondMesh=makeMesh(new THREE.CircleGeometry(pond.r,32),new THREE.MeshStandardMaterial({color:'#355e61',roughness:.22,metalness:.12,transparent:true,opacity:.66,depthWrite:false}),forest);
 pondMesh.position.set(pond.x,.018,pond.z);pondMesh.rotation.x=-Math.PI/2;pondMesh.receiveShadow=true;
 for(let i=0;i<7;i++){const rock=makeMesh(new THREE.DodecahedronGeometry(.18+rand()*.32,0),materials.stone,forest);rock.position.set(pond.x+(rand()-.5)*pond.r*1.7,.14,pond.z+(rand()-.5)*pond.r*1.7);rock.scale.y=.55;rock.rotation.set(rand(),rand()*6,rand())}
 for(let i=0;i<5;i++){const lily=makeMesh(new THREE.CircleGeometry(.22+rand()*.18,12),mat('#557a45',.82),forest);lily.position.set(pond.x+(rand()-.5)*pond.r*1.35,.055,pond.z+(rand()-.5)*pond.r*1.35);lily.rotation.x=-Math.PI/2;lily.rotation.z=rand()*6;pondWildlife.push({type:'lily',mesh:lily,base:lily.position.clone(),phase:rand()*5,speed:.2+rand()*.2})}
}
function makeFrog(x,z){const g=new THREE.Group();g.position.set(x,.09,z);forest.add(g);const body=makeMesh(new THREE.SphereGeometry(.12,8,6),mat('#66894e',.82),g);body.scale.set(1,.55,.8);body.position.y=.10;const eyeMat=mat('#d4d6a0',.7,0,{emissive:'#9a9f66',emissiveIntensity:.15});for(const sx of [-1,1]){const eye=makeMesh(new THREE.SphereGeometry(.035,6,5),eyeMat,g);eye.position.set(sx*.07,.19,.05)}addContactShadow(g,.34,.28,-.07,.4);return {type:'frog',mesh:g,base:g.position.clone(),phase:rand()*8,speed:.4+rand()*.25,range:.12}}
for(const pond of pondSpecs){for(let i=0;i<3;i++)pondWildlife.push(makeFrog(pond.x+(rand()-.5)*pond.r*1.45,pond.z+(rand()-.5)*pond.r*1.45))}
// Snakes and salamanders occupy the damp banks without changing the trail.
const reptileWildlife=[];
for(let i=0;i<10;i++){const g=new THREE.Group();g.position.set((i%2?-1:1)*(11+rand()*9),.07,rand()*70-42);forest.add(g);for(let j=0;j<4;j++){const seg=makeMesh(new THREE.SphereGeometry(.09,7,5),j%3?mat('#647947',.82):mat('#9e714a',.82),g);seg.position.set(j*.13,.03,Math.sin(j*.9+i)*.08)}addContactShadow(g,.95,.34,-.042,.4);reptileWildlife.push({type:'snake',mesh:g,base:g.position.clone(),phase:rand()*10,speed:.35+rand()*.25,range:1.1})}
for(let i=0;i<8;i++){const g=new THREE.Group();g.position.set((rand()-.5)*28,.07,rand()*80-48);forest.add(g);const body=makeMesh(new THREE.CapsuleGeometry(.055,.22,4,6),mat('#b84f38',.78,0,{emissive:'#6a2519',emissiveIntensity:.12}),g);body.rotation.z=Math.PI/2;addContactShadow(g,.56,.3,-.042,.38);reptileWildlife.push({type:'salamander',mesh:g,base:g.position.clone(),phase:rand()*10,speed:.5+rand()*.3,range:.8})}
// Tiny flies glimmer above the pond surfaces.
const pondFlies=[];for(const pond of pondSpecs)for(let i=0;i<18;i++){const fly=makeMesh(new THREE.SphereGeometry(.018,5,4),new THREE.MeshBasicMaterial({color:'#dbe8a0'}),forest);fly.position.set(pond.x+(rand()-.5)*pond.r*1.6,.28+rand()*.55,pond.z+(rand()-.5)*pond.r*1.6);pondFlies.push({mesh:fly,base:fly.position.clone(),phase:rand()*12,speed:.8+rand()*1.3})}
const keys={},mobileMove={forward:false,back:false,left:false,right:false,run:false};
window.addEventListener('keydown',e=>{
  keys[e.code]=true;
  if(e.pointerType)gamepadState.touchOverride=true;
  setInputMode('keyboard');
  if(e.code==='Escape'){
    if(menuMode){
      if(ui.settingsPopover&&!ui.settingsPopover.classList.contains('hidden')){setSettingsOpen(false);ui.settingsToggle?.focus()}
      return;
    }
    if(state.cinematic)state.barrierCutscene?finishBarrierCutscene():finishCinematic();
    else togglePause();
  }
  if(e.code==='Tab'&&!menuMode&&state.started){
    e.preventDefault();
    if(!e.repeat&&!state.cinematic&&!state.paused)switchCharacter();
    return;
  }
  if(e.repeat||!state.started)return;
  if(e.code==='KeyE')performInteract();
  if(e.code==='KeyF')performAttack();
  if(e.code==='Space'){e.preventDefault();performJump()}
  if(e.code==='KeyR')reloadWeapon();
  if(e.code==='KeyH')healPlayer();
  if(e.code==='KeyQ')useAbility(1);
  if(e.code==='KeyG')useAbility(2);
  if(e.code==='KeyV')useAbility(3);
  if(e.code==='KeyX')toggleAimMode();
  if(e.code==='KeyC')combatState.blockHeld=true;
  if(e.code==='Digit1')equipWeapon(0);
  if(e.code==='Digit2')equipWeapon(1);
  if(e.code==='Digit3')equipWeapon(2);
});
window.addEventListener('keyup',e=>{keys[e.code]=false;if(e.code==='KeyC')combatState.blockHeld=false;setInputMode('keyboard')});

// Unified keyboard, touch, and standard HTML5 Gamepad API input layer.
const gamepadState={active:null,type:'keyboard',previousButtons:{},bannerTimer:null,lastActivityNotice:0,leftStick:{lx:0,ly:0},touchOverride:false,blockHeld:false};

// Standard gamepad axes and D-pad values must never be allowed to become page
// scrolling/focus navigation.  This listener is intentionally passive and
// prevents default browser behavior whenever a gamepad is actively supplying
// stick or D-pad input.
window.addEventListener('gamepadconnected',()=>{
  window.addEventListener('keydown',gamepadScrollGuard,{capture:true,passive:false});
  window.addEventListener('wheel',gamepadWheelGuard,{capture:true,passive:false});
});
function gamepadScrollGuard(e){
  if(gamepadState.type==='playstation'||gamepadState.type==='xbox'||gamepadState.type==='generic'||gamepadState.active!==null){
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','PageUp','PageDown','Home','End'].includes(e.code)){
      e.preventDefault();
      e.stopPropagation();
    }
  }
}
function gamepadWheelGuard(e){
  if(gamepadState.type==='playstation'||gamepadState.type==='xbox'||gamepadState.type==='generic'||gamepadState.active!==null){
    e.preventDefault();
    e.stopPropagation();
  }
}

const controllerBanner=document.querySelector('#controller-banner');
const promptKey=document.querySelector('#prompt .keycap');
const controlsHint=document.querySelector('.controls-hint');
const mobileControls=document.querySelector('#mobile-controls');

function detectControllerType(gamepad){
  const id=`${gamepad?.id||''}`.toLowerCase();
  if(/dualshock|dualsense|sony|playstation|054c/.test(id))return 'playstation';
  if(/xbox|microsoft|xinput|045e/.test(id))return 'xbox';
  return gamepad?'generic':'keyboard';
}
function showControllerBanner(text,disconnected=false){
  if(!controllerBanner)return;
  clearTimeout(gamepadState.bannerTimer);
  controllerBanner.textContent=text;
  controllerBanner.classList.toggle('disconnected',disconnected);
  controllerBanner.classList.add('visible');
  gamepadState.bannerTimer=setTimeout(()=>controllerBanner.classList.remove('visible'),3000);
}
function setInputMode(mode){
  const changed=gamepadState.type!==mode;
  gamepadState.type=mode;
  const labels=mode==='playstation'?['×','○','□','△','L1','R1','L2','R2','OPTIONS']:
    mode==='xbox'?['A','B','X','Y','LB','RB','LT','RT','MENU']:
    mode==='keyboard'||mode==='touch'?['E','Esc','X','Y','LB','RB','LT','RT','Esc']:
    ['A','B','X','Y','LB','RB','LT','RT','MENU'];
  if(promptKey)promptKey.textContent=labels[0];
  document.querySelectorAll('[data-spell-button]').forEach((el,i)=>{el.dataset.padLabel=labels[i]});
  if(controlsHint&&changed){
    if(mode==='playstation'||mode==='xbox'||mode==='generic'){
      controlsHint.innerHTML=`<span>LS</span> MOVE <i>·</i> <span>RS</span> LOOK <i>·</i> <span>${labels[7]}</span> ATTACK <i>·</i> <span>${labels[0]}</span> JUMP <i>·</i> <span>${labels[1]}</span> DODGE <i>·</i> <span>${labels[8]}</span> PAUSE`;
    }else controlsHint.innerHTML='<span>W A S D</span> MOVE <i>·</i> <span>Q G V</span> SKILLS <i>·</i> <span>SHIFT</span> RUN <i>·</i> <span>TAB</span> SWITCH';
  }
  if(mobileControls)mobileControls.classList.remove('controller-hidden');
}
function connectedMessage(){return 'Controller Connected'}
window.addEventListener('gamepadconnected',event=>{
  gamepadState.active=event.gamepad.index;
  const type=detectControllerType(event.gamepad);setInputMode(type);
  showControllerBanner(connectedMessage(type));
});
window.addEventListener('gamepaddisconnected',event=>{
  if(gamepadState.active!==event.gamepad.index)return;
  gamepadState.active=null;gamepadState.previousButtons={};gamepadState.touchOverride=false;
  setInputMode('keyboard');showControllerBanner('Controller Disconnected',true);
});
function refreshGamepads(){
  if(!navigator.getGamepads)return null;
  const pads=navigator.getGamepads();
  let pad=null;
  for(const candidate of pads){if(candidate?.connected){pad=candidate;break}}
  if(pad){
    if(gamepadState.active!==pad.index){
      gamepadState.active=pad.index;const type=detectControllerType(pad);setInputMode(type);showControllerBanner(connectedMessage(type));
    }
  }else if(gamepadState.active!==null){
    gamepadState.active=null;gamepadState.previousButtons={};gamepadState.touchOverride=false;
    setInputMode('keyboard');showControllerBanner('Controller Disconnected',true);
  }
  return pad;
}

// Floating virtual joystick for the left half; full upward thrust enables sprint.
const joystickBase=document.querySelector('#joystick-base');
const joystickKnob=document.querySelector('#joystick-knob');
const touchMove={x:0,y:0,run:false};
let joystickPointer=null;
function updateJoystick(e){
  const rect=joystickBase.getBoundingClientRect();
  const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
  let dx=e.clientX-cx,dy=e.clientY-cy;
  const max=rect.width*.36,dist=Math.hypot(dx,dy);
  if(dist>max){dx=dx/dist*max;dy=dy/dist*max}
  joystickKnob.style.transform=`translate(${dx}px,${dy}px)`;
  touchMove.x=Math.abs(dx/max)<.12?0:dx/max;
  touchMove.y=Math.abs(dy/max)<.12?0:dy/max;
  touchMove.run=dy/max<-.82;
}
joystickBase?.addEventListener('pointerdown',e=>{e.preventDefault();joystickPointer=e.pointerId;joystickBase.setPointerCapture?.(e.pointerId);updateJoystick(e);setTouchControlsVisible(true)});
joystickBase?.addEventListener('pointermove',e=>{if(e.pointerId===joystickPointer)updateJoystick(e)});
function releaseJoystick(e){if(e.pointerId===joystickPointer){joystickPointer=null;touchMove.x=touchMove.y=0;touchMove.run=false;joystickKnob.style.transform='translate(0,0)'}}
joystickBase?.addEventListener('pointerup',releaseJoystick);joystickBase?.addEventListener('pointercancel',releaseJoystick);

// Open-screen right-half touch drag looks smoothly and never intercepts action buttons.
let touchLookPointer=null,lastTouchX=0,lastTouchY=0;
canvas.addEventListener('pointerdown',e=>{
  if(menuMode)return;
  if(e.pointerType==='touch'&&e.clientX>innerWidth*.5){e.preventDefault();touchLookPointer=e.pointerId;lastTouchX=e.clientX;lastTouchY=e.clientY;canvas.setPointerCapture?.(e.pointerId)}
});
canvas.addEventListener('pointermove',e=>{
  if(menuMode||touchLookPointer!==e.pointerId||state.cinematic)return;
  const dx=e.clientX-lastTouchX,dy=e.clientY-lastTouchY;
  state.yaw-=dx*.004;state.pitch=clamp(state.pitch-dy*.0028,-.72,.28);
  lastTouchX=e.clientX;lastTouchY=e.clientY;
});
canvas.addEventListener('pointerup',e=>{if(touchLookPointer===e.pointerId)touchLookPointer=null});
canvas.addEventListener('pointercancel',()=>{touchLookPointer=null});

let dragging=false,lastX=0,lastY=0;
function setTouchControlsVisible(show){
  if(!show)return;
  gamepadState.touchOverride=true;
  setInputMode('touch');
  mobileControls?.classList.remove('controller-hidden');
}
canvas.addEventListener('pointerdown',e=>{
  if(menuMode)return;
  if(e.pointerType==='mouse'){setInputMode('keyboard');dragging=true;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture?.(e.pointerId)}
  if(e.pointerType==='touch'&&e.clientX>innerWidth*.5)setTouchControlsVisible(true);
});
canvas.addEventListener('pointermove',e=>{if(menuMode||!dragging||state.cinematic||e.pointerType==='touch')return;const dx=e.clientX-lastX,dy=e.clientY-lastY;state.yaw-=dx*.004;state.pitch=clamp(state.pitch-dy*.0025,-.72,.28);lastX=e.clientX;lastY=e.clientY});
canvas.addEventListener('pointerup',()=>{dragging=false});

// Shared touch/gamepad actions bind to the selected character and camera rig.
let attackHeld=false,attackRepeatUntil=0,interactHeld=false,interactRepeatUntil=0;
function normalizeActiveResources(){
  const active=activeCharacter();
  combatState.health=clamp(combatState.health,0,maxHealthFor(active));
  combatState.mana=clamp(combatState.mana,0,maxEnergyFor(active));
  active.skillDamage=skillDamageFor(active);
}
function switchCharacter(){
  activeCharacterIndex=(activeCharacterIndex+1)%party.length;
  combatState.weaponIndex=activeCharacterIndex;
  party.forEach((c,i)=>{c.tag.classList.toggle('active-character',i===activeCharacterIndex);c.root.rotation.y=state.yaw});
  syncActiveCharacterPosition();
  normalizeActiveResources();
  updateActionHud();
  const name=activeCharacter().name;
  const switchName=document.querySelector('#switch-character-name');if(switchName)switchName.textContent=name;
  showToast(`${name} is active`);
}
function performInteract(){
  if(state.nearBarrier&&!state.cinematic&&state.realm==='forest')startBarrierCutscene(state.soloBarrier);
  else if(state.nearPortal&&!state.cinematic&&state.realm==='forest')startCinematic();
  else showToast('Nothing to interact with here');
}
function useAbility(slot){
  const now=performance.now(),ability=abilities[slot];
  if(!ability)return;
  if(now<ability.cooldownUntil)return;
  const active=activeCharacter(),klass=classData[active.classId],skillIndex=slot-1;
  const cost=klass.costs[skillIndex];
  if(combatState.mana<cost){showToast(`Not enough energy for ${klass.skills[skillIndex]}`);return}
  combatState.mana-=cost;
  ability.cooldownUntil=now+klass.cooldowns[skillIndex]*1000;
  ability.discovered=true;
  active.castHop=.24;
  active.pose.spell=1;
  const color=active.classId===0?'#ffad48':active.classId===1?'#8e63ff':'#cf78ff';
  reusableSpellLight.position.set(active.root.position.x,active.root.position.y+1.35,active.root.position.z-.25);
  reusableSpellLight.color.set(color);reusableSpellLight.intensity=7.5;reusableSpellLight.visible=true;
  launchCombatEffects('spell',skillIndex);
  spawnSkillEffects(active,skillIndex);
  const leveled=grantXp(10+levelOf(active));
  if(!leveled)showToast(`${klass.skills[skillIndex]} · ${Math.round(skillDamageFor(active))} damage`);
}
function reloadWeapon(){
  if(combatState.weaponIndex!==0)return;
  const needed=12-combatState.ammo;if(needed<=0||combatState.reserve<=0){showToast(combatState.reserve<=0?'Out of reserve ammo':'Magazine full');return}
  const amount=Math.min(needed,combatState.reserve);combatState.reserve-=amount;combatState.ammo+=amount;
  showToast(`Reloaded · ${combatState.ammo} rounds`);
}
function healPlayer(){
  if(combatState.potions<=0){showToast('No potions remaining');return}
  const active=activeCharacter(),maxHealth=maxHealthFor(active);
  if(combatState.health>=maxHealth){showToast('Health already full');return}
  combatState.potions--;combatState.health=Math.min(maxHealth,combatState.health+35);showToast('Potion used · +35 health');
}
function equipWeapon(index){
  combatState.weaponIndex=(index+weapons.length)%weapons.length;
  combatState.weaponCooldownUntil=0;showToast(`Equipped ${weapons[combatState.weaponIndex].name}`);
}
function cycleWeapon(direction=1){equipWeapon(combatState.weaponIndex+direction)}
function toggleAimMode(){
  combatState.aiming=!combatState.aiming;
  ui.aimReticle?.classList.toggle('hidden',!combatState.aiming);
  showToast(combatState.aiming?'Aim mode · no target lock available':'Aim mode off');
}
function launchCombatEffects(kind,index=0){
 const active=activeCharacter(),origin=new THREE.Vector3();active.root.getWorldPosition(origin);origin.y+=1.35;
 const palette=kind==='gun'?['#ffd58a','#ff9d45']:kind==='sword'?['#b98cff','#7e35e8']:active.classId===0?['#ffd58a','#ff9d45']:active.classId===1?['#b98cff','#7e35e8']:['#d9a6ff','#9a4dff'];
 if(kind==='gun'||kind==='spell'){
  reusableSpellLight.position.copy(origin);reusableSpellLight.position.z-=.25;reusableSpellLight.visible=true;
  reusableSpellLight.color.set(kind==='gun'?'#ffb45e':active.classId===0?'#ffad48':active.classId===1?'#8e63ff':'#cf78ff');
  reusableSpellLight.intensity=kind==='gun'?6:5;
 }
 let launched=0;
 for(const item of combatEffectPools.particles){
  if(item.life>0||launched>=12)continue;
  item.life=.28+(launched%4)*.035;item.mesh.visible=true;item.mesh.position.copy(origin);
  item.mesh.material.color.set(palette[0]);item.mesh.material.emissive.set(palette[1]);
  item.base.copy(origin);item.velocity.set((rand()-.5)*2.8,(rand()-.2)*2.1,-1.6-rand()*2.2);
  item.mesh.material.opacity=.9;launched++;
 }
 if(kind==='sword'){
  const item=combatEffectPools.swordArcs.find(p=>p.life<=0)||combatEffectPools.swordArcs[0];
  item.life=.34;item.mesh.visible=true;item.mesh.position.copy(origin);item.mesh.position.z-=.12;item.mesh.rotation.set(-.2,index*Math.PI*.25,.12);
  item.mesh.material.color.set('#6b28d6');item.mesh.material.emissive.set('#7e35e8');item.mesh.material.opacity=.82;
 }
}
function updateCombatEffects(dt,elapsed){
 reusableSpellLight.intensity*=Math.exp(-dt*8);if(reusableSpellLight.intensity<.08)reusableSpellLight.visible=false;
 for(const item of combatEffectPools.particles){if(item.life<=0)continue;item.life-=dt;if(item.life<=0){item.mesh.visible=false;continue}item.velocity.y-=dt*.8;item.mesh.position.addScaledVector(item.velocity,dt);item.mesh.scale.setScalar(.7+item.life*2);item.mesh.material.opacity=clamp(item.life*3.2,0,.9)}
 for(const item of combatEffectPools.swordArcs){if(item.life<=0)continue;item.life-=dt;if(item.life<=0){item.mesh.visible=false;continue}item.mesh.rotation.z+=dt*5;item.mesh.scale.setScalar(1+(.34-item.life)*2.8);item.mesh.material.opacity=clamp(item.life*2.4,0,.82)}
 for(const item of combatFx.sparks){
  if(item.life<=0)continue;item.life-=dt;
  if(item.life<=0){item.mesh.visible=false;continue}
  item.velocity.y-=8.5*dt;item.mesh.position.addScaledVector(item.velocity,dt);
  item.mesh.rotation.x+=dt*9;item.mesh.rotation.y+=dt*7;
  item.mesh.material.opacity=clamp(item.life*3.4,0,1);
  item.mesh.scale.multiplyScalar(1-dt*.9);
 }
 for(const item of combatFx.tracers){
  if(item.life<=0)continue;item.life-=dt;
  if(item.life<=0){item.mesh.visible=false;continue}
  item.mesh.material.opacity=clamp(item.life/.13,0,1);
 }
 for(const item of combatFx.slashes){
  if(item.life<=0)continue;item.life-=dt;
  if(item.life<=0){item.mesh.visible=false;continue}
  item.mesh.rotation.z+=item.spin*dt;
  item.mesh.scale.multiplyScalar(1+dt*2.2);
  item.mesh.material.opacity=clamp(item.life/.3,0,.95);
 }
 for(const item of combatFx.damage){
  if(item.life<=0)continue;item.life-=dt;
  if(item.life<=0){item.el.style.opacity='0';continue}
  item.world.addScaledVector(item.drift,dt);item.drift.y*=.94;
  const p=item.world.clone().project(camera);
  if(p.z<-1||p.z>1){item.el.style.opacity='0';continue}
  const x=(p.x*.5+.5)*innerWidth,y=(-p.y*.5+.5)*innerHeight,t=1-item.life/item.lifeMax;
  item.el.style.transform=`translate(-50%,-50%) translate(${x}px,${y}px) scale(${.9+t*.35})`;
  item.el.style.opacity=String(clamp(item.life*2.2,0,1));
 }
}
function castQuickSpell(index){
  const now=performance.now(),active=activeCharacter(),klass=classData[active.classId];
  if(!Number.isInteger(index)||index<0||index>=klass.skills.length)return;
  const name=klass.skills[index],cost=klass.costs[index],cooldown=klass.cooldowns[index];
  const ability=abilities[index+1];
  if(now<ability.cooldownUntil){showToast(`${name} cooling down`);return}
  if(combatState.mana<cost){showToast(`Not enough energy for ${name}`);return}
  combatState.mana-=cost;ability.cooldownUntil=now+cooldown*1000;
  active.pose.spell=Math.max(active.pose.spell,1);active.pose.attack=0;
  active.rig.rotation.z=index%2?-.12:.12;
  launchCombatEffects('spell',index);
  spawnSkillEffects(active,index);
  const leveled=grantXp(10+levelOf(active));
  if(!leveled)showToast(`${name} cast · ${cost} energy`);
}
function spawnSkillEffects(active,skillIndex){
 const dir=new THREE.Vector3(0,0,-1).applyQuaternion(active.root.quaternion);
 const impact=combatImpactPoint(active,3.2,1.3);
 if(active.classId===0){
  const muzzle=active.weaponFX?.muzzle;let from;
  if(muzzle){from=new THREE.Vector3();muzzle.getWorldPosition(from)}else from=combatImpactPoint(active,1.2,1.2);
  const end=spawnTracer(from,dir,'#ffcf7a',11);
  spawnSparks(end,'#ffd27a',14,1.1);
  spawnDamageNumber(end,skillDamageFor(active),'gun');
  if(active.weaponFX?.flashTime!==undefined)active.weaponFX.flashTime=.08;
 }else if(active.classId===1){
  spawnSparks(impact,'#b56bff',16,1.2);
  spawnSlash(impact,dir,'#5a1fb5',1,1.2);
  spawnSlash(impact,dir,'#7f36e0',-1,1.1);
  spawnDamageNumber(impact,skillDamageFor(active)*1.1,'melee');
 }else{
  spawnSparks(impact,'#cf78ff',18,1.2);
  spawnSlash(impact,dir,'#8a3fdc',1,1.3);
  spawnDamageNumber(impact,skillDamageFor(active)*1.15,'spell');
 }
 if(skillIndex>=1)triggerHitStop(.07,.16);else triggerHitStop(.035,.07);
}
function performAttack(){
 const now=performance.now(),weapon=weapons[combatState.weaponIndex];
 if(now<combatState.weaponCooldownUntil)return;
 if(combatState.mana<weapon.cost){showToast('Not enough mana');return}
 if(combatState.weaponIndex===0){
  if(combatState.ammo<=0){showToast('Magazine empty · reload');return}
  combatState.ammo--;
 }
 combatState.mana-=weapon.cost;combatState.weaponCooldownUntil=now+weapon.cooldown*1000;
 const active=activeCharacter();active.pose.attack=1;active.pose.spell=0;
 launchCombatEffects(combatState.weaponIndex===0?'gun':combatState.weaponIndex===1?'sword':'spell',combatState.weaponIndex);
 const dir=new THREE.Vector3(0,0,-1).applyQuaternion(active.root.quaternion);
 if(combatState.weaponIndex===0){
  const muzzle=active.weaponFX?.muzzle;let from;
  if(muzzle){from=new THREE.Vector3();muzzle.getWorldPosition(from)}else from=combatImpactPoint(active,1.2,1.2);
  const end=spawnTracer(from,dir,'#ffd89a',9);
  spawnSparks(from,'#ffcf7a',5,.6);
  spawnSparks(end,'#ffd27a',12,1.1);
  spawnDamageNumber(end,skillDamageFor(active)*.6,'gun');
  if(active.weaponFX?.flashTime!==undefined)active.weaponFX.flashTime=.07;
  active.weaponKick=1;triggerHitStop(.025,.045);
 }else if(combatState.weaponIndex===1){
  const impact=combatImpactPoint(active,1.8,1.15);
  spawnSparks(impact,'#b56bff',13,1);
  spawnSlash(impact,dir,'#5a1fb5',1,1);
  spawnSlash(impact,dir,'#7f36e0',-1,.9);
  spawnDamageNumber(impact,skillDamageFor(active)*.75,'melee');
  active.weaponKick=1;triggerHitStop(.04,.08);
 }else{
  const impact=combatImpactPoint(active,3.2,1.35);
  spawnSparks(impact,'#cf78ff',14,1.1);
  spawnSlash(impact,dir,'#8a3fdc',1,1.1);
  spawnDamageNumber(impact,skillDamageFor(active),'spell');
  triggerHitStop(.05,.1);
 }
 const leveled=grantXp(1);
 if(!leveled)showToast(combatState.weaponIndex===0?'Gun fired':combatState.weaponIndex===1?'Dagger slash':'Staff pulse');
}
function performJump(){
  const active=activeCharacter();active.jump=.42;showToast('Jump');
}
function performDodge(){
  const active=activeCharacter(),sin=Math.sin(state.yaw),cos=Math.cos(state.yaw);
  active.root.position.x+=-sin*1.1;active.root.position.z+=-cos*1.1;syncActiveCharacterPosition();
  active.dodge=.42;
  showToast('Dodge / Roll');
}
function togglePause(){
  if(!state.started||state.cinematic||!ui.arrival.classList.contains('hidden')||!ui.complete.classList.contains('hidden'))return;
  state.paused=!state.paused;
  ui.pause?.classList.toggle('hidden',!state.paused);
  if(state.paused){ui.resume?.focus();ui.resume?.classList.add('controller-focus')}
  else{ui.resume?.classList.remove('controller-focus');showToast('Game resumed')}
}
function performAction(action){
  if(action==='attack')performAttack();
  else if(action==='dodge')performDodge();
  else if(action==='interact')performInteract();
  else if(action==='ability1')useAbility(1);
  else if(action==='ability2')useAbility(2);
  else if(action==='ability3')useAbility(3);
  else if(action==='switch')switchCharacter();
}
for(const button of document.querySelectorAll('[data-touch]')){
  button.addEventListener('pointerdown',e=>{
    e.preventDefault();e.stopPropagation();setTouchControlsVisible(true);
    button.classList.add('pressed');const action=button.dataset.touch;
    attackHeld=action==='attack';interactHeld=action==='interact';
    performAction(action);
  });
  const release=()=>{button.classList.remove('pressed');attackHeld=false;interactHeld=false};
  button.addEventListener('pointerup',release);button.addEventListener('pointercancel',release);button.addEventListener('pointerleave',e=>{if(e.buttons===0)release()});
}
for(const button of document.querySelectorAll('[data-spell-button]')){
  button.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();useAbility(Number(button.dataset.spellButton)+1)});
  button.addEventListener('click',e=>e.preventDefault());
}

function showToast(text){ui.toast.textContent=text;ui.toast.classList.add('visible');state.lastToast=performance.now()}
ui.classBadge?.addEventListener('click',()=>{if(state.started&&!menuMode&&!state.cinematic&&!state.paused)switchCharacter()});
ui.start.addEventListener('click',()=>beginJourney());
ui.continueJourney?.addEventListener('click',()=>continueJourney());
ui.settingsToggle?.addEventListener('click',e=>{
 e.stopPropagation();
 setSettingsOpen(ui.settingsPopover?.classList.contains('hidden'));
});
ui.settingsClose?.addEventListener('click',()=>{setSettingsOpen(false);ui.settingsToggle?.focus()});
ui.settingsPopover?.addEventListener('pointerdown',e=>e.stopPropagation());
ui.settingVolume?.addEventListener('input',()=>{
 gameSettings.volume=clamp(Number(ui.settingVolume.value)||0,0,100);
 gameSettings.muted=gameSettings.volume<=0;
 state.muted=gameSettings.muted;
 saveGameSettings();syncSettingsUI();syncSoundButton();
});
ui.settingsPopover?.querySelectorAll('[data-quality]').forEach(button=>button.addEventListener('click',()=>{
 const quality=button.dataset.quality;
 if(!quality||!qualityLabels[quality])return;
 gameSettings.quality=quality;saveGameSettings();applyGraphicsQuality();syncSettingsUI();
}));
document.addEventListener('pointerdown',e=>{
 if(!menuMode||!ui.settingsPopover||ui.settingsPopover.classList.contains('hidden'))return;
 if(ui.settingsPopover.contains(e.target)||ui.settingsToggle?.contains(e.target))return;
 setSettingsOpen(false);
});
ui.characterSelect.querySelectorAll('[data-character]').forEach(button=>button.addEventListener('click',()=>{
  const index=Number(button.dataset.character);
  activeCharacterIndex=index;
  combatState.weaponIndex=index;
  party.forEach((c,i)=>{c.tag.classList.toggle('active-character',i===index);c.root.rotation.y=state.yaw});
  syncActiveCharacterPosition();
  normalizeActiveResources();
  updateActionHud();
  ui.characterSelect.classList.add('hidden');
  state.started=true;
  mobileControls?.classList.add('playing');
  ui.prompt.classList.remove('visible');
  showToast(`${party[index].name} is leading — companions will follow`);
}));
ui.characterSelect.querySelectorAll('[data-barrier-mode]').forEach(button=>button.addEventListener('click',()=>{
  state.soloBarrier=button.dataset.barrierMode==='solo';
  showToast(state.soloBarrier?'Solo barrier mode selected':'Party barrier mode selected');
  ui.characterSelect.querySelectorAll('[data-barrier-mode]').forEach(b=>b.classList.toggle('selected-mode',b===button));
}));
ui.resume?.addEventListener('click',()=>{if(state.paused)togglePause()});
ui.skip.addEventListener('click',()=>{if(state.barrierCutscene)finishBarrierCutscene();else finishCinematic()});
ui.continue.addEventListener('click',()=>{ui.arrival.classList.add('hidden');ui.game?.classList.remove('arrival-open');ui.missionTitle.textContent='Explore the shattered sky';ui.missionNote.textContent='Cross the ancient bridges and find the waking ruins.';player.position.set(0,0,18);state.yaw=0;showToast('The island is answering')});
ui.playAgain.addEventListener('click',()=>{
 if(saveTimer){clearTimeout(saveTimer);saveTimer=0}
 menuMode=true;state.started=false;state.cinematic=false;
 try{localStorage.removeItem(SAVE_KEY)}catch(_){}
 location.reload();
});
ui.sound.addEventListener('click',()=>{
 state.muted=!state.muted;
 gameSettings.muted=state.muted;
 if(!state.muted&&gameSettings.volume<=0)gameSettings.volume=50;
 saveGameSettings();syncSettingsUI();syncSoundButton();
});

let gamepadJumpUntil=0,gamepadDodgeUntil=0,gamepadAttackUntil=0,gamepadInteractUntil=0,menuNavUntil=0;
let gamepadSprint=false,gamepadLockTarget=null;

function getNearestAimTarget(){
  const candidates=[...daylightWildlife,...pondWildlife,...reptileWildlife].filter(w=>w?.mesh?.position);
  const origin=activeCharacter().root.position;
  let nearest=null,best=Infinity;
  for(const candidate of candidates){
    if(!candidate.mesh.visible)return;
    const distance=candidate.mesh.position.distanceTo(origin);
    if(distance<best){best=distance;nearest=candidate.mesh}
  }
  return best<18?nearest:null;
}

function updateGamepad(dt){
  const pad=refreshGamepads();
  if(!pad){gamepadState.leftStick={lx:0,ly:0};return}
  const lx=pad.axes[0]||0,ly=pad.axes[1]||0,rx=pad.axes[2]||0,ry=pad.axes[3]||0;
  const dead=(value,threshold=.2)=>Math.abs(value)<threshold?0:value;
  const now=performance.now(),pressed=i=>pad.buttons[i]?.pressed&&!(gamepadState.previousButtons[i]===true);
  const stickActivity=[lx,ly,rx,ry].some(value=>dead(value)!==0);
  const buttonActivity=pad.buttons.some(button=>button&&((button.value||0)>.2||button.pressed));
  if((stickActivity||buttonActivity)&&(!gamepadState.lastActivityNotice||now-gamepadState.lastActivityNotice>=1000)){
    showControllerBanner('Controller Connected');gamepadState.lastActivityNotice=now;
  }
  const titleVisible=!ui.title.classList.contains('hidden');
  const arrivalVisible=!ui.arrival.classList.contains('hidden');
  const completeVisible=!ui.complete.classList.contains('hidden');

  if(!state.paused&&!titleVisible&&!arrivalVisible&&!completeVisible&&!state.cinematic){
    const rsX=dead(rx),rsY=dead(ry);
    if(gamepadLockTarget){
      const origin=activeCharacter().root.position,target=gamepadLockTarget.position;
      const wantedYaw=Math.atan2(target.x-origin.x,target.z-origin.z);
      state.yaw=damp(state.yaw,wantedYaw,5,dt);
      if(target.distanceTo(origin)>18)gamepadLockTarget=null;
    }else{
      if(Math.abs(rsX)>.08)state.yaw-=rsX*dt*2.35;
      if(Math.abs(rsY)>.08)state.pitch=clamp(state.pitch-rsY*dt*.95,-.72,.28);
    }
  }

  if(state.paused){
    if(pressed(0)||pressed(9))togglePause();
  }else if(titleVisible||arrivalVisible||completeVisible){
    if(pressed(0)){
      if(titleVisible)ui.start.click();
      else if(arrivalVisible)ui.continue.click();
      else if(completeVisible)ui.playAgain.click();
    }
  }else if(state.cinematic){
    if(pressed(0)||pressed(9))(state.barrierCutscene?finishBarrierCutscene():finishCinematic());
  }

  const activeScreen=state.paused?ui.pause:titleVisible?ui.title:arrivalVisible?ui.arrival:completeVisible?ui.complete:null;
  if(activeScreen&&now>menuNavUntil&&(pressed(12)||pressed(13)||pressed(14)||pressed(15))){
    menuNavUntil=now+220;
    const buttons=[...activeScreen.querySelectorAll('button')].filter(b=>getComputedStyle(b).display!=='none');
    if(buttons.length){
      const active=document.activeElement;buttons.forEach(b=>b.classList.remove('controller-focus'));
      let index=buttons.indexOf(active);if(index<0)index=0;
      else if(pressed(12)||pressed(14))index=(index-1+buttons.length)%buttons.length;
      else index=(index+1)%buttons.length;
      buttons[index].focus({preventScroll:true});buttons[index].classList.add('controller-focus');
    }
  }

  if(!state.paused&&!titleVisible&&!arrivalVisible&&!completeVisible&&!state.cinematic){
    const modifierHeld=(pad.buttons[4]?.value||0)>.18;
    ui.spellOverlay?.classList.toggle('visible',modifierHeld);

    if(modifierHeld){
      if(pressed(0))castQuickSpell(0);
      if(pressed(1))castQuickSpell(1);
      if(pressed(2))castQuickSpell(2);
    }else{
      if(pressed(0))performJump();
      if(pressed(1))performDodge();
      if(pressed(2))performInteract();
      if(pressed(3))toggleAimMode();
    }

    if(pressed(10))gamepadSprint=!gamepadSprint;
    if(pressed(11)){
      gamepadLockTarget=gamepadLockTarget?null:getNearestAimTarget();
      showToast(gamepadLockTarget?'Nearest target locked':'No nearby target');
    }
    if(pressed(12))reloadWeapon();
    if(pressed(13))healPlayer();
    if(pressed(14))cycleWeapon(-1);
    if(pressed(15))cycleWeapon(1);

    const l2=(pad.buttons[6]?.value||0)>.18,r2=(pad.buttons[7]?.value||0)>.18;
    combatState.blockHeld=false;

    if(combatState.weaponIndex===0){
      combatState.aiming=l2;
      camera.fov=damp(camera.fov,l2?38:54,9,dt);camera.updateProjectionMatrix();
      ui.aimReticle?.classList.toggle('hidden',!combatState.aiming);
      if(r2){attackHeld=true;performAttack()}else attackHeld=false;
      if(pressed(5)){
        const active=activeCharacter();active.rig.rotation.z=.16;
        setTimeout(()=>active.rig.rotation.z=0,220);showToast('Grenade gadget deployed');
      }
    }else if(combatState.weaponIndex===1){
      if(l2){combatState.blockHeld=true;gamepadState.blockHeld=true}
      else{combatState.blockHeld=false;gamepadState.blockHeld=false}
      if(r2){attackHeld=true;performAttack()}else attackHeld=false;
      if(pressed(5)){
        const active=activeCharacter();const sin=Math.sin(state.yaw),cos=Math.cos(state.yaw);
        active.root.position.x+=-sin*2.2;active.root.position.z+=-cos*2.2;syncActiveCharacterPosition();
        performAttack();showToast('Sword dash strike');
      }
    }else{
      if(l2){combatState.blockHeld=true;gamepadState.blockHeld=true;showToast('Staff barrier raised')}
      else{combatState.blockHeld=false;gamepadState.blockHeld=false}
      if(r2){attackHeld=true;performAttack()}else attackHeld=false;
      if(pressed(5))useAbility(3);
    }

  }

  if(pressed(9)&&!titleVisible&&!arrivalVisible&&!completeVisible&&!state.cinematic)togglePause();
  for(let i=0;i<pad.buttons.length;i++)gamepadState.previousButtons[i]=pad.buttons[i]?.pressed||false;
  gamepadState.leftStick={lx:dead(lx),ly:dead(ly)};
  gamepadState.blockHeld=combatState.blockHeld;
}

function updateMovement(dt){
 updateGamepad(dt);
 if(!state.started||state.cinematic||state.paused||state.completed)return;
 const padMove=gamepadState.leftStick||{lx:0,ly:0};
 const forward=(keys.KeyW||mobileMove.forward?1:0)-(keys.KeyS||mobileMove.back?1:0)-touchMove.y-padMove.ly;
 const side=(keys.KeyD||mobileMove.right?1:0)-(keys.KeyA||mobileMove.left?1:0)+touchMove.x+padMove.lx;
 if(!forward&&!side){party.forEach(c=>{c.moveBlend=damp(c.moveBlend||0,0,6,dt);c.walk*=Math.exp(-dt*8);c.sprintBlend=damp(c.sprintBlend||0,0,6,dt)});return}
 const speed=(keys.ShiftLeft||keys.ShiftRight||mobileMove.run||touchMove.run||gamepadSprint||(Math.abs(padMove.ly)>.82))?9.2:5.2;
 const sin=Math.sin(state.yaw),cos=Math.cos(state.yaw),dx=-sin*forward+cos*side,dz=-cos*forward-sin*side;
 const length=Math.hypot(dx,dz)||1,active=activeCharacter();
 const previousX=active.root.position.x,previousZ=active.root.position.z;
 active.root.position.x+=dx/length*speed*dt;active.root.position.z+=dz/length*speed*dt;
 if(state.realm==='forest'){active.root.position.x=clamp(active.root.position.x,-28,28);active.root.position.z=clamp(active.root.position.z,-77,54)}
 else if(!skyWalkable(active.root.position.x,active.root.position.z)){active.root.position.x=previousX;active.root.position.z=previousZ}
 syncActiveCharacterPosition();
 const moveAngle=Math.atan2(dx,dz),faceAngle=moveAngle+Math.PI;
 party.forEach((c,i)=>{if(c===active){c.root.rotation.y=damp(c.root.rotation.y,faceAngle,10,dt)}else{const companions=party.map((p,pIndex)=>pIndex).filter(pIndex=>pIndex!==activeCharacterIndex);const slot=companions.indexOf(i);const lateral=(slot===0?-1.05:1.05);const forwardX=Math.sin(moveAngle)*1.5,forwardZ=Math.cos(moveAngle)*1.5;const tx=active.root.position.x-forwardX+Math.cos(moveAngle)*lateral,tz=active.root.position.z-forwardZ-Math.sin(moveAngle)*lateral;c.root.position.x=damp(c.root.position.x,tx,7.5,dt);c.root.position.z=damp(c.root.position.z,tz,7.5,dt);c.root.rotation.y=damp(c.root.rotation.y,faceAngle,10,dt)}c.moveBlend=damp(c.moveBlend||0,1,7,dt);c.sprintBlend=damp(c.sprintBlend||0,speed>7?1:0,6,dt);c.walk+=dt*(speed*.9)});
 // Resolve capsule-like horizontal overlaps between every pair of characters.
 for(let i=0;i<party.length;i++)for(let j=i+1;j<party.length;j++){const a=party[i].root.position,b=party[j].root.position;const dx=b.x-a.x,dz=b.z-a.z;const distance=Math.hypot(dx,dz);if(distance<1.05&&distance>0){const push=(1.05-distance)*.5;b.x+=dx/distance*push;b.z+=dz/distance*push;a.x-=dx/distance*push;a.z-=dz/distance*push}else if(distance===0){b.x+=.525;a.x-=.525}}
}
const desiredCamera=new THREE.Vector3(),cameraLook=new THREE.Vector3();
function updateCamera(dt){
 if(state.cinematic)return;
 const target=activeCharacter().root.position;
 desiredCamera.set(target.x+Math.sin(state.yaw)*6.3,target.y+3.2,target.z+Math.cos(state.yaw)*6.3);
 camera.position.lerp(desiredCamera,1-Math.exp(-dt*9));
 cameraLook.set(target.x-Math.sin(state.yaw)*1.2,target.y+1.25+state.pitch*2,target.z-Math.cos(state.yaw)*1.2);
 if(combatState.shakeTime>0){
  const t=performance.now()*.001,amp=combatState.shakeStrength*clamp(combatState.shakeTime/.26,0,1);
  camera.position.x+=Math.sin(t*91)*amp;
  camera.position.y+=Math.cos(t*73)*amp*.7;
  cameraLook.x+=Math.sin(t*57)*amp*.45;
  cameraLook.y+=Math.cos(t*67)*amp*.45;
 }
 camera.lookAt(cameraLook);
}
function startCinematic(){
  if(state.cinematic)return;
  if(portalCutsceneSeen){showToast('The threshold remembers you');enterSkyRealm();return}
  state.cinematic=true;state.cinematicTime=0;portalCutsceneSeen=true;ui.cinematic.classList.remove('hidden');ui.prompt.classList.remove('visible');ui.missionTitle.textContent='The threshold opens';ui.missionNote.textContent='Keep close. Don’t look away.';ui.progress.style.width='100%';
}
function finishCinematic(){if(!state.cinematic)return;state.cinematic=false;portalRig.scale.setScalar(portalBaseScale);portalLight.intensity=16;ui.cinematic.classList.add('hidden');enterSkyRealm()}
const cinematicCaptions=['A light where no light should be…','Jackson reaches toward the impossible.','The forest bends. The three friends become one shadow.','Somewhere above the clouds, stone begins to remember.'];
function enterSkyRealm(){
 state.realm='sky';forest.visible=false;skyWorld.visible=true;scene.fog=new THREE.FogExp2('#8fb6c8',.0068);scene.background=new THREE.Color('#5d8dac');renderer.toneMappingExposure=1.05;hemi.color.set('#cfe2f5');hemi.groundColor.set('#455f70');hemi.intensity=1.45;hemiFill.color.set('#93c2e8');hemiFill.groundColor.set('#526c88');hemiFill.intensity=.26;sun.color.set('#fff0d6');sun.intensity=2.5;fill.color.set('#a6d9d2');fill.intensity=.85;setSunDirection(-24,42,-14);ambientGlow.visible=false;player.position.set(0,0,18);state.yaw=0;
 party.forEach((c,i)=>{c.root.position.set([-1.2,0,1.2][i],0,18)});
 ui.chapter.textContent='THE SHATTERED SKY';ui.location.textContent='AETHERIS';ui.locationSub.textContent='THE FIRST ISLE';ui.arrival.classList.remove('hidden');ui.game?.classList.remove('chapter-complete');ui.game?.classList.add('arrival-open');ui.prompt.classList.remove('visible');
 grantXp(350);
 portalCutsceneSeen=true;queueSave();
}
function completeChapter(){
 if(state.completed||state.realm!=='sky')return;
 state.completed=true;
 ui.game?.classList.remove('arrival-open');ui.game?.classList.add('chapter-complete');
 mobileControls?.classList.remove('playing');
 ui.arrival.classList.add('hidden');
 ui.complete.classList.remove('hidden');
 ui.missionTitle.textContent='The world beyond';
 ui.missionNote.textContent='Chapter One complete. The island has only begun to stir.';
 ui.progress.style.width='100%';
 ui.prompt.classList.remove('visible');
 showToast('Chapter One complete');
 saveGame();
}
function updateSkyCompletion(){
 if(state.realm!=='sky'||state.completed||state.cinematic)return;
 if(!ui.arrival.classList.contains('hidden'))return;
 const pos=activeCharacter().root.position;
 if(Math.hypot(pos.x-4,pos.z+66)<7.6)completeChapter();
}
// Only the forest portal cinematic owns the shared cutscene clock.
function updateCinematic(dt){
 if(!state.cinematic||state.barrierCutscene)return;state.cinematicTime+=dt;const t=state.cinematicTime,duration=30;ui.cinematicFill.style.width=`${clamp(t/duration*100,0,100)}%`;
 const ci=t<7?0:t<14?1:t<21?2:3;ui.caption.textContent=cinematicCaptions[ci];document.querySelector('#scene-number').textContent=`${String(ci+1).padStart(2,'0')} — 04`;
 portalShader.uniforms.uTime.value=t;portalRig.scale.setScalar(portalBaseScale*(1+Math.sin(t*4)*.04));portalLight.intensity=9+Math.sin(t*5)*3;
 const vortexCenter=portalRig.position.clone().add(V(0,portalLift*portalBaseScale,0));
 if(t<9){camera.position.lerp(new THREE.Vector3(7.6,6.0,-59.2),1-Math.exp(-dt*2.2));camera.lookAt(vortexCenter.clone().add(V(0,-.25,0)))}
 else if(t<17){const orbit=(t-9)/8*Math.PI*1.15;camera.position.lerp(new THREE.Vector3(3+Math.sin(orbit)*9.4,6.8+Math.sin(orbit*.6)*.7,-72+Math.cos(orbit)*4.2),1-Math.exp(-dt*1.7));camera.lookAt(vortexCenter.clone().add(V(0,-.1,0)))}
 else if(t<24){camera.position.lerp(new THREE.Vector3(3,6.9,-68.2-(t-17)*.42),1-Math.exp(-dt*2.6));camera.lookAt(vortexCenter.clone().add(V(0,-.1,0)))}
 else{camera.position.lerp(new THREE.Vector3(3,7.4,-64.8+(t-24)*1.15),1-Math.exp(-dt*2));camera.lookAt(vortexCenter.clone().add(V(0,-.15,0)))}
 if(t>=duration)finishCinematic();
}
function animateCharacter(c,index,dt,elapsed){
 c.pose.attack=damp(c.pose.attack,0,10,dt);
 c.pose.spell=damp(c.pose.spell,0,8,dt);
 c.pose.impact=damp(c.pose.impact,0,12,dt);
 c.weaponKick=damp(c.weaponKick||0,0,10,dt);
 if(c.dodge>0)c.dodge=Math.max(0,c.dodge-dt);
 if(c.jump>0)c.jump=Math.max(0,c.jump-dt);
 if(c.castHop>0)c.castHop=Math.max(0,c.castHop-dt);
 const jumpBell=c.jump>0?Math.sin(clamp(c.jump/.42,0,1)*Math.PI)*.42:0;
 const castBell=c.castHop>0?Math.sin(clamp(c.castHop/.24,0,1)*Math.PI)*.2:0;
 const attack=c.pose.attack,spell=c.pose.spell,impact=c.pose.impact;
 const move=clamp(c.moveBlend||0,0,1),sprint=clamp(c.sprintBlend||0,0,1),idle=1-move;
 const phase=index*1.73,cycle=c.walk*2.2,swing=Math.sin(cycle);
 const dodgeT=c.dodge>0?clamp(c.dodge/.42,0,1):0,dodgeBell=Math.sin(dodgeT*Math.PI);
 const stride=.55+sprint*.35;
 // The barrier cutscene drives its own arm/spine poses; let it keep control while weapons still animate.
 if(!(state.cinematic&&state.barrierCutscene)){
 // Articulated legs: hip swing plus knee flexion.
 c.legs[0].rotation.x=damp(c.legs[0].rotation.x,-swing*stride*move+dodgeBell*.5,14,dt);
 c.legs[1].rotation.x=damp(c.legs[1].rotation.x,swing*stride*move+dodgeBell*.5,14,dt);
 if(c.knees){
  c.knees[0].rotation.x=damp(c.knees[0].rotation.x,-((Math.max(0,-swing)*.62+sprint*.18)*move+dodgeBell*.95),14,dt);
  c.knees[1].rotation.x=damp(c.knees[1].rotation.x,-((Math.max(0,swing)*.62+sprint*.18)*move+dodgeBell*.95),14,dt);
 }
 // Articulated arms: shoulder swing plus elbow flexion and class cast poses.
 let armL=swing*(.48+sprint*.22)*move,armR=-swing*(.48+sprint*.22)*move;
 let elbowL=.1+Math.max(0,-swing)*.32*move+sprint*.32*move+idle*.02;
 let elbowR=.1+Math.max(0,swing)*.32*move+sprint*.32*move+idle*.02;
 if(index===0){armR+=attack*1.15+spell*.25;armL+=attack*.55+spell*.15;elbowR+=attack*.12;elbowL+=attack*.5}
 else if(index===1){armR+=attack*1.15+spell*.35;armL+=attack*.95+spell*.35;elbowR+=attack*.25;elbowL+=attack*.3}
 else{armR+=attack*.55+spell*1.0;armL+=attack*.15+spell*.45;elbowR+=spell*.35;elbowL+=spell*.2}
 armL+=dodgeBell*.75;armR+=dodgeBell*.75;elbowL+=dodgeBell*.85;elbowR+=dodgeBell*.85;
 c.arms[0].rotation.x=damp(c.arms[0].rotation.x,armL,14,dt);
 c.arms[1].rotation.x=damp(c.arms[1].rotation.x,armR,14,dt);
 c.arms[0].rotation.z=damp(c.arms[0].rotation.z,-.05+Math.sin(elapsed*1.1+phase)*.012*idle+spell*.03,8,dt);
 c.arms[1].rotation.z=damp(c.arms[1].rotation.z,.05+Math.sin(elapsed*1.1+phase+1)*.012*idle-spell*.03,8,dt);
 if(c.forearms){
  c.forearms[0].rotation.x=damp(c.forearms[0].rotation.x,elbowL,12,dt);
  c.forearms[1].rotation.x=damp(c.forearms[1].rotation.x,elbowR,12,dt);
 }
 // Breathing, walk bob, sprint lean and dodge roll.
 const bob=Math.abs(Math.sin(cycle))*.04*move+Math.sin(elapsed*1.7+phase)*.008*idle+Math.sin(elapsed*3.4+phase)*.006*move;
 c.rig.position.y=damp(c.rig.position.y,c.baseRigY+bob+spell*.1+dodgeBell*.13+jumpBell+castBell,12,dt);
 c.rig.rotation.x=damp(c.rig.rotation.x,-sprint*.12*move-dodgeBell*.35+spell*.02,8,dt);
 c.rig.rotation.z=damp(c.rig.rotation.z,spell*(index%2?-.12:.12)-impact*.05+Math.sin(elapsed*.9+phase)*.01*idle,8,dt);
 // Head look, breathing and cast focus.
 c.headPivot.rotation.y=damp(c.headPivot.rotation.y,Math.sin(elapsed*.45+phase)*.16*idle+spell*(index===0?.18:index===1?-.12:.05),6,dt);
 c.headPivot.rotation.x=damp(c.headPivot.rotation.x,impact*.08-spell*.12+Math.sin(elapsed*1.2+phase)*.02*idle,8,dt);
 // Weapon-specific poses and recoil.
 if(c.weaponPivot){
  let wx=0,wz=0;
  if(index===0){wx=-attack*1.27-spell*.2;wz=-attack*.12}
  else if(index===1){wx=attack*.7+spell*.3;wz=attack*.5}
  else{wx=-attack*.3-spell*.45;wz=spell*.18}
  wx+=(c.weaponKick||0)*.3;
  c.weaponPivot.rotation.x=damp(c.weaponPivot.rotation.x,wx,16,dt);
  c.weaponPivot.rotation.z=damp(c.weaponPivot.rotation.z,wz,16,dt);
 }
 if(c.leftWeaponPivot){
  c.leftWeaponPivot.rotation.x=damp(c.leftWeaponPivot.rotation.x,attack*.65+spell*.25+(c.weaponKick||0)*.22,16,dt);
  c.leftWeaponPivot.rotation.z=damp(c.leftWeaponPivot.rotation.z,-attack*.5,16,dt);
 }
 if(c.coatTails)c.coatTails.forEach(tail=>{
  const sway=c.moveBlend||0,k=(tail.amp||.1)*4,phase=tail.phase||0;
  tail.pivot.rotation.x=tail.baseX+Math.sin(c.walk*2.2+phase)*.16*k*sway+Math.sin(elapsed*1.5+phase)*.025*k;
  tail.pivot.rotation.z=tail.baseZ+Math.cos(c.walk*2.2+phase*.8)*.10*k*sway+Math.sin(elapsed*1.2+phase)*.012;
 });
 }
 // Staff aura, shards and revolver muzzle flash.
 const fx=c.weaponFX;
 if(fx&&fx.aura){
  const pos=fx.aura.geometry.attributes.position,seeds=fx.auraSeeds;
  for(let i=0;i<pos.count;i++){const seed=seeds[i*2],speed=.6+(i%4)*.14,r=.075+(i%3)*.018;pos.setXYZ(i,Math.cos(elapsed*speed+seed)*r,Math.sin(elapsed*speed*1.3+seed)*.075+(i%5)*.008,Math.sin(elapsed*speed+seed)*r)}
  pos.needsUpdate=true;
  fx.crystal.rotation.y+=dt*(.8+spell*4);
  fx.core.rotation.y-=dt*(1.2+spell*5);
  fx.shards.forEach((s,i)=>{const a=elapsed*(.7+i*.12)+i*2.1;s.position.x=Math.cos(a)*(.1+i*.015);s.position.z=Math.sin(a)*(.1+i*.015);s.position.y=1.37+Math.sin(elapsed*1.3+i)*.05;s.rotation.y+=dt*(.8+i*.2)});
  fx.light.intensity=3.4+Math.sin(elapsed*3.1)*1.1+spell*4;
 }
 if(fx&&fx.flashTime!==undefined&&fx.flashTime>0){
  fx.flashTime=Math.max(0,fx.flashTime-dt);
  const on=fx.flashTime>0;
  fx.flash.visible=on;fx.flashCone.visible=on;
  fx.flash.material.opacity=on?clamp(fx.flashTime/.07,0,1):0;
  fx.light.intensity=on?12:0;fx.light.visible=on;
 }
}
function updatePortalAndWorld(dt,elapsed){portalShader.uniforms.uTime.value=elapsed;magicalForest?.update(dt,elapsed,menuMode?camera.position:activeCharacter().root.position,!menuMode);portalRig.rotation.y=Math.sin(elapsed*.45)*.04;portalRing.rotation.z=elapsed*.12;portalOuter.rotation.z=-elapsed*.08;portalRig.children.forEach(c=>{if(c.geometry?.type==='OctahedronGeometry')c.rotation.y+=dt*.7});waterfallShader.uniforms.uTime.value=elapsed;waterShader.uniforms.uTime.value=elapsed;streamShader.uniforms.uTime.value=elapsed;forestButterflies.forEach((b,i)=>{const w=Math.sin(elapsed*b.speed+b.phase);b.mesh.position.x=b.base.x+w*.28;b.mesh.position.y=b.base.y+Math.sin(elapsed*b.speed*1.7+b.phase)*.18;b.mesh.position.z=b.base.z+Math.cos(elapsed*b.speed*.8+b.phase)*.22;b.mesh.rotation.z=w*.18;b.mesh.children.forEach((wing,j)=>{wing.rotation.y=Math.sin(elapsed*(8+i*.07)+j*Math.PI)*.75})});
 const auraTarget=activeCharacter();
 if(auraTarget&&!state.cinematic){
  if(auraTarget.weaponPivot)auraTarget.weaponPivot.getWorldPosition(weaponAuraPos);else auraTarget.root.getWorldPosition(weaponAuraPos);
  weaponAuraPos.y+=.12;weaponAuraLight.position.lerp(weaponAuraPos,1-Math.exp(-dt*14));
  const auraClass=auraTarget.classId,wave=.84+.11*Math.sin(elapsed*6.4+auraClass*2.1)+.05*Math.sin(elapsed*14.3+auraClass);
  weaponAuraLight.color.set(auraClass===0?'#ffb45e':auraClass===1?'#a67cff':'#b06bff');
  weaponAuraLight.intensity=(auraClass===0?1.7:2.3)*wave;weaponAuraLight.distance=auraClass===0?4.6:5.4;weaponAuraLight.visible=true;
 }else weaponAuraLight.visible=false;
 const fp=forestMotePositions,s=forestMoteSeeds;for(let i=0;i<forestMoteCount;i++){const j=i*3,k=i*4;fp[j]=forestMoteBaseX[i]+Math.sin(elapsed*s[k+1]*.37+s[k])*s[k+2]*.75;fp[j+1]=forestMoteBaseY[i]+Math.sin(elapsed*s[k+1]+s[k])*s[k+2];fp[j+2]=forestMoteBaseZ[i]+Math.cos(elapsed*s[k+1]*.31+s[k])*s[k+2]*.55}forestMoteGeo.attributes.position.needsUpdate=true;
 const sp=skyMotePositions,ss=skyMoteSeeds;for(let i=0;i<skyMoteCount;i++){const j=i*3;sp[j+1]=ss[j+2]+Math.sin(elapsed*ss[j+1]+ss[j])*.55}skyMoteGeo.attributes.position.needsUpdate=true;
 staffCrystalMeshes.forEach(crystal=>{crystal.material.emissiveIntensity=1.45+Math.sin(elapsed*2.2)*.32;});
 party.forEach((c,index)=>animateCharacter(c,index,dt,elapsed));
 updateCombatEffects(dt,elapsed);
}
function startBarrierCutscene(solo=false){
  if(state.barrierSolved||state.cinematic)return;
  state.cinematic=true;state.barrierCutscene=true;state.soloBarrier=solo;state.cinematicTime=0;
  ui.cinematic.classList.remove('hidden');ui.prompt.classList.remove('visible');ui.missionTitle.textContent='The invisible boundary';
  ui.missionNote.textContent=solo?'One traveler touches the wall.':'The whole party reaches together.';ui.progress.style.width='100%';
}
function finishBarrierCutscene(){
  if(!state.barrierCutscene)return;
  // Complete the teleport and restore controls/camera from the same path, including Escape skips.
  for(const c of party) c.root.visible=true;
  if(state.soloBarrier){
    activeCharacter().root.position.set(clamp(activeCharacter().root.position.x,-28,28),0,barrierZ-4.8);
  }else{
    party.forEach((c,i)=>c.root.position.set([-1.15,0,1.15][i],0,barrierZ-4.8));
  }
  syncActiveCharacterPosition();
  party.forEach(c=>{c.root.rotation.y=0;c.rig.rotation.z=0});
  state.cinematic=false;state.barrierCutscene=false;state.cinematicTime=0;state.barrierSolved=true;state.zone='magical';
  state.nearBarrier=false;state.yaw=0;
  ui.cinematic.classList.add('hidden');ui.progress.style.width='0%';ui.prompt.classList.remove('visible');
  // Magical Forest visual restyle: deep moonlit blue shadows, cyan bioluminescence,
  // and violet atmosphere.  No terrain, collision, trigger, camera, or character values change.
  scene.fog=new THREE.FogExp2('#050d1c',.0102);scene.background=new THREE.Color('#02060e');
  hemi.color.set('#7a92d4');hemi.groundColor.set('#0f1320');hemi.intensity=.92;
  hemiFill.color.set('#796bdd');hemiFill.groundColor.set('#342451');hemiFill.intensity=.42;
  sun.color.set('#ffe1be');sun.intensity=2.2;setSunDirection(-24,46,-16);
  fill.color.set('#5690d8');fill.intensity=1.04;groundMat.color.set('#b7c8b5');
  ambientGlow.color.set('#48dfe0');ambientGlow.intensity=3.4;ambientGlow.position.set(2,3,-40);
  barrierLight.intensity=0;barrierRipple.material.opacity=0;barrierRipple.visible=false;
  const target=activeCharacter().root.position;
  camera.position.set(target.x+6.3,4.0,target.z+6.3);camera.lookAt(target.x,1.25,target.z);
  updateTags();
  grantXp(250);
  queueSave();
}
function updateBarrierCutscene(dt){
  if(!state.barrierCutscene)return;
  state.cinematicTime+=dt;const t=state.cinematicTime;
  const targets=state.soloBarrier?[activeCharacter()]:party;
  for(const c of targets){
    c.root.position.x=damp(c.root.position.x,targets.length===1?c.root.position.x:0,8,dt);
    c.root.position.z=damp(c.root.position.z,barrierZ+.8,8,dt);
    c.root.rotation.y=0;c.arms[0].rotation.x=damp(c.arms[0].rotation.x,-1.35,10,dt);c.arms[1].rotation.x=damp(c.arms[1].rotation.x,-1.35,10,dt);
  }
  barrierRipple.material.opacity=t<1?0:clamp(Math.sin(clamp((t-1)/1.1,0,1)*Math.PI)*.9,0,.9);
  barrierRipple.scale.setScalar(1+Math.sin(t*7)*.12+(t>1?(t-1)*.48:0));barrierLight.intensity=t>1?12:0;
  ui.cinematicFill.style.width=`${clamp(t/7*100,0,100)}%`;document.querySelector('#scene-number').textContent=t<2?'01 — 04':t<4?'02 — 04':t<6?'03 — 04':'04 — 04';
  ui.caption.textContent=t<1.8?'The air gathers beneath one outstretched hand…':t<3.2?'A violet-blue ripple answers the touch.':t<5.2?'The border opens. The forest twists around the travelers.':'Glowing trees lean close. Which way is home?';
  if(t<1.4){const target=targets[0].root.position;camera.position.lerp(new THREE.Vector3(target.x+5.2,3.8,barrierZ+5.8),1-Math.exp(-dt*2));camera.lookAt(target.x,1.4,barrierZ)}
  else if(t<3){camera.position.lerp(new THREE.Vector3(0,3.2,barrierZ+6.8),1-Math.exp(-dt*3));camera.lookAt(0,1.4,barrierZ)}
  else if(t<4.2){for(const c of targets)c.root.visible=false;const teleX=targets.length===1?activeCharacter().root.position.x:0;party.forEach((c,i)=>{if(!state.soloBarrier)c.root.position.set([-1.15,0,1.15][i],0,barrierZ-4.8);else if(c===activeCharacter())c.root.position.set(teleX,0,barrierZ-4.8)});barrierRipple.visible=false;const center=state.soloBarrier?activeCharacter().root.position:new THREE.Vector3(0,0,barrierZ-4.8);camera.position.lerp(new THREE.Vector3(center.x+6.5,4.2,center.z+7),1-Math.exp(-dt*3));camera.lookAt(center)}
  else if(t<6){for(const c of targets)c.root.visible=true;const center=targets.length===1?targets[0].root.position:new THREE.Vector3(0,0,barrierZ-4.8);for(const c of targets){c.root.rotation.y=t<5.15?-.8:.95;c.rig.rotation.z=Math.sin(t*2)*.12}camera.position.lerp(new THREE.Vector3(center.x+Math.sin((t-4.2)*1.7)*5.8,4.2,center.z+7),1-Math.exp(-dt*1.8));camera.lookAt(center.x,1.25,center.z)}
  else if(t>=7)finishBarrierCutscene();
}
function updateBarrierPrompt(){
  if(state.realm!=='forest'||state.cinematic||state.barrierSolved)return;
  const pos=activeCharacter().root.position;
  state.nearBarrier=Math.abs(pos.z-barrierZ)<3.6&&Math.abs(pos.x)<7;
  state.nearPortal=false;
  if(state.nearBarrier){ui.prompt.classList.add('visible');ui.progress.style.width=`${clamp(1-Math.abs(pos.z-barrierZ)/3.6,.04,1)*100}%`}
  else ui.prompt.classList.remove('visible');
}
function updatePortalPrompt(){if(state.realm!=='forest'||state.cinematic||state.nearBarrier)return;const pos=activeCharacter().root.position,dx=pos.x-portalRig.position.x,dz=pos.z-portalRig.position.z;state.nearPortal=Math.hypot(dx,dz)<5.2;ui.prompt.classList.toggle('visible',state.nearPortal);if(state.nearPortal)ui.progress.style.width=`${clamp(1-Math.hypot(dx,dz)/22,.04,1)*100}%`}
function updateTags(){party.forEach(c=>{const p=c.root.position.clone();p.y+=2.45;p.project(camera);const visible=p.z>-1&&p.z<1;c.tag.style.transform=`translate(-50%, -50%) translate(${(p.x*.5+.5)*innerWidth}px, ${(-p.y*.5+.5)*innerHeight}px)`;c.tag.style.opacity=visible&&state.realm==='forest'&&!state.cinematic?'.82':'0'})}
forest.visible=true;skyWorld.visible=false;scene.fog=new THREE.FogExp2('#081221',.0092);scene.background=new THREE.Color('#03070f');hemi.color.set('#7e95d2');hemi.groundColor.set('#111522');hemi.intensity=.92;hemiFill.color.set('#6b83e8');hemiFill.groundColor.set('#2c2048');hemiFill.intensity=.38;sun.color.set('#ffe5c6');sun.intensity=2.15;setSunDirection(-28,46,8);fill.color.set('#5b93d8');fill.intensity=1.0;groundMat.color.set('#b9c9b4');ambientGlow.color.set('#4adbd0');ambientGlow.intensity=3.2;ambientGlow.visible=true;ambientGlow.position.set(2,3,-32);ui.prompt.classList.remove('visible');
function resizeViewport(){
 const width=Math.max(1,window.innerWidth||document.documentElement.clientWidth);
 const height=Math.max(1,window.innerHeight||document.documentElement.clientHeight);
 const dpr=Math.min(window.devicePixelRatio||1,pixelRatioCap(),MAX_PIXEL_RATIO);
 renderer.setPixelRatio(dpr);
 renderer.setSize(width,height,false);
 camera.aspect=width/height;
 const landscape=width>=height;
 camera.fov=landscape?THREE.MathUtils.clamp(54-(camera.aspect-1.0)*3.5,50,54):54;
 camera.updateProjectionMatrix();
 document.documentElement.style.setProperty('--viewport-width',`${width}px`);
 document.documentElement.style.setProperty('--viewport-height',`${height}px`);
 // Bloom runs at a fraction of the main resolution; its soft mips hide the
 // scale difference while saving a large amount of fill-rate on mobile.
 const bloomScale=gameSettings.quality==='low'?.5:gameSettings.quality==='balanced'?.62:.75;
 bloomComposer.setPixelRatio(dpr*bloomScale);
 finalComposer.setPixelRatio(dpr);
 bloomComposer.setSize(width,height);
 finalComposer.setSize(width,height);
}
resizeViewport();
window.addEventListener('resize',resizeViewport);
window.addEventListener('orientationchange',()=>requestAnimationFrame(resizeViewport));
if(window.visualViewport)window.visualViewport.addEventListener('resize',resizeViewport);

// Layered atmosphere: the scene's FogExp2 handles per-material depth haze,
// while this pass layers cool near mist, a drifting mid veil and deep far haze.
const atmosphereThemes={
 menu:{near:new THREE.Color('#1b4552'),far:new THREE.Color('#09162a'),mist:.11,haze:.26},
 forest:{near:new THREE.Color('#18344e'),far:new THREE.Color('#0b1a34'),mist:.12,haze:.28},
 magical:{near:new THREE.Color('#172552'),far:new THREE.Color('#0a102b'),mist:.12,haze:.30},
 sky:{near:new THREE.Color('#78a6c2'),far:new THREE.Color('#a9cfdd'),mist:.045,haze:.18}
};
const atmosphereCurrent={near:atmosphereThemes.menu.near.clone(),far:atmosphereThemes.menu.far.clone()};
let atmosphereReady=false;
function updateAtmosphere(elapsed,dt){
 const sky=!menuMode&&state.realm==='sky';
 const theme=menuMode?atmosphereThemes.menu:sky?atmosphereThemes.sky:state.barrierSolved?atmosphereThemes.magical:atmosphereThemes.forest;
 if(!atmosphereReady){atmosphereCurrent.near.copy(theme.near);atmosphereCurrent.far.copy(theme.far);atmosphereReady=true}
 else{const k=1-Math.exp(-Math.max(0,dt)*3.2);atmosphereCurrent.near.lerp(theme.near,k);atmosphereCurrent.far.lerp(theme.far,k)}
 const density=scene.fog&&Number.isFinite(scene.fog.density)?scene.fog.density:.009;
 const u=atmospherePass.uniforms;
 u.uNear.value=camera.near;u.uFar.value=camera.far;u.uTime.value=elapsed;
 u.uNearColor.value.copy(atmosphereCurrent.near);u.uFarColor.value.copy(atmosphereCurrent.far);
 u.uNearDensity.value=density*1.18;u.uFarDensity.value=density*.62;
 u.uMistAmount.value=theme.mist;u.uHazeAmount.value=theme.haze;
}
function updateActionHud(dt=0){
 const now=performance.now(),active=activeCharacter(),klass=classData[active.classId];
 const level=levelOf(active);
 const maxHealth=maxHealthFor(active);
 const maxEnergy=maxEnergyFor(active);
 active.skillDamage=skillDamageFor(active);
 combatState.health=Math.min(combatState.health,maxHealth);
 if(state.started&&!state.paused&&!state.cinematic)combatState.mana=Math.min(maxEnergy,combatState.mana+(dt||0)*4.5);

 ui.combatHud?.classList.toggle('hidden',!state.started);
 ui.combatHud?.style.setProperty('--class-color',klass.color);
 if(ui.weaponName)ui.weaponName.textContent=active.classId===0?'REVOLVER':active.classId===1?'DUAL DAGGERS':'WOODEN STAFF';
 if(ui.weaponDetail)ui.weaponDetail.textContent=active.classId===0?`${combatState.ammo} / ${combatState.reserve}`:active.classId===1?'MELEE':'ARCANE';
 if(ui.classEmblem)ui.classEmblem.textContent=`${klass.emblem} ${klass.name}`;
 if(ui.topClassIcon)ui.topClassIcon.textContent=klass.emblem;
 if(ui.topClassName)ui.topClassName.textContent=klass.name;
 if(ui.topLevelValue)ui.topLevelValue.textContent=level;
 if(ui.classBadge){ui.classBadge.style.setProperty('--class-color',klass.color);ui.classBadge.classList.toggle('hidden',!state.started)}
 if(ui.levelValue)ui.levelValue.textContent=level;
 if(ui.skillLevel)ui.skillLevel.textContent=`LV ${level}`;
 if(ui.xpValue)ui.xpValue.textContent=level>=active.levelCap?'MAX':`${Math.floor(active.xp||0)}/${xpForNextLevel(level)}`;
 if(ui.xpFill)ui.xpFill.style.width=`${level>=active.levelCap?100:clamp((active.xp||0)/xpForNextLevel(level)*100,0,100)}%`;
 if(ui.healthValue)ui.healthValue.textContent=Math.ceil(combatState.health);
 if(ui.healthFill)ui.healthFill.style.width=`${clamp(combatState.health/maxHealth*100,0,100)}%`;
 if(ui.manaValue)ui.manaValue.textContent=Math.ceil(combatState.mana);
 if(ui.manaFill)ui.manaFill.style.width=`${clamp(combatState.mana/maxEnergy*100,0,100)}%`;
 if(ui.potionCount)ui.potionCount.textContent=`POTIONS ${combatState.potions}`;
 ui.combatHud?.classList.toggle('blocking',combatState.blockHeld);

 for(const slot of [1,2,3]){
  const index=slot-1,remaining=Math.max(0,(abilities[slot].cooldownUntil-now)/1000),total=klass.cooldowns[index];
  const name=document.querySelector(`#skill-name-${slot}`);if(name)name.textContent=klass.skills[index];
  const item=document.querySelector(`#spell-overlay [data-spell-button="${index}"]`);
  if(!item)continue;
  const glyph=item.querySelector('.skill-glyph');if(glyph)glyph.textContent=klass.icons[index];
  const small=item.querySelector('[data-cooldown]');if(small)small.textContent=remaining>0?Math.ceil(remaining):'';
  item.classList.toggle('cooling-down',remaining>0);
  item.classList.toggle('unavailable',combatState.mana<klass.costs[index]);
  item.dataset.remaining=remaining>0?Math.ceil(remaining):'';
  item.style.setProperty('--cooldown',`${remaining>0?clamp(remaining/total*100,0,100):0}%`);
  item.setAttribute('aria-label',`${klass.skills[index]} (${slot}) · ${Math.round(skillDamageFor(active))} damage${remaining>0?` · cooldown ${Math.ceil(remaining)}s`:''}`);
  item.title=`${klass.skills[index]} · key ${slot===1?'Q':slot===2?'G':'V'} · ${Math.round(skillDamageFor(active))} dmg · cost ${klass.costs[index]} · cd ${total}s`;
 }

 for(const slot of [1,2,3]){
  const button=document.querySelector(`[data-touch="ability${slot}"]`),cooldown=button?.querySelector('[data-cooldown]'),ability=abilities[slot],skillIndex=slot-1,remaining=Math.max(0,(ability.cooldownUntil-now)/1000);
  if(button){button.classList.toggle('disabled',remaining>0);button.setAttribute('aria-label',klass.skills[skillIndex]);const label=button.querySelector('small');if(label)label.textContent=klass.skills[skillIndex];const short=button.querySelector('span');if(short)short.textContent=klass.skills[skillIndex].toUpperCase().split(' ')[0]}
  if(cooldown)cooldown.textContent=remaining>0?Math.ceil(remaining):'';
 }
 const interact=document.querySelector('[data-touch="interact"]');if(interact)interact.classList.toggle('visible',(state.nearPortal||state.nearBarrier)&&!state.cinematic&&state.realm==='forest');
}
function animate(){
 requestAnimationFrame(animate);
 const rawDt=Math.min(clock.getDelta(),.05),elapsed=clock.elapsedTime;
 if(menuMode){
  updateGamepad(rawDt);
  updateMenuScene(rawDt,elapsed);
  updatePortalAndWorld(rawDt,elapsed);
  camera.position.copy(menuCameraPos);
  camera.lookAt(menuLookTarget());
 }else{
 if(combatState.hitStop>0)combatState.hitStop=Math.max(0,combatState.hitStop-rawDt);
 const dt=combatState.hitStop>0?0:rawDt;
 combatState.shakeTime=Math.max(0,(combatState.shakeTime||0)-rawDt);
 combatState.shakeStrength=(combatState.shakeStrength||0)*Math.exp(-rawDt*5);
 updateMovement(dt);
 if(!state.paused){
  updateCamera(rawDt);
  updateCinematic(dt);
  updateBarrierCutscene(dt);
  updatePortalAndWorld(dt,elapsed);
  updateSkyCompletion();
  daylightWildlife.forEach((w,i)=>{const wave=elapsed*w.speed+w.phase;if(w.type==='deer'||w.type==='rabbit'){w.mesh.position.x=damp(w.mesh.position.x,w.base.x+Math.sin(wave)*w.range,2,dt);w.mesh.position.z=damp(w.mesh.position.z,w.base.z+Math.cos(wave*.7)*w.range*.45,2,dt);w.mesh.rotation.y=Math.atan2(Math.cos(wave)*w.range,-Math.sin(wave*.7)*w.range*.45)}else{w.mesh.position.x=w.base.x+Math.sin(wave)*w.range;w.mesh.position.y=w.base.y+Math.sin(wave*1.7)*.45;w.mesh.position.z=w.base.z+Math.cos(wave*.8)*w.range*.7;w.mesh.rotation.y=-wave;if(w.mesh.children[1])w.mesh.children[1].rotation.z=Math.PI/2+Math.sin(elapsed*8+i)*.55;if(w.mesh.children[2])w.mesh.children[2].rotation.z=Math.PI/2-Math.sin(elapsed*8+i)*.55}});
  pondWildlife.forEach((w,i)=>{const wave=elapsed*w.speed+w.phase;w.mesh.position.y=w.base.y+(w.type==='frog'?Math.max(0,Math.sin(wave*2))*.04:Math.sin(wave)*.012);if(w.type==='frog'){w.mesh.position.x=w.base.x+Math.sin(wave*.7)*w.range;w.mesh.position.z=w.base.z+Math.cos(wave*.5)*w.range;w.mesh.rotation.y=Math.sin(wave)*.5}});
  reptileWildlife.forEach((w,i)=>{const wave=elapsed*w.speed+w.phase;w.mesh.position.x=w.base.x+Math.sin(wave)*w.range;w.mesh.position.z=w.base.z+Math.cos(wave*.65)*w.range*.35;w.mesh.rotation.y=-wave*.45;if(w.type==='snake')w.mesh.children.forEach((seg,j)=>{seg.position.z=Math.sin(wave*2+j*.9)*.08})});
  pondFlies.forEach((f,i)=>{const wave=elapsed*f.speed+f.phase;f.mesh.position.x=f.base.x+Math.sin(wave)*.38;f.mesh.position.y=f.base.y+Math.sin(wave*1.7+i)*.18;f.mesh.position.z=f.base.z+Math.cos(wave*.8)*.28});
  updateBarrierPrompt();
  updatePortalPrompt();
  updateTags();
  updateActionHud(dt);
  if(state.started&&!state.cinematic&&performance.now()-lastAutoSaveAt>2200){lastAutoSaveAt=performance.now();saveGame()}
 }
 if(state.started&&performance.now()-state.lastToast>4200)ui.toast.classList.remove('visible');
 }
 // Keep the menu roster animating and lit while gameplay updates stay paused.

 updateShadowFocus();
 updateAtmosphere(elapsed,rawDt);
 const originalMaterials=new Map();
 scene.traverse(object=>{
  if(!object.isMesh||!object.material)return;
  const materials=Array.isArray(object.material)?object.material:[object.material];
  if(materials.every(material=>!emissiveMask.has(material))){
   originalMaterials.set(object,object.material);
   object.material=darkMaterial;
  }
 });
 // Keep bright skies/fog out of the bloom source so only emissive elements glow.
 const previousBackground=scene.background,previousFog=scene.fog;
 scene.background=bloomBackground;scene.fog=bloomFog;
 bloomComposer.render();
 scene.background=previousBackground;scene.fog=previousFog;
 originalMaterials.forEach((material,object)=>{object.material=material});

 finalComposer.render();
}
camera.position.copy(menuCameraPos);camera.lookAt(menuLookTarget());
enterMenuPresentation();
syncSettingsUI();
applyGraphicsQuality();
refreshContinueJourney();
syncSoundButton();
window.__rigTest={party,camera,state,scene,renderer,saveGame,continueJourney,beginJourney,forest,menuCameraPos,menuCameraLook,menuRosterPositions,menuRosterRotations};
animate();
