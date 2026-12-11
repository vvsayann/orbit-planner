"use strict";

const palette = {orbit:"#bceb82",reference:"#70bdc9",burn:"#ffbd80",prop:"#df9bf0",grid:"#294247",text:"#aac9c9"};
const landPath=new Path2D();
for (const polygon of earthLand) {
  for (const ring of polygon) {
    landPath.moveTo(...ring[0]);
    for (const point of ring.slice(1)) landPath.lineTo(...point);
    landPath.closePath();
  }
}
function canvasFrame(canvas) {
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if (!w || !h) return null;
  const dpi=Math.min(devicePixelRatio || 1,2);
  if (canvas.width!==Math.round(w*dpi) || canvas.height!==Math.round(h*dpi)) {
    canvas.width=Math.round(w*dpi); canvas.height=Math.round(h*dpi);
  }
  const ctx=canvas.getContext("2d");
  ctx.setTransform(dpi,0,0,dpi,0,0);
  ctx.clearRect(0,0,w,h);
  return {ctx,w,h};
}
function trace(ctx,points,color,width=1.3,dash=[]) {
  ctx.beginPath(); ctx.strokeStyle=color; ctx.lineWidth=width; ctx.setLineDash(dash);
  let pen=false;
  for (const p of points) {
    if (!p) {pen=false; continue;}
    if (pen) ctx.lineTo(p[0],p[1]); else {ctx.moveTo(p[0],p[1]); pen=true;}
  }
  ctx.stroke(); ctx.setLineDash([]);
}
function circle(ctx,x,y,r,fill,stroke=null) {
  ctx.beginPath(); ctx.arc(x,y,r,0,Orbit.TAU);
  if (fill) {ctx.fillStyle=fill; ctx.fill();}
  if (stroke) {ctx.strokeStyle=stroke; ctx.lineWidth=1; ctx.stroke();}
}
function label(ctx,text,x,y,color=palette.text) {
  ctx.fillStyle=color; ctx.font="11px Consolas, monospace"; ctx.fillText(text,x,y);
}

class OrbitView {
  constructor(canvas,legend,elapsed,scrub) {
    this.canvas=canvas; this.legend=legend; this.elapsed=elapsed; this.scrub=scrub;
    this.mode="3d"; this.yaw=-0.53; this.pitch=0.93; this.zoom=1; this.t=0;
    this.playing=false; this.drag=null;
    new ResizeObserver(()=>this.paint()).observe(canvas);
    canvas.addEventListener("pointerdown",event=>{
      if (this.mode!=="3d" || event.button!==0) return;
      this.drag=[event.clientX,event.clientY]; canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove",event=>{
      if (!this.drag) return;
      this.yaw+=(event.clientX-this.drag[0])*0.008;
      this.pitch=Math.max(-Math.PI,Math.min(Math.PI,this.pitch+(event.clientY-this.drag[1])*0.008));
      this.drag=[event.clientX,event.clientY]; this.paint();
    });
    for (const type of ["pointerup","pointercancel","lostpointercapture"]) canvas.addEventListener(type,()=>{this.drag=null;});
    canvas.addEventListener("wheel",event=>{
      if (this.mode==="ground") return;
      event.preventDefault(); this.zoom=Math.max(.45,Math.min(8,this.zoom*Math.exp(-event.deltaY*.001))); this.paint();
    },{passive:false});
    scrub.addEventListener("input",()=>{this.t=Number(scrub.value)/1000*this.end; this.update();});
  }
  preview(o,initial) {
    const horizon=o.period || 5*3600, rows=[{...initial,t:0}];
    for (let j=1;j<=480;j++) {
      const t=horizon*j/480, s=Orbit.advance(o,t);
      if (Orbit.norm(s.r)<Orbit.RE+100) break;
      rows.push({...s,t});
    }
    return rows;
  }
  conicPath(o,initial) {return this.preview(o,initial).map(row=>row.r);}
  setOrbit(initial,o,ref,epoch,showRef) {
    this.initial=initial; this.orbit=o; this.ref=ref; this.epoch=epoch; this.showRef=showRef;
    this.nominal=this.preview(o,initial); this.track=this.nominal;
    this.reference=ref?Array.from({length:241},(_,j)=>Orbit.state(ref,j*Orbit.TAU/240).r):[];
    this.result=null; this.burn=null; this.zoom=1; this.t=0;
    this.end=this.nominal.at(-1).t; this.update();
  }
  setPropagation(result) {
    this.result=result; this.track=result.track; this.end=result.rows.at(-1).t; this.t=0; this.update();
  }
  setMode(mode) {
    this.mode=mode; this.zoom=1;
    document.getElementById("scene-note").textContent=mode==="3d"?"Drag to rotate · Scroll to zoom":
      mode==="2d"?"Osculating orbital plane · Scroll to zoom":"Geocentric latitude · Earth-fixed longitude";
    this.paint();
  }
  toggle(button) {
    this.playing=!this.playing;
    button.textContent=this.playing?"❚❚":"▶";
    button.setAttribute("aria-label",this.playing?"Pause trajectory":"Play trajectory");
    if (!this.playing) {cancelAnimationFrame(this.animationId); return;}
    let last=performance.now();
    const step=now=>{
      if (!this.playing) return;
      this.t=this.end?(this.t+(now-last)*this.end/24000)%this.end:0;
      last=now; this.update(); this.animationId=requestAnimationFrame(step);
    };
    this.animationId=requestAnimationFrame(step);
  }
  update() {
    this.scrub.value=this.end?1000*this.t/this.end:0;
    this.elapsed.textContent=duration(this.t)+" / "+duration(this.end);
    this.paint();
  }
  current() {
    if (!this.result) return Orbit.advance(this.orbit,this.t);
    const rows=this.result.rows;
    let lo=0,hi=rows.length-1;
    while (hi-lo>1) {
      const mid=(lo+hi)>>1;
      if (rows[mid].t<=this.t) lo=mid; else hi=mid;
    }
    const a=rows[lo], b=rows[hi], h=b.t-a.t;
    if (h<=0) return a;
    // For multi-orbit sample gaps, advance the nearest stored osculating state.
    if (h>0.1*Math.sqrt(Orbit.norm(a.r)**3/Orbit.MU)) {
      const near=this.t-a.t<b.t-this.t?a:b;
      return Orbit.advance(Orbit.elements(near),this.t-near.t);
    }
    const s=(this.t-a.t)/h, s2=s*s, s3=s2*s;
    const r=a.r.map((x,j)=>(2*s3-3*s2+1)*x+(s3-2*s2+s)*h*a.v[j]+
      (-2*s3+3*s2)*b.r[j]+(s3-s2)*h*b.v[j]);
    return {r};
  }
  paint() {
    if (!this.initial) return;
    const frame=canvasFrame(this.canvas);
    if (!frame) return;
    this.legend.replaceChildren();
    const entries=this.mode==="ground"?[[this.result?"Propagated track":"Two-body track",this.result?palette.prop:palette.orbit]]:
      [["Initial conic",palette.orbit],...(this.ref&&this.showRef?[["Nominal reference",palette.reference]]:[]),
        ...(this.result?[["Propagated opening arc",palette.prop]]:[]),...(this.burn?[["Maneuver / post-burn",palette.burn]]:[])];
    for (const [text,color] of entries) {
      const line=document.createElement("div"), key=document.createElement("i");
      key.style.background=color; line.append(key,text); this.legend.append(line);
    }
    if (this.mode==="ground") this.drawGround(frame); else this.drawOrbit(frame);
  }
  drawOrbit({ctx,w,h}) {
    const O=Orbit, RE=O.RE, is3d=this.mode==="3d";
    const nominal=this.nominal.map(row=>row.r), propagated=this.result?this.track.map(row=>row.r):[];
    const paths=[];
    if (this.ref&&this.showRef) paths.push([this.reference,palette.reference,3,[6,6]]);
    paths.push([nominal,palette.orbit,1.6,[]]);
    if (propagated.length) paths.push([propagated,palette.prop,1.4,[4,4]]);
    if (this.burn) for (const arc of this.burn.arcs) paths.push([arc,palette.burn,1.8,[6,4]]);
    const span=Math.max(RE*1.09,...paths.flatMap(([points])=>points.map(O.norm)));
    const scale=.43*Math.min(w,h)/span*this.zoom;
    const origin=[w*.5,h*.51], earth=RE*scale;
    const planeX=O.unit(this.initial.r), planeZ=O.unit(O.cross(this.initial.r,this.initial.v)), planeY=O.cross(planeZ,planeX);
    const transform=r=>is3d?O.rotX(O.rotZ(r,this.yaw),this.pitch):[O.dot(r,planeX),O.dot(r,planeY),O.dot(r,planeZ)];
    const project=r=>{
      const [x,y,z]=transform(r);
      return [origin[0]+x*scale,origin[1]-y*scale,z];
    };
    ctx.fillStyle="#0e2024"; ctx.fillRect(0,0,w,h);
    for (let x=origin[0]%29;x<w;x+=29) trace(ctx,[[x,0],[x,h]],"#162c30",1);
    for (let y=origin[1]%29;y<h;y+=29) trace(ctx,[[0,y],[w,y]],"#162c30",1);
    trace(ctx,[[0,origin[1]],[w,origin[1]]],"#315058",1,[4,5]);
    trace(ctx,[[origin[0],0],[origin[0],h]],"#315058",1,[4,5]);
    const back = p=>is3d && p[2]<0;
    function divide(points,filter) {
      return points.map((p,j)=>filter(p)||j>0&&filter(points[j-1])||j+1<points.length&&filter(points[j+1])?p:null);
    }
    for (const [points,color,width,dash] of paths) {
      if (!is3d) continue;
      const p=points.map(project);
      ctx.globalAlpha=.68; trace(ctx,divide(p,back),color,width,dash); ctx.globalAlpha=1;
    }
    circle(ctx,...origin,earth+3,null,"#24474c");
    const shading=ctx.createRadialGradient(origin[0]-earth*.31,origin[1]-earth*.31,earth*.05,...origin,earth);
    shading.addColorStop(0,"#376a69"); shading.addColorStop(.75,"#244d54"); shading.addColorStop(1,"#15343f");
    circle(ctx,...origin,earth,shading,"#5d9293");
    if (earth>10) {
      const earthGrid=(lat,lon)=>mulEarth(lat,lon,RE*1.0001);
      const lines=[];
      for (let lat=-60;lat<=60;lat+=30) lines.push(Array.from({length:97},(_,i)=>earthGrid(lat,i*3.75)));
      for (let lon=0;lon<360;lon+=30) lines.push(Array.from({length:49},(_,i)=>earthGrid(-90+i*3.75,lon)));
      ctx.save(); ctx.beginPath(); ctx.arc(...origin,earth,0,O.TAU); ctx.clip();
      for (const line of lines) trace(ctx,line.map(project).map(p=>p[2]>=0?p:null),"#53878a",.65);
      ctx.restore();
      if (earth>34) label(ctx,"EARTH",origin[0]-17,origin[1]+4,"#e0f0ec");
    }
    for (const [points,color,width,dash] of paths) {
      const p=points.map(project);
      trace(ctx,is3d?divide(p,x=>!back(x)):p,color,width,dash);
    }
    for (const mark of this.burn?.marks || []) {
      const [x,y]=project(mark.r);
      circle(ctx,x,y,4,palette.burn,"#382a23"); label(ctx,mark.label,x+7,y-6,palette.burn);
    }
    const ship=project(this.current().r), hidden=back(ship)&&Math.hypot(ship[0]-origin[0],ship[1]-origin[1])<earth;
    if (!hidden) {
      circle(ctx,ship[0],ship[1],8,"#eefdc533"); circle(ctx,ship[0],ship[1],4,"#eefdc5","#23372c");
    }
    const size=Math.min(w*.22,88), scaleKm=size/scale, y=h-20, x=12;
    trace(ctx,[[x,y-4],[x,y],[x+size,y],[x+size,y-4]],"#87adb0");
    label(ctx,fmt(scaleKm,0)+" km",x,y-8);
  }
  drawGround({ctx,w,h}) {
    ctx.fillStyle="#0e2024"; ctx.fillRect(0,0,w,h);
    const l=38,r=w-19,top=42,b=h-50;
    const p=([lon,lat])=>[l+(lon+180)/360*(r-l),b-(lat+90)/180*(b-top)];
    const [mapX,mapY]=p([0,0]);
    ctx.save();
    ctx.translate(mapX,mapY);
    ctx.scale((r-l)/360,-(b-top)/180);
    ctx.fillStyle="#244345";
    ctx.fill(landPath,"evenodd");
    ctx.restore();
    for (let lon=-180;lon<=180;lon+=60) {
      trace(ctx,[p([lon,-90]),p([lon,90])],palette.grid);
      const pt=p([lon,-90]); label(ctx,lon+"°",pt[0]-13,pt[1]+15);
    }
    for (let lat=-90;lat<=90;lat+=30) {
      trace(ctx,[p([-180,lat]),p([180,lat])],lat===0?"#59848b":palette.grid);
      const pt=p([-180,lat]); label(ctx,lat+"°",3,pt[1]+4);
    }
    const segments=[];
    let previous=null;
    for (const row of this.track) {
      const pt=Orbit.ground(row.r,this.epoch,row.t);
      if (previous && Math.abs(pt[0]-previous[0])>180) segments.push(null);
      segments.push(p(pt)); previous=pt;
    }
    const color=this.result?palette.prop:palette.orbit;
    trace(ctx,segments,color,2);
    const point=p(Orbit.ground(this.current().r,this.epoch,this.t));
    circle(ctx,...point,4,"#effcd3","#192c2b");
    label(ctx,this.result?"Opening ground track":"Initial two-body trajectory",l,b+31);
  }
}

function mulEarth(lat,lon,r) {
  lat*=Orbit.RAD; lon*=Orbit.RAD;
  return [r*Math.cos(lat)*Math.cos(lon),r*Math.cos(lat)*Math.sin(lon),r*Math.sin(lat)];
}
function historyPlotValues(series,key) {
  let prev=null;
  return series.map(row=>{
    let value=row[key];
    if (value===null) {prev=null; return null;}
    if ((key==="O" || key==="w") && prev!==null) value=prev+Orbit.signed((value-prev)*Orbit.RAD)/Orbit.RAD;
    prev=value; return value;
  });
}
function drawHistory(canvas,rows,key,names,baseline=null) {
  const frame=canvasFrame(canvas);
  if (!frame) return;
  const {ctx,w,h}=frame;
  const configured=historyPlotValues(rows,key), comparison=baseline?historyPlotValues(baseline,key):[];
  const valid=[...configured,...comparison].filter(value=>value!==null);
  const l=72,r=w-17,top=24,b=h-34,tmax=rows.at(-1).t;
  if (!valid.length) {label(ctx,"Undefined along this trajectory",16,30,"#406358");return;}
  const low=Math.min(...valid), high=Math.max(...valid), range=Math.max(high-low,Math.abs(high)*1e-8,1e-8);
  const bottom=low-.075*range, full=range*1.15;
  const y=v=>b-(v-bottom)/full*(b-top), x=t=>l+t/tmax*(r-l);
  const decimals=Math.max(2,Math.min(10,Math.ceil(-Math.log10(full))+2));
  for (let j=0;j<=4;j++) {
    const Y=b-(b-top)*j/4;
    trace(ctx,[[l,Y],[r,Y]],"#dce6df");
    label(ctx,fmt(bottom+full*j/4,decimals),3,Y+4,"#4d625f");
    const X=l+(r-l)*j/4;
    label(ctx,duration(tmax*j/4),X-8,b+20,"#4d625f");
  }
  trace(ctx,rows.map((row,j)=>configured[j]===null?null:[x(row.t),y(configured[j])]),"#2d7a62",1.8);
  if (baseline) trace(ctx,baseline.map((row,j)=>comparison[j]===null?null:[x(row.t),y(comparison[j])]),"#a7592a",1.7,[6,5]);
  label(ctx,names[key]+((key==="O"||key==="w")?" · unwrapped":""),l,15,"#365a50");
}
