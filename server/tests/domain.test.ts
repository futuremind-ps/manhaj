import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WEIGHTS, validateWeights, computeSubjectFinal, termAverage, gradeBand, gpa, rankStudents,
  attendanceStats, atRiskReasons, findConflicts, freeSlots, feeAfterDiscount, installmentSchedule,
  allocatePayment, overdueAging, normalizeArabic, arabicIncludes, normalizePhone, slugify, toCsv, parseCsv,
  type AssessmentScore,
} from '../src/domain.js';

const full = (pct: number): AssessmentScore[] => [
  { category: 'participation', score: pct / 10, maxScore: 10 },
  { category: 'homework', score: pct / 10, maxScore: 10 },
  { category: 'quiz', score: pct / 5, maxScore: 20 },
  { category: 'midterm', score: (pct * 30) / 100, maxScore: 30 },
  { category: 'final', score: pct / 2, maxScore: 50 },
];

test('weights validation requires sum 100', () => {
  assert.equal(validateWeights(DEFAULT_WEIGHTS), null);
  assert.match(validateWeights({ ...DEFAULT_WEIGHTS, final: 30 }) || '', /100/);
  assert.ok(validateWeights({ ...DEFAULT_WEIGHTS, quiz: -5 }));
});

test('subject final: uniform percentages give that percentage', () => {
  const r = computeSubjectFinal(full(80), DEFAULT_WEIGHTS);
  assert.equal(r.final, 80);
  assert.equal(r.complete, true);
});

test('subject final: scores normalized to each assessment max, averaged per category', () => {
  const r = computeSubjectFinal([
    { category: 'quiz', score: 10, maxScore: 20 }, // 50%
    { category: 'quiz', score: 18, maxScore: 20 }, // 90% → category 70%
    { category: 'final', score: 45, maxScore: 50 }, // 90%
  ], { participation: 0, homework: 0, quiz: 40, midterm: 0, final: 60 });
  assert.equal(r.final, 82); // 70*.4 + 90*.6
  assert.equal(r.categories.find((c) => c.category === 'quiz')?.percent, 70);
});

test('missing policy zero counts absent categories as 0', () => {
  const r = computeSubjectFinal([{ category: 'final', score: 50, maxScore: 50 }], DEFAULT_WEIGHTS, 'zero');
  assert.equal(r.final, 35);
  assert.equal(r.complete, false);
});

test('missing policy exclude renormalizes present weights', () => {
  const r = computeSubjectFinal([{ category: 'final', score: 40, maxScore: 50 }], DEFAULT_WEIGHTS, 'exclude');
  assert.equal(r.final, 80);
});

test('missing policy incomplete returns null until complete', () => {
  const partial = computeSubjectFinal([{ category: 'final', score: 40, maxScore: 50 }], DEFAULT_WEIGHTS, 'incomplete');
  assert.equal(partial.final, null);
  const done = computeSubjectFinal(full(90), DEFAULT_WEIGHTS, 'incomplete');
  assert.equal(done.final, 90);
});

test('null scores are treated as missing, not zero, under exclude', () => {
  const r = computeSubjectFinal([
    { category: 'quiz', score: null, maxScore: 20 },
    { category: 'final', score: 25, maxScore: 50 },
  ], DEFAULT_WEIGHTS, 'exclude');
  assert.equal(r.final, 50);
});

test('term average is credit-hour weighted and skips nulls', () => {
  assert.equal(termAverage([{ final: 90, creditHours: 4 }, { final: 60, creditHours: 1 }]), 84);
  assert.equal(termAverage([{ final: null, creditHours: 4 }, { final: 70, creditHours: 2 }]), 70);
  assert.equal(termAverage([{ final: null, creditHours: 4 }]), null);
});

test('grade bands Arabic + letters at boundaries', () => {
  assert.equal(gradeBand(90).arabic, 'ممتاز');
  assert.equal(gradeBand(89.9).arabic, 'جيد جدًا');
  assert.equal(gradeBand(70).arabic, 'جيد');
  assert.equal(gradeBand(50).arabic, 'مقبول');
  assert.equal(gradeBand(49.9).arabic, 'راسب');
  assert.equal(gradeBand(95).letter, 'A');
});

test('GPA 4.0 conversion is credit weighted', () => {
  assert.equal(gpa([{ final: 95, creditHours: 4 }, { final: 72, creditHours: 4 }]), 3); // (4+2)/2
  assert.equal(gpa([{ final: 40, creditHours: 2 }]), 0);
});

test('ranking: competition ranks with ties, nulls last', () => {
  const ranked = rankStudents([
    { id: 1, average: 90 }, { id: 2, average: 85 }, { id: 3, average: 85 },
    { id: 4, average: 70 }, { id: 5, average: null },
  ]);
  assert.deepEqual(ranked.map((r) => [r.item.id, r.rank]), [[1, 1], [2, 2], [3, 2], [4, 4], [5, null]]);
});

test('attendance rate excludes excused, counts late as attended', () => {
  const s = attendanceStats([
    { date: '2026-09-01', status: 'present' }, { date: '2026-09-02', status: 'late' },
    { date: '2026-09-03', status: 'absent' }, { date: '2026-09-04', status: 'excused' },
  ]);
  assert.equal(s.rate, 66.67);
  assert.equal(s.late, 1);
});

test('absence streaks: current and longest', () => {
  const s = attendanceStats([
    { date: '2026-09-01', status: 'absent' }, { date: '2026-09-02', status: 'absent' },
    { date: '2026-09-03', status: 'present' },
    { date: '2026-09-04', status: 'absent' }, { date: '2026-09-05', status: 'absent' },
    { date: '2026-09-06', status: 'absent' },
  ]);
  assert.equal(s.longestStreak, 3);
  assert.equal(s.currentStreak, 3);
});

test('monthly attendance summary', () => {
  const s = attendanceStats([
    { date: '2026-09-01', status: 'present' }, { date: '2026-09-02', status: 'absent' },
    { date: '2026-10-01', status: 'present' },
  ]);
  assert.deepEqual(s.monthly.map((m) => [m.month, m.rate]), [['2026-09', 50], ['2026-10', 100]]);
});

test('at-risk reasons: rate, streak, grade drop', () => {
  assert.equal(atRiskReasons({ rate: 90, currentStreak: 0, currentAverage: 80, previousAverage: 82 }).length, 0);
  const reasons = atRiskReasons({ rate: 80, currentStreak: 3, currentAverage: 65, previousAverage: 80 });
  assert.equal(reasons.length, 3);
  assert.match(reasons[0], /الحضور/);
  assert.match(reasons[2], /تراجع/);
});

const lessons = [
  { id: 1, classId: 1, subjectId: 1, teacherId: 1, weekday: 0, period: 1, room: 'قاعة 1' },
  { id: 2, classId: 2, subjectId: 2, teacherId: 2, weekday: 0, period: 1, room: 'قاعة 2' },
];
test('timetable conflicts: teacher, class, room detected separately', () => {
  const teacher = findConflicts(lessons, { classId: 3, subjectId: 3, teacherId: 1, weekday: 0, period: 1, room: 'قاعة 9' });
  assert.deepEqual(teacher.map((c) => c.type), ['teacher']);
  const cls = findConflicts(lessons, { classId: 1, subjectId: 3, teacherId: 9, weekday: 0, period: 1, room: 'قاعة 9' });
  assert.deepEqual(cls.map((c) => c.type), ['class']);
  const room = findConflicts(lessons, { classId: 3, subjectId: 3, teacherId: 9, weekday: 0, period: 1, room: 'قاعة ١' });
  assert.deepEqual(room.map((c) => c.type), ['room']);
  assert.equal(findConflicts(lessons, { classId: 1, subjectId: 1, teacherId: 1, weekday: 0, period: 2 }).length, 0);
});

test('free slots exclude teacher and class busy times', () => {
  const slots = freeSlots(lessons, 1, 2, [0], [1, 2, 3]);
  assert.deepEqual(slots, [{ weekday: 0, period: 2 }, { weekday: 0, period: 3 }]);
});

test('sibling discount: first child full, later children discounted', () => {
  assert.deepEqual(feeAfterDiscount(200000, 15, 0), { totalMinor: 200000, discountMinor: 0 });
  assert.deepEqual(feeAfterDiscount(200000, 15, 1), { totalMinor: 170000, discountMinor: 30000 });
});

test('installment schedule: equal splits, remainder spread first', () => {
  const s = installmentSchedule(100001, 4, '2026-09-01');
  assert.deepEqual(s.map((i) => i.amountMinor), [25001, 25000, 25000, 25000]);
  assert.equal(s.reduce((a, i) => a + i.amountMinor, 0), 100001);
  assert.deepEqual(s.map((i) => i.dueDate), ['2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01']);
});

test('installment schedule clamps month-end dates', () => {
  const s = installmentSchedule(30000, 3, '2026-01-31');
  assert.deepEqual(s.map((i) => i.dueDate), ['2026-01-31', '2026-02-28', '2026-03-31']);
});

test('payment allocation is oldest-first with partial coverage', () => {
  const insts = [
    { id: 2, dueDate: '2026-10-01', amountMinor: 50000, paidMinor: 0 },
    { id: 1, dueDate: '2026-09-01', amountMinor: 50000, paidMinor: 20000 },
  ];
  const { allocations, creditMinor } = allocatePayment(insts, 40000);
  assert.deepEqual(allocations, [
    { installmentId: 1, appliedMinor: 30000 },
    { installmentId: 2, appliedMinor: 10000 },
  ]);
  assert.equal(creditMinor, 0);
});

test('overpayment returns credit', () => {
  const { allocations, creditMinor } = allocatePayment(
    [{ id: 1, dueDate: '2026-09-01', amountMinor: 10000, paidMinor: 0 }], 15000);
  assert.equal(allocations[0].appliedMinor, 10000);
  assert.equal(creditMinor, 5000);
});

test('overdue aging buckets', () => {
  const aging = overdueAging([
    { id: 1, dueDate: '2026-12-01', amountMinor: 10000, paidMinor: 0 }, // future
    { id: 2, dueDate: '2026-10-20', amountMinor: 10000, paidMinor: 4000 }, // 12 days
    { id: 3, dueDate: '2026-09-15', amountMinor: 10000, paidMinor: 0 }, // 47 days
    { id: 4, dueDate: '2026-06-01', amountMinor: 10000, paidMinor: 0 }, // >90
    { id: 5, dueDate: '2026-06-01', amountMinor: 10000, paidMinor: 10000 }, // settled
  ], '2026-11-01');
  assert.equal(aging.current, 10000);
  assert.equal(aging.d1_30, 6000);
  assert.equal(aging.d31_60, 10000);
  assert.equal(aging.d90plus, 10000);
  assert.equal(aging.totalOverdue, 26000);
});

test('Arabic normalization for search', () => {
  assert.equal(normalizeArabic('إبراهيمُ الطالبة'), 'ابراهيم الطالبه');
  assert.ok(arabicIncludes('مريم الشريف', 'مريم'));
  assert.ok(arabicIncludes('ليان القاسم', 'ليان'));
  assert.ok(!arabicIncludes('يوسف الخطيب', 'مريم'));
  assert.equal(normalizeArabic('الصف ٥'), 'الصف 5');
});

test('phone normalization to +970', () => {
  assert.equal(normalizePhone('0599123456'), '+970599123456');
  assert.equal(normalizePhone('+970 599 123 456'), '+970599123456');
  assert.equal(normalizePhone('00970599123456'), '+970599123456');
});

test('slugify', () => {
  assert.equal(slugify('Noor School!'), 'noor-school');
  assert.equal(slugify('مدرسة'), 'school');
});

test('CSV export has BOM and escapes; import parses quoted cells', () => {
  const csv = toCsv(['الاسم', 'ملاحظة'], [['يوسف', 'قال "مرحبا", ثم ذهب']]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /"قال ""مرحبا"", ثم ذهب"/);
  const rows = parseCsv('name,guardian_name\n"يوسف, الصغير",أبو يوسف\nمريم,أم مريم');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'يوسف, الصغير');
});
