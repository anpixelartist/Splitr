# Security policy

Splitr keeps track of money between friends, so we take reports seriously.

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately instead:

1. Go to this repository's **Security** tab.
2. Choose **Report a vulnerability**.

Please include what you found, the steps to reproduce it, and what someone could do with it. A test against the Firestore emulator (see `rules-tests/`) is the most helpful proof.

You'll get a reply within 7 days. We'll keep you updated while we fix it, and credit you in the advisory if you'd like.

For general questions about Splitr that are not security-related, you can email splitr.support1@gmail.com. **Never send vulnerability details there.** Use the private advisory above.

## Scope

- The web app (`src/`) and its Firestore security rules (`firestore.rules`)
- The MCP connector (`mcp/`)
- The build and deploy workflows (`.github/workflows/`)

The Firebase web config (`VITE_FIREBASE_*`) is public by design: access is controlled by `firestore.rules`, not by hiding those values.

## Supported versions

Only the latest version on `main`, which is what's deployed, gets security fixes.
