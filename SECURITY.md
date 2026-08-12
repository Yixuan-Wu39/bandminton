# Security Policy

## Reporting a vulnerability

Do not disclose device credentials, AuthKeys, Bluetooth pairing material,
keystores, or a potentially destructive installation path in a public issue.
Until a dedicated private reporting channel is configured, contact the
maintainer through the GitHub profile associated with this repository and use a
minimal, redacted proof of concept.

## Scope

Bandminton is an experimental Vela Quick App. Security reports are especially
welcome for:

- unsafe RPK packaging or installation guidance;
- accidental inclusion of personal recordings or credentials;
- data parsing issues that could corrupt local files;
- package naming or update behaviour that could overwrite an unrelated app.

The project will not accept changes that require firmware flashing, root access,
or access to protected Xiaomi account or device secrets.
