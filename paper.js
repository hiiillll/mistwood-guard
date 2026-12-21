// One accepted analysis result always travels with the exact camera pixels it describes.
// All rendering uses 297 x 210 logical screen units. Detection only sees unmodified frames.
class PaperView {
  constructor(){
    this.shot=document.createElement('canvas');
    this.ctx=this.shot.getContext('2d',{alpha:false});
    this.reset();
  }
  reset(){
    this.pose=null;this.at=-Infinity;this.place=null;this.crop=null;
    this.shot.width=this.shot.height=1;
  }
  capture(frame,result,now){
    const w=frame.width,h=frame.height;
    if(this.shot.width!==w||this.shot.height!==h){
      this.reset();this.shot.width=w;this.shot.height=h;
    }
    this.ctx.drawImage(frame,0,0);
    this.at=now;
    this.pose=result?.q||null;
    this.place=null;
    if(!this.pose)return;
    const f=project(this.pose);
    if(!f)return;
    // Fit the physical sheet, including margins, even with portrait video or oblique viewing.
    const corners=[f(0,0),f(297,0),f(297,210),f(0,210)];
    const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]);
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
    const fit=.97*Math.min(297/(right-left),210/(bottom-top));
    if(!Number.isFinite(fit)||fit<=0)return;
    const cover=Math.max(297/w,210/h);
    let scale=Math.min(cover*2,fit);
    // Leave room for natural handheld motion. Only move the crop when the map approaches an edge.
    if(this.crop&&Math.abs(this.crop.scale-scale)<scale*.055)scale=Math.min(this.crop.scale,fit/.97);
    const bound=(v,a,b)=>Math.max(a,Math.min(b,v));
    const offset=(lo,hi,view,size,prev)=>{
      const ideal=prev??(view-(hi+lo)*scale)/2;
      const x=bound(ideal,-lo*scale,view-hi*scale);
      return scale*size>=view?bound(x,view-scale*size,0):(view-scale*size)/2;
    };
    const dx=offset(left,right,297,w,this.crop?.dx),dy=offset(top,bottom,210,h,this.crop?.dy);
    this.crop={dx,dy,scale};
    const anchor=project(this.pose.map(([x,y])=>[x*scale+dx,y*scale+dy]));
    if(anchor)this.place=anchor;
  }
  valid(now){return !!this.place&&now-this.at<520}
  render(c,video,now,waiting){
    const ok=this.valid(now);
    const picture=ok?this.shot:video;
    const w=ok?picture.width:video.videoWidth,h=ok?picture.height:video.videoHeight;
    c.fillStyle='#34291c';c.fillRect(0,0,297,210);
    if(!w||!h||(!ok&&video.readyState<2))return false;
    const scale=ok?this.crop.scale:Math.min(297/w,210/h);
    const dx=ok?this.crop.dx:(297-w*scale)/2,dy=ok?this.crop.dy:(210-h*scale)/2;
    if(w*scale<296.99||h*scale<209.99){
      // Soften the side margins without losing any camera pixels from the sheet.
      const cover=Math.max(297/w,210/h);
      c.globalAlpha=.27;
      c.drawImage(picture,(297-w*cover)/2,(210-h*cover)/2,w*cover,h*cover);
      c.globalAlpha=1;
    }
    c.drawImage(picture,dx,dy,w*scale,h*scale);
    if(!ok||waiting){
      c.save();c.lineWidth=1.8;c.strokeStyle='#ffea8b';
      const mx=Math.min(12,w*scale*.1),my=Math.min(12,h*scale*.1);
      for(const i of [-1,1])for(const j of [-1,1]){
        const x=148.5+i*(Math.min(w*scale,297)/2-mx),y=105+j*(Math.min(h*scale,210)/2-my);
        c.beginPath();c.moveTo(x-10*i,y);c.lineTo(x,y);c.lineTo(x,y-10*j);c.stroke();
      }
      c.restore();return false;
    }
    return true;
  }
  size(x,y){
    // Use local projected distance for sprite size. Keep artwork upright as the board tilts.
    const a=this.place(x-4,y),b=this.place(x+4,y),d=this.place(x,y-4),e=this.place(x,y+4);
    return Math.max(.42,Math.min(1.38,(distance(a,b)+distance(d,e))/16));
  }
  base(c,x,y,type){
    const rim=['#ffdc78','#b9f65f','#ffae4e','#6eeaff'][type];
    const path=r=>[[-r,-r],[r,-r],[r,r],[-r,r]].map(([a,b])=>this.place(x+a,y+b));
    c.save();c.lineJoin='round';
    shape(c,path(16.2),type?'#1c362eef':'#18342582',rim,1);
    if(type){
      const center=this.place(x,y);
      const g=c.createRadialGradient(...center,.1,...center,19*this.size(x,y));
      g.addColorStop(0,rim);g.addColorStop(1,'#18332230');
      shape(c,path(14.5),g,'#ffecc380',.45);
    }
    c.restore();
  }
}
