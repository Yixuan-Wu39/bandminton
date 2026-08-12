# Codex for Open Source Application Notes

This project should be presented as an early, actively maintained open-source
wearable toolchain. It has a working prototype and reproducible tests, but it
does not yet have broad public adoption or broad hardware validation.

## Suggested application summary

```text
Bandminton is an open-source Xiaomi Vela wearable project for badminton motion analysis. It provides a safety-conscious RPK build pipeline, raw accelerometer collection, reproducible data cleaning and model evaluation, and an on-device lightweight classifier for four right-handed swing structures. The project addresses a practical gap in the Xiaomi band developer ecosystem: transparent, privacy-preserving sports-motion tooling that can run on constrained wearables. I am the primary maintainer and handle releases, device compatibility, data schema, model evaluation, documentation, and community support.
```

## Suggested API-credit use

```text
API credits will support maintainer workflows for an open wearable project: reviewing community contributions, generating and checking Vela UI and device compatibility changes, validating RPK manifests and release notes, improving data-ingestion tests, and producing privacy-safe documentation for the accelerometer dataset and training pipeline. We will use Codex to reduce maintenance overhead, not to process users’ raw personal motion data in production or make medical decisions.
```

## Suggested additional context

```text
The project is early-stage and currently has limited public adoption, so we are applying based on ecosystem value rather than download volume. The initial model has an internal, right-handed, controlled-air-swing validation result of 90.8% accuracy / 90.7% macro F1 across 130 labeled swing windows from 13 recording segments. These figures are documented as internal validation only; we do not represent them as real-match or population-wide performance. The roadmap prioritizes reproducibility, safety, and broader volunteer validation.
```

## Before submitting

- Publish the repository and make the GitHub profile public.
- Replace placeholder repository links with the real public URL.
- Use the OpenAI Platform Organization ID, never an API key.
- Keep the claims in the README and application consistent.
- Do not claim support for unverified hardware as stable.
