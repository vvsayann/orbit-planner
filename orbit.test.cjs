const {test} = require("node:test");
const assert = require("node:assert/strict");
const o = require("./orbit.js");
const {RAD, RE, DAY, norm, sub} = o;

function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual-expected)<tolerance, `Expected ${expected} ± ${tolerance}, received ${actual}`);
}
const options = {epoch:Date.UTC(2026,11,11),mass:500,area:3,cd:2.2,cr:1.5,flags:{}};
const ellipse = o.state(o.fromApsides(400,1100,51.6*RAD,24*RAD,83*RAD,42*RAD));

test("state and element round trips, including singular circular orbits",()=>{
  const e=o.elements(ellipse);
  for (const [actual,expected] of [[e.rp-RE,400],[e.ra-RE,1100],[e.i/RAD,51.6],
    [e.O/RAD,24],[e.w/RAD,83],[e.f/RAD,42]]) close(actual,expected,1e-7);
  for (const i of [0,90,180]) {
    const s=o.state(o.fromApsides(400,400,i*RAD,.78,.91,1.21));
    const r=o.state(o.elements(s));
    close(norm(sub(s.r,r.r)),0,1e-8);
    close(norm(sub(s.v,r.v)),0,1e-10);
  }
});

test("reference state vector and Gibbs reconstruction",()=>{
  const e=o.elements({r:[-6045,-3490,2500],v:[-3.457,6.618,2.533]});
  close(e.a,8788.08,.02); close(e.e,.171211,1e-6); close(e.i/RAD,153.2492,.0001);
  const x=7000*Math.sqrt(3)/2;
  const gibbs=o.gibbs([7000,0,0],[x,3500,0],[3500,x,0]);
  close(norm(gibbs.v),o.circular(7000),1e-10);
});

test("Kepler propagation and time of flight on all conic types",()=>{
  const e=o.elements(ellipse);
  close(norm(sub(o.advance(e,e.period).r,ellipse.r)),0,1e-8);
  const c=o.elements(o.state(o.fromApsides(400,400,0)));
  close(o.flight(c,0,Math.PI/2).time,c.period/4,1e-8);
  close(o.flight(c,350*RAD,10*RAD,1).time,c.period*(1+20/360),1e-8);
  for (const speed of [Math.sqrt(2*o.MU/7000),12]) {
    const q=o.elements({r:[7000,0,0],v:[0,speed,0]});
    const {time}=o.flight(q,0,30*RAD);
    close(norm(sub(o.advance(q,time).r,o.state(q,30*RAD).r)),0,1e-7);
  }
});

test("impulsive transfer and sequential propellant",()=>{
  const burns=o.transfer(300,35786,0,0);
  const dvs=burns.map(b=>o.combined(b.before,b.after,b.turn));
  close(dvs[0]+dvs[1],3.9,.04);
  close(o.combined(7,7,30*RAD),14*Math.sin(15*RAD),1e-10);
  const first=o.fuel(500,dvs[0],320), second=o.fuel(500-first,dvs[1],320);
  close(first+second,o.fuel(500,dvs[0]+dvs[1],320),1e-10);
});

test("ten-day two-body energy and angular momentum conservation",async()=>{
  const result=await o.propagate(ellipse,10*DAY,options);
  const original=o.elements(ellipse), final=o.elements(result.rows.at(-1));
  close(original.energy,final.energy,1e-9);
  close(norm(original.h),norm(final.h),1e-7);
});

test("J2 drift, drag decay, combined force endpoint, and reentry threshold",async()=>{
  const sso=o.state(o.fromApsides(700,700,o.sso(700)));
  const b=await o.propagate(sso,10*DAY,{...options,flags:{j2:true}});
  const drift=o.signed(o.elements(b.rows.at(-1)).O-o.elements(sso).O)/RAD/10;
  close(drift,.986,.012);
  const low=o.state(o.fromApsides(300,300,45*RAD));
  const d=await o.propagate(low,2*DAY,{...options,flags:{drag:true}});
  assert.ok(o.elements(d.rows.at(-1)).a<o.elements(low).a);
  const p=await o.propagate(sso,DAY,{...options,flags:{j2:true,sun:true,moon:true,drag:true,srp:true}});
  close(p.rows.at(-1).t,DAY,1e-8);
  const r=await o.propagate({r:[RE+105,0,0],v:[-.5,7,0]},1800,options);
  assert.ok(r.reentry);
  close(norm(r.rows.at(-1).r)-RE,100,1e-6);
});
