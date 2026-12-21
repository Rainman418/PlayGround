import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';
import { EffectComposer } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/postprocessing/OutputPass.js';

const canvas = document.querySelector('#world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
const isMobileQuality=matchMedia('(max-width: 700px), (pointer: coarse)').matches;
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, .1, 260);

const bloomComposer = new EffectComposer(renderer);
bloomComposer.renderToScreen = false;
bloomComposer.addPass(new RenderPass(scene,camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth,window.innerHeight),
  .45,
  .32,
  .85
);
bloomComposer.addPass(bloomPass);

const finalComposer = new EffectComposer(renderer);
finalComposer.addPass(new RenderPass(scene,camera));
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
const emissiveMask=new Set();
const clock = new THREE.Clock();
const V = (x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const damp=(a,b,k,dt)=>THREE.MathUtils.damp(a,b,k,dt);
const random=(seed)=>{let t=seed>>>0;return()=>{t+=0x6D2B79F5;let x=t;x=Math.imul(x^x>>>15,x|1);x^=x+Math.imul(x^x>>>7,x|61);return((x^x>>>14)>>>0)/4294967296}};
const rand=random(72191);
const mat=(color,roughness=.85,metalness=0,extra={})=>{
  const material=new THREE.MeshStandardMaterial({color,roughness,metalness,...extra});
  if(material.emissiveIntensity>=.65&&material.emissive.getHex()!==0)emissiveMask.add(material);
  return material;
};
const materials={
  bark:mat('#392b24',.82), barkLight:mat('#554034',.78), barkDeep:mat('#251d18',.88), leaf:mat('#203b2e',.72), leaf2:mat('#2a4934',.68), leaf3:mat('#3c5940',.66), moss:mat('#4b6647',.9), mossGlow:mat('#58c58b',.62,0,{emissive:'#35a873',emissiveIntensity:.72}), cyanGlow:mat('#77e8df',.42,0,{emissive:'#55bfc8',emissiveIntensity:1.55}), stone:mat('#485148',.92), stone2:mat('#5f695b',.88), crystal:mat('#66efc9',.22,.12,{emissive:'#26bd96',emissiveIntensity:1.55}), lilac:mat('#a18aff',.24,.08,{emissive:'#6951ea',emissiveIntensity:1.55}), gold:mat('#e4cc8b',.25,.25,{emissive:'#9d7130',emissiveIntensity:.3}),
  swordSteel:mat('#c5d0d5',.25,.85), gunmetal:mat('#343b45',.42,.75), staffWood:mat('#8a5831',.45,.05), staffCrystal:mat('#8cecff',.2,.12,{transparent:true,opacity:.76,emissive:'#41cfff',emissiveIntensity:1.8})
};
// Canvas-generated maps keep the scene self-contained while adding close-up surface detail.
function makeStoneMaps(seed){
  const size=256,albedo=document.createElement('canvas'),roughness=document.createElement('canvas'),bump=document.createElement('canvas');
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
  const texture=(canvas,colorSpace)=>{const t=new THREE.CanvasTexture(canvas);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(2.4,2.4);t.colorSpace=colorSpace;return t};
  return {map:texture(albedo,THREE.SRGBColorSpace),roughnessMap:texture(roughness,THREE.NoColorSpace),bumpMap:texture(bump,THREE.NoColorSpace)};
}
function weatherStone(material,seed,bumpScale=.075){Object.assign(material,makeStoneMaps(seed));material.color.set('#ffffff');material.bumpScale=bumpScale;material.needsUpdate=true;}
weatherStone(materials.stone,21,.065);weatherStone(materials.stone2,47,.055);
const forest = new THREE.Group(), skyWorld = new THREE.Group();
scene.add(forest,skyWorld);
const hemi=new THREE.HemisphereLight('#a9b5ed','#17152f',1.25);scene.add(hemi);
const sun=new THREE.DirectionalLight('#ffe3b2',3.3);sun.position.set(-28,48,9);sun.target.position.set(0,0,-9);sun.castShadow=true;sun.shadow.mapSize.set(isMobileQuality?1024:2048,isMobileQuality?1024:2048);sun.shadow.camera.left=-42;sun.shadow.camera.right=42;sun.shadow.camera.top=42;sun.shadow.camera.bottom=-42;sun.shadow.camera.near=.5;sun.shadow.camera.far=125;sun.shadow.bias=-.00015;sun.shadow.normalBias=.025;scene.add(sun,sun.target);
const fill=new THREE.DirectionalLight('#a3d8c0',.72);fill.position.set(20,14,-30);scene.add(fill);
const ambientGlow=new THREE.PointLight('#72d9af',2.2,18,2);scene.add(ambientGlow);
const groundMat=mat('#334338');
const forestGround=new THREE.Mesh(new THREE.PlaneGeometry(200,200),groundMat);forestGround.rotation.x=-Math.PI/2;forestGround.position.y=-.12;forestGround.receiveShadow=true;forest.add(forestGround);
const makeMesh=(geo,material,parent=forest)=>{const m=new THREE.Mesh(geo,material);parent.add(m);return m};
const setShadow=(o,receive=true)=>{o.castShadow=true;o.receiveShadow=receive;return o};

// A long, winding dirt trail winds through the forest clearing toward the ancient threshold.
const pathPoints=[V(0,-.045,54),V(-3,-.04,38),V(-1,-.04,24),V(-5,-.04,12),V(1,-.04,3),V(5,-.04,-8),V(1,-.04,-19),V(0,-.04,-29),V(-2,-.04,-43),V(0,-.04,-58),V(3,-.04,-72)];
const pathCurve=new THREE.CatmullRomCurve3(pathPoints);
const pathGeo=new THREE.TubeGeometry(pathCurve,150,2.85,10,false);
const path=makeMesh(pathGeo,mat('#756a50',1));path.position.y=.018;path.scale.y=.038;path.receiveShadow=true;
// Gravel, pebbles, rough soil and moss lie along the trail rather than in the camera/world story path.
for(let i=0;i<230;i++){
  const t=rand(),p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.tangentX===undefined?tangent.x:tangent.x).normalize();
  const side=(rand()-.5)*5.2;p.addScaledVector(n,side);const r=.035+rand()*.11;
  const pebble=makeMesh(new THREE.DodecahedronGeometry(r,0),i%5===0?materials.moss:i%3===0?materials.stone2:materials.stone);pebble.position.set(p.x,r*.45,p.z);pebble.scale.set(.8+rand()*.9,.45+rand()*.45,.7+rand()*.8);pebble.rotation.set(rand()*Math.PI,rand()*Math.PI,rand()*Math.PI);setShadow(pebble,false);
}
for(let i=0;i<28;i++){
  const t=rand(),p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.x).normalize();p.addScaledVector(n,(i%2?1:-1)*(3.55+rand()*1.15));
  const patch=makeMesh(new THREE.CircleGeometry(.25+rand()*1.1,10),i%3?materials.moss:mat('#5b5541',1));patch.position.set(p.x,.006,p.z);patch.rotation.x=-Math.PI/2;patch.rotation.z=rand()*Math.PI;
}
const pathEdgeMat=mat('#506045');
for(const side of [-1,1]){
  const points=[];for(let i=0;i<110;i++){const p=pathCurve.getPoint(i/109);const tangent=pathCurve.getTangent(i/109);const n=V(-tangent.z,0,tangent.x).normalize();points.push(p.addScaledVector(n,side*(3.05+Math.sin(i*.7)*.22)).add(V(0,.012,0)))}
  const g=new THREE.BufferGeometry().setFromPoints(points);const l=new THREE.Line(g,new THREE.LineBasicMaterial({color:'#53634b',transparent:true,opacity:.72}));forest.add(l);
}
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
// Ancient, gnarled trunks and twisting buttress roots form a dense canopy while preserving the central trail sightline.
const trunkGeo=new THREE.CylinderGeometry(.28,.62,1,12,7,false);
const crownGeo=new THREE.IcosahedronGeometry(1,2);
for(let i=0;i<155;i++){
  let angle, radius, x, z, attempt=0;
  do{angle=rand()*Math.PI*2;radius=7+rand()*26;x=Math.cos(angle)*radius;z=Math.sin(angle)*radius;attempt++}while(pathDistance(x,z)<7.2&&attempt<60);
  if(pathDistance(x,z)<7.2)continue;
  const h=10+rand()*12, trunk=makeMesh(trunkGeo,i%4===0?materials.barkLight:i%7===0?materials.barkDeep:materials.bark);
  trunk.position.set(x,h/2-.1,z);trunk.scale.set(.72+rand()*.9,h,.72+rand()*.9);trunk.rotation.z=(rand()-.5)*.11;setShadow(trunk);

  for(let rib=0;rib<7;rib++){
    const a=rib/7*Math.PI*2, ribMesh=makeMesh(new THREE.CapsuleGeometry(.055,h*.72,3,5),rib%3?materials.barkLight:materials.barkDeep);
    ribMesh.position.set(x+Math.cos(a)*(.72+rand()*.12),h*.52,z+Math.sin(a)*(.72+rand()*.12));ribMesh.scale.set(.7,1,.55);ribMesh.rotation.z=Math.cos(a)*(rand()-.5)*.10;ribMesh.rotation.x=Math.sin(a)*(rand()-.5)*.10;setShadow(ribMesh,false);
  }

  for(let rootIndex=0;rootIndex<5;rootIndex++){
    const a=rootIndex/5*Math.PI*2+(rand()-.5)*.28, length=1.8+rand()*2.8;
    const rx=x+Math.cos(a)*(.9+length*.42),rz=z+Math.sin(a)*(.9+length*.42);
    if(pathDistance(rx,rz)<5.4)continue;
    const root=makeMesh(new THREE.CapsuleGeometry(.11+rand()*.09,length,4,7),rootIndex%4===0?materials.moss:materials.bark);
    root.position.set(rx,.22,rz);root.rotation.z=Math.cos(a)*1.04+(rand()-.5)*.12;root.rotation.x=-Math.sin(a)*1.04+(rand()-.5)*.12;setShadow(root,false);
  }

  if(i%3===0){
    for(let mossIndex=0;mossIndex<3;mossIndex++){
      const a=mossIndex/3*Math.PI*2+.4, mossPatch=makeMesh(new THREE.SphereGeometry(.28+rand()*.32,7,5),mossIndex%2?materials.mossGlow:materials.moss);
      mossPatch.position.set(x+Math.cos(a)*.76,1.7+rand()*h*.38,z+Math.sin(a)*.76);mossPatch.scale.set(1.5,.35+rand()*.25,.7);setShadow(mossPatch,false);
    }
  }

  const crownMat=[materials.leaf,materials.leaf2,materials.leaf3][Math.floor(rand()*3)];
  for(let j=0;j<2+Math.floor(rand()*2);j++){
    const crown=makeMesh(crownGeo,crownMat);const s=2.2+rand()*2.7;
    crown.position.set(x+(rand()-.5)*3,h*.69+j*1.35+(rand()-.5),z+(rand()-.5)*3);crown.scale.set(s*1.25,s*.73,s);crown.rotation.set(rand()*.18,rand()*Math.PI*2,rand()*.12);setShadow(crown,false);
  }
}
// Clear, gently flowing forest streams cross beneath simple wooden plank bridges.
const streamCurve1=new THREE.CatmullRomCurve3([V(-14,-.04,48),V(-12,-.04,30),V(-9,-.04,10),V(-7,-.04,-12),V(-10,-.04,-34),V(-8,-.04,-68)]);
const streamCurve2=new THREE.CatmullRomCurve3([V(12,-.04,-72),V(16,-.04,-50),V(10,-.04,-28),V(13,-.04,-8),V(18,-.04,14),V(15,-.04,44)]);
const streamShader=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{uTime:{value:0}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; varying vec2 vUv; void main(){float ripple=sin(vUv.x*38.0+uTime*2.2)*sin(vUv.y*25.0-uTime*1.7);float edge=smoothstep(0.0,.13,vUv.x)*(1.0-smoothstep(.87,1.0,vUv.x));float glint=pow(max(0.0,ripple*.5+.5),7.0);vec3 c=mix(vec3(.10,.38,.42),vec3(.48,.82,.78),glint*.7);gl_FragColor=vec4(c,edge*(.62+.22*glint));}`});
for(const curve of [streamCurve1,streamCurve2]){
  const frames=curve.computeFrenetFrames(90,false);const positions=[],uvs=[],indices=[];
  for(let i=0;i<=90;i++){
    const p=curve.getPoint(i/90),n=frames.normals[i].clone().multiplyScalar(1.18).setY(0);
    positions.push(p.x+n.x,.012,p.z+n.z,p.x-n.x,.012,p.z-n.z);uvs.push(i/90,0,i/90,1);
  }
  for(let i=0;i<90;i++){const b=i*2;indices.push(b,b+2,b+1,b+1,b+2,b+3)}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geo.setIndex(indices);geo.computeVertexNormals();const stream=makeMesh(geo,streamShader);stream.receiveShadow=true;
}
for(const crossing of [{t:.33,curve:streamCurve1},{t:.65,curve:streamCurve2}]){
  const p=crossing.curve.getPoint(crossing.t),tangent=crossing.curve.getTangent(crossing.t),angle=Math.atan2(tangent.x,tangent.z);
  const bridge=new THREE.Group();bridge.position.set(p.x,.12,p.z);bridge.rotation.y=angle;forest.add(bridge);
  for(let i=-2;i<=2;i++){const plank=makeMesh(new THREE.BoxGeometry(.82,.10,2.15),materials.barkLight,bridge);plank.position.set(i*.78,.02,0);plank.rotation.y=(rand()-.5)*.04;setShadow(plank);}
}
// Dense fern clusters and broad bushes frame only the two outer edges of the winding trail.
for(let i=0;i<190;i++){
 const t=rand(),p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.x).normalize();
 const side=i%2?-1:1,offset=3.55+rand()*3.15;
 p.addScaledVector(n,side*offset);
 const x=p.x,z=p.z;
 if(pathDistance(x,z)<3.25)continue;
 const group=new THREE.Group();group.position.set(x,0,z);forest.add(group);
 const count=5+Math.floor(rand()*5);
 for(let j=0;j<count;j++){const leaf=makeMesh(new THREE.ConeGeometry(.16+rand()*.13,1+rand()*.65,5),j%3===0?materials.moss:j%3===1?materials.leaf:materials.leaf3,group);leaf.position.set((rand()-.5)*.65,.3+rand()*.25,(rand()-.5)*.65);leaf.rotation.z=(rand()-.5)*1.45;leaf.rotation.x=(rand()-.5)*1.45;leaf.castShadow=true;}
}
// Trail-edge mushrooms glow softly without spilling onto the playable dirt path.
for(let i=0;i<26;i++){
 const t=rand(),p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.x).normalize();
 p.addScaledVector(n,(i%2?1:-1)*(3.25+rand()*1.15));
 const group=new THREE.Group();group.position.set(p.x,0,p.z);forest.add(group);
 const capMat=i%4===0?materials.cyanGlow:mat('#e3a85f',.46,0,{emissive:'#b66a45',emissiveIntensity:.38});
 const stem=makeMesh(new THREE.CylinderGeometry(.055,.09,.28+rand()*.16,7),mat('#d4c8a4',.8),group);stem.position.y=.14;
 const cap=makeMesh(new THREE.SphereGeometry(.18+rand()*.09,9,6,0,Math.PI*2,0,Math.PI*.58),capMat,group);cap.position.y=.34;cap.scale.y=.48;setShadow(cap,false);
}
// Small clustered wildflowers add color and help break up the mossy forest floor.
for(let i=0;i<72;i++){
 const t=rand(),p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.x).normalize();
 p.addScaledVector(n,(i%2?1:-1)*(3.7+rand()*4));
 const flower=new THREE.Group();flower.position.set(p.x,.02,p.z);forest.add(flower);
 const petalMat=mat(['#d9a0c6','#d8cf83','#b9a1df','#b7d8a0'][i%4],.58,0,{emissive:['#8e4f78','#77703c','#66568a','#587951'][i%4],emissiveIntensity:.12});
 for(let j=0;j<4;j++){const stem=makeMesh(new THREE.CylinderGeometry(.018,.025,.18+rand()*.22,5),mat('#6f8356',.9),flower);const a=j/4*Math.PI*2;stem.position.set(Math.cos(a)*.09,.12,Math.sin(a)*.09);stem.rotation.z=Math.cos(a)*.25;stem.rotation.x=-Math.sin(a)*.25;const petal=makeMesh(new THREE.SphereGeometry(.055,6,5),petalMat,flower);petal.position.set(Math.cos(a)*.12,.25+rand()*.12,Math.sin(a)*.12);petal.scale.set(1,.38,1)}
}
// Warm sunshafts as translucent tapered volumes, angled down through the canopy.
for(let i=0;i<11;i++){
 const beam=new THREE.Mesh(new THREE.CylinderGeometry(1.1,4.7,22,12,1,true),new THREE.MeshBasicMaterial({color:i%2?'#c5edb2':'#f1dca3',transparent:true,opacity:.045,depthWrite:false,side:THREE.DoubleSide}));
 beam.position.set(-22+i*4.4,11,-16+(i%3)*13);beam.rotation.z=(rand()-.5)*.38;beam.rotation.x=(rand()-.5)*.24;forest.add(beam);
}

// Three handcrafted adventurers. Clothing, packs, hats and effects are visual-only; all rig motion stays unchanged.
function makeCharacter(name,coat,hair,accent){
 const root=new THREE.Group(), rig=new THREE.Group();root.add(rig);
 const skin=mat('#d6a77e'), hairMat=mat(hair,.92), eyeMat=new THREE.MeshBasicMaterial({color:'#211e18'});
 const arms=[],legs=[];
 const jackson=name==='JACKSON', james=name==='JAMES', sarah=name==='SARAH';
 const jacketMat=mat(jackson?'#596d43':james?'#30343a': '#742f2f',.82);
 const pantsMat=mat(jackson?'#252c28':james?'#17191c':'#28252a',.88);
 const leatherMat=mat(jackson?'#70452b':james?'#30302d':'#66402a',.68);
 const darkLeather=mat('#2d2924',.74);
 const bootMat=mat(jackson?'#513421':james?'#272421':'#573927',.82);

 const torso=makeMesh(new THREE.CapsuleGeometry(james?.38:.34,james?.62:.72,5,8),jacketMat,rig);torso.position.y=1.13;torso.scale.set(james?1.08:1,.96,1);setShadow(torso);
 // Weathered tunic panels and visible leather straps.
 for(const side of [-1,1]){
  const panel=makeMesh(new THREE.BoxGeometry(.025,.58,.018),leatherMat,rig);panel.position.set(side*.24,1.13,-.31);panel.rotation.z=side*.07;setShadow(panel,false);
 }
 const belt=makeMesh(new THREE.TorusGeometry(.355,.025,5,16,Math.PI),darkLeather,rig);belt.position.set(0,.79,-.02);belt.rotation.x=Math.PI/2;belt.rotation.z=Math.PI;setShadow(belt,false);

 const head=new THREE.Group();head.position.y=1.92;rig.add(head);
 const face=makeMesh(new THREE.SphereGeometry(.255,12,10),skin,head);face.scale.set(.85,1.04,.83);face.position.z=-.025;setShadow(face);
 for(const x of [-.085,.085]){const eye=makeMesh(new THREE.SphereGeometry(.022,6,6),eyeMat,head);eye.position.set(x,.015,-.235)}
 const hairCap=makeMesh(new THREE.SphereGeometry(.27,12,8,0,Math.PI*2,0,Math.PI*.56),hairMat,head);hairCap.position.y=.065;hairCap.scale.set(1,1,.95);setShadow(hairCap,false);

 if(sarah){
  for(const side of [-1,1]){const lock=makeMesh(new THREE.CapsuleGeometry(.045,.38,3,6),hairMat,head);lock.position.set(side*.19,-.14,-.08);lock.rotation.z=side*.22;lock.rotation.x=.12;setShadow(lock,false)}
 }
 if(james){
  const hood=makeMesh(new THREE.SphereGeometry(.34,12,9,0,Math.PI*2,0,Math.PI*.82),jacketMat,rig);hood.position.set(0,1.86,-.02);hood.scale.set(1.05,1.15,.95);setShadow(hood,false);
  const hoodOpening=makeMesh(new THREE.CircleGeometry(.205,12),mat('#17191c',.9),rig);hoodOpening.position.set(0,1.90,-.275);hoodOpening.rotation.x=0;
 }
 if(jackson){
  const hatBrim=makeMesh(new THREE.CylinderGeometry(.48,.48,.045,18),mat('#59402c',.88),rig);hatBrim.position.set(0,2.18,-.02);hatBrim.scale.set(1.18,.55,.86);setShadow(hatBrim);
  const hatCrown=makeMesh(new THREE.CylinderGeometry(.25,.31,.22,12),mat('#64462f',.88),rig);hatCrown.position.set(0,2.28,-.02);hatCrown.scale.z=.9;setShadow(hatCrown);
  const hatBand=makeMesh(new THREE.CylinderGeometry(.312,.312,.035,12),leatherMat,rig);hatBand.position.set(0,2.22,-.02);setShadow(hatBand,false);
 }
 if(sarah){
  const hood=makeMesh(new THREE.SphereGeometry(.35,12,9,0,Math.PI*2,0,Math.PI*.72),jacketMat,rig);hood.position.set(0,1.90,-.04);hood.scale.set(1.08,1.12,.95);setShadow(hood,false);
 }

 const neck=makeMesh(new THREE.CylinderGeometry(.105,.12,.17,8),skin,rig);neck.position.y=1.69;
 for(const side of [-1,1]){
  const armMat=james?darkLeather:jacketMat;
  const arm=new THREE.Group();arm.position.set(side*.39,1.36,0);rig.add(arm);
  const upper=makeMesh(new THREE.CapsuleGeometry(james?.13:.11,james?.48:.42,3,6),armMat,arm);upper.position.y=-.2;upper.rotation.z=side*-.13;setShadow(upper);
  const cuff=makeMesh(new THREE.CylinderGeometry(.115,.12,.13,8),james?darkLeather:leatherMat,arm);cuff.position.set(0,-.43,0);setShadow(cuff,false);
  const hand=makeMesh(new THREE.SphereGeometry(.105,8,6),skin,arm);hand.position.set(side*-.015,-.54,-.01);setShadow(hand);
  arms.push(arm);
  const leg=new THREE.Group();leg.position.set(side*.17,.76,0);rig.add(leg);
  const pants=makeMesh(new THREE.CapsuleGeometry(james?.16:.14,james?.48:.44,3,6),pantsMat,leg);pants.position.y=-.27;setShadow(pants);
  const shoe=makeMesh(new THREE.BoxGeometry(james?.24:.22,james?.16:.14,james?.38:.35),bootMat,leg);shoe.position.set(0,-.55,-.08);shoe.rotation.x=.04;setShadow(shoe);
  for(let lace=0;lace<3;lace++){const laceMesh=makeMesh(new THREE.BoxGeometry(.12,.012,.018),mat('#b08a5f',.8),leg);laceMesh.position.set(0,-.48-lace*.035,-.245);laceMesh.rotation.z=.25+lace*.18}
  legs.push(leg);
 }

 // Crossed leather backpack straps.
 for(const side of [-1,1]){const strap=makeMesh(new THREE.BoxGeometry(.055,.72,.022),leatherMat,rig);strap.position.set(side*.19,1.28,-.335);strap.rotation.z=side*.16;setShadow(strap,false)}
 const packMat=mat(jackson?'#67472f':james?'#302e29':'#68412d',.78);
 const pack=makeMesh(new THREE.BoxGeometry(jackson?.48:james?.46:.50,jackson?.54:.50,james?.26:.24),packMat,rig);pack.position.set(0,1.23,.31);setShadow(pack);
 for(let band=0;band<2;band++){const bandMesh=makeMesh(new THREE.BoxGeometry(.56,.045,.03),darkLeather,rig);bandMesh.position.set(0,1.06+band*.31,.445);setShadow(bandMesh,false)}

 if(jackson||sarah){
  const bedrollMat=mat(jackson?'#7a6848': '#815846',.92);
  const bedroll=makeMesh(new THREE.CylinderGeometry(.14,.14,.62,10),bedrollMat,rig);bedroll.position.set(0,1.72,.36);bedroll.rotation.z=Math.PI/2;setShadow(bedroll);
  for(const side of [-1,1]){const tie=makeMesh(new THREE.TorusGeometry(.145,.018,5,12),darkLeather,rig);tie.position.set(side*.18,1.72,.36);tie.rotation.y=Math.PI/2}
 }

 // Visual-only pivot groups keep limb motion and weapon poses isolated from root movement and hitboxes.
 const headPivot=new THREE.Group();headPivot.position.copy(head.position);rig.remove(head);rig.add(headPivot);head.position.set(0,0,0);headPivot.add(head);
 const weaponPivot=new THREE.Group();weaponPivot.position.set(0,0,0);arms[1].add(weaponPivot);

 // The party begins unarmed and without magical or lantern equipment.

 const nameTag=document.createElement('div');nameTag.textContent=name;nameTag.className='character-tag';document.querySelector('#game').appendChild(nameTag);
 return {name,root,rig,arms,legs,tag:nameTag,walk:0,coat,headPivot,weaponPivot,pose:{attack:0,spell:0,impact:0},baseRigY:0};
}
const jackson=makeCharacter('JACKSON','#617b5b','#392c25','#c9935e');
const james=makeCharacter('JAMES','#344f68','#3c3028','#a6c5a2');
const sarah=makeCharacter('SARAH','#8c6256','#5b382c','#d2ba77');
const party=[jackson,james,sarah];party.forEach(c=>scene.add(c.root));

// The far end of the trail opens into a monumental ancient portal with a blue-purple vortex.
const portalRig=new THREE.Group();portalRig.position.set(3,4.6,-72);portalRig.scale.setScalar(1.45);forest.add(portalRig);
const portalShader=new THREE.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{uTime:{value:0},uColor:{value:new THREE.Color('#715cff')}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; uniform vec3 uColor; varying vec2 vUv; void main(){vec2 p=(vUv-.5)*2.0; float r=length(p); float a=atan(p.y,p.x); float swirl=sin(a*6.0-r*18.0-uTime*3.1)+sin(a*3.0+r*22.0+uTime*2.0); float core=1.0-smoothstep(.68,1.0,r); float ring=smoothstep(.66,.92,r)*(1.0-smoothstep(.98,1.0,r)); float noise=.5+.5*sin(a*15.0+r*38.0-uTime*4.5); vec3 blue=vec3(.08,.28,.72); vec3 purple=mix(uColor,vec3(.64,.28,1.0),.55); vec3 c=mix(blue,purple,.48+.26*swirl+.18*noise); c=mix(c,vec3(.72,.88,1.0),ring*.85); float alpha=core*(.74+.22*noise)+ring*.72; gl_FragColor=vec4(c,alpha);}`});
const portalFace=makeMesh(new THREE.CircleGeometry(1.9,64),portalShader,portalRig);portalFace.scale.y=1.55;portalFace.position.z=.08;
const portalRing=makeMesh(new THREE.TorusGeometry(2.02,.13,12,72),mat('#7568ff',.16,.28,{emissive:'#4e36ec',emissiveIntensity:2.7}),portalRig);portalRing.scale.y=1.55;
const portalOuter=makeMesh(new THREE.TorusGeometry(2.24,.055,8,72),mat('#aeeaff',.18,.12,{emissive:'#67bdf2',emissiveIntensity:1.9}),portalRig);portalOuter.scale.y=1.55;
const portalStoneMat=mat('#555a51',.9);weatherStone(portalStoneMat,73,.07);
// Wide carved side pillars and the heavy lintel form the ancient stone archway.
for(const side of [-1,1]){
  const pillar=makeMesh(new THREE.BoxGeometry(1.08,5.9,1.18),portalStoneMat,portalRig);pillar.position.set(side*2.45,-.62,.05);pillar.rotation.z=side*.025;setShadow(pillar);
  for(let j=0;j<5;j++){const block=makeMesh(new THREE.BoxGeometry(1.22,.88,1.24),j%2?portalStoneMat:materials.stone2,portalRig);block.position.set(side*2.45,-3.05+j*1.18,.08+(rand()-.5)*.04);block.rotation.z=(rand()-.5)*.035;block.rotation.y=(rand()-.5)*.08;setShadow(block);}
}
const lintel=makeMesh(new THREE.BoxGeometry(6.05,1.12,1.38),portalStoneMat,portalRig);lintel.position.set(0,2.42,.04);lintel.rotation.z=.01;setShadow(lintel);
for(let i=0;i<11;i++){const rune=makeMesh(new THREE.OctahedronGeometry(.10+rand()*.06,0),i%2?materials.crystal:materials.lilac,portalRig);const a=i/11*Math.PI;rune.position.set(-2.72+i*.54,2.78,.34);rune.rotation.z=a*.25;rune.scale.y=1.8;}
for(let i=0;i<14;i++){const root=makeMesh(new THREE.CylinderGeometry(.12,.28,2.2+rand()*2.8,7),i%3?materials.stone:materials.moss,portalRig);const a=i/14*Math.PI*2;root.position.set(Math.cos(a)*2.95,-2.55+(rand()-.5)*.5,Math.sin(a)*.28-.12);root.rotation.z=(rand()-.5)*.32;setShadow(root);}
const portalLight=new THREE.PointLight('#7186ff',16,28,1.55);portalLight.position.set(0,0,3);portalRig.add(portalLight);
const portalInnerLight=new THREE.PointLight('#ad66ff',7,12,1.8);portalInnerLight.position.set(0,0,1);portalRig.add(portalInnerLight);

// Twilight forest atmosphere: deep blue fog, cyan canopy light and projected god-rays.
scene.fog=new THREE.FogExp2('#17152f',.016);
scene.background=new THREE.Color('#111326');
hemi.color.set('#a9b5ed');hemi.groundColor.set('#17152f');hemi.intensity=1.12;
sun.color.set('#b9d9dd');sun.intensity=2.15;sun.position.set(-32,52,3);
fill.color.set('#67aeca');fill.intensity=.92;
ambientGlow.visible=true;ambientGlow.position.set(2,2,-38);

// Giant moss-runes are carved into existing trunks without changing their placement.
for(let i=0;i<34;i++){
  const angle=i/34*Math.PI*2,r=9+i%7*2.2,x=Math.cos(angle)*r,z=Math.sin(angle)*r;
  if(pathDistance(x,z)<7.2)continue;
  const rune=new THREE.Group();rune.position.set(x,4.5+rand()*5,z);rune.rotation.y=-angle;forest.add(rune);
  for(let j=0;j<3;j++){
    const glyph=makeMesh(new THREE.BoxGeometry(.035,.42+rand()*.28,.015),materials.cyanGlow,rune);
    glyph.position.set((j-1)*.16,rand()*1.2,0);glyph.rotation.z=(rand()-.5)*.8;
  }
}

// Hanging amber lanterns and lit high-canopy platforms.
for(let i=0;i<18;i++){
  const t=i/17,p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.x).normalize();
  const side=i%2?1:-1,x=p.x+n.x*side*(5+rand()*5),z=p.z+n.z*side*(5+rand()*5),y=5+rand()*5;
  makeMesh(new THREE.CylinderGeometry(.018,.018,2.2,5),mat('#3a3025',.8)).position.set(x,y+1.4,z);
  const lantern=new THREE.Group();lantern.position.set(x,y,z);forest.add(lantern);
  makeMesh(new THREE.BoxGeometry(.18,.38,.18),mat('#55391f',.68),lantern);
  makeMesh(new THREE.SphereGeometry(.13,8,6),mat('#ffd47a',.25,0,{emissive:'#ff9d27',emissiveIntensity:2.8}),lantern);
  lantern.add(new THREE.PointLight('#ffb34d',1.6,7,2));
}
for(let i=0;i<5;i++){
  const angle=i/5*Math.PI*2,r=18+i%3*3,x=Math.cos(angle)*r,z=Math.sin(angle)*r;
  if(pathDistance(x,z)<8)continue;
  const house=new THREE.Group();house.position.set(x,8.5+rand()*4,z);house.rotation.y=-angle+.2;forest.add(house);
  const deck=makeMesh(new THREE.BoxGeometry(3.4,.14,2.2),materials.barkLight,house);deck.position.y=.3;setShadow(deck);
  for(const sx of [-1,1]){const post=makeMesh(new THREE.CylinderGeometry(.09,.13,3.4,7),materials.bark,house);post.position.set(sx*1.35,-1.35,0);setShadow(post)}
  const cabin=makeMesh(new THREE.BoxGeometry(2.7,1.65,1.8),materials.barkLight,house);cabin.position.set(0,1.1,0);setShadow(cabin);
  const windowMat=mat('#ffd58a',.18,0,{emissive:'#ffad45',emissiveIntensity:2.2});
  for(const sx of [-.75,.75]){const win=makeMesh(new THREE.PlaneGeometry(.48,.58),windowMat,house);win.position.set(sx,1.15,.91)}
  const roof=makeMesh(new THREE.ConeGeometry(2.15,1.15,4),materials.barkDeep,house);roof.position.y=2.18;roof.rotation.y=Math.PI/4;setShadow(roof);
}

// Blue mushroom clusters and luminous purple ground flowers outside the path.
for(let i=0;i<32;i++){
  const t=rand(),p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.x).normalize();p.addScaledVector(n,(i%2?1:-1)*(3.4+rand()*3.8));
  const mushroom=new THREE.Group();mushroom.position.set(p.x,0,p.z);forest.add(mushroom);
  const stem=makeMesh(new THREE.CylinderGeometry(.07,.11,.34,7),mat('#cfe3cf',.75),mushroom);stem.position.y=.17;
  const cap=makeMesh(new THREE.SphereGeometry(.19+rand()*.12,10,7,0,Math.PI*2,0,Math.PI*.58),i%3?materials.cyanGlow:materials.mossGlow,mushroom);cap.position.y=.38;cap.scale.y=.48;
}
for(let i=0;i<90;i++){
  const t=rand(),p=pathCurve.getPoint(t),tangent=pathCurve.getTangent(t),n=V(-tangent.z,0,tangent.x).normalize();p.addScaledVector(n,(i%2?1:-1)*(3.8+rand()*5));
  const purple=makeMesh(new THREE.SphereGeometry(.06+rand()*.05,7,5),mat('#a77cff',.42,0,{emissive:'#7949df',emissiveIntensity:1.25}),forest);
  purple.position.set(p.x,.12+rand()*.16,p.z);purple.scale.y=1.7;
}

// Glowing butterflies flutter above the trail and ground foliage.
const forestButterflies=[];
for(let i=0;i<16;i++){
  const t=rand(),p=pathCurve.getPoint(t);const butterfly=new THREE.Group();butterfly.position.set(p.x+(rand()-.5)*4,.8+rand()*1.8,p.z+(rand()-.5)*4);forest.add(butterfly);
  const wingMat=mat(i%3?'#77e7ff':'#c48cff',.35,0,{emissive:i%3?'#3e9fc1':'#7651bd',emissiveIntensity:1.25,side:THREE.DoubleSide});
  for(const side of [-1,1]){const wing=makeMesh(new THREE.CircleGeometry(.12,8),wingMat,butterfly);wing.position.x=side*.11;wing.scale.set(side,.65,.1)}
  forestButterflies.push({mesh:butterfly,base:butterfly.position.clone(),phase:rand()*Math.PI*2,speed:.55+rand()*.5});
}

// Cyan-rune signpost on the approach to the portal.
const sign=new THREE.Group();sign.position.set(-5.7,.05,-56);sign.rotation.y=.42;forest.add(sign);
const signPost=makeMesh(new THREE.CylinderGeometry(.12,.18,2.4,8),materials.barkLight,sign);signPost.position.y=1.2;setShadow(signPost);
const signBoard=makeMesh(new THREE.BoxGeometry(2.25,.72,.16),materials.barkLight,sign);signBoard.position.set(.65,2.05,.02);signBoard.rotation.z=.08;setShadow(signBoard);
for(let i=0;i<5;i++){const rune=makeMesh(new THREE.TorusGeometry(.09+i*.018,.012,5,12,Math.PI*1.45),materials.cyanGlow,sign);rune.position.set(.15+i*.35,2.05,.11);rune.rotation.z=.2+i*.12}

// Rustic right-side bridge lanterns and small cascading waterfalls.
for(const crossing of [{t:.33,curve:streamCurve1},{t:.65,curve:streamCurve2}]){
  const p=crossing.curve.getPoint(crossing.t),tangent=crossing.curve.getTangent(crossing.t),angle=Math.atan2(tangent.x,tangent.z);
  for(const side of [-1,1]){
    const post=makeMesh(new THREE.CylinderGeometry(.07,.09,1.05,7),materials.barkDeep);post.position.set(p.x+Math.cos(angle)*side*1.7,.48,p.z-Math.sin(angle)*side*1.7);setShadow(post);
    const lantern=makeMesh(new THREE.SphereGeometry(.10,8,6),mat('#ffd17a',.25,0,{emissive:'#ff9d27',emissiveIntensity:2.6}),forest);lantern.position.set(post.position.x,1.05,post.position.z);
    forest.add(new THREE.PointLight('#ffad45',1.5,5,2));forest.children[forest.children.length-1].position.copy(lantern.position);
  }
}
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
  for(let j=0;j<4;j++){const rune=makeMesh(new THREE.BoxGeometry(.055,.34,.025),materials.cyanGlow,forest);rune.position.set(3+side*5.1+(j-1.5)*.18,1.4+j*.55,-71.95);rune.rotation.z=(j%2?-.5:.5)}
}
const portalVortexLight=new THREE.PointLight('#79dfff',15,26,1.4);portalVortexLight.position.set(3,5.2,-71.7);forest.add(portalVortexLight);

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
 const underside=makeMesh(new THREE.SphereGeometry(r*.78,32,20),mat('#3a4541',1),group);underside.position.y=-4.5;underside.scale.set(scale,5.5,scale);underside.castShadow=true;underside.receiveShadow=true;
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
function pillar(parent,x,z,h=4,w=.65){const body=makeMesh(new THREE.BoxGeometry(w,h,w),ruinMat,parent);body.position.set(x,h/2+.18,z);body.rotation.y=(rand()-.5)*.16;body.castShadow=true;body.receiveShadow=true;const cap=makeMesh(new THREE.BoxGeometry(w*1.3,.28,w*1.3),materials.stone2,parent);cap.position.set(x,h+.3,z);cap.rotation.y=body.rotation.y;return body}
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
grassMesh.count=pebbleMesh.count=leafMesh.count=placed;grassMesh.castShadow=grassMesh.receiveShadow=false;pebbleMesh.castShadow=pebbleMesh.receiveShadow=false;leafMesh.castShadow=leafMesh.receiveShadow=false;forest.add(grassMesh,pebbleMesh,leafMesh);

// Visible weapon silhouettes attach to the existing character rigs without altering combat state or input.
const swordMeshTemplate=makeMesh(new THREE.BoxGeometry(.035,1.65,.09),materials.swordSteel);swordMeshTemplate.position.set(.46,.75,.18);swordMeshTemplate.rotation.z=-.12;
const gunMeshTemplate=makeMesh(new THREE.BoxGeometry(.18,.38,.62),materials.gunmetal);gunMeshTemplate.position.set(.42,.58,.38);
const staffMeshTemplate=makeMesh(new THREE.CylinderGeometry(.055,.065,2.0,8),materials.staffWood);staffMeshTemplate.position.set(.5,.55,.1);
const staffCrystalTemplate=makeMesh(new THREE.OctahedronGeometry(.19,0),materials.staffCrystal);staffCrystalTemplate.position.set(.5,1.55,.1);staffCrystalTemplate.scale.y=1.45;
const weaponTemplates=[swordMeshTemplate,gunMeshTemplate,staffMeshTemplate,staffCrystalTemplate];weaponTemplates.forEach(template=>{template.visible=false;});
const staffCrystalMeshes=[];
party.forEach((c,i)=>{
  if(i===0){const sword=swordMeshTemplate.clone();sword.visible=true;c.weaponPivot.add(sword);c.weaponMesh=sword;}
  if(i===1){const gun=gunMeshTemplate.clone();gun.visible=true;c.weaponPivot.add(gun);c.weaponMesh=gun;}
  if(i===2){const staff=staffMeshTemplate.clone();staff.visible=true;c.weaponPivot.add(staff);const crystal=staffCrystalTemplate.clone();crystal.visible=true;c.weaponPivot.add(crystal);staffCrystalMeshes.push(crystal);c.weaponMesh=staff;c.staffCrystal=crystal;}
});

// Lightweight pooled combat visuals: gun flashes, sword arcs, and spell motes reuse scene meshes.
const combatEffectPools={particles:[],swordArcs:[],glows:[]};
for(let i=0;i<18;i++){
 const particle=makeMesh(new THREE.SphereGeometry(.055,6,4),mat(i%3?'#ffd58a':'#8cecff',.28,0,{transparent:true,opacity:0,depthWrite:false,emissive:i%3?'#ff9d45':'#41cfff',emissiveIntensity:2.2}),scene);
 particle.visible=false;combatEffectPools.particles.push({mesh:particle,life:0,velocity:new THREE.Vector3(),base:new THREE.Vector3()});
}
for(let i=0;i<4;i++){
 const arc=makeMesh(new THREE.TorusGeometry(.48,.018,5,28,Math.PI*.72),mat('#e8f4ff',.2,.7,{transparent:true,opacity:0,depthWrite:false,emissive:'#9dcfff',emissiveIntensity:2}),scene);
 arc.visible=false;combatEffectPools.swordArcs.push({mesh:arc,life:0});
}
const reusableSpellLight=new THREE.PointLight('#72dfff',0,5,2);reusableSpellLight.visible=false;scene.add(reusableSpellLight);

// Register emissive-only bloom targets after scene geometry is built.
function registerBloomTarget(root){
  root?.traverse?.(object=>{
    if(!object.isMesh||!object.material)return;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    const emissiveMaterials=materials.filter(material=>material.isShaderMaterial || (material.emissive && material.emissiveIntensity>=.65 && material.emissive.getHex()!==0));
    if(emissiveMaterials.length){
      bloomTargets.push(object);
      emissiveMaterials.forEach(material=>emissiveMask.add(material));
    }
  });
}
registerBloomTarget(portalRig);
registerBloomTarget(forest);
registerBloomTarget(skyWorld);

// -----------------------------------------------------------------------------
// Gameplay state, party movement, camera, portal sequence, and responsive UI.
// -----------------------------------------------------------------------------
const ui={
 title:document.querySelector('#title-screen'),start:document.querySelector('#start-button'),characterSelect:document.querySelector('#character-select'),prompt:document.querySelector('#prompt'),
 cinematic:document.querySelector('#cinematic-ui'),skip:document.querySelector('#skip-button'),cinematicFill:document.querySelector('#cinematic-fill'),caption:document.querySelector('#caption'),
 arrival:document.querySelector('#arrival-card'),continue:document.querySelector('#continue-button'),missionTitle:document.querySelector('#mission-title'),missionNote:document.querySelector('#mission-note'),progress:document.querySelector('#progress-fill'),
 chapter:document.querySelector('#chapter-name'),location:document.querySelector('#location-name'),locationSub:document.querySelector('#location-sub'),toast:document.querySelector('#toast'),complete:document.querySelector('#complete-card'),playAgain:document.querySelector('#play-again'),sound:document.querySelector('#sound-toggle'),pause:document.querySelector('#pause-menu'),resume:document.querySelector('#resume-button'),combatHud:document.querySelector('#combat-hud'),weaponName:document.querySelector('#weapon-name'),weaponDetail:document.querySelector('#weapon-detail'),healthValue:document.querySelector('#health-value'),healthFill:document.querySelector('#health-fill'),manaValue:document.querySelector('#mana-value'),manaFill:document.querySelector('#mana-fill'),potionCount:document.querySelector('#potion-count'),spellOverlay:document.querySelector('#spell-overlay'),aimReticle:document.querySelector('#aim-reticle')
};
const state={started:false,realm:'forest',cinematic:false,cinematicTime:0,yaw:0,pitch:-.16,nearPortal:false,nearBarrier:false,muted:false,lastToast:0,paused:false,zone:'normal',barrierCutscene:false,barrierSolved:false,soloBarrier:false};
const player=new THREE.Object3D();player.position.set(0,0,54);scene.add(player);
let activeCharacterIndex=0;
const abilities={1:{discovered:false,cooldownUntil:0,duration:8},2:{discovered:false,cooldownUntil:0,duration:12}};
const combatState={weaponIndex:0,health:100,mana:100,potions:3,ammo:12,reserve:48,weaponCooldownUntil:0,blockHeld:false,aiming:false};
const weapons=[{name:'GUN',cost:0,cooldown:.22},{name:'SWORD',cost:0,cooldown:.48},{name:'MAGIC STAFF',cost:6,cooldown:.72}];
const quickSpells=[{name:'ARC',cost:8,cooldown:4},{name:'WARD',cost:12,cooldown:7},{name:'BURST',cost:18,cooldown:9},{name:'BLINK',cost:10,cooldown:6}];
const combatCooldowns=quickSpells.map(()=>0);
const activeCharacter=()=>party[activeCharacterIndex];
function syncActiveCharacterPosition(){const active=activeCharacter();player.position.x=active.root.position.x;player.position.z=active.root.position.z}
const spawnPositions=[-1.2,0,1.2];
party.forEach((c,i)=>{c.root.position.set(spawnPositions[i],0,54);c.root.rotation.y=Math.PI;c.tag.classList.toggle('active-character',i===0)});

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
scene.fog=new THREE.FogExp2('#17152f',.016);scene.background=new THREE.Color('#111326');
hemi.color.set('#a9b5ed');hemi.groundColor.set('#17152f');hemi.intensity=1.12;
sun.color.set('#b9d9dd');sun.intensity=2.15;sun.position.set(-32,52,3);
fill.color.set('#67aeca');fill.intensity=.92;
groundMat.color.set('#26372b');

// Realistic daylight edge trees, pines, bushes, grass and flowers around spawn.
for(let i=0;i<30;i++){
  const side=i%2?-1:1, z=24+rand()*58, x=side*(7.5+rand()*13);
  if(Math.abs(z-54)<5&&Math.abs(x)<7)continue;
  const pine=i%3===0;
  const y=6+rand()*5;
  const trunk=makeMesh(new THREE.CylinderGeometry(.22,.46,y,9),materials.bark);trunk.position.set(x,y/2,z);setShadow(trunk);
  if(pine){for(let j=0;j<4;j++){const cone=makeMesh(new THREE.ConeGeometry(1.5-j*.18,3.2,9),j%2?mat('#31543a',.78):mat('#3f6744',.78));cone.position.set(x,3+j*1.55,z);cone.castShadow=true}}
  else{const crown=makeMesh(new THREE.IcosahedronGeometry(2.2+rand()*1.2,2),i%2?mat('#5b7d48',.76):mat('#6f8b50',.76));crown.position.set(x,y,z);crown.scale.y=.72;setShadow(crown,false)}
}
for(let i=0;i<90;i++){
  const side=i%2?-1:1,x=side*(5+rand()*18),z=10+rand()*48;
  if(pathDistance(x,z)<4.5)continue;
  const bush=new THREE.Group();bush.position.set(x,.12,z);forest.add(bush);
  for(let j=0;j<5;j++){const leaf=makeMesh(new THREE.IcosahedronGeometry(.35+rand()*.28,1),j%2?mat('#557d43',.82):mat('#6b934d',.82),bush);leaf.position.set((rand()-.5)*.85,.45+rand()*.25,(rand()-.5)*.75);leaf.castShadow=true}
}
for(let i=0;i<120;i++){
  const x=(rand()-.5)*38,z=12+rand()*42;
  if(pathDistance(x,z)<3.6)continue;
  const blade=makeMesh(new THREE.ConeGeometry(.055,.5+rand()*.55,4),mat(i%3?'#66864a':'#7e9958',.9));blade.position.set(x,.25,z);blade.rotation.z=(rand()-.5)*.28;blade.castShadow=false;
}

const daylightWildlife=[];
function makeDeer(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);forest.add(g);
  const fur=mat('#9a6544',.9),dark=mat('#4a3528',.9);
  const body=makeMesh(new THREE.CapsuleGeometry(.24,.65,5,8),fur,g);body.position.y=.78;body.rotation.z=Math.PI/2;setShadow(body);
  const neck=makeMesh(new THREE.CapsuleGeometry(.13,.45,4,7),fur,g);neck.position.set(.48,1.08,0);neck.rotation.z=.55;setShadow(neck);
  const head=makeMesh(new THREE.SphereGeometry(.18,8,6),fur,g);head.position.set(.65,1.34,0);setShadow(head);
  for(const sx of [-1,1])for(const sz of [-1,1]){const leg=makeMesh(new THREE.CapsuleGeometry(.055,.55,4,6),dark,g);leg.position.set(sx*.22,.32,sz*.2);setShadow(leg,false)}
  return {type:'deer',mesh:g,base:new THREE.Vector3(x,0,z),phase:rand()*8,speed:.10+rand()*.05,range:2.8};
}
function makeRabbit(x,z){
  const g=new THREE.Group();g.position.set(x,0,z);forest.add(g);const fur=mat('#a9a28f',.9),dark=mat('#716a5a',.9);
  const body=makeMesh(new THREE.SphereGeometry(.22,8,6),fur,g);body.position.y=.28;body.scale.set(1.25,.8,1);setShadow(body);
  const head=makeMesh(new THREE.SphereGeometry(.16,8,6),fur,g);head.position.set(.24,.43,0);setShadow(head);
  for(const s of [-1,1]){const ear=makeMesh(new THREE.CapsuleGeometry(.055,.28,4,6),fur,g);ear.position.set(.22+s*.07,.62,0);ear.rotation.z=s*.08;setShadow(ear,false)}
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
function makeFrog(x,z){const g=new THREE.Group();g.position.set(x,.09,z);forest.add(g);const body=makeMesh(new THREE.SphereGeometry(.12,8,6),mat('#66894e',.82),g);body.scale.set(1,.55,.8);body.position.y=.10;const eyeMat=mat('#d4d6a0',.7,0,{emissive:'#9a9f66',emissiveIntensity:.15});for(const sx of [-1,1]){const eye=makeMesh(new THREE.SphereGeometry(.035,6,5),eyeMat,g);eye.position.set(sx*.07,.19,.05)}return {type:'frog',mesh:g,base:g.position.clone(),phase:rand()*8,speed:.4+rand()*.25,range:.12}}
for(const pond of pondSpecs){for(let i=0;i<3;i++)pondWildlife.push(makeFrog(pond.x+(rand()-.5)*pond.r*1.45,pond.z+(rand()-.5)*pond.r*1.45))}
// Snakes and salamanders occupy the damp banks without changing the trail.
const reptileWildlife=[];
for(let i=0;i<10;i++){const g=new THREE.Group();g.position.set((i%2?-1:1)*(11+rand()*9),.07,rand()*70-42);forest.add(g);for(let j=0;j<4;j++){const seg=makeMesh(new THREE.SphereGeometry(.09,7,5),j%3?mat('#647947',.82):mat('#9e714a',.82),g);seg.position.set(j*.13,.03,Math.sin(j*.9+i)*.08)}reptileWildlife.push({type:'snake',mesh:g,base:g.position.clone(),phase:rand()*10,speed:.35+rand()*.25,range:1.1})}
for(let i=0;i<8;i++){const g=new THREE.Group();g.position.set((rand()-.5)*28,.07,rand()*80-48);forest.add(g);const body=makeMesh(new THREE.CapsuleGeometry(.055,.22,4,6),mat('#b84f38',.78,0,{emissive:'#6a2519',emissiveIntensity:.12}),g);body.rotation.z=Math.PI/2;reptileWildlife.push({type:'salamander',mesh:g,base:g.position.clone(),phase:rand()*10,speed:.5+rand()*.3,range:.8})}
// Tiny flies glimmer above the pond surfaces.
const pondFlies=[];for(const pond of pondSpecs)for(let i=0;i<18;i++){const fly=makeMesh(new THREE.SphereGeometry(.018,5,4),new THREE.MeshBasicMaterial({color:'#dbe8a0'}),forest);fly.position.set(pond.x+(rand()-.5)*pond.r*1.6,.28+rand()*.55,pond.z+(rand()-.5)*pond.r*1.6);pondFlies.push({mesh:fly,base:fly.position.clone(),phase:rand()*12,speed:.8+rand()*1.3})}
const keys={},mobileMove={forward:false,back:false,left:false,right:false,run:false};
window.addEventListener('keydown',e=>{
  keys[e.code]=true;
  if(e.pointerType)gamepadState.touchOverride=true;
  setInputMode('keyboard');
  if(e.code==='Escape'){
    if(state.cinematic)state.barrierCutscene?finishBarrierCutscene():finishCinematic();
    else togglePause();
  }
  if(e.repeat)return;
  if(e.code==='KeyE')performInteract();
  if(e.code==='KeyF')performAttack();
  if(e.code==='Space'){e.preventDefault();performJump()}
  if(e.code==='KeyR')reloadWeapon();
  if(e.code==='KeyH')healPlayer();
  if(e.code==='KeyQ')useAbility(1);
  if(e.code==='KeyG')useAbility(2);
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
  document.querySelectorAll('[data-spell-button]').forEach((el,i)=>{el.textContent=labels[i]});
  if(controlsHint&&changed){
    if(mode==='playstation'||mode==='xbox'||mode==='generic'){
      controlsHint.innerHTML=`<span>LS</span> MOVE <i>·</i> <span>RS</span> LOOK <i>·</i> <span>${labels[7]}</span> ATTACK <i>·</i> <span>${labels[0]}</span> JUMP <i>·</i> <span>${labels[1]}</span> DODGE <i>·</i> <span>${labels[8]}</span> PAUSE`;
    }else controlsHint.innerHTML='<span>W A S D</span> MOVE <i>·</i> <span>MOUSE</span> LOOK <i>·</i> <span>F</span> ATTACK <i>·</i> <span>SPACE</span> JUMP';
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
  if(e.pointerType==='touch'&&e.clientX>innerWidth*.5){e.preventDefault();touchLookPointer=e.pointerId;lastTouchX=e.clientX;lastTouchY=e.clientY;canvas.setPointerCapture?.(e.pointerId)}
});
canvas.addEventListener('pointermove',e=>{
  if(touchLookPointer!==e.pointerId||state.cinematic)return;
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
  if(e.pointerType==='mouse'){setInputMode('keyboard');dragging=true;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture?.(e.pointerId)}
  if(e.pointerType==='touch'&&e.clientX>innerWidth*.5)setTouchControlsVisible(true);
});
canvas.addEventListener('pointermove',e=>{if(!dragging||state.cinematic||e.pointerType==='touch')return;const dx=e.clientX-lastX,dy=e.clientY-lastY;state.yaw-=dx*.004;state.pitch=clamp(state.pitch-dy*.0025,-.72,.28);lastX=e.clientX;lastY=e.clientY});
canvas.addEventListener('pointerup',()=>{dragging=false});

// Shared touch/gamepad actions bind to the selected character and camera rig.
let attackHeld=false,attackRepeatUntil=0,interactHeld=false,interactRepeatUntil=0;
function switchCharacter(){
  activeCharacterIndex=(activeCharacterIndex+1)%party.length;
  party.forEach((c,i)=>{c.tag.classList.toggle('active-character',i===activeCharacterIndex);c.root.rotation.y=state.yaw});
  syncActiveCharacterPosition();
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
  const ability=abilities[slot],now=performance.now();
  if(!ability.discovered){showToast('Ability undiscovered — explore the realm');return}
  if(now<ability.cooldownUntil)return;
  ability.cooldownUntil=now+ability.duration*1000;
  const active=activeCharacter();
  active.rig.position.y=.3;
  setTimeout(()=>{active.rig.position.y=0},220);
  showToast(`${active.name} · Ability ${slot}`);
}
function reloadWeapon(){
  if(combatState.weaponIndex!==0)return;
  const needed=12-combatState.ammo;if(needed<=0||combatState.reserve<=0){showToast(combatState.reserve<=0?'Out of reserve ammo':'Magazine full');return}
  const amount=Math.min(needed,combatState.reserve);combatState.reserve-=amount;combatState.ammo+=amount;
  showToast(`Reloaded · ${combatState.ammo} rounds`);
}
function healPlayer(){
  if(combatState.potions<=0){showToast('No potions remaining');return}
  if(combatState.health>=100){showToast('Health already full');return}
  combatState.potions--;combatState.health=Math.min(100,combatState.health+35);showToast('Potion used · +35 health');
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
  if(kind==='gun'||kind==='spell'){
    reusableSpellLight.position.copy(origin);reusableSpellLight.position.z-=.25;reusableSpellLight.visible=true;
    reusableSpellLight.color.set(kind==='gun'?'#ffb45e':'#72dfff');reusableSpellLight.intensity=kind==='gun'?9:7;
  }
  let launched=0;
  for(const item of combatEffectPools.particles){
    if(item.life>0||launched>=12)continue;
    item.life=.28+(launched%4)*.035;item.mesh.visible=true;item.mesh.position.copy(origin);
    item.base.copy(origin);item.velocity.set((rand()-.5)*2.8,(rand()-.2)*2.1,-1.6-rand()*2.2);
    item.mesh.material.opacity=.9;launched++;
  }
  if(kind==='sword'){
    const item=combatEffectPools.swordArcs.find(p=>p.life<=0)||combatEffectPools.swordArcs[0];
    item.life=.34;item.mesh.visible=true;item.mesh.position.copy(origin);item.mesh.position.z-=.12;item.mesh.rotation.set(-.2,index*Math.PI*.25,.12);
    item.mesh.material.opacity=.82;
  }
}
function updateCombatEffects(dt,elapsed){
  reusableSpellLight.intensity*=Math.exp(-dt*8);if(reusableSpellLight.intensity<.08)reusableSpellLight.visible=false;
  for(const item of combatEffectPools.particles){if(item.life<=0)continue;item.life-=dt;if(item.life<=0){item.mesh.visible=false;continue}item.velocity.y-=dt*.8;item.mesh.position.addScaledVector(item.velocity,dt);item.mesh.scale.setScalar(.7+item.life*2);item.mesh.material.opacity=clamp(item.life*3.2,0,.9)}
  for(const item of combatEffectPools.swordArcs){if(item.life<=0)continue;item.life-=dt;if(item.life<=0){item.mesh.visible=false;continue}item.mesh.rotation.z+=dt*5;item.mesh.scale.setScalar(1+(.34-item.life)*2.8);item.mesh.material.opacity=clamp(item.life*2.4,0,.82)}
}
function castQuickSpell(index){
  const now=performance.now(),spell=quickSpells[index];
  if(combatCooldowns[index]>now){showToast(`${spell.name} cooling down`);return}
  if(combatState.mana<spell.cost){showToast(`Not enough mana for ${spell.name}`);return}
  combatState.mana-=spell.cost;combatCooldowns[index]=now+spell.cooldown*1000;
  const active=activeCharacter();active.pose.spell=Math.max(active.pose.spell,1);active.pose.attack=0;
  active.rig.rotation.z=index%2?-.12:.12;
  launchCombatEffects('spell',index);
  showToast(`${spell.name} cast · ${spell.cost} mana`);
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
  showToast(combatState.weaponIndex===0?'Gun fired':combatState.weaponIndex===1?'Sword strike':'Staff pulse');
}
function performJump(){
  const rig=activeCharacter().rig;rig.position.y=.42;setTimeout(()=>{rig.position.y=0},360);showToast('Jump');
}
function performDodge(){
  const active=activeCharacter(),sin=Math.sin(state.yaw),cos=Math.cos(state.yaw);
  active.root.position.x+=-sin*1.1;active.root.position.z+=-cos*1.1;syncActiveCharacterPosition();
  active.rig.position.y=.18;setTimeout(()=>{active.rig.position.y=0},240);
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

function showToast(text){ui.toast.textContent=text;ui.toast.classList.add('visible');state.lastToast=performance.now()}
ui.start.addEventListener('click',()=>{ui.title.classList.add('hidden');ui.characterSelect.classList.remove('hidden');showToast('Choose who leads the journey')});
ui.characterSelect.querySelectorAll('[data-character]').forEach(button=>button.addEventListener('click',()=>{
  const index=Number(button.dataset.character);
  activeCharacterIndex=index;
  party.forEach((c,i)=>{c.tag.classList.toggle('active-character',i===index);c.root.rotation.y=state.yaw});
  syncActiveCharacterPosition();
  ui.characterSelect.classList.add('hidden');
  state.started=true;
  ui.prompt.classList.remove('visible');
  showToast(`${party[index].name} is leading — companions will follow`);
}));
ui.characterSelect.querySelectorAll('[data-barrier-mode]').forEach(button=>button.addEventListener('click',()=>{
  state.soloBarrier=button.dataset.barrierMode==='solo';
  showToast(state.soloBarrier?'Solo barrier mode selected':'Party barrier mode selected');
  ui.characterSelect.querySelectorAll('[data-barrier-mode]').forEach(b=>b.classList.toggle('selected-mode',b===button));
}));
ui.resume?.addEventListener('click',()=>{if(state.paused)togglePause()});
ui.skip.addEventListener('click',finishCinematic);
ui.continue.addEventListener('click',()=>{ui.arrival.classList.add('hidden');ui.missionTitle.textContent='Explore the shattered sky';ui.missionNote.textContent='Cross the ancient bridges and find the waking ruins.';player.position.set(0,0,18);state.yaw=0;showToast('The island is answering')});
ui.playAgain.addEventListener('click',()=>{try{localStorage.removeItem('thePortalState')}catch(_){}location.reload()});
ui.sound.addEventListener('click',()=>{state.muted=!state.muted;ui.sound.setAttribute('aria-pressed',state.muted?'true':'false');ui.sound.innerHTML=state.muted?'♩ <span>MUTE</span>':'♫ <span>SOUND</span>'});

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
      if(pressed(3))castQuickSpell(3);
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
      if(pressed(5)){castQuickSpell(3);showToast('Staff utility spell')}
    }

  }

  if(pressed(9)&&!titleVisible&&!arrivalVisible&&!completeVisible&&!state.cinematic)togglePause();
  for(let i=0;i<pad.buttons.length;i++)gamepadState.previousButtons[i]=pad.buttons[i]?.pressed||false;
  gamepadState.leftStick={lx:dead(lx),ly:dead(ly)};
  gamepadState.blockHeld=combatState.blockHeld;
}

function updateMovement(dt){
 updateGamepad(dt);
 if(!state.started||state.cinematic||state.paused)return;
 const padMove=gamepadState.leftStick||{lx:0,ly:0};
 const forward=(keys.KeyW||mobileMove.forward?1:0)-(keys.KeyS||mobileMove.back?1:0)-touchMove.y-padMove.ly;
 const side=(keys.KeyD||mobileMove.right?1:0)-(keys.KeyA||mobileMove.left?1:0)+touchMove.x+padMove.lx;
 if(!forward&&!side){party.forEach(c=>{c.walk*=Math.exp(-dt*8);c.arms.forEach(a=>a.rotation.x*=Math.exp(-dt*10));c.legs.forEach(l=>l.rotation.x*=Math.exp(-dt*10));c.rig.position.y=damp(c.rig.position.y,c.baseRigY,10,dt);c.rig.rotation.z=damp(c.rig.rotation.z,0,10,dt);c.headPivot.rotation.y=damp(c.headPivot.rotation.y,0,7,dt);c.headPivot.rotation.x=damp(c.headPivot.rotation.x,0,7,dt);c.weaponPivot.rotation.x=damp(c.weaponPivot.rotation.x,0,12,dt);c.weaponPivot.rotation.z=damp(c.weaponPivot.rotation.z,0,12,dt)});return}
 const speed=(keys.ShiftLeft||keys.ShiftRight||mobileMove.run||touchMove.run||gamepadSprint||(Math.abs(padMove.ly)>.82))?9.2:5.2;
 const sin=Math.sin(state.yaw),cos=Math.cos(state.yaw),dx=-sin*forward+cos*side,dz=-cos*forward-sin*side;
 const length=Math.hypot(dx,dz)||1,active=activeCharacter();
 active.root.position.x+=dx/length*speed*dt;active.root.position.z+=dz/length*speed*dt;
 if(state.realm==='forest'){active.root.position.x=clamp(active.root.position.x,-28,28);active.root.position.z=clamp(active.root.position.z,-31,54)}else{const d=Math.hypot(active.root.position.x,active.root.position.z);if(d>27){active.root.position.x*=27/d;active.root.position.z*=27/d}}
 syncActiveCharacterPosition();
 const moveAngle=Math.atan2(dx,dz);
 party.forEach((c,i)=>{if(c===active){c.root.rotation.y=damp(c.root.rotation.y,moveAngle,10,dt)}else{const companions=party.map((p,pIndex)=>pIndex).filter(pIndex=>pIndex!==activeCharacterIndex);const slot=companions.indexOf(i);const lateral=(slot===0?-1.05:1.05);const forwardX=Math.sin(moveAngle)*1.5,forwardZ=Math.cos(moveAngle)*1.5;const tx=active.root.position.x-forwardX+Math.cos(moveAngle)*lateral,tz=active.root.position.z-forwardZ-Math.sin(moveAngle)*lateral;c.root.position.x=damp(c.root.position.x,tx,7.5,dt);c.root.position.z=damp(c.root.position.z,tz,7.5,dt);c.root.rotation.y=damp(c.root.rotation.y,moveAngle,10,dt)}c.walk+=dt*(speed*.9);c.rig.position.y=Math.abs(Math.sin(c.walk*2.2))*.055;c.arms[0].rotation.x=Math.sin(c.walk*2.2)*.48;c.arms[1].rotation.x=-Math.sin(c.walk*2.2)*.48;c.legs[0].rotation.x=-Math.sin(c.walk*2.2)*.55;c.legs[1].rotation.x=Math.sin(c.walk*2.2)*.55});
 // Resolve capsule-like horizontal overlaps between every pair of characters.
 for(let i=0;i<party.length;i++)for(let j=i+1;j<party.length;j++){const a=party[i].root.position,b=party[j].root.position;const dx=b.x-a.x,dz=b.z-a.z;const distance=Math.hypot(dx,dz);if(distance<1.05&&distance>0){const push=(1.05-distance)*.5;b.x+=dx/distance*push;b.z+=dz/distance*push;a.x-=dx/distance*push;a.z-=dz/distance*push}else if(distance===0){b.x+=.525;a.x-=.525}}
}
const desiredCamera=new THREE.Vector3(),cameraLook=new THREE.Vector3();
function updateCamera(dt){if(state.cinematic)return;const target=activeCharacter().root.position;desiredCamera.set(target.x+Math.sin(state.yaw)*6.3,target.y+3.2,target.z+Math.cos(state.yaw)*6.3);camera.position.lerp(desiredCamera,1-Math.exp(-dt*9));cameraLook.set(target.x-Math.sin(state.yaw)*1.2,target.y+1.25+state.pitch*2,target.z-Math.cos(state.yaw)*1.2);camera.lookAt(cameraLook)}
function startCinematic(){state.cinematic=true;state.cinematicTime=0;ui.cinematic.classList.remove('hidden');ui.prompt.classList.remove('visible');ui.missionTitle.textContent='The threshold opens';ui.missionNote.textContent='Keep close. Don’t look away.';ui.progress.style.width='100%';try{localStorage.setItem('thePortalState','sky')}catch(_){}}
function finishCinematic(){if(!state.cinematic)return;state.cinematic=false;ui.cinematic.classList.add('hidden');enterSkyRealm()}
const cinematicCaptions=['A light where no light should be…','Jackson reaches toward the impossible.','The forest bends. The three friends become one shadow.','Somewhere above the clouds, stone begins to remember.'];
function enterSkyRealm(){
 state.realm='sky';forest.visible=false;skyWorld.visible=true;scene.fog=new THREE.FogExp2('#8caeaa',.0105);scene.background=new THREE.Color('#8eaaa5');hemi.intensity=1.8;sun.intensity=3.1;fill.intensity=1.15;ambientGlow.visible=false;player.position.set(0,0,18);state.yaw=0;
 party.forEach((c,i)=>{c.root.position.set([-1.2,0,1.2][i],0,18)});
 ui.chapter.textContent='THE SHATTERED SKY';ui.location.textContent='AETHERIS';ui.locationSub.textContent='THE FIRST ISLE';ui.arrival.classList.remove('hidden');
}
function updateCinematic(dt){
 if(!state.cinematic)return;state.cinematicTime+=dt;const t=state.cinematicTime,duration=30;ui.cinematicFill.style.width=`${clamp(t/duration*100,0,100)}%`;
 const ci=t<7?0:t<14?1:t<21?2:3;ui.caption.textContent=cinematicCaptions[ci];document.querySelector('#scene-number').textContent=`${String(ci+1).padStart(2,'0')} — 04`;
 portalShader.uniforms.uTime.value=t;portalRig.scale.setScalar(1+Math.sin(t*4)*.055);portalLight.intensity=9+Math.sin(t*5)*3;
 if(t<9){camera.position.lerp(new THREE.Vector3(7.8,4.6,-61),1-Math.exp(-dt*2.2));camera.lookAt(portalRig.position.clone().add(V(0,-.2,.2)))}else if(t<17){const orbit=(t-9)/8*Math.PI*1.15;camera.position.lerp(new THREE.Vector3(3+Math.sin(orbit)*9.2,5.4,-72+Math.cos(orbit)*3.2),1-Math.exp(-dt*1.7));camera.lookAt(portalRig.position.clone().add(V(0,-1.8,.1)))}else if(t<24){camera.position.lerp(new THREE.Vector3(3,4.8,-67-(t-17)*.38),1-Math.exp(-dt*2.6));camera.lookAt(portalRig.position.clone().add(V(0,-1.55,.1)))}else{camera.position.lerp(new THREE.Vector3(3,5.1,-65+(t-24)*1.15),1-Math.exp(-dt*2));camera.lookAt(portalRig.position.clone().add(V(0,-1.6,.1)))}
 if(t>=duration)finishCinematic();
}
function updatePortalAndWorld(dt,elapsed){portalShader.uniforms.uTime.value=elapsed;portalRig.rotation.y=Math.sin(elapsed*.45)*.04;portalRing.rotation.z=elapsed*.12;portalOuter.rotation.z=-elapsed*.08;portalRig.children.forEach(c=>{if(c.geometry?.type==='OctahedronGeometry')c.rotation.y+=dt*.7});waterfallShader.uniforms.uTime.value=elapsed;waterShader.uniforms.uTime.value=elapsed;streamShader.uniforms.uTime.value=elapsed;forestButterflies.forEach((b,i)=>{const w=Math.sin(elapsed*b.speed+b.phase);b.mesh.position.x=b.base.x+w*.28;b.mesh.position.y=b.base.y+Math.sin(elapsed*b.speed*1.7+b.phase)*.18;b.mesh.position.z=b.base.z+Math.cos(elapsed*b.speed*.8+b.phase)*.22;b.mesh.rotation.z=w*.18;b.mesh.children.forEach((wing,j)=>{wing.rotation.y=Math.sin(elapsed*(8+i*.07)+j*Math.PI)*.75})});
 const fp=forestMotePositions,s=forestMoteSeeds;for(let i=0;i<forestMoteCount;i++){const j=i*3,k=i*4;fp[j]=forestMoteBaseX[i]+Math.sin(elapsed*s[k+1]*.37+s[k])*s[k+2]*.75;fp[j+1]=forestMoteBaseY[i]+Math.sin(elapsed*s[k+1]+s[k])*s[k+2];fp[j+2]=forestMoteBaseZ[i]+Math.cos(elapsed*s[k+1]*.31+s[k])*s[k+2]*.55}forestMoteGeo.attributes.position.needsUpdate=true;
 const sp=skyMotePositions,ss=skyMoteSeeds;for(let i=0;i<skyMoteCount;i++){const j=i*3;sp[j+1]=ss[j+2]+Math.sin(elapsed*ss[j+1]+ss[j])*.55}skyMoteGeo.attributes.position.needsUpdate=true;
 staffCrystalMeshes.forEach(crystal=>{crystal.material.emissiveIntensity=1.8+Math.sin(elapsed*2.2)*.42;});
 party.forEach((c,index)=>{
  c.pose.attack=damp(c.pose.attack,0,10,dt);c.pose.spell=damp(c.pose.spell,0,8,dt);c.pose.impact=damp(c.pose.impact,0,12,dt);
  const attack=c.pose.attack,spell=c.pose.spell,impact=c.pose.impact;
  c.headPivot.rotation.y=damp(c.headPivot.rotation.y,spell*(!index?.18:-.12)+(rand()<.0001?(.5-rand())*.12:0),7,dt);
  c.headPivot.rotation.x=damp(c.headPivot.rotation.x,impact*.08-spell*.12,8,dt);
  c.weaponPivot.rotation.x=damp(c.weaponPivot.rotation.x,-attack*(index===1?.85:index===0?1.35:.65)-spell*.25,12,dt);
  c.weaponPivot.rotation.z=damp(c.weaponPivot.rotation.z,attack*(index===0?-.9:.35)+spell*(index===2?.18:-.12),12,dt);
  c.rig.rotation.z=damp(c.rig.rotation.z,spell*(index%2?-.12:.12)-impact*.05,8,dt);
  c.rig.position.y=damp(c.rig.position.y,c.baseRigY+spell*.12,10,dt);
  c.arms[0].rotation.x=damp(c.arms[0].rotation.x,-attack*(.8+index*.12)-spell*.65,12,dt);
  c.arms[1].rotation.x=damp(c.arms[1].rotation.x,-attack*(index===1?1.55:index===0?1.2:.75)-spell*.55,12,dt);
 });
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
  state.cinematic=false;state.barrierCutscene=false;state.cinematicTime=0;state.barrierSolved=true;state.zone='magical';
  state.nearBarrier=false;state.yaw=0;
  ui.cinematic.classList.add('hidden');ui.progress.style.width='0%';ui.prompt.classList.remove('visible');
  // Magical Forest visual restyle: deep moonlit blue shadows, cyan bioluminescence,
  // and violet atmosphere.  No terrain, collision, trigger, camera, or character values change.
  scene.fog=new THREE.FogExp2('#08152e',.024);scene.background=new THREE.Color('#050d20');
  hemi.color.set('#9bafff');hemi.groundColor.set('#17122f');hemi.intensity=.92;
  sun.color.set('#88bde8');sun.intensity=2.75;sun.position.set(-34,54,-18);
  fill.color.set('#64d8d2');fill.intensity=1.32;groundMat.color.set('#10291f');
  ambientGlow.color.set('#58d5ca');ambientGlow.intensity=3.8;ambientGlow.position.set(2,3,-38);
  barrierLight.intensity=0;barrierRipple.material.opacity=0;barrierRipple.visible=false;
  const target=activeCharacter().root.position;
  camera.position.set(target.x+6.3,4.0,target.z+6.3);camera.lookAt(target.x,1.25,target.z);
  updateTags();
}
function updateBarrierCutscene(dt){
  if(!state.barrierCutscene)return;
  state.cinematicTime+=dt;const t=state.cinematicTime;
  const targets=state.soloBarrier?[activeCharacter()]:party;
  for(const c of targets){
    c.root.position.x=damp(c.root.position.x,targets.length===1?c.root.position.x:0,8,dt);
    c.root.position.z=damp(c.root.position.z,barrierZ+.8,8,dt);
    c.root.rotation.y=Math.PI;c.arms[0].rotation.x=damp(c.arms[0].rotation.x,-1.35,10,dt);c.arms[1].rotation.x=damp(c.arms[1].rotation.x,-1.35,10,dt);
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
forest.visible=true;skyWorld.visible=false;scene.fog=new THREE.FogExp2('#17152f',.016);scene.background=new THREE.Color('#111326');hemi.color.set('#a9b5ed');hemi.groundColor.set('#17152f');hemi.intensity=1.12;sun.color.set('#b9d9dd');sun.intensity=2.15;sun.position.set(-32,52,3);fill.color.set('#67aeca');fill.intensity=.92;ambientGlow.visible=true;ambientGlow.position.set(2,2,-38);ui.prompt.classList.remove('visible');
function resizeViewport(){
 const width=Math.max(1,window.innerWidth||document.documentElement.clientWidth);
 const height=Math.max(1,window.innerHeight||document.documentElement.clientHeight);
 renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
 renderer.setSize(width,height,false);
 camera.aspect=width/height;
 const landscape=width>=height;
 camera.fov=landscape?THREE.MathUtils.clamp(54-(camera.aspect-1.0)*3.5,50,54):54;
 camera.updateProjectionMatrix();
 document.documentElement.style.setProperty('--viewport-width',`${width}px`);
 document.documentElement.style.setProperty('--viewport-height',`${height}px`);
 bloomComposer.setSize(width,height);
 finalComposer.setSize(width,height);
}
resizeViewport();
window.addEventListener('resize',resizeViewport);
window.addEventListener('orientationchange',()=>requestAnimationFrame(resizeViewport));
if(window.visualViewport)window.visualViewport.addEventListener('resize',resizeViewport);
function updateActionHud(dt=0){
 const now=performance.now();
 if(state.started&&!state.paused&&!state.cinematic)combatState.mana=Math.min(100,combatState.mana+(dt||0)*3.5);

 ui.combatHud?.classList.toggle('hidden',!state.started);
 if(ui.weaponName)ui.weaponName.textContent=weapons[combatState.weaponIndex].name;
 if(ui.weaponDetail)ui.weaponDetail.textContent=combatState.weaponIndex===0?`${combatState.ammo} / ${combatState.reserve}`:combatState.weaponIndex===1?'MELEE':'STAFF';
 if(ui.healthValue)ui.healthValue.textContent=Math.ceil(combatState.health);
 if(ui.healthFill)ui.healthFill.style.width=`${clamp(combatState.health,0,100)}%`;
 if(ui.manaValue)ui.manaValue.textContent=Math.ceil(combatState.mana);
 if(ui.manaFill)ui.manaFill.style.width=`${clamp(combatState.mana,0,100)}%`;
 if(ui.potionCount)ui.potionCount.textContent=`POTIONS ${combatState.potions}`;
 ui.combatHud?.classList.toggle('blocking',combatState.blockHeld);

 document.querySelectorAll('#spell-overlay [data-spell-button]').forEach((item,index)=>{
  const remaining=Math.max(0,(combatCooldowns[index]-now)/1000);
  item.classList.toggle('cooling-down',remaining>0);
  item.classList.toggle('unavailable',combatState.mana<quickSpells[index].cost);
  item.dataset.remaining=remaining>0?Math.ceil(remaining):'';
 });

 for(const slot of [1,2]){const ability=abilities[slot],button=document.querySelector(`[data-touch="ability${slot}"]`),cooldown=button?.querySelector('[data-cooldown]');const remaining=Math.max(0,(ability.cooldownUntil-now)/1000);if(button){button.classList.toggle('disabled',!ability.discovered||remaining>0);if(!ability.discovered)button.setAttribute('aria-label',`Ability ${slot} locked`)}if(cooldown)cooldown.textContent=remaining>0?Math.ceil(remaining):''}
 const interact=document.querySelector('[data-touch="interact"]');if(interact)interact.classList.toggle('visible',(state.nearPortal||state.nearBarrier)&&!state.cinematic&&state.realm==='forest');
}
function animate(){
 requestAnimationFrame(animate);
 const dt=Math.min(clock.getDelta(),.05),elapsed=clock.elapsedTime;
 updateMovement(dt);
 if(!state.paused){
  updateCamera(dt);
  updateCinematic(dt);
  updateBarrierCutscene(dt);
  updatePortalAndWorld(dt,elapsed);
  daylightWildlife.forEach((w,i)=>{const wave=elapsed*w.speed+w.phase;if(w.type==='deer'||w.type==='rabbit'){w.mesh.position.x=damp(w.mesh.position.x,w.base.x+Math.sin(wave)*w.range,2,dt);w.mesh.position.z=damp(w.mesh.position.z,w.base.z+Math.cos(wave*.7)*w.range*.45,2,dt);w.mesh.rotation.y=Math.atan2(Math.cos(wave)*w.range,-Math.sin(wave*.7)*w.range*.45)}else{w.mesh.position.x=w.base.x+Math.sin(wave)*w.range;w.mesh.position.y=w.base.y+Math.sin(wave*1.7)*.45;w.mesh.position.z=w.base.z+Math.cos(wave*.8)*w.range*.7;w.mesh.rotation.y=-wave;if(w.mesh.children[1])w.mesh.children[1].rotation.z=Math.PI/2+Math.sin(elapsed*8+i)*.55;if(w.mesh.children[2])w.mesh.children[2].rotation.z=Math.PI/2-Math.sin(elapsed*8+i)*.55}});
  pondWildlife.forEach((w,i)=>{const wave=elapsed*w.speed+w.phase;w.mesh.position.y=w.base.y+(w.type==='frog'?Math.max(0,Math.sin(wave*2))*.04:Math.sin(wave)*.012);if(w.type==='frog'){w.mesh.position.x=w.base.x+Math.sin(wave*.7)*w.range;w.mesh.position.z=w.base.z+Math.cos(wave*.5)*w.range;w.mesh.rotation.y=Math.sin(wave)*.5}});
  reptileWildlife.forEach((w,i)=>{const wave=elapsed*w.speed+w.phase;w.mesh.position.x=w.base.x+Math.sin(wave)*w.range;w.mesh.position.z=w.base.z+Math.cos(wave*.65)*w.range*.35;w.mesh.rotation.y=-wave*.45;if(w.type==='snake')w.mesh.children.forEach((seg,j)=>{seg.position.z=Math.sin(wave*2+j*.9)*.08})});
  pondFlies.forEach((f,i)=>{const wave=elapsed*f.speed+f.phase;f.mesh.position.x=f.base.x+Math.sin(wave)*.38;f.mesh.position.y=f.base.y+Math.sin(wave*1.7+i)*.18;f.mesh.position.z=f.base.z+Math.cos(wave*.8)*.28});
  updateBarrierPrompt();
  updatePortalPrompt();
  updateTags();
  updateActionHud(dt);
 }
 if(state.started&&performance.now()-state.lastToast>4200)ui.toast.classList.remove('visible');

 const originalMaterials=new Map();
 scene.traverse(object=>{
  if(!object.isMesh||!object.material)return;
  const materials=Array.isArray(object.material)?object.material:[object.material];
  if(materials.every(material=>!emissiveMask.has(material))){
   originalMaterials.set(object,object.material);
   object.material=darkMaterial;
  }
 });
 bloomComposer.render();
 originalMaterials.forEach((material,object)=>{object.material=material});

 finalComposer.render();
}
camera.position.set(0,4.1,60.3);camera.lookAt(0,1.2,-72);animate();
