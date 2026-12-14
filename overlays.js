"use strict";

const layerNames={
  eci:"ECI axes · X Y Z",
  meridian:"Prime meridian",
  craft:"Satellite model",trail:"Fading trail",equator:"Equatorial plane",plane:"Orbital plane",
  r:"Position r",v:"Velocity v",h:"Angular momentum h",e:"Eccentricity e",
  perigee:"Perigee",apogee:"Apogee",ascending:"Ascending node",descending:"Descending node",
  i:"Inclination i",O:"RAAN Ω",w:"Argument ω",f:"True anomaly ν"
};
const layers=new Set(["craft","trail","eci"]);

function drawMeridian(ctx,project,sidereal) {
  const line=Array.from({length:121},(_,j)=>{
    const lat=(j/120-.5)*Math.PI;
    const p=project(Orbit.rotZ([Orbit.RE*Math.cos(lat),0,Orbit.RE*Math.sin(lat)],sidereal));
    return p[2]>=0?p:null;
  });
  trace(ctx,line,"#082037bc",3);
  trace(ctx,line,"#ffcf77",1.5);
  if (line[60]) {
    const [x,y]=line[60];
    circle(ctx,x,y,3,"#ffcf77","#062234");
    label(ctx,"0°",x+6,y-5,"#ffcf77");
  }
}

function drawECI(ctx,project,span) {
  const [cx,cy]=project([0,0,0]);
  const colors=["#ff8089","#52efae","#65bcff"];
  const axes=colors.map((color,i)=>{
    const r=[0,0,0]; r[i]=span*.86;
    const [x,y,z]=project(r);
    return {name:"XYZ"[i],color,x,y,z,length:Math.hypot(x-cx,y-cy)};
  });
  ctx.save();
  ctx.lineCap="round"; ctx.lineJoin="round";
  const labels=[];
  for (const {name,x,y,z,color,length} of axes.sort((a,b)=>a.z-b.z)) {
    const angle=Math.atan2(y-cy,x-cx);
    let dx=x,dy=y;
    if (length>13) {
      ctx.save(); ctx.translate(cx,cy); ctx.rotate(angle);
      const dash=z<0?[6,4]:[];
      for (const [ink,width] of [["#031024cb",4.2],[color,1.9]]) {
        trace(ctx,[[0,0],[length,0]],ink,width,dash);
        trace(ctx,[[length-9,-4],[length,0],[length-9,4]],ink,width);
      }
      ctx.restore();
      dx+=15*Math.cos(angle); dy+=15*Math.sin(angle);
    } else {
      // A direction normal to this view projects to a point.
      dx=cx+20; dy=cy+19;
      circle(ctx,cx,cy,7,"#061329",color);
      if (z<0) {
        trace(ctx,[[cx-3,cy-3],[cx+3,cy+3]],color,1.5);
        trace(ctx,[[cx-3,cy+3],[cx+3,cy-3]],color,1.5);
      } else circle(ctx,cx,cy,2.8,color);
    }
    if (labels.some(p=>Math.hypot(p.dx-dx,p.dy-dy)<24)) dy+=25;
    labels.push({name,color,dx,dy});
  }
  if (axes.every(a=>a.length>13)) circle(ctx,cx,cy,3.6,"#fff","#112339");
  ctx.textAlign="center"; ctx.textBaseline="middle"; ctx.font="bold 13px Consolas, monospace";
  for (const {dx,dy,name,color} of labels) {
    circle(ctx,dx,dy,10,"#081426ee",color);
    ctx.fillStyle=color; ctx.fillText(name,dx,dy+.5);
  }
  ctx.restore();
}

function projectedArrow(ctx,project,base,vector,length,name,color) {
  if (Orbit.norm(vector)<1e-10) return;
  const a=project(base), b=project(Orbit.add(base,Orbit.mul(Orbit.unit(vector),length)));
  const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
  trace(ctx,[a,b],color,1.8);
  ctx.save(); ctx.translate(b[0],b[1]); ctx.rotate(angle);
  trace(ctx,[[-8,-4],[0,0],[-8,4]],color,1.8);
  ctx.restore();
  label(ctx,name,b[0]+5,b[1]-6,color);
}

function drawGeometry(ctx,project,state,o,span) {
  const K=Orbit, zero=[0,0,0], X=[1,0,0], Y=[0,1,0], Z=[0,0,1];
  const occupied=[];
  function annotate(text,x,y,color) {
    const width=text.length*6.2+6;
    const left=Math.max(4,Math.min(ctx.canvas.clientWidth-width,x));
    let top=Math.max(14,Math.min(ctx.canvas.clientHeight-12,y));
    const direction=top>ctx.canvas.clientHeight/2?-1:1;
    while (occupied.some(box=>Math.abs(top-box.y)<15 && left<box.right && left+width>box.left)) top+=direction*16;
    occupied.push({left,right:left+width,y:top});
    ctx.fillStyle="#071426c9";
    ctx.fillRect(left-2,top-11,width,15);
    label(ctx,text,left,top,color);
  }
  const node=K.rotZ(X,o.O), transverse=K.rotZ(K.rotX(Y,o.i),o.O);
  const peri=K.unit(K.state(o,0).r), normal=K.unit(o.h), axis=K.cross(normal,peri);
  function arc(start,tangent,angle,radius,color,caption) {
    if (caption && Math.abs(angle-K.TAU)<1e-8) angle=0;
    const curve=Array.from({length:97},(_,j)=>{
      const a=angle*j/96;
      return project(K.add(K.mul(start,radius*Math.cos(a)),K.mul(tangent,radius*Math.sin(a))));
    });
    if (!caption) {
      ctx.beginPath();
      for (const p of curve) ctx.lineTo(p[0],p[1]);
      ctx.fillStyle=color+"16"; ctx.fill();
      trace(ctx,curve,color,1,[5,5]);
    } else {
      trace(ctx,[project(zero),...curve,project(zero)],color,1.3);
      const p=curve[48];
      annotate(caption+" "+(angle/K.RAD).toFixed(1)+"°",p[0]+4,p[1]-5,color);
    }
  }
  if (layers.has("equator")) arc(X,Y,K.TAU,span,"#7aa9ff");
  if (layers.has("plane")) arc(peri,axis,K.TAU,span,"#5fe4da");
  if (layers.has("i")) arc(K.rotZ(Y,o.O),Z,o.i,span*.32,"#f2c577","i");
  if (layers.has("O")&&o.hasNode) arc(X,Y,o.O,span*.47,"#b397fc","Ω");
  if (layers.has("w")&&o.hasPeri) arc(node,transverse,o.w,span*.61,"#fd96c9",o.hasNode?"ω":"ϖ");
  if (layers.has("f")) arc(peri,axis,o.period?o.f:K.signed(o.f),span*.77,"#cffd88",o.hasPeri?"ν":o.hasNode?"u":"λ");
  const marks=[["perigee",0,o.hasPeri],["apogee",Math.PI,o.hasPeri&&o.period],
    ["ascending",-o.w,o.hasNode],["descending",Math.PI-o.w,o.hasNode]];
  for (const [key,f,visible] of marks) {
    if (!layers.has(key)||!visible||1+o.e*Math.cos(f)<=0) continue;
    const [x,y]=project(K.state(o,f).r);
    circle(ctx,x,y,3.5,"#ffcf86","#1e263e");
    const title=layerNames[key];
    annotate(title,x>ctx.canvas.clientWidth*.6?x-title.length*6.2-6:x+6,y<40?y+14:y-8,"#ffdb9a");
  }
  if (layers.has("r")) projectedArrow(ctx,project,zero,state.r,K.norm(state.r),"r","#7ae5ff");
  if (layers.has("v")) projectedArrow(ctx,project,state.r,state.v,.21*span,"v","#ffbd70");
  if (layers.has("h")) projectedArrow(ctx,project,zero,o.h,.88*span,"h","#d3a1ff");
  if (layers.has("e")&&o.hasPeri) projectedArrow(ctx,project,zero,o.ev,.54*span,"e","#fe9aa7");
}

// A cuboid body and two solar wings in a local, velocity-aligned frame.
function drawCraft(ctx,point,transform,state,color,hidden=false) {
  const K=Orbit, normal=K.unit(K.cross(state.r,state.v));
  const along=K.unit(state.v), up=K.cross(along,normal);
  const basis=[along,normal,up].map(transform);
  function vertex(x,y,z) {
    const v=basis.map((b,i)=>K.mul(b,[x,y,z][i])).reduce(K.add);
    return [point[0]+v[0],point[1]-v[1],v[2]];
  }
  const faces=[];
  function box(center,sizes,colors) {
    for (let axis=0;axis<3;axis++) {
      const sign=basis[axis][2]<0?-1:1;
      const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{
        const p=[...center];
        p[axis]+=sign*sizes[axis];
        p[(axis+1)%3]+=a*sizes[(axis+1)%3];
        p[(axis+2)%3]+=b*sizes[(axis+2)%3];
        return vertex(...p);
      });
      faces.push({corners,fill:colors[axis],depth:corners.reduce((s,p)=>s+p[2],0)/4});
    }
  }
  box([0,0,0],[5,4,4],["#b4d1ea","#f5ae50","#eef7ff"]);
  for (const side of [-1,1]) {
    for (let j=0;j<3;j++) box([0,side*(6.3+j*4.6),0],[3.5,2.25,.4],["#5e8bc8","#5688da","#2456b2"]);
  }
  ctx.save();
  if (hidden) ctx.globalAlpha=.58;
  circle(ctx,point[0],point[1],20,color+"14",color+"77");
  for (const face of faces.sort((a,b)=>a.depth-b.depth)) {
    ctx.beginPath();
    for (const [x,y] of face.corners) ctx.lineTo(x,y);
    ctx.closePath(); ctx.fillStyle=face.fill; ctx.fill();
    ctx.strokeStyle="#d1edff";ctx.lineWidth=.6;ctx.stroke();
  }
  ctx.restore();
}

function drawTrail(ctx,project,rows,time,color) {
  const end=rows.findIndex(row=>row.t>time);
  const stop=end<0?rows.length:end;
  const start=Math.max(0,stop-45);
  ctx.save();
  for (let j=start+1;j<stop;j++) {
    ctx.globalAlpha=.78*(j-start)/45;
    trace(ctx,[project(rows[j-1].r),project(rows[j].r)],color,3.5);
  }
  ctx.restore();
}
