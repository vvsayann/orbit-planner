"use strict";

class GroundTrack {
  constructor(view) {
    this.view=view;
    this.background=document.createElement("canvas");
    $("map-controls").addEventListener("change",()=>{
      this.setSpan();view.update();
    });
    $("ground-details").addEventListener("toggle",()=>view.paint());
    view.canvas.addEventListener("pointermove",event=>{
      if (view.mode!=="ground"||!this.hits) return;
      this.hover=this.closest(event.offsetX,event.offsetY);
      view.canvas.style.cursor=this.hover?"pointer":"";
      view.paint();
    });
    view.canvas.addEventListener("pointerleave",()=>{
      if (this.hover) {this.hover=null; view.paint();}
    });
    view.canvas.addEventListener("click",event=>{
      if (view.mode!=="ground") return;
      const hit=this.closest(event.offsetX,event.offsetY);
      if (!hit) return;
      view.pause();view.t=hit.t;this.hover=null;view.update();
    });
  }
  closest(x,y) {
    let distance=14, nearest=null;
    for (const pt of this.hits||[]) {
      const d=Math.hypot(pt.x-x,pt.y-y);
      if (d<distance) {distance=d; nearest=pt;}
    }
    return nearest;
  }
  setSpan() {
    const v=this.view, select=$("map-orbits");
    this.hover=null; v.canvas.style.cursor="";
    this.cache=null;
    select.hidden=!!v.burn||!v.orbit.period||(!v.result&&!v.sgp&&v.nominal.at(-1).t<v.orbit.period-.01);
    if (select.hidden||v.result||v.mode!=="ground") return;
    const period=v.nominal.at(-1).t;
    const count=Number(select.value);
    v.end=period*count;
    if (v.t>v.end) v.t=v.t%period;
  }
  paths() {
    const v=this.view;
    const period=v.orbit.period||DAY;
    const count=Number($("map-orbits").value);
    const windowLength=period*count;
    // Use the current block of orbits even when scrubbing a multi-year run.
    const start=v.result&&!v.burn?Math.max(0,Math.min(v.end-windowLength,Math.floor(v.t/windowLength)*windowLength)):v.start;
    const end=v.result&&!v.burn?Math.min(start+windowLength,v.end):v.end;
    const key=[start,end,!!v.companion,history?.baselineEnd].join("/");
    if (this.cache?.key===key) return this.cache.lines;
    const lines=[];
    function append(track,color,secondary=false) {
      const points=track.map(({t,r})=>{
        const [lon,lat]=Orbit.ground(r,v.epoch,t);
        return {lon,lat,t};
      });
      lines.push({points,color,secondary});
    }
    const sample=(at,until=end)=>{
      const rows=[], n=Math.max(240,Math.min(3600,Math.ceil(480*(until-start)/period)));
      for(let j=0;j<=n;j++) {
        const t=start+(until-start)*j/n;
        try {rows.push({t,r:at(t).r});} catch {break;}
      }
      return rows;
    };
    if (v.burn) {
      for (const phase of v.burn.phases) append(phase.track,phase.color);
    } else if (v.result) {
      if (v.companion) append(sample(t=>Orbit.advance(v.orbit,t),Math.min(end,history?.baselineEnd??end)),palette.orbit,true);
      append(sample(v.result.at??(t=>Orbit.advance(v.orbit,t))),palette.prop);
    } else {
      append(count===1||$("map-orbits").hidden?v.nominal:sample(v.sgp?.at??(t=>Orbit.advance(v.orbit,t))),"#51deff");
    }
    this.cache={key,lines};
    return lines;
  }
  metrics(g) {
    const v=this.view, o=v.osculating;
    const coord=(value,plus,minus)=>fmt(Math.abs(value),3)+"°"+(value<0?minus:plus);
    const values={
      lat:coord(g.lat,"N","S"),lon:g.polar?"—":coord(g.lon,"E","W"),
      speed:fmt(g.speed,3)+" km/s",heading:g.heading===null?"—":fmt(g.heading,2)+"°",gmst:fmt(g.gmst,3)+"°"
    };
    for (const [key,value] of Object.entries(values)) {
      const element=$("gt-"+key);
      if (element.textContent!==value) element.textContent=value;
    }
    if (!v.burn) $("live-phase").textContent=g.polar?"Polar crossing":Math.abs(g.vn)<1e-7?
      (g.speed<1e-6?"Stationary":"Level"):g.vn>0?"Northbound":"Southbound";
    if (!$("ground-details").open) return;
    const shift=o.period?K.signed(-K.W*o.period)/RAD:null;
    const rows=[
      ["Julian date","JD = 2451545 + Δt from J2000 / 86400",fmt(g.jd,8).replaceAll(",","")],
      ["Greenwich mean sidereal time","[280.46061837° + 360.98564736629° (JD − 2451545)] mod 360°",values.gmst],
      ["Earth-fixed position","R₃(−GMST) r",vec(g.ecef,3)+" km"],
      ["Geocentric latitude","φ = asin(z / |r|)",values.lat],
      ["Earth-fixed longitude","λ = wrap(atan2(y, x) − GMST)",values.lon],
      ["Ground speed","(Rₑ / |r|) · |(v − ωₑ × r) horizontal|",values.speed],
      ["Heading","atan2(east speed, north speed)",values.heading],
      ["Inclination","i = acos(h_z / |h|)",deg(o.i)],
      ["Latitude limits","± min(i, 180° − i)",o.period?"±"+fmt(Math.min(o.i,Math.PI-o.i)/RAD,3)+"°":"Open trajectory"],
      ["Orbital period","T = 2π√(a³/μ)",o.period?fmt(o.period/60,3)+" min":"Open trajectory"],
      ["Longitude shift per orbit","Two-body estimate · wrap(−ωₑ T)",shift===null?"—":fmt(shift,3)+"°"],
      ["Horizon half-angle","ψ = acos(Rₑ / |r|)",deg(g.horizon)],
      ["Footprint radius","Rₑ ψ along the surface",fmt(RE*g.horizon,2)+" km"]
    ];
    const target=$("gt-table");
    if (!target.firstChild) target.innerHTML=table(rows);
    else target.querySelectorAll("tbody tr").forEach((tr,j)=>tr.lastElementChild.textContent=rows[j][2]);
  }
  base(ctx,width,height) {
    const map=this.background, image=this.view.globe.mosaic;
    const key=[width,height,!!image].join("/");
    if (key!==this.baseKey) {
      this.baseKey=key;
      map.width=width*2; map.height=height*2;
      const c=map.getContext("2d");
      c.fillStyle="#0e3355";c.fillRect(0,0,map.width,map.height);
      c.save();
      c.translate(map.width/2,map.height/2);c.scale(map.width/360,-map.height/180);
      c.fillStyle="#39716f"; c.fill(landPath,"evenodd");
      c.restore();
      if (image) {
        c.globalAlpha=.85;
        c.filter="brightness(118%) saturate(115%)";
        c.drawImage(image,0,0,map.width,map.height);
        c.filter="none";
        c.globalAlpha=1;
      }
      c.fillStyle="#11356133";c.fillRect(0,0,map.width,map.height);
      const shade=c.createLinearGradient(0,0,0,map.height);
      shade.addColorStop(0,"#0a193a74");shade.addColorStop(.46,"#17426a08");shade.addColorStop(1,"#06132c91");
      c.fillStyle=shade;c.fillRect(0,0,map.width,map.height);
    }
    ctx.drawImage(map,0,0,width,height);
  }
  // For each latitude, find the longitude limits of the spherical cap.
  // The wrap copies handle footprints crossing the date line or either pole.
  cap(ctx,lon,lat,angle,color,border) {
    const {width,height}=this;
    const center=width*(.5+lon/360), phi=lat*RAD;
    const right=[], left=[];
    const top=Math.min(Math.PI/2,phi+angle), bottom=Math.max(-Math.PI/2,phi-angle);
    const steps=Math.max(60,Math.ceil((top-bottom)*height/Math.PI));
    for (let j=0;j<=steps;j++) {
      const f=top-(top-bottom)*j/steps;
      const edge=(Math.cos(angle)-Math.sin(f)*Math.sin(phi))/Math.max(1e-15,Math.cos(f)*Math.cos(phi));
      const dx=Math.acos(Math.max(-1,Math.min(1,edge)))*width/TAU;
      const y=height*(.5-f/Math.PI);
      left.push([center-dx,y]); right.push([center+dx,y]);
    }
    const polygon=left.concat(right.reverse());
    for (const shift of [-width,0,width]) {
      ctx.save();ctx.translate(shift,0);
      ctx.beginPath();for(const pt of polygon) ctx.lineTo(...pt);
      ctx.closePath();ctx.fillStyle=color;ctx.fill();
      if (border) {
        for (const side of [left,right])
          trace(ctx,side.map(p=>Math.abs(p[0]-center)>width*.49999?null:p),border,1.2,[4,3]);
      }
      ctx.restore();
    }
  }
  draw({ctx,w,h}) {
    const v=this.view, g=Orbit.groundParameters(v.position,v.epoch,v.t);
    this.metrics(g);
    const narrow=w<510, grid=$("map-grid").checked;
    const left=grid&&!narrow?34:0, top=31;
    const width=this.width=w-left, height=this.height=h-top-(grid?23:0);
    const point=([lon,lat])=>[(.5+lon/360)*width,(.5-lat/180)*height];
    const current=point([g.lon,g.lat]);
    const paths=this.paths();
    const time=new Date(v.epoch+1000*v.t).toISOString().slice(0,19).replace("T"," ");
    ctx.save();
    ctx.fillStyle="#09162a";ctx.fillRect(0,0,w,h);
    ctx.font="11px Consolas, monospace";ctx.fillStyle="#c1d6f1";
    ctx.fillText((narrow?time.slice(11):time)+" UTC",12,19);
    const legend=v.burn?(v.burn.legs.length?[["Parking",palette.orbit],["Transfer",palette.burn],["Target",palette.target]]:[["Before",palette.orbit],["After",palette.target]]):
      v.result&&v.companion?[["Two-body",palette.orbit],["Propagated",palette.prop]]:
      [["Past",paths[0].color],["Ahead",paths[0].color,true]];
    let x=w-10;
    for (const [text,color,dash] of legend.reverse()) {
      x-=ctx.measureText(text).width;
      if (x<(narrow?112:185)) break;
      ctx.fillText(text,x,19);trace(ctx,[[x-23,15],[x-6,15]],color,2,dash?[4,3]:[]);
      x-=36;
    }
    if (x>w/2+90 && w>575) {
      ctx.save();ctx.textAlign="center";ctx.fillStyle="#99b2cb";
      ctx.fillText("Click track to seek",w/2,19);ctx.restore();
    }
    ctx.translate(left,top);
    this.base(ctx,width,height);
    ctx.save();ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
    if ($("map-night").checked) {
      const lon=g.sun[0]>0?g.sun[0]-180:g.sun[0]+180;
      for (let j=0;j<12;j++) this.cap(ctx,lon,-g.sun[1],(91-j)*RAD,"#030c230e");
    }
    if (grid) {
      for(let lon=-150;lon<180;lon+=30) trace(ctx,[point([lon,90]),point([lon,-90])],lon===0?"#c4e3ff78":"#c4e3ff32",.8);
      for(let lat=-60;lat<=60;lat+=30) trace(ctx,[point([-180,lat]),point([180,lat])],lat===0?"#c4e3ff91":"#c4e3ff32",lat===0?1:.8);
    }
    if ($("map-coverage").checked) this.cap(ctx,g.lon,g.lat,g.horizon,"#4df9cf24","#6dffdbd9");
    this.hits=[];
    const nodes=[];
    for (const line of paths) {
      const {points,color,secondary}=line;
      const past=[],ahead=[],directions=[];
      let prev=null;
      for (let j=0;j<points.length;j++) {
        const q=points[j], p=point([q.lon,q.lat]);
        if (!secondary) this.hits.push({x:p[0]+left,y:p[1]+top,t:q.t});
        const path=q.t<=v.t?past:ahead;
        if (prev) {
          const delta=p[0]-prev[0], wrap=Math.abs(delta)>width/2;
          const acrossPole=Math.abs(q.lat)>87 && Math.abs(delta)>width*.35 && Math.abs(delta)<width*.65;
          if (acrossPole) {
            const y=q.lat>0?0:height;
            path.push([prev[0],y],null,[p[0],y]);
          } else if (wrap) {
            const edge=delta>0?0:width;
            const f=(edge-prev[0])/(delta-Math.sign(delta)*width);
            const y=prev[1]+f*(p[1]-prev[1]);
            path.push([edge,y],null,[width-edge,y]);
          } else {
            if (points[j-1].t<=v.t&&q.t>v.t) {
              const join=secondary?point(Orbit.ground(v.companion.r,v.epoch,v.t)):current;
              past.push(join);ahead.push(join);
            }
            if (!secondary && j%120===80 && Math.hypot(p[0]-prev[0],p[1]-prev[1])>.16)
              directions.push([p,Math.atan2(p[1]-prev[1],p[0]-prev[0])]);
          }
          const last=points[j-1];
          if (!secondary && ((last.lat<0&&q.lat>=0)||(last.lat>0&&q.lat<=0)||(j===1&&Math.abs(last.lat)<1e-9)) && Math.abs(q.lat-last.lat)>1e-7) {
            const dx=wrap?delta-Math.sign(delta)*width:delta;
            nodes.push([(prev[0]-dx*last.lat/(q.lat-last.lat)+width)%width,q.lat>last.lat?"AN":"DN"]);
          }
        }
        path.push(p);prev=p;
      }
      ctx.save();ctx.lineCap="round";ctx.lineJoin="round";
      if (secondary) ctx.globalAlpha=.8;
      for (const [path,dash] of [[past,[]],[ahead,[7,5]]]) {
        trace(ctx,path,"#031025bb",4.2,dash);
        trace(ctx,path,color,secondary?1.6:2.25,dash);
      }
      for (const [[x,y],angle] of directions) {
        if (Math.hypot(x-current[0],y-current[1])<25) continue;
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        trace(ctx,[[-5,-4],[0,0],[-5,4]],"#06162b",4.4);
        trace(ctx,[[-5,-4],[0,0],[-5,4]],color,2);
        ctx.restore();
      }
      ctx.restore();
    }
    if ($("map-nodes").checked) {
      const used=[];
      for (const [x,name] of nodes) {
        const y=height/2;
        if (Math.hypot(x-current[0],y-current[1])<18) continue;
        circle(ctx,x,y,3.8,"#0c2331","#ffda89");
        if (used.some(u=>Math.abs(u-x)<31)) continue;
        used.push(x);
        const tx=Math.max(0,Math.min(width-23,x-11)),ty=name==="AN"?y-25:y+9;
        ctx.fillStyle="#08172bf2";ctx.fillRect(tx,ty,23,16);
        label(ctx,name,tx+5,ty+12,"#ffda89");
      }
    }
    for (const mark of v.burn?.marks??[]) {
      const [x,y]=point(Orbit.ground(mark.r,v.epoch,mark.time));
      circle(ctx,x,y,4,palette.burn);label(ctx,mark.label,x+6,y-6,palette.burn);
    }
    if (v.companion) circle(ctx,...point(Orbit.ground(v.companion.r,v.epoch,v.t)),5,v.burn?palette.target:palette.orbit,"#fff");
    const ink=v.phase()?.color??(v.result?palette.prop:"#56eeff");
    circle(ctx,...current,16,ink+"32",ink+"8e");
    circle(ctx,...current,8,"#061527",ink);
    circle(ctx,...current,4.5,"#fff");
    ctx.restore();
    if (grid) {
      ctx.font="10px Consolas, monospace";ctx.fillStyle="#94b1ce";ctx.textAlign="center";
      for(let l=-180;l<=180;l+=narrow?90:60) {
        const x=point([l,0])[0];
        ctx.fillText(Math.abs(l)+"°"+(l<0?"W":l>0?"E":""),Math.min(width-17,Math.max(15,x)),height+15);
      }
      if (!narrow) for(let lat=-60;lat<=60;lat+=30) {
        ctx.fillText(Math.abs(lat)+"°"+(lat<0?"S":lat>0?"N":""),-17,point([0,lat])[1]+3);
      }
    }
    ctx.restore();
    if (v.forecast) {
      const [x,y]=point(Orbit.ground(v.forecast.r,v.epoch,v.forecast.t));
      forecastMarker(ctx,[x+left,y+top],w,h,v.forecast.caption);
    }
    if (this.hover) {
      const {x,y,t}=this.hover;
      forecastMarker(ctx,[x,y],w,h,(t<0?"T−":"T+")+duration(Math.abs(t)));
    }
  }
}
