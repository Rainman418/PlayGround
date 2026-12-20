(() => {
  'use strict';
  const canvas = document.querySelector('#view');
  const ctx = canvas.getContext('2d', { alpha: false });
  const W = 960, H = 540, horizon = 264;
  canvas.width = W; canvas.height = H;
  const ui = Object.fromEntries(['intro','hud','crosshair','pauseScreen','downScreen','startBtn','resumeBtn','restartBtn','wave','waveSub','waveProgress','health','healthBars','mag','reserve','score','hitmarker','notice','damageFlash','interaction','reloadBtn','finalStats','footnote','touchControls'].map(id => [id, document.getElementById(id)]));
  const mapRows = [
    '#####################', '#........#..........#', '#..##....#...##.....#', '#...........#.......#', '#..#................#',
    '#..#..##...##...#...#', '#.....#.....#.......#', '#.....#.............#', '#..........##.......#', '#....##.............#',
    '#.............#.....#', '#.............#.....#', '#..##.....#.........#', '#........#...##.....#', '#........#..........#',
    '#..#...........##...#', '#.............#.....#', '#.................#.#', '#####################'
  ];
  const MAP = mapRows.map(row => row.split(''));
  const MW = MAP[0].length, MH = MAP.length;
  const solid = (x,y) => { const mx=Math.floor(x), my=Math.floor(y); return mx<0||my<0||mx>=MW||my>=MH||MAP[my][mx]==='#'; };
  const HUMAN_CAPSULE_RADIUS=.22,HUMAN_HEIGHT=1.72,HUMAN_SHOULDER_WIDTH=.46;
  const ZOMBIE_FIGURE_HEIGHT=159,ZOMBIE_SHOULDER_WIDTH=56;
  const ZOMBIE_MODEL_SCALE_X=HUMAN_SHOULDER_WIDTH*ZOMBIE_FIGURE_HEIGHT/(HUMAN_HEIGHT*ZOMBIE_SHOULDER_WIDTH);
  const player = {x:9.55,y:15.15,height:0,verticalVelocity:0,dir:0,health:100,ammo:8,reserve:64,score:0,walk:0,recoil:0,muzzle:0,damage:0,shootCD:0,reload:0,attackCD:0,sprint:false};
  let state='intro', wave=1, spawned=0, killed=0, waveTotal=0, spawnTimer=0, transition=0, enemies=[], keys={}, pointer={locked:false}, firing=false, reloading=false, meleeTimer=0, frame=0, lastTime=0, gamepads=new Map(), lookTouch=null, moveTouch=null, touchFire=false, touchADS=false, touchRun=false, activeGamepad=null, controllerBrand=null, controllerToastTimer=null, interactHold=false, hitTimeout;
  const FOV=.66, planeScale=Math.tan(FOV/2), zBuffer=new Float32Array(W), TAU=Math.PI*2;
  const ZOMBIE_NEIGHBORS=[[1,0],[-1,0],[0,1],[0,-1]];
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const normAngle=a=>{while(a>Math.PI)a-=TAU;while(a< -Math.PI)a+=TAU;return a;};
  const hash=(x,y)=>{const n=Math.sin(x*127.1+y*311.7)*43758.5453;return n-Math.floor(n);};
  const showNotice=(text,duration=1700)=>{ui.notice.textContent=text;ui.notice.classList.add('show');clearTimeout(hitTimeout);hitTimeout=setTimeout(()=>ui.notice.classList.remove('show'),duration);};
  function updateHUD(){
    ui.wave.textContent=String(wave).padStart(2,'0');
    ui.waveSub.textContent=transition>0?'AREA CLEAR':`${Math.max(0,waveTotal-killed)} HOSTILES LEFT`;
    ui.health.textContent=String(Math.ceil(player.health)).padStart(3,'0');
    ui.healthBars.innerHTML='';for(let i=0;i<5;i++){const bar=document.createElement('i');if(player.health <= i*20)bar.className='off';ui.healthBars.append(bar);}
    ui.mag.textContent=String(player.ammo).padStart(2,'0');ui.reserve.textContent=String(player.reserve).padStart(2,'0');ui.score.textContent=String(player.score).padStart(6,'0');
    ui.waveProgress.style.width=`${waveTotal?Math.min(100,killed/waveTotal*100):0}%`;
    document.querySelector('#objective').textContent=transition>0?'CATCH YOUR BREATH':'SURVIVE THE NIGHT';
  }
  function beginGame(){
    Object.assign(player,{x:9.55,y:15.15,height:0,verticalVelocity:0,dir:0,health:100,ammo:8,reserve:64,score:0,walk:0,recoil:0,muzzle:0,damage:0,shootCD:0,reload:0,attackCD:0});
    enemies=[];wave=1;killed=0;spawned=0;waveTotal=6;spawnTimer=.8;transition=0;state='playing';
    ui.intro.hidden=true;ui.downScreen.hidden=true;ui.pauseScreen.hidden=true;ui.hud.hidden=false;ui.crosshair.hidden=false;ui.footnote.style.opacity='.45';
    if(matchMedia('(pointer:coarse)').matches)ui.touchControls.hidden=false;
    updateHUD();showNotice('NIGHT 01 — HOLD THE LINE',2200);requestLock();
  }
  function requestLock(){if(!matchMedia('(pointer:coarse)').matches&&canvas.requestPointerLock)canvas.requestPointerLock();}
  function pauseGame(){if(state!=='playing')return;state='paused';ui.pauseScreen.hidden=false;if(document.pointerLockElement)document.exitPointerLock();}
  function resumeGame(){if(state!=='paused')return;state='playing';ui.pauseScreen.hidden=true;requestLock();}
  function gameOver(){state='down';if(document.pointerLockElement)document.exitPointerLock();ui.finalStats.textContent=`Night ${wave} · ${player.score.toLocaleString()} salvage`;ui.downScreen.hidden=false;ui.touchControls.hidden=true;}
  ui.startBtn.addEventListener('click',beginGame);ui.restartBtn.addEventListener('click',beginGame);ui.resumeBtn.addEventListener('click',resumeGame);ui.reloadBtn.addEventListener('click',reload);
  document.addEventListener('pointerlockchange',()=>{pointer.locked=document.pointerLockElement===canvas;if(state==='playing'&&!pointer.locked&&!matchMedia('(pointer:coarse)').matches)pauseGame();});
  document.addEventListener('mousemove',e=>{if(pointer.locked&&state==='playing')player.dir+=e.movementX*.0022;});
  canvas.addEventListener('mousedown',e=>{if(state==='playing'){if(!pointer.locked)requestLock();if(e.button===0)firing=true;}});
  window.addEventListener('mouseup',e=>{if(e.button===0)firing=false;});
  document.addEventListener('keydown',e=>{keys[e.code]=true;if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.code==='KeyR')reload();if(e.code==='Escape'){if(state==='playing')pauseGame();else if(state==='paused')resumeGame();}if(e.code==='Space'&&state==='playing')melee();});
  document.addEventListener('keyup',e=>keys[e.code]=false);
  window.addEventListener('blur',()=>{if(state==='playing'&&!matchMedia('(pointer:coarse)').matches)pauseGame();});
  function reload(){if(state!=='playing'||player.reload>0||player.ammo>=8||player.reserve<=0)return;player.reload=1.15;reloading=true;showNotice('RELOADING',800);}
  function melee(){if(state!=='playing'||meleeTimer>0)return;meleeTimer=.55;let target=null,nearest=1.35;for(const z of enemies){if(z.dead)continue;const d=Math.hypot(z.x-player.x,z.y-player.y),a=Math.abs(normAngle(Math.atan2(z.y-player.y,z.x-player.x)-player.dir));if(d<nearest&&a<.8){nearest=d;target=z;}}if(target){damageEnemy(target,150);player.score+=10;updateHUD();}else showNotice('SWUNG AT AIR',450);}
  function damageEnemy(z,amount){z.hp-=amount;z.flash=.13;if(z.hp<=0&&!z.dead){z.dead=true;killed++;player.score+=100;showHit();if(killed>=waveTotal&&spawned>=waveTotal){transition=3.2;showNotice('AREA CLEAR — RELOADING',1800);}updateHUD();}}
  function showHit(){ui.hitmarker.classList.remove('show');void ui.hitmarker.offsetWidth;ui.hitmarker.classList.add('show');}
  function shoot(){if(state!=='playing'||player.shootCD>0||player.reload>0)return;if(player.ammo<=0){showNotice('EMPTY — PRESS R TO RELOAD',800);player.shootCD=.28;return;}player.ammo--;player.shootCD=.27;player.recoil=1;player.muzzle=.07;let target=null,nearest=Infinity;const wall=zBuffer[W>>1];for(const z of enemies){if(z.dead)continue;const dx=z.x-player.x,dy=z.y-player.y,d=Math.hypot(dx,dy),angle=Math.abs(normAngle(Math.atan2(dy,dx)-player.dir));if(angle<.09&&d<nearest&&d<wall+.3){nearest=d;target=z;}}
    if(target){const head=Math.abs(normAngle(Math.atan2(target.y-player.y,target.x-player.x)-player.dir))<.025;damageEnemy(target,head?100:52);if(head)showNotice('HEADSHOT',700);}if(player.ammo===0&&player.reserve>0)showNotice('LAST ROUND',600);updateHUD();}
  const ammoCache={x:10.1,y:14.25};
  const zombieObstacles=[{x:ammoCache.x,y:ammoCache.y,r:.62}];
  const zombieRadius=HUMAN_CAPSULE_RADIUS,GROUND_GRAVITY=18;
  let aimHeld=false, padFire=false;
  function interact(){if(state!=='playing')return;const d=Math.hypot(player.x-ammoCache.x,player.y-ammoCache.y);if(d<2.1){if(player.score>=250&&player.reserve<100){player.score-=250;player.reserve=Math.min(100,player.reserve+32);showNotice('FIELD AMMO ACQUIRED  −250',1300);updateHUD();}else showNotice(player.reserve>=100?'AMMO POUCH FULL':'NEED 250 SALVAGE',850);}else showNotice('NO SUPPLIES IN REACH',700);}
  window.addEventListener('keydown',e=>{if(e.code==='KeyE'&&!e.repeat)interact();});
  const touchButtons=[...document.querySelectorAll('[data-touch]')];
  touchButtons.forEach(btn=>{const action=btn.dataset.touch;
    btn.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();btn.setPointerCapture(e.pointerId);
      if(action==='fire')touchFire=true;if(action==='ads')touchADS=true;if(action==='reload')reload();if(action==='melee')melee();
      if(action==='dodge')showNotice('DODGE',450);if(action==='jump')showNotice('JUMP',450);if(action==='swap')showNotice('WEAPON SWAP',650);
    });
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(ev,()=>{if(action==='fire')touchFire=false;if(action==='ads')touchADS=false;});
  });
  const moveZone=document.querySelector('.move-zone'),stickBase=document.querySelector('.stick-base'),stickDot=stickBase.querySelector('i');
  moveZone.addEventListener('pointerdown',e=>{moveTouch={id:e.pointerId,x:e.clientX,y:e.clientY};moveZone.setPointerCapture(e.pointerId);});
  moveZone.addEventListener('pointermove',e=>{if(!moveTouch||moveTouch.id!==e.pointerId)return;const dx=e.clientX-moveTouch.x,dy=e.clientY-moveTouch.y,len=Math.hypot(dx,dy),scale=Math.min(1,48/(len||1));moveTouch.dx=dx*scale/48;moveTouch.dy=dy*scale/48;moveTouch.lockSprint=dy<-42;touchRun=moveTouch.lockSprint;stickDot.style.transform=`translate(${dx*scale}px,${dy*scale}px)`;});
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])moveZone.addEventListener(ev,()=>{moveTouch=null;touchRun=false;stickDot.style.transform='';});
  const lookZone=document.querySelector('.look-zone');
  lookZone.addEventListener('pointerdown',e=>{lookTouch={id:e.pointerId,x:e.clientX,y:e.clientY};lookZone.setPointerCapture(e.pointerId);});
  lookZone.addEventListener('pointermove',e=>{if(!lookTouch||lookTouch.id!==e.pointerId)return;const dx=e.clientX-lookTouch.x,dy=e.clientY-lookTouch.y;player.dir+=dx*.006;player.pitch=clamp((player.pitch||0)+dy*.003,-.18,.18);lookTouch.x=e.clientX;lookTouch.y=e.clientY;});
  for(const ev of ['pointerup','pointercancel','lostpointercapture'])lookZone.addEventListener(ev,()=>lookTouch=null);

  function detectControllerBrand(p){
    const text=`${p.id||''} ${p.mapping||''}`.toLowerCase();
    if(/dualsense|dualshock|sony|playstation/.test(text))return 'playstation';
    if(/xbox|microsoft|xinput/.test(text))return 'xbox';
    return 'xbox';
  }
  function showControllerToast(brand){
    const toast=document.getElementById('controllerToast');if(!toast)return;
    toast.textContent=brand==='playstation'?'PlayStation controller connected':'Xbox controller connected';toast.hidden=false;toast.classList.add('show');
    clearTimeout(controllerToastTimer);controllerToastTimer=setTimeout(()=>{toast.classList.remove('show');toast.hidden=true;},3000);
    controllerBrand=brand;const ps=brand==='playstation';
    document.querySelector('#controllerNote').innerHTML=ps?'PRESS <span class="keycap">Cross</span> TO DEPLOY <span class="divider">/</span> <span class="keycap">R3</span> CONTROLLER READY':'PRESS <span class="keycap">A</span> TO DEPLOY <span class="divider">/</span> <span class="keycap">RS</span> CONTROLLER READY';
    const pause=document.getElementById('pauseControls');if(pause)pause.innerHTML=ps?'L Stick MOVE / R Stick AIM <span>·</span> R2 FIRE <span>·</span> Cross JUMP':'L Stick MOVE / R Stick AIM <span>·</span> RT FIRE <span>·</span> A JUMP';
  }
  window.addEventListener('gamepadconnected',e=>{const brand=detectControllerBrand(e.gamepad);activeGamepad=e.gamepad;showControllerToast(brand);if(matchMedia('(pointer:coarse)').matches&&ui.touchControls)ui.touchControls.hidden=true;});
  window.addEventListener('gamepaddisconnected',()=>{activeGamepad=null;controllerBrand=null;if(!matchMedia('(pointer:coarse)').matches)return;ui.touchControls.hidden=!matchMedia('(pointer:coarse)').matches;});
  document.addEventListener('touchstart',()=>{if(controllerBrand&&activeGamepad){ui.touchControls.hidden=false;}},{passive:true});

  function pollGamepad(dt){
    const pads=navigator.getGamepads?navigator.getGamepads():[];let found=null;for(const p of pads)if(p&&p.connected){found=p;break;}
    if(!found){activeGamepad=null;gamepads.clear();return;}activeGamepad=found;
    const brand=detectControllerBrand(found);if(controllerBrand!==brand)showControllerToast(brand);if(ui.touchControls&&controllerBrand)ui.touchControls.hidden=true;
    const dz=v=>Math.abs(v)<.16?0:(Math.abs(v)-.16)/.84*Math.sign(v),ax=found.axes||[],b=found.buttons||[];
    if(state==='intro'&&(b[0]?.pressed||b[9]?.pressed)){beginGame();return;}
    if(state==='down'&&(b[0]?.pressed||b[9]?.pressed)){beginGame();return;}
    if(state==='playing'&&b[9]?.pressed&&!gamepads.get('start'))pauseGame();if(state==='paused'&&b[9]?.pressed&&!gamepads.get('start'))resumeGame();gamepads.set('start',!!b[9]?.pressed);
    const mx=dz(ax[0]||0),my=dz(ax[1]||0),lx=dz(ax[2]||0),ly=dz(ax[3]||0);
    if(state==='playing'){
      player.dir+=lx*dt*2.35;player.padForward=-my;player.padStrafe=mx;player.padSprint=-my>.92;player.padAim=(b[6]?.value||0)>.2||!!b[6]?.pressed;
      player.dir+=lx*dt*2.35;player.pitch=clamp((player.pitch||0)+ly*dt*.8,-.18,.18);
      padFire=(b[7]?.value||0)>.18||!!b[7]?.pressed;
      if(b[0]?.pressed&&!gamepads.get('jump'))showNotice('JUMP',450);if(b[1]?.pressed&&!gamepads.get('dodge'))showNotice('DODGE / CROUCH / SLIDE',700);if(b[3]?.pressed&&!gamepads.get('swap'))showNotice('WEAPON SWAP',650);
      if(b[2]?.pressed&&!gamepads.get('squarePressed')){
        if(!gamepads.get('squareHoldStart'))gamepads.set('squareHoldStart',performance.now());
      }
      const squareHeld=!!b[2]?.pressed;
      if(squareHeld){const started=gamepads.get('squareHoldStart')||performance.now();if(performance.now()-started>=500&&!gamepads.get('squareInteract')){interact();gamepads.set('squareInteract',true);}}else{
        if(gamepads.get('squareHoldStart')&&performance.now()-gamepads.get('squareHoldStart')<500&&!gamepads.get('squareReload'))reload();
        gamepads.delete('squareHoldStart');gamepads.set('squareInteract',false);gamepads.set('squareReload',false);
      }
      if(b[10]?.pressed&&!gamepads.get('melee'))melee();if(b[4]?.pressed&&!gamepads.get('tactical'))showNotice('TACTICAL EQUIPMENT',700);if(b[5]?.pressed&&!gamepads.get('lethal'))showNotice('LETHAL / SPECIAL',700);
      gamepads.set('jump',!!b[0]?.pressed);gamepads.set('dodge',!!b[1]?.pressed);gamepads.set('swap',!!b[3]?.pressed);gamepads.set('melee',!!b[10]?.pressed);gamepads.set('tactical',!!b[4]?.pressed);gamepads.set('lethal',!!b[5]?.pressed);
    }else{player.padForward=player.padStrafe=0;player.pitch=0;}
  }
  function canMove(x,y,r=.2){return !solid(x-r,y-r)&&!solid(x+r,y-r)&&!solid(x-r,y+r)&&!solid(x+r,y+r);}
  function moveEntity(entity,dx,dy,r=.2){if(canMove(entity.x+dx,entity.y,r))entity.x+=dx;if(canMove(entity.x,entity.y+dy,r))entity.y+=dy;}
  function zombiePositionOpen(x,y,r=zombieRadius){
    if(!canMove(x,y,r))return false;
    return zombieObstacles.every(o=>Math.hypot(x-o.x,y-o.y)>=o.r+r);
  }
  function zombieTileOpen(tx,ty){
    if(tx<0||ty<0||tx>=MW||ty>=MH||MAP[ty][tx]==='#')return false;
    return zombiePositionOpen(tx+.5,ty+.5);
  }
  function buildZombieFlowField(targetX,targetY){
    const distance=new Int16Array(MW*MH);distance.fill(-1);
    let tx=clamp(Math.floor(targetX),0,MW-1),ty=clamp(Math.floor(targetY),0,MH-1);
    if(!zombieTileOpen(tx,ty)){
      let nearest=Infinity;
      for(let y=0;y<MH;y++)for(let x=0;x<MW;x++)if(zombieTileOpen(x,y)){
        const d=(x+.5-targetX)**2+(y+.5-targetY)**2;if(d<nearest){nearest=d;tx=x;ty=y;}
      }
    }
    const start=ty*MW+tx;
    const queue=new Int16Array(MW*MH);let head=0,tail=0;distance[start]=0;queue[tail++]=start;
    while(head<tail){const cell=queue[head++],x=cell%MW,y=(cell/MW)|0;
      for(const [dx,dy] of ZOMBIE_NEIGHBORS){const nx=x+dx,ny=y+dy;
        if(!zombieTileOpen(nx,ny))continue;const next=ny*MW+nx;if(distance[next]!==-1)continue;
        distance[next]=distance[cell]+1;queue[tail++]=next;
      }
    }
    return distance;
  }
  function zombieWaypoint(z,flow){
    const tx=Math.floor(z.x),ty=Math.floor(z.y);
    if(tx>=0&&ty>=0&&tx<MW&&ty<MH){
      const current=flow[ty*MW+tx];let best=current,waypoint=null;
      for(const [dx,dy] of ZOMBIE_NEIGHBORS){const nx=tx+dx,ny=ty+dy;
        if(nx<0||ny<0||nx>=MW||ny>=MH)continue;const next=flow[ny*MW+nx];
        if(next>=0&&(best<0||next<best)){best=next;waypoint={x:nx+.5,y:ny+.5};}
      }
      if(waypoint)return waypoint;
      if(current===0)return {x:player.x,y:player.y};
    }
    return null;
  }
  function moveZombie(z,targetX,targetY,dt){
    const dx=targetX-z.x,dy=targetY-z.y,d=Math.hypot(dx,dy);if(d<.04)return;
    const baseSpeed=.72+wave*.018;
    const speed=z.limping?baseSpeed*.75:baseSpeed,step=Math.min(d,speed*dt),vx=dx/d*step,vy=dy/d*step;
    const nextX=z.x+vx,nextY=z.y+vy;
    if(zombiePositionOpen(nextX,nextY)){z.x=nextX;z.y=nextY;return;}
    const xFirst=Math.abs(vx)>=Math.abs(vy);
    const moves=xFirst?[[vx,0],[0,vy]]:[[0,vy],[vx,0]];
    for(const [mx,my] of moves)if(zombiePositionOpen(z.x+mx,z.y+my)){z.x+=mx;z.y+=my;}
  }
  // Map floors are a flat y=0 plane; entity x/y remain planar coordinates and
  // height is the vertical offset of the feet (the capsule's bottom/origin).
  function floorHeightAt(x,y){return solid(x,y)?null:0;}
  function groundRaycast(x,y,rayTop,rayBottom){
    const floor=floorHeightAt(x,y);
    return floor!==null&&rayTop>=floor&&rayBottom<=floor?floor:null;
  }
  function applyGroundPhysics(entity,dt,capsuleHeight){
    const previous=entity.height;
    entity.verticalVelocity=(entity.verticalVelocity||0)-GROUND_GRAVITY*dt;
    const next=previous+entity.verticalVelocity*dt;
    const rayTop=Math.max(previous,next)+capsuleHeight;
    const rayBottom=Math.min(previous,next);
    const floor=next<=previous?groundRaycast(entity.x,entity.y,rayTop,rayBottom):null;
    if(floor!==null){entity.height=floor;entity.verticalVelocity=0;}
    else entity.height=next;
  }
  function update(dt){
    frame++;pollGamepad(dt);applyGroundPhysics(player,dt,HUMAN_HEIGHT);
    for(const z of enemies)applyGroundPhysics(z,dt,HUMAN_HEIGHT);
    if(state!=='playing')return;
    player.shootCD=Math.max(0,player.shootCD-dt);player.muzzle=Math.max(0,player.muzzle-dt);player.recoil=Math.max(0,player.recoil-dt*3.8);player.damage=Math.max(0,player.damage-dt*1.6);player.attackCD=Math.max(0,player.attackCD-dt);meleeTimer=Math.max(0,meleeTimer-dt);
    const forward=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0)+(player.padForward||0)+(moveTouch?-moveTouch.dy:0);
    const strafe=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0)+(player.padStrafe||0)+(moveTouch?moveTouch.dx:0);
    const turn=(keys.ArrowRight?1:0)-(keys.ArrowLeft?1:0);if(turn)player.dir+=turn*dt*1.8;
    const sprint=keys.ShiftLeft||keys.ShiftRight||touchRun||player.padSprint;const speed=sprint?3.5:2.45;
    if(forward||strafe){const len=Math.hypot(forward,strafe)||1,f=forward/len*speed*dt,s=strafe/len*speed*dt;moveEntity(player,Math.cos(player.dir)*f+Math.cos(player.dir+Math.PI/2)*s,Math.sin(player.dir)*f+Math.sin(player.dir+Math.PI/2)*s,HUMAN_CAPSULE_RADIUS);player.walk+=dt*(sprint?13:9);}
    aimHeld=player.padAim||!!keys.Mouse2;const fire=firing||touchFire||padFire;if(fire&&player.shootCD<=0)shoot();
    if(player.reload>0){player.reload-=dt;if(player.reload<=0){const load=Math.min(8-player.ammo,player.reserve);player.ammo+=load;player.reserve-=load;reloading=false;updateHUD();showNotice('RELOADED',650);}}
    const cacheDistance=Math.hypot(player.x-ammoCache.x,player.y-ammoCache.y);if(cacheDistance<2.1){ui.interaction.hidden=false;ui.interaction.innerHTML='<span>PRESS <b>E</b></span> FIELD AMMO CACHE <strong>250 SALVAGE · +32 ROUNDS</strong>';}else ui.interaction.hidden=true;
    const zombieFlow=buildZombieFlowField(player.x,player.y);
    if(spawned<waveTotal){spawnTimer-=dt;if(spawnTimer<=0){if(spawnZombie(zombieFlow)){spawned++;spawnTimer=Math.max(.55,1.9-wave*.07);}else spawnTimer=.35;}}
    if(transition>0){transition-=dt;if(transition<=0){wave++;killed=0;spawned=0;waveTotal=5+wave*2;spawnTimer=1.5;showNotice(`NIGHT ${String(wave).padStart(2,'0')} — THEY'RE LEARNING`,2300);updateHUD();}}
    for(const z of enemies){if(z.dead){z.fade-=dt;continue;}z.phase+=dt*7;z.flash=Math.max(0,z.flash-dt);const dx=player.x-z.x,dy=player.y-z.y,d=Math.hypot(dx,dy);if(d>.72){const waypoint=zombieWaypoint(z,zombieFlow);if(waypoint)moveZombie(z,waypoint.x,waypoint.y,dt);}
      if(d<.88&&z.attack<=0){z.attack=.9;player.health=Math.max(0,player.health-17);player.damage=1;ui.damageFlash.style.opacity='.72';setTimeout(()=>ui.damageFlash.style.opacity='0',180);showNotice('YOU ARE TAKING DAMAGE',600);updateHUD();if(player.health<=0){gameOver();break;}}z.attack=Math.max(0,z.attack-dt);
    }
    enemies=enemies.filter(z=>!z.dead||z.fade>0);
  }
  function spawnZombie(flow){
    const preferred=[[1.5,1.5],[17.5,1.5],[2.5,16.5],[16.5,16.5],[6.5,2.5],[14.5,3.5],[2.5,9.5],[17.5,10.5],[5.5,17.2],[13.5,16.5]];
    const allOpen=[];for(let y=0;y<MH;y++)for(let x=0;x<MW;x++)allOpen.push([x+.5,y+.5]);
    const valid=(p,minDistance)=>{
      const x=p[0],y=p[1],tx=Math.floor(x),ty=Math.floor(y);
      if(tx<0||ty<0||tx>=MW||ty>=MH||flow[ty*MW+tx]<0||!zombiePositionOpen(x,y))return false;
      if(Math.hypot(x-player.x,y-player.y)<minDistance)return false;
      return enemies.every(z=>z.dead||Math.hypot(x-z.x,y-z.y)>=zombieRadius*2+.1);
    };
    let choices=preferred.filter(p=>valid(p,6));
    if(!choices.length)choices=allOpen.filter(p=>valid(p,6));
    if(!choices.length)choices=allOpen.filter(p=>valid(p,3.5));
    if(!choices.length)choices=allOpen.filter(p=>valid(p,0));
    if(!choices.length)return false;
    const p=choices[(Math.random()*choices.length)|0];
    const limping=Math.random()<.40;
    enemies.push({x:p[0],y:p[1],height:0,verticalVelocity:0,hp:100,attack:Math.random(),phase:Math.random()*8,flash:0,dead:false,fade:0,type:Math.random(),limping,injuredLeg:limping&&(Math.random()<.5?'left':'right')});
    return true;
  }
  function drawWorld(){
    const sky=ctx.createLinearGradient(0,0,0,horizon);sky.addColorStop(0,'#111310');sky.addColorStop(.63,'#302f28');sky.addColorStop(1,'#595246');ctx.fillStyle=sky;ctx.fillRect(0,0,W,horizon);
    // Old concrete ceiling, with distant sodium light and timber crossbeams.
    const ceilingGlow=ctx.createRadialGradient(W*.52,horizon-12,8,W*.52,horizon-12,230);ceilingGlow.addColorStop(0,'#83775d26');ceilingGlow.addColorStop(1,'#07080700');ctx.fillStyle=ceilingGlow;ctx.fillRect(0,0,W,horizon);
    for(let b=0;b<5;b++){const y=55+b*43;ctx.fillStyle=b%2?'#080a09a8':'#171815a8';ctx.fillRect(0,y,W,3);ctx.fillStyle='#77705b22';ctx.fillRect(0,y+3,W,1);}
    // Perspective-cast flagstone floor with cracks, scattered grit, and a weak pool of light.
    const dirX=Math.cos(player.dir),dirY=Math.sin(player.dir),planeX=-dirY*planeScale,planeY=dirX*planeScale;
    for(let y=horizon+2;y<H;y+=4){const row=H/(2*(y-horizon)),leftX=dirX-planeX,leftY=dirY-planeY,rightX=dirX+planeX,rightY=dirY+planeY,stepX=row*(rightX-leftX)/W,stepY=row*(rightY-leftY)/W;let wx=player.x+row*leftX,wy=player.y+row*leftY;
      for(let x=0;x<W;x+=4){const tx=Math.floor(wx),ty=Math.floor(wy),fx=wx-tx,fy=wy-ty;const seam=fx<.025||fy<.025;const grain=hash(tx*17+Math.floor(fx*18),ty*21+Math.floor(fy*18));const lamp=Math.max(0,1-Math.hypot(wx-10.1,wy-14.25)*.37)*18;let shade=clamp(22+grain*14+lamp-row*1.65,5,47);if(seam)shade*=.45;if(grain>.94&&fx>.2&&fy>.2)shade+=7;ctx.fillStyle=`rgb(${shade+3},${shade+4},${shade+2})`;ctx.fillRect(x,y,4,4);wx+=stepX*4;wy+=stepY*4;}
    }
    // Low fog between the floor and the far wall.
    const fog=ctx.createLinearGradient(0,horizon-7,0,horizon+42);fog.addColorStop(0,'#57524700');fog.addColorStop(1,'#aaa18418');ctx.fillStyle=fog;ctx.fillRect(0,horizon-7,W,42);
    const aimScale=aimHeld?.62:1,viewPlane=planeScale*aimScale,step=2;
    for(let sx=0;sx<W;sx+=step){const camX=(2*sx/W-1)*viewPlane,rayX=dirX+(-dirY)*camX,rayY=dirY+dirX*camX;let mx=Math.floor(player.x),my=Math.floor(player.y),deltaX=Math.abs(1/(rayX||.00001)),deltaY=Math.abs(1/(rayY||.00001)),stepX,stepY,sideX,sideY;
      if(rayX<0){stepX=-1;sideX=(player.x-mx)*deltaX;}else{stepX=1;sideX=(mx+1-player.x)*deltaX;}if(rayY<0){stepY=-1;sideY=(player.y-my)*deltaY;}else{stepY=1;sideY=(my+1-player.y)*deltaY;}
      let side=0,guard=0;while(guard++<50){if(sideX<sideY){sideX+=deltaX;mx+=stepX;side=0;}else{sideY+=deltaY;my+=stepY;side=1;}if(mx<0||my<0||mx>=MW||my>=MH||MAP[my][mx]==='#')break;}
      const dist=Math.max(.12,side===0?sideX-deltaX:sideY-deltaY),lineH=Math.min(H*2,H/dist),top=Math.floor(horizon-lineH*.52),bottom=Math.floor(horizon+lineH*.48);zBuffer[sx]=zBuffer[sx+1]=dist;
      let wallX=side===0?player.y+dist*rayY:player.x+dist*rayX;wallX-=Math.floor(wallX);const band=Math.floor(wallX*12),grain=hash(mx*7+band,my*11+Math.floor((horizon-top)/Math.max(1,lineH)*19));
      const fogAmt=clamp(dist/14,0,.82),sideShade=side?.68:1;let base=47+(grain-.5)*16+(band%3===0?-8:0);base*=sideShade*(1-fogAmt*.7);const rr=clamp(base*1.12+8,8,105),gg=clamp(base*1.03+7,8,94),bb=clamp(base*.85+5,7,78);
      ctx.fillStyle=`rgb(${rr|0},${gg|0},${bb|0})`;ctx.fillRect(sx,top,step,bottom-top);
      // Mortar, aged plaster, and a chipped horizontal stone course.
      if((Math.floor((horizon-top)/Math.max(1,lineH)*12)%4)===0){ctx.fillStyle=`rgba(5,6,5,${.2*(1-fogAmt)})`;ctx.fillRect(sx,top+lineH*.28,step,Math.max(1,lineH*.018));}
      if(band%6===0){ctx.fillStyle=`rgba(8,9,7,${.3*(1-fogAmt)})`;ctx.fillRect(sx,top,1,bottom-top);}
      if(my===1&&dist<5){ctx.fillStyle=`rgba(178,133,71,${.11*(1-dist/5)})`;ctx.fillRect(sx,top,step,bottom-top);}
      if(dist>5){ctx.fillStyle=`rgba(59,56,47,${Math.min(.74,(dist-5)*.09)})`;ctx.fillRect(sx,top,step,bottom-top);}
    }
    drawProps(dirX,dirY,viewPlane);const visible=state==='intro'?previewZombies:enemies;drawEnemies(visible,dirX,dirY,viewPlane);drawWeapon();
    // A little film grain and fine scan texture keep the image tactile without hiding silhouettes.
    ctx.fillStyle='#08090714';for(let y=2;y<H;y+=4)ctx.fillRect(0,y,W,1);
    const shade=ctx.createRadialGradient(W/2,H*.48,110,W/2,H*.48,620);shade.addColorStop(0,'#00000000');shade.addColorStop(1,'#030403a8');ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);
  }
  const previewZombies=[{x:8.3,y:9.1,hp:100,phase:1.2,type:.2,dead:false,limping:true,injuredLeg:'left'},{x:12.4,y:8.4,hp:100,phase:4.7,type:.8,dead:false,limping:false},{x:6.4,y:5.9,hp:100,phase:3.1,type:.5,dead:false,limping:true,injuredLeg:'right'}];
  function drawProps(dirX,dirY,viewPlane){
    const dx=ammoCache.x-player.x,dy=ammoCache.y-player.y,forward=dx*dirX+dy*dirY,side=dx*(-dirY)+dy*dirX;if(forward<=.25)return;const cameraX=side/(forward*viewPlane),sx=W/2+cameraX*W/2,sz=Math.floor(sx),wall=zBuffer[clamp(sz,0,W-1)];if(forward>wall+.2||Math.abs(cameraX)>1.2)return;
    const h=H*.55/forward,w=h*.82,y=horizon+h*.27;ctx.save();ctx.translate(sx,y);ctx.scale(w/100,h/100);ctx.globalAlpha=clamp(1-forward/18,.25,1);
    ctx.fillStyle='#0a0c0a';ctx.fillRect(-53,57,106,13);ctx.fillStyle='#3c4034';ctx.fillRect(-48,18,96,44);ctx.fillStyle='#555944';ctx.fillRect(-44,13,88,10);ctx.fillStyle='#282d27';ctx.fillRect(-43,25,86,30);ctx.fillStyle='#717152';ctx.fillRect(-37,28,74,4);ctx.fillStyle='#171b17';ctx.fillRect(-16,35,32,14);ctx.fillStyle='#927a45';ctx.fillRect(-11,37,22,10);ctx.fillStyle='#c9a753';ctx.fillRect(-9,39,18,2);ctx.strokeStyle='#85816a';ctx.lineWidth=2;ctx.strokeRect(-48,18,96,44);ctx.fillStyle='#777a65';ctx.fillRect(-34,63,10,7);ctx.fillRect(24,63,10,7);
    ctx.fillStyle='#e3ca85';ctx.font='bold 8px monospace';ctx.textAlign='center';ctx.fillText('FIELD SUPPLY',0,8);ctx.restore();
  }
  function drawEnemies(list,dirX,dirY,viewPlane){
    const sorted=list.filter(z=>!z.dead||state==='intro');for(const z of sorted)z.depth=(z.x-player.x)*dirX+(z.y-player.y)*dirY;sorted.sort((a,b)=>b.depth-a.depth);
    for(const z of sorted){const dx=z.x-player.x,dy=z.y-player.y,side=dx*(-dirY)+dy*dirX,cameraX=side/(z.depth*viewPlane);if(Math.abs(cameraX)>1.6)continue;const sx=W/2+cameraX*W/2,humanPixels=H*1.36/z.depth*(HUMAN_HEIGHT/1.72),sh=humanPixels,sw=sh*(HUMAN_SHOULDER_WIDTH/HUMAN_HEIGHT),footY=horizon+H/(2*z.depth)-(z.height||0)*H/z.depth,top=footY-sh,alpha=z.dead?clamp(z.fade||.7,0,1):clamp(1-z.depth/23,.35,1);z.sprite=z.sprite||document.createElement('canvas');z.sprite.width=120;z.sprite.height=180;const sc=z.sprite.getContext('2d');sc.clearRect(0,0,120,180);drawZombieFigure(sc,z);
      ctx.save();ctx.globalAlpha=alpha;if(z.flash>0)ctx.filter='brightness(2.5) sepia(.7)';const left=Math.max(0,Math.floor(sx-sw/2)),right=Math.min(W-1,Math.ceil(sx+sw/2));
      for(let x=left;x<=right;x+=2){if(z.depth>zBuffer[x])continue;ctx.save();ctx.beginPath();ctx.rect(x,top,2,sh*1.12);ctx.clip();ctx.drawImage(z.sprite,sx-sw/2,top,sw,sh);ctx.restore();}
      ctx.restore();
    }
  }
  function drawZombieFigure(g,z){
    const swing=Math.sin(z.phase||0)*8,skin=z.type>.65?'#777568':'#6d7060',coat=z.type>.68?'#493d36':z.type<.26?'#44473c':'#343a34';
    g.save();
    // Normalize the authored 120x180 sprite to the exact 1:1 humanoid proportions.
    g.translate(60,180);g.scale(ZOMBIE_MODEL_SCALE_X,ZOMBIE_MODEL_SCALE_X);g.translate(0,-180);
    // Long, dragged legs with torn hems and heavy boots.
    if(z.limping){
      const gait=Math.sin(z.phase||0),drag=gait<-.15?-gait*4:0;
      const leftInjured=z.injuredLeg==='left',injuredShift=leftInjured?-3:3;
      const leftSwing=leftInjured?injuredShift+drag:Math.max(-4,gait*7);
      const rightSwing=leftInjured?Math.max(-4,-gait*7):injuredShift-drag;
      g.fillStyle='#111310';
      g.beginPath();g.moveTo(-20,111);g.lineTo(-2,111);g.lineTo(-5+leftSwing*.32,161);g.lineTo(-25+leftSwing*.32,163);g.closePath();g.fill();
      g.beginPath();g.moveTo(3,111);g.lineTo(22,109);g.lineTo(28+rightSwing*.32,160);g.lineTo(8+rightSwing*.32,163);g.closePath();g.fill();
      g.fillStyle=coat;g.fillRect(-28+leftSwing*.35,157,30,11);g.fillRect(6+rightSwing*.35,157,28,12);
      g.fillStyle='#77705b';g.fillRect(-14+leftSwing*.18,117,6,25);g.fillRect(11+rightSwing*.18,121,4,21);
      g.save();g.translate(0,113);g.rotate(leftInjured?-.055-Math.abs(gait)*.018:.055+Math.abs(gait)*.018);g.translate(0,-113);
    }else{
      g.fillStyle='#111310';g.beginPath();g.moveTo(-20,111);g.lineTo(-2,111);g.lineTo(-5+swing*.4,161);g.lineTo(-25+swing*.4,163);g.closePath();g.fill();g.beginPath();g.moveTo(3,111);g.lineTo(22,109);g.lineTo(28-swing*.35,160);g.lineTo(8-swing*.35,163);g.closePath();g.fill();
      g.fillStyle=coat;g.fillRect(-28+swing*.35,157,30,11);g.fillRect(6-swing*.3,157,28,12);g.fillStyle='#77705b';g.fillRect(-14,117,6,25);g.fillRect(11,121,4,21);
    }
    // Torso, ragged uniform, and a narrow strip of exposed neck.
    g.fillStyle=skin;g.fillRect(-7,46,15,16);g.fillStyle=coat;g.beginPath();g.moveTo(-23,59);g.lineTo(20,57);g.lineTo(27,113);g.lineTo(13,122);g.lineTo(0,114);g.lineTo(-15,124);g.lineTo(-28,113);g.closePath();g.fill();
    g.fillStyle='#77705b';g.beginPath();g.moveTo(-18,70);g.lineTo(-9,69);g.lineTo(-12,93);g.lineTo(-20,96);g.closePath();g.fill();g.fillStyle='#1e211c';g.fillRect(2,69,3,31);g.fillStyle='#9a3428';g.fillRect(-4,81,6,8);g.fillStyle='#b4a57f';g.fillRect(11,65,4,3);g.fillRect(11,72,4,3);
    // Shoulders and reaching, crooked arms.
    g.save();g.translate(-20,63);g.rotate(-.16+Math.sin(z.phase||0)*.055);g.fillStyle=coat;g.fillRect(-9,-5,18,18);g.fillStyle=skin;g.beginPath();g.moveTo(-8,8);g.lineTo(8,9);g.lineTo(16,45);g.lineTo(6,53);g.lineTo(-3,34);g.closePath();g.fill();g.fillStyle='#373a31';g.fillRect(5,45,11,7);g.restore();
    g.save();g.translate(20,62);g.rotate(.48+Math.sin((z.phase||0)+1)*.07);g.fillStyle=coat;g.fillRect(-8,-5,18,17);g.fillStyle=skin;g.beginPath();g.moveTo(-7,8);g.lineTo(8,7);g.lineTo(12,40);g.lineTo(3,53);g.lineTo(-5,40);g.closePath();g.fill();g.fillStyle='#73715f';g.fillRect(1,47,10,6);g.restore();
    // Hunched head with torn hairline, sunken sockets, and an ember eye.
    g.fillStyle=skin;g.beginPath();g.ellipse(0,36,16,19,-.12,0,TAU);g.fill();g.fillStyle='#292921';g.beginPath();g.moveTo(-16,31);g.lineTo(-13,19);g.lineTo(-3,16);g.lineTo(2,20);g.lineTo(10,17);g.lineTo(16,27);g.lineTo(11,30);g.lineTo(1,27);g.lineTo(-8,31);g.closePath();g.fill();
    g.fillStyle='#171916';g.fillRect(-9,34,6,4);g.fillRect(4,33,6,4);g.fillStyle='#ad382b';g.fillRect(-8,35,3,2);g.fillRect(5,34,3,2);g.fillStyle='#c2b79a';g.fillRect(-5,46,10,2);g.fillStyle='#30251f';g.fillRect(-3,48,7,3);
    // Scars and dried blood.
    g.fillStyle='#94372b';g.fillRect(-13,42,3,5);g.fillRect(11,39,2,5);g.fillStyle='#c0b49a55';g.fillRect(-12,30,4,1);
    if(z.limping)g.restore();
    g.restore();
  }
  function drawWeapon(){
    const sway=Math.sin(player.walk||frame*.035)*4,raise=player.recoil*12+(player.reload>0?Math.sin((1.15-player.reload)*Math.PI)*33:0),x=W*.7+sway,y=H+38+raise;
    ctx.save();ctx.translate(x,y);ctx.rotate(-.07);
    // Forearm, wrapped glove, slide, and battered service pistol.
    ctx.fillStyle='#282c29';ctx.beginPath();ctx.moveTo(-61,-26);ctx.lineTo(-10,-52);ctx.lineTo(26,-15);ctx.lineTo(72,73);ctx.lineTo(-54,91);ctx.closePath();ctx.fill();ctx.fillStyle='#635b49';ctx.beginPath();ctx.moveTo(-31,-39);ctx.lineTo(9,-54);ctx.lineTo(38,-16);ctx.lineTo(6,25);ctx.lineTo(-43,2);ctx.closePath();ctx.fill();ctx.fillStyle='#20231f';ctx.beginPath();ctx.moveTo(-10,-79);ctx.lineTo(74,-73);ctx.lineTo(72,-30);ctx.lineTo(-18,-31);ctx.closePath();ctx.fill();ctx.fillStyle='#505147';ctx.fillRect(-11,-75,77,5);ctx.fillStyle='#111411';ctx.fillRect(45,-85,45,16);ctx.fillStyle='#6c6b5b';ctx.fillRect(3,-68,43,3);ctx.fillStyle='#151815';ctx.fillRect(9,-32,23,53);ctx.fillStyle='#4b4d43';ctx.fillRect(11,-29,19,40);ctx.fillStyle='#282b26';ctx.fillRect(13,-26,15,32);ctx.fillStyle='#8c8063';ctx.fillRect(5,-57,8,2);ctx.fillRect(58,-67,6,2);
    ctx.strokeStyle='#151815';ctx.lineWidth=4;ctx.beginPath();ctx.arc(37,-34,11,0,Math.PI);ctx.stroke();ctx.fillStyle='#6f6853';ctx.fillRect(-45,-8,33,5);ctx.fillStyle='#242722';ctx.fillRect(-42,0,9,24);ctx.fillStyle='#b09b6d';ctx.fillRect(-23,11,3,4);ctx.restore();
    if(player.muzzle>0){const flash=ctx.createRadialGradient(x+68,y-87,2,x+68,y-87,62);flash.addColorStop(0,'#fff6c9');flash.addColorStop(.15,'#ffb83c');flash.addColorStop(1,'#e9451500');ctx.fillStyle=flash;ctx.fillRect(x+5,y-150,130,130);ctx.fillStyle='#fff0c8';ctx.beginPath();ctx.moveTo(x+66,y-83);ctx.lineTo(x+58,y-111);ctx.lineTo(x+74,y-96);ctx.lineTo(x+85,y-120);ctx.lineTo(x+83,y-87);ctx.lineTo(x+104,y-98);ctx.lineTo(x+88,y-77);ctx.closePath();ctx.fill();}
  }
  function loop(now){const dt=Math.min(.05,(now-lastTime)/1000||0);lastTime=now;update(dt);drawWorld();requestAnimationFrame(loop);}
  updateHUD();requestAnimationFrame(loop);
})();
