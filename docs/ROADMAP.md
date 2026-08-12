# Bandminton Roadmap

This roadmap describes direction, not promises. The near-term posture is
maintenance-first, with no promised feature schedule. These phases are possible
directions when contributor time, representative data, and device access are
available. Priorities may change when device safety, data quality, or community
feedback shows that an assumption is wrong.

## Principle

Build a small, inspectable wearable toolchain before making broad performance
claims. A useful model must be reproducible, conservative about unknown motion,
and safe to test on real hardware.

## Phase 0: Public foundation

**Status: in progress**

- Publish the Vela source, tests, build scripts, safety boundary, and an MIT
  license.
- Keep raw recordings, account material, signed packages, and proprietary SDK
  binaries out of the public repository.
- Establish reproducible release notes, issue templates, and a contribution
  path for device reports.

**Exit criterion:** a new contributor can understand the architecture, run
tests, build the 9 Pro package, and report a device result without receiving
private files.

## Phase 1: Reliable data foundation

**Status: active**

- Stabilise continuous accelerometer collection and recovery from fragmented
  NDJSON transfers.
- Preserve handedness, session, device, firmware, recording conditions, and
  human swing-count annotations.
- Collect dedicated negative-motion data: walking, running, racket handling,
  rests, picking up shuttles, and other non-swing movement.
- Establish a consent and redaction process before any community dataset is
  published.

**Exit criterion:** clean recordings from multiple sessions can be ingested and
audited without hidden duplicates or ambiguous labels.

## Phase 2: Model validity

**Status: active research**

- Expand the right-handed four-class model beyond controlled air swings.
- Validate by participant and session, never by randomly mixing adjacent swings
  from the same recording into both training and evaluation sets.
- Report per-class precision, recall, macro F1, unknown/rejection rate, and a
  confusion matrix for every candidate model.
- Add a calibrated unknown-motion gate before considering fine-grained
  badminton-specific labels.
- Evaluate gyroscope fusion only on device families that expose reliable,
  documented, time-synchronised samples; compare it against the accelerometer-
  only baseline for both class accuracy and unknown-motion rejection.

**Exit criterion:** a multi-participant evaluation shows stable performance and
documents failures, especially confusing backhand variants and real-match
movement.

## Phase 3: Training experience

**Status: planned**

- Improve session summaries: validated swing count, four-class distribution,
  personal relative intensity, and conservative style tendencies.
- Make every conclusion traceable to explicit evidence rather than a hidden
  black-box score.
- Add optional offline visualisation tools for contributors to inspect motion
  trajectories and model errors.
- Investigate net-play and rally-context labels only after a dedicated dataset
  and a reliable unknown-motion baseline exist.
- Consider officially supported continuous exercise heart-rate integration as
  optional session-load context, with per-platform consent, privacy, sampling,
  and battery validation. It must not become a swing-class input or a medical
  or calorie claim.

**Exit criterion:** the product gives useful training feedback while clearly
separating what was measured, inferred, and not known.

## Phase 4: Device compatibility

**Status: Xiaomi Smart Band 9 Pro has a project test path; other variants are
unverified**

- Collect volunteer reports for Xiaomi Smart Band 9, 10, and 10 Pro.
- Track model, firmware, installation method, launch result, sensor result,
  uninstall result, and visual-layout result separately.
- Do not label a device stable until a reproducible test path exists.
- Keep model-specific package names so an experimental build does not overwrite
  an unrelated or previously working package.

**Exit criterion:** each supported device has documented installation and
rollback guidance backed by more than one successful report.

## Phase 5: Sustainable open source

**Status: planned**

- Triage issues on a predictable cadence.
- Automate tests, package manifest checks, and release artifact verification.
- Keep a changelog and semantic release notes.
- Invite maintainers for device testing, data governance, Vela development, and
  machine-learning review as the project grows.

## Non-goals until evidence changes

- Claiming racket-head speed or shuttle speed from the current wrist data.
- Presenting internal accuracy as population-wide or real-match accuracy.
- Replacing coaching, clinical advice, official fitness tracking, or match
  analysis.
- Requiring root access, firmware modification, or protected Xiaomi secrets.
