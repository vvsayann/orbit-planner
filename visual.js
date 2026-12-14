"use strict";

const palette = {orbit:"#55adff",reference:"#b49cff",burn:"#ffc071",target:"#72f1b8",prop:"#ff9947",grid:"#263b55",text:"#b5c9e7"};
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

function forecastMarker(ctx,point,w,h,caption) {
  const [x,y]=point, color="#60ffe5";
  ctx.save();
  circle(ctx,x,y,10,"#093234ae",color);
  circle(ctx,x,y,4,color,"#092329");
  ctx.font="bold 11px Consolas, monospace";
  const width=ctx.measureText(caption).width+12;
  const left=Math.max(5,Math.min(w-width-5,x+14+width>w?x-14-width:x+14));
  const top=Math.max(4,Math.min(h-24,y<52?y+10:y-23));
  ctx.fillStyle="#05232ef5"; ctx.fillRect(left,top,width,19);
  ctx.fillStyle=color; ctx.fillText(caption,left+6,top+13);
  ctx.restore();
}

class OrbitView {
  constructor(canvas,legend,elapsed,scrub) {
    this.canvas=canvas; this.legend=legend; this.elapsed=elapsed; this.scrub=scrub;
    this.mode="3d"; this.yaw=Math.PI-.22; this.pitch=-1.32; this.zoom=1; this.t=0;
    this.followYaw=0; this.followTilt=.65;
    this.lockRoll=.35; this.lockTilt=.68;
    this.globe=new Globe(()=>this.paint());
    this.groundMap=new GroundTrack(this);
    this.sky=new StarSky(this);
    this.start=0;
    this.rewind=document.getElementById("rewind");
    this.rewind.onclick=()=>{this.pause();this.t=this.start;this.update();};
    document.getElementById("zoom-in").onclick=()=>{this.zoom=Math.min(8,this.zoom*1.25);this.paint();};
    document.getElementById("zoom-out").onclick=()=>{this.zoom=Math.max(.25,this.zoom/1.25);this.paint();};
    document.getElementById("home-camera").onclick=()=>{
      if (this.fixedFollow()) {this.lockRoll=.35;this.lockTilt=.68;}
      else if (this.tracking()) {this.followYaw=0;this.followTilt=.65;}
      else {this.yaw=Math.PI-.22;this.pitch=-1.32;}
      this.zoom=1; this.paint();
    };
    this.playing=false; this.drag=null;
    new ResizeObserver(()=>this.paint()).observe(canvas);
    canvas.addEventListener("pointerdown",event=>{
      if (this.mode!=="3d" || event.button!==0) return;
      this.drag=[event.clientX,event.clientY]; canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove",event=>{
      if (!this.drag) return;
      const dx=(event.clientX-this.drag[0])*.008, dy=(event.clientY-this.drag[1])*.008;
      if (this.fixedFollow()) {
        this.lockRoll+=dx;
        this.lockTilt=Math.max(-.94,Math.min(.94,this.lockTilt+dy));
      } else if (this.tracking()) {
        // Keep the camera on the spacecraft's side of the Earth when dragged.
        this.followYaw=Math.max(-1.25,Math.min(1.25,this.followYaw+dx));
        this.followTilt=Math.max(-1.25,Math.min(1.25,this.followTilt+dy));
      } else {
        this.yaw+=dx;
        this.pitch=Math.max(-Math.PI,Math.min(Math.PI,this.pitch+dy));
      }
      this.drag=[event.clientX,event.clientY]; this.paint();
    });
    for (const type of ["pointerup","pointercancel","lostpointercapture"]) canvas.addEventListener(type,()=>{this.drag=null;this.paint();});
    canvas.addEventListener("wheel",event=>{
      if (this.mode==="ground") return;
      event.preventDefault(); this.zoom=Math.max(.45,Math.min(8,this.zoom*Math.exp(-event.deltaY*.001))); this.paint();
    },{passive:false});
    scrub.addEventListener("input",()=>{
      this.pause(); this.t=this.start+Number(scrub.value)/1000*(this.end-this.start); this.update();
    });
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
    this.sgp=null;
    this.initial=initial; this.orbit=o; this.ref=ref; this.epoch=epoch; this.showRef=showRef;
    this.nominal=this.preview(o,initial); this.track=this.nominal;
    this.reference=ref?Array.from({length:241},(_,j)=>Orbit.state(ref,j*Orbit.TAU/240).r):[];
    this.result=null; this.exitManeuver();
  }
  setPropagation(result) {
    if (this.sgp) this.nominal=this.preview(this.orbit,this.initial);
    this.sgp=null;
    this.result=result; this.exitManeuver();
  }
  exitManeuver() {
    this.pause();
    this.burn=null; this.zoom=1; this.t=0; this.start=0;
    this.track=this.result?.track??this.nominal;
    this.end=(this.result?.rows??this.nominal).at(-1).t;
    this.groundMap.setSpan();
    $("events").hidden=true;
    $("burn-readout").hidden=true;
    $("view-heading").textContent=this.sgp?.name??"Earth orbit";
    $("view-kind").textContent=this.sgp?"SGP4 · TEME":this.result?"PROPAGATION":"TWO-BODY";
    $("overlay").disabled=!this.ref||!!this.result;
    this.forecast=null;
    document.dispatchEvent(new Event("trajectory-change"));
    this.update();
  }
  setManeuver(plan) {
    const before=Orbit.elements(plan.departure), after=Orbit.elements(plan.final);
    const first=plan.marks[0].time;
    const lead=first>0?first:Math.min(1200,(before.period||3600)/6);
    let start=first-lead;
    if (start<0 && before.rp<Orbit.RE+100) start=0;
    const target=this.preview(after,plan.final);
    const phases=[{start,end:first,orbit:before,origin:0,name:plan.legs.length?"Parking orbit":"Pre-burn",color:palette.orbit},
      ...plan.legs.map((leg,j)=>({...leg,origin:leg.start,name:plan.mode==="phase"?"Phasing":"Transfer "+(j+1),color:palette.burn})),
      {start:plan.time,end:plan.time+target.at(-1).t,orbit:after,origin:plan.time,
        name:plan.mode==="escape"?"Escape":plan.mode==="phase"?"Rendezvous":plan.legs.length?"Target orbit":"Post-burn",color:palette.target}];
    for (const phase of phases) {
      phase.track=Array.from({length:241},(_,j)=>{
        const t=phase.start+(phase.end-phase.start)*j/240;
        return {t,r:Orbit.advance(phase.orbit,t-phase.origin).r};
      });
    }
    this.pause();
    this.burn={...plan,phases,parking:this.conicPath(before,plan.departure),target:target.map(row=>row.r)};
    for (const [index,mark] of plan.marks.entries()) {
      const boundary=index===0?1:mark.time===plan.time?phases.length-1:index+1;
      const previous=phases[boundary-1], next=phases[boundary];
      const incoming=Orbit.advance(previous.orbit,mark.time-previous.origin);
      const outgoing=Orbit.advance(next.orbit,mark.time-next.origin);
      mark.deltaV=Orbit.sub(outgoing.v,incoming.v);
      mark.speedBefore=Orbit.norm(incoming.v);
      mark.speedAfter=Orbit.norm(outgoing.v);
    }
    this.start=start; this.t=start; this.end=phases.at(-1).end; this.zoom=1;
    this.groundMap.setSpan();
    $("view-heading").textContent={hohmann:"Hohmann transfer",bi:"Bi-elliptic transfer",plane:"Plane change",rtn:"RTN impulse",phase:"Phasing rendezvous",escape:"Escape trajectory"}[plan.mode];
    $("view-kind").textContent="MANEUVER";
    $("overlay").disabled=true;
    const events=$("events");
    events.hidden=false; events.replaceChildren();
    for (const mark of plan.marks) {
      const button=document.createElement("button");
      button.textContent=mark.label+" · "+fmt(mark.dv,2)+" m/s";
      button.title=mark.name+" at T+"+duration(mark.time);
      button.onclick=()=>{this.pause(); this.t=mark.time; this.update();};
      events.append(button);
    }
    if (plan.overBudget) {
      const warning=document.createElement("small");
      warning.textContent="Exceeds available fuel";
      events.append(warning);
    }
    const exit=document.createElement("button");
    exit.textContent="Exit maneuver"; exit.onclick=()=>this.exitManeuver(); events.append(exit);
    this.forecast=null;
    document.dispatchEvent(new Event("trajectory-change"));
    this.update();
  }
  phase() {
    return this.burn?.phases.findLast(phase=>this.t>=phase.start);
  }
  tracking() {
    return this.mode==="3d" && $("follow").checked;
  }
  fixedFollow() {
    return this.tracking() && $("follow-frame").value==="fixed";
  }
  cameraAxes() {
    const O=Orbit;
    if (this.mode==="2d") {
      const base=this.burn?.departure??this.initial;
      const x=O.unit(base.r), z=O.unit(O.cross(base.r,base.v));
      return [x,O.cross(z,x),z];
    }
    if (!this.tracking()) {
      return [[1,0,0],[0,1,0],[0,0,1]].map(axis=>O.rotZ(O.rotX(axis,-this.pitch),-this.yaw));
    }
    if (this.fixedFollow()) {
      // Pan without orbiting the camera. The starting orbital pole and a
      // perigee-limited tilt keep the entire reference ellipse clear of Earth.
      const base=this.burn?.phases[0].orbit??this.orbit;
      const pole=O.unit(base.h);
      const node=Math.abs(pole[2])>.995?O.unit(O.cross([0,1,0],pole)):O.unit(base.n);
      const tangent=O.cross(pole,node);
      const right=O.add(O.mul(node,Math.cos(this.lockRoll)),O.mul(tangent,Math.sin(this.lockRoll)));
      const tilt=this.lockTilt*Math.acos(Math.min(1,O.RE/base.rp));
      const up=O.add(O.mul(O.cross(pole,right),Math.cos(tilt)),O.mul(pole,Math.sin(tilt)));
      return [right,up,O.cross(right,up)];
    }
    // A moving orbital frame avoids longitude wrap and pole flips. The
    // camera-facing axis always has a positive radial component.
    const radial=O.unit(this.position.r), normal=O.unit(this.osculating.h);
    const along=O.cross(normal,radial);
    const combine=(a,b,angle)=>O.add(O.mul(a,Math.cos(angle)),O.mul(b,Math.sin(angle)));
    const right=combine(along,radial,this.followYaw);
    const facing=combine(radial,along,-this.followYaw);
    const up=combine(normal,facing,this.followTilt);
    return [right,up,O.cross(right,up)];
  }
  cameraHint() {
    $("follow-frame").hidden=!this.tracking();
    $("sky-settings").hidden=this.mode==="ground";
    if (this.mode==="ground") $("frame-info").hidden=true;
    $("scene-note").textContent=this.fixedFollow()?"Fixed ECI · Drag to tilt · Scroll to zoom":
      this.tracking()?"Chase · Drag to adjust · Scroll to zoom":
      this.mode==="3d"?"Drag to rotate · Scroll to zoom":
      this.mode==="2d"?"Osculating orbital plane · Scroll to zoom":"Geocentric latitude · Earth-fixed longitude";
  }
  setMode(mode) {
    this.mode=mode; this.zoom=1;
    const map=mode==="ground";
    this.canvas.closest(".viewer").classList.toggle("map-view",map);
    for (const id of ["map-controls","ground-data","ground-details"]) $(id).hidden=!map;
    $("layers").hidden=$("follow").parentElement.hidden=map;
    this.canvas.setAttribute("aria-label",map?"Earth-fixed ground track and sub-satellite position":"Orbital trajectory visualization");
    $("camera-tools").hidden=mode==="ground";
    this.groundMap.setSpan();
    this.cameraHint();
    this.update();
  }
  toggle() {
    if (this.playing) {
      this.pause();
      if (this.tracking()) this.paint();
    } else this.play();
  }
  pause() {
    cancelAnimationFrame(this.animationId);
    this.playing=false;
    $("play").textContent="▶"; $("play").setAttribute("aria-label","Play trajectory");
  }
  play() {
    if (this.playing || this.end<=this.start) return;
    if (this.t>=this.end) this.t=this.start;
    this.playing=true;
    $("play").textContent="Ⅱ"; $("play").setAttribute("aria-label","Pause trajectory");
    let last=performance.now();
    const step=now=>{
      if (!this.playing) return;
      const phase=this.phase();
      const rate=phase?(phase.end-phase.start)/(phase===this.burn.phases[0]?4500:11000):this.end/24000;
      this.t+=Math.min(now-last,150)*rate*Number($("speed").value);
      if (phase && this.t>=phase.end) this.t=phase.end;
      if (this.t>=this.end) {
        if (this.burn || this.result) {this.t=this.end;this.pause();this.update();return;}
        this.t=this.start;
      }
      last=now; this.update(); this.animationId=requestAnimationFrame(step);
    };
    this.animationId=requestAnimationFrame(step);
  }
  update() {
    this.scrub.value=this.end>this.start?1000*(this.t-this.start)/(this.end-this.start):0;
    this.elapsed.textContent=(this.t<0?"−":"")+duration(Math.abs(this.t))+" / "+duration(this.end);
    this.position=this.current();
    this.osculating=Orbit.elements(this.position);
    const comparing=!!this.result&&!this.burn;
    $("compare-label").hidden=!comparing;
    this.companion=null;
    if (this.burn?.targetOrbit) this.companion=Orbit.advance(this.burn.targetOrbit,this.t);
    if (comparing&&$("dual").checked&&(history?.baselineEnd==null||this.t<=history.baselineEnd)) {
      this.companion=Orbit.advance(this.orbit,this.t);
    }
    $("separation").hidden=!this.companion;
    if (this.companion) {
      const distance=Orbit.norm(Orbit.sub(this.position.r,this.companion.r));
      $("separation").textContent=(this.burn?"Target distance":"Two-body separation")+" · "+fmt(distance,4)+" km"+
        "   /   a "+fmt(this.osculating.a,3)+" km   /   Ω "+(this.osculating.hasNode?deg(this.osculating.O):"—")+
        "   /   ω "+(this.osculating.hasPeri?deg(this.osculating.w):"—");
    }
    $("live-alt").textContent=fmt(Orbit.norm(this.position.r)-Orbit.RE,1)+" km";
    $("live-speed").textContent=fmt(Orbit.norm(this.position.v),4)+" km/s";
    $("live-phase").previousElementSibling.textContent=this.mode==="ground"&&!this.burn?"Track direction":"Flight phase";
    $("live-phase").textContent=this.phase()?.name??(this.sgp?"SGP4":this.result?"Propagation":"Coasting");
    if (this.burn) {
      const active=this.burn.marks.findLastIndex(mark=>this.t>=mark.time);
      this.burn.marks.forEach((mark,j)=>$("events").children[j].classList.toggle("active",active===j));
      const event=this.burn.marks[Math.max(0,active)];
      $("burn-readout").hidden=false;
      $("burn-readout").textContent=(active<0?"Next · ":"")+event.name+" at T+"+duration(event.time)+
        " · "+fmt(event.speedBefore,4)+" → "+fmt(event.speedAfter,4)+" km/s";
    }
    this.paint();
  }
  current() {
    const phase=this.phase();
    if (phase) return Orbit.advance(phase.orbit,this.t-phase.origin);
    if (this.sgp) return this.sgp.at(this.t);
    return this.result?.at?.(this.t)??Orbit.advance(this.orbit,this.t);
  }
  paint() {
    if (!this.initial) return;
    const frame=canvasFrame(this.canvas);
    if (!frame) return;
    if (this.mode==="ground") {this.groundMap.draw(frame);return;}
    const entries=this.burn?[[this.burn.legs.length?"Parking":"Pre-burn",palette.orbit],
      ...(this.burn.legs.length?[["Transfer",palette.burn]]:[]),[this.burn.legs.length?"Target":"Post-burn",palette.target]]:
      this.result?[["Configured orbit",palette.prop],...(this.companion?[["Two-body",palette.orbit]]:[])]:
      [[this.sgp?"SGP4":"Initial orbit",palette.orbit],
        ...(this.ref&&this.showRef?[["Nominal reference",palette.reference]]:[])];
    const key=entries.map(entry=>entry[0]).join();
    if (this.legendKey!==key) {
      this.legendKey=key;this.legend.replaceChildren();
      for (const [text,color] of entries) {
        const line=document.createElement("div"), swatch=document.createElement("i");
        swatch.style.background=color; line.append(swatch,text); this.legend.append(line);
      }
    }
    this.drawOrbit(frame);
  }
  drawOrbit({ctx,w,h}) {
    const O=Orbit, RE=O.RE, is3d=this.mode==="3d";
    const nominal=this.nominal.map(row=>row.r);
    const paths=[];
    if (this.burn) {
      paths.push([this.burn.parking,palette.orbit,1.6,[5,4]]);
      paths.push([this.burn.target,palette.target,1.8,[]]);
      for (const leg of this.burn.phases.slice(1,-1)) paths.push([leg.track.map(row=>row.r),palette.burn,2.3,[]]);
    } else if (this.result) {
      if (this.companion) paths.push([nominal,palette.orbit,2.3,[]]);
      const o=this.osculating;
      const curve=o.period?Array.from({length:241},(_,i)=>O.state(o,i*O.TAU/240).r):this.track.map(row=>row.r);
      paths.push([curve,palette.prop,1.8,[6,3]]);
    } else {
      if (this.ref&&this.showRef) paths.push([this.reference,palette.reference,3,[6,6]]);
      paths.push([nominal,palette.orbit,1.8,[]]);
    }
    const span=Math.max(RE*1.09,this.forecast?O.norm(this.forecast.r):0,...paths.flatMap(([points])=>points.map(O.norm)));
    const framing=this.fixedFollow()?Math.min(.37,.465/(1+RE/span)):.43;
    const scale=framing*Math.min(w,h)/span*this.zoom;
    const origin=[w*.5,h*.51], earth=RE*scale;
    const axes=this.cameraAxes();
    const transform=r=>[O.dot(r,axes[0]),O.dot(r,axes[1]),O.dot(r,axes[2])];
    if ($("follow").checked) {
      const [x,y]=transform(this.position.r);
      origin[0]-=x*scale; origin[1]+=y*scale;
    }
    const project=r=>{
      const [x,y,z]=transform(r);
      return [origin[0]+x*scale,origin[1]-y*scale,z];
    };
    const space=ctx.createRadialGradient(...origin,0,...origin,Math.max(w,h)*.65);
    space.addColorStop(0,"#16315a"); space.addColorStop(1,"#050c1b");
    ctx.fillStyle=space; ctx.fillRect(0,0,w,h);
    this.sky.draw(ctx,w,h,axes);
    const back = p=>is3d && p[2]<0;
    function divide(points,filter) {
      return points.map((p,j)=>filter(p)||j>0&&filter(points[j-1])||j+1<points.length&&filter(points[j+1])?p:null);
    }
    for (const [points,color,width,dash] of paths) {
      if (!is3d) continue;
      const p=points.map(project);
      ctx.globalAlpha=.68; trace(ctx,divide(p,back),color,width,dash); ctx.globalAlpha=1;
    }
    ctx.save(); ctx.shadowBlur=24; ctx.shadowColor="#328cfb";
    circle(ctx,...origin,earth,"#132d52","#62aefa"); ctx.restore();
    this.globe.draw(ctx,origin,earth,axes,this.epoch,this.t,!!this.drag,this.tracking()&&!this.fixedFollow()&&this.playing);
    if (layers.has("meridian")) drawMeridian(ctx,project,O.sidereal(this.epoch,this.t));
    for (const [points,color,width,dash] of paths) {
      const p=points.map(project);
      trace(ctx,is3d?divide(p,x=>!back(x)):p,color,width,dash);
    }
    if (layers.has("eci")) drawECI(ctx,project,span/Math.max(1,this.zoom)*(this.fixedFollow() ? .72 : 1));
    drawGeometry(ctx,project,this.position,this.osculating,span);
    if (layers.has("trail")) {
      const track=this.phase()?.track??this.track;
      if (!this.burn&&this.t>track.at(-1).t) {
        const o=this.osculating;
        const arc=Array.from({length:46},(_,j)=>({t:this.t,r:O.advance(o,(j-45)*(o.period||3600)/300).r}));
        drawTrail(ctx,project,arc,this.t,this.result?palette.prop:palette.orbit);
      } else drawTrail(ctx,project,track,this.t,this.phase()?.color??(this.result?palette.prop:palette.orbit));
    }
    if (this.companion) {
      const other=project(this.companion.r);
      const color=this.burn?palette.target:palette.orbit;
      trace(ctx,[other,project(this.position.r)],color,1,[3,5]);
      if (layers.has("craft")) drawCraft(ctx,other,transform,this.companion,color);
      circle(ctx,other[0],other[1],5,color);
      label(ctx,this.burn?"Target":"Two-body",other[0]+9,other[1]-12,color);
    }
    for (const mark of this.burn?.marks || []) {
      const [x,y]=project(mark.r);
      circle(ctx,x,y,4,palette.burn,"#382a23"); label(ctx,mark.label,x+7,y-6,palette.burn);
      const elapsed=this.t-mark.time;
      if (elapsed<0 || elapsed>Math.max(.001,(this.phase().end-this.phase().start)*.09)) continue;
      const [vx,vy]=transform(mark.deltaV);
      circle(ctx,x,y,13,null,palette.burn);
      if (Math.hypot(vx,vy)<1e-8) continue;
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(Math.atan2(-vy,vx));
      trace(ctx,[[10,0],[44,0],[37,-4],[44,0],[37,4]],palette.burn,2);
      ctx.restore();
    }
    const ship=project(this.position.r), hidden=back(ship)&&Math.hypot(ship[0]-origin[0],ship[1]-origin[1])<earth;
    const color=this.phase()?.color??(this.result?palette.prop:palette.orbit);
    if (layers.has("craft")) drawCraft(ctx,ship,transform,this.position,color,hidden);
    else circle(ctx,ship[0],ship[1],5,color,"#fff");
    if (hidden) label(ctx,"Behind Earth",ship[0]-34,ship[1]+21);
    if (this.forecast) {
      const point=project(this.forecast.r);
      const behind=back(point)&&Math.hypot(point[0]-origin[0],point[1]-origin[1])<earth;
      forecastMarker(ctx,point,w,h,this.forecast.caption+(behind?" · far side":""));
    }
    const size=Math.min(w*.22,88), scaleKm=size/scale, y=h-20, x=12;
    trace(ctx,[[x,y-4],[x,y],[x+size,y],[x+size,y-4]],"#87adb0");
    label(ctx,fmt(scaleKm,0)+" km"+(layers.has("eci")?"  ·  ECI":""),x,y-8);
  }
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
  trace(ctx,rows.map((row,j)=>configured[j]===null?null:[x(row.t),y(configured[j])]),baseline?"#cc610b":"#2d7a62",1.8);
  if (baseline) trace(ctx,baseline.map((row,j)=>comparison[j]===null?null:[x(row.t),y(comparison[j])]),"#206dc6",1.7,[6,5]);
  label(ctx,names[key]+((key==="O"||key==="w")?" · unwrapped":""),l,15,"#365a50");
}
