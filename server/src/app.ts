import express from 'express';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { Db } from './db.js';
import { hashPassword, verifyPassword, signToken, requireAuth, type AuthedRequest } from './auth.js';
import {
  CATEGORIES, DEFAULT_WEIGHTS, validateWeights, computeSubjectFinal, termAverage, gradeBand, gpa,
  rankStudents, attendanceStats, atRiskReasons, findConflicts, freeSlots, feeAfterDiscount,
  installmentSchedule, allocatePayment, overdueAging, normalizeArabic, normalizePhone, slugify,
  toCsv, parseCsv, round2, type Weights, type Category, type Lesson,
} from './domain.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const today = (): string => new Date().toISOString().slice(0, 10);
const num = (v: unknown, fallback = 0): number => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const str = (v: unknown): string => (v == null ? '' : String(v).trim());

export function createApp(db: Db): express.Express {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  const auth = requireAuth(db);

  const schoolOf = (schoolId: number): Row => db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Row;
  const weightsOf = (schoolId: number): Weights => ({ ...DEFAULT_WEIGHTS, ...JSON.parse(String(schoolOf(schoolId).weights_json)) });
  const audit = (schoolId: number, actor: string, action: string, details = ''): void => {
    db.prepare('INSERT INTO audit_log (school_id, actor, action, details) VALUES (?,?,?,?)').run(schoolId, actor, action, details);
  };
  const notify = (schoolId: number, recipient: string, title: string, body = ''): void => {
    // Channel abstraction: 'log' is implemented; WhatsApp/SMS are pluggable (see README).
    db.prepare("INSERT INTO notifications (school_id, channel, recipient, title, body, status) VALUES (?, 'log', ?, ?, ?, 'logged')")
      .run(schoolId, recipient, title, body);
  };
  const publicSchool = (s: Row): Row => ({ ...s, weights: JSON.parse(String(s.weights_json)), weights_json: undefined });

  // ----- grade computation helpers -----
  function subjectFinals(studentId: number, classId: number, termId: number, schoolId: number) {
    const weights = weightsOf(schoolId);
    const subjects = db.prepare('SELECT * FROM subjects WHERE school_id = ? ORDER BY id').all(schoolId) as Row[];
    return subjects.map((subject) => {
      const rows = db.prepare(
        `SELECT a.category, a.max_score, sc.score FROM assessments a
         LEFT JOIN scores sc ON sc.assessment_id = a.id AND sc.student_id = ?
         WHERE a.school_id = ? AND a.class_id = ? AND a.subject_id = ? AND a.term_id = ?`,
      ).all(studentId, schoolId, classId, subject.id, termId) as Row[];
      const result = computeSubjectFinal(
        rows.map((r) => ({ category: r.category as Category, score: r.score == null ? null : Number(r.score), maxScore: Number(r.max_score) })),
        weights, 'exclude',
      );
      return {
        subjectId: subject.id, subjectName: subject.name, creditHours: Number(subject.credit_hours),
        final: result.final, complete: result.complete, categories: result.categories,
        band: result.final == null ? null : gradeBand(result.final),
      };
    }).filter((s) => s.categories.some((c) => c.count > 0));
  }
  function studentTermSummary(student: Row, termId: number, schoolId: number) {
    const subjects = student.class_id ? subjectFinals(student.id, student.class_id, termId, schoolId) : [];
    const average = termAverage(subjects);
    return { subjects, average, gpa: gpa(subjects), band: average == null ? null : gradeBand(average) };
  }
  function classRanking(classId: number, termId: number, schoolId: number) {
    const students = db.prepare("SELECT * FROM students WHERE school_id = ? AND class_id = ? AND status = 'active' ORDER BY name")
      .all(schoolId, classId) as Row[];
    const entries = students.map((student) => ({ student, average: studentTermSummary(student, termId, schoolId).average }));
    return rankStudents(entries).map(({ item, rank }) => ({ studentId: item.student.id, name: item.student.name, code: item.student.code, average: item.average, rank }));
  }
  function attendanceOf(studentId: number) {
    const rows = db.prepare('SELECT date, status FROM attendance WHERE student_id = ? ORDER BY date').all(studentId) as Row[];
    return attendanceStats(rows.map((r) => ({ date: String(r.date), status: r.status })));
  }
  function feeSummary(studentId: number, schoolId: number) {
    const fees = db.prepare('SELECT * FROM student_fees WHERE school_id = ? AND student_id = ?').all(schoolId, studentId) as Row[];
    let total = 0; let paid = 0; let overdue = 0;
    for (const fee of fees) {
      total += Number(fee.total_minor);
      const insts = db.prepare('SELECT * FROM installments WHERE student_fee_id = ?').all(fee.id) as Row[];
      paid += insts.reduce((a, i) => a + Number(i.paid_minor), 0);
      overdue += overdueAging(insts.map((i) => ({ id: i.id, dueDate: String(i.due_date), amountMinor: Number(i.amount_minor), paidMinor: Number(i.paid_minor) })), today()).totalOverdue;
    }
    return { totalMinor: total, paidMinor: paid, balanceMinor: total - paid, overdueMinor: overdue };
  }

  // ----- health & auth -----
  app.get('/api/health', (_req, res) => { res.json({ ok: true, app: 'manhaj', version: '0.1.0' }); });

  app.post('/api/auth/register', (req, res) => {
    const { name, email, password, schoolName, slug, city } = req.body ?? {};
    if (!str(name) || !str(email).includes('@') || str(password).length < 6 || !str(schoolName)) {
      res.status(400).json({ error: 'أدخل الاسم والبريد وكلمة مرور (6 أحرف على الأقل) واسم المدرسة' }); return;
    }
    const finalSlug = slugify(str(slug) || str(email).split('@')[0]);
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(str(email).toLowerCase())) {
      res.status(409).json({ error: 'هذا البريد مسجل أصلًا' }); return;
    }
    if (db.prepare('SELECT id FROM schools WHERE slug = ?').get(finalSlug)) {
      res.status(409).json({ error: 'هذا الرابط المختصر مستخدم، اختر غيره' }); return;
    }
    const user = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?,?,?)')
      .run(str(name), str(email).toLowerCase(), hashPassword(str(password)));
    const school = db.prepare('INSERT INTO schools (owner_id, name, slug, city, weights_json) VALUES (?,?,?,?,?)')
      .run(Number(user.lastInsertRowid), str(schoolName), finalSlug, str(city), JSON.stringify(DEFAULT_WEIGHTS));
    const schoolId = Number(school.lastInsertRowid);
    db.prepare('INSERT INTO terms (school_id, name, sort) VALUES (?,?,1),(?,?,2)').run(schoolId, 'الفصل الأول', schoolId, 'الفصل الثاني');
    audit(schoolId, str(name), 'إنشاء حساب المدرسة', str(schoolName));
    res.status(201).json({ token: signToken(Number(user.lastInsertRowid)), school: publicSchool(schoolOf(schoolId)) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(str(email).toLowerCase()) as Row | undefined;
    if (!user || !verifyPassword(str(password), String(user.password_hash))) {
      res.status(401).json({ error: 'البريد أو كلمة المرور غير صحيحة' }); return;
    }
    const school = db.prepare('SELECT * FROM schools WHERE owner_id = ?').get(user.id) as Row;
    res.json({ token: signToken(user.id), user: { id: user.id, name: user.name, email: user.email }, school: publicSchool(school) });
  });

  app.get('/api/me', auth, (req: AuthedRequest, res) => {
    res.json({ user: { id: req.userId, name: req.userName }, school: publicSchool(schoolOf(req.schoolId!)) });
  });

  app.put('/api/school', auth, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (b.weights) {
      const err = validateWeights(b.weights);
      if (err) { res.status(400).json({ error: err }); return; }
    }
    const cur = schoolOf(req.schoolId!);
    db.prepare('UPDATE schools SET name = ?, city = ?, currency = ?, academic_year = ?, weights_json = ? WHERE id = ?')
      .run(str(b.name) || cur.name, str(b.city), str(b.currency) || 'ILS', str(b.academic_year) || cur.academic_year,
        b.weights ? JSON.stringify(b.weights) : cur.weights_json, req.schoolId!);
    audit(req.schoolId!, req.userName!, 'تعديل إعدادات المدرسة');
    res.json({ school: publicSchool(schoolOf(req.schoolId!)) });
  });

  // ----- generic CRUD helpers -----
  function crud(path: string, table: string, fields: string[], label: string, order = 'id') {
    app.get(path, auth, (req: AuthedRequest, res) => {
      res.json({ items: db.prepare(`SELECT * FROM ${table} WHERE school_id = ? ORDER BY ${order}`).all(req.schoolId!) });
    });
    app.post(path, auth, (req: AuthedRequest, res) => {
      const values = fields.map((f) => (req.body?.[f] === '' ? null : req.body?.[f] ?? null));
      const info = db.prepare(`INSERT INTO ${table} (school_id, ${fields.join(',')}) VALUES (?, ${fields.map(() => '?').join(',')})`)
        .run(req.schoolId!, ...values);
      audit(req.schoolId!, req.userName!, `إضافة ${label}`, str(req.body?.name));
      res.status(201).json({ item: db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(Number(info.lastInsertRowid)) });
    });
    app.put(`${path}/:id`, auth, (req: AuthedRequest, res) => {
      const sets = fields.filter((f) => f in (req.body ?? {}));
      if (!sets.length) { res.status(400).json({ error: 'لا توجد حقول للتعديل' }); return; }
      db.prepare(`UPDATE ${table} SET ${sets.map((f) => `${f} = ?`).join(', ')} WHERE id = ? AND school_id = ?`)
        .run(...sets.map((f) => (req.body[f] === '' ? null : req.body[f])), num(req.params.id), req.schoolId!);
      audit(req.schoolId!, req.userName!, `تعديل ${label}`, `#${req.params.id}`);
      res.json({ item: db.prepare(`SELECT * FROM ${table} WHERE id = ? AND school_id = ?`).get(num(req.params.id), req.schoolId!) });
    });
    app.delete(`${path}/:id`, auth, (req: AuthedRequest, res) => {
      try {
        db.prepare(`DELETE FROM ${table} WHERE id = ? AND school_id = ?`).run(num(req.params.id), req.schoolId!);
      } catch { res.status(409).json({ error: `لا يمكن حذف ${label} لارتباطه ببيانات أخرى` }); return; }
      audit(req.schoolId!, req.userName!, `حذف ${label}`, `#${req.params.id}`);
      res.json({ ok: true });
    });
  }
  crud('/api/terms', 'terms', ['name', 'sort'], 'فصل دراسي', 'sort, id');
  crud('/api/teachers', 'teachers', ['name', 'phone', 'email', 'specialty', 'active'], 'معلم', 'name');
  crud('/api/classes', 'classes', ['name', 'grade_level', 'section', 'capacity', 'homeroom_teacher_id'], 'صف', 'grade_level, section');
  crud('/api/subjects', 'subjects', ['name', 'code', 'credit_hours'], 'مادة', 'id');
  crud('/api/fee-plans', 'fee_plans', ['grade_level', 'name', 'annual_minor', 'sibling_discount_pct', 'installments_count'], 'خطة رسوم', 'grade_level');

  app.get('/api/assignments', auth, (req: AuthedRequest, res) => {
    res.json({ items: db.prepare(
      `SELECT a.*, t.name AS teacher_name, c.name AS class_name, s.name AS subject_name
       FROM teacher_assignments a JOIN teachers t ON t.id = a.teacher_id
       JOIN classes c ON c.id = a.class_id JOIN subjects s ON s.id = a.subject_id
       WHERE a.school_id = ? ORDER BY c.grade_level, s.id`).all(req.schoolId!) });
  });
  app.post('/api/assignments', auth, (req: AuthedRequest, res) => {
    try {
      const info = db.prepare('INSERT INTO teacher_assignments (school_id, teacher_id, class_id, subject_id) VALUES (?,?,?,?)')
        .run(req.schoolId!, num(req.body?.teacher_id), num(req.body?.class_id), num(req.body?.subject_id));
      res.status(201).json({ id: Number(info.lastInsertRowid) });
    } catch { res.status(409).json({ error: 'هذا الإسناد موجود أصلًا أو البيانات غير صالحة' }); }
  });
  app.delete('/api/assignments/:id', auth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM teacher_assignments WHERE id = ? AND school_id = ?').run(num(req.params.id), req.schoolId!);
    res.json({ ok: true });
  });

  // ----- students -----
  const nextStudentCode = (schoolId: number): string => {
    const row = db.prepare('SELECT COUNT(*) AS c FROM students WHERE school_id = ?').get(schoolId) as { c: number };
    let n = row.c + 1;
    while (db.prepare('SELECT id FROM students WHERE school_id = ? AND code = ?').get(schoolId, `STU-${String(n).padStart(4, '0')}`)) n++;
    return `STU-${String(n).padStart(4, '0')}`;
  };
  const studentRow = (schoolId: number, id: number): Row | undefined =>
    db.prepare('SELECT s.*, c.name AS class_name, c.grade_level FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.school_id = ? AND s.id = ?')
      .get(schoolId, id) as Row | undefined;

  app.get('/api/students', auth, (req: AuthedRequest, res) => {
    let rows = db.prepare(
      `SELECT s.*, c.name AS class_name, c.grade_level FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.school_id = ? ORDER BY c.grade_level, s.name`).all(req.schoolId!) as Row[];
    if (req.query.class_id) rows = rows.filter((r) => r.class_id === num(req.query.class_id));
    if (req.query.status) rows = rows.filter((r) => r.status === str(req.query.status));
    if (req.query.q) {
      const q = normalizeArabic(str(req.query.q));
      rows = rows.filter((r) => normalizeArabic(`${r.name} ${r.code} ${r.guardian_name} ${r.guardian_phone}`).includes(q));
    }
    res.json({ items: rows });
  });
  app.post('/api/students', auth, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (!str(b.name)) { res.status(400).json({ error: 'اسم الطالب مطلوب' }); return; }
    const code = str(b.code) || nextStudentCode(req.schoolId!);
    try {
      const info = db.prepare(
        `INSERT INTO students (school_id, code, name, dob, gender, guardian_name, guardian_phone, class_id, status, sibling_group)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).run(req.schoolId!, code, str(b.name), str(b.dob), str(b.gender), str(b.guardian_name),
        normalizePhone(str(b.guardian_phone)) || str(b.guardian_phone),
        b.class_id ? num(b.class_id) : null, str(b.status) || 'active', str(b.sibling_group));
      audit(req.schoolId!, req.userName!, 'إضافة طالب', `${str(b.name)} (${code})`);
      res.status(201).json({ item: studentRow(req.schoolId!, Number(info.lastInsertRowid)) });
    } catch { res.status(409).json({ error: 'رقم الطالب مستخدم أصلًا' }); }
  });
  app.post('/api/students/import', auth, (req: AuthedRequest, res) => {
    const rows = parseCsv(str(req.body?.csv));
    if (!rows.length) { res.status(400).json({ error: 'الملف فارغ — تأكد من صف العناوين: name,dob,gender,guardian_name,guardian_phone,class_name' }); return; }
    const classes = db.prepare('SELECT * FROM classes WHERE school_id = ?').all(req.schoolId!) as Row[];
    let imported = 0; const errors: string[] = [];
    for (const [i, r] of rows.entries()) {
      const name = r.name || r['الاسم'] || '';
      if (!name) { errors.push(`السطر ${i + 2}: الاسم مفقود`); continue; }
      const cls = classes.find((c) => normalizeArabic(String(c.name)) === normalizeArabic(r.class_name || ''))
        || classes.find((c) => c.id === num(req.body?.class_id));
      try {
        db.prepare(
          `INSERT INTO students (school_id, code, name, dob, gender, guardian_name, guardian_phone, class_id, sibling_group)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        ).run(req.schoolId!, r.code || nextStudentCode(req.schoolId!), name, r.dob || '', r.gender || '',
          r.guardian_name || '', normalizePhone(r.guardian_phone || '') || (r.guardian_phone || ''),
          cls ? cls.id : null, r.sibling_group || '');
        imported++;
      } catch { errors.push(`السطر ${i + 2}: رقم مكرر`); }
    }
    audit(req.schoolId!, req.userName!, 'استيراد طلاب CSV', `${imported} طالب`);
    res.json({ imported, errors });
  });
  app.get('/api/students/:id', auth, (req: AuthedRequest, res) => {
    const student = studentRow(req.schoolId!, num(req.params.id));
    if (!student) { res.status(404).json({ error: 'الطالب غير موجود' }); return; }
    const terms = db.prepare('SELECT * FROM terms WHERE school_id = ? ORDER BY sort, id').all(req.schoolId!) as Row[];
    res.json({
      student,
      terms: terms.map((t) => ({ term: t, ...studentTermSummary(student, t.id, req.schoolId!) })),
      attendance: attendanceOf(student.id),
      fees: feeSummary(student.id, req.schoolId!),
    });
  });
  app.put('/api/students/:id', auth, (req: AuthedRequest, res) => {
    const fields = ['name', 'dob', 'gender', 'guardian_name', 'guardian_phone', 'class_id', 'status', 'sibling_group', 'code'];
    const sets = fields.filter((f) => f in (req.body ?? {}));
    if (!sets.length) { res.status(400).json({ error: 'لا توجد حقول للتعديل' }); return; }
    const values = sets.map((f) => (f === 'guardian_phone' ? normalizePhone(str(req.body[f])) || str(req.body[f]) : req.body[f] === '' ? null : req.body[f]));
    try {
      db.prepare(`UPDATE students SET ${sets.map((f) => `${f} = ?`).join(', ')} WHERE id = ? AND school_id = ?`)
        .run(...values, num(req.params.id), req.schoolId!);
    } catch { res.status(409).json({ error: 'رقم الطالب مستخدم أصلًا' }); return; }
    audit(req.schoolId!, req.userName!, 'تعديل طالب', `#${req.params.id}`);
    res.json({ item: studentRow(req.schoolId!, num(req.params.id)) });
  });
  app.delete('/api/students/:id', auth, (req: AuthedRequest, res) => {
    db.prepare("UPDATE students SET status = 'withdrawn' WHERE id = ? AND school_id = ?").run(num(req.params.id), req.schoolId!);
    audit(req.schoolId!, req.userName!, 'انسحاب طالب', `#${req.params.id}`);
    res.json({ ok: true });
  });

  // ----- gradebook -----
  app.get('/api/assessments', auth, (req: AuthedRequest, res) => {
    res.json({ items: db.prepare(
      'SELECT * FROM assessments WHERE school_id = ? AND class_id = ? AND subject_id = ? AND term_id = ? ORDER BY id',
    ).all(req.schoolId!, num(req.query.class_id), num(req.query.subject_id), num(req.query.term_id)) });
  });
  app.post('/api/assessments', auth, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    if (!CATEGORIES.includes(b.category) || !str(b.title) || num(b.max_score) <= 0) {
      res.status(400).json({ error: 'أدخل نوع التقييم والعنوان وعلامة قصوى موجبة' }); return;
    }
    const info = db.prepare(
      'INSERT INTO assessments (school_id, class_id, subject_id, term_id, category, title, max_score, date) VALUES (?,?,?,?,?,?,?,?)',
    ).run(req.schoolId!, num(b.class_id), num(b.subject_id), num(b.term_id), b.category, str(b.title), num(b.max_score), str(b.date) || today());
    audit(req.schoolId!, req.userName!, 'إضافة تقييم', str(b.title));
    res.status(201).json({ item: db.prepare('SELECT * FROM assessments WHERE id = ?').get(Number(info.lastInsertRowid)) });
  });
  app.delete('/api/assessments/:id', auth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM assessments WHERE id = ? AND school_id = ?').run(num(req.params.id), req.schoolId!);
    res.json({ ok: true });
  });
  app.get('/api/gradebook', auth, (req: AuthedRequest, res) => {
    const classId = num(req.query.class_id); const subjectId = num(req.query.subject_id); const termId = num(req.query.term_id);
    const assessments = db.prepare(
      'SELECT * FROM assessments WHERE school_id = ? AND class_id = ? AND subject_id = ? AND term_id = ? ORDER BY id',
    ).all(req.schoolId!, classId, subjectId, termId) as Row[];
    const students = db.prepare("SELECT * FROM students WHERE school_id = ? AND class_id = ? AND status = 'active' ORDER BY name")
      .all(req.schoolId!, classId) as Row[];
    const scoreRows = db.prepare(
      `SELECT sc.* FROM scores sc JOIN assessments a ON a.id = sc.assessment_id
       WHERE sc.school_id = ? AND a.class_id = ? AND a.subject_id = ? AND a.term_id = ?`,
    ).all(req.schoolId!, classId, subjectId, termId) as Row[];
    const weights = weightsOf(req.schoolId!);
    const entries = students.map((student) => {
      const scores: Record<number, number | null> = {};
      for (const a of assessments) {
        const found = scoreRows.find((s) => s.assessment_id === a.id && s.student_id === student.id);
        scores[a.id] = found && found.score != null ? Number(found.score) : null;
      }
      const result = computeSubjectFinal(
        assessments.map((a) => ({ category: a.category as Category, score: scores[a.id], maxScore: Number(a.max_score) })),
        weights, 'exclude',
      );
      return { student, scores, final: result.final, complete: result.complete, categories: result.categories, average: result.final };
    });
    const ranked = rankStudents(entries);
    res.json({
      assessments, weights,
      rows: ranked.map(({ item, rank }) => ({ ...item, average: undefined, rank, band: item.final == null ? null : gradeBand(item.final) })),
    });
  });
  app.post('/api/scores', auth, (req: AuthedRequest, res) => {
    const list = Array.isArray(req.body?.scores) ? req.body.scores : [];
    let saved = 0;
    db.exec('BEGIN');
    try {
      for (const s of list) {
        const assessment = db.prepare('SELECT * FROM assessments WHERE id = ? AND school_id = ?')
          .get(num(s.assessment_id), req.schoolId!) as Row | undefined;
        if (!assessment) continue;
        const score = s.score == null || s.score === '' ? null : Math.min(Number(assessment.max_score), Math.max(0, num(s.score)));
        db.prepare(
          `INSERT INTO scores (school_id, assessment_id, student_id, score) VALUES (?,?,?,?)
           ON CONFLICT(assessment_id, student_id) DO UPDATE SET score = excluded.score`,
        ).run(req.schoolId!, assessment.id, num(s.student_id), score);
        saved++;
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    audit(req.schoolId!, req.userName!, 'حفظ علامات', `${saved} علامة`);
    res.json({ saved });
  });
  app.get('/api/report-card/:studentId', auth, (req: AuthedRequest, res) => {
    const student = studentRow(req.schoolId!, num(req.params.studentId));
    if (!student) { res.status(404).json({ error: 'الطالب غير موجود' }); return; }
    const terms = db.prepare('SELECT * FROM terms WHERE school_id = ? ORDER BY sort, id').all(req.schoolId!) as Row[];
    const term = terms.find((t) => t.id === num(req.query.term_id)) || terms[0];
    const summary = studentTermSummary(student, term.id, req.schoolId!);
    const ranking = student.class_id ? classRanking(student.class_id, term.id, req.schoolId!) : [];
    const mine = ranking.find((r) => r.studentId === student.id);
    res.json({
      school: publicSchool(schoolOf(req.schoolId!)), student, term, ...summary,
      rank: mine?.rank ?? null, classSize: ranking.length, attendance: attendanceOf(student.id),
    });
  });
  app.get('/api/reports/class-results.csv', auth, (req: AuthedRequest, res) => {
    const classId = num(req.query.class_id); const termId = num(req.query.term_id);
    const ranking = classRanking(classId, termId, req.schoolId!);
    const csv = toCsv(['الترتيب', 'رقم الطالب', 'الاسم', 'المعدل', 'التقدير'],
      ranking.map((r) => [r.rank ?? '', r.code, r.name, r.average ?? '', r.average == null ? '' : gradeBand(r.average).arabic]));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="class-results.csv"');
    res.send(csv);
  });

  // ----- attendance -----
  app.get('/api/attendance', auth, (req: AuthedRequest, res) => {
    const date = str(req.query.date) || today();
    const classId = num(req.query.class_id);
    const students = db.prepare("SELECT * FROM students WHERE school_id = ? AND class_id = ? AND status = 'active' ORDER BY name")
      .all(req.schoolId!, classId) as Row[];
    const marks = db.prepare('SELECT * FROM attendance WHERE school_id = ? AND date = ?').all(req.schoolId!, date) as Row[];
    res.json({
      date,
      rows: students.map((student) => ({
        student, status: marks.find((m) => m.student_id === student.id)?.status ?? 'present',
        marked: marks.some((m) => m.student_id === student.id),
      })),
    });
  });
  app.post('/api/attendance', auth, (req: AuthedRequest, res) => {
    const date = str(req.body?.date) || today();
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    const valid = ['present', 'absent', 'late', 'excused'];
    let saved = 0;
    db.exec('BEGIN');
    try {
      for (const r of records) {
        if (!valid.includes(r.status)) continue;
        const student = db.prepare('SELECT * FROM students WHERE id = ? AND school_id = ?').get(num(r.student_id), req.schoolId!) as Row | undefined;
        if (!student) continue;
        db.prepare(
          `INSERT INTO attendance (school_id, student_id, class_id, date, status) VALUES (?,?,?,?,?)
           ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status`,
        ).run(req.schoolId!, student.id, student.class_id, date, r.status);
        saved++;
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    audit(req.schoolId!, req.userName!, 'تسجيل حضور', `${date}: ${saved} طالب`);
    res.json({ saved });
  });
  app.get('/api/at-risk', auth, (req: AuthedRequest, res) => {
    const terms = db.prepare('SELECT * FROM terms WHERE school_id = ? ORDER BY sort, id').all(req.schoolId!) as Row[];
    const students = db.prepare(
      `SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.school_id = ? AND s.status = 'active'`).all(req.schoolId!) as Row[];
    const items = students.map((student) => {
      const stats = attendanceOf(student.id);
      const current = terms.length ? studentTermSummary(student, terms[terms.length - 1].id, req.schoolId!).average : null;
      const previous = terms.length > 1 ? studentTermSummary(student, terms[terms.length - 2].id, req.schoolId!).average : null;
      const reasons = atRiskReasons({ rate: stats.rate, currentStreak: stats.currentStreak, currentAverage: current, previousAverage: previous });
      return { student, attendance: stats, currentAverage: current, previousAverage: previous, reasons };
    }).filter((i) => i.reasons.length > 0);
    res.json({ items });
  });

  // ----- timetable -----
  const lessonRows = (schoolId: number): Row[] => db.prepare(
    `SELECT l.*, c.name AS class_name, s.name AS subject_name, t.name AS teacher_name
     FROM lessons l JOIN classes c ON c.id = l.class_id JOIN subjects s ON s.id = l.subject_id
     JOIN teachers t ON t.id = l.teacher_id WHERE l.school_id = ? ORDER BY l.weekday, l.period`,
  ).all(schoolId) as Row[];
  const toLesson = (r: Row): Lesson => ({
    id: r.id, classId: r.class_id, subjectId: r.subject_id, teacherId: r.teacher_id,
    weekday: r.weekday, period: r.period, room: r.room,
  });
  app.get('/api/lessons', auth, (req: AuthedRequest, res) => {
    let rows = lessonRows(req.schoolId!);
    if (req.query.class_id) rows = rows.filter((r) => r.class_id === num(req.query.class_id));
    if (req.query.teacher_id) rows = rows.filter((r) => r.teacher_id === num(req.query.teacher_id));
    res.json({ items: rows });
  });
  app.post('/api/lessons', auth, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const candidate: Lesson = {
      classId: num(b.class_id), subjectId: num(b.subject_id), teacherId: num(b.teacher_id),
      weekday: num(b.weekday), period: num(b.period), room: str(b.room),
    };
    if (!candidate.classId || !candidate.subjectId || !candidate.teacherId || candidate.weekday < 0 || candidate.weekday > 6 || candidate.period < 1 || candidate.period > 10) {
      res.status(400).json({ error: 'أدخل الصف والمادة والمعلم واليوم والحصة' }); return;
    }
    const existing = lessonRows(req.schoolId!).map(toLesson);
    const conflicts = findConflicts(existing, candidate);
    if (conflicts.length) {
      res.status(409).json({
        error: conflicts.map((c) => c.message).join('؛ '), conflicts,
        suggestions: freeSlots(existing, candidate.teacherId, candidate.classId).slice(0, 8),
      });
      return;
    }
    const info = db.prepare(
      'INSERT INTO lessons (school_id, class_id, subject_id, teacher_id, weekday, period, room) VALUES (?,?,?,?,?,?,?)',
    ).run(req.schoolId!, candidate.classId, candidate.subjectId, candidate.teacherId, candidate.weekday, candidate.period, candidate.room || '');
    audit(req.schoolId!, req.userName!, 'إضافة حصة', `${candidate.weekday}/${candidate.period}`);
    res.status(201).json({ item: lessonRows(req.schoolId!).find((r) => r.id === Number(info.lastInsertRowid)) });
  });
  app.delete('/api/lessons/:id', auth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM lessons WHERE id = ? AND school_id = ?').run(num(req.params.id), req.schoolId!);
    res.json({ ok: true });
  });
  app.get('/api/free-slots', auth, (req: AuthedRequest, res) => {
    const existing = lessonRows(req.schoolId!).map(toLesson);
    res.json({ items: freeSlots(existing, num(req.query.teacher_id), num(req.query.class_id)) });
  });

  // ----- fees -----
  app.post('/api/fees/generate', auth, (req: AuthedRequest, res) => {
    const plan = db.prepare('SELECT * FROM fee_plans WHERE id = ? AND school_id = ?').get(num(req.body?.plan_id), req.schoolId!) as Row | undefined;
    if (!plan) { res.status(404).json({ error: 'خطة الرسوم غير موجودة' }); return; }
    const startDate = str(req.body?.start_date) || today();
    const students = db.prepare(
      `SELECT s.* FROM students s JOIN classes c ON c.id = s.class_id
       WHERE s.school_id = ? AND s.status = 'active' AND c.grade_level = ? ORDER BY s.sibling_group, s.id`,
    ).all(req.schoolId!, plan.grade_level) as Row[];
    const siblingSeen = new Map<string, number>();
    let created = 0; let skipped = 0;
    for (const student of students) {
      const group = str(student.sibling_group);
      const siblingIndex = group ? (siblingSeen.get(group) ?? 0) : 0;
      if (group) siblingSeen.set(group, siblingIndex + 1);
      if (db.prepare('SELECT id FROM student_fees WHERE student_id = ? AND plan_id = ?').get(student.id, plan.id)) { skipped++; continue; }
      const { totalMinor, discountMinor } = feeAfterDiscount(Number(plan.annual_minor), Number(plan.sibling_discount_pct), siblingIndex);
      const fee = db.prepare(
        'INSERT INTO student_fees (school_id, student_id, plan_id, total_minor, discount_minor) VALUES (?,?,?,?,?)',
      ).run(req.schoolId!, student.id, plan.id, totalMinor, discountMinor);
      for (const inst of installmentSchedule(totalMinor, Number(plan.installments_count), startDate)) {
        db.prepare('INSERT INTO installments (school_id, student_fee_id, seq, due_date, amount_minor) VALUES (?,?,?,?,?)')
          .run(req.schoolId!, Number(fee.lastInsertRowid), inst.seq, inst.dueDate, inst.amountMinor);
      }
      created++;
    }
    audit(req.schoolId!, req.userName!, 'توليد رسوم', `${plan.name}: ${created} طالب`);
    res.json({ created, skipped });
  });
  const feeRows = (schoolId: number): Row[] => {
    const fees = db.prepare(
      `SELECT f.*, s.name AS student_name, s.code AS student_code, c.name AS class_name, p.name AS plan_name
       FROM student_fees f JOIN students s ON s.id = f.student_id
       LEFT JOIN classes c ON c.id = s.class_id JOIN fee_plans p ON p.id = f.plan_id
       WHERE f.school_id = ? ORDER BY c.grade_level, s.name`).all(schoolId) as Row[];
    return fees.map((fee) => {
      const insts = db.prepare('SELECT * FROM installments WHERE student_fee_id = ? ORDER BY due_date, seq').all(fee.id) as Row[];
      const paid = insts.reduce((a, i) => a + Number(i.paid_minor), 0);
      const aging = overdueAging(insts.map((i) => ({ id: i.id, dueDate: String(i.due_date), amountMinor: Number(i.amount_minor), paidMinor: Number(i.paid_minor) })), today());
      return { ...fee, installments: insts, paid_minor: paid, balance_minor: Number(fee.total_minor) - paid, overdue_minor: aging.totalOverdue, aging };
    });
  };
  app.get('/api/fees', auth, (req: AuthedRequest, res) => {
    let items = feeRows(req.schoolId!);
    if (req.query.overdue === '1') items = items.filter((f) => f.overdue_minor > 0);
    const totals = {
      totalMinor: items.reduce((a, f) => a + Number(f.total_minor), 0),
      paidMinor: items.reduce((a, f) => a + f.paid_minor, 0),
      balanceMinor: items.reduce((a, f) => a + f.balance_minor, 0),
      overdueMinor: items.reduce((a, f) => a + f.overdue_minor, 0),
    };
    res.json({ items, totals });
  });
  app.get('/api/fees/student/:studentId', auth, (req: AuthedRequest, res) => {
    const student = studentRow(req.schoolId!, num(req.params.studentId));
    if (!student) { res.status(404).json({ error: 'الطالب غير موجود' }); return; }
    const items = feeRows(req.schoolId!).filter((f) => f.student_id === student.id);
    const payments = db.prepare(
      `SELECT p.* FROM payments p JOIN student_fees f ON f.id = p.student_fee_id
       WHERE p.school_id = ? AND f.student_id = ? ORDER BY p.date DESC, p.id DESC`,
    ).all(req.schoolId!, student.id);
    res.json({ student, items, payments, summary: feeSummary(student.id, req.schoolId!) });
  });
  app.post('/api/fees/:id/payments', auth, (req: AuthedRequest, res) => {
    const fee = db.prepare('SELECT * FROM student_fees WHERE id = ? AND school_id = ?').get(num(req.params.id), req.schoolId!) as Row | undefined;
    if (!fee) { res.status(404).json({ error: 'سجل الرسوم غير موجود' }); return; }
    const amount = Math.round(num(req.body?.amount_minor));
    if (amount <= 0) { res.status(400).json({ error: 'أدخل مبلغًا موجبًا' }); return; }
    const insts = db.prepare('SELECT * FROM installments WHERE student_fee_id = ? ORDER BY due_date, seq').all(fee.id) as Row[];
    const { allocations, creditMinor } = allocatePayment(
      insts.map((i) => ({ id: i.id, dueDate: String(i.due_date), amountMinor: Number(i.amount_minor), paidMinor: Number(i.paid_minor) })), amount,
    );
    if (!allocations.length) { res.status(409).json({ error: 'الرسوم مسددة بالكامل أصلًا' }); return; }
    const applied = amount - creditMinor;
    let paymentId = 0; let receiptNo = '';
    db.exec('BEGIN');
    try {
      for (const a of allocations) {
        db.prepare('UPDATE installments SET paid_minor = paid_minor + ? WHERE id = ?').run(a.appliedMinor, a.installmentId);
      }
      const count = db.prepare('SELECT COUNT(*) AS c FROM payments WHERE school_id = ?').get(req.schoolId!) as { c: number };
      receiptNo = `R-${String(count.c + 1).padStart(5, '0')}`;
      const info = db.prepare(
        'INSERT INTO payments (school_id, student_fee_id, amount_minor, method, date, receipt_no, note) VALUES (?,?,?,?,?,?,?)',
      ).run(req.schoolId!, fee.id, applied, str(req.body?.method) || 'cash', str(req.body?.date) || today(), receiptNo, str(req.body?.note));
      paymentId = Number(info.lastInsertRowid);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    const student = studentRow(req.schoolId!, fee.student_id);
    notify(req.schoolId!, String(student?.guardian_phone || ''), 'تم استلام دفعة رسوم',
      `إيصال ${receiptNo} بمبلغ ${(applied / 100).toFixed(2)} عن الطالب ${student?.name || ''}`);
    audit(req.schoolId!, req.userName!, 'تسجيل دفعة رسوم', `${receiptNo}: ${applied}`);
    res.status(201).json({ paymentId, receiptNo, appliedMinor: applied, creditMinor, allocations });
  });
  app.get('/api/receipts/:paymentId', auth, async (req: AuthedRequest, res) => {
    const payment = db.prepare(
      `SELECT p.*, s.name AS student_name, s.code AS student_code, s.guardian_name, c.name AS class_name, pl.name AS plan_name
       FROM payments p JOIN student_fees f ON f.id = p.student_fee_id JOIN students s ON s.id = f.student_id
       LEFT JOIN classes c ON c.id = s.class_id JOIN fee_plans pl ON pl.id = f.plan_id
       WHERE p.id = ? AND p.school_id = ?`,
    ).get(num(req.params.paymentId), req.schoolId!) as Row | undefined;
    if (!payment) { res.status(404).json({ error: 'الإيصال غير موجود' }); return; }
    const qr = await QRCode.toDataURL(`manhaj-receipt:${payment.receipt_no}:${payment.amount_minor}`).catch(() => '');
    res.json({ school: publicSchool(schoolOf(req.schoolId!)), payment, qr });
  });

  // ----- dashboard, reports, logs -----
  app.get('/api/dashboard', auth, (req: AuthedRequest, res) => {
    const sid = req.schoolId!;
    const count = (sql: string, ...args: (number | string)[]): number =>
      Number((db.prepare(sql).get(...args) as { c: number }).c);
    const terms = db.prepare('SELECT * FROM terms WHERE school_id = ? ORDER BY sort, id').all(sid) as Row[];
    const term = terms[terms.length - 1];
    const classes = db.prepare('SELECT * FROM classes WHERE school_id = ? ORDER BY grade_level').all(sid) as Row[];
    const topStudents = term ? classes.flatMap((c) => classRanking(c.id, term.id, sid).slice(0, 3)
      .map((r) => ({ ...r, className: c.name }))).filter((r) => r.average != null)
      .sort((a, b) => (b.average ?? 0) - (a.average ?? 0)).slice(0, 5) : [];
    const fees = feeRows(sid);
    const collected = fees.reduce((a, f) => a + f.paid_minor, 0);
    const target = fees.reduce((a, f) => a + Number(f.total_minor), 0);
    const attToday = db.prepare('SELECT status, COUNT(*) AS c FROM attendance WHERE school_id = ? AND date = ? GROUP BY status')
      .all(sid, today()) as Row[];
    res.json({
      students: count("SELECT COUNT(*) AS c FROM students WHERE school_id = ? AND status = 'active'", sid),
      teachers: count('SELECT COUNT(*) AS c FROM teachers WHERE school_id = ? AND active = 1', sid),
      classes: classes.length,
      attendanceToday: Object.fromEntries(attToday.map((r) => [r.status, Number(r.c)])),
      collections: { collectedMinor: collected, targetMinor: target, percent: target ? round2((collected / target) * 100) : null },
      overdueMinor: fees.reduce((a, f) => a + f.overdue_minor, 0),
      topStudents,
      classSizes: classes.map((c) => ({
        name: c.name, capacity: c.capacity,
        students: count("SELECT COUNT(*) AS c FROM students WHERE school_id = ? AND class_id = ? AND status = 'active'", sid, c.id),
      })),
    });
  });
  app.get('/api/reports/students.csv', auth, (req: AuthedRequest, res) => {
    const rows = db.prepare(
      `SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE s.school_id = ? ORDER BY c.grade_level, s.name`).all(req.schoolId!) as Row[];
    const csv = toCsv(['رقم الطالب', 'الاسم', 'الصف', 'ولي الأمر', 'هاتف ولي الأمر', 'الحالة'],
      rows.map((r) => [r.code, r.name, r.class_name || '', r.guardian_name, r.guardian_phone, r.status]));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="students.csv"');
    res.send(csv);
  });
  app.get('/api/reports/fees.csv', auth, (req: AuthedRequest, res) => {
    const fees = feeRows(req.schoolId!);
    const csv = toCsv(['رقم الطالب', 'الاسم', 'الصف', 'الخطة', 'الإجمالي', 'المدفوع', 'المتبقي', 'المتأخر'],
      fees.map((f) => [f.student_code, f.student_name, f.class_name || '', f.plan_name,
        Number(f.total_minor) / 100, f.paid_minor / 100, f.balance_minor / 100, f.overdue_minor / 100]));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fees.csv"');
    res.send(csv);
  });
  app.get('/api/notifications', auth, (req: AuthedRequest, res) => {
    res.json({ items: db.prepare('SELECT * FROM notifications WHERE school_id = ? ORDER BY id DESC LIMIT 100').all(req.schoolId!) });
  });
  app.get('/api/audit', auth, (req: AuthedRequest, res) => {
    res.json({ items: db.prepare('SELECT * FROM audit_log WHERE school_id = ? ORDER BY id DESC LIMIT 100').all(req.schoolId!) });
  });

  // ----- parent portal (public, privacy-scoped) -----
  const parentHits = new Map<string, { count: number; reset: number }>();
  app.post('/api/parent/:slug', (req, res) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const hit = parentHits.get(ip);
    if (hit && hit.reset > now && hit.count >= 30) {
      res.status(429).json({ error: 'محاولات كثيرة — حاول بعد دقيقة' }); return;
    }
    parentHits.set(ip, { count: hit && hit.reset > now ? hit.count + 1 : 1, reset: hit && hit.reset > now ? hit.reset : now + 60000 });
    const school = db.prepare('SELECT * FROM schools WHERE slug = ?').get(str(req.params.slug)) as Row | undefined;
    const phone = normalizePhone(str(req.body?.phone));
    const code = str(req.body?.code).toUpperCase();
    const student = school && phone && code
      ? db.prepare(
        `SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id
         WHERE s.school_id = ? AND UPPER(s.code) = ?`).get(school.id, code) as Row | undefined
      : undefined;
    // Generic error: never reveal whether the school, code, or phone was wrong.
    if (!school || !student || normalizePhone(String(student.guardian_phone)) !== phone) {
      res.status(404).json({ error: 'لم نجد بيانات مطابقة — تأكد من رقم الهاتف ورقم الطالب' }); return;
    }
    const terms = db.prepare('SELECT * FROM terms WHERE school_id = ? ORDER BY sort, id').all(school.id) as Row[];
    res.json({
      school: { name: school.name, city: school.city, academicYear: school.academic_year, currency: school.currency },
      student: { name: student.name, code: student.code, className: student.class_name },
      terms: terms.map((t) => {
        const summary = studentTermSummary(student, t.id, school.id);
        return {
          term: t.name, average: summary.average, band: summary.band,
          subjects: summary.subjects.map((s) => ({ name: s.subjectName, final: s.final, band: s.band })),
        };
      }),
      attendance: (() => { const a = attendanceOf(student.id); return { rate: a.rate, absent: a.absent, late: a.late, total: a.total }; })(),
      fees: feeSummary(student.id, school.id),
    });
  });

  // ----- static client (production) -----
  const distClient = join(process.cwd(), 'dist-client');
  if (existsSync(distClient)) {
    app.use(express.static(distClient));
    app.get(/^\/(?!api\/).*/, (_req, res: Response) => { res.sendFile(join(distClient, 'index.html')); });
  }
  return app;
}
