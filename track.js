// Debounce positive reads per slot. Never treat tracking loss as a removal.
class BoardTracker {
  constructor(){
    this.values=Array(5).fill(-1);
    this.votes=Array(5).fill(0);
    this.next=Array(5).fill(-1);
    this.last=0;this.pose=null;this.readable=0;
  }
  push(frame,now){
    const changed=[];
    if(!frame||now-this.last>650){
      this.votes.fill(0);this.readable=0;
      if(!frame)return changed;
    }
    this.readable=frame.types.filter(v=>v>=0).length;
    const old=this.pose;
    this.pose=frame.q.map(([x,y],i)=>{
      if(!old||now-this.last>420||distance([x,y],old[i])>6)return [x,y];
      return [old[i][0]*.56+x*.44,old[i][1]*.56+y*.44];
    });
    this.last=now;
    frame.types.forEach((v,i)=>{
      if(v<0){this.votes[i]=0;return}
      this.votes[i]=this.next[i]===v?this.votes[i]+1:1;
      this.next[i]=v;
      // Three consecutive black-edge empty codes to remove, two valid tile reads to place.
      if(this.votes[i]>=(v===0?3:2)&&this.values[i]!==v){
        this.values[i]=v;
        changed.push(i);
      }
    });
    return changed;
  }
}
if(typeof module!=='undefined')module.exports=BoardTracker;
