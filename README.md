# 🎒 Manhaj · منهج

**The Arabic-first school operating system. Grades, attendance, fees and parents — one calm system.**

[![CI](https://github.com/futuremind-ps/manhaj/actions/workflows/ci.yml/badge.svg)](https://github.com/futuremind-ps/manhaj/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/License-MIT-amber.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3730a3.svg)
![RTL](https://img.shields.io/badge/Arabic--first-RTL-f59e0b.svg)

Arab private and community schools still run on paper registers and Excel files: grades computed by hand at term-end, attendance lost in notebooks, fee installments tracked from memory, and parents who only hear news when something is wrong. **Manhaj** replaces all of that with one calm, Arabic-first, self-hosted system — built by [FutureMind Technologies](https://futuremind.ps) 🇵🇸.

## ✨ Features

- 📊 **Weighted grade engine** — configurable category weights (participation / homework / quizzes / midterm / final), each assessment normalized to its own max, subject finals computed live, term average weighted by weekly credit hours, Arabic grade bands (ممتاز … راسب), GPA 4.0 conversion, class ranking with ties.
- 📜 **Printable Arabic report cards** (شهادة) with average, band, class rank and attendance rate — plus class results sheets as Excel-ready CSV (UTF-8 BOM).
- 🛎️ **Daily attendance + early warning** — one-tap present/absent/late/excused per class; automatic at-risk list when attendance drops below 85%, absence streaks reach 3 days, or the average falls 10+ points between terms.
- 🗓️ **Timetable with conflict detection** — teacher/class/room double-booking is rejected with a clear Arabic message and free-slot suggestions; weekly grid per class or per teacher (Sun–Thu).
- 🧾 **Fees & installments** — per-grade fee plans, sibling discounts, monthly installment schedules (exact minor-unit math), oldest-first payment allocation, overdue aging buckets, printable receipts with QR.
- 👨‍👩‍👧 **Parent portal** — `/parent/:slug`: a guardian enters their phone + the student's code and sees only their own child's grades, attendance and fee balance. Generic errors, rate-limited, no data leak.
- 🎒 **Students, classes, teachers** — Arabic-aware search, sibling groups, CSV bulk import, teacher assignments, homeroom teachers.
- 🏠 **Dashboard** — attendance today, collection rate vs target, overdue total, top students, class sizes, at-risk summary.
- 🔔 **Notifications log** with a channel abstraction (log implemented; WhatsApp/SMS pluggable), full **audit log**, **PWA**, responsive RTL UI with print styles.

## 🧮 The grade model

| Category | Default weight |
|---|---|
| Participation مشاركة | 10% |
| Homework واجبات | 15% |
| Quizzes اختبارات قصيرة | 15% |
| Midterm امتحان نصفي | 25% |
| Final امتحان نهائي | 35% |

Weights are editable per school (must sum to 100) and finals recompute instantly. Each assessment score is normalized to a percentage of its max; a category's percent is the mean of its assessments. Mid-term, missing categories are excluded and weights renormalize (marked «جارٍ» in the UI); the engine also supports `zero` and `incomplete` policies. Term averages weight subjects by credit hours. Bands: 90+ ممتاز (A), 80+ جيد جدًا, 70+ جيد, 60+ متوسط, 50+ مقبول, below راسب.

## 🚀 Quick start

```bash
npm install
npm run dev        # API :4000, web http://localhost:5173
```

Production:

```bash
npm run build
JWT_SECRET="a-long-random-secret" npm start
```

Docker:

```bash
docker compose up --build
```

### Demo school (fictional data)

A demo school **مدرسة النور الأهلية** (`noor`) is seeded on first run — 4 classes, 28 students, 6 teachers, full gradebooks, 15 days of attendance, a conflict-free timetable, fee plans with partial payments and overdue balances. **Every name and phone number is invented.**

- Login: `demo@manhaj.app` / `demo1234` *(demo only — change before any real use)*
- Parent portal: `/parent/noor` (use a guardian phone + student code from the students page)
- Disable seeding with `SEED_DEMO=0`.

## 🏗️ Architecture

- **Frontend:** React 19 + Vite + TypeScript strict, Arabic-first RTL, royal-indigo/amber identity, PWA.
- **Backend:** Express 4 + TypeScript strict; pure dependency-free domain engine (`server/src/domain.ts`) for grades, attendance analytics, timetable conflicts and fees.
- **Database:** SQLite via Node's built-in `node:sqlite` (WAL, foreign keys, versioned migrations). Every query is scoped by `school_id`.
- **Auth:** scrypt password hashing, HS256 signed tokens. Money is integer minor units everywhere.
- **Tests:** 42 tests (`node:test`) — domain unit tests + full API integration.

## 🔌 API (selection)

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/register` · `/api/auth/login` | School account |
| GET/PUT | `/api/school` | Settings + grade weights |
| CRUD | `/api/students` (+ `/import` CSV), `/api/classes`, `/api/teachers`, `/api/subjects`, `/api/terms`, `/api/fee-plans` | Core records |
| GET | `/api/gradebook?class_id&subject_id&term_id` | Grid + computed finals/ranks |
| POST | `/api/scores` | Bulk score save (clamped to max) |
| GET | `/api/report-card/:studentId` | Report card data |
| GET/POST | `/api/attendance` | Daily roster + bulk marking |
| GET | `/api/at-risk` | Early-warning list |
| GET/POST/DELETE | `/api/lessons`, GET `/api/free-slots` | Timetable + conflicts |
| POST | `/api/fees/generate`, GET `/api/fees` | Installments + balances |
| POST | `/api/fees/:id/payments`, GET `/api/receipts/:id` | Payments + QR receipts |
| POST | `/api/parent/:slug` | Parent portal (public, scoped) |
| GET | `/api/dashboard`, `/api/reports/*.csv`, `/api/audit`, `/api/notifications` | Insights |

## 🗺️ Roadmap

- Staff roles (admin / teacher / accountant) with per-teacher gradebook access
- WhatsApp/SMS notification channels for absences and fee reminders
- Automatic timetable generation (constraint solver)
- Multi-year archives and student promotion between years
- PDF report cards and bulk printing

## ⚠️ Limitations (honest)

- One school per account; no staff roles yet — the account holder is the admin.
- Notifications are logged, not sent; WhatsApp/SMS are pluggable but not wired.
- Auth token is stored in `localStorage`; serve over HTTPS in production.
- The parent portal authenticates by guardian phone + student code — treat student codes as semi-private.
- Demo data is fictional and labeled as such.

## 📄 License

MIT © [FutureMind Technologies](https://futuremind.ps) — open source from Palestine 🇵🇸
