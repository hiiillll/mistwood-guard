// Board coordinates are millimetres from the upper left of the printed A4 sheet.
const sites=[[64,99],[131,107],[148,175],[226,107],[227,32]];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const corners=[[17,17],[280,17],[280,193],[17,193]];
function project(q){
  const [[x,y],[u,v],[r,s],[a,b]]=q;
  const dx=u-r,dy=v-s,ex=a-r,ey=b-s,z=dx*ey-ex*dy;
  if(Math.abs(z)<1)return null;
  const h=((x-u+r-a)*ey-(y-v+s-b)*ex)/z;
  const k=((y-v+s-b)*dx-(x-u+r-a)*dy)/z;
  return (X,Y)=>{
    let l=(X-17)/263,m=(Y-17)/176,d=1+h*l+k*m;
    return [(x+(u-x+h*u)*l+(a-x+k*a)*m)/d,(y+(v-y+h*v)*l+(b-y+k*b)*m)/d];
  };
}

let lastThreshold=95;
function readPhoto({data,width:w,height:h}){
  const n=w*h,lum=new Uint8Array(n),seen=new Uint8Array(n),queue=new Int32Array(n);
  for(let i=0;i<n;i++)lum[i]=(data[4*i]*3+data[4*i+1]*6+data[4*i+2])/10;
  function components(t){
    const min=Math.min(w,h)*.018,max=Math.min(w,h)*.18,rings=[],dots=[];
    seen.fill(0);
    for(let start=0;start<n;start++){
      if(seen[start]||lum[start]>=t)continue;
      let left=w,right=0,top=h,bottom=0,sumX=0,sumY=0;
      let end=1;queue[0]=start;seen[start]=1;
      for(let i=0;i<end;i++){
        const p=queue[i],x=p%w,y=(p/w)|0;
        if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
        sumX+=x;sumY+=y;
        for(let j=0;j<4;j++){
          const a=p+(j===0?-w:j===1?w:j===2?-1:1);
          if(a>=0&&a<n&&!seen[a]&&lum[a]<t&&!(j===2&&x===0||j===3&&x===w-1)){queue[end++]=a;seen[a]=1}
        }
      }
      const dx=right-left+1,dy=bottom-top+1,sz=Math.sqrt(dx*dy),fill=end/(dx*dy);
      if(dx>dy*2.1||dy>dx*2.1||sz>max||sz<min*.14)continue;
      if(sz>min&&fill>.25&&fill<.84)rings.push([sumX/end,sumY/end,sz,end]);
      if(sz<max*.4&&fill>.49)dots.push([sumX/end,sumY/end,sz,end]);
    }
    const out=[];
    for(let r of rings){
      let d=dots.find(d=>d[3]/r[3]>.033&&d[3]/r[3]<.16&&distance(d,r)<.1*r[2]);
      if(d)out.push([d[0],d[1],r[2]]);
    }
    return out.sort((a,b)=>b[2]-a[2]).slice(0,7);
  }
  function patch(f,x,y){
    let value=0;
    for(let dx of [-.68,0,.68])for(let dy of [-.68,0,.68]){
      let [X,Y]=f(x+dx,y+dy);
      if(!(X>=0&&Y>=0&&X<w-1&&Y<h-1))return NaN;
      value+=lum[Math.round(X)+Math.round(Y)*w];
    }
    return value/9;
  }
  function decode(f,x,y){
    // Search the small amount of travel allowed by a 29 mm tile in a 31 mm slot.
    let best=-1,score=0;
    for(let dx of [0,-1.3,1.3])for(let dy of [0,-1.3,1.3]){
      const bands=[[],[],[]];
      for(let i=0;i<3;i++){
        let a=(i-1)*8,b=-11;
        for(let j=0;j<4;j++){
          bands[i].push(patch(f,x+a+dx,y+b+dy));[a,b]=[-b,a];
        }
        bands[i].sort((a,b)=>a-b);
      }
      const mean=bands.map(b=>(b[1]+b[2])/2);
      let low=Math.min(...mean),high=Math.max(...mean),index=mean.indexOf(low);
      if(index<0)continue;
      const center=patch(f,x+dx+3,y+dy+3);
      if(high<125&&center-high>65&&bands.every(a=>a[3]<center-28)){
        if(center-high>score){score=center-high;best=0}
      }
      const diff=Math.min(...bands.filter((_,i)=>i!==index).map(a=>a[1]))-bands[index][2];
      if(diff>68&&diff>score&&low<145&&high>100&&bands[index][3]<high-24){
        score=diff;best=index+1;
      }
    }
    return [best,score];
  }
  function tryQuad(pts){
    let cx=0,cy=0;
    for(let p of pts){cx+=p[0]/4;cy+=p[1]/4}
    pts.sort((a,b)=>Math.atan2(a[1]-cy,a[0]-cx)-Math.atan2(b[1]-cy,b[0]-cx));
    const d=pts.map((p,i)=>distance(p,pts[(i+1)%4]));
    if(Math.min(...d)<Math.min(w,h)*.24||Math.max(...d)>Math.min(...d)*3.1)return;
    if(Math.max(...pts.map(p=>p[2]))>2.3*Math.min(...pts.map(p=>p[2])))return;
    for(let rot=0;rot<4;rot++){
      const q=pts.map((_,i)=>pts[(i+rot)%4]),f=project(q);
      if(!f||distance(q[0],q[1])+distance(q[2],q[3])<.95*(distance(q[1],q[2])+distance(q[3],q[0])))continue;
      const expected=(distance(q[0],q[1])+distance(q[2],q[3]))/526*15;
      if(q.some(p=>p[2]<expected*.48||p[2]>expected*2.05))continue;
      const result=sites.map(([x,y])=>decode(f,x,y));
      let quality=result.reduce((a,[t,s])=>a+(t>=0?350+s:0),0);
      if(quality>best.quality)best={q,quality,types:result.map(a=>a[0]),points:sites.map(p=>f(...p))};
    }
  }
  let best={quality:0};
  for(let threshold of new Set([lastThreshold,95,60,145])){
    let candidates=components(threshold);
    for(let a=0;a<candidates.length-3;a++)for(let b=a+1;b<candidates.length-2;b++)
      for(let c=b+1;c<candidates.length-1;c++)for(let d=c+1;d<candidates.length;d++)
        tryQuad([a,b,c,d].map(i=>candidates[i]));
    if(best.quality>1150){lastThreshold=threshold;break}
  }
  if(!best.types||best.types.filter(t=>t>=0).length<3)return null;
  return best;
}
if(typeof module!=="undefined")module.exports={readPhoto,sites,project,distance};



