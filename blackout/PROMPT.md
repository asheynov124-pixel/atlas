# BLACKOUT — Antigravity build prompt (v2)

Paste everything below the line into Antigravity. Items in `[BRACKETS]` still need an answer.
Concept board (M0 reference): https://claude.ai/artifact/GKNG3JhM2T2v8zPp8TMtWD

---

```
/goal Build a playable VERTICAL SLICE of "BLACKOUT" (codename), an open-world supervillain game set in a photorealistic Midtown Manhattan, starting with a Sandbox mode for testing powers. This is a personal build for one player on one Mac. Quality over breadth: five powers that feel incredible beat fifteen that feel okay. Never trade quality for speed without asking me.

/teamwork

## 0. REFERENCE
The approved concept board is the visual target for UI, tone and controls: https://claude.ai/artifact/GKNG3JhM2T2v8zPp8TMtWD
Screens: Overview, Character creator, In-game HUD, Power wheel + Time, DualSense map. Match its palette (night black, concrete grey, sodium-vapor amber #F2A33A, laser red #FF2A3D, cop blue), type (Oswald display, Inter body, JetBrains Mono data) and layouts unless I approve a change.

## 1. THE GAME
The player is a fully customizable supervillain loose in a living, photoreal New York. Tone: gritty and dark: rain, sodium light, sirens, consequences. Violence is shown through consequences (fire, debris, panic, police response), not gore, unless I ask otherwise.
Milestone target: SANDBOX MODE: free roam, all starting powers, no missions, plus a debug menu to spawn NPCs, police and vehicles and to set time of day, weather and heat level.

## 2. PLATFORM & TECH (do not change without asking me)
- Machine: Mac, Apple Silicon [CHIP, e.g. M3 Pro] with [RAM] GB. Everything must run natively on this machine.
- Engine: [Unreal Engine 5 for macOS | Three.js + WebGPU in Chrome]. Before M1, write a one-page engine memo comparing the two on: visual ceiling on THIS Mac, how well you (an AI agent) can build and test it without me clicking through an editor, DualSense support on macOS, and the character pipeline. Recommend one; I decide.
  If Unreal: use editor automation (Python editor scripting and/or an Unreal MCP server) so you can build, run and screenshot without me. Prefer C++ and data assets over hand-wired Blueprints.
- City: Google Photorealistic 3D Tiles (via Cesium) for the five-borough skyline and long views, PLUS a hand-built HERO DISTRICT (Midtown: W 42nd–W 50th St, 5th–8th Ave, including Times Square) with walkable streets, real street furniture, enterable lobbies and destructible props. The scanned mesh is the backdrop; the hero district is the playground. Hide the seam with fog, rain and lighting.
- Known limits of the scanned tiles (design around them, don't fight them): present day only, frozen baked-in cars, soft at street level, not destructible, not enterable.
- Input: Sony DualSense (PS5 controller) over USB and Bluetooth on macOS. PlayStation glyphs (✕ ○ □ △) everywhere. Keyboard/mouse fallback. All controls remappable. Test rumble, adaptive triggers and the light bar on macOS in M1 and report what works.
- Performance: 60 fps at the Mac's native resolution with upscaling; never below 30 fps. Report measured numbers, not hopes.
- Spending: you may propose paid services or assets (Google Map Tiles, Cesium ion, marketplace assets, ElevenLabs usage). Before enabling any of them, show me the expected monthly cost and what it buys. Nothing gets charged without my yes.

## 3. STARTING POWERS
Each power must feel great alone before combos. Every power ships with: input, animation, VFX, sound, camera response, NPC reaction and controller rumble (adaptive-trigger resistance where supported).
1. FLIGHT: takeoff, hover, cruise, boost with sonic-boom shockwave (car alarms trip), superhero landing that cracks pavement. FOV widens with speed; rain streaks past the lens.
2. LASER EYES: hold to fire, sweep to cut. Scorches concrete, pops glass, ignites props. Overheat meter. R2 stiffens as the beam heats.
3. VANISH (invisibility): heat-shimmer fade. Police lose you and search your last known position. Attacking breaks it.
4. SHIFT (shapeshifting): scan any pedestrian (△), then become them: face, clothes and voice. Police hunt your villain look, not the face you wear. Aggressive acts break the disguise.
5. TIME, three modes:
   a. REWIND: tap ↓ to run the world back 10 seconds (VHS-smear effect).
   b. SLOW: hold ↓ for slow motion; rain hangs in the air; 3 charges.
   c. ERA JUMP: NOT in the sandbox milestone. Design doc only for now: the same Midtown blocks rebuilt as 1928, 1977 (blackout night) and 2150 (flooded streets, sky bridges). The scanned tiles are present-day only, so each era is a hand-built version of the hero district. Estimate it separately.
UNLOCKABLES (design docs only, don't build): telekinesis, gravity well, clones, EMP, mind control, phasing, weather control. Propose an unlock system (infamy, challenges or XP) with a recommendation.

## 4. CHARACTER CREATOR
- Body: height, build, proportion sliders.
- Face: high-fidelity morphs (MetaHuman if Unreal), skin, eyes (including glowing), hair, facial hair, scars, tattoos.
- Outfit layers: base suit, armor, cape, mask, gloves, boots, each with material, color, wear/damage, rain wetness and emissive trim. Villain emblem editor.
- VOICE (ElevenLabs; I have an account):
  - The player describes the villain's voice in words, and ElevenLabs Voice Design generates options. Pick one, then add effects (mask filter, pitch, reverb). Regenerate any time.
  - Pre-generate a library of villain lines (taunts, reactions, landings, police banter) for each personality, so gameplay never waits on the network.
  - Optional live lines: a low-latency model for fresh taunts, with a pre-generated fallback if the call is slow or fails.
  - Shapeshifted NPCs get their own generated voices.
  - Keep the API key out of the game files: read it from my environment or the Mac keychain. Never commit it.
  - Show me expected ElevenLabs credit usage per hour of play before turning on live lines.
- PERSONALITY: archetype (Mastermind, Brute, Showman, Cold Machine) plus sliders (menace, theatricality, humor, cruelty). It must visibly change the game: taunt lines, voice delivery, idle animations, walk style, landing poses and NPC reactions.
- Save/load presets, randomize, photo mode, turntable preview with walk and landing previews.

## 5. LIVING CITY (sandbox scope)
Traffic following real one-way streets in the hero district. Pedestrians who flee, scream, hide or film you on their phones. Witnesses describe your look to dispatch. Police heat 1–5: patrol cars → roadblocks → SWAT → helicopters → (level 5 reserved for named heroes, built later). Full day/night cycle; rain, snow, fog. Subway and harbor are later milestones.

## 6. HEROES (later milestone, not in the sandbox)
Leave hooks for a roster of named, hand-designed heroes I'll create with you later (each with their own powers, look, voice and personality). For now heat 5 caps at "everything NYPD has".

## 7. CONTROLS
Use the DualSense map on the concept board as the default:
L-stick move · L3 boost · R-stick camera · R3 lock-on · ✕ jump / double-tap to fly · ○ dodge/dive · □ melee · △ scan/interact · L2 aim · R2 laser · L1 hold = power wheel (world slows to 10%) · R1 use equipped power · D-pad ↑ Vanish ↓ Time ← Shift → unlock slot · Touchpad map, swipe left = rewind · Create photo mode · Options pause.

## 8. HOW YOU WORK WITH ME
- M0 is done when I approve the engine memo and the concept board. Don't start M1 without my approval.
- MILESTONES. Each ends with a playable build, a 60–90 second video captured on my Mac, what changed, what's next and a revised ETA:
  M1 Tech spike: Midtown streaming + flying camera + DualSense on macOS + performance baseline
  M2 Flight + laser feel
  M3 Vanish, Shift, Rewind + Slow
  M4 Character creator + ElevenLabs voice pipeline
  M5 Living city: crowds, traffic, witnesses, heat 1–4
  M6 Polish + performance pass, then recommend a distribution format for my Mac (app bundle, etc.)
  Later: Era Jump · named heroes · unlockable powers
- ESTIMATES: best / likely / worst for each milestone, naming what drives the range. Re-estimate at every milestone. Never silently miss a date.
- UPDATES: keep PROGRESS.md (done / in progress / blocked / decisions I need to make / spend so far). Update it at the end of every work session.
- ALWAYS ASK BEFORE: spending money, adding a paid API or asset, changing engine or scope, or deleting work.
- NEVER: report something as done without running it on my Mac; leave silent placeholders or TODOs; use copyrighted characters or lookalikes (no Marvel/DC); show real brand logos or ads on billboards (invent fictional brands; real buildings and streets are fine); commit API keys.

## 9. TEAM ROLES (for /teamwork)
Lead/Integrator (owns architecture, the only one who merges), Gameplay & Powers, City & World, Character & Animation, UI/UX & Input, Audio & Voice (owns the ElevenLabs pipeline), QA & Performance. QA must pass section 10 before any milestone comes to me.

## 10. DEFINITION OF "READY TO SHOW ME"
- Builds from a clean checkout; run instructions are three steps or fewer.
- 15 minutes of DualSense play with no crash.
- Every power meets the section 3 checklist.
- Meets the performance target on my Mac, or states the exact gap and the plan to close it.
- UI matches the concept board, or lists each deviation and why.
- Known-issues list included. I'd rather see honest rough edges than hidden ones.
```
