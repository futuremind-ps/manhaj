import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seedDemo } from '../src/seed.js';

let server: Server;
let base = '';
let token = '';
let otherToken = '';

async function call(method: string, path: string, body?: unknown, auth = token): Promise<{ status: number; data: any; text: string }> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = {};
  try { data = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, data, text };
}

before(async () => {
  const db = openDb(':memory:');
  seedDemo(db);
  server = createApp(db).listen(0);
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const login = await call('POST', '/api/auth/login', { email: 'demo@manhaj.app', password: 'demo1234' }, '');
  token = login.data.token;
});
after(() => server.close());

test('health + demo login + school profile', async () => {
  const health = await call('GET', '/api/health', undefined, '');
  assert.equal(health.data.app, 'manhaj');
  const me = await call('GET', '/api/me');
  assert.equal(me.data.school.slug, 'noor');
  assert.equal(me.data.school.weights.final, 35);
  const bad = await call('POST', '/api/auth/login', { email: 'demo@manhaj.app', password: 'wrong' }, '');
  assert.equal(bad.status, 401);
});

test('seed shape: 28 students, 4 classes, 6 teachers, dashboard KPIs', async () => {
  const students = await call('GET', '/api/students');
  assert.equal(students.data.items.length, 28);
  const classes = await call('GET', '/api/classes');
  assert.equal(classes.data.items.length, 4);
  const teachers = await call('GET', '/api/teachers');
  assert.equal(teachers.data.items.length, 6);
  const dash = await call('GET', '/api/dashboard');
  assert.equal(dash.data.students, 28);
  assert.ok(dash.data.collections.percent > 0 && dash.data.collections.percent < 100);
  assert.ok(dash.data.topStudents.length > 0);
  assert.ok(dash.data.overdueMinor > 0);
});

test('Arabic-aware student search', async () => {
  const found = await call('GET', `/api/students?q=${encodeURIComponent('مريم')}`);
  assert.ok(found.data.items.length >= 1);
  assert.ok(found.data.items.every((s: any) => s.name.includes('مريم') || s.guardian_name.includes('مريم')));
});

test('student CRUD + CSV import', async () => {
  const classes = await call('GET', '/api/classes');
  const created = await call('POST', '/api/students', {
    name: 'طالب اختبار', guardian_name: 'ولي اختبار', guardian_phone: '0599000111', class_id: classes.data.items[0].id,
  });
  assert.equal(created.status, 201);
  assert.match(created.data.item.code, /^STU-/);
  assert.equal(created.data.item.guardian_phone, '+970599000111');
  const updated = await call('PUT', `/api/students/${created.data.item.id}`, { status: 'active', gender: 'ذكر' });
  assert.equal(updated.data.item.gender, 'ذكر');
  const imported = await call('POST', '/api/students/import', {
    csv: 'name,dob,gender,guardian_name,guardian_phone,class_name\nسارة مستوردة,2016-05-01,أنثى,أم سارة,0599222333,الخامس أ\n,2016-01-01,,,,',
  });
  assert.equal(imported.data.imported, 1);
  assert.equal(imported.data.errors.length, 1);
  const removed = await call('DELETE', `/api/students/${created.data.item.id}`);
  assert.equal(removed.data.ok, true);
});

test('gradebook computes finals and ranks; scores bulk-save clamps to max', async () => {
  const classes = await call('GET', '/api/classes');
  const subjects = await call('GET', '/api/subjects');
  const terms = await call('GET', '/api/terms');
  const gb = await call('GET', `/api/gradebook?class_id=${classes.data.items[0].id}&subject_id=${subjects.data.items[0].id}&term_id=${terms.data.items[0].id}`);
  assert.equal(gb.data.assessments.length, 5);
  assert.equal(gb.data.rows.length, 8); // 7 seed + 1 imported
  assert.ok(gb.data.rows.every((r: any) => r.final == null || (r.final >= 0 && r.final <= 100)));
  const finals = gb.data.rows.map((r: any) => r.final ?? -1);
  assert.deepEqual(finals, [...finals].sort((a: number, b: number) => b - a));
  assert.equal(gb.data.rows[0].rank, 1);
  const assessment = gb.data.assessments[0];
  const studentId = gb.data.rows[0].student.id;
  await call('POST', '/api/scores', { scores: [{ assessment_id: assessment.id, student_id: studentId, score: 999 }] });
  const gb2 = await call('GET', `/api/gradebook?class_id=${classes.data.items[0].id}&subject_id=${subjects.data.items[0].id}&term_id=${terms.data.items[0].id}`);
  const row = gb2.data.rows.find((r: any) => r.student.id === studentId);
  assert.equal(row.scores[assessment.id], assessment.max_score);
});

test('report card: subjects, average, band, rank', async () => {
  const students = await call('GET', '/api/students');
  const card = await call('GET', `/api/report-card/${students.data.items[0].id}`);
  assert.equal(card.data.subjects.length, 6);
  assert.ok(card.data.average > 0 && card.data.average <= 100);
  assert.ok(card.data.band.arabic);
  assert.ok(card.data.rank >= 1);
  assert.ok(card.data.attendance.rate != null);
});

test('class results CSV has UTF-8 BOM', async () => {
  const classes = await call('GET', '/api/classes');
  const terms = await call('GET', '/api/terms');
  const res = await fetch(`${base}/api/reports/class-results.csv?class_id=${classes.data.items[0].id}&term_id=${terms.data.items[0].id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const buf = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(buf.toString('utf8'), /المعدل/);
});

test('attendance bulk marking + at-risk list flags the streak student', async () => {
  const risk = await call('GET', '/api/at-risk');
  assert.ok(risk.data.items.length >= 1);
  assert.ok(risk.data.items.some((i: any) => i.reasons.some((r: string) => r.includes('متتال'))));
  const classes = await call('GET', '/api/classes');
  const roster = await call('GET', `/api/attendance?class_id=${classes.data.items[1].id}&date=2026-12-01`);
  const saved = await call('POST', '/api/attendance', {
    date: '2026-12-01',
    records: roster.data.rows.map((r: any, i: number) => ({ student_id: r.student.id, status: i === 0 ? 'absent' : 'present' })),
  });
  assert.equal(saved.data.saved, roster.data.rows.length);
  const roster2 = await call('GET', `/api/attendance?class_id=${classes.data.items[1].id}&date=2026-12-01`);
  assert.equal(roster2.data.rows.filter((r: any) => r.status === 'absent').length, 1);
});

test('timetable conflict is rejected with Arabic message + suggestions', async () => {
  const lessons = await call('GET', '/api/lessons');
  assert.equal(lessons.data.items.length, 100);
  const first = lessons.data.items[0];
  const clash = await call('POST', '/api/lessons', {
    class_id: first.class_id, subject_id: first.subject_id, teacher_id: first.teacher_id,
    weekday: first.weekday, period: first.period, room: first.room,
  });
  assert.equal(clash.status, 409);
  assert.match(clash.data.error, /مشغول|حصة أصلًا|محجوزة/);
  assert.ok(clash.data.suggestions.length > 0);
  const free = await call('GET', `/api/free-slots?teacher_id=${first.teacher_id}&class_id=${first.class_id}`);
  assert.ok(free.data.items.length > 0);
  const ok = await call('POST', '/api/lessons', {
    class_id: first.class_id, subject_id: first.subject_id, teacher_id: first.teacher_id,
    weekday: free.data.items[0].weekday, period: free.data.items[0].period, room: 'قاعة جديدة',
  });
  assert.equal(ok.status, 201);
  await call('DELETE', `/api/lessons/${ok.data.item.id}`);
});

test('fees lifecycle: plans, balances, payment allocation, receipt, overdue', async () => {
  const fees = await call('GET', '/api/fees');
  assert.equal(fees.data.items.length, 28);
  assert.ok(fees.data.totals.paidMinor > 0);
  assert.ok(fees.data.totals.balanceMinor > 0);
  // Sibling discount present somewhere
  assert.ok(fees.data.items.some((f: any) => f.discount_minor > 0));
  const overdue = await call('GET', '/api/fees?overdue=1');
  assert.ok(overdue.data.items.length > 0);
  assert.ok(overdue.data.items.every((f: any) => f.overdue_minor > 0));
  const target = fees.data.items.find((f: any) => f.balance_minor > 10000);
  const pay = await call('POST', `/api/fees/${target.id}/payments`, { amount_minor: 10000, method: 'cash' });
  assert.equal(pay.status, 201);
  assert.match(pay.data.receiptNo, /^R-/);
  const receipt = await call('GET', `/api/receipts/${pay.data.paymentId}`);
  assert.equal(receipt.data.payment.amount_minor, 10000);
  assert.ok(receipt.data.qr.startsWith('data:image'));
  const after = await call('GET', '/api/fees');
  const updated = after.data.items.find((f: any) => f.id === target.id);
  assert.equal(updated.balance_minor, target.balance_minor - 10000);
});

test('fee generation is idempotent per plan', async () => {
  const plans = await call('GET', '/api/fee-plans');
  // First run creates a fee for the imported student; second run is a no-op.
  await call('POST', '/api/fees/generate', { plan_id: plans.data.items[0].id });
  const again = await call('POST', '/api/fees/generate', { plan_id: plans.data.items[0].id });
  assert.equal(again.data.created, 0);
  assert.ok(again.data.skipped > 0);
});

test('parent portal: own child only, generic errors', async () => {
  const students = await call('GET', '/api/students');
  const child = students.data.items[0];
  const ok = await call('POST', '/api/parent/noor', { phone: child.guardian_phone, code: child.code }, '');
  assert.equal(ok.status, 200);
  assert.equal(ok.data.student.name, child.name);
  assert.ok(ok.data.terms[0].average > 0);
  assert.ok(ok.data.fees.balanceMinor >= 0);
  assert.equal(JSON.stringify(ok.data).includes(students.data.items[1].name), false);
  const wrongPhone = await call('POST', '/api/parent/noor', { phone: '0599000000', code: child.code }, '');
  assert.equal(wrongPhone.status, 404);
  const wrongSchool = await call('POST', '/api/parent/nope', { phone: child.guardian_phone, code: child.code }, '');
  assert.equal(wrongSchool.status, 404);
  assert.equal(wrongPhone.data.error, wrongSchool.data.error);
});

test('weights editor validates sum and persists', async () => {
  const bad = await call('PUT', '/api/school', { weights: { participation: 10, homework: 10, quiz: 10, midterm: 10, final: 10 } });
  assert.equal(bad.status, 400);
  const good = await call('PUT', '/api/school', { weights: { participation: 5, homework: 15, quiz: 15, midterm: 25, final: 40 } });
  assert.equal(good.data.school.weights.final, 40);
  await call('PUT', '/api/school', { weights: { participation: 10, homework: 15, quiz: 15, midterm: 25, final: 35 } });
});

test('school isolation: second school sees none of the demo data', async () => {
  const reg = await call('POST', '/api/auth/register', {
    name: 'مدير آخر', email: 'other@example.com', password: 'secret123', schoolName: 'مدرسة أخرى', slug: 'other-school',
  }, '');
  assert.equal(reg.status, 201);
  otherToken = reg.data.token;
  const students = await call('GET', '/api/students', undefined, otherToken);
  assert.equal(students.data.items.length, 0);
  const fees = await call('GET', '/api/fees', undefined, otherToken);
  assert.equal(fees.data.items.length, 0);
  const dup = await call('POST', '/api/auth/register', {
    name: 'x', email: 'other@example.com', password: 'secret123', schoolName: 'y', slug: 'other-2',
  }, '');
  assert.equal(dup.status, 409);
  const unauth = await call('GET', '/api/students', undefined, '');
  assert.equal(unauth.status, 401);
});

test('audit + notifications logs record activity', async () => {
  const audit = await call('GET', '/api/audit');
  assert.ok(audit.data.items.length > 0);
  const notes = await call('GET', '/api/notifications');
  assert.ok(notes.data.items.some((n: any) => n.title.includes('دفعة') || n.title.includes('تجريبية')));
});
