"use strict";

(()=>{
  const panel=$("forecast"), toggle=$("forecast-toggle");
  let timer, positionVersion=0, decayVersion=0;
  const utc=(start,t)=>new Date(start+t*1000).toISOString().slice(0,19).replace("T"," ")+" UTC";
  const eventDate=(start,t)=>new Date(start+t*1000).toLocaleDateString("en-GB",
    {timeZone:"UTC",day:"numeric",month:"short",year:"numeric"});
  const timeLabel=t=>t>=365.25*DAY?fmt(t/(365.25*DAY),1)+" years":
    t>=DAY?fmt(t/DAY,t<10?2:1)+" days":duration(t);
  const coordinate=(x,pos,neg)=>fmt(Math.abs(x),3)+"°"+(x<0?neg:pos);
  function clearPosition() {
    positionVersion++;
    $("future-output").hidden=true;
    $("future-status").textContent="";
    if (view.forecast) {view.forecast=null;view.paint();}
  }
  function compatible(opts) {
    const old=history?.opts;
    return old && ["epoch","mass","area","cr","cd"].every(k=>old[k]===opts[k]) &&
      Object.keys(opts.flags).every(k=>old.flags[k]===opts.flags[k]);
  }

  async function predict() {
    clearPosition();
    const id=positionVersion, cancelled=()=>id!==positionVersion;
    const status=$("future-status");
    try {
      const t=n("future-offset")*Number($("future-unit").value);
      if (t>730*DAY) throw Error("Choose an interval of at most 730 days.");
      let state, model, frame="ECI";
      if (view.burn) {
        if (t>view.end) throw Error("Maneuver preview ends at "+duration(view.end)+". Load the post-burn orbit for a later forecast.");
        const phase=view.burn.phases.findLast(p=>p.start<=t);
        state=K.advance(phase.orbit,t-phase.origin);
        model="Maneuver · "+phase.name;
      } else if (view.sgp) {
        state=view.sgp.at(t); frame="TEME";
        model="SGP4 · "+view.sgp.name+(t>3*DAY?" · Check the element age before extrapolating.":"");
      } else {
        const opts=propagationOptions();
        const forces=Object.keys(opts.flags).filter(k=>opts.flags[k]);
        model=forces.length?"Numerical · "+forces.map(k=>modelNames[k]).join(", "):"Two-body";
        if (t===0) state=initial;
        else if (view.result && compatible(opts) && t<=view.end)
          state=view.result.at?.(t)??K.advance(orbit,t);
        else if (view.result?.reentry && compatible(opts) && t>view.end)
          throw Error("The orbit reached 100 km at "+utc(epoch,view.end)+". Choose an earlier time.");
        else if (!forces.length && orbit.rp>=RE+100) state=K.advance(orbit,t);
        else {
          status.textContent="Calculating position…";
          const result=await K.propagate(initial,t,opts,p=>{
            if (!cancelled()) status.textContent="Calculating position · "+Math.round(p*100)+"%";
          },cancelled);
          state=result.rows.at(-1);
          if (result.reentry) throw Error("The orbit reached 100 km at "+utc(epoch,state.t)+". Choose an earlier time.");
        }
      }
      if (cancelled()) return;
      if (!Number.isFinite(norm(state.r)) || norm(state.r)<RE+100) throw Error("Position outside the model. Choose an earlier time.");
      const [lon,lat]=K.ground(state.r,epoch,t);
      status.textContent=model;
      $("future-utc").textContent=utc(epoch,t);
      $("future-coords").textContent=coordinate(lat,"N","S")+" · "+coordinate(lon,"E","W");
      $("future-speed").textContent=fmt(norm(state.r)-RE,2)+" km altitude · "+fmt(norm(state.v),4)+" km/s";
      $("future-vectors").textContent=frame+" position (km)\n"+vec(state.r,4)+"\nVelocity (km/s)\n"+vec(state.v,6);
      $("future-output").hidden=false;
      view.forecast={r:state.r,t,caption:"T+"+duration(t)};
      view.paint();
    } catch(e) {if (!cancelled()) status.textContent=e.message;}
  }

  async function maintenance() {
    const id=++decayVersion, cancelled=()=>id!==decayVersion;
    const status=$("decay-status");
    $("decay-output").hidden=true;
    $("decay-inputs").textContent="";
    status.textContent="Estimating orbital decay…";
    try {
      const loss=n("decay-loss"), opts=propagationOptions();
      const plan=view.burn, start=epoch+(plan?.time??0)*1000;
      const state=plan?.final??initial;
      opts.epoch=start;
      if (plan && !plan.overBudget) opts.mass=plan.remaining;
      const o=K.elements(state);
      const source=plan?"After final burn":view.sgp?"Explorer orbit · assumed properties":"Applied orbit · from epoch";
      $("decay-inputs").textContent=source+" · "+fmt(opts.mass,2)+" kg · "+fmt(opts.area,3)+" m² · Cᴅ "+fmt(opts.cd,3)+
        (plan?.overBudget?" · Fuel budget exceeded. Using configured mass for a hypothetical arrival.":"");
      const info=await OrbitDecay.estimate(state,opts,loss,cancelled);
      if (cancelled()) return;
      if (info.reason) {status.textContent=info.reason;return;}
      const {lifetime,burn}=info;
      status.textContent="Initial decay ≈ "+fmt(info.daily*1000,2)+" m/day";
      $("forecast-burn").textContent=burn!==null?"≈ "+timeLabel(burn):lifetime!==null?"Review now":"Beyond 25 years";
      let note=burn!==null?eventDate(start,burn)+" UTC · "+fmt(loss,4)+" km loss.":
        lifetime!==null?"The 100 km cutoff comes before the chosen loss. Reduce the allowed loss.":"The chosen loss is outside the forecast window.";
      if (burn!==null && o.e<1e-5 && o.a-loss>=RE+120) {
        const burns=K.transfer(o.a-loss-RE,o.a-RE,o.i,o.i);
        const cost=burns.reduce((sum,b)=>sum+Math.abs(b.after-b.before),0);
        note+=" Ideal two-burn return ≈ "+fmt(cost*1000,2)+" m/s.";
      }
      $("forecast-burn-detail").textContent=note;
      $("forecast-life").textContent=lifetime!==null?"≈ "+timeLabel(lifetime):"Beyond 25 years";
      $("forecast-life-detail").textContent=lifetime!==null?"100 km threshold around "+eventDate(start,lifetime)+" UTC.":"No 100 km crossing in the forecast window.";
      $("decay-inputs").textContent+=" · Drag-only estimate. Solar activity can shift these times.";
      $("decay-output").hidden=false;
    } catch(e) {if (!cancelled()) status.textContent=e.message;}
  }
  function refresh(delay=0) {
    clearTimeout(timer);
    clearPosition();
    decayVersion++;
    if (panel.hidden) return;
    $("future-label").textContent=view.burn?"Time after mission T+0":"Time after epoch";
    $("decay-output").hidden=true;
    $("decay-inputs").textContent="";
    $("decay-status").textContent="Updating…";
    timer=setTimeout(()=>{predict();maintenance();},delay);
  }
  toggle.onclick=()=>{
    panel.hidden=!panel.hidden;
    $("match-panel").hidden=!panel.hidden;
    toggle.setAttribute("aria-expanded",String(!panel.hidden));
    toggle.querySelector("span").textContent=panel.hidden?"Orbit forecast":"← Satellite match";
    toggle.lastElementChild.hidden=!panel.hidden;
    refresh();
    if (toggle.getBoundingClientRect().top<55) toggle.closest("aside").scrollIntoView({block:"start"});
  };
  $("future-form").oninput=clearPosition;
  $("future-form").onsubmit=event=>{event.preventDefault();predict();};
  $("decay-loss").oninput=maintenance;
  $("future-map").onclick=()=>{
    const mode=view.mode==="ground"?"3d":"ground";
    document.querySelector('[data-view="'+mode+'"]').click();
    document.querySelector(".viewer").scrollIntoView({block:"center"});
  };
  function updateMapLabel() {
    $("future-map").textContent=view.mode==="ground"?"3D orbit ↗":"Ground track ↗";
  }
  $("view-modes").addEventListener("click",updateMapLabel);
  $("forecast-settings").onclick=()=>openCalculator("propagation");
  document.addEventListener("trajectory-change",()=>refresh(150));
  $("prop-form").addEventListener("input",e=>{if (e.target.id!=="days") refresh(220);});
})();
