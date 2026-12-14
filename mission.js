"use strict";

function navigate(route) {
  document.querySelectorAll("[data-route]").forEach(button=>{
    if (button.dataset.route===route) button.setAttribute("aria-current","location");
    else button.removeAttribute("aria-current");
  });
  if (route==="dashboard") { window.scrollTo(0,0); return; }
  if (route==="design") {put("input-mode","apsides");showInputMode();}
  if (route==="determination") {
    put("input-mode","eci"); showInputMode();
    document.querySelector('[data-tab="two-body"]').click();
    route="design";
  }
  const destination=$(route);
  if (destination.classList.contains("tab-body")) {openCalculator(route);return;}
  if (destination.tagName==="DETAILS") destination.open=true;
  destination.scrollIntoView({block:"start"});
}
for (const button of document.querySelectorAll("[data-route]")) {
  button.onclick=()=>navigate(button.dataset.route);
}
for (const [key,name] of Object.entries(layerNames)) {
  const label=document.createElement("label");
  label.className="check";
  const input=document.createElement("input");
  input.type="checkbox"; input.checked=layers.has(key);
  input.onchange=()=>{
    if (input.checked) layers.add(key); else layers.delete(key);
    view.paint();
  };
  label.append(input,name); $("layer-list").append(label);
}
const guide=document.createElement("p");
guide.className="hint";
guide.textContent="ECI axes start at Earth’s center. Dashed arrows point away. A dot points toward you and a cross points away. Vector lengths are illustrative. Circular orbits use argument of latitude u.";
$("layer-list").append(guide);
document.addEventListener("pointerdown",event=>{
  if (!$("layers").contains(event.target)) $("layers").open=false;
});
$("dual").onchange=()=>view.update();
$("follow").onchange=()=>{view.cameraHint();view.paint();};
$("follow-frame").onchange=()=>{view.cameraHint();view.paint();};

const sliderLimits={
  eccentricity:[0,.95,.0001],"semi-major":[6498.137,100000,.001],
  inclination:[0,180,.1],node:[0,360,.1],peri:[0,360,.1],anomaly:[0,360,.1]
};
function updateSliders() {
  for (const key of Object.keys(sliderLimits)) {
    const slider=$(key+"-range");
    const value=$(key).valueAsNumber;
    if (key==="eccentricity") {
      const perigee=$("hp").valueAsNumber;
      if (Number.isFinite(perigee)) slider.max=Math.floor(10000*(2000000-perigee)/(2000000+perigee+2*RE))/10000;
    }
    if (key==="semi-major") {
      const e=$("eccentricity").valueAsNumber;
      if (e>=0&&e<1) {
        slider.min=Math.ceil(1000*(RE+120)/(1-e))/1000;
        slider.max=Math.min((RE+2000000)/(1+e),Math.max(100000,Number(slider.min)*1.5,value||0));
      }
    }
    if (Number.isFinite(value)) slider.value=value;
  }
}
let slideFrame;
for (const [key,[min,max,step]] of Object.entries(sliderLimits)) {
  const slider=document.createElement("input");
  slider.type="range"; slider.min=min; slider.max=max; slider.step=step; slider.id=key+"-range";
  const control=$(key);
  slider.setAttribute("aria-label",control.labels[0].textContent.trim()+" slider");
  const wrapper=document.createElement("div");
  control.parentElement.before(wrapper);
  wrapper.append(control.parentElement,slider);
  slider.oninput=()=>{
    put(key,slider.value);
    control.dispatchEvent(new Event("input",{bubbles:true}));
    cancelAnimationFrame(slideFrame);
    slideFrame=requestAnimationFrame(()=>{
      if ($("design").checkValidity()) $("design").requestSubmit();
    });
  };
}
$("design").addEventListener("input",updateSliders);
$("design").addEventListener("change",updateSliders);
$("reset").addEventListener("click",updateSliders);
updateSliders();

// A small nearest-centroid text classifier for the orbit family. Numeric
// parameters always come from explicit text, a preset, or the reviewed form.
const phrases={
  sso:"sun synchronous sso solar synchronous fixed local solar time dawn dusk",
  geo:"geo geostationary stationary above equator fixed longitude",
  polar:"polar poles north south overflight",
  molniya:"molniya molnya highly elliptical twelve hour",
  iss:"iss international space station",
  leo:"leo low earth parking circular"
};
function classifyOrbit(text) {
  const words=new Set(text.toLowerCase().match(/[a-z]+/g));
  let best=null, confidence=.2;
  for (const [family,phrase] of Object.entries(phrases)) {
    const training=new Set(phrase.split(" "));
    const common=[...training].filter(word=>words.has(word));
    const score=common.length/Math.sqrt(training.size);
    if (score>confidence) {best=family; confidence=score;}
  }
  return best;
}

function offlinePlan(text) {
  const normalized=text.replace(/(\d),(\d{3})\b/g,"$1$2").replace(/\b(one|two|six)\b/gi,
    word=>({one:1,two:2,six:6})[word.toLowerCase()]);
  const from=normalized.match(/\bfrom\s+(.+?)\s+(?:to|into)\s+(.+)/i);
  const reverse=normalized.match(/^(.+?)\bfrom\s+(.+)/i);
  let parts=normalized.split(/\s+(?:to|into|→)\s+/i,2);
  if (from) parts=[from[1],from[2]];
  else if (reverse && /\d\s*km/i.test(reverse[1])) parts=[reverse[2],reverse[1]];
  const normalizedParts=parts.map(part=>{
    const family=classifyOrbit(part);
    const explicit=/\b(sso|sun[ -]synchronous|geostationary|geo|iss|molniya|polar|leo)\b/i.test(part);
    if (!explicit&&family&&family!=="leo") return part+" "+family;
    return part;
  });
  const plan=missionSpec(normalizedParts.join(" to "));
  const days=normalized.match(/(\d+(?:\.\d+)?)\s*(days?|months?|years?)\b/i);
  if (days) plan.days=Number(days[1])*({d:1,m:30,y:365})[days[2][0].toLowerCase()];
  return plan;
}

async function ollamaPlan(text) {
  const properties={
    initial_altitude_km:{type:["number","null"]},initial_inclination_deg:{type:["number","null"]},
    target_altitude_km:{type:["number","null"]},target_inclination_deg:{type:["number","null"]},
    orbit_type:{enum:["sso","geo","polar","leo","molniya","iss","custom"]},
    days:{type:["number","null"]}
  };
  const request={
    model:$("ollama-model").value.trim(),stream:false,options:{temperature:0},
    format:{type:"object",properties,required:Object.keys(properties),additionalProperties:false},
    messages:[{role:"system",content:"Extract mission parameters. For a transfer, initial is parking and target is destination. For a single orbit only fill target. orbit_type describes destination. Missing numbers are null. One year is 365 days. Never compute orbital values."},
      {role:"user",content:text}]
  };
  const response=await fetch("http://127.0.0.1:11434/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(request),signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error("Ollama returned "+response.status+". Check the model name.");
  const model=JSON.parse((await response.json()).message.content);
  if (!properties.orbit_type.enum.includes(model.orbit_type)) throw Error("Unrecognized orbit family.");
  for (const key of Object.keys(properties)) {
    if (key==="orbit_type"||model[key]===null) continue;
    const value=model[key];
    const [min,max]=key==="days"?[.001,730]:key.endsWith("km")?[120,2000000]:[0,180];
    if (!Number.isFinite(value)||value<min||value>max) throw Error("Review the model’s numeric inputs.");
  }
  const makePart=(alt,inc,type)=>[alt==null?"":alt+" km",inc==null?"":inc+" degrees",type].join(" ").trim();
  const initialText=makePart(model.initial_altitude_km,model.initial_inclination_deg,"");
  const targetText=makePart(model.target_altitude_km,model.target_inclination_deg,model.orbit_type);
  return missionSpec((initialText?initialText+" to ":"")+targetText+(model.days?" for "+model.days+" days":""));
}
let missionPlan;
$("mission-example").onclick=()=>{
  put("mission","Design a 700 km sun-synchronous orbit, transfer from a 300 km, 98.2° parking orbit and simulate one year of perturbations.");
  $("run-mission").hidden=true;
};
$("engine").onchange=()=>{$("ollama-label").hidden=$("engine").value!=="ollama";};
$("mission-form").oninput=()=>{$("run-mission").hidden=true;};
$("mission-form").onsubmit=async event=>{
  event.preventDefault();
  const text=$("mission").value.trim();
  const localAI=$("engine").value==="ollama";
  $("run-mission").hidden=true;
  $("fill-mission").disabled=true;
  $("mission-status").textContent=localAI?"Connecting to local Ollama…":"Reading mission…";
  try {
    missionPlan=localAI?await ollamaPlan(text):offlinePlan(text);
    if ($("mission").value.trim()!==text) return;
    fillMission(missionPlan);
    updateSliders();
    if (missionPlan.target) {
      if (missionPlan.target.hp==null) put("to-alt",$("hp").value);
      if (missionPlan.target.i==null) put("to-inc",$("inclination").value);
      $("mission-status").textContent+=" Transfer uses "+$("inclination").value+"° parking inclination. Review target fields under Maneuvers.";
    }
    $("run-mission").hidden=false;
  } catch (e) {
    $("mission-status").textContent=localAI?"Local model unavailable or invalid response. Check Ollama and browser access, or choose the offline model. "+e.message:e.message;
  } finally {$("fill-mission").disabled=false;}
};
$("run-mission").onclick=async()=>{
  const status=$("mission-status");
  if (running) {status.textContent="Wait for the current propagation or cancel it first.";return;}
  try {
    if (!$("design").reportValidity()) return;
    design();
    if (missionPlan.target) {
      if (orbit.e>1e-7) throw Error("Choose a circular parking orbit before running the transfer.");
      put("burn-mode","hohmann"); burnMode(); maneuver();
      const arrival=burn, summary=$("burn-results").innerHTML;
      const worked=workedSections.get("burn");
      put("input-mode","eci"); showInputMode();
      put("position",arrival.final.r.join(", "));put("velocity",arrival.final.v.join(", "));
      put("epoch",new Date(epoch+arrival.time*1000).toISOString().slice(0,23));
      const fromAlt=$("from-alt").value, fromInc=$("from-inc").value;
      design();
      put("from-alt",fromAlt);put("from-inc",fromInc);
      $("burn-results").innerHTML=summary;
      burn=arrival;
      $("load-arrival").remove();
      workedSection("burn",worked.title,worked.rows,worked.given);
      if (!arrival.overBudget) put("mass",Number(arrival.remaining.toFixed(6)));
      refreshForceRows();
      status.textContent=arrival.overBudget?"Transfer exceeds fuel budget. Target simulation uses the configured mass as an independent scenario.":"Transfer calculated. Arrival state and remaining mass loaded.";
    } else status.textContent="Applied the reviewed orbit.";
    $("run-mission").hidden=true;
    if (missionPlan.days!==null) {
      openCalculator("propagation");
      await runPropagation();
    } else navigate("dashboard");
  } catch (e) {status.textContent=e.message;}
};

const catalog=new Map(satelliteExamples.map(row=>[row.NORAD_CAT_ID,row]));
const sources=new Map();
function satelliteName(row) {
  const prefix=({20580:"Hubble · ",55268:"GPS · "})[row.NORAD_CAT_ID]||"";
  return prefix+row.OBJECT_NAME;
}
function showSatellite() {
  const id=$("catalog-id").valueAsNumber, row=catalog.get(id);
  $("track-sat").disabled=!row;
  $("sat-data").replaceChildren();
  if (!row) {
    $("catalog-status").textContent="Refresh this ID to fetch its elements.";
    return;
  }
  $("catalog-status").textContent=satelliteName(row)+" · "+(sources.get(id)??"Bundled CelesTrak snapshot")+" · Epoch "+row.EPOCH+" UTC";
  const age=Math.floor((Date.now()-Date.parse(row.EPOCH.replace(/Z?$/,"Z")))/86400000);
  if (age>=3) $("catalog-status").textContent+=" · Elements are "+age+" days old. Refresh before tracking near the current time.";
  const rec=satellite.json2satrec(row);
  const raw=satellite.sgp4(rec,0);
  if (!raw?.position) return;
  const o=K.elements({r:Object.values(raw.position),v:Object.values(raw.velocity)});
  $("sat-data").innerHTML=table([
    ["Perigee altitude (km)",fmt(o.rp-RE),fmt(orbit.rp-RE),fmt(o.rp-orbit.rp)],
    ["Apogee altitude (km)",fmt(o.ra-RE),orbit.ra?fmt(orbit.ra-RE):"—",orbit.ra?fmt(o.ra-orbit.ra):"—"],
    ["Inclination",deg(o.i),deg(orbit.i),deg(o.i-orbit.i)],
    ["Eccentricity",fmt(o.e,7),fmt(orbit.e,7),fmt(o.e-orbit.e,7)]
  ],["At each orbit’s epoch","SGP4 satellite","Applied orbit","Difference"]);
}
function selectSatellite(row) {
  put("catalog-id",row.NORAD_CAT_ID);
  put("catalog",row.NORAD_CAT_ID);showSatellite();
}
for (const row of satelliteExamples) $("catalog").add(new Option(satelliteName(row),row.NORAD_CAT_ID));
$("catalog").add(new Option("Other NORAD ID",""));
$("catalog").onchange=()=>{
  put("catalog-id",$("catalog").value);showSatellite();
};
$("catalog-id").oninput=()=>{
  const id=$("catalog-id").valueAsNumber;
  put("catalog",catalog.has(id)?id:"");showSatellite();
};
$("fetch-sat").onclick=async()=>{
  const id=$("catalog-id").valueAsNumber;
  if (!Number.isInteger(id)||id<1||id>999999999) { $("catalog-status").textContent="Enter a valid NORAD ID.";return; }
  $("fetch-sat").disabled=true;
  $("catalog-status").textContent="Fetching GP elements…";
  try {
    const key="sfd-gp-"+id;
    let saved;
    try {saved=JSON.parse(localStorage.getItem(key));} catch {}
    const fresh=saved&&Date.now()-saved.time<2*3600000;
    if (!fresh) {
      const response=await fetch("https://celestrak.org/NORAD/elements/gp.php?CATNR="+id+"&FORMAT=JSON",{signal:AbortSignal.timeout(18000)});
      if (!response.ok) throw Error("HTTP "+response.status);
      const [row]=await response.json();
      if (Number(row?.NORAD_CAT_ID)!==id || !Number.isFinite(satellite.json2satrec(row).jdsatepoch)) throw Error("No usable elements for this ID.");
      saved={row,time:Date.now()};
      try {localStorage.setItem(key,JSON.stringify(saved));} catch {}
    }
    if (!catalog.has(id)) $("catalog").add(new Option(satelliteName(saved.row),id));
    catalog.set(id,saved.row);sources.set(id,(fresh?"Cached":"Fetched")+" "+new Date(saved.time).toISOString());
    if ($("catalog-id").valueAsNumber===id) selectSatellite(saved.row);
  } catch (e) {
    if ($("catalog-id").valueAsNumber===id) {
      showSatellite();$("catalog-status").textContent+=" · Refresh failed. "+e.message;
    }
  } finally {$("fetch-sat").disabled=false;}
};
$("track-sat").onclick=()=>{
  try {
    const row=catalog.get(n("catalog-id")), rec=satellite.json2satrec(row);
    const date=Date.parse(row.EPOCH.replace(/Z?$/,"Z"));
    const start=$("catalog-time").value==="now"?Date.now():date;
    const at=t=>{
      const result=satellite.sgp4(rec,((start-date)/1000+t)/60);
      if (!result?.position) throw Error("SGP4 cannot propagate these elements. Refresh the record.");
      return {r:Object.values(result.position),v:Object.values(result.velocity)};
    };
    const period=DAY/row.MEAN_MOTION;
    const samples=Array.from({length:481},(_,j)=>{
      const t=j*period/480;
      return {t,...at(t)};
    });
    put("input-mode","eci");showInputMode();
    put("position",samples[0].r.join(", "));put("velocity",samples[0].v.join(", "));
    put("epoch",new Date(start).toISOString().slice(0,23));
    design();
    view.sgp={name:satelliteName(row),at};
    view.nominal=samples;
    view.exitManeuver();
    document.querySelector(".viewer").scrollIntoView({block:"center"});
    view.play();
  } catch (e) {$("catalog-status").textContent=e.message;}
};
selectSatellite(satelliteExamples[0]);
document.addEventListener("orbit-applied",showSatellite);

function downloadFile(name,url) {
  const link=document.createElement("a");
  link.download=name;link.href=url;link.click();
}
$("report-pdf").onclick=printMissionReport;
$("export-state").onclick=()=>{
  const csv=["epoch_utc,x_km,y_km,z_km,vx_km_s,vy_km_s,vz_km_s,a_km,e,i_deg,raan_deg,argp_deg,nu_deg",
    [new Date(epoch).toISOString(),...initial.r,...initial.v,Number.isFinite(orbit.a)?orbit.a:"",orbit.e,orbit.i/RAD,
      orbit.hasNode?orbit.O/RAD:"",orbit.hasPeri?orbit.w/RAD:"",orbit.f/RAD].join(",")].join("\n");
  downloadFile("sfd-initial-state.csv","data:text/csv;charset=utf-8,"+encodeURIComponent(csv));
};
$("export-history").onclick=exportCsv;
$("export-plot").onclick=()=>downloadFile("sfd-orbit.png",$("orbit-canvas").toDataURL());
$("export-chart").onclick=()=>{
  $("comparison-detail").open=true;drawComparison();
  downloadFile("sfd-comparison.png",$("comparison-canvas").toDataURL());
};
new MutationObserver(()=>{
  $("export-history").disabled=$("export-chart").disabled=$("export").disabled;
}).observe($("export"),{attributes:true,attributeFilter:["disabled"]});
