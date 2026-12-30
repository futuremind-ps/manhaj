# Contributing to Manhaj

Thank you for helping schools run calmly. 🎒

## Ground rules

- **Never commit real student data.** No real names, guardian phone numbers, grades or fee records — in code, tests, screenshots or issues. All sample data must be clearly fictional.
- Arabic-first: user-facing strings are Arabic; keep RTL correct and test with Arabic text.
- The domain engine (`server/src/domain.ts`) stays pure and dependency-free; new rules belong there with unit tests.
- Money is integer minor units. Grades are 0–100 with explicit rounding (`round2`).
- Honest features only: no placeholder buttons presented as working. Document limitations in the README.

## Workflow

```bash
npm install
npm run dev        # API :4000 + web :5173
npm run typecheck  # strict, server + client
npm test           # domain + API integration
npm run build
```

- Open an issue first for larger changes (roles, notification channels, timetable solver).
- Keep PRs focused; include tests for engine changes.
- Match the existing style: small modules, no new runtime dependencies without discussion.

## Reporting bugs

Include steps to reproduce, expected vs actual behavior, and whether the demo seed was used. Redact any real school data.
