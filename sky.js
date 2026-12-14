"use strict";

// Local east, north, zenith in the simulator's mean equatorial frame.
// The chart is viewed looking up, hence east is on the left.
function horizonAxes(latitude,longitude,utc,K=Orbit) {
  const p=latitude*K.RAD, a=K.sidereal(utc,0)+longitude*K.RAD;
  const east=[-Math.sin(a),Math.cos(a),0];
  const up=[Math.cos(p)*Math.cos(a),Math.cos(p)*Math.sin(a),Math.sin(p)];
  return [K.mul(east,-1),K.cross(up,east),up];
}

class StarSky {
  constructor(view) {
    this.view=view;
    this.stars=skyCatalog.map(([ra,dec,mag,ci,name])=>{
      const a=ra*Orbit.RAD,d=dec*Orbit.RAD;
      const color=ci<0?"#aacbff":ci<.4?"#d6e6ff":ci<.8?"#fff6e6":ci<1.3?"#ffdaac":"#ffb586";
      return {v:[Math.cos(a)*Math.cos(d),Math.sin(a)*Math.cos(d),Math.sin(d)],mag,name,color};
    });
    this.layer=document.createElement("canvas");
    this.chart=$("sky-chart");
    this.mode=$("sky-mode");
    this.menu=$("sky-settings");
    this.menu.addEventListener("toggle",()=>this.fitPanel());
    window.addEventListener("resize",()=>{this.fitPanel();if(this.chart.open) view.paint();});
    document.addEventListener("pointerdown",e=>{
      if (!this.menu.contains(e.target)&&!this.chart.open) this.menu.open=false;
    });
    this.menu.addEventListener("input",()=>{this.configure();view.paint();});
    $("sky-locate").onclick=()=>this.locate();
    $("sky-expand").onclick=()=>{this.chart.showModal();view.paint();};
    $("sky-close").onclick=()=>this.chart.close();
    this.configure();
    setInterval(()=>{
      if (this.live()&&!view.playing&&view.mode!=="ground"&&!document.hidden) view.paint();
    },1000);
  }
  live() {return this.mode.value==="local"&&$("sky-clock").value==="live";}
  valid() {return $("sky-lat").validity.valid&&$("sky-lon").validity.valid;}
  fitPanel() {
    if (!this.menu.open) return;
    const panel=$("sky-panel"), x=this.menu.getBoundingClientRect().left;
    panel.style.left=Math.min(0,innerWidth-x-panel.offsetWidth-10)+"px";
  }
  configure() {
    const m=this.mode.value;
    $("sky-location").hidden=m!=="local";
    $("sky-expand").hidden=m!=="local"&&m!=="below";
    $("sky-expand").disabled=m==="local"&&!this.valid();
    $("sky-names").parentElement.hidden=m==="off";
    $("sky-description").textContent={
      catalog:"Catalog stars follow the camera direction. Choose My local sky for stars above your horizon.",
      local:"The background looks overhead, north at the top. Live uses your device clock. Simulation UTC follows the orbit timeline.",
      below:"The sky above the point on Earth directly beneath the satellite, at simulation time.",
      off:"The star background is hidden."
    }[m];
    this.fitPanel();
  }
  locate() {
    const button=$("sky-locate"),note=$("sky-permission");
    const fail=()=>{
      button.disabled=false;
      note.textContent="Location unavailable. Enter latitude and longitude manually.";
    };
    if (!navigator.geolocation) return fail();
    note.textContent="Waiting for browser location permission…";button.disabled=true;
    navigator.geolocation.getCurrentPosition(({coords})=>{
      button.disabled=false;
      $("sky-lat").value=coords.latitude.toFixed(4);
      $("sky-lon").value=coords.longitude.toFixed(4);
      note.textContent="Using the browser’s location. Coordinates stay in this tab.";
      this.configure();this.view.paint();
    },fail,{timeout:12000,maximumAge:60000,enableHighAccuracy:false});
  }
  observer() {
    const v=this.view;
    const utc=this.live()?Math.floor(Date.now()/1000)*1000:v.epoch+v.t*1000;
    let lat,lon;
    if (this.mode.value==="local"&&this.valid()) {
      lat=$("sky-lat").valueAsNumber;lon=$("sky-lon").valueAsNumber;
    } else if (this.mode.value==="below") [lon,lat]=Orbit.ground(v.position.r,v.epoch,v.t);
    else return null;
    const time=new Date(utc).toISOString().slice(0,19).replace("T"," ")+" UTC";
    const caption=[this.live()?"Live sky":"Simulated sky",time,
      Math.abs(lat).toFixed(2)+"°"+(lat<0?"S":"N")+" "+Math.abs(lon).toFixed(2)+"°"+(lon<0?"W":"E")].join(" · ");
    return {axes:horizonAxes(lat,lon,utc),caption};
  }
  draw(ctx,w,h,axes) {
    const v=this.view, observer=this.observer(),mode=this.mode.value;
    const parts=[];
    if (v.tracking()) {
      const degrees=Orbit.sidereal(v.epoch,v.t)/Orbit.RAD;
      parts.push((v.fixedFollow()?"Fixed ECI":"Chase · camera turns with satellite")+" · Earth angle (GMST) "+degrees.toFixed(2)+"°");
    }
    if (observer) parts.push(observer.caption);
    if (mode==="local"&&!observer) parts.push("Enter a location under Stars to show your local sky.");
    const info=$("frame-info"),caption=parts.join("  /  ");
    info.hidden=!caption;
    if (caption!==info.textContent) info.textContent=caption;
    if (mode==="off"||mode==="local"&&!observer) return;
    const basis=observer?.axes??axes;
    const names=$("sky-names").checked;
    const key=[ctx.canvas.width,ctx.canvas.height,mode,names,...basis.flat()].join("/");
    if (key!==this.key) {
      this.key=key;
      const layer=this.layer;
      if (layer.width!==ctx.canvas.width||layer.height!==ctx.canvas.height) {
        layer.width=ctx.canvas.width;layer.height=ctx.canvas.height;
      }
      const c=layer.getContext("2d");
      c.setTransform(layer.width/w,0,0,layer.height/h,0,0);
      c.clearRect(0,0,w,h);
      this.plot(c,w,h,basis,!!observer,false,names);
    }
    ctx.drawImage(this.layer,0,0,w,h);
    if (observer&&this.chart.open) {
      $("sky-date").textContent=observer.caption;
      const f=canvasFrame($("sky-canvas"));
      if (f) this.plot(f.ctx,f.w,f.h,basis,true,true,true);
    }
  }
  plot(ctx,w,h,[right,up,front],local,chart,names) {
    const cx=w/2,cy=h/2, radius=chart?Math.min(cx,cy)-20:Math.hypot(cx,cy);
    const focal=.61*Math.max(w,h);
    const dot=Orbit.dot, labels=[];
    if (chart) {
      const fill=ctx.createRadialGradient(cx,cy,0,cx,cy,radius);
      fill.addColorStop(0,"#132b4d");fill.addColorStop(1,"#040c1b");
      circle(ctx,cx,cy,radius,fill,"#447199");
      for (const f of [1/3,2/3]) circle(ctx,cx,cy,f*radius,null,"#244666");
      for (let i=0;i<6;i++) {
        const x=radius*Math.cos(i*Math.PI/6), y=radius*Math.sin(i*Math.PI/6);
        trace(ctx,[[cx-x,cy-y],[cx+x,cy+y]],"#244666",.8);
      }
      ctx.save();ctx.textAlign="center";ctx.textBaseline="middle";
      for (const [s,x,y] of [["N",cx,9],["S",cx,h-9],["E",10,cy],["W",w-10,cy]])
        label(ctx,s,x,y,"#8eeded");
      ctx.restore();
    }
    const occupied=[];
    for (const {v,name,mag,color} of this.stars) {
      const z=dot(v,front)*(local?1:-1);
      if (z<=0) continue;
      const scale=local?radius*2/Math.PI*Math.acos(Math.min(1,z))/Math.sqrt(Math.max(1e-20,1-z*z)):focal/z;
      const x=cx+dot(v,right)*scale,y=cy-dot(v,up)*scale;
      if (x<0||y<0||x>w||y>h) continue;
      const r=Math.max(.48,1.95-.26*mag)*(chart?1:local ? .8 : .92);
      ctx.fillStyle=color;
      ctx.globalAlpha=Math.min(1,Math.max(.28,1.18-.135*mag));
      if (r<.85) ctx.fillRect(x-r,y-r,2*r,2*r);
      else {
        circle(ctx,x,y,r,color);
        if (mag<2) {ctx.globalAlpha=.16;circle(ctx,x,y,r*2.7,color);}
      }
      if (!names||!name||mag>(chart?2.35:1.7)) continue;
      const width=6.7*name.length;
      const left=x+width+10<w?x+6:x-width-6;
      if (left<0||y<14||y>h-12||occupied.some(b=>Math.abs(b.y-y)<15&&left<b.end&&left+width>b.left)) continue;
      occupied.push({left,end:left+width,y});
      labels.push([name,left,y+4]);
    }
    ctx.globalAlpha=1;
    for(const [name,x,y] of labels) {
      ctx.font="11px Consolas, monospace";ctx.lineWidth=3;ctx.strokeStyle="#061327db";
      ctx.strokeText(name,x,y);label(ctx,name,x,y,"#c3dcfa");
    }
  }
}
if (typeof module!=="undefined") module.exports={horizonAxes};
