# SFD Orbit Lab

Open [index.html](index.html) in a current desktop browser. The app runs offline without a server, account, or package installation. Keep the HTML, CSS, and JavaScript files in the same folder.

Start with the ISS-like example. Change the elements and select **Update orbit**. Drag the 3D plot, switch to the 2D orbital plane or ground track, and use the timeline to move the spacecraft. The match panel compares the initial orbit to six published nominal reference orbits and links to their sources.

Edit **Eccentricity e** to hold perigee fixed and calculate apogee. Changing perigee or semi-major axis holds eccentricity fixed. Changing apogee recomputes eccentricity and semi-major axis. The altitude inputs describe bound orbits with perigee at least 120 km and apogee up to 2,000,000 km.

The six element sliders apply the orbit as you drag. Use **Layers** to toggle the spacecraft, trail, planes, vectors, apsides, nodes and angle arcs. Arrow lengths are illustrative. For circular and equatorial cases, the viewer uses the available reference directions and omits undefined geometry.

In **3D**, turn on **Follow satellite** to keep the spacecraft centered. **Fixed ECI** pans from a constant orientation relative to the stars. Earth's texture turns with Greenwich mean sidereal time (GMST). Enable **Layers → Prime meridian** to trace the 0° longitude line in gold. **Chase** turns with the spacecraft and keeps it on the near side of Earth, including after large changes to the orbital plane. From this moving camera a geostationary satellite sees nearly the same face of Earth while the inertial axes move across the screen. Drag to adjust the angle, scroll to zoom, or use **Reset camera** to restore the tracking angle. In **2D**, following centers the spacecraft in the orbital plane.

## Stars and local sky

**Stars** opens the sky controls. The default catalog background follows the camera direction. **My local sky** uses manual latitude and longitude or a one-time location request after you press **Use my location**. Use positive values for north and east. The simulator keeps those fields in the page and sends no coordinates to a star service. If the browser blocks location access, enter coordinates manually.

**Live** uses the device clock, including when orbital playback is paused. **Simulation UTC** uses your orbit epoch plus elapsed simulation time. **Sky below satellite** uses the simulated ground point and simulation time. Both local backgrounds show the overhead part of the sky with north up and east left, independently of the orbit camera. **Open sky chart** shows the full sky down to the horizon, including bright star labels.

Positions follow the [US Naval Observatory’s horizontal coordinate conventions](https://aa.usno.navy.mil/faq/alt_az) using approximate mean sidereal time and fixed J2000 catalog directions. The display omits proper motion, precession corrections, atmospheric refraction and actual viewing conditions. Positions are computed locally. The display includes stars above the geometric horizon even during daylight.

The adapted catalog in `star-data.js` is derived from [HYG v4.0 by David Nash / Astronexus](https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT) and distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). It includes 5,070 entries through magnitude 6, excludes the Sun, converts right ascension to degrees, rounds coordinates, and retains magnitude, color index and available proper names.

Use **Orbit transfer** or **Impulse** above the viewer, select a maneuver, then choose **Simulate maneuver**. The timeline follows the spacecraft through each two-body coast and instantaneous velocity change. Select B1, B2, or B3 to inspect a burn and the projected Δv arrow. The time before T+0 previews the approach to the first burn. Playback compresses each phase independently to keep short legs visible. The slider and elapsed time use physical mission time. The 3D globe uses [NASA’s Blue Marble mosaic](https://svs.gsfc.nasa.gov/2915/) with illustrative lighting.

## Coverage of the SFD brief

| Topic | Where to find it |
| --- | --- |
| Orbit design | Initial orbit. Enter apsides and three orientation angles plus the starting anomaly. Presets include LEO, polar, sun-synchronous, GEO, and Molniya. The mission description field recognizes common orbit types, altitudes, inclinations, and durations and fills editable inputs. |
| Two-body problem | State vectors, vis-viva, escape and circular speeds, radial and transverse speeds, flight path angle, gravity, energy, angular momentum, eccentricity vector, orbital elements, mean motion, and period. |
| Orbit determination | Enter one ECI position and velocity pair or three coplanar ECI positions for Gibbs reconstruction at the middle observation. |
| Time of flight | Compute flight time between anomalies or the state after a specified interval. Handles elliptic and circular motion, hyperbolic motion, and the parabolic limit with Barker’s equation. |
| Impulsive maneuvers | Hohmann and bi-elliptic circular transfers, combined circularization and plane changes, a plane change at a node, and an impulse in radial, transverse, and normal axes. Inspect burn positions, times, individual and total Δv, per-burn propellant, and final mass. |
| Rocket performance | Specific impulse, effective exhaust speed and thrust, thrust-to-weight, mass ratio, propellant fraction, required and available Δv, ideal burn time, and propellant feasibility. |
| Perturbations | Toggle J₂, drag, solar/lunar third-body gravity, and solar radiation pressure. Inspect the force equations, initial acceleration vectors, density and secular J₂ rates. |
| Long-term propagation | Enter up to 730 days, examine the osculating element history and opening ground track, and export sampled UTC states and elements to CSV. |

## ECI axes and ground track

The **3D** and **2D** views show the Earth-centered inertial axes in red (X), green (Y) and blue (Z). Turn them on or off under **Layers → ECI axes**. The axes stay fixed in inertial space as Earth rotates. The 2D view projects the same axes onto the starting orbital plane. A dashed arrow points away from the viewer. An axis seen end-on uses a dot toward the viewer or a cross away.

Choose **Ground track** for an Earth-fixed map. Click a point on the track to pause and jump to the nearest plotted sample. The solid path shows elapsed flight, the dashed path shows upcoming flight and the chevrons show direction. Use the controls above the map to show or hide approximate day/night shading, the geometric horizon footprint, ascending and descending equator crossings (AN and DN) and the coordinate grid.

For a complete bound orbit, the selector can display 1, 2, 3 or 5 revolutions. In a propagation run it sets the map window around the selected time, limited to the available data. Maneuver previews use their own timed flight legs. The map shows geocentric latitude, Earth-fixed longitude, ground speed, heading and Greenwich mean sidereal time (GMST). The time above the map uses UTC. Ground speed measures motion of the sub-satellite point along the spherical surface. The regular speed readout measures the satellite’s inertial speed.

Open **Ground track parameters & equations** beneath playback for Julian date, Earth-fixed position, latitude limits, longitude shift per orbit, footprint radius and the equations behind the readouts. Heading is measured clockwise from north and is undefined at the poles or when the ground point is stationary. Footprint coverage assumes a clear line of sight down to 0° elevation.

## Orbit forecast

Choose **Orbit forecast** under **Satellite match**. The forecast uses the applied orbit, even when its closest nominal satellite has a different orbit. The turquoise point marks the predicted position at a fixed time after the UTC orbit epoch. Enter minutes, hours or days and click **Show position**. Switch to **Ground track** for the sub-satellite point, or expand **Vectors** for position and velocity. Click **Satellite match** to close the forecast and remove the point.

- **Future position** uses the selected perturbation settings for up to 730 days. It reuses a matching propagation when available. Tracking an explorer satellite uses SGP4 instead. During a maneuver preview the time is measured from mission T+0 and the forecast follows the displayed burn sequence.
- **First impulsive reboost** estimates when drag reduces the semi-major axis by the chosen amount, initially 5 km. Choose a limit that matches your mission. It measures loss of orbital energy independently of altitude variations around an ellipse. Circular examples also show the ideal two-impulse Δv to raise the orbit back to its initial radius when the lower orbit is within the transfer calculator’s range.
- **Lifetime without burns** estimates orbital decay to a 100 km threshold. During a maneuver preview both estimates start at the final burn. No additional burns are assumed. The calculation excludes hardware failures, fuel depletion and other station-keeping requirements.

Use **Edit drag inputs** for mass, effective area, drag coefficient and the drag switch. These are scenario settings, including when a satellite is selected in the explorer. The model averages the drag contributions to semi-major axis and eccentricity over each orbit using Gauss’ equations, a co-rotating atmosphere and fixed orbital orientation. For rapid decay it integrates the first passes directly. The forecast stops at 25 years and excludes orbits with perigee above the 1,000 km atmospheric table. Dates are educational estimates. See [ESA’s discussion of atmospheric variability](https://reentry.esoc.esa.int/home/link).

## Try a complete mission

1. Open **Mission assistant** and click **Example**, then **Fill inputs**. This sets a 300 km parking orbit at 98.2° and a 700 km sun-synchronous destination with a 365-day propagation.
2. Review the parking orbit, target, rocket parameters, mission duration and force selections. **Run reviewed mission** computes the transfer, loads the arrival state, and propagates it. A full year can take a while. Use **Cancel** to stop integration. If the transfer exceeds the fuel budget, the destination is simulated independently with the configured mass.
3. Scrub the time bar to compare the blue two-body and orange perturbed orbits. The animation interpolates position and velocity between accepted integration steps. The chart and CSV use a smaller set of samples. **Two-body vs perturbed propagation** plots separation, semi-major axis, RAAN and other quantities.
4. Open **Learning** and expand any result to see its formula, numerical substitution and explanation. Use **Reports** to print or save a PDF and export state data, history, trajectory and comparison plots.

The default offline assistant classifies orbit types and reads explicit values and units with a limited vocabulary. A month means 30 days and a year means 365 days. An optional **Local Ollama** setting sends the description to a separately installed model at `http://127.0.0.1:11434`. The server must accept requests from the browser origin and support structured responses. In both modes the numerical engine calculates the orbit after review.

## Maneuver experiments

**Maneuvers** compares Hohmann and bi-elliptic transfers by total Δv, flight time and propellant for the selected or suggested intermediate altitude. The ranking applies only to these candidates. Different inclinations combine the plane change with an apsis burn. The before-and-after table shows the resulting elements.

**Phasing and rendezvous** places a target on the same circular orbit, ahead for positive lead angles. Change the number of phasing revolutions to vary the cost and time. The calculation rejects phasing orbits below 120 km. **Escape trajectory** sets a transverse departure velocity at the current position. Set excess speed to zero to see the parabolic limit.

## Satellite explorer

Choose one of 12 bundled examples or enter a NORAD catalog ID. **Refresh from CelesTrak** requests [GP data](https://celestrak.org/NORAD/documentation/gp-data-formats.php) online and reuses a successful response for two hours when browser storage is available. Check the displayed element epoch. Old elements can produce substantial position errors.

**Track with SGP4** predicts one revolution starting at the element epoch or current UTC. These are estimates, not telemetry. The comparison table uses each orbit’s own epoch. The SGP4 states use the TEME frame. The educational calculators treat an imported TEME state as approximately inertial without a precise frame transformation. SGP4 uses [satellite.js](https://github.com/shashwatak/satellite-js) v6.0.1, distributed under the [MIT license](LICENSE.md).

## Modeling choices

The calculation engine uses km, s, kg, and radians. It treats the input epoch as UTC and uses an Earth-centered inertial frame with a fixed J2000-like equator. The two-body solver uses anomaly equations. Perturbed propagation uses an adaptive Dormand–Prince 5(4) integrator. The integrator stops at 100 km altitude. Ground coordinates use a spherical Earth and Greenwich mean sidereal time.

The force model uses one Earth gravity harmonic, an exponential co-rotating atmosphere, approximate hourly Sun and Moon positions with cubic interpolation, constant spacecraft properties, and a cylindrical eclipse. Orbit histories are educational estimates. The reference overlay aligns the reference shape using the input orientation. The transfer tools model impulsive burns and circular target orbits with a common line of nodes. The description parser recognizes a constrained vocabulary locally.

The ground-track base map uses public-domain [Natural Earth 1:110m land polygons](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/).

## Verification

Run `node --test orbit.test.cjs` from this folder. The suite exercises the guide’s reference state vector, round trips, two-body invariants, GEO transfer, SSO node drift, drag decay, combined forces, and the reentry threshold.

## Optional analysis panels

- **Worked calculations and report** shows formulas, substitutions, and results for the active case and most recent successful calculations. **Print one-page report** opens the browser print dialog for paper or PDF. Run propagation before printing to include the comparison chart.
- **Two-body vs perturbed propagation** plots the configured propagation and a point-mass two-body baseline from the same initial state, epoch, and sample times. For an SSO example, enable only J₂, propagate for several days, and select RAAN. For a drag example, enable only drag and select semi-major axis.
- **GMAT benchmark** replays two published [Stanford NAV Lab LuPNT test cases](https://github.com/Stanford-NavLab/LuPNT/tree/main/cpp/test/gmat) using GMAT R2022a state vectors. The panel compares Earth point-mass and Earth point-mass plus J₂ results at about 1.5 orbital periods. For a fresh point-mass run, open `sfd-gmat-benchmark.script` in GMAT, run it, and import the resulting `sfd-gmat-benchmark.txt` report. The panel checks the report’s initial Cartesian state and elapsed time.
- **Compare top three matches** in the satellite panel shows altitude and inclination differences for the three closest nominal entries.
