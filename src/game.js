import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { generateTextures } from './textures.js';
import { TOWN, FOREST, RUINS, POND, WARDSTONE_POS, GROVE_HEART_POS, MAREN_POS, PLAYER_START, HOUSE_DEFS, ROADS } from './data.js';

const host=document.getElementById('game');
const scene=new THREE.Scene();
scene.background=new THREE.Color(0x090f18); scene.fog=new THREE.FogExp2(0x0b1820,.012);
const camera=new THREE.PerspectiveCamera(48,innerWidth/innerHeight,.1,260);
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setSize(innerWidth,innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=.82;
renderer.outputColorSpace=THREE.SRGBColorSpace; host.appendChild(renderer.domElement);
const composer=new EffectComposer(renderer); composer.addPass(new RenderPass(scene,camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.28,.35,.82)); composer.addPass(new OutputPass());
const Tex=generateTextures();

scene.add(new THREE.HemisphereLight(0x7eb4c3,0x182019,1.25));
const sun=new THREE.DirectionalLight(0xffe7b5,3.2); sun.position.set(-45,70,35); sun.castShadow=true; sun.shadow.mapSize.set(2048,2048); sun.shadow.camera.left=-75;sun.shadow.camera.right=75;sun.shadow.camera.top=75;sun.shadow.camera.bottom=-75;sun.shadow.camera.far=180;sun.shadow.bias=-.00015; scene.add(sun);

function matFrom(t,opts={}){return new THREE.MeshStandardMaterial({map:t.map||t,normalMap:t.normalMap,roughnessMap:t.roughnessMap,roughness:.78,...opts});}
const grass=matFrom(Tex.grass,{roughness:.92}); grass.map.repeat.set(32,32);grass.normalMap.repeat.copy(grass.map.repeat);grass.roughnessMap.repeat.copy(grass.map.repeat);
const ground=new THREE.Mesh(new THREE.PlaneGeometry(210,210,80,80),grass); ground.rotation.x=-Math.PI/2; ground.receiveShadow=true;
const pos=ground.geometry.attributes.position; for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i);pos.setZ(i,(Math.sin(x*.09)*.18+Math.cos(y*.08)*.14));}ground.geometry.computeVertexNormals();scene.add(ground);

function box(w,h,d,m,x,y,z){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;scene.add(o);return o}
function cylinder(r,h,m,x,y,z,segments=16){const o=new THREE.Mesh(new THREE.CylinderGeometry(r,r,h,segments),m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;scene.add(o);return o}

// plaza
const plazaMat=matFrom(Tex.plaza,{roughness:.7}); const plaza=new THREE.Mesh(new THREE.CircleGeometry(21,64),plazaMat);plaza.rotation.x=-Math.PI/2;plaza.position.y=.05;plaza.receiveShadow=true;scene.add(plaza);
// roads
const cobble=matFrom(Tex.cobble,{roughness:.82});
ROADS.forEach(points=>{for(let i=0;i<points.length-1;i++){const a=new THREE.Vector2(...points[i]),b=new THREE.Vector2(...points[i+1]);const len=a.distanceTo(b),mid=a.clone().add(b).multiplyScalar(.5),road=new THREE.Mesh(new THREE.PlaneGeometry(len,5.2),cobble);road.rotation.x=-Math.PI/2;road.rotation.z=-Math.atan2(b.y-a.y,b.x-a.x);road.position.set(mid.x,.075,mid.y);road.receiveShadow=true;scene.add(road)}});

// sanctuary houses
const plaster=matFrom(Tex.plaster,{roughness:.85}); const stoneMat=matFrom(Tex.stone,{roughness:.72});
HOUSE_DEFS.forEach((h,i)=>{
  const base=box(h.w,h.wallH,h.d,plaster,h.x,h.wallH/2,h.z);
  const foundation=box(h.w+.3,.55,h.d+.3,stoneMat,h.x,.28,h.z);
  const roofMat=matFrom(h.roof==='slate'?Tex.roofSlate:Tex.roofClay,{roughness:.82});
  const roof=new THREE.Mesh(new THREE.CylinderGeometry(h.w*.72,h.w*.72,h.d*1.12,4,1,false,Math.PI/4,Math.PI/2),roofMat);roof.rotation.z=Math.PI/2;roof.rotation.y=Math.PI/2;roof.scale.set(1,h.d/h.w*.75,1);roof.position.set(h.x,h.wallH+h.roofH*.58,h.z);roof.castShadow=true;scene.add(roof);
  const doorMat=new THREE.MeshStandardMaterial({map:Tex.wood.map,normalMap:Tex.wood.normalMap,roughness:.75});
  const door=box(.9,2.15,.12,doorMat,h.x,h.wallH*.38,h.z+h.d/2+.07);const frame=box(1.12,.13,.18,stoneMat,h.x,h.wallH*.79,h.z+h.d/2+.1);
  const winMat=new THREE.MeshStandardMaterial({color:0x6bc4c1,emissive:0x1e9c92,emissiveIntensity:.8,roughness:.3,metalness:.15});
  [-h.w*.28,h.w*.28].forEach(dx=>{box(.72,.9,.05,winMat,h.x+dx,h.wallH*.55,h.z+h.d/2+.08);});
  if(h.chimney) cylinder(.28,1.5,stoneMat,h.x+h.w*.28,h.wallH+h.roofH*.75,h.z-.2,10);
});

// world tree
const trunkMat=matFrom(Tex.bark,{roughness:.95});
cylinder(2.1,10,trunkMat,TREE.x,5,TREE.z,18);
for(let i=0;i<10;i++){const a=i*Math.PI*2/10;const branch=new THREE.Mesh(new THREE.CylinderGeometry(.12,.45,7,8),trunkMat);branch.position.set(TREE.x+Math.cos(a)*2.8,8.3,TREE.z+Math.sin(a)*2.8);branch.rotation.z=Math.PI/2-Math.cos(a)*.65;branch.rotation.x=-Math.sin(a)*.65;scene.add(branch)}
const leafMat=new THREE.MeshStandardMaterial({color:0x1a755f,emissive:0x1ba58b,emissiveIntensity:.25,roughness:.75});
for(let i=0;i<28;i++){const a=i*2.399;const r=3+Math.sqrt(i)*.75;const canopy=new THREE.Mesh(new THREE.IcosahedronGeometry(2.2+Math.random(),1),leafMat);canopy.position.set(TREE.x+Math.cos(a)*r,10.5+Math.sin(i*1.7)*1.2,TREE.z+Math.sin(a)*r);canopy.scale.y=.65;canopy.castShadow=true;scene.add(canopy)}

// forest
const bark=matFrom(Tex.bark,{roughness:.95});
function treeAt(x,z,s=1){const tr=cylinder(.55*s,5.5*s,bark,x,2.75*s,z,9);const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(2.2*s,1),leafMat);crown.position.set(x,6*s,z);crown.scale.y=.9;crown.castShadow=true;scene.add(crown);}
for(let i=0;i<125;i++){const a=Math.random()*Math.PI*2,r=7+Math.sqrt(Math.random())*28,x=FOREST.x+Math.cos(a)*r,z=FOREST.z+Math.sin(a)*r;if(Math.hypot(x-POND.x,z-POND.z)>7)treeAt(x,z,.55+Math.random()*1.05)}
const glowMat=new THREE.MeshBasicMaterial({map:Tex.glow,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false});
for(let i=0;i<180;i++){const a=Math.random()*6.28,r=4+Math.random()*27;const s=.25+Math.random()*1.1;const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:Tex.glow,color:i%4?0x65dfc8:0xc69cff,transparent:true,opacity:.55,depthWrite:false}));sp.position.set(FOREST.x+Math.cos(a)*r,1+Math.random()*5,FOREST.z+Math.sin(a)*r);sp.scale.set(s,s,s);scene.add(sp)}

// pond
const pond=new THREE.Mesh(new THREE.CircleGeometry(POND.r,48),new THREE.MeshPhysicalMaterial({color:0x1a7287,emissive:0x0a3f55,emissiveIntensity:.7,roughness:.18,metalness:.45,transparent:true,opacity:.92}));pond.rotation.x=-Math.PI/2;pond.position.set(POND.x,.12,POND.z);scene.add(pond);

// ruins
const ruinStone=matFrom(Tex.stoneLight,{roughness:.82});
for(let i=0;i<18;i++){const a=i/18*Math.PI*2,r=6+Math.random()*17,x=RUINS.x+Math.cos(a)*r,z=RUINS.z+Math.sin(a)*r;const h=1.5+Math.random()*4.5;if(i%3===0){cylinder(.7,h,ruinStone,x,h/2,z,10);for(let k=0;k<2;k++)cylinder(.9,.25,ruinStone,x,h+k*.8,z,10)}}
for(let i=0;i<10;i++){const x=RUINS.x+(Math.random()-0.5)*28,z=RUINS.z+(Math.random()-0.5)*24;box(2+Math.random()*3,.55+Math.random()*1.2,1.1,ruinStone,x,.3,z)}

// wardstone and grove heart
function questObject(pos,color){const ring=new THREE.Mesh(new THREE.RingGeometry(1.2,1.45,32),new THREE.MeshBasicMaterial({map:Tex.runeRing,map:Tex.runeRing,color,transparent:true,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.set(pos.x,.18,pos.z);scene.add(ring);return ring}
const wardRing=questObject(WARDSTONE_POS,0xffd68a);const groveRing=questObject(GROVE_HEART_POS,0x78f4df);

// NPC
const maren=new THREE.Group();const npcStone=new THREE.MeshStandardMaterial({color:0x263f48,roughness:.7});
const npcHead=new THREE.Mesh(new THREE.SphereGeometry(.38,16,12),new THREE.MeshStandardMaterial({color:0x8c6458,roughness:.8}));npcHead.position.y=1.65;
const npcBody=new THREE.Mesh(new THREE.CylinderGeometry(.42,.55,1.25,10),npcStone);npcBody.position.y=.85;maren.add(npcBody,npcHead);maren.position.set(MAREN_POS.x,0,MAREN_POS.z);maren.traverse(o=>{if(o.isMesh)o.castShadow=true});scene.add(maren);

// Player
const player=new THREE.Group();const armor=new THREE.MeshStandardMaterial({color:0x344c53,roughness:.45,metalness:.35});
const cape=new THREE.MeshStandardMaterial({color:0x6a4f67,roughness:.8,side:THREE.DoubleSide});
const body=new THREE.Mesh(new THREE.CapsuleGeometry(.42,.9,4,8),armor);body.position.y=1.25;const head=new THREE.Mesh(new THREE.SphereGeometry(.34,16,12),new THREE.MeshStandardMaterial({color:0xb28b78,roughness:.75}));head.position.y=2.15;const cloak=new THREE.Mesh(new THREE.ConeGeometry(.7,1.5,8,1,true),cape);cloak.position.set(0,.95,-.28);cloak.rotation.x=.1;player.add(body,head,cloak);player.position.set(PLAYER_START.x,0,PLAYER_START.z);player.traverse(o=>{if(o.isMesh)o.castShadow=true});scene.add(player);

// enemies
const enemies=[];for(let i=0;i<5;i++){const g=new THREE.Group();const dark=new THREE.MeshStandardMaterial({color:0x29223a,roughness:.55,emissive:0x4b225b,emissiveIntensity:.28});const shell=new THREE.Mesh(new THREE.IcosahedronGeometry(.75,1),dark);shell.position.y=.9;const eye=new THREE.Mesh(new THREE.SphereGeometry(.09,8,6),new THREE.MeshBasicMaterial({color:0xe38cff}));eye.position.set(0,1.05,.65);g.add(shell,eye);g.position.set(FOREST.x+(Math.random()-.5)*35,.1,FOREST.z+(Math.random()-.5)*35);g.traverse(o=>{if(o.isMesh)o.castShadow=true});g.userData={health:3,alive:true,phase:Math.random()*6};scene.add(g);enemies.push(g)}

const keys={};let move=new THREE.Vector2(),yaw=0,pitch=.48,vy=0,grounded=true,attackTimer=0,dodgeTimer=0,questStage=0,health=100;
const ray=new THREE.Raycaster();
addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='KeyE')interact();if(e.code==='Space'&&grounded){vy=8;grounded=false}if(e.code==='ShiftLeft')dodge()});addEventListener('keyup',e=>keys[e.code]=false);
let dragging=false,lastX=0,lastY=0;renderer.domElement.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0)attack();else{dragging=true;lastX=e.clientX;lastY=e.clientY}});addEventListener('pointerup',()=>dragging=false);addEventListener('pointermove',e=>{if(dragging||e.buttons===2){yaw-=e.movementX*.003;pitch=THREE.MathUtils.clamp(pitch-e.movementY*.002,.18,.85)}});

// touch joystick and controls
const joy=document.getElementById('joystick'),stick=document.getElementById('stick');let joyId=null;
joy.addEventListener('pointerdown',e=>{joyId=e.pointerId;joy.setPointerCapture(e.pointerId);joyMove(e)});joy.addEventListener('pointermove',e=>{if(e.pointerId===joyId)joyMove(e)});joy.addEventListener('pointerup',()=>{joyId=null;move.set(0,0);stick.style.transform='translate(0,0)'});
function joyMove(e){const r=joy.getBoundingRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=e.clientX-cx,dy=e.clientY-cy;const l=Math.hypot(dx,dy),m=38;if(l>m){dx*=m/l;dy*=m/l}stick.style.transform=`translate(${dx}px,${dy}px)`;move.set(dx/m,-dy/m)}
function attack(){if(attackTimer>0)return;attackTimer=.38;player.rotation.y=yaw+Math.PI;let hit=false;enemies.forEach(en=>{if(!en.userData.alive)return;const d=player.position.distanceTo(en.position);if(d<3.2){en.userData.health--;hit=true;if(en.userData.health<=0){en.userData.alive=false;en.visible=false;questStage=Math.max(questStage,1)}}});if(hit)toast('Blight severed','Aether purifies the grove')}
function dodge(){if(dodgeTimer>0)return;dodgeTimer=.65}
document.getElementById('attack').addEventListener('pointerdown',e=>{e.preventDefault();attack()});document.getElementById('jump').addEventListener('pointerdown',e=>{e.preventDefault();if(grounded){vy=8;grounded=false}});document.getElementById('dodge').addEventListener('pointerdown',e=>{e.preventDefault();dodge()});

function interact(){const d=player.position.distanceTo(maren.position);if(d<3){if(questStage===0){questStage=1;toast('Quest updated','The grove heart calls');document.getElementById('objective').textContent='Cleanse the blight and reach the Grove Heart'}}}

// gamepad
let gamepadMove=new THREE.Vector2();

// minimap
const map=document.getElementById('mapCanvas'),mctx=map.getContext('2d');const mapImg=Tex.map.canvas;
function drawMap(){const w=map.width,h=map.height;mctx.clearRect(0,0,w,h);mctx.save();mctx.beginPath();mctx.arc(w/2,h/2,w/2,0,7);mctx.clip();mctx.translate(w/2,h/2);mctx.rotate(yaw);const scale=.86;const ext=105;const sx=w/(ext*2)*scale;mctx.drawImage(mapImg,-105*sx,-105*sx,210*sx,210*sx);mctx.translate(-player.position.x*sx, -player.position.z*sx);
  mctx.fillStyle='#fff';mctx.beginPath();mctx.moveTo(0,-13);mctx.lineTo(7,8);mctx.lineTo(0,5);mctx.lineTo(-7,8);mctx.closePath();mctx.fill();mctx.restore();mctx.strokeStyle='rgba(255,255,255,.35)';mctx.beginPath();mctx.arc(w/2,h/2,w/2-2,0,7);mctx.stroke();}

function toast(small,name){const t=document.getElementById('toast');document.querySelector('#toast small').textContent=small;document.getElementById('toastName').textContent=name;t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('show'),2600)}

const clock=new THREE.Clock();camera.position.set(0,7,18);
function animate(){requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.05),t=clock.elapsedTime;
  const gp=navigator.getGamepads?.()[0];let dx=0,dz=0;if(gp){dx+=gp.axes[0]||0;dz+=gp.axes[1]||0;if(gp.buttons[0]?.pressed&&grounded){vy=8;grounded=false}if(gp.buttons[1]?.pressed)dodge();if(gp.buttons[2]?.pressed)attack()}
  dx+=keys.KeyD?1:keys.ArrowRight?1:0;dx-=keys.KeyA?1:keys.ArrowLeft?1:0;dz+=keys.KeyS?1:keys.ArrowDown?1:0;dz-=keys.KeyW?1:keys.ArrowUp?1:0;dz+=move.y;dx+=move.x;
  const len=Math.hypot(dx,dz);if(len>.08){dx/=Math.max(1,len);dz/=Math.max(1,len);const speed=dodgeTimer>0?13:6.2;const sin=Math.sin(yaw),cos=Math.cos(yaw);const vx=(dx*cos-dz*sin)*speed,vz=(dx*sin+dz*cos)*speed;player.position.x+=vx*dt;player.position.z+=vz*dt;player.rotation.y=Math.atan2(vx,vz);}
  player.position.x=THREE.MathUtils.clamp(player.position.x,-78,78);player.position.z=THREE.MathUtils.clamp(player.position.z,-78,78);
  if(!grounded){vy-=20*dt;player.position.y+=vy*dt;if(player.position.y<=0){player.position.y=0;vy=0;grounded=true}}if(dodgeTimer>0)dodgeTimer-=dt;if(attackTimer>0)attackTimer-=dt;
  enemies.forEach((en,i)=>{if(!en.userData.alive)return;const d=en.position.distanceTo(player.position);if(d<15){const dir=player.position.clone().sub(en.position).setY(0).normalize();en.position.addScaledVector(dir,dt*(d<1.8?0:1.6));en.lookAt(player.position.x,en.position.y,player.position.z);en.position.y=.1+Math.sin(t*3+en.userData.phase)*.08;if(d<1.2){health-=dt*14;document.getElementById('health').firstElementChild.style.width=Math.max(0,health)+'%';if(health<=0){health=100;player.position.set(PLAYER_START.x,0,PLAYER_START.z)}}}});
  wardRing.rotation.z=t*.35;groveRing.rotation.z=-t*.25;
  const distToGrove=player.position.distanceTo(new THREE.Vector3(GROVE_HEART_POS.x,0,GROVE_HEART_POS.z));if(distToGrove<4&&questStage>0){questStage=2;document.getElementById('objective').textContent='Grove Heart restored';toast('SANCTUARY RESTORED','Gloamcap Grove awakens')}
  const interactEl=document.getElementById('interaction');interactEl.classList.toggle('show',player.position.distanceTo(maren.position)<3);
  const target=new THREE.Vector3(player.position.x,player.position.y+1.4,player.position.z);const dist=8.5+pitch*2;const camOff=new THREE.Vector3(Math.sin(yaw)*dist,dist*pitch+3.5,Math.cos(yaw)*dist);camera.position.lerp(target.clone().add(camOff),1-Math.pow(.001,dt));camera.lookAt(target);
  drawMap();composer.render();
}
function resize(){camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);composer.setSize(innerWidth,innerHeight)}addEventListener('resize',resize);
setTimeout(()=>document.getElementById('loading').classList.add('done'),700);toast('ENTERED','Sanctuary of Aelthir');animate();
