// Educational drag-only forecast. Units match orbit.js (km, seconds and kg).
((root)=>{
  "use strict";
  const K=typeof module!=="undefined"?require("./orbit.js"):root.Orbit;
  const {MU,RE,W,DAY,TAU}=K;
  const horizon=25*365.25*DAY;

  // Integrate Gauss' element rates over eccentric anomaly. Weight each
  // sample by dM/dE so time spent away from perigee is represented.
  function rates(a,e,i,w,factor) {
    const p=a*(1-e*e), h=Math.sqrt(MU*p), beta=Math.sqrt(1-e*e);
    const ci=Math.cos(i), si=Math.sin(i), cw=Math.cos(w), sw=Math.sin(w);
    const samples=Math.min(8192,Math.max(48,Math.ceil(4*Math.sqrt(a*e))));
    let da=0,de=0;
    for (let j=0;j<samples;j++) {
      const E=TAU*(j+.5)/samples, x=Math.cos(E), weight=1-e*x, r=a*weight;
      const c=(x-e)/weight, s=beta*Math.sin(E)/weight;
      const vr=MU/h*e*s, vt=h/r-W*r*ci, vn=W*r*si*(cw*c-sw*s);
      const drag=-factor*K.density(r-RE)*Math.sqrt(vr*vr+vt*vt+vn*vn)*weight;
      const R=drag*vr, T=drag*vt;
      da+=2*a*a/h*(e*s*R+p/r*T);
      de+=(p*s*R+((p+r)*c+r*e)*T)/h;
    }
    return [da/samples,de/samples];
  }

  async function estimate(state,opts,loss,cancelled=()=>false) {
    const o=K.elements(state);
    if (!Number.isFinite(loss)||loss<=0) throw Error("Choose a positive loss in km.");
    if (!o.period) return {reason:"Open trajectory. There is no repeating orbit to maintain."};
    const cutoff=RE+100;
    if (o.rp<=cutoff) return {reason:"Perigee already crosses the 100 km limit. Review the orbit now."};
    if (!opts.flags.drag || !opts.area || !opts.cd)
      return {reason:"No drag modeled. Enable drag and set a positive area and drag coefficient to estimate decay."};
    const factor=500*opts.cd*opts.area/opts.mass;
    const result={lifetime:null,burn:null,horizon};
    if (o.rp-RE>1000+1e-7) return {reason:"Perigee is above the 1,000 km drag table. A drag-based lifetime or burn date would be unreliable here."};
    if (o.period>horizon) return {reason:"One orbital period exceeds the 25-year forecast window."};
    let a=o.a,e=o.e,t=0;
    const target=a-loss;
    const [initialRate]=rates(a,e,o.i,o.w,factor);
    result.daily=-initialRate*DAY;

    // Resolve fast decay directly when averaging over an orbit can hide
    // the first atmospheric pass or a very early maintenance crossing.
    if (o.rp-RE<190 || result.daily*o.period/DAY>Math.min(loss,5)) {
      const stop=Math.min(2*o.period,2*DAY);
      const direct=await K.propagate(state,stop,{...opts,flags:{drag:true}},undefined,cancelled);
      let prev=o.a;
      for (let j=1;j<direct.rows.length;j++) {
        const row=direct.rows[j], current=K.elements(row).a;
        if (current<=target && prev>target && result.burn===null) {
          const t0=direct.rows[j-1].t;
          result.burn=t0+(row.t-t0)*(prev-target)/(prev-current);
        }
        prev=current;
      }
      const last=direct.rows.at(-1);
      if (direct.reentry) return {...result,lifetime:last.t};
      ({a,e}=K.elements(last));
      t=last.t;
    }
    for (let step=0;t<horizon;step++) {
      if (cancelled()) throw Error("Forecast cancelled.");
      if (step>=5000) throw Error("Decay could not be resolved for these parameters.");
      const rp=a*(1-e);
      if (rp<=cutoff) {result.lifetime=t;break;}
      const [da,de]=rates(a,e,o.i,o.w,factor);
      if (!(da<0)) break;
      // Limit changes of perigee and orbit size, then take a midpoint step.
      const drp=(1-e)*da-a*de;
      const dt=Math.min(horizon-t,1/Math.max(Math.abs(drp),1e-30),
        Math.max(1,.012*a*e)/(-da));
      const [dA,dE]=rates(a+da*dt/2,Math.max(0,e+de*dt/2),o.i,o.w,factor);
      const nextA=a+dA*dt, nextE=Math.max(0,e+dE*dt), nextRp=nextA*(1-nextE);
      const fraction=nextRp<=cutoff?(rp-cutoff)/(rp-nextRp):1;
      if (result.burn===null && nextA<=target && (a-target)/(a-nextA)<fraction)
        result.burn=t+dt*(a-target)/(a-nextA);
      if (nextRp<=cutoff) {result.lifetime=t+dt*fraction;break;}
      a=nextA; e=nextE; t+=dt;
    }
    return result;
  }
  if (typeof module!=="undefined") module.exports={estimate}; else root.OrbitDecay={estimate};
})(globalThis);
