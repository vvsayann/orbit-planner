# AI-Powered Spacecraft Orbit Design and Mission Planning Platform

Working guide: how it works and how to build it.

## 1. What it does

The user types a request or fills in a form. The app designs the orbit, plans the manoeuvres, propagates it with perturbations and plots the results.

Example: *"Take my 300 km, 28.5° parking orbit to a 700 km sun-synchronous orbit and show 1 year of evolution."*

**Scope:** Earth-centred orbits, impulsive burns, engineering-level accuracy. It is not flight-qualified software.

## 2. How data flows

```
Text request ──> Local LLM (Ollama) ──┐
                                      ├──> MissionSpec (validated)
Input forms ──────────────────────────┘          │
                                                 v
                                 Orbit design  (elements)
                                                 │
                                 Manoeuvres    (ΔV, fuel, burn times)
                                                 │
                                 Propagator    (state vs time)
                                                 │
                                 Plots, tables, CSV export
```

**Key rule:** the LLM only converts words into parameters. All numbers come from your Python code.

## 3. Folder structure

```
orbit-platform/
├── app.py                 Streamlit interface
├── core/
│   ├── constants.py
│   ├── twobody.py         elements, state vectors, energy, period
│   ├── kepler.py          Kepler's equation, time of flight
│   ├── design.py          orbit types
│   ├── maneuvers.py       ΔV and fuel
│   ├── ephemeris.py       Sun and Moon positions
│   ├── perturbations.py   J2, drag, third body, SRP
│   └── propagator.py      numerical integration
├── ai/
│   ├── schema.py          MissionSpec
│   └── parser.py          text to MissionSpec
├── viz/plots.py           3D orbit, ground track, element history
├── tests/
├── requirements.txt
└── README.md
```

## 4. Setup (Windows)

```
python -m venv .venv
.venv\Scripts\activate
pip install numpy scipy astropy plotly streamlit pydantic ollama numba pytest
```

Install Ollama from ollama.com, then:

```
ollama pull llama3.2:3b
```

Run the app with `streamlit run app.py` and the tests with `python -m pytest`.

## 5. Constants and units

Use **km, s, kg, radians** inside the code. Convert to degrees only in the interface.

| Symbol | Value | Meaning |
|---|---|---|
| μ | 398600.4418 km³/s² | Earth |
| Rₑ | 6378.137 km | Earth equatorial radius |
| J₂ | 1.08262668e-3 | Oblateness |
| ωₑ | 7.2921159e-5 rad/s | Earth rotation |
| μ☉ | 1.32712440018e11 km³/s² | Sun |
| μ☾ | 4902.800066 km³/s² | Moon |
| AU | 149597870.7 km | |
| P_sr | 4.56e-6 N/m² | Solar pressure at 1 AU |
| g₀ | 9.80665 m/s² | For the rocket equation |

Frame: Earth-centred inertial (ECI, J2000/GCRS).

## 6. Two-body problem and orbit determination

Equation of motion: **r̈ = −μ r / r³**

**State vectors to elements**

1. h = r × v
2. n = k̂ × h
3. e⃗ = [(v² − μ/r) r − (r·v) v] / μ
4. ε = v²/2 − μ/r, then a = −μ / 2ε
5. i = arccos(h_z / h)
6. Ω = arccos(n_x / n); if n_y < 0, Ω = 2π − Ω
7. ω = arccos(n·e⃗ / ne); if e_z < 0, ω = 2π − ω
8. ν = arccos(e⃗·r / er); if r·v < 0, ν = 2π − ν

Clip every arccos argument to [−1, 1].

**Special cases:** if e ≈ 0, ω is undefined (set ω = 0 and measure ν from the node). If i ≈ 0, Ω is undefined (set Ω = 0 and measure from the x axis).

**Elements to state vectors**

- p = a(1 − e²), r = p / (1 + e cos ν)
- Perifocal: r = r [cos ν, sin ν, 0], v = √(μ/p) [−sin ν, e + cos ν, 0]
- Rotate to ECI with R₃(Ω) R₁(i) R₃(ω), using active rotations

**Other outputs:** period T = 2π√(a³/μ), mean motion n = √(μ/a³), perigee a(1−e), apogee a(1+e).

## 7. Time of flight

1. True to eccentric anomaly: tan(E/2) = √((1−e)/(1+e)) · tan(ν/2)
2. Mean anomaly: M = E − e sin E
3. Advance: M = M₀ + n Δt, wrapped to 0–2π
4. Solve Kepler's equation by Newton's method:
   E ← E − (E − e sin E − M) / (1 − e cos E)
   Start at E = M if e < 0.8, otherwise π. Stop when the step is below 1e-10.
5. Convert E back to ν.

Time of flight between two anomalies is (M₂ − M₁)/n, adding T if negative. For hyperbolic orbits use M = e sinh F − F.

## 8. Orbit design

| Type | Defining rule |
|---|---|
| LEO circular | a = Rₑ + altitude, e = 0 |
| Sun-synchronous | choose i so the node drifts 360° per year |
| Geostationary | a ≈ 42164 km, e = 0, i = 0 |
| Molniya | a ≈ 26600 km, e ≈ 0.74, i = 63.4°, ω = 270° |
| Polar | i = 90° |
| Custom | user's six elements |

Sun-synchronous condition:

dΩ/dt = −(3/2) n J₂ (Rₑ/p)² cos i = 1.99106e-7 rad/s

Solve for i. At 700 km circular, i ≈ 98.2°.

Reject any design with perigee below about 120 km.

## 9. Manoeuvres

**Vis-viva:** v = √(μ (2/r − 1/a))

**Hohmann (circular r₁ to r₂)**

- aₜ = (r₁ + r₂)/2
- Δv₁ = |√(μ(2/r₁ − 1/aₜ)) − √(μ/r₁)|
- Δv₂ = |√(μ/r₂) − √(μ(2/r₂ − 1/aₜ))|
- Transfer time = π √(aₜ³/μ)

**Plane change:** Δv = 2v sin(Δi/2)

**Combined burn:** Δv = √(v₁² + v₂² − 2 v₁ v₂ cos Δi). Do it where speed is lowest.

**Fuel:** m_prop = m₀ (1 − exp(−Δv / (I_sp g₀))), with Δv in m/s.

**Version 1 sequence**

1. Burn 1 at perigee of the transfer orbit (raise or lower).
2. Burn 2 at arrival: circularise and change inclination together.
3. Report each burn's time, location, Δv and propellant.

For elliptical targets, RAAN changes and rendezvous, add a Lambert solver later. State clearly in the app which cases are not supported.

## 10. Perturbations

Total acceleration:

**a = a_twobody + a_J2 + a_drag + a_Sun + a_Moon + a_SRP**

Give each one an on/off switch.

### J2

With k = −(3/2) J₂ μ Rₑ² / r⁵:

- aₓ = k x (1 − 5z²/r²)
- a_y = k y (1 − 5z²/r²)
- a_z = k z (3 − 5z²/r²)

### Atmospheric drag

v_rel = v − ωₑ × r

a = −½ (C_d A / m) ρ |v_rel| v_rel × 1000

(A in m², m in kg, ρ in kg/m³, v in km/s. The 1000 gives km/s².)

Density: ρ = ρ₀ exp(−(h − h₀)/H), using the row with the largest h₀ below h.

| h₀ (km) | ρ₀ (kg/m³) | H (km) |
|---|---|---|
| 150 | 2.070e-9 | 22.523 |
| 200 | 2.789e-10 | 37.105 |
| 250 | 7.248e-11 | 45.546 |
| 300 | 2.418e-11 | 53.628 |
| 350 | 9.518e-12 | 53.298 |
| 400 | 3.725e-12 | 58.515 |
| 450 | 1.585e-12 | 60.828 |
| 500 | 6.967e-13 | 63.822 |
| 600 | 1.454e-13 | 71.835 |
| 700 | 3.614e-14 | 88.667 |
| 800 | 1.170e-14 | 124.64 |
| 900 | 5.245e-15 | 181.05 |
| 1000 | 3.019e-15 | 268.00 |

Check these against Vallado's exponential atmosphere table. Real density changes a lot with solar activity, so lifetime estimates are rough. Defaults: C_d = 2.2.

### Sun and Moon

a = μ₃ [ (r₃ − r)/|r₃ − r|³ − r₃/|r₃|³ ]

Get positions from `astropy.coordinates.get_body`. Do **not** call it inside the integrator. Compute hourly positions once, fit a cubic spline and use the spline.

### Solar radiation pressure

a = −ν P_sr (C_r A / m) (AU/d)² ŝ / 1000

ŝ is the unit vector from spacecraft to Sun and d is that distance. ν = 0 in shadow, otherwise 1. Cylindrical shadow: r·ŝ < 0 and |r − (r·ŝ)ŝ| < Rₑ. Default C_r = 1.5.

## 11. Propagation

- State: [x, y, z, vx, vy, vz]
- Solver: `scipy.integrate.solve_ivp`, method `DOP853`, rtol = 1e-9, atol = 1e-9
- Stop event: altitude below 100 km (re-entry)
- Save output every 60 s for short plots, and once per orbit or day for long histories
- Run in chunks (for example 5 days) so the app can show progress
- Long LEO runs are slow in plain Python. Speed up the force functions with numba after they are tested.

**Ground track**

- GMST (degrees) = 280.46061837 + 360.98564736629 × (JD − 2451545.0)
- Latitude (geocentric) = arcsin(z/r)
- Longitude = atan2(y, x) − GMST, wrapped to ±180°

## 12. AI layer

`ai/schema.py`

```python
from typing import Literal, Optional
from pydantic import BaseModel, Field

class MissionSpec(BaseModel):
    orbit_type: Literal["leo", "sso", "geo", "molniya", "polar", "custom"]
    altitude_km: Optional[float] = Field(None, ge=120, le=100000)
    inclination_deg: Optional[float] = Field(None, ge=0, le=180)
    eccentricity: Optional[float] = Field(None, ge=0, lt=1)
    duration_days: Optional[float] = Field(None, gt=0, le=730)
    initial_altitude_km: Optional[float] = None
    initial_inclination_deg: Optional[float] = None
```

`ai/parser.py`

```python
import ollama
from ai.schema import MissionSpec

SYSTEM = """Extract mission parameters from the request.
Use null for anything the user did not state. Do not calculate or guess.
Convert years to days (1 year = 365)."""

def parse_request(text: str, model: str = "llama3.2:3b") -> MissionSpec:
    reply = ollama.chat(
        model=model,
        messages=[{"role": "system", "content": SYSTEM},
                  {"role": "user", "content": text}],
        format=MissionSpec.model_json_schema(),
        options={"temperature": 0},
    )
    return MissionSpec.model_validate_json(reply.message.content)
```

Always show the extracted values in an editable form and ask the user to confirm before computing. If something required is missing, ask for it. If parsing fails, fall back to the form.

## 13. Interface

| Tab | Contents |
|---|---|
| Design | text box, form, spacecraft mass, area, C_d, C_r, I_sp, epoch |
| Orbit | elements, period, energy, state vectors, 3D view |
| Manoeuvres | burn table, total ΔV, fuel, burn locations on the 3D plot |
| Propagation | duration, perturbation switches, element histories |
| Ground track | map |
| Tools | state vectors to elements, time of flight |

Keep results in `st.session_state` so changing tabs does not rerun the propagation.

## 14. Testing

| Test | Expected |
|---|---|
| r = [−6045, −3490, 2500] km, v = [−3.457, 6.618, 2.533] km/s | a ≈ 8788 km, e ≈ 0.171, i ≈ 153.2° |
| elements → state → elements | same values |
| propagate one period, two-body only | returns to start |
| two-body only, 10 days | energy and h constant |
| Hohmann 300 km → GEO, coplanar | Δv ≈ 3.9 km/s |
| J2 only, 700 km SSO | RAAN drifts ≈ 0.986°/day |
| drag on, 300 km | semi-major axis falls |
| full model | compare with GMAT using the same settings |

Compare *averaged* RAAN drift, since the instantaneous value oscillates.

## 15. Schedule (11–25 December)

| Dates | Task |
|---|---|
| 11–12 | constants, two-body, tests |
| 13 | Kepler and time of flight |
| 14–15 | design and manoeuvres |
| 16–18 | perturbations and propagator |
| 19–20 | Streamlit interface and plots |
| 21–22 | AI parser |
| 23–24 | GMAT comparison, README |
| 25 | buffer and demo |

If time runs short, cut Molniya, Lambert and numba first. Keep the tests.

## 16. Limitations to state in your report

- Impulsive burns only
- Simple exponential atmosphere, no space weather
- Only J2 from Earth's gravity field
- Cylindrical shadow
- Constant spacecraft area (no attitude model)
- The LLM can misread a request, so the user confirms the inputs

## 17. References

- Curtis, *Orbital Mechanics for Engineering Students*
- Vallado, *Fundamentals of Astrodynamics and Applications*
- Bate, Mueller and White, *Fundamentals of Astrodynamics*
