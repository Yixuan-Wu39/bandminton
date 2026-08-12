# Contributing to Bandminton

Thanks for helping make wearable badminton analysis more reproducible and more
honest. Small improvements to tests, documentation, device compatibility, and
data quality are all valuable.

## Before opening an issue

- Read the [Roadmap](docs/ROADMAP.md) and [Maintenance Policy](docs/MAINTAINING.md).
- Do not attach personally identifiable recordings, account tokens, AuthKeys,
  device serial numbers, or signed application packages.
- For device failures, include the model, firmware version, RPK filename,
  installation method, and a redacted error description.

## Pull requests

1. Discuss large feature changes in an issue first.
2. Keep a pull request focused on one concern.
3. Add or update tests when changing the motion pipeline or session rules.
4. Run `pnpm test` before opening the pull request.
5. Never commit build outputs, RPK/APK files, keystores, proprietary SDK files,
   or volunteer raw recordings.

## Motion data contributions

Only contribute data when every participant has consented. Use the documented
four-class labels, record handedness and session metadata, and keep raw data
outside public issues and pull requests unless a future data-governance process
explicitly permits release.

## Claims and language

Please do not describe Bandminton as measuring speed, calories, health status,
or professional technique. Accuracy claims must identify the model version,
dataset scope, split strategy, and evaluation metric.
