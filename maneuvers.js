"use strict";

function phasingPlan(lead,turns) {
  if (orbit.e>1e-7) throw Error("Choose a circular initial orbit for this co-orbital rendezvous.");
  const T=orbit.period*(1-lead/(TAU*turns));
  const axis=Math.cbrt(MU*(T/TAU)**2);
  const radius=norm(initial.r), opposite=2*axis-radius;
  if (opposite<RE+120) throw Error("The phasing orbit dips below 120 km. Increase the number of revolutions or reduce the lead angle.");
  const speed=K.visViva(radius,axis), arrival=T*turns;
  const phased=K.elements({r:initial.r,v:mul(unit(initial.v),speed)});
  const targetOrbit={...orbit,f:orbit.f+lead};
  const rows=[
    {time:0,name:"Enter phasing orbit",before:norm(initial.v),after:speed,turn:0,pos:initial.r},
    {time:arrival,name:"Match target speed",before:speed,after:norm(initial.v),turn:0,pos:initial.r}
  ];
  const legs=Array.from({length:turns},(_,j)=>({start:j*T,end:(j+1)*T,orbit:phased}));
  return {rows,legs,targetOrbit,extra:table([
    ["Target lead","Positive is ahead along the orbit",deg(lead)],
    ["Phasing period","T₀(1 − Δθ / 2πk)",fmt(T,5)+" s"],
    ["Phasing semi-major axis","[μ(T/2π)²]⅓",fmt(axis,4)+" km"],
    ["Rendezvous time","kT",duration(arrival)],
    ["Arrival separation","|r target − r chaser|",fmt(norm(K.sub(K.advance(targetOrbit,arrival).r,initial.r)),6)+" km"]
  ])};
}

function escapePlan(excess) {
  const radius=norm(initial.r);
  const speed=Math.sqrt(2*MU/radius+excess**2);
  const normal=unit(cross(initial.r,initial.v));
  const final={r:initial.r,v:mul(cross(normal,unit(initial.r)),speed)};
  const dv=norm(K.sub(final.v,initial.v));
  return {final,rows:[{pos:initial.r,time:0,name:"Tangential escape",turn:0,before:norm(initial.v),after:speed,dv}],
    extra:table([["Escape speed","√(2μ/r)",fmt(Math.sqrt(2*MU/radius),6)+" km/s"],
      ["Departure speed","√(2μ/r + v∞²)",fmt(speed,6)+" km/s"],
      ["Characteristic energy C₃","v∞²",fmt(excess**2,6)+" km²/s²"]])};
}

function transferComparison(h1,h2,i1,i2,mass,isp) {
  const high=Math.max(h1,h2);
  const selected=$("intermediate").valueAsNumber;
  const apogee=Number.isFinite(selected)&&selected>high?selected:2*high;
  const methods=[["Hohmann + arrival plane change",null],["Bi-elliptic · "+fmt(apogee)+" km apex",apogee]];
  const results=methods.map(([name,apex])=>{
    const burns=K.transfer(h1,h2,i1,i2,apex);
    const dv=burns.reduce((sum,b)=>sum+K.combined(b.before,b.after,b.turn),0);
    return {name,dv,time:burns.at(-1).time,fuel:K.fuel(mass,dv,isp)};
  }).sort((a,b)=>a.dv-b.dv);
  return "<h3>Transfer efficiency</h3>"+table(results.map(row=>
    [row.name,fmt(row.dv*1000,3),duration(row.time),fmt(row.fuel,4)]),
    ["Ranked by Δv","Δv (m/s)","Flight time","Propellant (kg)"]);
}

function elementChange(start,end) {
  const a=K.elements(start), b=K.elements(end);
  return "<h3>Before and after</h3>"+table([
    ["Conic",a.type,b.type],["Semi-major axis (km)",fmt(a.a),fmt(b.a)],
    ["Eccentricity",fmt(a.e,7),fmt(b.e,7)],["Inclination",deg(a.i),deg(b.i)],
    ["RAAN",a.hasNode?deg(a.O):"—",b.hasNode?deg(b.O):"—"],
    ["Argument of perigee",a.hasPeri?deg(a.w):"—",b.hasPeri?deg(b.w):"—"],
    ["True anomaly or argument of latitude",deg(a.f),deg(b.f)],
    ["Perigee altitude (km)",fmt(a.rp-RE),fmt(b.rp-RE)],
    ["Apogee altitude (km)",a.ra?fmt(a.ra-RE):"Open",b.ra?fmt(b.ra-RE):"Open"]
  ],["Element","Departure","Arrival"]);
}
