# Product Requirements: Slither

**Status:** MVP in progress  
**Product:** Campus Arcade  
**Game ID:** `slither`

## 1. Product goal

Deliver a polished, immediately playable browser arena game in which players steer growing snakes, collect energy, avoid collisions, and compete for the highest score. It must support practice without a server and online rooms through the existing Campus Arcade handoff and peer signaling architecture.

## 2. Scope and mandatory agent boundaries

These rules apply to every AI agent and contributor working from this document.

1. Game implementation work belongs inside `apps/games/slither/`.
2. The only cross-folder exception is the minimal Slither launch bridge: `apps/web/src/pages/App.tsx`, `apps/web/src/pages/SlitherLaunch.tsx`, and `apps/web/src/env.d.ts`. Do not edit any other lobby file for Slither integration.
3. Never edit another game folder, shared API/server, database, Socket.IO signaling, deployment files, package manifests outside these named paths, or repository-level documentation/configuration.
4. Treat existing lobby room, matchmaking, auth, and session APIs as fixed contracts. If integration needs any further outside change, stop and report the exact missing contract instead of modifying it or delegating the change.
5. Do not run formatters or scripts that can modify files outside the permitted game folder and three bridge paths. Keep generated output and dependencies ignored and local to this folder.
6. Do not commit, push, publish, or deploy unless the user explicitly asks.
7. Before finishing, inspect the changed-file list and confirm every changed path is either under `apps/games/slither/` or one of the three named bridge files.

## 3. Target players and platform

- Casual campus players using current desktop and mobile browsers.
- Desktop keyboard/mouse and touch-screen support are required.
- A single player can start practice immediately. Online matches support 2–8 human players per room, subject to the room service's existing capacity.
- No account-specific data beyond the existing lobby identity/room flow is required.

## 4. Core gameplay

- Each player controls one continuously moving snake in a bounded arena.
- Steering follows the pointer on desktop and a touch/drag direction on mobile.
- Boost temporarily increases speed and consumes length/energy. The HUD must communicate boost availability and its cost.
- Collectible energy orbs grow the snake and increase score.
- A head collision with another snake or the arena boundary ends that player's run. A collision leaves a collectible trail/reward for remaining players.
- The match has a clear start, live state, elimination state, and results/return flow. Display rank, score, survival time, and an in-game leaderboard.
- Practice mode starts locally with configurable or default AI snakes. It must remain playable when API, network, or sign-in services are unavailable.

## 5. Multiplayer and session contract

- Use the existing lobby authentication, create/join/ready/start room endpoints, room code, and session handoff. Do not invent or alter server endpoints.
- The room host's browser is authoritative for simulation. Guests send inputs to the host and render received state snapshots. The lobby server may authenticate users, coordinate room membership, and relay connection signaling only; it must not host, persist, or decide game state.
- Validate incoming peer messages, cap input/snapshot rates, reject messages from unknown room members, and handle disconnects without crashing the render loop.
- Provide actionable states for connecting, waiting, ready, starting, reconnecting/peer lost, match finished, and failed connection. Preserve the room code where useful for recovery.
- Show a clear network caveat if the existing STUN-only peer setup cannot traverse a player's NAT. Do not introduce a paid relay or external service without explicit product approval.
- Local/LAN instructions must distinguish the website host address from `localhost`; never imply localhost is reachable by other devices.

## 6. Visual, audio, and accessibility requirements

- Use original procedural Canvas/CSS visuals and generated Web Audio effects, or assets with a verified permissive license. Record licenses and attribution in this folder. Never copy art, characters, branding, maps, sound, or code from the commercial Slither game.
- Audio must be opt-in after a user gesture, have a persistent mute control, and not be necessary to understand gameplay.
- Keep game text legible, provide non-color-only indications for status, support reduced motion where practical, and make controls usable by keyboard and touch.
- Resize cleanly for mobile and desktop, maintain an unobstructed play area, and avoid flashing effects.

## 7. Technical requirements

- Keep implementation isolated in this folder; use the existing local app setup and dependencies where possible.
- Keep simulation, AI, rendering, input, and audio responsibilities separable for iteration.
- Use a stable simulation timestep independent of render frame rate. Clamp elapsed time after tab suspension and clean up animation frames, timers, audio nodes, and peer connections on unmount/exit.
- Scale canvas backing resolution for device pixel ratio while keeping world coordinates independent of viewport size.
- Never place credentials or secrets in the client. Respect existing API base URL configuration.
- Support offline practice. Network errors must not block loading the game's static client.

## 8. MVP acceptance criteria

- `npm install`, `npm run build`, and the documented local run command work from this folder.
- A player can launch practice, steer, boost, collect orbs, collide/eliminate, see score/rank, and restart/return without backend services.
- Two or more clients can join the same existing room, see each other move, start together, and receive a sensible disconnect/end state when connected through supported peer networking.
- Mouse/keyboard and touch controls work; canvas resizes without corrupting world state.
- Audio is user-enabled, muteable, and generated locally; no unlicensed external assets are required.
- Changed paths remain entirely within `apps/games/slither/`.

## 9. Out of scope

Public matchmaking, global accounts/progression, purchases/ads, ranked seasons, persistent leaderboards, custom skins marketplace, server-authoritative simulation, a new TURN service, and changes to the lobby or shared backend.

## 10. Delivery notes

When implementing a task, report what changed, the build/run checks performed, known multiplayer/network limitations, and confirmation of the game-folder-only diff. Keep this document updated only when the product contract itself changes.
