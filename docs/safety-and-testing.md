# Safety and testing notes

This project is a Xiaomi Vela JS quick app prototype. It should be treated as an installable app package, not as a firmware modification.

## What this prototype does

- Subscribes to the accelerometer only while the app page is open and the user taps Start.
- Unsubscribes from the accelerometer when paused, hidden, or destroyed.
- Stores the current session portrait and personal score baseline through `system.storage`.
- Does not call the vibration API.

## What this prototype must not do

- Do not flash firmware.
- Do not unlock, root, or modify system partitions.
- Do not run unknown sideload scripts against the band.
- Do not install a package unless you have confirmed the uninstall path first.

## Before testing on the band

1. Build the `.rpk` from this project with the official AIoT toolkit or AIoT-IDE.
2. Confirm that the package is a normal Vela quick app.
3. Confirm that the RPK filename matches the target model. The four model packages use separate package names so that an unverified package cannot overwrite the known-good 9 Pro package.
4. Confirm that AstroBox, Mi Fitness, or the device debugging page can uninstall the app.
5. Start with a short idle test: open the app, tap Start, keep the band still for 20 seconds, then tap Pause and End.
6. Only after idle behavior looks normal, do 10 slow air swings, then 10 normal swings.

## Measurement honesty

The score is a wrist-worn swing intensity index. It is not a verified racket-head speed or shuttle speed. The current algorithm uses dynamic acceleration, jerk, and short-window impulse to produce a repeatable personal training score.
