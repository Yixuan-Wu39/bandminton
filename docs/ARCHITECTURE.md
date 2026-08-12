# Architecture Overview

```text
Vela collector RPK
  -> continuous three-axis accelerometer segments
  -> paired local receiver / exported NDJSON
  -> recovery, de-duplication, and integrity checks
  -> labelled recording manifest plus human swing count
  -> complete swing windows and trajectory features
  -> grouped model evaluation
  -> compact trajectory model
  -> Vela main RPK
  -> event counts, relative intensity, and session portrait
```

## On-device application

The main Quick App uses standard Vela APIs for routing, storage, brightness,
and the accelerometer. It begins recording only after an explicit user action,
and it unsubscribes when paused, ended, hidden, or destroyed.

An inexpensive state machine identifies candidate swing segments. The compact
model then compares normalised three-axis motion shape and direction across the
complete segment. Raw peak magnitude, jerk, and impulse are intentionally kept
out of the class input, so an otherwise similar motion does not change class
only because it was performed more forcefully.

## Offline pipeline

The offline scripts repair malformed or duplicated transfer fragments, validate
segment completeness, recover candidate windows, build feature tables, train a
flat four-class and an optional hierarchical model, then compare them using a
grouped validation split. The winning compact representation is written into
the on-device model module.

## Boundaries

- Gyroscope samples are not required by the current model because the exposed
  third-party runtime has not delivered usable gyroscope data.
- The collector is separate from the main app so raw data tooling does not make
  the end-user training app unnecessarily large.
- The Android receiver and proprietary SDK dependency are intentionally kept
  outside the public source release until their licensing and redistribution
  path is independently documented.
