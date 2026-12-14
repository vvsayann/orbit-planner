const {test} = require("node:test");
const assert = require("node:assert/strict");
const o = require("./orbit.js");
const decay = require("./decay.js");
const {horizonAxes} = require("./sky.js");
const {RAD, RE, DAY, norm, sub} = o;

function close(actual, expected, tolerance) {
  assert.ok(Math.abs(actual-expected)<tolerance, `Expected ${expected} ± ${tolerance}, received ${actual}`);
}
const options = {epoch:Date.UTC(2026,11,11),mass:500,area:3,cd:2.2,cr:1.5,flags:{}};
const ellipse = o.state(o.fromApsides(400,1100,51.6*RAD,24*RAD,83*RAD,42*RAD));

test("local sky uses observer longitude, latitude and the selected clock",()=>{
  const epoch=Date.UTC(2000,0,1,12);
  const lon=79.53938163;
  const [west,north,up]=horizonAxes(0,lon,epoch,o);
  close(norm(sub(west,[0,-1,0])),0,1e-10);
  close(norm(sub(north,[0,0,1])),0,1e-10);
  close(norm(sub(up,[1,0,0])),0,1e-10);
  const pole=[0,0,1], tilted=horizonAxes(32,lon,epoch,o)[2];
  close(Math.asin(o.dot(pole,tilted))/RAD,32,1e-9);
  const sixHours=horizonAxes(0,lon,epoch+21600000,o)[2];
  close(norm(sub(sixHours,horizonAxes(0,lon+90.2464118415725,epoch,o)[2])),0,1e-9);
  close(o.dot(up,horizonAxes(0,lon-180,epoch,o)[2]),-1,1e-10);
});

test("ground track sidereal rotation, heading, footprint and pole conventions",()=>{
  const epoch=Date.UTC(2000,0,1,12), radius=RE+400;
  const east=o.groundParameters({r:[radius,0,0],v:[0,o.circular(radius),0]},epoch,0);
  close(east.jd,2451545,1e-10);
  close(east.gmst,280.46061837,1e-8);
  close(east.lon,79.53938163,1e-8);
  close(east.lat,0,1e-10);
  close(east.heading,90,1e-9);
  close(east.speed,RE*(o.circular(radius)/radius-o.W),1e-9);
  close(norm(east.ecef),radius,1e-8);
  close(radius*Math.cos(east.horizon),RE,1e-8);
  const polar=o.groundParameters({r:[0,0,radius],v:[7,0,0]},epoch,0);
  assert.equal(polar.polar,true);
  assert.equal(polar.heading,null);
  const geo=o.groundParameters({r:[42164,0,0],v:[0,42164*o.W,0]},epoch,0);
  close(geo.speed,0,1e-10);
  assert.equal(geo.heading,null);
});

test("ground speed matches the motion of the sub-satellite point",()=>{
  const q=o.elements(ellipse), t=1200, dt=.1;
  const positionAt=s=>o.groundParameters(o.advance(q,s),options.epoch,s);
  const subpoint=s=>o.mul(o.unit(positionAt(s).ecef),RE);
  close(positionAt(t).speed,norm(sub(subpoint(t+dt),subpoint(t-dt)))/(2*dt),1e-5);
});

test("orbit forecast matches a drag-only integration at the maintenance threshold",async()=>{
  const opts={...options,flags:{drag:true}};
  for (const apogee of [300,600]) {
    const s=o.state(o.fromApsides(300,apogee,51.6*RAD));
    const event=await decay.estimate(s,opts,5);
    assert.ok(event.burn>0 && event.lifetime>event.burn);
    const coast=await o.propagate(s,event.burn,opts);
    close(o.elements(s).a-o.elements(coast.rows.at(-1)).a,5,.1);
  }
});

test("drag forecast scales with area and separates the first burn from unmaintained lifetime",async()=>{
  const opts={...options,flags:{drag:true}};
  const s=o.state(o.fromApsides(400,400,51.6*RAD));
  const a=await decay.estimate(s,opts,5), b=await decay.estimate(s,opts,10);
  const larger=await decay.estimate(s,{...opts,area:6},5);
  assert.ok(a.burn<b.burn && b.burn<b.lifetime);
  close(a.lifetime,b.lifetime,1);
  close(a.burn,larger.burn*2,1);
  close(a.lifetime,larger.lifetime*2,1);
  assert.equal((await decay.estimate(s,opts,310)).burn,null);
  assert.match((await decay.estimate(s,options,5)).reason,/No drag/);
  assert.match((await decay.estimate(s,{...opts,area:0},5)).reason,/No drag/);
  assert.match((await decay.estimate({r:s.r,v:o.mul(s.v,1.6)},opts,5)).reason,/Open/);
  assert.match((await decay.estimate(o.state(o.fromApsides(35786,35786,0)),opts,5)).reason,/drag table/);
  assert.equal((await decay.estimate(o.state(o.fromApsides(800,800,.4)),opts,5)).lifetime,null);
});

test("very low orbit uses the first numerical atmospheric crossing",async()=>{
  const s=o.state(o.fromApsides(120,120,.4));
  const opts={...options,flags:{drag:true}};
  const out=await decay.estimate(s,opts,5);
  assert.ok(out.burn>0 && out.burn<out.lifetime && out.lifetime<o.elements(s).period);
  const check=await o.propagate(s,4500,opts);
  assert.ok(check.reentry);
  close(out.lifetime,check.rows.at(-1).t,2);
});

test("long playback follows the numerical orbit between chart samples",async()=>{
  const opts={...options,flags:{j2:true},playback:true};
  const result=await o.propagate(ellipse,5*DAY,opts);
  for (const row of [result.rows[0],result.rows[139],result.rows.at(-1)]) {
    close(norm(sub(result.at(row.t).r,row.r)),0,1e-8);
    close(norm(sub(result.at(row.t).v,row.v)),0,1e-10);
  }
  const t=7203.8;
  const check=await o.propagate(ellipse,t,{...opts,playback:false});
  close(norm(sub(result.at(t).r,check.rows.at(-1).r)),0,.002);
  close(norm(sub(result.at(t).v,check.rows.at(-1).v)),0,.00002);
});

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
