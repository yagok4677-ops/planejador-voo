# Decisões tomadas durante a construção (etapas 1–12)

Cada linha: o que foi decidido — por quê — o que custa se estiver errado.

## Decisões
- scaffold Vite by hand in Task 1 — non-interactive — none.
- each task adds the pt.ts keys it uses — keeps t single source — none.
- Task 3 creates tests/helpers/geo.ts (quadradoDeLado(sideM, center), gravataBorboleta, distM) reused by 4–6 — DRY — none.
- speed cap enforced in buildMission (Task 5) — single gate — none.
- add jsdom dev dep in Task 8 — needed — none.
- execute Tasks 1–11; stop before 12 (needs user KMZ) and 13 (publish/field test) — external deps — none.
- UI shows batteries = splitPath(...).length (missionStats.batteries is an estimate) — consistency — wrong count shown if missed (T9 must apply).
- Task 6 adds partBudgetWarnings(parts,p,takeoff,cam) flagging parts whose minutes+legs > batteryMinutes; T9 warns, T12 blocks export — drone safety — none.
- export path (T12) must always re-run buildMission + safety on the mission — imported files can carry speed 50 — safety.
- stats polygon only in area/gradeDupla — avoids stale area — none.
- AGL notice on any unknown point elevation (stricter) accepted — fail closed — none.
- Task 10 owns segment sampling — preview is where groundElevM exists; T12 export block must call the same sampled check — safety — none.
- preview time = Números + climb/descent time (deviation accepted); carry: add vertical climb/descent time to missionStats/splitPath/partBudgetWarnings in final fix wave — battery estimates ~19 s/part optimistic — low.
- T12 export MUST call heightWarnings + sampledClearanceWarnings + partBudgetWarnings on a fresh buildMission and block — carry into T12 dispatch.
- fix wave covers Important 1–5 + minors (Tempo total, batteries field, imported takeoff null → auto, photo interval warning, deferred addLayer error) — all cheap, safety-relevant — none.
- climb/descent rate assumed 3 m/s (MINI5PRO.climbMs, "A CONFIRMAR") — conservative vs drone max ~5 m/s; if real mission climb is slower, battery still optimistic — medium.
- battery minutes configurable 5–30, default 20 (Configurações, saved on device) — 20 sits below the rated time — low.
- min photo interval assumed 2 s ("A CONFIRMAR" with EXIF/field) — warning only, not a block — low.
- Important 6 (terrain detail by zoom; leg model must match KMZ fly-to/finish/transit ≤10 m/s; export check independent of preview; auto takeoff on checklist) → carried into Task 12 brief — wrong model would show a different path than flown — high, must be checked in T12 review.
- default speed stays 5 m/s with photo-interval warning visible (2 s interval unconfirmed) — revisit after EXIF/field — low.
- park residual minors from final re-review into Task 12 carry: groundCheck.clear() on r.error/!be/!v.ok rebuild paths (stale "OK"); Comprimento = sum of parts or label "Comprimento da rota"; pass climbMs from getLimits to pathDurationSec; try/catch on settings localStorage.setItem; NaN segment parity — export gate does not rely on the Números "OK" line, so stale OK cannot release an export — low.
- keep this plan's workspace (not deleted) because Tasks 12–13 are pending and the ledger carries their constraints — none.
- user has no real DJI Fly KMZ (2026-12-22). Build Task 12 from DJI's public WPML spec + public Mini 4 Pro DJI Fly samples; export shows a permanent "Formato não conferido com o seu drone" banner and a mandatory checklist item until a real sample is compared; droneEnumValue for Mini 5 Pro unknown — must be isolated in one constant — high (DJI Fly may reject or misread the file).
- photo interval stays 2 s pending reviewer + field check (FlyPath says 5 s for Mini 5 Pro) — if 5 s is real, area missions need ~1.6 m/s — medium.
- photos in área/gradeDupla stay timed-interval in DJI Fly (no per-point takePhoto — waypoint count); add param "Intervalo de fotos no DJI Fly" options 2/3/5 s (default 2 s, note "2 s só em 12 MP; em 50 MP use 5 s — A CONFIRMAR"); gate always blocks when speed > photoIntervalM / interval, message names the max speed; default área/gradeDupla speed = min(5, spacing/2) — wrong interval options cost re-test — medium.
- fix also minors 3 (document zoom check), 4 (guide + A CONFIRMAR on template height), 6 (literal XML fixture), 7 (takeoff-point item always), 8 (signal-lost RTH + RTH Preset items), 9 (generic error), 10 (note transit speed deviation; cap globalTransitionalSpeed at 5 m/s like FlyPath since that's the proven value) — cheap, safety — none.
- return-leg model (mission speed, last altitude) vs DJI goHome (RTH speed/altitude) stays a documented difference for field test — battery margin may differ — medium.
- park mode-switch edge (limit < 0.5 m/s → speed set below field min / 0 at 5 m, 95 %, 5 s) — fails closed via buildMission erroVelocidade and gate block; unrealistic params — low.

## Pendências pequenas adiadas
- Task 9: minor (deferred): <3 vertices only escapable by redraw button; stats role=alert re-announces; takeoff marker 32px <44px; import same id overwrites; device check pending; plannerSheet test no RED.
- Task 9: minor (deferred): replace() skips syncAutoTakeoff (carry to T10); invalid text kept after blur (spec); no button to re-enable auto takeoff.
- Task 10: minor (deferred): 1px lines visibility (check on device); idle O(n) elevation re-query; old route shown during 300ms debounce.
- Task 10: minor (deferred): deferred addLayer failure only console.error; idle runs full sampling (perf); UI must not imply obstacle (tree/mast) coverage — add note to export checklist/guide in T12.
- Task 11: minor (deferred): offline banner and install hint overlap; iPadOS desktop UA misses hint; in-app browsers may show hint; no navigateFallbackDenylist.
