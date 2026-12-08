# Puppydoo Puppa

An interactive web prototype that lets performing arts students explore stage technologies on an iPad or project them onto a live stage.
_Avoid_: Stage Lab

## Core Concepts

**Station**:
One of the five self-contained interactive experiences in Puppydoo Puppa (Zombie Vote, Superpower, Voice, Rebel Shadow, and Avatar).
_Avoid_: Mode, demo, page, app

**Display Mode**:
The output presentation setting that adapts a Station's visuals for either handheld exploration or live stage projection.
_Avoid_: Screen mode, view mode, theme

**Camera Mode**:
The Display Mode for exploring a Station with live camera imagery alongside interactive effects and touch controls.
_Avoid_: iPad Mode, normal mode, preview mode

**Projector Mode**:
The Display Mode for live stage projection from a computer near a projector, rendering only intended visuals over a pure-black backdrop with auto-hiding interface controls (restorable by tap or keyboard shortcut).
_Avoid_: Stage mode, fullscreen mode, presentation mode

**Actor Blackout Mask**:
The pure-black region covering the live performer's body in Projector Mode so projected visuals do not shine onto or overlap the real actor.
_Avoid_: Blackout filter, silhouette, cutout, shadow

**Station Settings**:
The unified settings drawer opened from the bottom toolbar in every Station across both Camera Mode and Projector Mode, exposing mode-relevant visual, sensor, placement, and projector controls.
_Avoid_: Projector Calibration, options modal, menu

**Quick Guide**:
The minimal-text, SVG-illustrated how-to-play overlay shown upon entering a Station, whose dismissal immediately starts the Station and which can be reopened anytime from the top-center `วิธีเล่น` capsule.
_Avoid_: Info drawer, tutorial page, help modal

## Zombie Vote

**Host Screen**:
The main iPad or Projector display running the Zombie Vote scene, live vote tally, and Room QR code.
_Avoid_: Server, master, game screen

**Voter**:
An audience member participating from a separate phone by scanning a Room's QR code.
_Avoid_: Player, client, guest, user

**Room**:
A live voting session identified by a short code that connects one Host Screen to any number of Voters across multiple playthroughs.
_Avoid_: Lobby, channel, game session

**Decision Window**:
A timed voting beat during Zombie Vote when Voters cast a single choice that alters the immediate action or story branch.
_Avoid_: Poll, prompt, vote round

## Superpower

**Gesture**:
A recognized single-hand pose or two-hand formation across one or multiple performers that automatically triggers a distinct visual superpower without manual mode buttons.
_Avoid_: Power mode, preset, button

## Rebel Shadow

**Shadow Appearance**:
The visual form of the contrary copy in Rebel Shadow: either a **Silhouette** (dark figure, rendered with a luminous edge or halo in Projector Mode) or a **Live Cutout** (extracted image of the real performer).
_Avoid_: Clone, mask, shadow layer

**Shadow Behavior**:
The rule governing how the Rebel Shadow diverges from the live performer: **Opposite** (mirrored horizontal movement), **Delayed Rebel** (time-shifted replay), or **Freeze & Drift** (locked in place or slowly separating).
_Avoid_: Effect, animation mode, shadow mode
