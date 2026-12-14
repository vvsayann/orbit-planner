"use strict";

const workedSections = new Map();
const modelNames = {j2:"J₂",drag:"drag",sun:"Sun gravity",moon:"Moon gravity",srp:"solar radiation pressure"};
// LuPNT's GMAT R2022a Earth LEO fixture, converted from m and m/s to km and km/s.
const benchmarkInitial = {
  r:[-3496.499999999999,6056.11564866458,0],
  v:[0.91041644687976,0.5256291806806918,7.480091914834034]
};
const benchmarkSeconds = 8742.775025543351;
const benchmarkEpoch = Date.UTC(2024,2,15,12);
const publishedBenchmark = {
  point:{r:[3503.4999990678104,-6068.240004855888,-0.000007659359331224636],
    v:[-0.9085974371647013,-0.5245789653137908,-7.465146676242892]},
  j2:{r:[3504.874093180242,-6059.694402412636,-48.28190969323694],
    v:[-0.9348891365329391,-0.4811023002397855,-7.471938962877588]}
};
let benchmarkMetrics = null;

function workedSection(key, title, rows, given="") {
  workedSections.set(key,{title,rows,given});
  if ($("worked-detail").open) renderWorked();
}

function renderWorked() {
  $("worked-results").innerHTML=Array.from(workedSections.values(),({title,rows,given})=>
    "<h3>"+title+"</h3>"+(given?'<p class="hint">Given · '+given+"</p>":"")+rows.map(([name,formula,substitution,result,intermediate])=>{
      const [notation,meaning]=lesson(name,formula);
      return '<details class="lesson"><summary>'+name+' <strong>'+result+'</strong></summary>'+
        notation+(intermediate?'<p class="hint">'+intermediate+'</p>':"")+
        '<p class="calculation">'+substitution+' = '+result+'</p><p>'+meaning+'</p></details>';
    }).join("")).join("");
}

function lesson(name,formula) {
  const concepts=[
    ["Position magnitude","<msqrt><mrow><msup><mi>x</mi><mn>2</mn></msup><mo>+</mo><msup><mi>y</mi><mn>2</mn></msup><mo>+</mo><msup><mi>z</mi><mn>2</mn></msup></mrow></msqrt>","Radius measures distance from Earth’s center. Subtract Earth’s radius for altitude."],
    ["Specific orbital energy","<mfrac><msup><mi>v</mi><mn>2</mn></msup><mn>2</mn></mfrac><mo>−</mo><mfrac><mi>μ</mi><mi>r</mi></mfrac>","Negative energy gives a bound ellipse. Zero is the parabolic limit and positive energy permits escape."],
    ["Orbital period","<mn>2</mn><mi>π</mi><msqrt><mfrac><msup><mi>a</mi><mn>3</mn></msup><mi>μ</mi></mfrac></msqrt>","A larger semi-major axis increases the orbital period even when eccentricity stays fixed."],
    ["Semi-latus","<mfrac><msup><mi>h</mi><mn>2</mn></msup><mi>μ</mi></mfrac>","This is the orbital radius at a true anomaly of 90°."],
    ["Perigee altitude","<mfrac><mi>p</mi><mrow><mn>1</mn><mo>+</mo><mi>e</mi></mrow></mfrac><mo>−</mo><msub><mi>R</mi><mi>E</mi></msub>","Perigee is the lowest altitude reached on an ideal ellipse."],
    ["Specific angular",null,"The cross product is perpendicular to the orbital plane and sets the direction of motion."],
    ["Semi-major axis",null,"For a bound orbit the semi-major axis determines the orbital period."],
    ["Mean motion",null,"Mean motion is the average rate at which mean anomaly increases."],
    ["Inclination",null,"The direction of angular momentum determines orbital tilt. Above 90° the motion is retrograde."],
    ["RAAN",null,"The ascending node marks the south-to-north crossing of the equator."],
    ["Apogee",null,"At apogee the satellite reaches its maximum radius and minimum speed."],
    ["Flight path",null,"A positive flight path angle means the spacecraft is moving outward."],
    ["Radial speed",null,"The radial component changes distance from Earth’s center."],
    ["Transverse speed",null,"The transverse component carries the spacecraft around the orbital plane."],
    ["Local escape",null,"At this speed the ideal two-body specific energy is zero."],
    ["Vis-viva",null,"Speed depends on the current radius and the specific energy of the orbit."],
    ["Advanced Kepler",null,"The elapsed time changes the mean anomaly or the parabolic time parameter."],
    ["Solved anomaly",null,"Solving this equation gives the anomaly that corresponds to the requested elapsed time."],
    ["Arrival altitude",null,"This is the altitude along the two-body conic at the requested time."],
    ["Mass ratio",null,"This ratio indicates how much of the initial mass is needed to produce the requested speed change."],
    ["Final mass",null,"This ideal final mass must be at least the dry mass for the burn to be feasible."],
    ["Effective thrust",null,"Momentum carried away by the exhaust produces thrust."],
    ["Initial acceleration",null,"At constant thrust, acceleration rises as mass is expended."],
    ["Initial thrust",null,"The ratio compares thrust with weight in standard Earth gravity."],
    ["Propellant fraction",null,"This is the percentage of initial mass consumed by the requested burn."],
    ["Eccentricity vector",null,"Its direction identifies perigee and its magnitude describes the conic shape."],
    ["Gibbs",null,"The three coplanar positions determine the velocity at the middle observation."],
    ["Time between",null,"Mean anomaly advances uniformly on an ellipse. Each extra revolution adds one full period."],
    ["Start →",null,"These anomaly terms convert orbital position to elapsed time."],
    ["Effective exhaust",null,"Higher exhaust velocity delivers more impulse per kilogram of propellant."],
    ["Ideal available",null,"The logarithm relates the spacecraft mass ratio to its ideal velocity budget."],
    ["Ideal burn",null,"A higher mass flow shortens the burn for the same propellant requirement."],
    ["Earth point",null,"Gravity points toward Earth’s center and decreases with the square of distance."],
    ["Secular J₂ apsidal",null,"Earth’s oblateness rotates the line of apsides within the orbital plane."],
    ["Secular",null,"Earth’s oblateness rotates the orbital plane. The node drift reverses sign across polar inclination."],
    ["Total acceleration",null,"Each selected force contributes a vector. Their sum determines the initial rate of change of velocity."],
    ["Total Δv",null,"The velocity budget adds the magnitudes of all impulses."],
    ["Burn",null,name.includes("propellant")?"Each burn starts with the mass left after previous burns.":"The burn changes velocity magnitude, direction or both."],
    ["Propellant",null,"Propellant demand rises nonlinearly as the required velocity change increases."]
  ];
  const entry=concepts.find(([key])=>name.startsWith(key));
  const expression=entry?.[1]??"<mtext>"+formula+"</mtext>";
  return ['<math display="block">'+expression+'</math>',entry?.[2]??"The result uses the applied state at the displayed epoch."];
}

function workedOrbit() {
  const r=norm(initial.r), v=norm(initial.v), o=orbit;
  workedSection("orbit","Two-body and orbit determination",[
    ["Position magnitude","√(x² + y² + z²)","√("+initial.r.map(x=>"("+fmt(x,5)+")²").join(" + ")+") km",fmt(r,7)+" km"],
    ["Specific angular momentum","r × v",vec(initial.r)+" km × "+vec(initial.v)+" km/s",vec(o.h)+" km²/s"],
    ["Eccentricity vector","(v × h)/μ − r/|r|",
      "("+vec(initial.v)+" × "+vec(o.h)+") / "+fmt(MU,4)+" − "+vec(initial.r)+" / "+fmt(r,5),vec(o.ev,8)],
    ["Specific orbital energy","v²/2 − μ/r","("+fmt(v,7)+")² / 2 − "+fmt(MU,4)+" / "+fmt(r,7)+" km²/s²",fmt(o.energy,8)+" km²/s²",
      "Kinetic term "+fmt(v*v/2,7)+" km²/s² · Potential term −"+fmt(MU/r,7)+" km²/s²"],
    ["Radial speed","r · v / |r|",fmt(K.dot(initial.r,initial.v),6)+" / "+fmt(r,6),fmt(o.radial,7)+" km/s"],
    ["Transverse speed","|h| / |r|",fmt(norm(o.h),6)+" / "+fmt(r,6),fmt(o.transverse,7)+" km/s"],
    ["Flight path angle","atan2(vᵣ, vₜ)","atan2("+fmt(o.radial,7)+", "+fmt(o.transverse,7)+")",deg(o.gamma,6)],
    ["Inclination","atan2(|n|, h_z)","atan2("+fmt(norm(o.n),5)+", "+fmt(o.h[2],5)+")",deg(o.i,6)],
    ...(o.hasNode?[["RAAN","atan2(nᵧ, nₓ) mod 2π","atan2("+fmt(o.n[1],5)+", "+fmt(o.n[0],5)+") mod 2π",deg(o.O,6)]]:[]),
    ["Local escape speed","√(2μ/r)","√(2 × "+fmt(MU,4)+" / "+fmt(r,6)+")",fmt(K.circular(r)*Math.SQRT2,7)+" km/s"],
    ...(Number.isFinite(o.a)?[["Semi-major axis","−μ/(2ε)","−"+fmt(MU,4)+" / (2 × "+fmt(o.energy,8)+")",fmt(o.a,6)+" km"],
      ["Vis-viva speed","√[μ(2/r − 1/a)]","√["+fmt(MU,4)+" × (2/"+fmt(r,6)+" − 1/"+fmt(o.a,6)+")]",fmt(v,7)+" km/s"]]:[]),
    ...(o.period?[["Mean motion","√(μ/a³)","√("+fmt(MU,4)+" / "+fmt(o.a,6)+"³)",fmt(o.rate,10)+" rad/s"],
      ["Apogee altitude","a(1 + e) − Rₑ",fmt(o.a,6)+" × (1 + "+fmt(o.e,8)+") − "+fmt(RE,3),fmt(o.ra-RE,6)+" km"]]:[]),
    ["Semi-latus rectum","|h|²/μ",fmt(norm(o.h),5)+"² / "+fmt(MU,4)+" km",fmt(o.p,6)+" km"],
    ["Perigee altitude","p/(1 + e) − Rₑ",fmt(o.p,6)+" / (1 + "+fmt(o.e,8)+") − "+fmt(RE,3)+" km",fmt(o.rp-RE,6)+" km"],
    ...(o.period?[["Orbital period","2π√(a³/μ)","2π√("+fmt(o.a,6)+"³ / "+fmt(MU,4)+") s",fmt(o.period,6)+" s"]]:[]),
    ...(determination?[["Gibbs middle velocity","√(μ/(|N| |D|)) · [(D × r₂)/|r₂| + S]",
      "√("+fmt(MU,4)+" / ("+fmt(norm(determination.N),3)+" × "+fmt(norm(determination.D),3)+")) · ("+
      vec(mul(cross(determination.D,initial.r),1/r))+" + "+vec(determination.S)+")",vec(initial.v,8)+" km/s"]]:[])
  ],"r = "+vec(initial.r)+" km · v = "+vec(initial.v)+" km/s · μ = "+fmt(MU,4)+" km³/s²");
}

function updateComparison() {
  $("comparison-body").hidden=!history;
  if (!history) {
    $("comparison-caption").textContent="Run propagation from the Perturbations & propagation tab to compare models.";
    return;
  }
  const flags=Object.keys(modelNames).filter(key=>history.opts.flags[key]).map(key=>modelNames[key]);
  $("comparison-caption").textContent="Same initial state, UTC epoch, and sample times. "+
    (flags.length?"Enabled forces beyond point-mass gravity: "+flags.join(", ")+".":"Only point-mass gravity was enabled, so the curves coincide.")+
    (history.baselineEnd!==null?" The baseline stops at its 100 km crossing.":"");
  drawComparison();
}

function baselineAtSamples(conic,rows) {
  let end=null;
  const cutoff=RE+100;
  if (conic.rp<cutoff && conic.e>0 && (!conic.ra || conic.ra>=cutoff)) {
    const f=-Math.acos(Math.max(-1,Math.min(1,(conic.p/cutoff-1)/conic.e)));
    if (conic.period || K.signed(conic.f)<=f) end=K.flight(conic,conic.f,f).time;
  }
  return {end,series:rows.map(row=>{
    const {t}=row;
    if (t===0) return {t,...historyValues(row)};
    if (end!==null && t>end+1e-6) return {t,...Object.fromEntries(Object.keys(historyNames).map(key=>[key,null]))};
    return {t,...historyValues(K.advance(conic,t))};
  })};
}

function drawComparison() {
  if (!history || !$("comparison-detail").open) return;
  const key=$("comparison-element").value;
  const names={...historyNames,separation:"Separation (km)"};
  drawHistory($("comparison-canvas"),history.series,key,names,history.baseline);
  const configured=historyPlotValues(history.series,key), base=historyPlotValues(history.baseline,key);
  const difference=(a,b)=>a===null||b===null?null:a-b;
  const max=configured.reduce((peak,value,j)=>{
    const d=difference(value,base[j]);
    return d===null?peak:Math.max(peak??0,Math.abs(d));
  },null);
  $("comparison-summary").innerHTML=table([[names[key]+(["O","w"].includes(key)?" · unwrapped":""),
    fmt(configured.at(-1),8),fmt(base.at(-1),8),fmt(difference(configured.at(-1),base.at(-1)),8),fmt(max,8)]],
    ["At "+duration(history.series.at(-1).t),"Configured","Two-body","Difference","Peak |difference| at common samples"]);
}

function parseBenchmark(text) {
  const rows=text.trim().split(/\r?\n/).map(line=>line.trim().split(/[\s,]+/).map(Number))
    .filter(row=>row.length===7 && row.every(Number.isFinite));
  if (rows.length!==2) throw Error("Expected exactly two numeric GMAT report rows with elapsed seconds and six state components.");
  const [a,b]=rows;
  if (Math.abs(a[0])>1e-6 || Math.abs(b[0]-benchmarkSeconds)>1e-4 ||
    norm(K.sub(a.slice(1,4),benchmarkInitial.r))>1e-6 || norm(K.sub(a.slice(4),benchmarkInitial.v))>1e-9) {
    throw Error("The report does not match the supplied initial state or benchmark duration.");
  }
  return {r:b.slice(1,4),v:b.slice(4)};
}

function benchmarkDifference(ours,other) {
  return {position:1000*norm(K.sub(ours.r,other.r)),velocity:1000*norm(K.sub(ours.v,other.v))};
}

async function renderBenchmarks() {
  $("benchmark-results").textContent="Computing the two benchmark cases…";
  const point=K.advance(K.elements(benchmarkInitial),benchmarkSeconds);
  const j2=(await K.propagate(benchmarkInitial,benchmarkSeconds,{epoch:benchmarkEpoch,flags:{j2:true}})).rows.at(-1);
  const states=[["Earth point mass",point,publishedBenchmark.point],["Earth point mass + J₂",j2,publishedBenchmark.j2]];
  benchmarkMetrics=states.map(([name,ours,reference])=>({name,...benchmarkDifference(ours,reference)}));
  $("benchmark-results").innerHTML=table(benchmarkMetrics.map(({name,position,velocity})=>
    [name,position.toExponential(4),velocity.toExponential(4)]),["Force model","Final ‖Δr‖ (m)","Final ‖Δv‖ (m/s)"])+
    '<details><summary>Show final Cartesian states</summary>'+table(states.flatMap(([name,ours,reference])=>[
      [name+" · position (km)",vec(ours.r,9),vec(reference.r,9)],
      [name+" · velocity (km/s)",vec(ours.v,11),vec(reference.v,11)]
    ]),["Final state","SFD Orbit Lab","GMAT R2022a (published)"])+"</details>"+
    '<p class="hint">GMAT uses a slightly different Earth μ. For J₂, this app uses a fixed inertial symmetry axis, while the published GMAT case evaluates J₂ in Earth’s body-fixed frame.</p>';
}

function renderBenchmarkImport(text) {
  const ours=K.advance(K.elements(benchmarkInitial),benchmarkSeconds);
  const other=parseBenchmark(text), diff=benchmarkDifference(ours,other);
  $("benchmark-import-results").innerHTML=table([
    ["Position (km)",vec(ours.r,9),vec(other.r,9),diff.position.toExponential(4)+" m"],
    ["Velocity (km/s)",vec(ours.v,11),vec(other.v,11),diff.velocity.toExponential(4)+" m/s"]
  ],["Imported point-mass benchmark","SFD Orbit Lab","GMAT file","Difference norm"]);
}

function printMissionReport() {
  const charts=[["Current orbit view",$("orbit-canvas").toDataURL()]];
  const o=orbit, choice=$("comparison-element").value;
  const plotNames={...historyNames,separation:"Separation (km)"};
  const matches=document.querySelector("#reference .match h3");
  const rows=[
    ["Initial position (km)",vec(initial.r,5)],["Initial velocity (km/s)",vec(initial.v,7)],
    ["Perigee / apogee altitude (km)",fmt(o.rp-RE,4)+" / "+fmt(o.ra==null?null:o.ra-RE,4)],
    ["Inclination / eccentricity",deg(o.i,4)+" / "+fmt(o.e,8)],
    ["Energy (km²/s²) / period",fmt(o.energy,6)+" / "+(o.period?duration(o.period):"Open")]
  ];
  if (matches) rows.push(["Closest nominal reference",matches.textContent]);
  const resultRows=[];
  for (const [key,label] of [["tof","Time of flight"],["rocket","Rocket performance"],["burn","Maneuver"]]) {
    const row=workedSections.get(key)?.rows[0];
    if (row) resultRows.push([label+" · "+row[0],row.at(-1)]);
  }
  if (benchmarkMetrics) {
    resultRows.push(["Published GMAT ‖Δr‖ · point mass / J₂",benchmarkMetrics.map(row=>row.position.toExponential(3)+" m").join(" / ")]);
  }
  let model="";
  if (history) {
    const {flags,mass,area,cd,cr}=history.opts;
    const enabled=Object.keys(modelNames).filter(key=>flags[key]).map(key=>modelNames[key]);
    const end=history.series.at(-1);
    resultRows.push(["Propagation duration",duration(end.t)+(history.reentry?" · 100 km threshold":"")],
      ["Final "+plotNames[choice]+" · configured / two-body",fmt(end[choice],6)+" / "+fmt(history.baseline.at(-1)[choice],6)]);
    model=" Forces beyond point-mass Earth: "+(enabled.join(", ")||"none")+".";
    if (flags.drag||flags.srp) {
      model+=" Mass "+fmt(mass)+" kg, area "+fmt(area)+" m²"+
        (flags.drag?", Cᴅ "+fmt(cd):"")+(flags.srp?", Cʀ "+fmt(cr):"")+".";
    }
    const canvas=document.createElement("canvas");
    canvas.className="print-chart-source";
    document.body.append(canvas);
    drawHistory(canvas,history.series,choice,plotNames,history.baseline);
    charts.push(["Propagation comparison · solid configured, dashed two-body",canvas.toDataURL()]);
    canvas.remove();
  }
  $("mission-report").innerHTML='<h1>SFD orbit analysis</h1><p class="report-epoch">Initial epoch '+new Date(epoch).toISOString()+'</p>'+
    table(rows,["Orbit inputs and derived values","Value"])+
    '<div class="report-figures">'+charts.map(([caption,url])=>'<figure><img src="'+url+'" alt="'+caption+'"><figcaption>'+caption+
      '</figcaption></figure>').join("")+'</div>'+
    (resultRows.length?table(resultRows,["Calculation summary","Result"]):"")+
    '<p class="report-note">Earth-centered inertial frame. Reference orbits use published nominal parameters. Maneuver estimates use impulsive burns.'+model+"</p>";
  requestAnimationFrame(()=>window.print());
}

function bindAnalysis() {
  $("worked-detail").addEventListener("toggle",()=>{if ($("worked-detail").open) renderWorked();});
  $("print-report").addEventListener("click",printMissionReport);
  window.addEventListener("afterprint",()=>$("mission-report").replaceChildren());
  $("comparison-detail").addEventListener("toggle",drawComparison);
  $("comparison-element").addEventListener("change",drawComparison);
  $("comparison-go").addEventListener("click",()=>{
    document.querySelector('[data-tab="propagation"]').click();
    $("days").focus();
  });
  new ResizeObserver(entries=>{if (entries[0].contentRect.width) drawComparison();}).observe($("comparison-canvas"));
  $("benchmark-file").addEventListener("change",async event=>{
    const file=event.target.files[0];
    if (!file) return;
    try {
      if (file.size>1000000) throw Error("Select a GMAT benchmark report under 1 MB.");
      renderBenchmarkImport(await file.text());
      $("benchmark-error").hidden=true;
    } catch (e) {
      $("benchmark-import-results").replaceChildren();
      $("benchmark-error").textContent=e.message;
      $("benchmark-error").hidden=false;
    }
  });
  renderBenchmarks().catch(e=>fail("benchmark-results",e));
}
