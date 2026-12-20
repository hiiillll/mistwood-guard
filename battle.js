const road=[[25,63],[98,63],[98,143],[194,143],[194,63],[270,63]];
const roadLength=405;
function atRoad(d){
  for(let i=1;i<road.length;i++){
    let p=road[i-1],q=road[i],len=distance(p,q);
    if(d<=len)return [p[0]+d*(q[0]-p[0])/len,p[1]+d*(q[1]-p[1])/len];
    d-=len;
  }
  return road[road.length-1];
}
const towers=[
  {name:'空位',color:'#849463'},
  {name:'风弩塔',color:'#3fb677',range:57,cd:.30,damage:13},
  {name:'火炮塔',color:'#f0753c',range:53,cd:1.24,damage:36},
  {name:'霜晶塔',color:'#52bafa',range:52,cd:.70,damage:6}
];
const waves=[
 {name:'雾团出没',count:8,gap:.88,speed:26,hp:68},
 {name:'疾行小队',count:12,gap:.52,speed:33,hp:101},
 {name:'雾王来袭',count:15,gap:.52,speed:30,hp:125}
];
class Battle{
  constructor(wave,hp,build){
    this.wave=wave;this.hp=hp;this.flock=waves[wave];this.built=build.slice();
    this.time=0;this.spawned=0;this.killed=0;this.creeps=[];this.cd=sites.map(()=>0);this.done=false;
  }
  step(dt,emit=()=>{}){
    if(this.done)return;
    this.time+=dt;
    const w=this.flock;
    if(this.spawned<w.count&&this.time>=this.spawned*w.gap){
      const boss=this.wave===2&&this.spawned===w.count-1;
      const hp=boss?465:w.hp;
      this.creeps.push({id:this.spawned++,pos:road[0],s:0,slow:0,hit:0,hp,full:hp,speed:boss?19:w.speed,boss});
    }
    for(let e of this.creeps){
      e.s+=e.speed*(e.slow>0?.46:1)*dt;
      e.pos=atRoad(e.s);e.hit-=dt;e.slow-=dt;
    }
    this.built.forEach((kind,i)=>{
      if(!kind||((this.cd[i]-=dt)>0))return;
      const t=towers[kind],p=sites[i];
      let target=null;
      for(let e of this.creeps){
        if(e.hp>0&&distance(p,e.pos)<=t.range&&(!target||e.s>target.s))target=e;
      }
      if(!target)return;
      this.cd[i]=t.cd;
      emit('shot',p,target.pos,kind);
      for(let e of this.creeps){
        if(e.hp<=0)continue;
        if(e!==target&&(kind===1||distance(target.pos,e.pos)>(kind===2?24:19)))continue;
        e.hp-=t.damage;e.hit=.13;
        if(kind===3)e.slow=1.65;
        if(e.hp<=0){this.killed++;emit('kill',e.pos)}
      }
    });
    this.creeps=this.creeps.filter(e=>{
      if(e.hp<=0)return false;
      if(e.s<roadLength)return true;
      this.hp=Math.max(0,this.hp-(e.boss?3:1));emit('leak',e.pos);return false;
    });
    this.done=this.hp<=0||(!this.creeps.length&&this.spawned===w.count);
  }
}
if(typeof module!=='undefined')module.exports=Battle;



