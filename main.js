'use strict';
const $=id=>document.getElementById(id), canvas=$('board'), ctx=canvas.getContext('2d');
const labels='ABCDE', recommended=[3,2,0,1,0], buttons=[...document.querySelectorAll('.unit')];
let build=recommended.slice(),selected=0,wave=0,hp=5,battle=null,paused=false,speed=1;
let effects=[],spriteTime=0,accumulator=0,sound=true,audio=null;

const paper='#fff7da',ink='#193d35',TAU=Math.PI*2;
function unlock(){
  try{if(!audio&&sound)audio=new (window.AudioContext||window.webkitAudioContext)();if(audio?.state==='suspended')audio.resume()}catch{}
}
function beep(freq,dur=.1,amp=.045,type='sine',to=freq*1.4){
  if(!audio||!sound)return;
  const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();
  o.type=type;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(to,t+dur);
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(amp,t+.009);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  o.connect(g);g.connect(audio.destination);o.start();o.stop(t+dur+.02);
}
function chime(ok){(ok?[440,554,659,880]:[293,220,147]).forEach((f,i)=>setTimeout(()=>beep(f,.21,.05,'triangle',f),i*95))}
function fill(c,color,edge,w=1){
  if(color){c.fillStyle=color;c.fill()}if(edge){c.lineWidth=w;c.strokeStyle=edge;c.stroke()}
}
function oval(c,x,y,w,h,f,s,d){c.beginPath();c.ellipse(x,y,w,h,0,0,TAU);fill(c,f,s,d)}
function shape(c,p,f,s,d){
  c.beginPath();c.moveTo(...p[0]);for(let i=1;i<p.length;i++)c.lineTo(...p[i]);
  if(f)c.closePath();fill(c,f,s,d);
}

// Rear camera sessions are only opened by the user. No network transmission of camera frames.
const video=$('video'),buffer=document.createElement('canvas'),bc=buffer.getContext('2d',{willReadFrequently:true});
let live=false,feed=null,worker=null,tracker=new BoardTracker(),sequence=0,busy=false,back=true,captureAt=0,first=true;
const sheetView=new PaperView();
let onPaper=false;
let timer=0,streamReady=false,awaitingStart=0;
function notice(text,duration=2200){
  clearTimeout(timer);$('message').textContent=text;$('message').hidden=!text;
  timer=setTimeout(()=>$('message').hidden=true,duration);
}
function showSlots(){
  const cells=tracker.values;
  $('slots').replaceChildren(...cells.map((v,i)=>{
    const span=document.createElement('span'),b=document.createElement('b');
    if(v>0){span.className='occupied';span.style.setProperty('--towerColor',towers[v].color)}
    b.textContent=labels[i];span.dataset.type=v;
    span.append(b,v<0?'定位中':towers[v].name);return span;
  }));
}
function signal(now){
  const ok=tracker.pose&&now-tracker.last<680;
  const locked=ok&&tracker.values.every(x=>x>=0)&&tracker.readable===5;
  let message=!streamReady?'等待相机权限':!ok?(tracker.pose?'遮挡 · 保留原阵型':'请拍全四角'):locked?'五孔已锁定':'识别到 '+tracker.readable+' / 5 孔';
  if($('signal').textContent!==message)$('signal').textContent=message;
  $('signal').classList.toggle('ok',!!locked);
}
function accept(result,serial){
  if(!live||serial!==sequence)return;
  busy=false;
  const now=performance.now();
  if(now-captureAt>900)return;
  if(onPaper&& (result||!sheetView.place||now-sheetView.at>210))sheetView.capture(buffer,result,now);
  const changed=tracker.push(result,now);
  if(changed.length){
    if(first){
      if(!battle&&!tracker.values.every(x=>x>=0)){showSlots();signal(now);return}
      first=false;
      for(let i=0;i<5;i++)if(tracker.values[i]>=0){
        replaceTower(i,tracker.values[i]);
        birth[i]=now+i*48;
      }
      document.body.classList.add('reveal');
      setTimeout(()=>document.body.classList.remove('reveal'),720);
      notice('阵型已同步',1150);
    }else for(let i of changed)replaceTower(i,tracker.values[i]);
    showSlots();update();beep(510,.085,.025);
  }
  signal(now);
}
function stopFeed(){
  ++sequence;sheetView.reset();
  if(feed)for(const track of feed.getTracks())track.stop();
  feed=null;busy=false;streamReady=false;video.srcObject=null;
  if(worker)worker.terminate();worker=null;
  buffer.width=buffer.height=1;
}
function leave(){
  stopFeed();live=false;onPaper=false;selected=0;
  update();
}
function failCamera(e){
  leave();
  const why=e?.name==='NotAllowedError'?'请在 Safari 网站设置中允许相机，再重试':e?.name==='NotFoundError'?'没有找到可用摄像头':e?.name==='NotReadableError'?'镜头被占用，请关闭其他相机应用':'请用 Safari 打开 HTTPS 游戏链接';
  $('tip').textContent=why;notice('镜头未开启 · 可继续触屏布阵',3600);
}
async function connect(){
  stopFeed();
  const serial=sequence;
  tracker=new BoardTracker();selected=0;live=true;first=true;
  $('message').hidden=true;showSlots();update();signal(performance.now());
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('No camera API');
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      facingMode:{ideal:back?'environment':'user'},width:{ideal:1280},height:{ideal:960},frameRate:{ideal:24,max:30}
    }});
    if(serial!==sequence){stream.getTracks().forEach(t=>t.stop());return}
    feed=stream;
    stream.getVideoTracks()[0].onended=()=>{if(serial===sequence){leave();notice('摄像头已断开，保留当前阵型')}};
    video.muted=true;video.playsInline=true;video.srcObject=stream;
    await video.play();
    if(serial!==sequence)return;
    streamReady=true;awaitingStart=performance.now();
    try{
      worker=new Worker('reader.worker.js');
      worker.onmessage=e=>accept(e.data.result,e.data.serial);
      worker.onerror=e=>{if(serial===sequence){e.preventDefault();worker?.terminate();worker=null;busy=false}};
    }catch{worker=null}
    signal(performance.now());
  }catch(e){if(serial===sequence)failCamera(e)}
}
function scanFrame(now){
  if(!live||!streamReady||document.hidden)return;
  signal(now);
  if(video.paused||video.readyState<2||video.videoWidth===0){
    if(now-awaitingStart>4000){$('signal').textContent='点预览恢复镜头'}
    return;
  }
  awaitingStart=now;
  if(busy&&now-captureAt>1700){worker?.terminate();worker=null;busy=false}
  if(busy||now-captureAt<(worker?(onPaper?56:100):(onPaper?100:160)))return;
  const factor=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight));
  const w=Math.round(video.videoWidth*factor),h=Math.round(video.videoHeight*factor);
  if(w!==buffer.width||h!==buffer.height){buffer.width=w;buffer.height=h;tracker.pose=null;tracker.votes.fill(0)}
  captureAt=now;
  try{
    bc.drawImage(video,0,0,w,h);
    const frame=bc.getImageData(0,0,w,h);
    busy=true;
    if(worker)worker.postMessage({width:w,height:h,bytes:frame.data.buffer,serial:sequence},[frame.data.buffer]);
    else accept(readPhoto(frame),sequence);
  }catch{busy=false;worker?.terminate();worker=null}
}
$('mode').onclick=()=>{
  unlock();
  onPaper=!onPaper;sheetView.reset();$('message').hidden=true;
  if(!live){back=true;connect()}else update();
};
$('scan').onclick=()=>{unlock();if(live)leave();else connect()};
$('flip').onclick=()=>{back=!back;connect()};
$('monitor').onclick=()=>{if(video.paused)video.play().catch(()=>connect());};
window.addEventListener('pagehide',()=>{if(live)leave()});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&battle&&!battle.done){paused=true;update()}
  if(!document.hidden&&live&&streamReady)video.play().catch(()=>{});
});

const birth=sites.map(()=>-9000);
let art,map,ready=false;
async function decodeSurface(src){
  const img=new Image();
  const loaded=new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject});
  img.src=src;
  await loaded;
  if(img.decode)await img.decode();
  if(!img.naturalWidth||!img.naturalHeight)throw Error('图片解码失败');
  // Keep a decoded surface instead of attempting to draw a partly loaded image on every frame.
  const sheet=document.createElement('canvas');
  sheet.width=img.naturalWidth;sheet.height=img.naturalHeight;
  sheet.getContext('2d').drawImage(img,0,0);
  return sheet;
}
async function prepare(){
  try{
    const load=name=>decodeSurface(packedArt[name]).catch(()=>decodeSurface(name+'.png'));
    [art,map]=await Promise.all([load('sprites'),load('forest')]);
    paintFoe();
    paintDeck();
    draw(performance.now());
    $('loading').hidden=true;document.body.classList.remove('loading');
    ready=true;
    update();
    requestAnimationFrame(frame);
  }catch(error){
    console.error(error);
    $('loadText').textContent='战场载入失败，请重试';
    $('reload').hidden=false;
  }
}
$('reload').onclick=()=>location.reload();
function sprite(c,i,x,y,size,sy=size){
  // Sprite bounds in original atlas coordinates. The mobile version is downsampled.
  const bounds=[[77,0,410,506],[552,18,439,490],[1067,0,426,508],
                [42,580,430,415],[521,527,476,489],[998,517,538,496]];
  const [x0,y0,w,h]=bounds[i],sx=art.width/1536,sy0=art.height/1024;
  const width=size*w/h;
  c.drawImage(art,x0*sx,y0*sy0,w*sx,h*sy0,x-width/2,y-sy/2,width,sy);
}
function paintFoe(){
  const c=$('foe').getContext('2d');
  c.clearRect(0,0,100,100);
  sprite(c,3+wave,50,50,88);
}
function paintDeck(){
  buttons.forEach((b,i)=>{
    const c=b.querySelector('canvas').getContext('2d');
    c.clearRect(0,0,192,192);sprite(c,i,i===0?90:97,96,179);
  });
}
function tower(c,k,x,y,scale=1,fire=0){
  c.save();c.translate(x,y);c.scale(scale,scale);c.lineJoin='round';c.lineCap='round';
  oval(c,0,10,17,5,'#05211c51');oval(c,0,10,13,3.5,'#05211c85');
  const h=k===1?40:38;
  sprite(c,k-1,k===1?-1.2:0,11-h/2+fire*2,h,h-fire*2);
  c.restore();
}
function eventFX(type,p,q,k){
  if(type==='shot'){
    effects.push({p,q,k,age:0,dur:k===1?.18:.37});
    if(k===2)beep(120,.18,.07,'triangle',35);
    if(k===1)beep(630,.08,.016,'triangle',230);
    if(k===3)beep(920,.19,.015,'sine',1580);
  }else if(type==='kill'){effects.push({p,q:p,k:0,age:0,dur:.32});beep(440,.08,.012)}
  else{beep(195,.3,.04,'sawtooth',70);$('flash').animate([{boxShadow:'inset 0 0 32px 9px #ff4d28'},{boxShadow:'inset 0 0 0 transparent'}],350)}
}
function monster(e,view){
  const c=ctx,b=e.boss,fox=wave===1&&!b;
  const [sx,sy]=e.pos;
  const turn=e.s<73||e.s>329||(e.s>=153&&e.s<=249);
  const lane=b?0:((e.id%3)-1)*2.6;
  const bob=Math.sin(spriteTime*(fox?15:b?6:10)+e.id);
  const size=b?39:fox?23:24;
  const feet=sy+(turn?lane:0)+5;
  const centerX=sx+(turn?0:lane);
  c.save();
  if(view){
    const z=view.size(sx,sy);
    c.translate(...view.place(centerX,sy+(turn?lane:0)));c.scale(z,z);c.translate(0,5);
  }else c.translate(centerX,feet);
  c.lineJoin='round';
  oval(c,0,0,size*.39,size*.12,'#1d0e3080');
  if(e.slow>0){
    oval(c,0,-.5,size*.43,size*.16,'#8beefb80','#b1ffff',1);
    for(let i=0;i<5;i++)oval(c,Math.sin(spriteTime*4+i*3)*size*.4,Math.cos(i+spriteTime*3)*6-4,.8,.8,'#81ffff');
  }
  c.save();
  c.translate(0,bob*1.1);
  c.rotate(bob*(b?.025:.06));
  sprite(c,b?5:fox?4:3,0,-size*.43,size);
  if(e.hit>0)oval(c,0,-size*.39,size*.29,size*.25,'rgba(255,240,175,'+e.hit*2.7+')');
  c.restore();
  const barY=-size-1.5,half=b?14:8;
  c.lineCap='round';
  shape(c,[[-half,barY],[half,barY]],null,'#24112a',3.4);
  shape(c,[[-half,barY],[-half+2*half*e.hp/e.full,barY]],null,e.slow>0?'#6ee6ff':b?'#ff9b47':'#ff5d60',1.85);
  c.restore();
}
function draw(time){
  const c=ctx,t=time/1000;
  c.setTransform(1,0,0,1,0,0);
  c.globalAlpha=1;c.globalCompositeOperation='source-over';
  c.clearRect(0,0,canvas.width,canvas.height);
  const view=live&&onPaper?sheetView:null;
  if(!view)c.drawImage(map,0,0,canvas.width,canvas.height);
  c.setTransform(canvas.width/297,0,0,canvas.height/210,0,0);
  c.lineCap='round';c.lineJoin='round';
  if(view){
    if(!view.render(c,video,time,first))return;
    for(let i=0;i<5;i++)view.base(c,...sites[i],build[i]);
  }else{
    for(let i=0;i<33;i++){
      const u=i*11.654;
      oval(c,14+(i*73)%267+Math.sin(t+u)*3,10+(i*41)%188+Math.cos(t*.9+u)*3,.58,.58,'rgba(255,250,168,'+(.46+.39*Math.sin(t*1.7+u))+')');
    }
    if(!battle)for(let i=0;i<18;i++){
      let [x,y]=atRoad((i*22+t*10)%405);
      oval(c,x,y,.8,.8,'#fff8ccce');
    }
    if(!live&&selected&&focusIndex>=0){
      const [x,y]=sites[focusIndex],rad=towers[selected].range;
      c.setLineDash([2,2]);oval(c,x,y,rad,rad,'#fffec034','#fffce3',.65);c.setLineDash([]);
    }
  }
  for(let i=0;i<5;i++){
    const [x,y]=sites[i],k=build[i],unseen=live&&first&&!battle;
    c.save();
    if(view){
      const z=view.size(x,y);
      c.translate(...view.place(x,y));c.scale(z,z);
    }else c.translate(x,y);
    if(k&&!unseen){
      const a=Math.max(0,Math.min(1,(time-birth[i])/390));
      if(a<1)oval(c,0,6,6+a*17,3+a*7,null,'rgba(255,252,182,'+(1-a)+')',2.2);
      if(a>0)tower(c,k,0,4-12*(1-a)**3,.99*Math.min(1,a*4)*(1+.16*Math.sin(a*Math.PI)),battle&&battle.cd[i]>towers[k].cd-.09?1:0);
    }else{
      oval(c,0,3,13,10,'#092d24ac','#ffe5a4',.76);
      oval(c,0,3,11,8,null,'#ffe7ac8c',.4);
      shape(c,[[-4,3],[4,3]],null,'#ffe6ad',1.5);shape(c,[[0,-1],[0,7]],null,'#ffe6ad',1.5);
    }
    if(!battle&&!view){
      oval(c,-15,-9,5.8,5.8,ink,'#ffdc8d',.6);
      c.font='bold 7.6px system-ui';c.textAlign='center';c.fillStyle=paper;c.fillText(labels[i],-15,-6.3);
    }
    c.restore()
  }
  if(battle){
    for(const e of battle.creeps)monster(e,view);
  }else if(!(live&&first)){
    // A sentry in the portal previews the first enemy type of the upcoming wave.
    const [px,py]=view?view.place(24,58):[24,58];
    sprite(c,wave===1?4:3,px,py+Math.sin(t*3)*1.2,19*(view?view.size(24,58):1));
  }
  for(let fx of effects){
    const {p,q,k}=fx,a=fx.age/fx.dur,clr=['#fff9bb','#ffed79','#ff7e34','#73deff'][k];
    const start=view?view.place(...p):p.slice(),end=view?view.place(...q):q;
    start[1]-=8*(view?view.size(...p):1);
    c.globalAlpha=Math.max(0,1-a*a);
    if(k){
      const u=Math.min(1,a*2.7),v=Math.max(0,u-(k===1?.38:.2));
      const point=b=>[start[0]*(1-b)+end[0]*b,start[1]*(1-b)+end[1]*b-(k===2?Math.sin(b*Math.PI)*10 :0)];
      const tip=point(u);
      shape(c,[point(v),tip],null,clr,k===1?1.2:2);
      shape(c,[point(v),tip],null,paper,.55);
      oval(c,...tip,(k===1?1.35:2.5),(k===1?1.35:2.5),k===2?'#542718':paper,clr,.6)
    }
    if(k!==1&&(!k||a>.28)){
      const r=(k===0?10:k===2?24:19 )*(k?(a-.28)/.72:a)*(view?view.size(...q):1);
      oval(c,...end,r,r,k===0?null:clr+'4f',clr,1);
      for(let j=0;j<7;j++)oval(c,end[0]+Math.sin(j*TAU/7)*r,end[1]+Math.cos(j*TAU/7)*r,1.16,1.16,'#fffbd0');
    }
    c.globalAlpha=1
  }
}

let focusIndex=-1;
function replaceTower(i,k){
  if(build[i]===k)return;
  build[i]=k;birth[i]=performance.now();
  if(battle&&!battle.done){
    battle.built[i]=k;
    battle.cd[i]=k?Math.min(.18,towers[k].cd):0;
  }
}
function update(){
  const active=!!battle&&!battle.done,done=!!battle&&battle.done;
  document.body.classList.toggle('running',active);
  document.body.classList.toggle('ended',done);
  document.body.classList.toggle('paperMode',onPaper);
  const mode=$('mode');
  const container=active?$('battleMode'):$('viewMode');
  if(mode.parentElement!==container)container.append(mode);
  mode.disabled=!ready;
  mode.setAttribute('aria-pressed',String(onPaper));
  mode.querySelector('span').textContent=onPaper?'童话战场':'纸上实景';
  $('recenter').hidden=!onPaper||(!first&&sheetView.valid(performance.now()));
  if(ready)paintFoe();
  $('liveControls').hidden=!live;$('deck').hidden=live||done;
  $('resetBuild').hidden=live||done;
  $('prep').textContent=onPaper?'纸上实景':live?'实体布阵':active?'调整阵型':'布置防线';
  $('prep').parentElement.hidden=done;
  $('tip').hidden=done;
  $('fight').hidden=!active;$('finish').hidden=!done;
  $('life').textContent=(battle?.hp??hp)+' / 5';
  $('wave').textContent='第 '+(wave+1)+' / 3 波';
  $('begin').hidden=!!battle;
  $('begin').disabled=!ready||!build.some(Boolean)||(live&&first);
  $('begin').querySelector('span').textContent=wave?'迎战下波':'开始防守';
  $('scan').querySelector('span').textContent=live?'关闭镜头':'实时识别';
  $('scan').hidden=done&&!live;
  document.body.classList.toggle('scanning',live&&first&&!battle);
  document.body.classList.toggle('liveGame',live);
  $('scan').disabled=!ready;
  $('source').textContent='已部署 '+(live&&first?0:build.filter(Boolean).length)+' / 5 座塔';
  $('tip').textContent=live?(first?'让地图的四个角标都进入镜头':onPaper?'保持四角入镜，移动塔牌即可换塔':'移动纸上塔牌，实时调整阵型'):selected?'已选'+towers[selected].name+' · 点同类塔可拆除':'点选塔牌，再轻点地图上的塔位';
  $('resetBuild').textContent=build.some(Boolean)?'清空':'推荐阵型';
  buttons.forEach((b,i)=>{
    b.querySelector('i').textContent='×'+build.filter(x=>x===i+1).length;
    b.setAttribute('aria-pressed',String(selected===i+1));
  });
  if(active){
    $('pause').classList.toggle('paused',paused);
    $('waveTitle').textContent=paused?'已暂停':waves[wave].name;
    $('speed').textContent=speed+'× 速度';$('pause').textContent=paused?'继续':'暂停';$('retry').hidden=!paused;
  }
}
buttons.forEach((b,i)=>b.onclick=()=>{
  unlock();selected=selected===i+1?0:i+1;focusIndex=build.indexOf(selected);beep(400+i*105);update()
});
canvas.onclick=e=>{
  if(live||(battle&&battle.done))return;
  unlock();
  const r=canvas.getBoundingClientRect(),p=[(e.clientX-r.left)/r.width*297,(e.clientY-r.top)/r.height*210];
  const i=sites.findIndex(q=>distance(p,q)<21);
  if(i<0)return;
  if(!selected){
    selected=build[i];focusIndex=i;update();
    if(!selected)notice('请先点选一种塔');return;
  }
  focusIndex=i;replaceTower(i,build[i]===selected?0:selected);beep(665);update()
}
$('resetBuild').onclick=()=>{
  const target=build.some(Boolean)?[0,0,0,0,0]:recommended;
  target.forEach((v,i)=>replaceTower(i,v));selected=0;update();beep(550);
};
$('help').onclick=()=>$('modal').showModal();
$('close').onclick=()=>$('modal').close();

$('audio').onclick=()=>{
  sound=!sound;$('audio').setAttribute('aria-label',sound?'关闭声音':'打开声音');
  $('audio').querySelector('use').setAttribute('href',sound?'#sound':'#muted');unlock();beep(540);
}
$('begin').onclick=()=>{
  if(!ready||$('begin').disabled)return;
  unlock();beep(330,.23,.045,'triangle',740);
  battle=new Battle(wave,hp,build);paused=false;accumulator=0;selected=0;effects=[];update();
  $('bar').style.width='0%';$('count').textContent='迎敌中';
}
$('speed').onclick=()=>{speed=3-speed;update()};
$('pause').onclick=()=>{paused=!paused;update()};
$('retry').onclick=()=>{battle=null;effects=[];update()};
$('reset').onclick=()=>{
  battle=null;hp=5;wave=0;effects=[];$('prep').textContent='布置防线';update()
}
function endWave(){
  hp=battle.hp;
  if(hp>0&&wave<2){
    chime(true);wave++;battle=null;effects=[];
    notice('第 '+wave+' 波守住了 · '+waves[wave].name);
    update();
  }else{
    chime(hp>0);
    $('outcome').textContent=hp?'河谷守住了！':'营地失守';
    $('record').textContent=hp?'击退三波雾怪，营地剩余 '+hp+' 点生命。':'第 '+(wave+1)+' 波突破了防线。试试在弯道前放霜晶塔，旁边布置火炮塔。';
    update();
  }
}
let last=0;
function frame(time){
  scanFrame(time);
  const dt=Math.min(.08,(time-last)/1000);last=time;
  const locating=onPaper&&(first||!sheetView.valid(time));
  if(onPaper){
    $('recenter').hidden=!locating;
    const prompt=battle&&!battle.done?'战斗暂缓 · 请拍全四角':!streamReady?'等待相机开启':first&&sheetView.valid(time)?'正在确认五个塔位':'请拍全地图四个角标';
    if(locating&&$('recenter').textContent!==prompt)$('recenter').textContent=prompt;
    $('begin').disabled=locating||!ready||!build.some(Boolean);
  }
  if(battle&&!battle.done&&!paused&&!locating&&!$('modal').open){
    accumulator+=dt*speed;
    while(accumulator>=1/60&&!battle.done){
      battle.step(1/60,eventFX);accumulator-=1/60;spriteTime+=1/60;
      for(let fx of effects)fx.age+=1/60;
      effects=effects.filter(f=>f.age<f.dur)
    }
    const cleared=battle.spawned-battle.creeps.length;
    $('bar').style.width=(100*cleared/battle.flock.count)+'%';
    $('count').textContent='击退 '+battle.killed+' / '+battle.flock.count;
    $('life').textContent=battle.hp+' / 5';
    if(battle.done)endWave();
  }
  draw(time);requestAnimationFrame(frame);
}
update();prepare();
