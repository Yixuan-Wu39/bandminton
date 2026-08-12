# Initial Right-Handed Trajectory Model Card

## Purpose

This is the compact on-device classifier used by the public Bandminton source
for four right-handed motion structures:

- forehand overhead;
- backhand overhead;
- forehand underhand; and
- backhand underhand.

It classifies signed accelerometer trajectory shape and direction. Magnitude is
kept out of the class decision so that personal intensity can be analysed
separately.

## Reported internal evaluation

The retained development record for the initial model reports:

| Measure | Result |
| --- | --- |
| Labelled swing windows | 130 |
| Recording segments | 13 |
| Correct classifications | 118 |
| Accuracy | 90.8% |
| Macro F1 | 90.7% |
| Split | Leave one recording segment out |
| Activity | Controlled right-handed air swings |

For each fold, one complete recording segment was held out, the classifier was
fit on the other segments, and the held-out windows were scored. A rejected or
wrong class is not counted as correct. Macro F1 gives every one of the four
classes equal weight instead of allowing a frequent class to dominate the
score.

## Interpretation

This is an **internal development result**, not a product-wide accuracy claim.
It supports the narrow statement that the four labelled controlled motions were
separable in this early dataset. It does not establish expected accuracy for:

- real rallies, where recovery movements and non-swing motion are present;
- other people, grip styles, skill levels, or watch placement;
- left-handed wear;
- arbitrary motion that should be rejected as unknown; or
- unverified Xiaomi wearable models.

The raw recordings are intentionally not public because they are personal
motion data. Therefore a third party can inspect and rerun the pipeline with
their own consented data, but cannot independently recreate this exact numeric
result from this repository alone.

## Separate mixed-order replay check

The development record also contains one exploratory held-out replay. The
recording was not used to cut swing windows or fit the classifier. After the
recording, its wearer provided the intended eight-swing order: forehand
overhead, backhand overhead, forehand underhand, backhand underhand, then the
same four classes again.

When the original raw accelerometer stream was replayed through the same
on-device gate and packed model, the app detected eight candidate swings and
their four-class order matched all eight supplied labels. This is reported as
an **8/8 exploratory replay check**, not as a second accuracy estimate or
evidence of generalisation. The test is too small, uses the same early
right-handed collection context, and does not represent live match noise.

The same replay-era count calibration found 139 detected candidates across the
13 early training recordings against an approximately 130-swing manual
reference. That is roughly 6.9% over-counting, so the current gate should not
be represented as a reliable match swing counter.

## Model and validation scope

The bundled model is a compact centroid-based trajectory representation. The
training and evaluation scripts are public, but the original dataset is not.
Future claims should report the participant/session split, per-class precision
and recall, macro F1, rejection rate, and the exact device and activity setup.
No new model should replace this one merely because it improves a single
participant's air-swing score.
