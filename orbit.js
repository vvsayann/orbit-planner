/* Earth-centered orbital mechanics. Internal units: km, s, kg, radians. */
((root) => {
  "use strict";
  const MU = 398600.4418, RE = 6378.137, J2 = 1.08262668e-3;
  const W = 7.2921159e-5, G0 = 9.80665, AU = 149597870.7;
  const TAU = 2 * Math.PI, RAD = Math.PI / 180, DAY = 86400;
  const J2000 = Date.UTC(2000, 0, 1, 12);
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const mul = (a, s) => a.map(x => x * s);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const cross = ([x, y, z], [a, b, c]) => [y*c-z*b, z*a-x*c, x*b-y*a];
  const norm = a => Math.hypot(...a);
  const unit = a => mul(a, 1 / norm(a));
  const wrap = a => ((a % TAU) + TAU) % TAU;
  const signed = a => wrap(a + Math.PI) - Math.PI;
  const clamp = x => Math.max(-1, Math.min(1, x));
  const angle = (a, b, normal) => wrap(Math.atan2(dot(cross(a, b), normal), dot(a, b)));
  const rotX = ([x,y,z], a) => [x, y*Math.cos(a)-z*Math.sin(a), y*Math.sin(a)+z*Math.cos(a)];
  const rotZ = ([x,y,z], a) => [x*Math.cos(a)-y*Math.sin(a), x*Math.sin(a)+y*Math.cos(a), z];

  function fromApsides(hp, ha, i, O = 0, w = 0, f = 0) {
    if (![hp, ha, i, O, w, f].every(Number.isFinite) || hp < 120 || ha < hp || i < 0 || i > Math.PI) {
      throw Error("Use perigee ≥ 120 km, apogee ≥ perigee, and inclination from 0° to 180°.");
    }
    const rp = RE + hp, ra = RE + ha;
    return {p: 2*rp*ra/(rp+ra), e: (ra-rp)/(ra+rp), i, O, w, f};
  }

  function state(o, f = o.f) {
    const {p, e, i, O, w} = o;
    const c = Math.cos(f), s = Math.sin(f), denominator = 1 + e*c;
    if (!(p > 0 && denominator > 0)) throw Error("The anomaly lies outside this conic's physical branch.");
    const rotate = a => rotZ(rotX(rotZ(a, w), i), O);
    return {r: rotate(mul([c, s, 0], p/denominator)), v: rotate(mul([-s, e+c, 0], Math.sqrt(MU/p)))};
  }

  function elements({r, v}) {
    const R = norm(r), V = norm(v), h = cross(r,v), H = norm(h);
    if (!(R > 0 && H > 1e-8 && Number.isFinite(H))) throw Error("Enter a finite nonradial position and velocity.");
    const hHat = mul(h, 1/H), n = [-h[1], h[0], 0];
    const ev = sub(mul(cross(v,h), 1/MU), mul(r, 1/R));
    const e = norm(ev), p = H*H/MU, energy = V*V/2 - MU/R;
    const i = Math.atan2(norm(n), h[2]);
    const hasNode = norm(n)/H > 1e-9, hasPeri = e > 1e-9;
    const ref = hasNode ? n : [1,0,0];
    const O = hasNode ? wrap(Math.atan2(n[1], n[0])) : 0;
    const w = hasPeri ? angle(ref, ev, hHat) : 0;
    const f = angle(hasPeri ? ev : ref, r, hHat);
    const type = Math.abs(e-1) < 1e-12 ? "Parabolic" : e > 1 ? "Hyperbolic" : hasPeri ? "Elliptical" : "Circular";
    const a = type === "Parabolic" ? Infinity : -MU/(2*energy);
    const rate = Number.isFinite(a) ? Math.sqrt(MU/Math.abs(a)**3) : null;
    return {p,e,i,O,w,f,h,n,ev,energy,a,rate,type,hasNode,hasPeri,rp:p/(1+e),
      ra:e<1 && type!=="Parabolic" ? p/(1-e) : null, period:a>0 && rate ? TAU/rate : null,
      radial: dot(r,v)/R, transverse: H/R, gamma: Math.atan2(dot(r,v)/R,H/R)};
  }

  function conicClock(o, f) {
    const {e,p,type,rate} = o;
    f = signed(f);
    if (type === "Parabolic") {
      if (Math.abs(f) >= Math.PI) throw Error("Parabolic true anomaly must lie between −180° and 180°.");
      const D = Math.tan(f/2);
      return {aux:D, mean:D+D**3/3, scale:0.5*Math.sqrt(p**3/MU), symbol:"D"};
    }
    if (type === "Hyperbolic") {
      if (Math.abs(f) >= Math.acos(-1/e)) throw Error("True anomaly must lie inside the hyperbolic asymptotes.");
      const F = 2*Math.atanh(Math.sqrt((e-1)/(e+1))*Math.tan(f/2));
      return {aux:F, mean:e*Math.sinh(F)-F, scale:1/rate, symbol:"F"};
    }
    const E = Math.atan2(Math.sqrt((1-e)*(1+e))*Math.sin(f), e + Math.cos(f));
    return {aux:E, mean:E-e*Math.sin(E), scale:1/rate, symbol:"E"};
  }

  function advance(o, t) {
    if (t === 0) return state(o);
    const {e,type} = o, c = conicClock(o,o.f);
    let M = c.mean + t/c.scale;
    if (type === "Parabolic") {
      const D = 2*Math.sinh(Math.asinh(1.5*M)/3);
      return {...state(o,2*Math.atan(D)), aux:D, mean:M, symbol:"D"};
    }
    const hyper = type === "Hyperbolic";
    if (!hyper) M = signed(M);
    let lo = hyper ? -Math.asinh(Math.abs(M)/e+1)-5 : -Math.PI;
    let hi = -lo;
    const residual = hyper ? x => e*Math.sinh(x)-x-M : x => x-e*Math.sin(x)-M;
    while (residual(hi) < 0 || residual(lo) > 0) { hi *= 2; lo *= 2; }
    for (let j=0; j<60; j++) {
      const mid = (lo+hi)/2;
      if (residual(mid) > 0) hi=mid; else lo=mid;
    }
    const A=(lo+hi)/2;
    const f=hyper ? 2*Math.atan(Math.sqrt((e+1)/(e-1))*Math.tanh(A/2))
      : Math.atan2(Math.sqrt((1-e)*(1+e))*Math.sin(A),Math.cos(A)-e);
    return {...state(o,f),aux:A,mean:M,symbol:hyper?"F":"E"};
  }

  function flight(o, f1, f2, revs = 0) {
    const start = conicClock(o,f1), end = conicClock(o,f2);
    const delta = end.mean-start.mean;
    if (!o.period && (revs || delta < -1e-12)) throw Error("Open trajectories require a later anomaly and zero extra revolutions.");
    const phase = Math.abs(delta) < 1e-12 ? 0 : o.period ? wrap(delta) : delta;
    return {start,end,time:(phase + revs*TAU)*start.scale,arrival:state(o,f2)};
  }

  function gibbs(r1,r2,r3) {
    const a=norm(r1), b=norm(r2), c=norm(r3);
    const x=cross(r1,r2), y=cross(r2,r3), z=cross(r3,r1);
    if (Math.min(a,b,c)<RE || norm(y)<1 || Math.abs(dot(unit(r1),unit(y)))>0.002) {
      throw Error("Gibbs needs three distinct, nearly coplanar ECI positions outside Earth.");
    }
    const D=add(add(x,y),z), N=add(add(mul(y,a),mul(z,b)),mul(x,c));
    const S=add(add(mul(r1,b-c),mul(r2,c-a)),mul(r3,a-b));
    if (norm(D)<1 || norm(N)<1 || dot(unit(D),unit(N))<0.999) throw Error("The positions do not define a stable Gibbs solution.");
    return {r:r2,v:mul(add(mul(cross(D,r2),1/b),S),Math.sqrt(MU/(norm(N)*norm(D)))),D,N,S};
  }

  const circular = r => Math.sqrt(MU/r);
  const visViva = (r,a) => Math.sqrt(MU*(2/r-1/a));
  const combined = (v1,v2,d) => Math.hypot(v1-v2,2*Math.sqrt(v1*v2)*Math.sin(d/2));
  const halfPeriod = a => Math.PI*Math.sqrt(a**3/MU);
  const raanRate = o => -1.5*J2*o.rate*(RE/o.p)**2*Math.cos(o.i);
  const apsidalRate = o => 0.75*J2*o.rate*(RE/o.p)**2*(5*Math.cos(o.i)**2-1);
  function sso(h) {
    const r = RE+h, cos = -1.99106e-7/(1.5*J2*Math.sqrt(MU/r**3)*(RE/r)**2);
    if (Math.abs(cos)>1) throw Error("No circular sun-synchronous inclination exists at this altitude in the J₂ model.");
    return Math.acos(cos);
  }

  function transfer(h1,h2,i1,i2,intermediate = null) {
    if (Math.min(h1,h2)<120) throw Error("Transfer parking and target altitudes must be at least 120 km.");
    const r1=RE+h1, r2=RE+h2, d=Math.abs(i2-i1), a=(r1+r2)/2;
    if (intermediate === null) {
      const v1=visViva(r1,a), v2=visViva(r2,a);
      return [{name:"Departure",time:0,radius:r1,before:circular(r1),after:v1,turn:0,side:1},
        {name:"Circularize / change plane",time:halfPeriod(a),radius:r2,before:v2,after:circular(r2),turn:d,side:-1}];
    }
    const rb=RE+intermediate, A=(r1+rb)/2, B=(r2+rb)/2;
    if (!(rb>Math.max(r1,r2))) throw Error("Intermediate apogee must exceed both circular altitudes.");
    return [{name:"Departure",time:0,radius:r1,before:circular(r1),after:visViva(r1,A),turn:0,side:1},
      {name:"Change transfer / plane",time:halfPeriod(A),radius:rb,before:visViva(rb,A),after:visViva(rb,B),turn:d,side:-1},
      {name:"Circularize",time:halfPeriod(A)+halfPeriod(B),radius:r2,before:visViva(r2,B),after:circular(r2),turn:0,side:1}];
  }

  function fuel(m, dv, isp) {
    return -m*Math.expm1(-dv*1000/(isp*G0));
  }

  const densityTable = [[150,2.070e-9,22.523],[200,2.789e-10,37.105],[250,7.248e-11,45.546],
    [300,2.418e-11,53.628],[350,9.518e-12,53.298],[400,3.725e-12,58.515],[450,1.585e-12,60.828],
    [500,6.967e-13,63.822],[600,1.454e-13,71.835],[700,3.614e-14,88.667],[800,1.170e-14,124.64],
    [900,5.245e-15,181.05],[1000,3.019e-15,268]];
  function density(alt) {
    let j=densityTable.length-1;
    while (j>0 && densityTable[j][0]>alt) j--;
    const [h,rho,H]=densityTable[j];
    return rho*Math.exp(-(alt-h)/H);
  }
  function solar(d) {
    const g=(357.529+0.98560028*d)*RAD;
    const L=(280.459+0.98564736*d)*RAD + RAD*(1.915*Math.sin(g)+0.020*Math.sin(2*g));
    const r=AU*(1.00014-0.01671*Math.cos(g)-0.00014*Math.cos(2*g));
    return rotX([r*Math.cos(L),r*Math.sin(L),0],23.4393*RAD);
  }
  function lunar(d) {
    const N=(125.045-0.05295381*d)*RAD, w=(318.15+0.16435732*d)*RAD, M=(115.3654+13.06499295*d)*RAD;
    const e=0.0549;
    let E=M;
    for (let j=0;j<4;j++) E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));
    const r=mul([Math.cos(E)-e,Math.sqrt(1-e*e)*Math.sin(E),0],384400);
    return rotX(rotZ(rotX(rotZ(r,w),5.145*RAD),N),23.4393*RAD);
  }
  function makeEphemeris(epoch, seconds, flags) {
    const solarOn=flags.sun || flags.srp, lunarOn=flags.moon;
    const day=(epoch-J2000)/86400000, step=3600;
    // Include the preceding sample and two samples past the last lookup.
    const sample=fn=>Array.from({length:Math.ceil(seconds/step)+4},(_,i)=>fn(day+(i-1)*step/DAY));
    const suns=solarOn?sample(solar):null, moons=lunarOn?sample(lunar):null;
    return t => {
      const j=Math.floor(t/step), f=t/step-j;
      const interpolate = rows => rows && rows[j+1].map((b,k)=>{
        const a=rows[j][k], c=rows[j+2][k], d=rows[j+3][k];
        return b + 0.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)));
      });
      return {sun:interpolate(suns),moon:interpolate(moons)};
    };
  }
  const grav = (r, mu) => mul(r,mu/norm(r)**3);
  function forces(r,v,bodies,opts) {
    const R=norm(r), q=(r[2]/R)**2, base=grav(r,-MU);
    const zero=[0,0,0], {j2,drag,sun,moon,srp}=opts.flags;
    const c=1.5*J2*MU*RE*RE/R**5;
    const obl=j2?mul([(5*q-1)*r[0],(5*q-1)*r[1],(5*q-3)*r[2]],c):zero;
    const rel=sub(v,[-W*r[1],W*r[0],0]);
    const air=drag?mul(rel,-500*opts.cd*opts.area/opts.mass*density(R-RE)*norm(rel)):zero;
    const third=(b,m)=>sub(grav(sub(b,r),m),grav(b,m));
    const sol=sun?third(bodies.sun,1.32712440018e11):zero;
    const lun=moon?third(bodies.moon,4902.800066):zero;
    let light=zero;
    if (srp) {
      const toSun=sub(bodies.sun,r), u=unit(toSun), projection=dot(r,u);
      const eclipsed=projection<0 && norm(sub(r,mul(u,projection)))<RE;
      if (!eclipsed) light=mul(u,-4.56e-9*opts.cr*opts.area/opts.mass*(AU/norm(toSun))**2);
    }
    return {base,j2:obl,drag:air,sun:sol,moon:lun,srp:light,total:[base,obl,air,sol,lun,light].reduce(add)};
  }

  // Dormand–Prince 5(4), with a local error estimate and periapsis-aware step cap.
  const weights = [[],[1/5],[3/40,9/40],[44/45,-56/15,32/9],
    [19372/6561,-25360/2187,64448/6561,-212/729],
    [9017/3168,-355/33,46732/5247,49/176,-5103/18656],
    [35/384,0,500/1113,125/192,-2187/6784,11/84]];
  const times = [0,1/5,3/10,4/5,8/9,1,1];
  const low = [5179/57600,0,7571/16695,393/640,-92097/339200,187/2100,1/40];
  const pause = () => new Promise(resolve => setTimeout(resolve,0));
  // Keep animation samples separate from the much sparser chart/CSV history.
  function playbackBuffer() {
    const blocks=[], size=8192;
    let length=0;
    const block=i=>blocks[Math.floor(i/size)];
    const offset=i=>7*(i%size);
    function push(t,y) {
      const i=length++;
      if (i%size===0) blocks.push(new Float64Array(7*size));
      const data=block(i), k=offset(i);
      data[k]=t; data.set(y,k+1);
    }
    function at(t) {
      let a=0,b=length-1;
      while (b-a>1) {
        const mid=(a+b)>>1;
        if (block(mid)[offset(mid)]<=t) a=mid; else b=mid;
      }
      const A=block(a), B=block(b), x=offset(a), y=offset(b);
      const h=B[y]-A[x], s=h?Math.max(0,Math.min(1,(t-A[x])/h)):0;
      const r=[],v=[];
      for (let j=1;j<=3;j++) {
        const p=A[x+j],q=B[y+j],u=A[x+j+3],w=B[y+j+3];
        r.push(p+(q-p)*s*s*(3-2*s)+s*(1-s)*h*((1-s)*u-s*w));
        v.push(h?6*s*(1-s)*(q-p)/h+(1-s)*(1-3*s)*u+s*(3*s-2)*w:u);
      }
      return {r,v};
    }
    return {push,at};
  }
  async function propagate(initial, duration, opts, onProgress = () => {}, cancelled = () => false) {
    const o=elements(initial), analytic=!Object.values(opts.flags).some(Boolean) && o.rp>=RE+100;
    const ephem=analytic?null:makeEphemeris(opts.epoch,duration,opts.flags);
    const interval=Math.max(1,duration/1600);
    const rows=[{...initial,t:0}], track=[rows[0]];
    const trackEnd=Math.min(duration,o.period?2*o.period:DAY);
    const trackStep=trackEnd/480;
    let y=[...initial.r,...initial.v], t=0, dt=60, steps=0, reentry=false;
    const playback=opts.playback&&!analytic?playbackBuffer():null;
    playback?.push(t,y);
    function derivative(t,s) {
      const r=s.slice(0,3), v=s.slice(3);
      return [...v,...forces(r,v,ephem(t),opts).total];
    }
    async function reach(target) {
      if (analytic) {
        t=target;
        return {...advance(o,t),t};
      }
      while (t<target-1e-8) {
        if (cancelled()) throw Error("Propagation cancelled.");
        if (++steps%2000===0) {onProgress(t/duration); await pause();}
        const radius=norm(y.slice(0,3));
        const h=Math.min(dt,target-t,900,0.085*Math.sqrt(radius**3/MU));
        const k=[];
        let next=y;
        for (let stage=0;stage<7;stage++) {
          next=y.map((value,l)=>value+h*weights[stage].reduce((s,w,j)=>s+w*k[j][l],0));
          k.push(derivative(t+h*times[stage],next));
        }
        const error=Math.max(...next.map((value,l)=>{
          const estimate=y[l]+h*low.reduce((sum,w,j)=>sum+w*k[j][l],0);
          return Math.abs(value-estimate)/((l<3?1e-7:1e-10)+2e-10*Math.max(Math.abs(value),Math.abs(y[l])));
        }));
        if (!Number.isFinite(error) || (error>1 && h<0.001)) throw Error("The integrator could not resolve this trajectory.");
        dt=h*Math.max(0.2,Math.min(4,0.9*Math.max(error,1e-8)**(-0.2)));
        if (error>1) continue;
        if (norm(next.slice(0,3))<=RE+100) {
          let lo=0,hi=1;
          for (let i=0;i<28;i++) {
            const m=(lo+hi)/2;
            const pos=y.slice(0,3).map((x,j)=>x+m*(next[j]-x));
            if (norm(pos)>RE+100) lo=m; else hi=m;
          }
          const f=(lo+hi)/2;
          y=y.map((x,j)=>x+f*(next[j]-x)); t+=h*f;
          playback?.push(t,y);
          reentry=true;
          break;
        }
        y=next; t+=h;
        playback?.push(t,y);
      }
      return {t,r:y.slice(0,3),v:y.slice(3)};
    }
    let j=1,k=1;
    while (t<duration-1e-8 && !reentry) {
      if (cancelled()) throw Error("Propagation cancelled.");
      const trackTarget=k<=480?trackStep*k:Infinity;
      const target=Math.min(duration,interval*j,trackTarget);
      const row=await reach(target);
      if (target===trackTarget) { track.push(row); k++; }
      if (target===interval*j || target===duration || reentry) { rows.push(row); j++; }
    }
    onProgress(1);
    return {rows,track,steps,reentry,at:playback?.at};
  }

  function sidereal(epoch,sec) {
    const d=(epoch-J2000)/86400000+sec/DAY;
    return wrap((280.46061837+360.98564736629*d)*RAD);
  }
  function ground(r, epoch, sec) {
    return [signed(Math.atan2(r[1],r[0])-sidereal(epoch,sec))/RAD,
      Math.asin(clamp(r[2]/norm(r)))/RAD];
  }
  function groundParameters({r,v},epoch,t) {
    const gmst=sidereal(epoch,t), [lon,lat]=ground(r,epoch,t);
    const R=norm(r), ecef=rotZ(r,-gmst), horizontal=Math.hypot(r[0],r[1]);
    const relative=sub(v,[-W*r[1],W*r[0],0]);
    const east=horizontal>0?[-r[1]/horizontal,r[0]/horizontal,0]:[0,1,0];
    const north=cross(unit(r),east);
    const ve=dot(relative,east)*RE/R, vn=dot(relative,north)*RE/R;
    const speed=Math.hypot(ve,vn), polar=horizontal/R<1e-10;
    const heading=polar||speed<1e-6?null:wrap(Math.atan2(ve,vn))/RAD;
    const sun=solar((epoch-J2000)/86400000+t/DAY);
    return {gmst:gmst/RAD,lat,lon,polar,ecef,speed,heading,vn,
      jd:2451545+(epoch-J2000)/86400000+t/DAY,
      horizon:Math.acos(clamp(RE/R)),sun:ground(sun,epoch,t)};
  }
  const api={MU,RE,J2,W,G0,TAU,RAD,DAY,add,sub,mul,dot,cross,norm,unit,wrap,signed,rotX,rotZ,
    fromApsides,state,elements,conicClock,advance,flight,gibbs,circular,visViva,combined,transfer,
    fuel,sso,raanRate,apsidalRate,density,makeEphemeris,forces,propagate,sidereal,ground,groundParameters};
  if (typeof module !== "undefined") module.exports=api; else root.Orbit=api;
})(globalThis);
