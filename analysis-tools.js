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

function workedSection(key, title, rows) {
  workedSections.set(key,{title,rows});
  if ($("worked-detail").open) renderWorked();
}

function renderWorked() {
  $("worked-results").innerHTML=Array.from(workedSections.values(),({title,rows})=>
    "<h3>"+title+"</h3>"+table(rows,["Quantity","Formula","Substitution","Result"])).join("");
}

function workedOrbit() {
  const r=norm(initial.r), v=norm(initial.v), o=orbit;
  workedSection("orbit","Two-body and orbit determination",[
    ["Position magnitude","√(x² + y² + z²)","√("+initial.r.map(x=>"("+fmt(x,5)+")²").join(" + ")+") km",fmt(r,7)+" km"],
    ["Specific angular momentum","r × v",vec(initial.r)+" km × "+vec(initial.v)+" km/s",vec(o.h)+" km²/s"],
    ["Eccentricity vector","(v × h)/μ − r/|r|",
      "("+vec(initial.v)+" × "+vec(o.h)+") / "+fmt(MU,4)+" − "+vec(initial.r)+" / "+fmt(r,5),vec(o.ev,8)],
    ["Specific orbital energy","v²/2 − μ/r","("+fmt(v,7)+")² / 2 − "+fmt(MU,4)+" / "+fmt(r,7)+" km²/s²",fmt(o.energy,8)+" km²/s²"],
    ["Semi-latus rectum","|h|²/μ",fmt(norm(o.h),5)+"² / "+fmt(MU,4)+" km",fmt(o.p,6)+" km"],
    ["Perigee altitude","p/(1 + e) − Rₑ",fmt(o.p,6)+" / (1 + "+fmt(o.e,8)+") − "+fmt(RE,3)+" km",fmt(o.rp-RE,6)+" km"],
    ...(o.period?[["Orbital period","2π√(a³/μ)","2π√("+fmt(o.a,6)+"³ / "+fmt(MU,4)+") s",fmt(o.period,6)+" s"]]:[]),
    ...(determination?[["Gibbs middle velocity","√(μ/(|N| |D|)) · [(D × r₂)/|r₂| + S]",
      "√("+fmt(MU,4)+" / ("+fmt(norm(determination.N),3)+" × "+fmt(norm(determination.D),3)+")) · ("+
      vec(mul(cross(determination.D,initial.r),1/r))+" + "+vec(determination.S)+")",vec(initial.v,8)+" km/s"]]:[])
  ]);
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
  drawHistory($("comparison-canvas"),history.series,key,historyNames,history.baseline);
  const configured=historyPlotValues(history.series,key), base=historyPlotValues(history.baseline,key);
  const difference=(a,b)=>a===null||b===null?null:a-b;
  const max=configured.reduce((peak,value,j)=>{
    const d=difference(value,base[j]);
    return d===null?peak:Math.max(peak??0,Math.abs(d));
  },null);
  $("comparison-summary").innerHTML=table([[historyNames[key]+(key==="O"?" · unwrapped":""),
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
      ["Final "+historyNames[choice]+" · configured / two-body",fmt(end[choice],6)+" / "+fmt(history.baseline.at(-1)[choice],6)]);
    model=" Forces beyond point-mass Earth: "+(enabled.join(", ")||"none")+".";
    if (flags.drag||flags.srp) {
      model+=" Mass "+fmt(mass)+" kg, area "+fmt(area)+" m²"+
        (flags.drag?", Cᴅ "+fmt(cd):"")+(flags.srp?", Cʀ "+fmt(cr):"")+".";
    }
    const canvas=document.createElement("canvas");
    canvas.className="print-chart-source";
    document.body.append(canvas);
    drawHistory(canvas,history.series,choice,historyNames,history.baseline);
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
