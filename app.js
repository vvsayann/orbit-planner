"use strict";
const $ = id => document.getElementById(id);
const K = Orbit;
const {RAD,RE,MU,TAU,DAY,norm,mul,add,cross,unit} = K;
const fmt = (x, digits=3) => x == null || !Number.isFinite(x) ? "—" :
  (Math.abs(x)<0.5*10**(-digits)?0:x).toLocaleString("en-US",{maximumFractionDigits:digits});
const vec = (v,d=5) => "["+v.map(x=>fmt(x,d)).join(", ")+"]";
const deg = (x,d=3) => fmt(x/RAD,d)+"°";
const n = id => {
  const value = $(id).valueAsNumber;
  if (!Number.isFinite(value)) throw Error("Enter a number for "+$(id).labels[0].textContent.trim()+".");
  if (!$(id).validity.valid) throw Error("Check the allowed range for "+$(id).labels[0].textContent.trim()+".");
  return value;
};
const vector = id => {
  const parts=$(id).value.trim().split(/[,\s]+/);
  if (parts.length!==3 || parts.some(x=>!x || !Number.isFinite(Number(x)))) throw Error("Enter three finite components for each position or velocity.");
  return parts.map(Number);
};
const put = (id,value) => { $(id).value=value; };
const duration = t => t>=DAY ? fmt(t/DAY,3)+" d" : t>=3600 ? fmt(t/3600,3)+" h" : t>=60 ? fmt(t/60,3)+" min" : fmt(t,2)+" s";
const presets={iss:[400,400,51.6],leo:[300,300,28.5],sso:[700,700,K.sso(700)/RAD],
  polar:[800,800,90],geo:[35786,35786,0],molniya:[538,39906,63.4,270],proba:[600,60530,59]};
const references=[
  {name:"International Space Station",type:"Low Earth orbit",hp:400,ha:400,i:51.6,source:"NASA",
    url:"https://science.nasa.gov/earth/earth-observatory/human-spaceflight-factsheet/"},
  {name:"Hubble Space Telescope",type:"Low Earth orbit",hp:483,ha:483,i:28.5,source:"NASA",
    url:"https://science.nasa.gov/mission/hubble/overview/about-hubble/"},
  {name:"Landsat 8",type:"Sun-synchronous orbit",hp:705,ha:705,i:98.2,source:"USGS",
    url:"https://www.usgs.gov/landsat-missions/landsat-8"},
  {name:"GPS III SV09",type:"Nominal GPS constellation orbit",hp:20200,ha:20200,i:55,source:"NASA ILRS",
    url:"https://ilrs.gsfc.nasa.gov/missions/satellite_missions/current_missions/gps3_general.html"},
  {name:"GOES-19",type:"Geostationary orbit",hp:35786,ha:35786,i:0,source:"NOAA",
    url:"https://www.nesdis.noaa.gov/news/noaas-goes-u-reaches-geostationary-orbit-now-designated-goes-19"},
  {name:"Proba-3",type:"Highly elliptical orbit",hp:600,ha:60530,i:59,source:"ESA",
    url:"https://www.esa.int/Enabling_Support/Space_Engineering_Technology/Proba_Missions/About_Proba-3",
    inclinationUrl:"https://navigation-office.esa.int/attachments/32834458/1/2019-01-04_Breckenridge_CO_USA_-_Proba_3_Precise_Orbit_Determination_based_on_GNSS_Observations_Final.pdf"}
];

const view = new OrbitView($("orbit-canvas"),$("legend"),$("elapsed"),$("scrub"));
let initial, orbit, epoch, refConic, determination, history, running, burn;

function table(rows, headings=["Quantity","Calculation","Result"]) {
  return '<div class="table-scroll"><table><thead><tr>'+headings.map(h=>"<th scope=\"col\">"+h+"</th>").join("")+
    "</tr></thead><tbody>"+rows.map(row=>"<tr>"+row.map((s,i)=>i===0?"<th scope=\"row\">"+s+"</th>":
      '<td class="'+(i===row.length-1?"value":"equation")+'">'+s+"</td>").join("")+"</tr>").join("")+"</tbody></table></div>";
}
function fail(id,error) {
  const p=document.createElement("p");
  p.className="error";
  p.textContent=error.message;
  $(id).replaceChildren(p);
}
function bindForm(id,fn,errorId) {
  $(id).addEventListener("submit",event=>{
    event.preventDefault();
    try {fn();} catch (e) {fail(errorId,e);}
  });
}
function showInputMode() {
  for (const id of ["apsides","eci","gibbs"]) {
    $(id).hidden=$("input-mode").value!==id;
    for (const input of $(id).querySelectorAll("input,select")) input.disabled=$(id).hidden;
  }
}
function applyPreset(key) {
  if (!presets[key]) return;
  const [hp,ha,i,w=0]=presets[key];
  put("hp",hp); put("ha",ha); put("inclination",Number(i.toFixed(8))); put("peri",w);
  syncShape("ha");
}
function syncShape(changed) {
  const hp=$("hp").valueAsNumber, ha=$("ha").valueAsNumber;
  const e=$("eccentricity").valueAsNumber, a=$("semi-major").valueAsNumber;
  const setShape=(id,value)=>put(id,Number.isFinite(value)?Number(value.toFixed(10)):"");
  const validE=e>=0 && e<1;
  if (changed==="semi-major" && validE) {
    setShape("hp",a*(1-e)-RE);
    setShape("ha",a*(1+e)-RE);
  } else if (changed==="eccentricity" || (changed==="hp" && validE)) {
    if (!validE) return;
    const axis=(RE+hp)/(1-e);
    setShape("ha",e===0?hp:hp+2*axis*e);
    setShape("semi-major",axis);
  } else {
    setShape("eccentricity",(ha-hp)/(ha+hp+2*RE));
    setShape("semi-major",RE+(ha+hp)/2);
  }
}
function referenceMatch(o) {
  $("overlay").disabled=!o.period;
  if (!o.period) {
    $("reference-ranking-body").innerHTML='<p class="hint">All entries in this catalog are bound satellite orbits.</p>';
    $("reference").innerHTML='<p class="hint">The catalog contains bound satellite orbits. The initial trajectory is '+o.type.toLowerCase()+'.</p>';
    return null;
  }
  const ranked=references.map(ref=>{
    const q=K.fromApsides(ref.hp,ref.ha,ref.i*RAD,o.O,o.w);
    const score=Math.hypot(Math.log(o.rp/(ref.hp+RE)),Math.log(o.ra/(ref.ha+RE)),(o.i-q.i)/(45*RAD));
    return {...ref,q,score};
  }).sort((a,b)=>a.score-b.score);
  const best=ranked[0];
  $("reference-ranking-body").innerHTML='<p class="hint">Differences are your orbit minus each nominal reference.</p>'+
    '<ol class="ranked-list">'+ranked.slice(0,3).map(ref=>
      '<li><a href="'+ref.url+'" target="_blank" rel="noopener noreferrer">'+ref.name+'</a>'+
      '<span>Δ perigee '+fmt(o.rp-RE-ref.hp,1)+' km</span>'+
      '<span>Δ apogee '+fmt(o.ra-RE-ref.ha,1)+' km</span>'+
      '<span>Δ inclination '+fmt(o.i/RAD-ref.i,2)+'°'+(ref.score>0.45?' · Distant match':'')+'</span></li>'
    ).join("")+"</ol>";
  $("reference").innerHTML='<div class="match"><h3>'+best.name+'</h3><p>'+best.type+'</p></div>'+
    '<dl><div><dt>Perigee</dt><dd>'+fmt(best.hp)+' km</dd></div><div><dt>Apogee</dt><dd>'+fmt(best.ha)+
    ' km</dd></div><div><dt>Inclination</dt><dd>'+fmt(best.i)+'°</dd></div></dl>'+
    '<p class="hint">Your orbit minus reference<br>Δhₚ '+fmt(o.rp-RE-best.hp,1)+' km · Δhₐ '+fmt(o.ra-RE-best.ha,1)+
    ' km · Δi '+fmt(o.i/RAD-best.i,2)+'°</p>'+
    '<p class="hint">'+(best.score>0.45?"Distant match. ":"")+
    'Closest nominal entry by perigee, apogee, and inclination. The overlay aligns the node and apsidal orientation of the two shapes.</p>'+
    '<a href="'+best.url+'" target="_blank" rel="noopener noreferrer">'+best.source+' orbit data ↗</a>'+
    (best.inclinationUrl?' · <a href="'+best.inclinationUrl+'" target="_blank" rel="noopener noreferrer">Inclination ↗</a>':"");
  return best.q;
}
function renderOrbit() {
  const o=orbit, r=norm(initial.r), v=norm(initial.v), c=K.conicClock(o,o.f);
  const cards=[["Perigee altitude",fmt(o.rp-RE,1)+" km"],["Apogee altitude",o.ra?fmt(o.ra-RE,1)+" km":"Open"],
    ["Inclination",deg(o.i,2)],["Orbital period",o.period?duration(o.period):"Open"]];
  $("metrics").innerHTML=cards.map(([name,value])=>'<div class="metric"><span>'+name+'</span><strong>'+value+'</strong></div>').join("");
  $("two-results").innerHTML='<div class="modules"><div><h3>State and invariants</h3>'+table([
    ["Position r","Perifocal → ECI via R₃(Ω) R₁(i) R₃(ω)",vec(initial.r)+" km"],
    ["Velocity v","Rotate √(μ/p) [−sin ν, e + cos ν, 0]",vec(initial.v)+" km/s"],
    ["Radius / speed","|r| and |v|",fmt(r)+" km / "+fmt(v,6)+" km/s"],
    ["Radial / transverse speed","vᵣ = r·v/|r|, vₜ = |h|/|r|",fmt(o.radial,6)+" / "+fmt(o.transverse,6)+" km/s"],
    ["Flight path angle","γ = atan2(vᵣ, vₜ)",deg(o.gamma)],
    ["Gravity a","−μr / |r|³",vec(mul(initial.r,-MU/r**3),8)+" km/s²"],
    ["Specific angular momentum","h = r × v",vec(o.h)+" km²/s"],
    ["Node vector","n = k̂ × h",vec(o.n)+" km²/s"],
    ["Eccentricity vector","e⃗ = (v × h)/μ − r/|r|",vec(o.ev,8)],
    ["Specific orbital energy","ε = "+fmt(v,6)+"²/2 − "+fmt(MU,4)+"/"+fmt(r,4),fmt(o.energy,8)+" km²/s²"],
    ["Circular / escape speed","√(μ/r) and √(2μ/r)",fmt(K.circular(r),5)+" / "+fmt(Math.SQRT2*K.circular(r),5)+" km/s"],
    ["Vis-viva speed","√[μ(2/r − 1/a)]",fmt(Math.sqrt(MU*(2/r-1/o.a)),6)+" km/s"]
  ])+"</div><div><h3>Orbital elements</h3>"+table([
    ["Conic type","Compare e with 1",o.type],
    ["Semi-major axis a","−μ/(2ε)",fmt(o.a)+" km"],["Semi-latus rectum p","|h|²/μ",fmt(o.p)+" km"],
    ["Eccentricity e","|e⃗|",fmt(o.e,8)],["Inclination i","atan2(|n|, h_z)",deg(o.i)],
    ["RAAN Ω","Angle from +X to n",o.hasNode?deg(o.O):"Undefined · 0° convention"],
    ["Argument of perigee ω","Angle from node (or +X) to e⃗",o.hasPeri?deg(o.w):"Undefined · 0° convention"],
    ["True anomaly ν",o.hasPeri?"Oriented angle from e⃗ to r":o.hasNode?"Argument of latitude from node":"Longitude from +X along motion",deg(o.period?o.f:K.signed(o.f))],
    ["Anomaly "+c.symbol,"Convert from ν",c.symbol==="D"?fmt(c.aux,7):deg(c.aux,6)],
    ["Mean anomaly / Barker term",c.symbol==="E"?"E − e sin E":c.symbol==="F"?"e sinh F − F":"D + D³/3",fmt(c.mean,7)],
    ["Perigee / apogee radii","p/(1 + e) and p/(1 − e)",fmt(o.rp)+" / "+fmt(o.ra)+" km"],
    ["Mean motion","√(μ/|a|³)",fmt(o.rate,9)+" rad/s"],
    ["Period","2π/n for closed trajectories",o.period?fmt(o.period,2)+" s · "+duration(o.period):"—"]
  ])+"</div></div>"+(determination?'<h3>Gibbs reconstruction</h3>'+table([
    ["D","r₁×r₂ + r₂×r₃ + r₃×r₁",vec(determination.D)],["N","Weighted sum of cross products",vec(determination.N)],
    ["S","r₁(r₂ − r₃) + r₂(r₃ − r₁) + r₃(r₁ − r₂), scalar radii as weights",vec(determination.S)],
    ["Middle velocity","√(μ/(|N| |D|)) [(D × r₂)/|r₂| + S]",vec(determination.v,8)+" km/s"]]):"");
}
function design() {
  const mode=$("input-mode").value;
  let next, gibbs;
  if (mode==="apsides") {
    next=K.state(K.fromApsides(n("hp"),n("ha"),n("inclination")*RAD,n("node")*RAD,n("peri")*RAD,n("anomaly")*RAD));
  } else if (mode==="eci") {
    next={r:vector("position"),v:vector("velocity")};
  } else {
    gibbs=K.gibbs(vector("r1"),vector("r2"),vector("r3"));
    next={r:gibbs.r,v:gibbs.v};
  }
  const nextOrbit=K.elements(next), nextEpoch=Date.parse($("epoch").value+"Z");
  if (norm(next.r)<RE+100) throw Error("Initial ECI altitude must be at least 100 km.");
  if (!Number.isFinite(nextEpoch)) throw Error("Enter a valid UTC epoch.");
  if (running) running.cancelled=true;
  initial=next; orbit=nextOrbit; epoch=nextEpoch; determination=gibbs;
  refConic=referenceMatch(orbit);
  history=null; burn=null;
  workedSections.clear();
  updateComparison();
  $("history").hidden=true; $("export").disabled=true; $("prop-status").textContent="";
  $("burn-results").replaceChildren();
  renderOrbit();
  workedOrbit();
  view.setOrbit(initial,orbit,refConic,epoch,$("overlay").checked);
  if (orbit.rp < RE+100) $("prop-status").textContent="The osculating conic crosses 100 km. Propagation stops at that altitude.";
  put("from-alt",Math.max(120,Number((orbit.rp-RE).toFixed(3)))); put("from-inc",Number((orbit.i/RAD).toFixed(6)));
  put("nu-start",Number(((orbit.period?orbit.f:K.signed(orbit.f))/RAD).toFixed(6)));
  if (!orbit.period) put("nu-end",Number((K.signed(orbit.f)/RAD+1).toFixed(6)));
  refreshForceRows();
  for (const [form,result] of [[anomalyResults,"anomaly-results"],[advanceResults,"advance-results"],[rocketResults,"rocket-results"]]) {
    try {form();} catch (e) {fail(result,e);}
  }
  document.dispatchEvent(new Event("orbit-applied"));
}

const clockEquation = {E:"E − e sin E",F:"e sinh F − F",D:"D + D³/3"};
function anomalyResults() {
  const start=n("nu-start"), end=n("nu-end"), revs=n("revs");
  if (!orbit.period && (Math.abs(start)>180 || Math.abs(end)>180)) throw Error("Enter signed true anomalies between −180° and 180° for this open trajectory.");
  const f=K.flight(orbit,start*RAD,end*RAD,revs), c=f.start, d=f.end;
  $("anomaly-results").innerHTML=table([
    ["Start → end "+c.symbol,"True anomaly conversion",c.symbol==="D"?fmt(c.aux,7)+" → "+fmt(d.aux,7):deg(c.aux,6)+" → "+deg(d.aux,6)],
    ["Start → end Kepler term",clockEquation[c.symbol],fmt(c.mean,8)+" → "+fmt(d.mean,8)],
    ["Time of flight",orbit.period?"([M₂ − M₁] mod 2π + 2πk)/n":"(end term − start term) × time scale",fmt(f.time,6)+" s · "+duration(f.time)],
    ["Arrival position","Perifocal position rotated to ECI",vec(f.arrival.r)+" km"],
    ["Arrival velocity","Perifocal velocity rotated to ECI",vec(f.arrival.v)+" km/s"]
  ]);
  const delta=f.time/c.scale;
  workedSection("tof","Time of flight",[
    ["Time between anomalies",orbit.period?"([M₂ − M₁] mod 2π + 2πk)/n":"(end term − start term) × time scale",
      fmt(delta,9)+" × "+fmt(c.scale,8)+" s",fmt(f.time,7)+" s"],
      ["Start → end Kepler term",clockEquation[c.symbol],c.symbol+"₁ = "+fmt(c.aux,8)+", "+c.symbol+"₂ = "+fmt(d.aux,8)+(c.symbol==="D"?"":" rad"),
      fmt(c.mean,8)+" → "+fmt(d.mean,8)]
  ],"ν₁ = "+fmt(start)+"° · ν₂ = "+fmt(end)+"° · Extra revolutions = "+revs+" · e = "+fmt(orbit.e,8));
}
function advanceResults() {
  const t=n("advance-seconds"), next=K.advance(orbit,t), o=K.elements(next), clock=K.conicClock(o,o.f);
  $("advance-results").innerHTML=table([
    ["Advanced Kepler term",orbit.period?"M₀ + nΔt, wrapped":"Start term + Δt / time scale",fmt(next.mean??clock.mean,8)],
    ["Solved anomaly "+clock.symbol,clockEquation[clock.symbol]+" = advanced term",clock.symbol==="D"?fmt(next.aux??clock.aux,7):deg(next.aux??clock.aux,6)],
    ["True anomaly ν","Convert solved anomaly to ν",deg(o.period?o.f:K.signed(o.f),6)],
    ["Position r","Rotate to ECI",vec(next.r)+" km"],
    ["Velocity v","Rotate to ECI",vec(next.v)+" km/s"],
    ["Altitude","|r| − Rₑ",fmt(norm(next.r)-RE)+" km"]
  ])+(orbit.rp<RE+100?'<p class="hint">This is the mathematical two-body conic. Use propagation to stop at 100 km.</p>':"");
  const start=K.conicClock(orbit,orbit.f), mean=next.mean??clock.mean, aux=next.aux??clock.aux;
  workedSection("advance","State after an interval",[
    ["Advanced Kepler term",orbit.period?"wrap(M₀ + nΔt)":"Start term + Δt / time scale",
      (orbit.period?"wrap(":"")+fmt(start.mean,8)+" + "+fmt(t,6)+" / "+fmt(start.scale,8)+(orbit.period?")":""),fmt(mean,8)],
    ["Solved anomaly "+clock.symbol,clockEquation[clock.symbol]+" = advanced term",
      "Solve for "+clock.symbol+" with term "+fmt(mean,8)+" and e = "+fmt(orbit.e,8)+" → "+clock.symbol,
      fmt(aux,8)+(clock.symbol==="D"?"":" rad")],
    ["Arrival altitude","|r| − Rₑ",fmt(norm(next.r),7)+" − "+fmt(RE,3),fmt(norm(next.r)-RE,7)+" km",
      "Arrival position "+vec(next.r,6)+" km · Velocity "+vec(next.v,6)+" km/s"]
  ],"Δt = "+fmt(t,6)+" s · ν₀ = "+deg(orbit.f,6)+" · Time scale = "+fmt(start.scale,8)+" s");
}

function rocketInputs() {
  const m=n("wet"), dry=n("dry"), I=n("isp"), flow=n("flow");
  if (dry>m) throw Error("Dry mass must be less than or equal to wet mass.");
  return {m,dry,I,flow};
}
function rocketResults() {
  const {m,dry,I,flow}=rocketInputs(), dv=n("rocket-dv"), ce=I*K.G0;
  const prop=K.fuel(m,dv/1000,I), maxdv=ce*Math.log(m/dry);
  $("rocket-results").innerHTML=table([
    ["Effective exhaust velocity","c = Iₛₚ g₀",fmt(ce,4)+" m/s"],
    ["Mass ratio required","m₀/mf = exp(Δv/c)",fmt(Math.exp(dv/ce),7)],
    ["Ideal available Δv","c ln("+fmt(m)+"/"+fmt(dry)+")",fmt(maxdv,4)+" m/s"],
    ["Propellant required","m₀[1 − exp(−Δv/c)]",fmt(prop,5)+" kg"],
    ["Propellant fraction","mₚ/m₀",fmt(100*prop/m,4)+"%"],
    ["Final mass","m₀ − mₚ",fmt(m-prop,5)+" kg"],
    ["Effective thrust","F = ṁc",fmt(flow*ce,4)+" N"],
    ["Initial acceleration","F/m₀",fmt(flow*ce/m,6)+" m/s²"],
    ["Initial thrust-to-weight","F / (m₀ g₀)",fmt(I*flow/m,6)],
    ["Ideal burn time","mₚ/ṁ",fmt(prop/flow,4)+" s"]
  ])+'<p class="hint">'+(dv>maxdv+1e-8?"Required Δv exceeds the available propellant.":"Required Δv is within the available propellant.")+"</p>";
  workedSection("rocket","Rocket performance",[
    ["Propellant for "+fmt(dv,3)+" m/s","m₀[1 − exp(−Δv/c)]",fmt(m)+" · [1 − exp(−"+fmt(dv,6)+" / "+fmt(ce,6)+")] kg",fmt(prop,6)+" kg"],
    ["Effective exhaust velocity","Iₛₚ g₀",fmt(I)+" s × "+fmt(K.G0,5)+" m/s²",fmt(ce,6)+" m/s"],
    ["Mass ratio required","exp(Δv/c)","exp("+fmt(dv,6)+" / "+fmt(ce,6)+")",fmt(Math.exp(dv/ce),7)],
    ["Propellant fraction","100 mₚ/m₀","100 × "+fmt(prop,6)+" / "+fmt(m),fmt(100*prop/m,5)+"%"],
    ["Final mass","m₀ − mₚ",fmt(m)+" − "+fmt(prop,6),fmt(m-prop,6)+" kg"],
    ["Effective thrust","ṁc",fmt(flow,6)+" × "+fmt(ce,6),fmt(flow*ce,6)+" N"],
    ["Initial acceleration","F/m₀",fmt(flow*ce,6)+" / "+fmt(m),fmt(flow*ce/m,6)+" m/s²"],
    ["Initial thrust-to-weight","F/(m₀g₀)",fmt(flow*ce,6)+" / ("+fmt(m)+" × "+fmt(K.G0,5)+")",fmt(flow*I/m,6)],
    ["Ideal available Δv","c ln(m₀/m dry)",fmt(ce,6)+" · ln("+fmt(m)+"/"+fmt(dry)+") m/s",fmt(maxdv,6)+" m/s"],
    ["Ideal burn time","m prop/ṁ",fmt(prop,6)+" kg / "+fmt(flow,6)+" kg/s",fmt(prop/flow,6)+" s"]
  ],"Wet mass "+fmt(m)+" kg · Dry mass "+fmt(dry)+" kg · Iₛₚ "+fmt(I)+" s · Flow "+fmt(flow,6)+" kg/s · Δv "+fmt(dv,5)+" m/s");
}

function burnMode() {
  const mode=$("burn-mode").value;
  const custom=["phase","escape","rtn"].includes(mode);
  $("transfer-fields").hidden=custom;
  $("phase-fields").hidden=mode!=="phase";
  $("escape-field").hidden=mode!=="escape";
  $("lead").disabled=$("turns").disabled=mode!=="phase";
  $("excess").disabled=mode!=="escape";
  $("rtn-fields").hidden=mode!=="rtn";
  $("intermediate-label").hidden=mode!=="bi";
  for (const id of ["from-alt","to-alt","from-inc"]) {
    $(id).closest("label").hidden=mode==="plane";
    $(id).disabled=mode==="plane"||custom;
  }
  $("to-inc").disabled=custom;
  $("intermediate").disabled=mode!=="bi";
  for (const id of ["dv-r","dv-t","dv-n"]) $(id).disabled=mode!=="rtn";
  $("burn-note").textContent=mode==="phase"?"The target shares your circular orbit. Positive lead places it ahead. Increase revolutions to reduce the required speed change.":
    mode==="escape"?"The impulse sets a transverse departure velocity at the current position. Use zero excess speed for parabolic escape.":
    mode==="rtn"?"Applied at the entered epoch. RTN uses the initial radial, transverse and normal axes.":
    mode==="plane"?"Tilts the active orbit at its next ascending node. An equatorial orbit uses +X as the node.":
    "Models circular parking and target orbits with a common line of nodes. Burn times are measured from departure on that line.";
}
function maneuver() {
  const mode=$("burn-mode").value, {m,dry,I}=rocketInputs(), marks=[], legs=[];
  let departure=initial;
  let rows, final, targetOrbit, extra="";
  if (mode==="phase") {
    const phasing=phasingPlan(n("lead")*RAD,n("turns"));
    ({rows,targetOrbit,extra}=phasing);
    legs.push(...phasing.legs);
    final=initial;
  } else if (mode==="escape") {
    ({rows,final,extra}=escapePlan(n("excess")));
  } else if (mode==="rtn" || mode==="plane") {
    let at=initial, t=0, next, turn=0, dv;
    if (mode==="plane") {
      const f=K.wrap(-orbit.w);
      t=K.flight(orbit,orbit.f,f).time;
      at=K.state(orbit,f);
      const requested=n("to-inc")*RAD, delta=requested-orbit.i;
      turn=Math.abs(delta);
      const R=unit(at.r);
      // The radial speed survives an inclination change at a shared node.
      const v=add(add(mul(at.v,Math.cos(delta)),mul(cross(R,at.v),Math.sin(delta))),
        mul(R,K.dot(R,at.v)*(1-Math.cos(delta))));
      next={r:at.r,v};
      dv=norm(K.sub(v,at.v));
    } else {
      const R=unit(at.r), N=unit(cross(at.r,at.v)), T=cross(N,R);
      const components=[n("dv-r"),n("dv-t"),n("dv-n")].map(x=>x/1000);
      const change=[R,T,N].map((axis,j)=>mul(axis,components[j])).reduce(add);
      next={r:at.r,v:add(at.v,change)};
      dv=norm(change);
    }
    const after=K.elements(next);
    final=next;
    rows=[{name:mode==="plane"?"Node plane change":"RTN impulse",time:t,radius:norm(at.r),before:norm(at.v),after:norm(next.v),turn,dv,pos:at.r}];
    extra=table([["Post-burn position","r⁺ = r⁻",vec(next.r)+" km"],["Post-burn velocity","v⁺ = v⁻ + Δv",vec(next.v)+" km/s"],
      ["Post-burn eccentricity","|e⃗⁺|",fmt(after.e,8)],["Post-burn inclination","atan2(|n⁺|, h_z⁺)",deg(after.i)],
      ["Post-burn perigee / apogee","p/(1 ± e) − Rₑ",fmt(after.rp-RE)+" / "+fmt(after.ra==null?null:after.ra-RE)+" km"]]);
    if (after.rp<RE+100) extra+='<p class="hint">Post-burn perigee is below the 100 km propagation cutoff.</p>';
  } else {
    const i1=n("from-inc")*RAD, i2=n("to-inc")*RAD;
    departure=K.state(K.fromApsides(n("from-alt"),n("from-alt"),i1,orbit.O));
    rows=K.transfer(n("from-alt"),n("to-alt"),i1,i2,mode==="bi"?n("intermediate"):null);
    for (const row of rows) row.pos=K.rotZ([row.radius*row.side,0,0],orbit.O);
    for (let j=1;j<rows.length;j++) {
      const a=rows[j-1], b=rows[j], low=Math.min(a.radius,b.radius)-RE, high=Math.max(a.radius,b.radius)-RE;
      const ascending=a.radius<=b.radius, omega=ascending?(a.side>0?0:Math.PI):(b.side>0?0:Math.PI);
      const q=K.fromApsides(low,high,j===1?i1:i2,orbit.O,omega);
      const start=K.state(q,ascending?0:Math.PI);
      legs.push({start:a.time,end:b.time,orbit:K.elements(start)});
    }
    const arrival=rows.at(-1);
    const target=K.fromApsides(arrival.radius-RE,arrival.radius-RE,i2,orbit.O,0,arrival.side>0?0:Math.PI);
    final=K.state(target);
    extra=table([["Speed at each apsis","v = √[μ(2/r − 1/aₜ)]","See before and after speeds"],
      ["Transfer leg duration","π√(aₜ³/μ), aₜ = (r₁ + r₂)/2",duration(rows.at(-1).time)],
      ["Combined burn","√(v₁² + v₂² − 2v₁v₂ cos Δi)","Plane change at highlighted node"]]);
    extra+=transferComparison(n("from-alt"),n("to-alt"),i1,i2,m,I);
  }
  let mass=m, total=0;
  const burnSteps=[];
  const data=rows.map((row,j)=>{
    const dv=row.dv??K.combined(row.before,row.after,row.turn), used=K.fuel(mass,dv,I);
    if (row.dv===undefined) {
      burnSteps.push(["Burn "+(j+1)+" Δv","√(v₁² + v₂² − 2 v₁v₂ cos Δi)",
        "√("+fmt(row.before,8)+"² + "+fmt(row.after,8)+"² − 2 × "+fmt(row.before,8)+" × "+
        fmt(row.after,8)+" × cos "+deg(row.turn,5)+") km/s",fmt(1000*dv,6)+" m/s"]);
    } else {
      const before=mode==="plane"?K.state(orbit,K.wrap(-orbit.w)).v:initial.v;
      burnSteps.push(["Burn "+(j+1)+" Δv","|v⁺ − v⁻|","|"+vec(final.v,7)+" − "+vec(before,7)+"| × 1000",fmt(dv*1000,6)+" m/s"]);
    }
    burnSteps.push(["Burn "+(j+1)+" propellant","m before · [1 − exp(−Δv/(Iₛₚ g₀))]",
      fmt(mass,5)+" · [1 − exp(−"+fmt(dv*1000,6)+" / ("+fmt(I,4)+" × "+fmt(K.G0,5)+"))] kg",fmt(used,6)+" kg"]);
    mass-=used; total+=dv;
    marks.push({r:row.pos,label:"B"+(j+1),time:row.time,dv:dv*1000,name:row.name});
    return [row.name,fmt(row.time,2),vec(row.pos,1),fmt(row.before,5)+" → "+fmt(row.after,5),deg(row.turn),fmt(dv*1000,3),fmt(used,4),fmt(mass,4)];
  });
  workedSection("burn","Impulsive maneuver",[
    ["Total Δv","Σ |Δvᵢ|",data.map(row=>row[5]).join(" + ")+" m/s",fmt(total*1000,6)+" m/s"],...burnSteps
  ],$("burn-mode").selectedOptions[0].textContent+" · Wet mass "+fmt(m)+" kg · Dry mass "+fmt(dry)+" kg · Iₛₚ "+fmt(I)+" s");
  $("burn-results").innerHTML=table(data,["Burn","Elapsed (s)","ECI position (km)","Speed (km/s)","Plane change","Δv (m/s)","Propellant (kg)","Mass after (kg)"])+
    '<p class="hint"><strong>Total Δv '+fmt(total*1000,3)+' m/s · Propellant '+fmt(m-mass,4)+' kg</strong> · '+
    (mass<dry-1e-8?"Exceeds usable propellant.":"Within usable propellant.")+" Each burn uses its mass before ignition in the rocket equation.</p>"+extra+
    elementChange(departure,final)+'<button type="button" id="load-arrival">Use post-burn orbit as initial state</button>';
  burn={marks,legs,departure,final,targetOrbit,time:rows.at(-1).time,mode,overBudget:mass<dry-1e-8,remaining:mass};
  view.setManeuver(burn);
}

function propagationOptions() {
  return {epoch,mass:n("mass"),area:n("area"),cr:n("cr"),cd:n("cd"),
    flags:Object.fromEntries(["j2","drag","sun","moon","srp"].map(id=>[id,$(id).checked]))};
}
function refreshForceRows() {
  try {
    const opt=propagationOptions(), bodies=K.makeEphemeris(epoch,1,opt.flags)(0);
    const f=K.forces(initial.r,initial.v,bodies,opt), entry=(name,k,formula)=>[name,formula,f[k].map(x=>x.toExponential(4)).join(", ")];
    const rows=[
      entry("Earth point mass","base","−μr / |r|³"),
      entry("Earth J₂","j2","(3 μ J₂ Rₑ² / 2r⁵) [x(5q−1), y(5q−1), z(5q−3)], q = z²/r²"),
      entry("Atmospheric drag","drag","−500 ρ Cᴅ A/m |vᵣₑₗ| vᵣₑₗ, vᵣₑₗ = v − ωₑ × r"),
      entry("Sun gravity","sun","μ☉ [(r☉ − r)/|r☉ − r|³ − r☉/|r☉|³]"),
      entry("Moon gravity","moon","μ☾ [(r☾ − r)/|r☾ − r|³ − r☾/|r☾|³]"),
      entry("Solar radiation pressure","srp","−ŝ χ P₀ (Cʀ A/m)(AU/d)² / 1000. χ = 0 in cylindrical eclipse."),
      entry("Total","total","Sum of the enabled accelerations"),
      ["Model density","ρ₀ exp[−(h − h₀)/H]",K.density(norm(initial.r)-RE).toExponential(5)+" kg/m³"]
    ];
    if (orbit.period) {
      rows.push(["Secular J₂ node rate","−(3/2) J₂ n (Rₑ/p)² cos i",orbit.hasNode?fmt(K.raanRate(orbit)*DAY/RAD,6)+" °/day":"Node undefined"]);
      rows.push(["Secular J₂ apsidal rate","(3/4) J₂ n (Rₑ/p)² (5 cos² i − 1)",
        orbit.hasNode && orbit.hasPeri?fmt(K.apsidalRate(orbit)*DAY/RAD,6)+" °/day":"Classical angle undefined"]);
    }
    $("force-results").innerHTML=table(rows,["Quantity","Equation","Initial ECI result (accelerations in km/s²)"]);
    const forceSteps=[["Earth point-mass gravity","−μr / |r|³",
      "−"+fmt(MU,4)+" × "+vec(initial.r,5)+" / "+fmt(norm(initial.r),6)+"³",vec(f.base,9)+" km/s²"]];
    if (orbit.period && orbit.hasNode) forceSteps.push([
      "Secular J₂ node rate","−(3/2) J₂ n (Rₑ/p)² cos i",
      "−1.5 × "+K.J2+" × "+fmt(orbit.rate,10)+" × ("+fmt(RE,3)+" / "+fmt(orbit.p,6)+")² × cos "+deg(orbit.i,6),
      fmt(K.raanRate(orbit)*DAY/RAD,7)+" °/day"
    ]);
    if (orbit.period && orbit.hasNode && orbit.hasPeri) forceSteps.push([
      "Secular J₂ apsidal rate","(3/4) J₂ n (Rₑ/p)² (5 cos² i − 1)",
      "0.75 × "+K.J2+" × "+fmt(orbit.rate,10)+" × ("+fmt(RE,3)+" / "+fmt(orbit.p,6)+")² × (5 cos² "+deg(orbit.i,6)+" − 1)",
      fmt(K.apsidalRate(orbit)*DAY/RAD,7)+" °/day"
    ]);
    const selected=Object.keys(opt.flags).filter(key=>opt.flags[key]);
    const components=["base",...selected];
    const scientific=v=>"["+v.map(x=>x.toExponential(5)).join(", ")+"]";
    forceSteps.push(["Total acceleration","a = a₀ + Σ aᵢ",components.map(k=>scientific(f[k])).join(" + "),
      scientific(f.total)+" km/s²","Earth point mass"+selected.map(k=>" + "+modelNames[k]).join("")]);
    workedSection("forces","Perturbations",forceSteps,"Mass "+fmt(opt.mass)+" kg · Area "+fmt(opt.area)+" m² · Cᴅ "+fmt(opt.cd)+" · Cʀ "+fmt(opt.cr)+" · J₂ rates are theoretical estimates.");
  } catch (e) {fail("force-results",e);}
}
function historyValues(row) {
  const o=K.elements(row);
  return {alt:norm(row.r)-RE,a:Number.isFinite(o.a)?o.a:null,e:o.e,i:o.i/RAD,
    O:o.hasNode?o.O/RAD:null,w:o.hasPeri&&o.hasNode?o.w/RAD:null,hp:o.rp-RE,ha:o.ra===null?null:o.ra-RE,energy:o.energy};
}
const historyNames={alt:"Altitude (km)",a:"Semi-major axis (km)",e:"Eccentricity",i:"Inclination (°)",
  O:"RAAN (°)",w:"Argument of perigee (°)",hp:"Perigee altitude (km)",ha:"Apogee altitude (km)",energy:"Specific energy (km²/s²)"};
function plotHistory() {
  if (history && !$("propagation").hidden) drawHistory($("history-canvas"),history.series,$("history-element").value,historyNames);
}
async function runPropagation() {
  if (running) return;
  const days=n("days"), opts=propagationOptions(), token={cancelled:false};
  running=token;
  $("run-prop").disabled=true; $("cancel-prop").hidden=false; $("progress").hidden=false; $("progress").value=0;
  $("prop-status").textContent="Propagating…";
  try {
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const result=await K.propagate(initial,days*DAY,{...opts,playback:true},p=>{
      $("progress").value=p;
      $("prop-status").textContent="Propagating… "+Math.floor(p*100)+"%";
    },()=>token.cancelled);
    if (token.cancelled) return;
    const series=result.rows.map(row=>({t:row.t,...historyValues(row)}));
    const baseline=baselineAtSamples(orbit,result.rows);
    series.forEach((row,j)=>{
      const ref=baseline.series[j];
      row.separation=ref.alt===null?null:norm(K.sub(result.rows[j].r,K.advance(orbit,row.t).r));
      ref.separation=row.separation===null?null:0;
    });
    history={...result,series,epoch:opts.epoch,opts,baseline:baseline.series,
      baselineEnd:baseline.end!==null && baseline.end<series.at(-1).t?baseline.end:null};
    $("export").disabled=false; $("history").hidden=false;
    const last=series.at(-1);
    $("prop-status").textContent=(result.reentry?"Reached the 100 km reentry threshold at ":"Propagated ")+duration(last.t)+
      " · "+(result.steps?fmt(result.steps,0)+" integration attempts":"analytic two-body solve");
    const start=series[0];
    $("prop-results").innerHTML=table(Object.keys(historyNames).map(key=>{
      const a=start[key], b=last[key], diff=a===null || b===null?null:key==="O" || key==="w"?K.signed((b-a)*RAD)/RAD:b-a;
      return [historyNames[key],fmt(a,8),fmt(b,8),fmt(diff,8)];
    }),["Quantity","Initial","Final","Change (angles wrapped)"]);
    view.setPropagation(result); plotHistory(); updateComparison();
  } catch (e) {
    $("prop-status").textContent=token.cancelled?"Propagation cancelled.":e.message;
  } finally {
    running=null; $("run-prop").disabled=false; $("cancel-prop").hidden=true; $("progress").hidden=true;
  }
}
function exportCsv() {
  if (!history) return;
  const keys=[...Object.keys(historyNames),"separation"];
  const columns=["utc","elapsed_s","x_km","y_km","z_km","vx_km_s","vy_km_s","vz_km_s","lat_deg","lon_deg",
    "alt_km","a_km","ecc","inc_deg","raan_deg","argp_deg","perigee_km","apogee_km","energy_km2_s2","separation_km"];
  const rows=history.rows.map((row,j)=>{
    const [lon,lat]=K.ground(row.r,history.epoch,row.t);
    return [new Date(history.epoch+row.t*1000).toISOString(),row.t,...row.r,...row.v,lat,lon,...keys.map(key=>history.series[j][key])].join(",");
  });
  const url=URL.createObjectURL(new Blob([[columns.join(","),...rows].join("\n")],{type:"text/csv"}));
  const link=document.createElement("a"); link.href=url; link.download="sfd-orbit-history.csv"; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function missionSpec(text) {
  const find = (part,pattern) => {
    const match=part.match(pattern);
    return match?Number(match[1]):null;
  };
  const altitude=part=>find(part,/(\d+(?:\.\d+)?)\s*km\b/i);
  const inclination=part=>find(part,/(\d+(?:\.\d+)?)\s*(?:°|deg(?:rees?)?\b)/i);
  const type=part=>[
    [/\b(?:sun[- ]synchronous|SSO)\b/i,"sso"],[/\b(?:geostationary|GEO)\b/i,"geo"],
    [/\bMolniya\b/i,"molniya"],[/\bpolar\b/i,"polar"],[/\bISS\b/i,"iss"],[/\bLEO\b/i,"leo"]
  ].find(([p])=>p.test(part))?.[1];
  const time=text.match(/(\d+(?:\.\d+)?)\s*(days?|months?|years?)\b/i);
  const days=time?Number(time[1])*({d:1,m:30,y:365}[time[2][0].toLowerCase()]):null;
  const [first,last]=text.split(/\s+(?:to|→)\s+/i,2);
  function parse(part) {
    const key=type(part), base=presets[key], h=altitude(part);
    const hp=h??base?.[0]??null, ha=h??base?.[1]??null;
    const i=inclination(part)??(key==="sso"&&hp!==null?K.sso(hp)/RAD:base?.[2]??null);
    if (hp!==null && (hp<120||ha>2000000) || i!==null && (i<0||i>180)) throw Error("Mission altitude or inclination is outside the design range.");
    if (key==="molniya"&&h!==null) throw Error("Use the apsides form to specify a custom Molniya orbit.");
    return {hp,ha,i,key};
  }
  const active=parse(first), target=last?parse(last):null;
  if (days!==null&&(days<.001||days>730)) throw Error("Mission duration must be between 0.001 and 730 days.");
  if ([active.hp,active.i,target?.hp,target?.i,days].every(x=>x==null)) {
    throw Error("Try an altitude in km, an inclination in degrees, an orbit type, or a duration in days, months, or years.");
  }
  return {active,target,days};
}
function fillMission(spec) {
  const {active,target,days}=spec;
  if (target?.hp!=null && target.hp!==target.ha) {
    throw Error("The transfer form requires a circular target. Use the design form to explore elliptical target orbits.");
  }
  const filled=[];
  if (active.hp!==null || active.i!==null) {
    put("input-mode","apsides"); showInputMode(); put("preset","custom");
    if (active.hp!==null) {put("hp",active.hp); put("ha",active.ha); syncShape("ha"); filled.push("initial altitude "+active.hp+" km");}
    if (active.i!==null) {put("inclination",Number(active.i.toFixed(8))); filled.push("initial inclination "+fmt(active.i,3)+"°");}
    if (active.key==="molniya") put("peri",270);
  }
  if (target) {
    put("burn-mode","hohmann"); burnMode();
    if (target.hp!==null) {put("to-alt",target.hp); filled.push("target altitude "+target.hp+" km");}
    if (target.i!==null) {put("to-inc",Number(target.i.toFixed(8))); filled.push("target inclination "+fmt(target.i,3)+"°");}
  }
  if (days!==null) {put("days",days); filled.push(fmt(days)+" days");}
  $("mission-status").textContent="Filled "+filled.join(", ")+". Review the fields before running the calculators.";
}

$("design").addEventListener("submit",event=>{
  event.preventDefault();
  try {design(); $("design-error").hidden=true;}
  catch (e) {$("design-error").textContent=e.message; $("design-error").hidden=false;}
});
$("input-mode").addEventListener("change",showInputMode);
$("preset").addEventListener("change",()=>applyPreset($("preset").value));
for (const id of ["hp","ha","eccentricity","semi-major","inclination","peri"]) {
  $(id).addEventListener("input",()=>{
    put("preset","custom");
    if (id!=="inclination" && id!=="peri") syncShape(id);
  });
}
$("reset").addEventListener("click",()=>{
  $("design").reset(); showInputMode(); design(); $("design-error").hidden=true;
});
$("view-modes").addEventListener("click",event=>{
  const button=event.target.closest("[data-view]");
  if (!button) return;
  for (const node of $("view-modes").children) node.setAttribute("aria-pressed",node===button);
  view.setMode(button.dataset.view);
});
$("overlay").addEventListener("change",()=>{view.showRef=$("overlay").checked;view.paint();});
$("play").addEventListener("click",()=>view.toggle($("play")));
document.querySelector(".tabs").addEventListener("click",event=>{
  const button=event.target.closest("[data-tab]");
  if (!button) return;
  for (const tab of document.querySelectorAll("[data-tab]")) {
    tab.setAttribute("aria-pressed",tab===button);
    $(tab.dataset.tab).hidden=tab!==button;
  }
  plotHistory();
});
bindForm("anomaly-form",anomalyResults,"anomaly-results");
bindForm("advance-form",advanceResults,"advance-results");
bindForm("rocket-form",rocketResults,"rocket-results");
$("burn-form").addEventListener("submit",event=>{
  event.preventDefault();
  try {
    maneuver();
    if (event.submitter?.id==="simulate") {
      document.querySelector(".viewer").scrollIntoView({block:"center"});
      view.play();
    }
  } catch (e) {
    view.exitManeuver();
    fail("burn-results",e);
  }
});
function openCalculator(tab) {
  document.querySelector('[data-tab="'+tab+'"]').click();
  document.querySelector(".calculations").scrollIntoView({block:"start"});
}
for (const button of document.querySelectorAll("[data-plan]")) {
  button.addEventListener("click",()=>{
    put("burn-mode",button.dataset.plan);
    burnMode();
    openCalculator("maneuvers");
  });
}
$("open-propagation").addEventListener("click",()=>openCalculator("propagation"));
$("burn-mode").addEventListener("change",burnMode);
$("clear-burn").addEventListener("click",()=>{
  view.exitManeuver();
});
$("burn-results").addEventListener("click",event=>{
  if (event.target.id!=="load-arrival" || !burn) return;
  const afterTime=new Date(epoch+burn.time*1000).toISOString().slice(0,23);
  put("input-mode","eci"); showInputMode();
  put("position",burn.final.r.join(", ")); put("velocity",burn.final.v.join(", ")); put("epoch",afterTime);
  try {
    design(); $("design-error").hidden=true;
    document.querySelector('[data-tab="propagation"]').click();
  } catch (e) {
    $("design-error").textContent=e.message; $("design-error").hidden=false;
  }
});
$("prop-form").addEventListener("submit",event=>{
  event.preventDefault();
  runPropagation().catch(e=>{$("prop-status").textContent=e.message;});
});
$("prop-form").addEventListener("input",refreshForceRows);
$("cancel-prop").addEventListener("click",()=>{if (running) running.cancelled=true;});
$("history-element").addEventListener("change",plotHistory);
$("export").addEventListener("click",exportCsv);
new ResizeObserver(plotHistory).observe($("history-canvas"));
showInputMode(); burnMode(); design(); bindAnalysis();
