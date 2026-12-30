/**
 * Manhaj domain engine — pure, dependency-free, heavily unit-tested.
 * Grades, attendance analytics, timetable conflicts, fees, Arabic text.
 */

// ---------- Arabic text ----------
const DIACRITICS = /[ً-ٰٟ]/g;
export function normalizeArabic(input: string): string {
  return (input || '')
    .replace(DIACRITICS, '')
    .replace(/ـ/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
export function arabicIncludes(haystack: string, needle: string): boolean {
  const n = normalizeArabic(needle);
  return n === '' || normalizeArabic(haystack).includes(n);
}
export function normalizePhone(input: string): string {
  let d = (input || '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
  if (d.startsWith('00970')) d = d.slice(5);
  else if (d.startsWith('970')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  return d ? `+970${d}` : '';
}
export function slugify(input: string): string {
  const s = (input || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'school';
}
export const round2 = (n: number): number => Math.round(n * 100) / 100;

// ---------- Grades ----------
export const CATEGORIES = ['participation', 'homework', 'quiz', 'midterm', 'final'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_AR: Record<Category, string> = {
  participation: 'مشاركة', homework: 'واجبات', quiz: 'اختبارات قصيرة', midterm: 'امتحان نصفي', final: 'امتحان نهائي',
};
export type Weights = Record<Category, number>;
export const DEFAULT_WEIGHTS: Weights = { participation: 10, homework: 15, quiz: 15, midterm: 25, final: 35 };

export function validateWeights(w: Partial<Weights>): string | null {
  let sum = 0;
  for (const c of CATEGORIES) {
    const v = w[c];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) return `وزن «${CATEGORY_AR[c]}» غير صالح`;
    sum += v;
  }
  if (Math.abs(sum - 100) > 0.001) return `مجموع الأوزان يجب أن يكون 100 (الحالي ${round2(sum)})`;
  return null;
}

export interface AssessmentScore { category: Category; score: number | null; maxScore: number }
export type MissingPolicy = 'zero' | 'exclude' | 'incomplete';
export interface CategoryResult { category: Category; weight: number; percent: number | null; contribution: number; count: number }
export interface SubjectFinal { final: number | null; complete: boolean; categories: CategoryResult[] }

/**
 * Weighted subject final (0–100). Each assessment is normalized to a
 * percentage of its own max; a category's percent is the mean of its
 * assessments. Missing categories follow the policy:
 *  - zero: counts as 0 (strict, end-of-term)
 *  - exclude: weights renormalize over present categories (mid-term view)
 *  - incomplete: final is null until every weighted category has a score
 */
export function computeSubjectFinal(scores: AssessmentScore[], weights: Weights, policy: MissingPolicy = 'exclude'): SubjectFinal {
  const categories: CategoryResult[] = [];
  let weighted = 0;
  let presentWeight = 0;
  let complete = true;
  for (const cat of CATEGORIES) {
    const w = weights[cat] ?? 0;
    const rows = scores.filter((s) => s.category === cat && s.score != null && s.maxScore > 0);
    const percent = rows.length
      ? round2(rows.reduce((acc, r) => acc + Math.min(100, Math.max(0, ((r.score as number) / r.maxScore) * 100)), 0) / rows.length)
      : null;
    if (percent == null && w > 0) complete = false;
    if (percent != null) { weighted += (percent * w) / 100; presentWeight += w; }
    categories.push({ category: cat, weight: w, percent, contribution: percent == null ? 0 : round2((percent * w) / 100), count: rows.length });
  }
  if (policy === 'incomplete' && !complete) return { final: null, complete, categories };
  if (policy === 'exclude') {
    if (presentWeight === 0) return { final: null, complete, categories };
    return { final: round2((weighted / presentWeight) * 100), complete, categories };
  }
  return { final: round2(weighted), complete, categories };
}

/** Term average weighted by subject credit hours; null finals are skipped. */
export function termAverage(subjects: { final: number | null; creditHours: number }[]): number | null {
  let num = 0; let den = 0;
  for (const s of subjects) {
    if (s.final == null || s.creditHours <= 0) continue;
    num += s.final * s.creditHours; den += s.creditHours;
  }
  return den === 0 ? null : round2(num / den);
}

export interface GradeBand { letter: string; arabic: string; gpa: number }
export function gradeBand(score: number): GradeBand {
  if (score >= 90) return { letter: 'A', arabic: 'ممتاز', gpa: 4.0 };
  if (score >= 85) return { letter: 'B+', arabic: 'جيد جدًا', gpa: 3.5 };
  if (score >= 80) return { letter: 'B', arabic: 'جيد جدًا', gpa: 3.0 };
  if (score >= 75) return { letter: 'C+', arabic: 'جيد', gpa: 2.5 };
  if (score >= 70) return { letter: 'C', arabic: 'جيد', gpa: 2.0 };
  if (score >= 65) return { letter: 'D+', arabic: 'متوسط', gpa: 1.5 };
  if (score >= 60) return { letter: 'D', arabic: 'متوسط', gpa: 1.0 };
  if (score >= 50) return { letter: 'E', arabic: 'مقبول', gpa: 0.5 };
  return { letter: 'F', arabic: 'راسب', gpa: 0 };
}
/** Credit-weighted GPA on a 4.0 scale. */
export function gpa(subjects: { final: number | null; creditHours: number }[]): number | null {
  let num = 0; let den = 0;
  for (const s of subjects) {
    if (s.final == null || s.creditHours <= 0) continue;
    num += gradeBand(s.final).gpa * s.creditHours; den += s.creditHours;
  }
  return den === 0 ? null : round2(num / den);
}

export interface Ranked<T> { item: T; rank: number | null }
/** Competition ranking (1,2,2,4): ties share a rank; null averages rank last with null. */
export function rankStudents<T extends { average: number | null }>(items: T[]): Ranked<T>[] {
  const sorted = [...items].sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
  const out: Ranked<T>[] = [];
  let lastAvg: number | null = null; let lastRank = 0;
  sorted.forEach((item, i) => {
    if (item.average == null) { out.push({ item, rank: null }); return; }
    if (lastAvg == null || Math.abs(item.average - lastAvg) > 0.001) { lastRank = i + 1; lastAvg = item.average; }
    out.push({ item, rank: lastRank });
  });
  return out;
}

// ---------- Attendance ----------
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';
export interface AttendanceRecord { date: string; status: AttendanceStatus }
export interface AttendanceStats {
  total: number; present: number; absent: number; late: number; excused: number;
  rate: number | null; currentStreak: number; longestStreak: number;
  monthly: { month: string; total: number; absent: number; rate: number | null }[];
}
/** Rate = (present+late) / (total − excused). Streaks count consecutive absent records in date order. */
export function attendanceStats(records: AttendanceRecord[]): AttendanceStats {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  const counts = { present: 0, absent: 0, late: 0, excused: 0 };
  let streak = 0; let longest = 0;
  const months = new Map<string, { total: number; absent: number; attended: number; excused: number }>();
  for (const r of sorted) {
    counts[r.status]++;
    if (r.status === 'absent') { streak++; longest = Math.max(longest, streak); } else streak = 0;
    const m = r.date.slice(0, 7);
    const row = months.get(m) || { total: 0, absent: 0, attended: 0, excused: 0 };
    row.total++;
    if (r.status === 'absent') row.absent++;
    if (r.status === 'present' || r.status === 'late') row.attended++;
    if (r.status === 'excused') row.excused++;
    months.set(m, row);
  }
  const denom = sorted.length - counts.excused;
  return {
    total: sorted.length, ...counts,
    rate: denom > 0 ? round2(((counts.present + counts.late) / denom) * 100) : null,
    currentStreak: streak, longestStreak: longest,
    monthly: [...months.entries()].sort().map(([month, r]) => ({
      month, total: r.total, absent: r.absent,
      rate: r.total - r.excused > 0 ? round2((r.attended / (r.total - r.excused)) * 100) : null,
    })),
  };
}
export interface RiskInput { rate: number | null; currentStreak: number; currentAverage: number | null; previousAverage: number | null }
export function atRiskReasons(input: RiskInput): string[] {
  const reasons: string[] = [];
  if (input.rate != null && input.rate < 85) reasons.push(`نسبة الحضور ${input.rate}% (أقل من 85%)`);
  if (input.currentStreak >= 3) reasons.push(`غياب متتالٍ ${input.currentStreak} أيام`);
  if (input.currentAverage != null && input.previousAverage != null && input.previousAverage - input.currentAverage >= 10) {
    reasons.push(`تراجع المعدل ${round2(input.previousAverage - input.currentAverage)} علامات`);
  }
  return reasons;
}

// ---------- Timetable ----------
export const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export interface Lesson { id?: number; classId: number; subjectId: number; teacherId: number; weekday: number; period: number; room?: string }
export interface Conflict { type: 'teacher' | 'class' | 'room'; lessonId?: number; message: string }
export function findConflicts(lessons: Lesson[], candidate: Lesson, ignoreId?: number): Conflict[] {
  const out: Conflict[] = [];
  for (const l of lessons) {
    if (ignoreId != null && l.id === ignoreId) continue;
    if (l.weekday !== candidate.weekday || l.period !== candidate.period) continue;
    const when = `${WEEKDAYS_AR[candidate.weekday]} الحصة ${candidate.period}`;
    if (l.teacherId === candidate.teacherId) out.push({ type: 'teacher', lessonId: l.id, message: `المعلم مشغول ${when}` });
    if (l.classId === candidate.classId) out.push({ type: 'class', lessonId: l.id, message: `الصف لديه حصة أصلًا ${when}` });
    if (candidate.room && l.room && normalizeArabic(l.room) === normalizeArabic(candidate.room)) {
      out.push({ type: 'room', lessonId: l.id, message: `القاعة «${candidate.room}» محجوزة ${when}` });
    }
  }
  return out;
}
export function freeSlots(
  lessons: Lesson[], teacherId: number, classId: number,
  weekdays: number[] = [0, 1, 2, 3, 4], periods: number[] = [1, 2, 3, 4, 5, 6, 7],
): { weekday: number; period: number }[] {
  const busy = new Set<string>();
  for (const l of lessons) {
    if (l.teacherId === teacherId || l.classId === classId) busy.add(`${l.weekday}:${l.period}`);
  }
  const out: { weekday: number; period: number }[] = [];
  for (const weekday of weekdays) for (const period of periods) {
    if (!busy.has(`${weekday}:${period}`)) out.push({ weekday, period });
  }
  return out;
}

// ---------- Fees (integer minor units) ----------
/** Sibling discount applies to the 2nd+ child (siblingIndex >= 1); first child pays full. */
export function feeAfterDiscount(annualMinor: number, discountPct: number, siblingIndex: number): { totalMinor: number; discountMinor: number } {
  const discountMinor = siblingIndex >= 1 ? Math.round((annualMinor * discountPct) / 100) : 0;
  return { totalMinor: annualMinor - discountMinor, discountMinor };
}
export interface InstallmentPlan { seq: number; dueDate: string; amountMinor: number }
export function addMonths(isoDate: string, months: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}
/** Equal splits; the remainder (minor units) is spread +1 over the first installments. */
export function installmentSchedule(totalMinor: number, count: number, startDate: string, intervalMonths = 1): InstallmentPlan[] {
  if (count < 1) throw new Error('عدد الأقساط يجب أن يكون 1 على الأقل');
  const base = Math.floor(totalMinor / count);
  const remainder = totalMinor - base * count;
  return Array.from({ length: count }, (_, i) => ({
    seq: i + 1,
    dueDate: addMonths(startDate, i * intervalMonths),
    amountMinor: base + (i < remainder ? 1 : 0),
  }));
}
export interface InstallmentState { id: number; dueDate: string; amountMinor: number; paidMinor: number }
export interface Allocation { installmentId: number; appliedMinor: number }
/** Allocate a payment oldest-due-first; returns allocations and any overpayment credit. */
export function allocatePayment(installments: InstallmentState[], amountMinor: number): { allocations: Allocation[]; creditMinor: number } {
  if (amountMinor <= 0) throw new Error('المبلغ يجب أن يكون أكبر من صفر');
  let left = amountMinor;
  const allocations: Allocation[] = [];
  for (const inst of [...installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)) {
    if (left <= 0) break;
    const owed = inst.amountMinor - inst.paidMinor;
    if (owed <= 0) continue;
    const applied = Math.min(owed, left);
    allocations.push({ installmentId: inst.id, appliedMinor: applied });
    left -= applied;
  }
  return { allocations, creditMinor: left };
}
export interface Aging { current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number; totalOverdue: number }
export function overdueAging(installments: InstallmentState[], today: string): Aging {
  const aging: Aging = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0, totalOverdue: 0 };
  const t = Date.parse(`${today}T00:00:00Z`);
  for (const inst of installments) {
    const owed = inst.amountMinor - inst.paidMinor;
    if (owed <= 0) continue;
    const days = Math.floor((t - Date.parse(`${inst.dueDate}T00:00:00Z`)) / 86400000);
    if (days <= 0) aging.current += owed;
    else {
      aging.totalOverdue += owed;
      if (days <= 30) aging.d1_30 += owed;
      else if (days <= 60) aging.d31_60 += owed;
      else if (days <= 90) aging.d61_90 += owed;
      else aging.d90plus += owed;
    }
  }
  return aging;
}

// ---------- CSV ----------
export function csvEscape(value: unknown): string {
  const s = value == null ? '' : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(headers: string[], rows: unknown[][]): string {
  return '﻿' + [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n') + '\n';
}
export function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const split = (line: string): string[] => {
    const out: string[] = []; let cur = ''; let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = split(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((line) => {
    const cells = split(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    return row;
  });
}
