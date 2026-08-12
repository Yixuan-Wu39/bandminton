# Bandminton Development History

Bandminton was built through small, safety-conscious experiments for Xiaomi Vela wearables. This document reconstructs the engineering path from retained RPK artifacts, test reports, and the public source. The public Git history was created after the local development period; it does not pretend that every early change had a preserved source snapshot.

## Starting Constraints

The initial question was deliberately narrow: can a band on the racket hand recognise useful wrist-motion structure without claiming racket-head speed, shuttle speed, ball placement, or tactical intent?

- Wearable compute, battery, and screen space are limited.
- The reliable signal is continuous signed three-axis acceleration.
- Usable gyroscope samples were not available in the third-party runtime.
- Raw personal recordings needed to stay outside the player-facing app and public repository.
- An RPK is a Quick App package, not firmware, so installation safety had to remain explicit.

The project therefore narrowed motion recognition to four right-handed structures: forehand overhead, backhand overhead, forehand underhand, and backhand underhand. These are wrist-motion labels, not a claim to identify every named badminton stroke.

## v0.1: Establish a Safe Data Path

### Problem

Machine learning was irrelevant until a standard Vela Quick App could collect usable motion and export it without making the end-user app into a raw-data tool.

### Decision and implementation

Two packages were created: a small main app for eventual player feedback and a separate collector for continuous labelled accelerometer segments. The collector starts a labelled segment, lets the wearer perform a natural series of swings, stops the segment, and records a human swing count. It does not force one tap to equal one swing, so preparation and follow-through remain available for offline window recovery. The main app stays lighter because it has no recording or transfer machinery.

From the beginning, the project used ordinary Quick App packaging. It does not flash firmware, access system partitions, or begin sensing until the wearer explicitly starts a session.

### Evidence and limit

Retained package manifests and checksums are listed in [the v0.1 release record](../releases/v0.1.0.md). This stage proved packaging and collection only; it made no model, accuracy, or multi-device claim.

## v0.2: Recognise a Trajectory, Not a Peak

### Problem

A single acceleration peak cannot describe a badminton swing reliably. It changes with force, watch fit, and incidental movement, and loses the motion before and after the peak. A rule such as "large acceleration means smash" would be fragile and misleading.

### Decision and implementation

The classifier was redesigned to inspect a complete candidate window. It keeps signed x/y/z direction and normalised time shape around a candidate swing, including pre-peak, peak, post-peak, full-window direction, gravity-related change, axis correlations, and resampled shape points.

Raw peak magnitude, jerk, and impulse are deliberately excluded from the four-class decision. A structurally similar movement should not become another class merely because it was performed more forcefully. Relative intensity is kept as a separate signal for per-swing and session analysis.

An offline pipeline was then added to recover malformed or duplicated transfer fragments, check segment integrity, use the supplied count to recover complete swing windows, build feature tables, train candidate models, compare grouped evaluations, and pack the compact winner into the Vela app. A flat four-class centroid representation beat the hierarchical alternative for the initial data.

### Validation

The initial right-handed controlled-air-swing evaluation used 13 recording segments and 130 labelled swing windows. Leave-one-recording-out validation held each entire recording out in turn and trained on the others. The retained result was **118 / 130 correct**, or **90.8% accuracy** and **90.7% macro F1**.

A later recording was not used to cut windows or train the model. It mixed all four classes twice. When its raw stream was replayed through the same packed on-device gate and model, eight candidate swings were detected and all eight supplied labels matched. This is an **8/8 exploratory replay check**, not a second accuracy estimate.

### What this stage taught us

The four controlled structures were separable in the early right-handed data; they were not proven to generalise to real matches. Replaying the 13 early recordings produced 139 candidate swings against an approximately 130-swing manual reference, about 6.9% over-counting. The gate is useful for candidate events, but is not a reliable match swing counter.

See [the v0.2 release record](../releases/v0.2.0.md) and the [model card](MODEL_CARD.md) for the full evaluation boundary.

## v0.3: Move from Events to a Session Portrait

### Problem

Per-swing labels are not a satisfying player outcome. The main app needed to summarise a session while remaining honest about not knowing shuttle position, opponent location, or complete rally context.

### Decision and implementation

The main app accumulates recognised events only while a session is active. On explicit end it shows the four structural proportions and three conservative play-style tendencies: control attack (拉吊突击), power attack (暴力进攻), and counter attack (防守反击).

These tendencies are not another trained classifier. They are interpretable session rules that combine structural mix, relative intensity, pace, and short local sequence patterns. For example, fast high-relative-intensity overhead actions support an attacking tendency, while underhand sequences followed by overhead action support a counter-attacking tendency. The output is an estimated wrist-motion tendency in this session, not a reconstruction of every rally or a coaching verdict.

Real-device iteration changed the result screen repeatedly: the secondary action became "end" rather than reset; completed summaries were retained; per-swing vibration was removed; an almost-constant maximum intensity display was corrected; the user-facing confidence value was removed; and text-row spacing was adjusted after clipping on the narrow display.

### Isolation rule

Historical sessions may calibrate a personal intensity baseline, but may not change the current session's action count or composition. Sensing stops or unsubscribes when paused, hidden, ended, or destroyed so separate rallies do not become a single joined segment.

The retained visual and product iterations are listed in [the v0.3 release record](../releases/v0.3.0.md).

## v0.4: Treat Device Compatibility as a Safety Boundary

### Problem

An RPK working on one band should not be described as safe on every Xiaomi wearable. The project had a Smart Band 9 Pro test path, but no project-owned test devices for Band 9, Band 10, or Band 10 Pro. Launcher icons also showed palette-decoding artifacts during device testing.

### Decision and implementation

v0.4 produces separate packages and package identifiers for Band 9 Pro, Band 10 Pro, Band 9, and Band 10. A package targeting an unverified device therefore cannot overwrite the validated 9 Pro package. The interface uses a stable Vela design width with constrained rows and controls, and relies on documented proportional scaling for other widths.

The launcher icon was rebuilt as a centred RGB PNG after the palette version rendered incorrectly. The release source excludes gyroscope-probe and vibration calls, retaining only public interfaces needed by the main app.

Only the Band 9 Pro has a project validation path. The other packages passed static manifest, RPK, icon, and layout checks and remain experimental until community hardware testing is available. Checksums are in [the v0.4 release record](../releases/v0.4.0.md).

## Public Source Milestone

The public repository turns the retained work into a maintainable toolchain:

- Vela main-app and separate collector source.
- Data recovery, feature extraction, training, packing, and readiness scripts.
- Tests for motion, collection, model, and portrait logic.
- Historical release records tied to retained artifact checksums.
- An explicit model card and accuracy boundary.
- MIT licensing, contribution guidance, security policy, issue templates, and continuous integration.
- Deliberate exclusion of raw recordings, signed packages, pairing material, Android receiver code, and proprietary SDK binaries.

## Why the Current System Is Strong

### Trajectory first, intensity second

The core design is to recognise path and direction before interpreting force. This keeps a structural class from changing merely because a player swings harder, and avoids the false claim that wrist acceleration is racket-head or shuttle speed.

### Designed for wearable limits

The band runs a compact centroid model and small state machine. Heavy data repair, feature comparison, and evaluation run offline. During a session the band retains event statistics and a small recent buffer, not raw acceleration for the whole match.

### Independent layers

Candidate gating, four-class recognition, relative intensity, and play-style aggregation are separate. A later count-gating improvement cannot silently retrain class labels, and a portrait-rule change cannot alter a recorded swing class.

### Natural collection, inspectable results

Continuous manually bounded segments include preparation and follow-through rather than requiring artificial isolated swings. Human counts and offline integrity checks provide a practical route to better data. The user sees structural proportions, a dominant session tendency, and reasons rather than an opaque score.

### Privacy and safety by design

Raw recordings and pairing material stay outside the repository. The app is a Quick App, not firmware; it starts sensing only after a user action, and unverified device packages are called experimental rather than stable.

## Next Honest Evaluation

The current model is right-handed and based on a small internal controlled-air-swing dataset. It does not identify named strokes such as clear, drop, smash, net shot, or drive, and it has no verified multi-user, left-handed, real-match, or cross-device accuracy claim.

The meaningful next step is to ingest the additional recordings, preserve participant and session boundaries, verify labels, and report their held-out result separately from the 130-window development evaluation. The [roadmap](ROADMAP.md) describes that path without promising dates or lowering the release-safety bar.
