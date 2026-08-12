# Maintenance Policy

## Maintainer responsibilities

The primary maintainer is responsible for release decisions, issue triage,
reviewing changes, keeping safety language current, and protecting the public
repository from sensitive data. Contributors are welcome, but no contributor
should feel pressured to share proprietary SDK files, credentials, or personal
motion recordings.

## Triage cadence

- **Safety, credential, or destructive-install reports:** acknowledge as soon
  as practical and avoid requesting public reproduction with secrets.
- **Regression reports:** review within seven days when enough device and
  firmware information is available.
- **Feature requests and research ideas:** review in batches; acceptance depends
  on roadmap fit, maintainability, and data evidence.
- **Pull requests:** aim for an initial response within fourteen days.

These are targets, not service-level guarantees for an independent project.

## Release policy

- Use versioned RPK filenames and explicit device-specific package names.
- Run `pnpm test` before every release.
- Inspect the RPK manifest, capabilities, package identifier, and icon format
  after every build.
- Publish a short release note that identifies supported devices, changed
  behaviour, and known limitations.
- Never publish a package as stable for a device without a documented test path.

## Model policy

- Keep training data separate from production source code.
- Record the model version, feature set, evaluation split, class counts,
  accuracy, macro F1, rejection behaviour, and known confusions.
- Do not replace the on-device model solely because its in-sample score rises.
- Prefer grouped validation by participant/session and retain a held-out test
  set as data volume grows.
- Revert a model when device results reveal systematic regression or unsafe
  overconfidence.

## Community data policy

- Obtain consent before collecting or sharing data.
- Do not accept public uploads containing account material, serial numbers,
  location data, personal names, or unredacted device logs.
- Share only redacted and explicitly licensed datasets, if a future dataset
  release is approved.
- Preserve labels and metadata necessary to reproduce results without exposing
  the volunteer’s identity.

## Decision records

Substantive changes should leave an auditable trail in one of these places:

- a focused commit and release note;
- an issue describing the evidence and trade-offs;
- a model-evaluation report stored outside raw participant data.

This project values a smaller, explainable feature set over broad unsupported
claims.
