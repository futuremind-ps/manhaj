import type { Db } from './db.js';
import { hashPassword } from './auth.js';
import { DEFAULT_WEIGHTS, feeAfterDiscount, installmentSchedule, allocatePayment, addMonths } from './domain.js';

/**
 * Fictional demo school — every name, phone and score below is invented.
 * Idempotent: only seeds an empty database. Disable with SEED_DEMO=0.
 */
export function seedDemo(db: Db): boolean {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
  if (existing.c > 0) return false;

  const user = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?,?,?)')
    .run('إدارة مدرسة النور', 'demo@manhaj.app', hashPassword('demo1234'));
  const school = db.prepare(
    "INSERT INTO schools (owner_id, name, slug, city, currency, academic_year, weights_json) VALUES (?,?,?,'رام الله','ILS','2026/2027',?)",
  ).run(Number(user.lastInsertRowid), 'مدرسة النور الأهلية', 'noor', JSON.stringify(DEFAULT_WEIGHTS));
  const sid = Number(school.lastInsertRowid);
  const term1 = Number(db.prepare("INSERT INTO terms (school_id, name, sort) VALUES (?, 'الفصل الأول', 1)").run(sid).lastInsertRowid);
  const term2 = Number(db.prepare("INSERT INTO terms (school_id, name, sort) VALUES (?, 'الفصل الثاني', 2)").run(sid).lastInsertRowid);

  const teacherDefs: [string, string][] = [
    ['أ. سارة الحلبي', 'لغة عربية'], ['أ. عمر النجار', 'رياضيات'], ['أ. ليلى عوض', 'لغة إنجليزية'],
    ['أ. كريم صالح', 'علوم'], ['أ. هدى منصور', 'اجتماعيات'], ['أ. رامي خليل', 'حاسوب'],
  ];
  const teachers = teacherDefs.map(([name, specialty], i) => Number(db.prepare(
    'INSERT INTO teachers (school_id, name, phone, email, specialty) VALUES (?,?,?,?,?)',
  ).run(sid, name, `+97059910010${i}`, `teacher${i + 1}@noor.example`, specialty).lastInsertRowid));

  const subjectDefs: [string, string, number][] = [
    ['اللغة العربية', 'AR', 4], ['الرياضيات', 'MA', 4], ['اللغة الإنجليزية', 'EN', 3],
    ['العلوم', 'SC', 3], ['الاجتماعيات', 'SS', 2], ['الحاسوب', 'CS', 1],
  ];
  const subjects = subjectDefs.map(([name, code, credit]) => Number(db.prepare(
    'INSERT INTO subjects (school_id, name, code, credit_hours) VALUES (?,?,?,?)',
  ).run(sid, name, code, credit).lastInsertRowid));

  const classDefs: [string, number][] = [['الخامس أ', 5], ['السادس أ', 6], ['السابع أ', 7], ['الثامن أ', 8]];
  const classes = classDefs.map(([name, grade], i) => Number(db.prepare(
    'INSERT INTO classes (school_id, name, grade_level, section, capacity, homeroom_teacher_id) VALUES (?,?,?,?,30,?)',
  ).run(sid, name, grade, 'أ', teachers[i]).lastInsertRowid));

  for (const classId of classes) {
    subjects.forEach((subjectId, i) => {
      db.prepare('INSERT INTO teacher_assignments (school_id, teacher_id, class_id, subject_id) VALUES (?,?,?,?)')
        .run(sid, teachers[i], classId, subjectId);
    });
  }

  // 28 fictional students, 7 per class; a few sibling groups across classes.
  const firstNames = ['يوسف', 'مريم', 'آدم', 'نور', 'ليان', 'كريم', 'سلمى', 'طارق', 'رنا', 'جاد', 'هيا', 'فارس', 'دينا', 'سامر', 'لمى', 'عادل', 'ريم', 'باسل', 'تالا', 'نبيل', 'جنى', 'رامي', 'شهد', 'وليد', 'أمل', 'زياد', 'فرح', 'حسن'];
  const familyNames = ['الخطيب', 'عبد الله', 'الشريف', 'حمدان', 'القاسم', 'زيدان', 'العمري'];
  const students: { id: number; classId: number; ability: number; siblingGroup: string }[] = [];
  firstNames.forEach((first, i) => {
    const classId = classes[Math.floor(i / 7)];
    const family = familyNames[i % familyNames.length];
    const siblingGroup = i === 2 || i === 9 ? 'عائلة الشريف' : i === 4 || i === 18 ? 'عائلة القاسم' : '';
    const info = db.prepare(
      `INSERT INTO students (school_id, code, name, dob, gender, guardian_name, guardian_phone, class_id, sibling_group)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(sid, `STU-${String(i + 1).padStart(4, '0')}`, `${first} ${family}`,
      `${2018 - Math.floor(i / 7)}-0${(i % 9) + 1}-1${i % 9}`, i % 2 ? 'أنثى' : 'ذكر',
      `ولي أمر ${first}`, `+970599200${String(100 + i)}`, classId, siblingGroup);
    students.push({ id: Number(info.lastInsertRowid), classId, ability: 55 + ((i * 37) % 45), siblingGroup });
  });

  // Deterministic pseudo-scores around each student's ability.
  const scoreFor = (ability: number, seed: number, max: number): number => {
    const jitter = ((seed * 2654435761) % 21) - 10;
    return Math.max(0, Math.min(max, Math.round(((ability + jitter) / 100) * max)));
  };
  const categories: [string, string, number][] = [
    ['participation', 'مشاركة صفية', 10], ['homework', 'واجبات', 10], ['quiz', 'اختبار قصير', 20],
    ['midterm', 'امتحان نصفي', 30], ['final', 'امتحان نهائي', 50],
  ];
  let seedCounter = 1;
  for (const classId of classes) {
    const classStudents = students.filter((s) => s.classId === classId);
    for (const subjectId of subjects) {
      for (const [category, title, max] of categories) {
        const a = db.prepare(
          'INSERT INTO assessments (school_id, class_id, subject_id, term_id, category, title, max_score, date) VALUES (?,?,?,?,?,?,?,?)',
        ).run(sid, classId, subjectId, term1, category, title, max, '2026-11-15');
        for (const st of classStudents) {
          db.prepare('INSERT INTO scores (school_id, assessment_id, student_id, score) VALUES (?,?,?,?)')
            .run(sid, Number(a.lastInsertRowid), st.id, scoreFor(st.ability, seedCounter++, max));
        }
      }
      // Term 2 in progress: participation + homework + quiz only.
      for (const [category, title, max] of categories.slice(0, 3)) {
        const a = db.prepare(
          'INSERT INTO assessments (school_id, class_id, subject_id, term_id, category, title, max_score, date) VALUES (?,?,?,?,?,?,?,?)',
        ).run(sid, classId, subjectId, term2, category, title, max, '2027-02-10');
        for (const st of classStudents) {
          // One student is sliding in term 2 to demonstrate the early-warning list.
          const ability = st.id === students[3].id ? st.ability - 25 : st.ability;
          db.prepare('INSERT INTO scores (school_id, assessment_id, student_id, score) VALUES (?,?,?,?)')
            .run(sid, Number(a.lastInsertRowid), st.id, scoreFor(ability, seedCounter++, max));
        }
      }
    }
  }

  // 15 recent school days (Sun–Thu) of attendance.
  const days: string[] = [];
  const cursor = new Date();
  while (days.length < 15) {
    const dow = cursor.getUTCDay();
    if (dow >= 0 && dow <= 4) days.unshift(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  students.forEach((st, si) => {
    days.forEach((date, di) => {
      let status = 'present';
      if (si === 3 && di >= 12) status = 'absent'; // 3-day streak → at-risk
      else if ((si * 7 + di * 3) % 23 === 0) status = 'absent';
      else if ((si + di) % 17 === 0) status = 'late';
      else if ((si * 3 + di) % 29 === 0) status = 'excused';
      db.prepare('INSERT INTO attendance (school_id, student_id, class_id, date, status) VALUES (?,?,?,?,?)')
        .run(sid, st.id, st.classId, date, status);
    });
  });

  // Timetable Sun–Thu, periods 1–5; subject rotation keeps teachers conflict-free.
  classes.forEach((classId, ci) => {
    for (let weekday = 0; weekday <= 4; weekday++) {
      for (let period = 1; period <= 5; period++) {
        const si = (weekday + period + ci) % subjects.length;
        db.prepare(
          'INSERT INTO lessons (school_id, class_id, subject_id, teacher_id, weekday, period, room) VALUES (?,?,?,?,?,?,?)',
        ).run(sid, classId, subjects[si], teachers[si], weekday, period, classDefs[ci][0]);
      }
    }
  });

  // Fee plans per grade + generated installments + partial payments.
  const startDate = addMonths(new Date().toISOString().slice(0, 10), -3);
  const siblingSeen = new Map<string, number>();
  classDefs.forEach(([, grade], ci) => {
    const plan = db.prepare(
      'INSERT INTO fee_plans (school_id, grade_level, name, annual_minor, sibling_discount_pct, installments_count) VALUES (?,?,?,?,?,4)',
    ).run(sid, grade, `رسوم الصف ${grade}`, (1800 + grade * 150) * 100, 15);
    const planId = Number(plan.lastInsertRowid);
    students.filter((s) => s.classId === classes[ci]).forEach((st, idx) => {
      const siblingIndex = st.siblingGroup ? (siblingSeen.get(st.siblingGroup) ?? 0) : 0;
      if (st.siblingGroup) siblingSeen.set(st.siblingGroup, siblingIndex + 1);
      const { totalMinor, discountMinor } = feeAfterDiscount((1800 + grade * 150) * 100, 15, siblingIndex);
      const fee = db.prepare(
        'INSERT INTO student_fees (school_id, student_id, plan_id, total_minor, discount_minor) VALUES (?,?,?,?,?)',
      ).run(sid, st.id, planId, totalMinor, discountMinor);
      const feeId = Number(fee.lastInsertRowid);
      const instIds: { id: number; dueDate: string; amountMinor: number; paidMinor: number }[] = [];
      for (const inst of installmentSchedule(totalMinor, 4, startDate)) {
        const row = db.prepare(
          'INSERT INTO installments (school_id, student_fee_id, seq, due_date, amount_minor) VALUES (?,?,?,?,?)',
        ).run(sid, feeId, inst.seq, inst.dueDate, inst.amountMinor);
        instIds.push({ id: Number(row.lastInsertRowid), dueDate: inst.dueDate, amountMinor: inst.amountMinor, paidMinor: 0 });
      }
      // Most families paid the first two installments; a few paid one; two paid none (overdue).
      const paidCount = idx === 5 ? 0 : idx % 3 === 2 ? 1 : 2;
      if (paidCount > 0) {
        const amount = instIds.slice(0, paidCount).reduce((a, i) => a + i.amountMinor, 0);
        const { allocations } = allocatePayment(instIds, amount);
        for (const a of allocations) {
          db.prepare('UPDATE installments SET paid_minor = paid_minor + ? WHERE id = ?').run(a.appliedMinor, a.installmentId);
        }
        const receiptCount = db.prepare('SELECT COUNT(*) AS c FROM payments WHERE school_id = ?').get(sid) as { c: number };
        db.prepare(
          'INSERT INTO payments (school_id, student_fee_id, amount_minor, method, date, receipt_no) VALUES (?,?,?,?,?,?)',
        ).run(sid, feeId, amount, idx % 2 ? 'transfer' : 'cash', addMonths(startDate, paidCount - 1),
          `R-${String(receiptCount.c + 1).padStart(5, '0')}`);
      }
    });
  });

  db.prepare("INSERT INTO notifications (school_id, channel, recipient, title, body) VALUES (?, 'log', '', 'بيانات تجريبية', 'كل الأسماء والأرقام في هذه المدرسة خيالية لأغراض العرض')").run(sid);
  db.prepare("INSERT INTO audit_log (school_id, actor, action, details) VALUES (?, 'النظام', 'بذر بيانات تجريبية', 'مدرسة النور الأهلية (بيانات خيالية)')").run(sid);
  return true;
}
