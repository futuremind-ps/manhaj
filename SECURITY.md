# Security Policy

Manhaj holds sensitive data about children and families. Treat every deployment accordingly.

## Deployment guidance

- **Self-host** on infrastructure you control; keep the SQLite file (`DATABASE_PATH`) backed up and access-restricted.
- Set a long random `JWT_SECRET` before any real use; rotating it invalidates existing sessions.
- Serve over **HTTPS** (the auth token lives in `localStorage`).
- Disable the demo seed in production (`SEED_DEMO=0`) and never use the demo credentials.
- Restrict who holds the school account — v0.1 has a single admin per school, no staff roles yet.
- The parent portal authenticates with guardian phone + student code and is rate-limited with generic errors; still, treat student codes as semi-private and share the portal link only with your families.

## Data minimization

- Collect only what the school needs. Guardian phone numbers are used for the parent portal and notifications.
- Never commit real student data to git (see CONTRIBUTING).

## Reporting vulnerabilities

Please report security issues privately to FutureMind Technologies via https://futuremind.ps instead of opening a public issue. We will acknowledge and work on a fix before disclosure.
