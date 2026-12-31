import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';

// Visual-only magical forest dressing. Every prop added here sits outside the
// playable trail lane and has no collision, trigger, or camera side effects.
export function buildMagicalForest(ctx){
  const {forest,portalRig,materials,mat,makeMesh,setShadow,isMobileQuality,pathCurve,pathDistance,streamCurve1,streamCurve2,groundMat,maxAnisotropy=8,contactShadowTexture,applyMicroDetail}=ctx;
  const micro=typeof applyMicroDetail==='function'?applyMicroDetail:()=>{};
  const TEX_SIZE=512;
  const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
  const lerp=(a,b,t)=>a+(b-a)*t;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};

  function makeRng(seed){
    let t=seed>>>0;
    return()=>{t+=0x6D2B79F5;let x=t;x=Math.imul(x^x>>>15,x|1);x^=x+Math.imul(x^x>>>7,x|61);return((x^x>>>14)>>>0)/4294967296};
  }
  const R=makeRng(947213);
  const rr=(a=1,b)=>b===undefined?R()*a:a+R()*(b-a);
  const pick=list=>list[Math.floor(R()*list.length)];
  const mid=isMobileQuality;

  // -------------------------------------------------------------------------
  // Tileable procedural texture helpers (no external image assets).
  // -------------------------------------------------------------------------
  function hash2(x,y,seed=0){
    let n=Math.imul(x|0,374761393)+Math.imul(y|0,668265263)+Math.imul(seed|0,362437);
    n=Math.imul(n^(n>>>13),1274126177);
    return((n^(n>>>16))>>>0)/4294967295;
  }
  function vnoise(x,y,seed,px,py){
    const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi;
    const x0=((xi%px)+px)%px,x1=(((xi+1)%px)+px)%px,y0=((yi%py)+py)%py,y1=(((yi+1)%py)+py)%py;
    const u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf);
    const a=hash2(x0,y0,seed),b=hash2(x1,y0,seed),c=hash2(x0,y1,seed),d=hash2(x1,y1,seed);
    return lerp(lerp(a,b,u),lerp(c,d,u),v);
  }
  function tfbm(u,v,px,py,seed,oct=4){
    let amp=.5,sum=0,norm=0,fx=px,fy=py;
    for(let o=0;o<oct;o++){sum+=vnoise(u*fx,v*fy,seed+o*31,fx,fy)*amp;norm+=amp;amp*=.5;fx*=2;fy*=2}
    return sum/norm;
  }
  const canvasTex=(canvas,srgb=true)=>{
    const t=new THREE.CanvasTexture(canvas);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
    t.anisotropy=Math.max(1,maxAnisotropy||1);t.needsUpdate=true;return t;
  };
  function generateMaps(size,sample,srgb=true){
    const cA=document.createElement('canvas'),cR=document.createElement('canvas'),cB=document.createElement('canvas');
    cA.width=cA.height=cR.width=cR.height=cB.width=cB.height=size;
    const xA=cA.getContext('2d'),xR=cR.getContext('2d'),xB=cB.getContext('2d');
    const iA=xA.createImageData(size,size),iR=xR.createImageData(size,size),iB=xB.createImageData(size,size);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const s=sample((x+.5)/size,(y+.5)/size),i=(y*size+x)*4;
      iA.data[i]=clamp(s[0],0,255);iA.data[i+1]=clamp(s[1],0,255);iA.data[i+2]=clamp(s[2],0,255);iA.data[i+3]=255;
      const rv=clamp(s[3],0,255);iR.data[i]=iR.data[i+1]=iR.data[i+2]=rv;iR.data[i+3]=255;
      const bv=clamp(s[4],0,255);iB.data[i]=iB.data[i+1]=iB.data[i+2]=bv;iB.data[i+3]=255;
    }
    xA.putImageData(iA,0,0);xR.putImageData(iR,0,0);xB.putImageData(iB,0,0);
    return {map:canvasTex(cA,srgb),roughnessMap:canvasTex(cR,false),bumpMap:canvasTex(cB,false)};
  }
  function weather(material,maps,{bump=.09,color='#ffffff',microKind='mineral',microRepeat=16,microStrength=.36,microRough=.4}={}){
    material.map=maps.map;material.roughnessMap=maps.roughnessMap;material.bumpMap=maps.bumpMap;
    material.bumpScale=bump;material.roughness=1;material.metalness=0;material.color.set(color);
    micro(material,microKind,microRepeat,microStrength,microRough);material.needsUpdate=true;
    return material;
  }

  const barkMaps=generateMaps(TEX_SIZE,(u,v)=>{
    const warp=tfbm(u,v,3,3,41,2)-.5;
    const ridge=1-Math.abs(tfbm(u+warp*.16,v*.52,10,6,47,3)*2-1);
    const fine=tfbm(u,v,44,36,53,2);
    const moss=smooth(54,78,tfbm(u,v,5,4,59,3)*100);
    const lichen=smooth(68,84,tfbm(u,v,14,11,67,2)*100);
    const base=22+ridge*36+fine*17;
    let r=base*1.22+10,g=base*.99+7,b=base*.76+3;
    r+=ridge*ridge*17;g+=ridge*ridge*13;b+=ridge*ridge*7;
    r=lerp(r,30,moss*.68);g=lerp(g,74,moss*.68);b=lerp(b,50,moss*.68);
    r=lerp(r,108,lichen*.22);g=lerp(g,126,lichen*.22);b=lerp(b,106,lichen*.22);
    const ro=176+(1-ridge)*42+moss*18;
    return [r,g,b,ro,114+ridge*104+fine*26-moss*14];
  });
  const groundMaps=generateMaps(TEX_SIZE,(u,v)=>{
    const clump=tfbm(u,v,6,6,71,3),blade=tfbm(u,v,28,28,73,2),soil=tfbm(u,v,5,5,79,3),fine=tfbm(u,v,52,52,83,2);
    let r=18+clump*23,g=34+clump*37+blade*10,b=29+clump*21;
    const dirt=smooth(58,76,soil*100);
    r=lerp(r,55,dirt*.32);g=lerp(g,54,dirt*.32);b=lerp(b,41,dirt*.32);
    const fleck=fine>.68?10:0;
    r+=fleck;g+=fleck*1.3;b+=fleck*.6;
    return [r,g,b,194+clump*24,110+clump*62+blade*40+fine*18];
  });
  const trailMaps=generateMaps(TEX_SIZE,(u,v)=>{
    const clump=tfbm(u,v,5,5,91,3),peb=tfbm(u,v,18,18,97,2),grit=tfbm(u,v,50,50,101,2),stone=smooth(55,72,tfbm(u,v,13,13,103,3)*100),moss=smooth(62,79,tfbm(u,v,7,7,107,3)*100);
    let base=108+clump*34;
    let r=base+18,g=base+4,b=base-13;
    if(stone>0){r=lerp(r,146+peb*26,stone*.5);g=lerp(g,141+peb*24,stone*.5);b=lerp(b,128+peb*22,stone*.5)}
    r=lerp(r,88,moss*.34);g=lerp(g,102,moss*.34);b=lerp(b,80,moss*.34);
    return [r+grit*10,g+grit*9,b+grit*8,190+clump*28,124+clump*46+peb*32+stone*22-moss*12];
  });
  const stoneMaps=generateMaps(TEX_SIZE,(u,v)=>{
    const cloud=tfbm(u,v,5,5,113,3),fine=tfbm(u,v,40,40,127,2),ridge=1-Math.abs(tfbm(u,v,8,8,131,3)*2-1);
    const crack=Math.pow(ridge,10)>.62?1:0,moss=smooth(60,78,tfbm(u,v,6,5,137,3)*100),lichen=smooth(68,84,tfbm(u,v,17,15,139,2)*100);
    let base=65+cloud*40+fine*14-ridge*17;
    let r=base*.93,g=base*.99,b=base*.94;
    r=lerp(r,42,moss*.55);g=lerp(g,81,moss*.55);b=lerp(b,57,moss*.55);
    r=lerp(r,116,lichen*.25);g=lerp(g,127,lichen*.25);b=lerp(b,108,lichen*.25);
    if(crack){r*=.55;g*=.57;b*=.6}
    return [r,g,b,204+cloud*26,105+cloud*58+ridge*48+fine*20-crack*30];
  });
  const woodMaps=generateMaps(TEX_SIZE,(u,v)=>{
    const warp=tfbm(u,v,3,3,149,2)-.5,grain=tfbm(u+warp*.08,v*.25,5,24,151,3),fine=tfbm(u,v,36,30,157,2),knot=tfbm(u,v,9,6,163,2);
    const seam=Math.min(...[.25,.5,.75].map(s=>Math.abs(u-s)));
    const seamDark=1-smooth(0,.025,seam);
    let base=60+grain*46+fine*16+knot*8;
    let r=base*1.27+18,g=base*.96+8,b=base*.65+2;
    const damp=1-seamDark*.55;r*=damp;g*=damp;b*=damp;
    return [r,g,b,196+fine*26,108+grain*68+fine*34-seamDark*34];
  });
  const roofMaps=generateMaps(TEX_SIZE,(u,v)=>{
    const row=Math.floor(v*6),tx=u*4+(row%2)*.5,fu=tx-Math.floor(tx),fv=v*6-row;
    const edge=1-smooth(0,.10,Math.min(Math.min(fu,1-fu)*.85,Math.min(fv,1-fv)*.55));
    const cloud=tfbm(u,v,5,5,173,3),fine=tfbm(u,v,30,30,179,2);
    let base=38+cloud*28+fine*12;
    let r=base*.72,g=base*.95,b=base*1.06;
    const moss=smooth(64,80,tfbm(u,v,8,7,181,3)*100);
    r=lerp(r,44,moss*.4);g=lerp(g,72,moss*.4);b=lerp(b,58,moss*.4);
    r*=1-edge*.55;g*=1-edge*.55;b*=1-edge*.55;
    return [r,g,b,204+fine*24,86+cloud*52+fine*34+edge*110];
  });
  const plasterMaps=generateMaps(TEX_SIZE,(u,v)=>{
    const cloud=tfbm(u,v,4,4,191,3),stain=tfbm(u,v,9,9,193,2),fine=tfbm(u,v,44,44,197,2);
    let base=112+cloud*52+fine*15;
    let r=base*1.08+10,g=base*.92+8,b=base*.72+2;
    const grime=smooth(62,82,stain*100);
    r=lerp(r,72,grime*.38);g=lerp(g,82,grime*.38);b=lerp(b,65,grime*.38);
    return [r,g,b,218+fine*20,116+cloud*46+fine*22+grime*30];
  });

  // -------------------------------------------------------------------------
  // Materials (applied to existing shared entries too, so portal and props match).
  // -------------------------------------------------------------------------
  // Texture tiling. The trail ribbon carries its own packed V coordinate.
  for(const k of ['map','roughnessMap','bumpMap']){
    barkMaps[k].repeat.set(2,3);stoneMaps[k].repeat.set(2,2);
    woodMaps[k].repeat.set(1.5,1.5);roofMaps[k].repeat.set(2,1.4);plasterMaps[k].repeat.set(1.4,1.4);
  }
  const groundRepeatMaps={};
  for(const k of ['map','roughnessMap','bumpMap']){
    const t=groundMaps[k].clone();t.repeat.set(38,38);t.needsUpdate=true;groundRepeatMaps[k]=t;
  }
  weather(materials.bark,barkMaps,{bump:.13,color:'#f2e9dd'});
  weather(materials.barkLight,barkMaps,{bump:.11,color:'#d9c2a8'});
  weather(materials.barkDeep,barkMaps,{bump:.12,color:'#9c968f'});
  weather(materials.stone,stoneMaps,{bump:.1,color:'#c6d0c4'});
  weather(materials.stone2,stoneMaps,{bump:.1,color:'#aab8ac'});
  weather(materials.moss,groundMaps,{bump:.08,color:'#7fa77f'});
  weather(groundMat,groundRepeatMaps,{bump:.07,color:'#b9c9b4'});
  groundMat.roughness=1;
  const PATH_Y=.105;

  const woodMat=new THREE.MeshStandardMaterial({map:woodMaps.map,roughnessMap:woodMaps.roughnessMap,bumpMap:woodMaps.bumpMap,bumpScale:.07,roughness:1,metalness:0,color:'#d1ad84'});
  const woodDark=new THREE.MeshStandardMaterial({map:woodMaps.map,roughnessMap:woodMaps.roughnessMap,bumpMap:woodMaps.bumpMap,bumpScale:.07,roughness:1,metalness:0,color:'#7c6550'});
  const ropeMat=new THREE.MeshStandardMaterial({color:'#6e5a3d',roughness:.95});
  const ironMat=new THREE.MeshStandardMaterial({color:'#20272b',roughness:.42,metalness:.78});
  const roofMat=new THREE.MeshStandardMaterial({map:roofMaps.map,roughnessMap:roofMaps.roughnessMap,bumpMap:roofMaps.bumpMap,bumpScale:.08,roughness:1,metalness:0,color:'#86a0a4'});
  const plasterMat=new THREE.MeshStandardMaterial({map:plasterMaps.map,roughnessMap:plasterMaps.roughnessMap,bumpMap:plasterMaps.bumpMap,bumpScale:.05,roughness:1,metalness:0,color:'#d8c7a2'});
  const barkMat=materials.bark, paleBark=materials.barkLight;
  const trailMat=new THREE.MeshStandardMaterial({map:trailMaps.map,roughnessMap:trailMaps.roughnessMap,bumpMap:trailMaps.bumpMap,bumpScale:.085,roughness:1,metalness:0,color:'#f6f1e6',vertexColors:true});
  const runeCyan=mat('#74f5ff',.24,.15,{emissive:'#1cc7ff',emissiveIntensity:2.6});
  const runeLilac=mat('#cbb7ff',.28,.12,{emissive:'#7655ff',emissiveIntensity:2.1});
  const warmIron=new THREE.MeshStandardMaterial({color:'#4c3728',roughness:.55,metalness:.55});

  // -------------------------------------------------------------------------
  // Alpha-tested foliage atlases and soft glow sprites.
  // -------------------------------------------------------------------------
  function drawLeaf(g,x,y,len,wid,ang,h,s,l){
    g.save();g.translate(x,y);g.rotate(ang);
    const grad=g.createLinearGradient(-len*.5,0,len*.5,0);
    grad.addColorStop(0,`hsl(${h},${s}%,${Math.max(12,l-12)}%)`);
    grad.addColorStop(.55,`hsl(${h},${s}%,${l}%)`);
    grad.addColorStop(1,`hsl(${h+6},${s+4}%,${Math.min(74,l+9)}%)`);
    g.fillStyle=grad;g.beginPath();g.moveTo(-len*.5,0);
    g.bezierCurveTo(-len*.18,-wid,len*.32,-wid,len*.5,0);
    g.bezierCurveTo(len*.3,wid,-len*.18,wid,-len*.5,0);g.fill();
    g.strokeStyle=`hsla(${h},${s}%,${Math.max(8,l-22)}%,.62)`;g.lineWidth=Math.max(.55,len*.032);
    g.beginPath();g.moveTo(-len*.44,0);g.lineTo(len*.42,0);g.stroke();
    for(let k=-1;k<=1;k++){
      if(k===0)continue;
      g.strokeStyle=`hsla(${h},${s}%,${Math.max(8,l-18)}%,.34)`;g.lineWidth=Math.max(.4,len*.02);
      g.beginPath();g.moveTo(k*len*.1,0);g.lineTo(k*len*.22,-wid*.62);g.moveTo(k*len*.1,0);g.lineTo(k*len*.22,wid*.62);g.stroke();
    }
    g.restore();
  }
  function canopyTexture(seed){
    const S=256,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),q=makeRng(seed*977+17);
    g.lineCap='round';
    const lobes=[];
    for(let k=0;k<7;k++){
      const a=k/7*Math.PI*2+q()*.55,r=46+q()*30,lx=128+Math.cos(a)*r,ly=128+Math.sin(a)*r;
      lobes.push({x:lx,y:ly,a});
      g.strokeStyle=`hsla(${118+q()*28},32%,${17+q()*11}%,.9)`;g.lineWidth=2+q()*2.6;
      g.beginPath();g.moveTo(128,128);g.quadraticCurveTo(128+Math.cos(a+.4)*r*.55,128+Math.sin(a+.4)*r*.55,lx,ly);g.stroke();
    }
    lobes.push({x:128,y:128,a:q()*6});
    for(let i=0;i<150;i++){
      const lobe=lobes[Math.floor(q()*lobes.length)],a=lobe.a+(q()-.5)*2.2,rad=Math.sqrt(q())*41;
      const x=lobe.x+Math.cos(a)*rad,y=lobe.y+Math.sin(a)*rad;
      if(x<9||x>S-9||y<9||y>S-9)continue;
      const len=19+q()*21,wid=len*(.35+q()*.16),ang=a+(q()-.5)*1.5+Math.PI/2;
      const h=98+q()*46,s=36+q()*25,l=19+Math.pow(q(),1.6)*29;
      drawLeaf(g,x,y,len,wid,ang,h,s,l);
    }
    return canvasTex(c,true);
  }
  function fernTexture(seed){
    const S=256,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),q=makeRng(seed*613+5);
    const bx=128,by=252;
    for(let f=0;f<8;f++){
      const spread=(f/7-.5)*1.85+q()*.12,dist=205+q()*33;
      const dx=Math.sin(spread),dy=-Math.cos(spread);
      const hh=100+q()*34,ss=38+q()*22,ll=25+q()*18;
      g.strokeStyle=`hsl(${hh},${ss}%,${ll-8}%)`;g.lineWidth=2.1;
      g.beginPath();g.moveTo(bx,by);g.lineTo(bx+dx*dist,by+dy*dist);g.stroke();
      for(let i=2;i<25;i++){
        const t=i/26,px=bx+dx*dist*t,py=by+dy*dist*t;
        const llocal=31*Math.sin(t*Math.PI*.92)+6,ww=Math.max(2.2,llocal*.29);
        for(const side of [-1,1]){
          const ang=spread+side*(.92+.22*Math.sin(t*Math.PI))+ (q()-.5)*.13;
          const len=llocal*(1-.22*t),ox=Math.cos(ang)*len*.46,oy=Math.sin(ang)*len*.46;
          drawLeaf(g,px+ox,py+oy,len,ww,ang,hh+6,ss+5,ll+(side>0?4:-3)+t*8);
        }
      }
      drawLeaf(g,bx+dx*dist,by+dy*dist,13,4.5,spread,hh+5,ss+4,ll+10);
    }
    return canvasTex(c,true);
  }
  function grassTexture(seed){
    const S=256,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),q=makeRng(seed*337+9);
    for(let i=0;i<42;i++){
      const bx=128+(q()-.5)*130,by=254,len=120+q()*124,lean=(q()-.5)*.72,dx=Math.sin(lean)*len,dy=-Math.cos(lean)*len;
      const w=2.2+q()*2.8,h=98+q()*48,s=38+q()*25,l=24+q()*24;
      g.fillStyle=`hsl(${h},${s}%,${l}%)`;
      g.beginPath();g.moveTo(bx-w,by);
      g.quadraticCurveTo(bx+dx*.28-w*.5,by+dy*.58,bx+dx,by+dy);
      g.quadraticCurveTo(bx+dx*.3+w*.55,by+dy*.56,bx+w,by);g.fill();
    }
    for(let i=0;i<8;i++){
      const bx=128+(q()-.5)*80,top=50+q()*75,x=bx+(q()-.5)*22;
      g.strokeStyle=`hsla(${100+q()*40},40%,${44+q()*18}%,.8)`;g.lineWidth=1.4;
      g.beginPath();g.moveTo(bx,252);g.quadraticCurveTo(bx+(x-bx)*.4,150,x,top);g.stroke();
      g.fillStyle=`hsl(${88+q()*22},54%,${52+q()*16}%)`;g.beginPath();g.ellipse(x,top-4,3.2,7,q()*2,0,Math.PI*2);g.fill();
    }
    return canvasTex(c,true);
  }
  function wingTexture(seed){
    const S=96,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),q=makeRng(seed*811+7);
    g.clearRect(0,0,S,S);
    const grd=g.createRadialGradient(8,48,4,40,48,52);
    grd.addColorStop(0,'rgba(255,255,255,.45)');grd.addColorStop(.45,'rgba(224,250,255,.95)');grd.addColorStop(1,'rgba(126,204,244,.86)');
    g.fillStyle=grd;g.beginPath();g.moveTo(4,48);
    g.bezierCurveTo(18,8,66,2,90,22);g.bezierCurveTo(98,44,72,72,35,80);g.bezierCurveTo(20,84,8,68,4,48);g.fill();
    g.strokeStyle='rgba(18,50,72,.72)';g.lineWidth=3.2;g.stroke();
    g.strokeStyle='rgba(25,67,98,.42)';g.lineWidth=1.4;
    for(let i=0;i<4;i++){g.beginPath();g.moveTo(7,48);g.quadraticCurveTo(36,26+i*13,84-i*6,20+i*16);g.stroke()}
    g.fillStyle='rgba(255,255,255,.9)';
    for(let i=0;i<8;i++){const x=22+q()*56,y=24+q()*42,r=1.2+q()*2.2;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
    return canvasTex(c,true);
  }
  function glowTexture(){
    const S=128,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d');
    const grd=g.createRadialGradient(64,64,0,64,64,64);
    grd.addColorStop(0,'rgba(255,255,255,1)');grd.addColorStop(.22,'rgba(255,255,255,.9)');
    grd.addColorStop(.5,'rgba(190,244,255,.36)');grd.addColorStop(1,'rgba(90,190,230,0)');
    g.fillStyle=grd;g.fillRect(0,0,S,S);return canvasTex(c,true);
  }
  function mistTexture(seed){
    const S=256,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),q=makeRng(seed*419+13);
    for(let i=0;i<26;i++){
      const x=48+q()*160,y=84+q()*90,r=26+q()*58;
      const grd=g.createRadialGradient(x,y,0,x,y,r);
      grd.addColorStop(0,`rgba(210,246,250,${.055+q()*.06})`);grd.addColorStop(.55,'rgba(150,224,235,.035)');grd.addColorStop(1,'rgba(100,190,210,0)');
      g.fillStyle=grd;g.beginPath();g.ellipse(x,y,r,r*(.55+q()*.3),q()*3,0,Math.PI*2);g.fill();
    }
    return canvasTex(c,true);
  }
  const leafTexA=canopyTexture(11),leafTexB=canopyTexture(29);
  const fernTex=fernTexture(17),grassTex=grassTexture(23),wingTexCyan=wingTexture(31),wingTexViolet=wingTexture(43),wingTexRose=wingTexture(59);
  const glowTex=glowTexture(),mistTexA=mistTexture(71),mistTexB=mistTexture(83);

  // -------------------------------------------------------------------------
  // Instanced vegetation collectors: all cards share one draw call per type.
  // -------------------------------------------------------------------------
  const leafListA=[],leafListB=[],grassList=[],fernList=[];
  const rockList=[],mossRockList=[],trailStoneList=[],mossClumpList=[];
  const leafTints=['#ffffff','#c9f0d4','#b6e8d8','#d6e4a8','#a8dccb','#cfeec0','#c2e8e0'];
  const leafTintsCool=['#e0fff5','#bfeade','#a9ded5','#dfe8b0','#a1d9ca'];
  function addLeafCluster(cx,cy,cz,radius,count=6,size=2.2,palette=leafTints,list=leafListA){
    for(let i=0;i<count;i++){
      const a=R()*Math.PI*2,el=(R()-.35)*1.2,rad=radius*(.15+Math.pow(R(),.6)*.8);
      const x=cx+Math.cos(a)*Math.cos(el)*rad,y=cy+Math.sin(el)*rad*.8,z=cz+Math.sin(a)*Math.cos(el)*rad;
      const s=size*(.72+R()*.55);
      list.push({x,y,z,sx:s,sy:s*(.68+R()*.32),rx:(R()-.5)*1.5,ry:R()*Math.PI*2,rz:(R()-.5)*1.2,color:palette[Math.floor(R()*palette.length)]});
    }
  }
  function addFern(x,z,scale=1,count=1){
    for(let i=0;i<count;i++){
      const a=R()*Math.PI*2,off=(i? R()*.35*scale:0);
      fernList.push({x:x+Math.cos(a)*off,y:.045,z:z+Math.sin(a)*off,rot:R()*Math.PI*2,scale:scale*(.72+R()*.55),color:pick(leafTints)});
    }
  }
  function addGrass(x,z,scale=1){
    grassList.push({x,y:.045,z,rot:R()*Math.PI*2,scale:scale*(.65+R()*.7),color:pick(leafTints)});
  }

  // -------------------------------------------------------------------------
  // Geometry helpers.
  // -------------------------------------------------------------------------
  function crossedCardGeometry(w,h,planes=2){
    const pos=[],uv=[],nor=[],idx=[];let base=0;
    for(let p=0;p<planes;p++){
      const a=p*Math.PI/planes,dx=Math.cos(a)*w*.5,dz=-Math.sin(a)*w*.5,nx=Math.sin(a),nz=Math.cos(a);
      pos.push(-dx,0,-dz, dx,0,dz, dx,h,dz, -dx,h,-dz);
      nor.push(nx,0,nz, nx,0,nz, nx,0,nz, nx,0,nz);
      uv.push(0,0, 1,0, 1,1, 0,1);
      idx.push(base,base+1,base+2, base,base+2,base+3);base+=4;
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);return g;
  }
  function buildInstances(geo,material,list,{castShadow=false,receiveShadow=false,parent=forest}={}){
    if(!list.length)return null;
    const mesh=new THREE.InstancedMesh(geo,material,list.length),dummy=new THREE.Object3D(),col=new THREE.Color();
    list.forEach((o,i)=>{
      dummy.position.set(o.x,o.y,o.z);dummy.rotation.set(o.rx||0,o.ry??o.rot??0,o.rz||0);dummy.scale.set(o.sx??o.scale??1,o.sy??o.scale??1,o.sz??o.scale??1);dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
      if(o.color){col.set(o.color);mesh.setColorAt(i,col)}
    });
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    mesh.instanceMatrix.needsUpdate=true;mesh.frustumCulled=false;mesh.castShadow=castShadow;mesh.receiveShadow=receiveShadow;parent.add(mesh);return mesh;
  }
  function tubeAlong(points,r0,r1,radial=10,tubular=18,material=barkMat,parent=forest,{flare=0,uvU=2,uvV=6,cast=true,receive=true}={}){
    const curve=new THREE.CatmullRomCurve3(points,false,'catmullrom',.5);
    const frames=curve.computeFrenetFrames(tubular,false),pos=[],uv=[],idx=[];
    for(let i=0;i<=tubular;i++){
      const t=i/tubular,p=curve.getPointAt(t),N=frames.normals[Math.min(i,frames.normals.length-1)],B=frames.binormals[Math.min(i,frames.binormals.length-1)];
      let rad=lerp(r0,r1,Math.pow(t,.86));if(flare)rad*=1+Math.pow(1-t,4)*flare;
      const wob=1+Math.sin(t*17+radial)*.025;
      for(let j=0;j<=radial;j++){
        const a=j/radial*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a);
        pos.push(p.x+(N.x*ca+B.x*sa)*rad*wob,p.y+(N.y*ca+B.y*sa)*rad*wob,p.z+(N.z*ca+B.z*sa)*rad*wob);
        uv.push(j/radial*uvU,t*uvV);
      }
    }
    for(let i=0;i<tubular;i++)for(let j=0;j<radial;j++){
      const a=i*(radial+1)+j,b=a+radial+1;idx.push(a,b,a+1, b,b+1,a+1);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,material);mesh.castShadow=cast;mesh.receiveShadow=receive;parent.add(mesh);return {mesh,curve};
  }
  function curveRope(points,radius,material,parent=forest,radial=5,seg=24){
    const curve=new THREE.CatmullRomCurve3(points,false,'catmullrom',.5);
    const mesh=new THREE.Mesh(new THREE.TubeGeometry(curve,seg,radius,radial,false),material);mesh.castShadow=false;parent.add(mesh);return mesh;
  }
  function addBox(parent,w,h,d,material,x,y,z,rx=0,ry=0,rz=0,cast=true,receive=true){
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.rotation.set(rx,ry,rz);m.castShadow=cast;m.receiveShadow=receive;parent.add(m);return m;
  }
  function addCyl(parent,rt,rb,h,seg,material,x,y,z,rx=0,ry=0,rz=0,cast=true,receive=true){
    const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg),material);m.position.set(x,y,z);m.rotation.set(rx,ry,rz);m.castShadow=cast;m.receiveShadow=receive;parent.add(m);return m;
  }
  // Forest edge noise keeps every decorative prop out of the central walking lane.
  const pathSamples=pathCurve.getSpacedPoints(150);
  function trailDist(x,z){
    let best=1e9;
    for(let i=0;i<pathSamples.length;i++){const p=pathSamples[i],dx=x-p.x,dz=z-p.z,d=dx*dx+dz*dz;if(d<best)best=d}
    return Math.sqrt(best);
  }

  // -------------------------------------------------------------------------
  // Trail ribbon and soft forest-floor dressing.
  // -------------------------------------------------------------------------
  function buildTrail(){
    const segs=mid?150:220,tailSegs=14,across=mid?8:10,total=segs+tailSegs,pos=[],uv=[],col=[],idx=[];
    const cCenter=new THREE.Color('#f3e3cd'),cEdge=new THREE.Color('#7c9a85'),startPoint=pathCurve.getPointAt(0),tailLen=16;
    for(let i=0;i<=total;i++){
      const inTail=i<tailSegs,tailT=inTail?1-i/tailSegs:0,t=inTail?0:(i-tailSegs)/segs;
      const p=inTail?V(startPoint.x,startPoint.y,startPoint.z+tailT*tailLen):pathCurve.getPointAt(t),tan=pathCurve.getTangentAt(t),nx=-tan.z,nz=tan.x;
      const half=2.16+Math.sin(t*26)*.2+Math.sin(t*63)*.12;
      for(let j=0;j<=across;j++){
        const u=j/across*2-1,off=u*half+Math.sin(t*33+1.2)*.16;
        let y=PATH_Y-Math.abs(u)*.022+Math.sin(t*71+u*4)*.01;
        if(inTail)y=lerp(.022+.1*PATH_Y,y,1-Math.pow(tailT,1.2));
        pos.push(p.x+nx*off,y,p.z+nz*off);
        uv.push(j/across,(i/total)*27);
        const edge=Math.pow(Math.abs(u),3.0),varcol=.93+Math.sin((i+tailSegs)*.21+j)*.05;
        const c=cCenter.clone().lerp(cEdge,edge*.9).multiplyScalar(varcol);
        col.push(c.r,c.g,c.b);
      }
    }
    for(let i=0;i<total;i++)for(let j=0;j<across;j++){
      const a=i*(across+1)+j,b=a+across+1,c=a+1,d=b+1;
      idx.push(a,c,b, b,c,d);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    geo.setIndex(idx);geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,trailMat);mesh.receiveShadow=true;mesh.castShadow=false;mesh.renderOrder=1;forest.add(mesh);return mesh;
  }
  buildTrail();

  function scatterFloor(){
    const grassTarget=mid?420:820;
    for(let i=0;i<grassTarget;i++){
      const t=R(),p=pathCurve.getPointAt(t),tan=pathCurve.getTangentAt(t),side=R()<.5?-1:1,nx=-tan.z*side,nz=tan.x*side;
      const off=2.52+Math.pow(R(),.86)*5.8;
      const x=p.x+nx*off+(R()-.5)*.8,z=p.z+nz*off+(R()-.5)*.8;
      if(trailDist(x,z)<2.32)continue;
      addGrass(x,z,.7+R()*.65);
      if(R()<.28)addGrass(x+(R()-.5)*.35,z+(R()-.5)*.35,.6+R()*.55);
    }
    const fernTarget=mid?95:170;
    for(let i=0;i<fernTarget;i++){
      const t=R(),p=pathCurve.getPointAt(t),tan=pathCurve.getTangentAt(t),side=R()<.5?-1:1,nx=-tan.z*side,nz=tan.x*side;
      const off=2.92+Math.pow(R(),.9)*5.2,x=p.x+nx*off+(R()-.5)*.7,z=p.z+nz*off+(R()-.5)*.7;
      if(trailDist(x,z)<2.56)continue;
      addFern(x,z,.7+R()*.68,1+(R()<.35?1:0));
    }
    const bushTarget=mid?55:110;
    for(let i=0;i<bushTarget;i++){
      const t=R(),p=pathCurve.getPointAt(t),tan=pathCurve.getTangentAt(t),side=R()<.5?-1:1,nx=-tan.z*side,nz=tan.x*side;
      const off=2.82+R()*5.4,x=p.x+nx*off+(R()-.5)*.6,z=p.z+nz*off+(R()-.5)*.6;
      if(trailDist(x,z)<2.44)continue;
      addLeafCluster(x,.46+R()*.24,z,.4+R()*.5,2+(R()<.45?1:0),.62+R()*.42,R()<.3?leafTintsCool:leafTints,R()<.4?leafListB:leafListA);
    }
    const rockTarget=mid?36:64;
    for(let i=0;i<rockTarget;i++){
      const t=R(),p=pathCurve.getPointAt(t),tan=pathCurve.getTangentAt(t),side=R()<.5?-1:1,nx=-tan.z*side,nz=tan.x*side;
      const off=2.66+R()*4.8,x=p.x+nx*off+(R()-.5)*.4,z=p.z+nz*off+(R()-.5)*.4;
      if(trailDist(x,z)<2.42)continue;
      const s=.22+Math.pow(R(),1.7)*.95;
      (R()<.35?mossRockList:rockList).push({x,y:s*.22,z,rx:R()*3,ry:R()*6,rz:R()*.6,sx:s*(.9+R()*.7),sy:s*(.45+R()*.4),sz:s*(.8+R()*.5),color:pick(['#c8d2c6','#b3c2b6','#9eb1a8','#d4dfd2'])});
    }
    const clumpTarget=mid?50:90;
    for(let i=0;i<clumpTarget;i++){
      const t=R(),p=pathCurve.getPointAt(t),tan=pathCurve.getTangentAt(t),side=R()<.5?-1:1,nx=-tan.z*side,nz=tan.x*side;
      const off=2.72+R()*5.4,x=p.x+nx*off,z=p.z+nz*off;
      if(trailDist(x,z)<2.42)continue;
      const s=.28+R()*.55;
      mossClumpList.push({x,y:.02,z,rx:0,ry:R()*6,rz:0,sx:s*(1.2+R()*.8),sy:.07+R()*.05,sz:s*(1.0+R()*.7),color:pick(['#7da889','#6c977b','#8fb98e','#5f8a72'])});
    }
    const stoneTarget=mid?100:185;
    for(let i=0;i<stoneTarget;i++){
      const t=R(),p=pathCurve.getPointAt(t),tan=pathCurve.getTangentAt(t),side=R()<.5?-1:1,nx=-tan.z*side,nz=tan.x*side;
      const half=2.16+Math.sin(t*26)*.2,off=half*(.24+R()*.96);
      const x=p.x+nx*off+(R()-.5)*.24,z=p.z+nz*off+(R()-.5)*.24,s=.11+R()*.34;
      trailStoneList.push({x,y:PATH_Y+.006+R()*.012,z,rx:(R()-.5)*.05,ry:R()*6,rz:(R()-.5)*.05,sx:s*(1.1+R()*.9),sy:.055+R()*.08,sz:s*(.7+R()*.6),color:pick(['#c8c3b4','#aaa999','#b9b8a7','#d0c9b7','#98a394'])});
    }
  }
  scatterFloor();

  // -------------------------------------------------------------------------
  // Streams, pools, mist sheet and the right-hand cascade.
  // -------------------------------------------------------------------------
  const streamMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,
    uniforms:{uTime:{value:0}},
    vertexShader:`varying vec2 vUv; varying vec3 vWorld; void main(){vUv=uv; vec4 wp=modelMatrix*vec4(position,1.0);vWorld=wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}`,
    fragmentShader:`uniform float uTime; varying vec2 vUv; varying vec3 vWorld;
      void main(){
        float flow=vUv.y*30.0-uTime*2.0;
        float n1=sin(flow+sin(vUv.x*16.0+uTime*1.25)*1.7+sin(vWorld.x*.7+vWorld.z*.6)*.6);
        float n2=sin(vUv.x*62.0+flow*1.7+uTime*.8);
        float caustic=pow(max(0.0,.5+.5*n1*n2),3.6);
        float glint=pow(max(0.0,.5+.5*n1),9.0);
        float edge=smoothstep(0.0,.16,vUv.x)*(1.0-smoothstep(.84,1.0,vUv.x));
        vec3 deep=vec3(.015,.16,.22),shallow=vec3(.16,.56,.58),foam=vec3(.68,.95,.94);
        vec3 c=mix(deep,shallow,.36+.34*n1*.5+.16*caustic);
        c=mix(c,foam,caustic*.62+glint*.4);
        float alpha=edge*(.68+.16*n1*.5+caustic*.2);
        gl_FragColor=vec4(c,alpha);
      }`
  });
  const poolMaterial=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,side:THREE.DoubleSide,
    uniforms:{uTime:{value:0}},
    vertexShader:`varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`uniform float uTime; varying vec2 vUv;
      void main(){
        vec2 p=(vUv-.5)*2.0; float r=length(p); float a=atan(p.y,p.x);
        float rings=sin(r*24.0-uTime*2.0+a*2.0)*.5+.5;
        float caustic=pow(max(0.0,sin(p.x*22.0+uTime*.8+sin(p.y*15.0))*sin(p.y*27.0-uTime*1.1+sin(p.x*13.0))),2.2);
        float edge=smoothstep(1.0,.86,r);
        vec3 deep=vec3(.015,.15,.21),mid=vec3(.12,.52,.56),hi=vec3(.56,.9,.88);
        vec3 c=mix(deep,mid,.28+.35*rings+.22*caustic); c=mix(c,hi,caustic*.52);
        float alpha=edge*(.7+.18*rings*.5+.14*caustic);
        gl_FragColor=vec4(c,alpha);
      }`
  });
  const mistSprites=[];
  function addRibbon(curve,width,y,matr,seg=72,across=1){
    const pos=[],uv=[],idx=[];
    for(let i=0;i<=seg;i++){
      const t=i/seg,p=curve.getPointAt(t),tan=curve.getTangentAt(t),nx=-tan.z,nz=tan.x,nl=Math.hypot(nx,nz)||1;
      const half=width*(.88+.11*Math.sin(t*19+1.7))*.5;
      for(let j=0;j<=across;j++){
        const u=j/across-.5,off=u*2*half;
        pos.push(p.x+nx/nl*off,y+Math.sin(t*41+j)*.003,p.z+nz/nl*off);uv.push(j/across,t*18);
      }
    }
    for(let i=0;i<seg;i++)for(let j=0;j<across;j++){
      const a=i*(across+1)+j,b=a+across+1,c=a+1,d=b+1;idx.push(a,c,b,b,c,d);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,matr);mesh.renderOrder=2;forest.add(mesh);return mesh;
  }
  const bankMat=new THREE.MeshStandardMaterial({color:'#163334',roughness:.96});
  function addStream(curve,width){
    const bank=addRibbon(curve,width*1.5,-.008,bankMat,72,2);bank.receiveShadow=true;
    const water=addRibbon(curve,width,.021,streamMaterial,80,3);
    for(let i=0;i<42;i++){
      const t=(i+.5)/42,p=curve.getPointAt(t),tan=curve.getTangentAt(t),nx=-tan.z,nz=tan.x,nl=Math.hypot(nx,nz)||1,side=R()<.5?-1:1,off=(width*.5+.18+R()*.5)*side;
      const x=p.x+nx/nl*off,z=p.z+nz/nl*off,s=.16+R()*.42;
      (R()<.35?mossRockList:rockList).push({x,y:s*.2,z,rx:R()*3,ry:R()*6,rz:0,sx:s,sy:s*(.45+R()*.35),sz:s*(.8+R()*.5),color:pick(['#b9c8c0','#9fb6ad','#cdd8ce'])});
      if(R()<.38)addFern(x,z,.6+R()*.55,1);
      if(R()<.5)addGrass(x+.15,z+.1,.65+R()*.45);
    }
    return water;
  }
  addStream(streamCurve1,1.25);addStream(streamCurve2,1.15);
  const pondSpecs=[{x:-8,z:-2,r:4.2},{x:-10,z:-36,r:3.7},{x:14,z:-18,r:4.0},{x:16,z:18,r:3.5}];
  for(const pond of pondSpecs){
    const disc=new THREE.Mesh(new THREE.CircleGeometry(pond.r,42),poolMaterial);disc.rotation.x=-Math.PI/2;disc.position.set(pond.x,.04,pond.z);disc.scale.set(1,.86,1);disc.renderOrder=2;forest.add(disc);
    for(let i=0;i<19;i++){
      const a=i/19*Math.PI*2+R()*.25,rad=pond.r*(.93+R()*.24),x=pond.x+Math.cos(a)*rad,z=pond.z+Math.sin(a)*rad*1.16,s=.22+R()*.7;
      (R()<.45?mossRockList:rockList).push({x,y:s*.22,z,rx:R()*3,ry:R()*6,rz:R()*.5,sx:s*1.15,sy:s*(.45+R()*.35),sz:s,color:pick(['#c4d0c5','#a6b8ae','#8fa79d','#d2ddd1'])});
      if(i%3===0)addFern(x+Math.cos(a)*.5,z+Math.sin(a)*.5,.65+R()*.45,1);
      if(i%2===0)addGrass(x-R()*1.1,z+(R()-.5)*1.2,.62+R()*.4);
    }
    const mistMat=new THREE.SpriteMaterial({map:mistTexA,color:'#9fe6e3',transparent:true,opacity:.23,depthWrite:false,blending:THREE.AdditiveBlending});
    const mist=new THREE.Sprite(mistMat);mist.position.set(pond.x,1.2,pond.z);mist.scale.set(pond.r*2.4,pond.r*1.1,1);forest.add(mist);
    mistSprites.push({sprite:mist,base:mist.position.clone(),phase:R()*6,speed:.12+R()*.1,amp:.6+R()*.5});
  }

  // Gradient canopy backdrop inside the forest (hidden automatically in the sky realm).
  const forestSkyMat=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,fog:false,
    uniforms:{uTime:{value:0}},
    vertexShader:`varying vec3 vDir; void main(){vDir=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`uniform float uTime; varying vec3 vDir;
      float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      void main(){
        vec3 d=normalize(vDir);
        float h=clamp(d.y*.5+.5,0.0,1.0);
        vec3 top=vec3(.0012,.0024,.009),horizon=vec3(.0065,.015,.042),mid=vec3(.002,.006,.019);
        vec3 c=mix(horizon,mid,smoothstep(.32,.62,h));c=mix(c,top,smoothstep(.56,.98,h));
        vec3 towardPortal=normalize(vec3(-.02,.1,-1.0));
        float glow=pow(max(0.0,dot(normalize(vec3(d.x,d.y+.05,d.z)),towardPortal)),5.0);
        c+=vec3(.006,.018,.04)*glow;
        float violet=pow(max(0.0,1.0-abs(d.y+.02)*2.4),3.0);
        c+=vec3(.011,.004,.026)*violet;
        float veil=sin(d.x*11.0+d.z*7.0+uTime*.05)*.5+.5;
        c+=vec3(.0015,.003,.008)*veil*(1.0-h*.45);
        vec2 sp=vec2(atan(d.z,d.x)*20.0,asin(clamp(d.y,-1.0,1.0))*40.0);
        vec2 cell=floor(sp),f=fract(sp)-.5;
        float rnd=hash21(cell),jitter=hash21(cell+3.1);
        float star=step(.952,rnd)*smoothstep(.24,.02,length(f+(jitter-.5)*.55));
        float tw=.72+.28*sin(uTime*(1.0+rnd*2.0)+rnd*40.0);
        vec3 starCol=mix(vec3(.5,.74,1.0),vec3(1.0,.86,.62),step(.985,hash21(cell+7.7)));
        c+=starCol*star*tw*(.55+.45*smoothstep(.05,.55,h))*1.65;
        gl_FragColor=vec4(c,1.0);
      }`
  });
  forestSkyMat.userData.bloom=false;
  const forestSky=new THREE.Mesh(new THREE.SphereGeometry(170,32,20),forestSkyMat);forestSky.position.set(0,0,-5);forestSky.renderOrder=-20;forestSky.frustumCulled=false;forest.add(forestSky);

  // -------------------------------------------------------------------------
  // Extra blossom atlas, glow sprites and hero set dressing.
  // -------------------------------------------------------------------------
  const flickerList=[],portalShards=[],fireflyClouds=[],moteSprites=[];
  const blossomTexA=flowerTexture(['#ff64d2','#b44cff','#9442f5','#ff86e6'],'#ffe18a',301);
  const blossomTexB=flowerTexture(['#3fb8ff','#63dcff','#9580ff','#4fe3dc'],'#ffe9a8',317);
  function flowerTexture(palette,center,seed){
    const S=128,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d'),q=makeRng(seed);
    g.clearRect(0,0,S,S);g.lineCap='round';
    const stems=[[64,126,64,34,1],[60,126,44,50,.72],[68,126,86,48,.72],[62,125,52,74,.55],[66,125,80,78,.55]];
    for(const [x0,y0,x1,y1,sz] of stems){
      g.strokeStyle='#2d7257';g.lineWidth=3.2*sz;g.beginPath();g.moveTo(x0,y0);g.quadraticCurveTo((x0+x1)/2+(x1<x0?-8:8),y0-28*sz,x1,y1+10);g.stroke();
      for(let k=0;k<2;k++){
        g.save();g.translate((x0+x1)/2+((k?1:-1)*9*sz),y0-34*sz-k*18*sz);g.rotate((k?1:-1)*.9);
        g.fillStyle=k?'#3d8a66':'#2f765a';g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(10*sz,-8*sz,20*sz,-2*sz);g.quadraticCurveTo(9*sz,7*sz,0,0);g.fill();g.restore();
      }
      const size=(16+q()*6)*sz,pal=palette[Math.floor(q()*palette.length)];
      for(let p=0;p<5;p++){
        const a=p/5*Math.PI*2+q()*.3,px=x1+Math.cos(a)*size*.68,py=y1+Math.sin(a)*size*.68;
        const grd=g.createRadialGradient(x1,y1,2,x1,y1,size*1.25);
        grd.addColorStop(0,center);grd.addColorStop(.32,pal);grd.addColorStop(1,'rgba(90,45,160,0)');
        g.fillStyle=grd;g.beginPath();g.ellipse(px,py,size*.62,size*.44,a,0,Math.PI*2);g.fill();
      }
      g.fillStyle=center;g.beginPath();g.arc(x1,y1,size*.32,0,Math.PI*2);g.fill();
    }
    return canvasTex(c,true);
  }

  const runeBlue=mat('#8fe6ff',.3,.1,{emissive:'#238eea',emissiveIntensity:1.7});
  const lanternGlass=mat('#ffd68c',.25,0,{emissive:'#ffa43a',emissiveIntensity:3.4});
  const lanternGlassCool=mat('#9fe7ff',.25,0,{emissive:'#36b8ff',emissiveIntensity:2.8});
  const leafMatA=new THREE.MeshStandardMaterial({map:leafTexA,alphaTest:.36,side:THREE.DoubleSide,roughness:.84,metalness:0,color:'#ffffff',emissive:'#0c220f',emissiveIntensity:.22});
  const leafMatB=new THREE.MeshStandardMaterial({map:leafTexB,alphaTest:.36,side:THREE.DoubleSide,roughness:.84,metalness:0,color:'#ffffff',emissive:'#0a1e10',emissiveIntensity:.22});
  const fernMat=new THREE.MeshStandardMaterial({map:fernTex,alphaTest:.34,side:THREE.DoubleSide,roughness:.86,metalness:0,color:'#ffffff',emissive:'#0a210c',emissiveIntensity:.2});
  const grassMat=new THREE.MeshStandardMaterial({map:grassTex,alphaTest:.3,side:THREE.DoubleSide,roughness:.88,metalness:0,color:'#ffffff',emissive:'#0b210e',emissiveIntensity:.18});
  const blossomMatA=mat('#ffffff',.7,0,{map:blossomTexA,emissive:'#a044dd',emissiveIntensity:.46,emissiveMap:blossomTexA,alphaTest:.28,side:THREE.DoubleSide});
  const blossomMatB=mat('#ffffff',.7,0,{map:blossomTexB,emissive:'#2088c4',emissiveIntensity:.52,emissiveMap:blossomTexB,alphaTest:.28,side:THREE.DoubleSide});
  const vineMat=new THREE.MeshStandardMaterial({color:'#1f604d',roughness:.9});
  const glowMatCache=new Map();
  function glowSprite(parent,x,y,z,color,size,opacity=.6,pulse=0){
    let material=glowMatCache.get(color);
    if(!material||pulse){material=new THREE.SpriteMaterial({map:glowTex,color,transparent:true,opacity,depthWrite:false,blending:THREE.AdditiveBlending,fog:false});if(!pulse)glowMatCache.set(color,material);}
    const sprite=new THREE.Sprite(material);sprite.position.set(x,y,z);sprite.scale.set(size,size,1);parent.add(sprite);
    if(pulse)flickerList.push({sprite,baseOpacity:opacity,baseScale:size,phase:pulse,speed:.8+pulse*.17});
    return sprite;
  }
  function addLantern(parent,x,yTop,z,{scale=1,light=false,color='warm',hang=1.2,glow=2.4}={}){
    const group=new THREE.Group();group.position.set(x,yTop-hang,z);group.scale.setScalar(scale);parent.add(group);
    if(hang>0)addCyl(group,.018,.026,hang,5,ironMat,0,hang/2+.16,0,0,0,0,false,false);
    addCyl(group,.07,.25,.17,6,ironMat,0,.13,0);
    addCyl(group,.18,.22,.42,6,color==='cool'?lanternGlassCool:lanternGlass,0,-.12,0,0,0,0,false,false);
    addCyl(group,.23,.14,.1,6,ironMat,0,-.38,0);
    addCyl(group,.035,.065,.16,5,ironMat,0,-.52,0);
    for(let i=0;i<4;i++){const a=i/4*Math.PI*2+.4;addBox(group,.026,.44,.026,ironMat,Math.cos(a)*.205,-.12,Math.sin(a)*.205,0,a,0,false,false);}
    glowSprite(group,0,-.1,0,color==='cool'?'#62c9ff':'#ffab55',glow,.52,scale+Math.abs(x)*.31+z*.17);
    if(light){const pl=new THREE.PointLight(color==='cool'?'#68c9ff':'#ffac54',8*scale,13*scale,1.9);pl.position.set(0,-.1,0);group.add(pl);}
    return group;
  }
  function addRuneSigil(parent,x,y,z,scale=1,kind=0){
    const g=new THREE.Group();g.position.set(x,y,z);g.scale.setScalar(scale);parent.add(g);
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.31,.034,6,26),runeBlue);g.add(ring);
    const inner=new THREE.Mesh(new THREE.TorusGeometry(.17,.022,5,18,Math.PI*1.45),runeBlue);inner.rotation.z=kind*1.3+.5;g.add(inner);
    for(let i=0;i<5;i++){
      const a=i/5*Math.PI*2+kind*.7,bar=new THREE.Mesh(new THREE.BoxGeometry(.045,.2+((i+kind)%3)*.07,.035),runeBlue);
      bar.position.set(Math.cos(a)*.17,Math.sin(a)*.17,0);bar.rotation.z=a+Math.PI/2+(i%2?.45:-.35);g.add(bar);
    }
    for(let i=0;i<4;i++){const a=i/4*Math.PI*2+.4,dot=new THREE.Mesh(new THREE.OctahedronGeometry(.045,0),runeBlue);dot.position.set(Math.cos(a)*.4,Math.sin(a)*.4,.03);g.add(dot);}
    for(let i=0;i<3;i++){
      const bar=new THREE.Mesh(new THREE.BoxGeometry(.05,.46-i*.1,.035),runeBlue);bar.position.set(-.16+i*.16,-.72-i%2*.24,.04);bar.rotation.z=(i-1)*.50;g.add(bar);
    }
    glowSprite(g,0,0,.05,'#38b7ff',3.3,.22,scale+kind);
    return g;
  }

  // Ancient hero trees with sculpted trunks, spreading limbs, buttress roots and lush card canopies.
  const Y_AXIS=V(0,1,0);
  const heroSpecs=[
    {x:-10.6,z:41.2,s:1.18,seed:3,rot:.1,runes:true,lanterns:2},
    {x:11.2,z:27.6,s:1.34,seed:7,rot:-.12,runes:false,lanterns:2},
    {x:20.7,z:17.6,s:1.24,seed:11,rot:.15,runes:false,lanterns:2},
    {x:-12.0,z:7.0,s:1.06,seed:13,rot:.2,runes:true,lanterns:2},
    {x:12.8,z:-13.0,s:1.12,seed:17,rot:-.18,runes:true,lanterns:2},
    {x:-9.6,z:-30.5,s:1.04,seed:19,rot:.14,runes:false,lanterns:1},
    {x:10.8,z:-47.0,s:1.08,seed:23,rot:-.1,runes:true,lanterns:2},
  ];
  for(const spec of heroSpecs){
    const q=makeRng(spec.seed*7919+13);
    const g=new THREE.Group();g.name='heroTree';g.position.set(spec.x,0,spec.z);g.rotation.y=spec.rot||0;g.scale.setScalar(spec.s);forest.add(g);
    const H=13.6+q()*2.4;
    const toWorld=v=>{const w=v.clone().multiplyScalar(spec.s).applyAxisAngle(Y_AXIS,spec.rot||0);w.x+=spec.x;w.z+=spec.z;return w};
    // Enormous fluted trunk.
    tubeAlong([V(0,0,0),V(.25,H*.18,.05),V(-.15,H*.38,.2),V(.22,H*.58,.1),V(.05,H*.8,-.1),V(.35,H,-.2)],1.24,.44,14,20,barkMat,g,{flare:1.05,uvU:3,uvV:5});
    // Buttress roots radiating around the base.
    for(let r=0;r<7;r++){
      const a=r/7*Math.PI*2+.25+q()*.4,reach=2.5+q()*1.5,bend=(q()-.5)*.7;
      tubeAlong([V(Math.cos(a)*.62,1.25,Math.sin(a)*.62),V(Math.cos(a+bend*.3)*1.55,.42,Math.sin(a+bend*.3)*1.55),V(Math.cos(a+bend*.6)*(reach*.72),.13,Math.sin(a+bend*.6)*(reach*.72)),V(Math.cos(a+bend)*(reach),.02,Math.sin(a+bend)*reach)],.43,.1,8,8,r===0?paleBark:barkMat,g,{flare:.85,uvU:2,uvV:3,cast:r<4,receive:true});
    }
    // Moss draped on the lower trunk and roots.
    for(let m=0;m<4;m++){
      const a=m/4*Math.PI*2+.8+q()*.5,patch=new THREE.Mesh(new THREE.SphereGeometry(.42+q()*.28,8,6),m%2?materials.moss:materials.mossGlow);
      patch.position.set(Math.cos(a)*.86,1.2+q()*2.2,Math.sin(a)*.86);patch.scale.set(1.25,.36+q()*.25,.8);patch.rotation.y=-a;g.add(patch);
    }
    // Spread limbs.
    const branchDefs=[
      {pts:[V(.08,H*.48,0),V(2.6,H*.55,.7),V(5.2,H*.6,1.8),V(7.4,H*.59,3.2)],r:.46,matr:barkMat},
      {pts:[V(.12,H*.66,.02),V(2.0,H*.78,.8),V(4.4,H*.85,2.1),V(6.3,H*.87,3.3)],r:.4,matr:paleBark},
      {pts:[V(.02,H*.58,-.02),V(-2.6,H*.68,-.5),V(-5.1,H*.74,-1.5),V(-7.0,H*.73,-2.6)],r:.44,matr:barkMat},
      {pts:[V(.04,H*.73,.08),V(-2.0,H*.86,1.1),V(-4.1,H*.92,2.5),V(-5.6,H*.9,3.9)],r:.38,matr:barkMat},
      {pts:[V(.1,H*.83,0),V(1.2,H*.97,1.2),V(2.6,H*.99,2.6),V(3.8,H*.99,4.0)],r:.34,matr:paleBark},
    ];
    branchDefs.forEach(bd=>tubeAlong(bd.pts,bd.r,.12,10,12,bd.matr,g,{flare:.7,uvU:2,uvV:4}));
    // Lush, overlapping canopy clusters at every limb tip and along the crown.
    const leafCount=mid?5:8;
    branchDefs.forEach((bd,bi)=>{
      for(const idx of [2,3]){
        const p=toWorld(bd.pts[idx]);
        addLeafCluster(p.x,p.y,p.z,2.0+q()*1.25,leafCount,1.72+q()*.82,q()<.25?leafTintsCool:leafTints,(bi+idx)%2?leafListB:leafListA);
      }
      const p1=toWorld(bd.pts[2]);
      addLeafCluster(p1.x+(q()-.5)*1.2,p1.y+.7+q()*.7,p1.z+(q()-.5)*1.2,1.55+q()*.6,mid?3:5,1.45+q()*.55,q()<.4?leafTintsCool:leafTints,bi%2?leafListA:leafListB);
    });
    for(let k=0;k<3;k++){
      const cp=toWorld(V((q()-.5)*2.2,H*(.97+k*.045),(q()-.5)*2.2));
      addLeafCluster(cp.x,cp.y,cp.z,2.4+q()*.8,mid?6:10,2.0+q()*.8,k%2?leafTintsCool:leafTints,k%2?leafListB:leafListA);
    }
    // Trailing luminous vines.
    for(let v=0;v<4;v++){
      const bd=branchDefs[(v+1)%branchDefs.length],base=bd.pts[2],drop=2.2+q()*2.2,sway=(q()-.5)*.9;
      curveRope([V(base.x,base.y,base.z),V(base.x+.18,base.y-drop*.38,base.z+.2),V(base.x+sway*.5,base.y-drop*.72,base.z+.32),V(base.x+sway,base.y-drop,base.z+.4)],.034,vineMat,g,5,18);
      const tip=toWorld(V(base.x+sway,base.y-drop,base.z+.4));
      addLeafCluster(tip.x,tip.y,tip.z,.42,mid?2:3,.45+q()*.28,leafTintsCool,leafListB);
    }
    // Warm hanging lanterns under the boughs.
    const lanternSpots=[[branchDefs[0].pts[2],2.0,1.08,spec.lanterns>=2],[branchDefs[3].pts[2],1.65,.94,spec.lanterns>=2]];
    lanternSpots.slice(0,spec.lanterns===1?1:2).forEach(([anchor,hang,scale,lit],li)=>{
      if(spec.seed===7&&li===0){addLantern(g,anchor.x,anchor.y,anchor.z,{scale,light:false,hang});return}
      addLantern(g,anchor.x,anchor.y-.05,anchor.z,{scale,light:lit,hang,color:li===1&&spec.seed%2?'warm':'warm'});
    });
    // Glowing sigils carved into the bark of the elder trunks.
    if(spec.runes){
      addRuneSigil(g,-.11,H*.385,1.0,.92,spec.seed);
      addRuneSigil(g,.02,H*.29,.96,.58,spec.seed+2);
      addRuneSigil(g,-.05,H*.515,.87,.44,spec.seed+4);
    }
    // Ambient blue-green halo in the crown.
    glowSprite(g,.1,H*.74,-.3,'#2fae9d',8.5,.11,spec.seed*.7);
    g.userData.H=H;
  }

  // Dense distant forest ring: tall stylised trunks and layered crowns wrap the clearing
  // and close the horizon behind the portal, matching the enclosed forest of the reference.
  {
    const BR=makeRng(48271),brPick=list=>list[Math.floor(BR()*list.length)];
    const farTrunks=[],farCrowns=[];
    const farCrownPalette=['#2b5a50','#34665a','#234a4b','#3d6f60','#2d5552','#437663','#20434a','#38616b'];
    const farTrunkPalette=['#4b443f','#403d3d','#574a40','#383b3c'];
    function addDistantTree(x,z,h,r,tilt=0){
      farTrunks.push({x,y:h/2-.15,z,rx:(BR()-.5)*.07,ry:BR()*6,rz:tilt+(BR()-.5)*.06,sx:r*.56,sy:h,sz:r*.56,color:brPick(farTrunkPalette)});
      const crownN=4+Math.floor(BR()*3);
      for(let k=0;k<crownN;k++){
        const a=BR()*Math.PI*2,off=r*(.15+BR()*.75),cr=r*(.9+BR()*.8);
        farCrowns.push({x:x+Math.cos(a)*off,y:h*(.61+BR()*.36),z:z+Math.sin(a)*off,rx:BR()*.8,ry:BR()*6,rz:BR()*.5,sx:cr*1.16,sy:cr*(.68+BR()*.38),sz:cr*(1+BR()*.2),color:brPick(farCrownPalette)});
      }
      farCrowns.push({x,y:h*1.03,z,rx:BR()*.5,ry:BR()*6,rz:BR()*.4,sx:r*1.25,sy:r*.88,sz:r*1.18,color:brPick(farCrownPalette)});
    }
    // Continuous wall of old-growth trees beyond the portal.
    for(let i=0;i<30;i++){
      const x=-70+i*4.85+(BR()-.5)*2.1,z=-86-BR()*8+(Math.abs(x)>42?BR()*12:0);
      addDistantTree(x,z,25+BR()*11,4.3+BR()*2.7);
    }
    // Flanking forest depths on both sides of the playable lane.
    for(let i=0;i<16;i++){
      const side=i%2?1:-1,x=side*(33+BR()*16),z=-70+i*9.4+BR()*5;
      addDistantTree(x,z,21+BR()*12,3.8+BR()*2.6,(BR()-.5)*.05);
    }
    // Tall sentinel trees just outside the playable bounds fill the upper corners.
    for(const [x,z,h,r] of [[-30,39,25,4.7],[31,43,26,4.8],[-32,22,24,4.4],[32,18,26,4.9],[-30,2,25,4.5],[30,-2,26,4.7],[-30,-25,24,4.3],[31,-31,25,4.6],[-31,-49,25,4.5],[32,-51,26,4.7],[-24,27,23,4.1],[24,24,24,4.3]]){
      addDistantTree(x+(BR()-.5)*2,z+(BR()-.5)*2,h+BR()*3,r,(BR()-.5)*.04);
    }
    const farBarkMat=new THREE.MeshStandardMaterial({map:barkMaps.map,roughnessMap:barkMaps.roughnessMap,bumpMap:barkMaps.bumpMap,bumpScale:.08,roughness:1,metalness:0,color:'#ffffff'});
    const farCrownMat=new THREE.MeshStandardMaterial({color:'#ffffff',roughness:.96,metalness:0});
    const farTrunkMesh=buildInstances(new THREE.CylinderGeometry(.55,1.0,1,8),farBarkMat,farTrunks);if(farTrunkMesh)farTrunkMesh.name='farTrunks';
    const farCrownMesh=buildInstances(new THREE.IcosahedronGeometry(1,1),farCrownMat,farCrowns);if(farCrownMesh)farCrownMesh.name='farCrowns';
  }

  // Woodland treehouses, suspended rope bridges and an arched stone footbridge.
  const windowGlow=mat('#ffd88a',.22,0,{emissive:'#ffae4a',emissiveIntensity:2.5});
  function addStrut(parent,a,b,r,material){
    const d=b.clone().sub(a),len=d.length(),mesh=new THREE.Mesh(new THREE.CylinderGeometry(r*.72,r,len,7),material);
    mesh.position.copy(a).add(b).multiplyScalar(.5);mesh.quaternion.setFromUnitVectors(Y_AXIS,d.normalize());mesh.castShadow=true;parent.add(mesh);return mesh;
  }
  function buildTreehouse(x,y,z,s=1,rot=0,light=true){
    const g=new THREE.Group();g.name='treehouse';g.position.set(x,y,z);g.rotation.y=rot;g.scale.setScalar(s);forest.add(g);
    const deck=addCyl(g,3.12,2.96,.26,14,woodMat,0,0,0);deck.receiveShadow=true;
    const rim=new THREE.Mesh(new THREE.TorusGeometry(3.05,.11,6,36),woodDark);rim.rotation.x=Math.PI/2;rim.position.y=-.13;g.add(rim);
    for(let i=0;i<4;i++){
      const a=i/4*Math.PI*2+.65;
      addStrut(g,V(Math.cos(a)*2.55,-.18,Math.sin(a)*2.55),V(Math.cos(a)*.35,-3.65,Math.sin(a)*.35),.15,woodDark);
    }
    // Hand-cut rail posts and double rail around the deck.
    for(let i=0;i<11;i++){
      const a=i/11*Math.PI*2+.12;
      addCyl(g,.06,.08,1.02,6,woodDark,Math.cos(a)*2.94,.63,Math.sin(a)*2.94,0,0,0,false,false);
    }
    const railTop=new THREE.Mesh(new THREE.TorusGeometry(2.94,.07,6,32),woodMat);railTop.rotation.x=Math.PI/2;railTop.position.y=1.14;g.add(railTop);
    const railMid=new THREE.Mesh(new THREE.TorusGeometry(2.94,.035,5,32),woodDark);railMid.rotation.x=Math.PI/2;railMid.position.y=.64;g.add(railMid);
    // Plaster-and-timber cabin tucked beside the trunk.
    const cx=-.68;
    const cabin=addBox(g,3.15,2.24,2.62,plasterMat,cx,1.31,0);cabin.receiveShadow=true;
    for(const sx of [-1,1]){
      addBox(g,.17,2.34,.17,woodDark,cx+sx*1.5,1.31,.96);
      addBox(g,.17,2.34,.17,woodDark,cx+sx*1.5,1.31,-.96);
      addBox(g,.2,.16,2.22,woodDark,cx+sx*1.52,2.36,0);
      addBox(g,.2,.16,2.22,woodDark,cx+sx*1.52,.33,0);
    }
    addBox(g,3.3,.17,.2,woodDark,cx,2.38,1.06);addBox(g,3.3,.17,.2,woodDark,cx,2.38,-1.06);
    // Steep timber roof with shingled texture and a little crooked chimney.
    const roof=new THREE.Mesh(new THREE.ConeGeometry(2.56,1.52,4),roofMat);roof.position.set(cx,3.18,0);roof.rotation.y=Math.PI/4;roof.scale.set(1.08,1,.9);roof.castShadow=true;g.add(roof);
    addBox(g,.46,.95,.46,materials.stone2,cx+.82,3.05,-.66);addBox(g,.6,.14,.6,materials.stone2,cx+.82,3.55,-.66);
    // Warm windows on the front and side walls.
    for(const wx of [cx-.46,cx+.42]){
      addBox(g,.74,.84,.07,woodDark,wx,1.62,1.325);
      const pane=makeMesh(new THREE.PlaneGeometry(.54,.62),windowGlow,g);pane.position.set(wx,1.62,1.37);
      addBox(g,.045,.62,.04,woodDark,wx,1.62,1.385,0,0,0,false,false);addBox(g,.54,.045,.04,woodDark,wx,1.62,1.385,0,0,0,false,false);
    }
    const sidePane=makeMesh(new THREE.PlaneGeometry(.58,.66),windowGlow,g);sidePane.position.set(cx+1.585,1.62,.18);sidePane.rotation.y=Math.PI/2;
    addBox(g,.06,.8,.76,woodDark,cx+1.57,1.62,.18);
    addBox(g,.68,1.42,.1,woodDark,cx-1.22,1.0,1.33);addBox(g,.52,1.22,.07,woodMat,cx-1.22,1.02,1.39);
    const knob=makeMesh(new THREE.SphereGeometry(.055,7,5),warmIron,g);knob.position.set(cx-1.02,1.02,1.44);
    // Foreground deck lanterns and a soft window halo.
    addLantern(g,-1.42,2.66,1.25,{scale:.88,light,hang:.5});
    addLantern(g,2.2,1.18,.3,{scale:.68,light:false,hang:.32});
    addLantern(g,1.1,1.18,-2.25,{scale:.7,light:false,hang:.32});
    glowSprite(g,cx+.05,1.62,1.55,'#ffb354',3.3,.24,s*.8+1.2);
    // Ladder dropping down the side.
    for(const sx of [-.2,.2])addBox(g,.065,4.3,.07,woodDark,2.18+sx,-1.72,1.22,0,0,.02*sx,false,false);
    for(let i=0;i<9;i++)addBox(g,.46,.055,.065,woodMat,2.18,-3.55+i*.44,1.22,0,0,0,false,false);
    return g;
  }
  buildTreehouse(9.9,4.62,28.65,1.22,-.12,true);
  buildTreehouse(18.55,5.72,18.7,.8,.16,false);

  function buildRopeBridge(a,b,sag=.55,width=1.25,planks=17){
    const g=new THREE.Group();g.name='ropeBridge';forest.add(g);
    const horiz=V(b.x-a.x,0,b.z-a.z),len=horiz.length(),dir=horiz.clone().normalize(),side=V(-dir.z,0,dir.x);
    const angle=Math.atan2(dir.x,dir.z);
    for(let i=0;i<planks;i++){
      const t=(i+.5)/planks,p=a.clone().lerp(b,t);p.y-=Math.sin(Math.PI*t)*sag;
      const plank=addBox(g,width+.16+(i%2?.05:-.03),.085,.34,i%3?woodMat:woodDark,p.x,p.y,p.z,0,angle,0,false,true);plank.rotation.z=(i%2?.035:-.03);
      if(i%4===0){
        for(const sd of [-1,1]){
          const q=p.clone().addScaledVector(side,sd*(width*.5+.02));
          addCyl(g,.035,.045,1.05,5,woodDark,q.x,q.y+.5,q.z,0,0,0,false,false);
        }
      }
    }
    for(const sd of [-1,1]){
      for(const [height,rad,matr] of [[1.03,.046,ropeMat],[.42,.024,ropeMat]]){
        const pts=[];
        for(let i=0;i<=12;i++){
          const t=i/12,p=a.clone().lerp(b,t);p.y-=Math.sin(Math.PI*t)*sag;p.addScaledVector(side,sd*(width*.5+.02));p.y+=height-Math.sin(Math.PI*t)*(height*.1);pts.push(p);
        }
        curveRope(pts,rad,matr,g,5,26);
      }
    }
    return g;
  }
  buildRopeBridge(V(12.95,4.76,27.35),V(16.25,5.92,19.95),.66,1.22,17);

  function buildStoneFootbridge(cx,cz,span=6.8,width=2.35){
    const g=new THREE.Group();g.name='stoneBridge';g.position.set(cx,0,cz);forest.add(g);
    const rise=1.45,base=.3,n=13;
    const deckY=t=>base+rise*Math.sin(Math.PI*t);
    const slope=t=>Math.atan2(rise*Math.PI/span*Math.cos(Math.PI*t),1);
    for(let i=0;i<n;i++){
      const t=(i+.5)/n,x=-span/2+t*span,y=deckY(t);
      addBox(g,span/n*1.03,.25,width,i%2?materials.stone2:materials.stone,x,y,0,0,0,slope(t));
    }
    const arch=new THREE.Mesh(new THREE.TorusGeometry(span*.47,.25,8,30,Math.PI),materials.stone2);arch.position.y=.06;arch.scale.y=.445;arch.castShadow=true;arch.receiveShadow=true;g.add(arch);
    const archInner=new THREE.Mesh(new THREE.TorusGeometry(span*.47-.36,.13,6,26,Math.PI),materials.stone);archInner.position.set(0,-.03,.02);archInner.scale.y=.445;g.add(archInner);
    for(const sd of [-1,1]){
      for(let i=0;i<11;i++){
        const t=(i+.5)/11,x=-span/2*.91+t*span*.91,y=deckY(t);
        const block=addBox(g,span/11*.9,.46,.27,i%3?materials.stone:materials.stone2,x,y+.32,sd*(width*.5-.13),0,0,slope(t));
        if(i%3===1)addBox(g,.34,.13,.34,materials.stone2,x,y+.6,sd*(width*.5-.13),0,0,slope(t));
      }
      for(const ex of [-1,1]){
        const px=ex*span*.47,post=addBox(g,.52,.95,.5,ex>0?materials.stone2:materials.stone,px,.53,sd*(width*.5-.06));post.rotation.y=.06;
        addBox(g,.64,.13,.62,materials.stone2,px,1.05,sd*(width*.5-.06));
        const orb=makeMesh(new THREE.SphereGeometry(.15,10,8),lanternGlass,g);orb.position.set(px,1.3,sd*(width*.5-.06));
        glowSprite(g,px,1.3,sd*(width*.5-.06),'#ffb257',1.45,.42,ex+sd+.7);
      }
    }
    // Mossy boulders hugging each abutment.
    for(const ex of [-1,1])for(let k=0;k<3;k++){
      const boulder=makeMesh(new THREE.DodecahedronGeometry(.45+k*.14,1),k%2?materials.moss:materials.stone,g);
      boulder.position.set(ex*(span*.52+k*.26),.2-k*.03,(k-1)*.95);boulder.scale.set(1.15,.65,.9);boulder.rotation.set(k,ex*.7,k*.4);boulder.castShadow=true;boulder.receiveShadow=true;
    }
    return g;
  }
  buildStoneFootbridge(15.85,9.0,6.9,2.35);

  // A luminous cascade beneath the footbridge spills into the right-hand stream.
  const cascadeMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,uniforms:{uTime:{value:0}},vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,fragmentShader:`uniform float uTime; varying vec2 vUv; void main(){float flow=vUv.y*15.0+uTime*4.8;float threads=.5+.5*sin(flow+sin(vUv.x*17.0+uTime*1.2)*1.9+sin(vUv.x*6.0-uTime*.7)*1.2);float fine=.5+.5*sin(vUv.x*78.0+uTime*2.2+sin(flow*.5)*1.4);float edge=smoothstep(0.0,.12,vUv.x)*(1.0-smoothstep(.88,1.0,vUv.x));float lip=smoothstep(1.0,.9,vUv.y);float foam=(1.0-smoothstep(0.0,.22,vUv.y))*(.5+.5*threads);vec3 c=mix(vec3(.06,.34,.48),vec3(.48,.86,.94),threads*.68+fine*.16);c=mix(c,vec3(.93,.99,1.0),foam*.75+pow(threads,4.0)*.25);float alpha=edge*(.5+.34*threads+foam*.25)*mix(.72,1.0,lip);gl_FragColor=vec4(c,alpha);}`});
  const cascade=new THREE.Group();cascade.name='cascade';cascade.position.set(15.85,0,2.55);cascade.rotation.y=-.13;forest.add(cascade);
  const cascadeRockMats=[materials.stone,materials.stone2,materials.moss];
  for(let i=0;i<9;i++){
    const rock=makeMesh(new THREE.DodecahedronGeometry(.72+((i*7)%5)*.16,1),cascadeRockMats[i%3],cascade);
    rock.position.set(-3.0+i*.75,2.62+(i%2?.18:-.08),(i%3-1)*.16);rock.scale.set(1.15,1.0,.95);rock.rotation.set(i*.9,i*1.7,i*.4);setShadow(rock);
  }
  for(let i=0;i<4;i++){
    const rock=makeMesh(new THREE.DodecahedronGeometry(1.0+(i%2)*.25,1),cascadeRockMats[(i+1)%3],cascade);
    rock.position.set(-2.8+i*1.85,3.2+(i%2)*.2,-.7);rock.scale.set(1.25,.9,.85);rock.rotation.set(i*.5,i*.9,i*.3);setShadow(rock);
  }
  for(const side of [-1,1])for(let i=0;i<5;i++){
    const rock=makeMesh(new THREE.DodecahedronGeometry(.62+(i%3)*.19,1),cascadeRockMats[(i+side+5)%3],cascade);
    rock.position.set(side*(2.05+((i%2)*.36)),.55+i*.52,(i%2?.05:-.12));rock.scale.set(1.05,1.15,1.0);rock.rotation.set(i,i*1.4,side*.6);setShadow(rock);
  }
  for(let i=0;i<10;i++){
    const a=(i/10)*Math.PI*2,r=1.55+(i%3)*.4,rock=makeMesh(new THREE.DodecahedronGeometry(.34+(i%3)*.12,1),cascadeRockMats[i%3],cascade);
    rock.position.set(Math.cos(a)*r,.16,Math.sin(a)*r*.58+.75);rock.scale.set(1.25,.65,.95);rock.rotation.set(i,i*2,i);setShadow(rock,false);
  }
  const mainCascade=makeMesh(new THREE.PlaneGeometry(4.05,2.82,1,1),cascadeMat,cascade);mainCascade.position.set(0,1.48,.33);mainCascade.renderOrder=3;
  const sideCascadeL=makeMesh(new THREE.PlaneGeometry(1.15,2.15,1,1),cascadeMat,cascade);sideCascadeL.position.set(-1.72,1.2,.38);sideCascadeL.rotation.z=.06;sideCascadeL.renderOrder=3;
  const sideCascadeR=makeMesh(new THREE.PlaneGeometry(.85,1.8,1,1),cascadeMat,cascade);sideCascadeR.position.set(1.88,1.05,.34);sideCascadeR.rotation.z=-.05;sideCascadeR.renderOrder=3;
  const cascadePool=makeMesh(new THREE.CircleGeometry(2.95,36),poolMaterial,cascade);cascadePool.rotation.x=-Math.PI/2;cascadePool.position.set(.15,.085,.82);cascadePool.scale.set(1.35,.7,1);cascadePool.renderOrder=2;
  for(let i=0;i<5;i++){
    const foam=makeMesh(new THREE.TorusGeometry(.62+i*.34,.055+i*.012,6,22),mat('#d9fbff',.26,0,{emissive:'#8bdfeb',emissiveIntensity:.55,transparent:true,opacity:.72}),cascade);
    foam.rotation.x=Math.PI/2;foam.position.set(.2+Math.sin(i*1.7)*.25,.1,.68+i*.25);foam.scale.set(1.35,.6,1);foam.renderOrder=3;
  }
  glowSprite(cascade,.2,1.25,.7,'#49c8ff',4.6,.2,2.1);
  const cascadeLight=new THREE.PointLight('#58d2ff',3.6,9,2);cascadeLight.position.set(0,1.3,1.1);cascade.add(cascadeLight);
  const mistAnimated=[];
  function addMist(parent,x,y,z,sx,sy,color,opacity,speed,phase){
    const material=new THREE.SpriteMaterial({map:(phase%2)?mistTexA:mistTexB,color,transparent:true,opacity,depthWrite:false,blending:THREE.AdditiveBlending});
    const sprite=new THREE.Sprite(material);sprite.position.set(x,y,z);sprite.scale.set(sx,sy,1);parent.add(sprite);
    mistAnimated.push({sprite,base:sprite.position.clone(),baseOpacity:opacity,phase,speed,amp:.4+(phase%3)*.15});
    return sprite;
  }
  addMist(cascade,-.8,.38,1.3,4.6,1.5,'#a8eaff',.24,.22,1);
  addMist(cascade,1.0,.5,1.7,4.0,1.35,'#8bdcff',.21,.17,2);
  addMist(cascade,0,.85,1.0,5.0,1.8,'#78d5f4',.14,.13,3);

  // Grand weathered arch and living runes framing the existing portal.
  const portalArch=new THREE.Group();portalRig.add(portalArch);
  const archStoneMat=new THREE.MeshStandardMaterial({map:stoneMaps.map,roughnessMap:stoneMaps.roughnessMap,bumpMap:stoneMaps.bumpMap,bumpScale:.1,roughness:.96,metalness:0,color:'#d3e0e6',emissive:'#0d1b2b',emissiveIntensity:.42});
  const archStoneLite=new THREE.MeshStandardMaterial({map:stoneMaps.map,roughnessMap:stoneMaps.roughnessMap,bumpMap:stoneMaps.bumpMap,bumpScale:.1,roughness:.96,metalness:0,color:'#eef5f7',emissive:'#0d1b2b',emissiveIntensity:.46});
  const archRuneMat=new THREE.MeshBasicMaterial({color:'#3b86ff'});archRuneMat.userData.bloom=true;
  const archRuneSoft=new THREE.MeshBasicMaterial({color:'#2b56b8'});archRuneSoft.userData.bloom=true;
  const archRuneViolet=new THREE.MeshBasicMaterial({color:'#9d7bff'});archRuneViolet.userData.bloom=true;
  const archShardMat=new THREE.MeshBasicMaterial({color:'#bfe3ff'});archShardMat.userData.bloom=true;
  const archSpring=0.95,archRadius=2.05,archSquash=1.12,archBlocks=13,archFaceY=1.36;
  // Grounding dais: links the top of the forest stair to the threshold.
  addBox(portalArch,3.9,.58,3.05,archStoneMat,0,-.24,.85).receiveShadow=true;
  addBox(portalArch,4.12,.16,3.22,archStoneLite,0,.04,.85).receiveShadow=true;
  addBox(portalArch,3.0,1.95,1.9,archStoneMat,0,-1.3,.35).receiveShadow=true;
  addBox(portalArch,3.5,.3,2.2,archStoneLite,0,-2.25,.2).receiveShadow=true;
  // Massive overlapping voussoir stones.
  for(let i=0;i<archBlocks;i++){
    const a=.11+(i/(archBlocks-1))*(Math.PI-.22),keystone=i===6;
    const block=addBox(portalArch,keystone?.94:.8,keystone?1.34:1.06,keystone?1.66:1.52,i%2?archStoneMat:archStoneLite,Math.cos(a)*archRadius,archSpring+Math.sin(a)*archRadius*archSquash,i%2?.07:-.03,0,0,a-Math.PI/2,i%3===0?false:true,true);
    block.rotation.y=(i%3-1)*.028;
  }
  for(const side of [-1,1]){
    const col=addCyl(portalArch,.5,.66,3.15,12,side>0?archStoneMat:archStoneLite,side*archRadius,-.85,0);col.castShadow=true;col.receiveShadow=true;
    addBox(portalArch,1.72,.44,1.62,archStoneLite,side*archRadius,-2.2,0);addBox(portalArch,1.78,.36,1.68,archStoneMat,side*archRadius,.72,0);
    const cobble=addCyl(portalArch,.68,.82,.34,10,materials.moss,side*archRadius,-2.42,0,0,0,0,false,true);
    for(let j=0;j<5;j++){const band=addBox(portalArch,1.06,.09,1.24,archStoneMat,side*archRadius,-1.7+j*.5,.02,0,0,(j%2?.04:-.02)*side,false,false);band.receiveShadow=true;}
    for(let j=0;j<5;j++){const glyph=makeMesh(new THREE.OctahedronGeometry(.07,0),j%2?archRuneMat:archRuneViolet,portalArch);glyph.position.set(side*(archRadius-.52),-1.62+j*.5,.6);glyph.scale.set(.55,1.5,.45);glyph.rotation.z=side*.2;}
    addLantern(portalArch,side*archRadius,1.34,1.08,{scale:1.05,light:false,hang:.62});
  }
  // Rune-inlaid rings carved into the face of the arch.
  const archGlowRing=new THREE.Mesh(new THREE.TorusGeometry(2.45,.045,6,72),archRuneMat);archGlowRing.scale.setScalar(.665);archGlowRing.position.set(0,archFaceY,.86);portalArch.add(archGlowRing);
  const archOuterRing=new THREE.Mesh(new THREE.TorusGeometry(2.4,.034,5,72),archRuneSoft);archOuterRing.scale.set(1.07,1.2,1);archOuterRing.position.set(0,archSpring,.83);portalArch.add(archOuterRing);
  for(let i=0;i<15;i++){
    const a=.2+i/14*(Math.PI-.4),r=1.95,glyph=makeMesh(new THREE.OctahedronGeometry(.06+(i%3)*.016,0),i%3?archRuneMat:archRuneViolet,portalArch);
    glyph.position.set(Math.cos(a)*r,archSpring+Math.sin(a)*r*1.06,.88);glyph.scale.set(.62,1.55,.45);glyph.rotation.z=a-Math.PI/2;
  }
  // Luminous halo and drifting crystal shards around the vortex.
  glowSprite(portalArch,0,archFaceY,.94,'#1f5cff',4.2,.11,3.1);
  glowSprite(portalArch,0,archFaceY,1.02,'#3f8dff',2.3,.13,4.4);
  glowSprite(portalArch,0,archFaceY,1.08,'#8fd0ff',1.2,.17,5.7);
  const shardGroup=new THREE.Group();portalArch.add(shardGroup);
  for(let i=0;i<14;i++){
    const a=i/14*Math.PI*2,m=makeMesh(new THREE.OctahedronGeometry(.07+(i%3)*.028,0),i%3?archShardMat:archRuneViolet,shardGroup);
    m.scale.set(.75,1.8+(i%2)*.5,.75);
    portalShards.push({mesh:m,phase:a,radius:1.68+(i%4)*.15,height:archFaceY+(i%5-2)*.2,speed:(i%2?1:-1)*(.15+(i%3)*.08),tilt:i*.9});
  }
  const portalCrownLight=new THREE.PointLight('#52b9ff',9,20,1.8);portalCrownLight.position.set(0,2.15,1.5);portalArch.add(portalCrownLight);

  // -------------------------------------------------------------------------
  // Bioluminescent mushroom groves, blossom drifts and the instanced foliage.
  // -------------------------------------------------------------------------
  const mushCapMats=[
    mat('#1251d8',.32,.08,{emissive:'#0b3fe0',emissiveIntensity:1.05}),
    mat('#1aa2cf',.3,.06,{emissive:'#0a78b2',emissiveIntensity:1.0}),
    mat('#5443e2',.32,.06,{emissive:'#4130cc',emissiveIntensity:.95}),
  ];
  const mushStemMat=mat('#7fb8d6',.7,0,{emissive:'#165c86',emissiveIntensity:.22});
  const mushGillMat=mat('#63d3f4',.42,0,{emissive:'#1b8cc6',emissiveIntensity:.85,side:THREE.DoubleSide});
  const mushSpotMat=mat('#bdf4ff',.34,0,{emissive:'#68d5f6',emissiveIntensity:1.35});
  const mushStemGeo=new THREE.CylinderGeometry(.11,.19,1,9);mushStemGeo.translate(0,.5,0);
  const mushCapGeo=new THREE.SphereGeometry(.58,20,12,0,Math.PI*2,0,Math.PI*.53);
  const mushGillGeo=new THREE.CircleGeometry(.54,20);
  const mushSpotGeo=new THREE.SphereGeometry(.09,8,6);
  const mushRingGeo=new THREE.TorusGeometry(.2,.035,6,12);
  function addGiantMushroom(parent,x,z,s,palette=0,tiltX=0,tiltZ=0,seed=1){
    const g=new THREE.Group();g.position.set(x,0,z);g.rotation.set(tiltX,seed*.7,tiltZ);g.scale.setScalar(s);parent.add(g);
    const stem=makeMesh(mushStemGeo,mushStemMat,g);stem.scale.set(1.25,1.0+(seed%3)*.08,1.25);stem.castShadow=true;stem.receiveShadow=true;
    const ring=makeMesh(mushRingGeo,mat('#cbeee9',.7),g);ring.rotation.x=Math.PI/2;ring.position.y=.76;ring.scale.set(1.05,1.05,2.4);
    const gills=makeMesh(mushGillGeo,mushGillMat,g);gills.rotation.x=Math.PI/2;gills.position.y=.953;
    const cap=makeMesh(mushCapGeo,mushCapMats[palette%3],g);cap.position.y=.95;cap.scale.y=.62;cap.castShadow=true;
    for(let k=0;k<7;k++){
      const phi=.24+((k*37+seed*11)%100)/100*.9,az=k*2.399+seed*.83;
      const spot=makeMesh(mushSpotGeo,mushSpotMat,g);
      spot.position.set(Math.cos(az)*Math.sin(phi)*.585,.95+Math.cos(phi)*.585*.62,Math.sin(az)*Math.sin(phi)*.585);
      const ss=.85+((k*13+seed*3)%7)/10;spot.scale.set(ss,.34,ss);spot.rotation.y=-az;
    }
    return g;
  }
  function addMushroomCluster(x,z,s,count,variant=0,light=false){
    const g=new THREE.Group();g.position.set(x,0,z);forest.add(g);
    const layout=[[0,0,1,0],[.72,.32,.66,.12],[-.58,.5,.54,-.14],[.36,-.7,.48,.08],[-.8,-.25,.4,-.08]];
    for(let i=0;i<count;i++){
      const o=layout[i%layout.length];
      addGiantMushroom(g,o[0]*s,o[1]*s,s*o[2],variant+i,o[3],-o[3]*1.2,i+1);
    }
    glowSprite(g,0,.5*s,0,variant===2?'#4c5cff':'#1f7dff',2.9*s,.2,1+s+Math.abs(x)*.21);
    if(light){const pl=new THREE.PointLight('#2484ff',3.2*Math.max(.8,s),9.5,2);pl.position.set(0,.85*s,.15);g.add(pl);}
    return g;
  }
  const giantMushroomSpots=[
    [-6.35,50.9,1.26,4,0,true],[-8.1,48.4,.82,2,1,false],[5.55,49.0,1.08,3,0,true],
    [7.4,46.8,.78,2,2,false],[-7.2,44.1,.67,2,1,false],[14.7,13.9,.68,2,1,false],
    [18.8,11.8,.58,1,2,false],[-6.0,56.4,.86,3,0,false],[5.9,56.7,.82,3,1,false],
    [6.2,-37,.72,2,0,false],[-5.2,-49,.68,2,1,false],
  ];
  for(const [x,z,s,n,v,l] of giantMushroomSpots)addMushroomCluster(x,z,s,n,v,l);
  for(let i=0;i<(mid?7:13);i++){
    const t=.1+(i+.5)/(mid?7:13)*.77,p=pathCurve.getPoint(t),tan=pathCurve.getTangent(t),nx=-tan.z,nz=tan.x,nl=Math.hypot(nx,nz)||1,side=i%2?-1:1;
    const off=3.75+((i*37)%10)/10*2.8,x=p.x+nx/nl*off*side,z=p.z+nz/nl*off*side;
    if(trailDist(x,z)<3.3)continue;
    addMushroomCluster(x,z,.48+((i*53)%10)/100*.5,1+(i%3===0?1:0),i%3,false);
  }

  // Blossom cards (alpha-tested canvas petals, tinted per instance).
  const blossomListA=[],blossomListB=[];
  const blossomTintsA=['#ffffff','#ffd9fb','#efd2ff','#fff0f8'];
  const blossomTintsB=['#ffffff','#ccf4ff','#d8ddff','#e6fff9'];
  const blossomSpots=mid?190:360;
  for(let i=0;i<blossomSpots;i++){
    const t=R(),p=pathCurve.getPoint(t),tan=pathCurve.getTangent(t),side=R()<.5?-1:1,nx=-tan.z,nz=tan.x,nl=Math.hypot(nx,nz)||1;
    const off=2.48+Math.pow(R(),.86)*6.4,x=p.x+nx/nl*off*side+(R()-.5)*.55,z=p.z+nz/nl*off*side+(R()-.5)*.55;
    if(trailDist(x,z)<2.32)continue;
    const list=R()<.52?blossomListA:blossomListB;
    list.push({x,y:.035,z,rot:R()*Math.PI*2,scale:.38+R()*.54,color:pick(list===blossomListA?blossomTintsA:blossomTintsB)});
  }
  // Extra blossoms tucked around the hero mushroom clusters in the foreground.
  for(const [cx,cz] of [[-6.6,50.6],[5.7,48.8],[-7.6,47.5],[6.9,46.4],[-5.4,43.2],[4.6,42.8]]){
    for(let i=0;i<11;i++){
      const a=R()*Math.PI*2,r=2.0+R()*1.9,x=cx+Math.cos(a)*r,z=cz+Math.sin(a)*r*.7;
      if(trailDist(x,z)<2.32)continue;
      const list=R()<.55?blossomListA:blossomListB;
      list.push({x,y:.035,z,rot:R()*Math.PI*2,scale:.42+R()*.55,color:pick(list===blossomListA?blossomTintsA:blossomTintsB)});
    }
  }
  // A little garden fringe behind the spawn point so the foreground trail never looks bare.
  for(let i=0;i<(mid?44:82);i++){
    const side=i%2?-1:1,z=55.1+R()*10.4,off=2.6+Math.pow(R(),.82)*4.9,x=side*off+(R()-.5)*.9;
    addGrass(x,z,.7+R()*.65);if(R()<.45)addFern(x+(R()-.5)*.7,z+(R()-.5)*.7,.7+R()*.55,
      1+(R()<.3?1:0));
    for(let k=0;k<(R()<.58?2:0);k++){
      const bx=x+(R()-.5)*1.5,bz=z+(R()-.5)*1.2,list=R()<.55?blossomListA:blossomListB;
      list.push({x:bx,y:.035,z:bz,rot:R()*Math.PI*2,scale:.4+R()*.5,color:pick(list===blossomListA?blossomTintsA:blossomTintsB)});
    }
    if(R()<.24&&Math.abs(x)>3.0)addLeafCluster(x,.42+R()*.24,z,.4+R()*.3,2,.58+R()*.35,R()<.3?leafTintsCool:leafTints,R()<.5?leafListB:leafListA);
  }

  // -------------------------------------------------------------------------
  // Instanced foliage and forest-floor dressing (one draw call per family).
  // -------------------------------------------------------------------------
  const leafGeoA=crossedCardGeometry(2.4,2.02,2);leafGeoA.translate(0,-1.01,0);
  const leafGeoB=crossedCardGeometry(2.15,1.88,3);leafGeoB.translate(0,-.94,0);
  buildInstances(leafGeoA,leafMatA,leafListA);
  buildInstances(leafGeoB,leafMatB,leafListB);
  const grassCardGeo=crossedCardGeometry(1.12,1.28,2);
  buildInstances(grassCardGeo,grassMat,grassList);
  const fernCardGeo=crossedCardGeometry(1.48,1.08,3);
  buildInstances(fernCardGeo,fernMat,fernList);
  const blossomCardGeo=crossedCardGeometry(.82,.98,2);
  buildInstances(blossomCardGeo,blossomMatA,blossomListA);
  buildInstances(blossomCardGeo,blossomMatB,blossomListB);
  buildInstances(new THREE.DodecahedronGeometry(.6,1),materials.stone,rockList,{castShadow:true,receiveShadow:true});
  buildInstances(new THREE.DodecahedronGeometry(.6,2),materials.moss,mossClumpList,{receiveShadow:true});
  buildInstances(new THREE.DodecahedronGeometry(.36,1),materials.stone2,trailStoneList,{receiveShadow:true});

  // Fireflies and drifting warm motes weave through the trail corridor.
  function makeFireflies(count,palette,size,height){
    const baseX=new Float32Array(count),baseY=new Float32Array(count),baseZ=new Float32Array(count);
    const pos=new Float32Array(count*3),colArr=new Float32Array(count*3),seeds=new Float32Array(count*4),col=new THREE.Color();
    for(let i=0;i<count;i++){
      const t=R(),p=pathCurve.getPoint(t),tan=pathCurve.getTangent(t),nx=-tan.z,nz=tan.x,nl=Math.hypot(nx,nz)||1,side=R()<.5?-1:1;
      const off=1.2+Math.pow(R(),.72)*10.5,x=p.x+nx/nl*off*side+(R()-.5)*1.4,z=p.z+nz/nl*off*side+(R()-.5)*1.4,y=.45+R()*height;
      baseX[i]=pos[i*3]=x;baseY[i]=pos[i*3+1]=y;baseZ[i]=pos[i*3+2]=z;
      const k=i*4;seeds[k]=R()*Math.PI*2;seeds[k+1]=.35+R()*.95;seeds[k+2]=.35+R()*1.05;seeds[k+3]=.25+R()*.85;
      col.set(palette[Math.floor(R()*palette.length)]);colArr[i*3]=col.r;colArr[i*3+1]=col.g;colArr[i*3+2]=col.b;
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setAttribute('color',new THREE.BufferAttribute(colArr,3));
    const material=new THREE.PointsMaterial({size,map:glowTex,transparent:true,opacity:.95,depthWrite:false,blending:THREE.AdditiveBlending,vertexColors:true,sizeAttenuation:true,alphaTest:.01});
    const points=new THREE.Points(geo,material);points.frustumCulled=false;forest.add(points);
    fireflyClouds.push({geo,pos,baseX,baseY,baseZ,seeds,count});
  }
  makeFireflies(mid?75:150,['#7fe8ff','#b9f6ff','#78b8ff','#c9fff2'],.26,5.8);
  makeFireflies(mid?26:55,['#ffd38a','#ffb45a','#fff1b5'],.24,5.4);

  // Low mist sheets drifting across the trail and streams.
  for(let i=0;i<(mid?5:10);i++){
    const t=.12+(i+.5)/(mid?5:10)*.8,p=pathCurve.getPoint(t),tan=pathCurve.getTangent(t),nx=-tan.z,nz=tan.x,nl=Math.hypot(nx,nz)||1,side=i%2?-1:1,off=1.2+R()*4.6;
    addMist(forest,p.x+nx/nl*off*side,.4+R()*.75,p.z+nz/nl*off*side,6.5+R()*6.5,1.9+R()*2.1,i%2?'#6dbbdf':'#5a9fd2',.085+R()*.055,.045+R()*.045,i+4);
  }
  for(const pond of pondSpecs){
    addMist(forest,pond.x,1.0,pond.z,pond.r*3.8,pond.r*1.5,'#7fd0e6',.12,.07,pond.x);
  }

  function update(dt,elapsed){
    streamMaterial.uniforms.uTime.value=elapsed;poolMaterial.uniforms.uTime.value=elapsed;
    forestSkyMat.uniforms.uTime.value=elapsed;cascadeMat.uniforms.uTime.value=elapsed;
    for(const s of flickerList){
      const f=.88+Math.sin(elapsed*s.speed+s.phase)*.09+Math.sin(elapsed*s.speed*2.63+s.phase*1.7)*.035;
      s.sprite.material.opacity=s.baseOpacity*f;s.sprite.scale.setScalar(s.baseScale*(.95+Math.sin(elapsed*s.speed*1.27+s.phase)*.055));
    }
    for(const m of mistAnimated){
      m.sprite.position.x=m.base.x+Math.sin(elapsed*m.speed+m.phase)*m.amp*1.9;
      m.sprite.position.z=m.base.z+Math.cos(elapsed*m.speed*.72+m.phase)*m.amp*.65;
      m.sprite.material.opacity=m.baseOpacity*(.82+.18*Math.sin(elapsed*m.speed*1.3+m.phase));
    }
    archGlowRing.rotation.z=elapsed*.16;
    for(const s of portalShards){
      const a=s.phase+elapsed*s.speed;
      s.mesh.position.set(Math.cos(a)*s.radius,s.height+Math.sin(a*1.5+elapsed*.65)*.22,.84+Math.sin(a*.8)*.28);
      s.mesh.rotation.set(s.tilt+elapsed*.55,elapsed*1.05+a,s.tilt*.5);
    }
    portalCrownLight.intensity=8.4+Math.sin(elapsed*2.35)*2.1+Math.sin(elapsed*5.1)*.5;
    for(const c of fireflyClouds){
      const {pos,baseX,baseY,baseZ,seeds,count}=c;
      for(let i=0;i<count;i++){
        const j=i*3,k=i*4,s1=seeds[k+1],ph=seeds[k];
        pos[j]=baseX[i]+Math.sin(elapsed*s1+ph)*seeds[k+2]+Math.sin(elapsed*.31+ph*1.7)*.85;
        pos[j+1]=baseY[i]+Math.sin(elapsed*s1*1.35+ph+1.7)*seeds[k+3]+Math.sin(elapsed*.5+ph)*.35;
        pos[j+2]=baseZ[i]+Math.cos(elapsed*s1*.8+ph)*seeds[k+2];
      }
      c.geo.attributes.position.needsUpdate=true;
    }
  }
  return {update};
}
