import { useCallback, useEffect, useState } from 'react';
import { api, downloadCsv, getToken, setToken, money, fmt } from './api';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;
type Toast = (msg: string, error?: boolean) => void;
const CATEGORIES: [string, string][] = [
  ['participation', 'مشاركة'], ['homework', 'واجبات'], ['quiz', 'اختبارات قصيرة'],
  ['midterm', 'امتحان نصفي'], ['final', 'امتحان نهائي'],
];
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
const ATT: [string, string][] = [['present', 'حاضر'], ['absent', 'غائب'], ['late', 'متأخر'], ['excused', 'بعذر']];
const today = (): string => new Date().toISOString().slice(0, 10);

function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []): { data: T | null; reload: () => void; error: string } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fn().then((d) => { if (live) { setData(d); setError(''); } })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}
const Loading = () => <div className="empty">جارٍ التحميل…</div>;
const ErrBox = ({ error }: { error: string }) => (error ? <div className="card" style={{ color: 'var(--red)' }}>{error}</div> : null);

export default function App() {
  const [token, setTokenState] = useState(getToken());
  const [toastMsg, setToastMsg] = useState<{ msg: string; error?: boolean } | null>(null);
  const toast: Toast = useCallback((msg, error) => {
    setToastMsg({ msg, error });
    window.setTimeout(() => setToastMsg(null), 4200);
  }, []);
  const parentSlug = window.location.pathname.startsWith('/parent/')
    ? decodeURIComponent(window.location.pathname.slice('/parent/'.length)) : null;
  return (
    <>
      {parentSlug ? <ParentPortal slug={parentSlug} toast={toast} />
        : token ? <Shell toast={toast} onLogout={() => { setToken(''); setTokenState(''); }} />
        : <Landing toast={toast} onLogin={(t) => { setToken(t); setTokenState(t); }} />}
      {toastMsg && <div className={`toast${toastMsg.error ? ' error' : ''}`}>{toastMsg.msg}</div>}
    </>
  );
}

function Landing({ toast, onLogin }: { toast: Toast; onLogin: (t: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ name: '', email: 'demo@manhaj.app', password: 'demo1234', schoolName: '', slug: '', city: '' });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const data = mode === 'login'
        ? await api('POST', '/api/auth/login', { email: form.email, password: form.password })
        : await api('POST', '/api/auth/register', form);
      toast('أهلًا بك في منهج 🎒');
      onLogin(data.token);
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const features: [string, string, string][] = [
    ['📊', 'علامات وشهادات', 'أوزان قابلة للتعديل، معدل مرجح بالحصص، ترتيب الصف، وشهادة عربية جاهزة للطباعة.'],
    ['🛎️', 'حضور وإنذار مبكر', 'تسجيل يومي سريع، وتنبيه تلقائي عند الغياب المتكرر أو تراجع المعدل قبل فوات الأوان.'],
    ['🗓️', 'جدول بلا تعارض', 'كشف فوري لتعارض المعلم والصف والقاعة مع اقتراح الحصص الحرة.'],
    ['🧾', 'أقساط وإيصالات', 'خطط رسوم، خصم إخوة، أقساط شهرية، متأخرات، وإيصال مطبوع برقم وQR.'],
    ['👨‍👩‍👧', 'بوابة الأهل', 'ولي الأمر يرى علامات ابنه وحضوره ورصيده برقم هاتفه ورقم الطالب فقط.'],
    ['🔐', 'بياناتك عندك', 'استضافة ذاتية كاملة، عربي أولًا RTL، ويعمل كتطبيق PWA على الهاتف.'],
  ];
  return (
    <div>
      <header className="hero">
        <div className="logo">🎒</div>
        <h1>منهج · Manhaj</h1>
        <p>نظام تشغيل المدارس عربي أولًا: العلامات والحضور والأقساط والأهل — في نظام واحد هادئ، بدل الدفاتر وملفات الإكسل.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <a className="btn amber" href="#auth" style={{ textDecoration: 'none' }}>جرّب المدرسة التجريبية</a>
          <span className="small">demo@manhaj.app / demo1234 (بيانات خيالية)</span>
        </div>
      </header>
      <div className="wrap">
        <div className="grid cols-3">
          {features.map(([icon, title, body]) => (
            <div className="card" key={title}>
              <div className="feature-icon">{icon}</div>
              <h3>{title}</h3><p className="muted">{body}</p>
            </div>
          ))}
        </div>
        <div className="card" id="auth" style={{ maxWidth: 520, margin: '2rem auto 0' }}>
          <div className="row" style={{ marginBottom: '1rem' }}>
            <button className={`btn small ${mode === 'login' ? '' : 'ghost'}`} onClick={() => setMode('login')}>تسجيل الدخول</button>
            <button className={`btn small ${mode === 'register' ? '' : 'ghost'}`} onClick={() => setMode('register')}>مدرسة جديدة</button>
          </div>
          <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
            {mode === 'register' && <>
              <div><label>اسمك</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><label>اسم المدرسة</label><input value={form.schoolName} onChange={(e) => setForm({ ...form, schoolName: e.target.value })} placeholder="مدرسة النور الأهلية" /></div>
              <div><label>رابط بوابة الأهل (إنجليزي)</label><input dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="noor" /></div>
              <div><label>المدينة</label><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
            </>}
            <div><label>البريد الإلكتروني</label><input dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div><label>كلمة المرور</label><input dir="ltr" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
          </div>
          <button className="btn" style={{ width: '100%', marginTop: '1rem' }} disabled={busy} onClick={submit}>
            {busy ? 'جارٍ…' : mode === 'login' ? 'دخول' : 'إنشاء حساب المدرسة'}
          </button>
          <p className="muted small" style={{ textAlign: 'center' }}>
            من FutureMind Technologies 🇵🇸 · مفتوح المصدر برخصة MIT
          </p>
        </div>
      </div>
    </div>
  );
}

function ParentPortal({ slug, toast }: { slug: string; toast: Toast }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<Row>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { setResult(await api('POST', `/api/parent/${encodeURIComponent(slug)}`, { phone, code })); }
    catch (e) { toast((e as Error).message, true); setResult(null); } finally { setBusy(false); }
  };
  return (
    <div className="wrap" style={{ maxWidth: 760 }}>
      <div style={{ textAlign: 'center', margin: '2rem 0 1.4rem' }}>
        <div className="logo">🎒</div>
        <h1>بوابة الأهل · منهج</h1>
        <p className="muted">أدخل رقم هاتف ولي الأمر ورقم الطالب لعرض علاماته وحضوره ورصيد الرسوم.</p>
      </div>
      <div className="card">
        <div className="form-grid">
          <div><label>رقم هاتف ولي الأمر</label><input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0599…" /></div>
          <div><label>رقم الطالب</label><input dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="STU-0001" /></div>
        </div>
        <button className="btn" style={{ width: '100%', marginTop: '1rem' }} disabled={busy} onClick={submit}>
          {busy ? 'جارٍ البحث…' : 'عرض بيانات ابني'}
        </button>
      </div>
      {result && (
        <div className="grid" style={{ marginTop: '1rem' }}>
          <div className="card">
            <div className="spread">
              <div><h3 style={{ margin: 0 }}>{result.student.name}</h3>
                <span className="muted small">{result.school.name} · {result.student.className} · {result.student.code}</span></div>
              <span className="badge amber">حضور {fmt(result.attendance.rate)}%</span>
            </div>
            <p className="small muted">غياب {result.attendance.absent} · تأخر {result.attendance.late} · من أصل {result.attendance.total} يوم مسجل</p>
            <p>رصيد الرسوم المتبقي: <strong>{money(result.fees.balanceMinor, result.school.currency)}</strong>
              {result.fees.overdueMinor > 0 && <span className="badge red" style={{ marginInlineStart: '.5rem' }}>متأخر {money(result.fees.overdueMinor, result.school.currency)}</span>}</p>
          </div>
          {result.terms.map((t: Row) => (
            <div className="card" key={t.term}>
              <div className="spread"><h3 style={{ margin: 0 }}>{t.term}</h3>
                <span className="badge">المعدل {fmt(t.average)} {t.band ? `· ${t.band.arabic}` : ''}</span></div>
              <div className="table-wrap"><table>
                <thead><tr><th>المادة</th><th>العلامة</th><th>التقدير</th></tr></thead>
                <tbody>{t.subjects.map((s: Row) => (
                  <tr key={s.name}><td>{s.name}</td><td>{fmt(s.final)}</td><td>{s.band?.arabic || '—'}</td></tr>
                ))}</tbody>
              </table></div>
              {t.subjects.length === 0 && <div className="empty">لا علامات مسجلة بعد في هذا الفصل</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const NAV: [string, string][] = [
  ['dashboard', '🏠 لوحة القيادة'], ['students', '🎒 الطلاب'], ['classes', '🏫 الصفوف والمواد'],
  ['teachers', '👩‍🏫 المعلمون'], ['gradebook', '📊 دفتر العلامات'], ['attendance', '🛎️ الحضور'],
  ['timetable', '🗓️ الجدول'], ['fees', '🧾 الرسوم والأقساط'], ['reports', '📈 التقارير'], ['settings', '⚙️ الإعدادات'],
];

function Shell({ toast, onLogout }: { toast: Toast; onLogout: () => void }) {
  const [page, setPage] = useState('dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const me = useLoad(() => api('GET', '/api/me'));
  const lists = useLoad(async () => {
    const [classes, subjects, teachers, terms] = await Promise.all([
      api('GET', '/api/classes'), api('GET', '/api/subjects'), api('GET', '/api/teachers'), api('GET', '/api/terms'),
    ]);
    return { classes: classes.items, subjects: subjects.items, teachers: teachers.items, terms: terms.items };
  });
  if (me.error) return <div className="wrap"><ErrBox error={me.error} /><button className="btn" onClick={onLogout}>تسجيل الدخول من جديد</button></div>;
  if (!me.data || !lists.data) return <Loading />;
  const school = me.data.school;
  const shared = { toast, school, ...lists.data, refreshLists: lists.reload, go: setPage };
  return (
    <div className="shell">
      <div className="mobile-bar">
        <strong>🎒 منهج</strong>
        <button className="btn amber small" onClick={() => setMenuOpen(!menuOpen)}>القائمة</button>
      </div>
      <aside className={`sidebar${menuOpen ? ' open' : ''}`}>
        <div className="brand">🎒 منهج</div>
        <div className="school">{school.name} · {school.academic_year}</div>
        {NAV.map(([key, label]) => (
          <button key={key} className={`nav-btn${page === key ? ' active' : ''}`}
            onClick={() => { setPage(key); setMenuOpen(false); }}>{label}</button>
        ))}
        <button className="nav-btn" onClick={onLogout}>🚪 تسجيل الخروج</button>
        <p className="small" style={{ opacity: .75, marginTop: '1.2rem' }}>
          بوابة الأهل:<br /><span dir="ltr">/parent/{school.slug}</span>
        </p>
      </aside>
      <main className="main">
        {page === 'dashboard' && <Dashboard {...shared} />}
        {page === 'students' && <Students {...shared} />}
        {page === 'classes' && <Classes {...shared} />}
        {page === 'teachers' && <Teachers {...shared} />}
        {page === 'gradebook' && <Gradebook {...shared} />}
        {page === 'attendance' && <Attendance {...shared} />}
        {page === 'timetable' && <Timetable {...shared} />}
        {page === 'fees' && <Fees {...shared} />}
        {page === 'reports' && <Reports {...shared} />}
        {page === 'settings' && <Settings {...shared} reloadMe={me.reload} />}
      </main>
    </div>
  );
}

interface Shared { toast: Toast; school: Row; classes: Row[]; subjects: Row[]; teachers: Row[]; terms: Row[]; refreshLists: () => void; go: (p: string) => void }

function Dashboard({ toast, school, go }: Shared) {
  const dash = useLoad(() => api('GET', '/api/dashboard'));
  const risk = useLoad(() => api('GET', '/api/at-risk'));
  if (dash.error) return <ErrBox error={dash.error} />;
  if (!dash.data) return <Loading />;
  const d = dash.data;
  const att = d.attendanceToday || {};
  return (
    <div>
      <h2>🏠 {school.name}</h2>
      <div className="grid cols-4">
        <div className="card"><div className="kpi">{d.students}</div><span className="muted">طالب نشط</span></div>
        <div className="card"><div className="kpi">{d.classes}</div><span className="muted">صف · {d.teachers} معلم</span></div>
        <div className="card"><div className="kpi">{att.present || 0}</div>
          <span className="muted">حاضر اليوم · غائب {att.absent || 0} · متأخر {att.late || 0}</span></div>
        <div className="card"><div className="kpi">{fmt(d.collections.percent)}%</div>
          <span className="muted">تحصيل الرسوم ({money(d.collections.collectedMinor, school.currency)} من {money(d.collections.targetMinor, school.currency)})</span>
          <div className="bar" style={{ marginTop: '.5rem' }}><div style={{ width: `${Math.min(100, d.collections.percent || 0)}%` }} /></div></div>
      </div>
      <div className="grid cols-2" style={{ marginTop: '1rem' }}>
        <div className="card">
          <div className="spread"><h3 style={{ margin: 0 }}>🛎️ إنذار مبكر</h3>
            <button className="btn ghost small" onClick={() => go('attendance')}>الحضور</button></div>
          {!risk.data ? <Loading /> : risk.data.items.length === 0
            ? <div className="empty">لا طلاب في منطقة الخطر 🎉</div>
            : <div className="table-wrap"><table><tbody>
              {risk.data.items.slice(0, 6).map((i: Row) => (
                <tr key={i.student.id}><td><strong>{i.student.name}</strong><br />
                  <span className="muted small">{i.student.class_name}</span></td>
                  <td>{i.reasons.map((r: string) => <span key={r} className="badge red" style={{ margin: '.1rem' }}>{r}</span>)}</td></tr>
              ))}</tbody></table></div>}
          {d.overdueMinor > 0 && <p>رسوم متأخرة: <strong style={{ color: 'var(--red)' }}>{money(d.overdueMinor, school.currency)}</strong>{' '}
            <button className="btn ghost small" onClick={() => go('fees')}>متابعة التحصيل</button></p>}
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🏆 أوائل المدرسة</h3>
          {d.topStudents.length === 0 ? <div className="empty">لا علامات بعد</div> :
            <div className="table-wrap"><table><tbody>
              {d.topStudents.map((s: Row, i: number) => (
                <tr key={s.studentId}><td>{['🥇', '🥈', '🥉'][i] || `${i + 1}.`}</td>
                  <td><strong>{s.name}</strong><br /><span className="muted small">{s.className}</span></td>
                  <td><span className="badge amber">{fmt(s.average)}</span></td></tr>
              ))}</tbody></table></div>}
          <h4>أحجام الصفوف</h4>
          {d.classSizes.map((c: Row) => (
            <div key={c.name} style={{ marginBottom: '.5rem' }}>
              <div className="spread small"><span>{c.name}</span><span className="muted">{c.students}/{c.capacity}</span></div>
              <div className="bar"><div style={{ width: `${Math.min(100, (c.students / Math.max(1, c.capacity)) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      </div>
      <p className="muted small">بيانات المدرسة التجريبية خيالية بالكامل. بوابة الأهل: <span dir="ltr">/parent/{school.slug}</span>
        {' '}· <button className="btn ghost small" onClick={() => toast('انسخ الرابط من شريط العنوان وشاركه مع الأهل')}>مشاركة</button></p>
    </div>
  );
}

function Students({ toast, school, classes, terms }: Shared) {
  const [q, setQ] = useState('');
  const [classId, setClassId] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [form, setForm] = useState({ name: '', dob: '', gender: '', guardian_name: '', guardian_phone: '', class_id: '', sibling_group: '' });
  const [csv, setCsv] = useState('');
  const list = useLoad(() => api('GET', `/api/students?${new URLSearchParams({ ...(q ? { q } : {}), ...(classId ? { class_id: classId } : {}) })}`), [q, classId]);
  if (selected) return <StudentProfile id={selected} toast={toast} school={school} terms={terms} back={() => setSelected(null)} />;
  const submit = async () => {
    try {
      await api('POST', '/api/students', { ...form, class_id: form.class_id ? Number(form.class_id) : null });
      toast('أُضيف الطالب 🎒'); setShowForm(false);
      setForm({ name: '', dob: '', gender: '', guardian_name: '', guardian_phone: '', class_id: '', sibling_group: '' });
      list.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const importCsv = async () => {
    try {
      const r = await api('POST', '/api/students/import', { csv });
      toast(`استُورد ${r.imported} طالب${r.errors.length ? ` · أخطاء: ${r.errors.join('؛ ')}` : ''}`, r.errors.length > 0);
      setCsv(''); list.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div>
      <div className="spread"><h2>🎒 الطلاب</h2>
        <div className="row">
          <button className="btn ghost small" onClick={() => downloadCsv('/api/reports/students.csv', 'students.csv').catch((e) => toast(e.message, true))}>تصدير CSV</button>
          <button className="btn" onClick={() => setShowForm(!showForm)}>+ طالب جديد</button>
        </div></div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="form-grid">
          <div><label>بحث بالاسم أو الرقم أو ولي الأمر</label><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="مثال: مريم" /></div>
          <div><label>الصف</label><select value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">كل الصفوف</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        </div>
      </div>
      {showForm && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h3 style={{ marginTop: 0 }}>طالب جديد</h3>
          <div className="form-grid">
            <div><label>الاسم الكامل *</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label>تاريخ الولادة</label><input type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} /></div>
            <div><label>الجنس</label><select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">—</option><option>ذكر</option><option>أنثى</option></select></div>
            <div><label>الصف</label><select value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value })}>
              <option value="">بدون صف</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label>ولي الأمر</label><input value={form.guardian_name} onChange={(e) => setForm({ ...form, guardian_name: e.target.value })} /></div>
            <div><label>هاتف ولي الأمر</label><input dir="ltr" value={form.guardian_phone} onChange={(e) => setForm({ ...form, guardian_phone: e.target.value })} placeholder="0599…" /></div>
            <div><label>مجموعة الإخوة (لخصم الرسوم)</label><input value={form.sibling_group} onChange={(e) => setForm({ ...form, sibling_group: e.target.value })} placeholder="عائلة الشريف" /></div>
          </div>
          <button className="btn" style={{ marginTop: '1rem' }} onClick={submit}>حفظ الطالب</button>
          <hr style={{ borderColor: 'var(--line)', margin: '1.4rem 0' }} />
          <h4>استيراد جماعي CSV</h4>
          <p className="muted small">العناوين: <span dir="ltr">name,dob,gender,guardian_name,guardian_phone,class_name</span></p>
          <textarea rows={4} dir="ltr" value={csv} onChange={(e) => setCsv(e.target.value)}
            placeholder={'name,dob,gender,guardian_name,guardian_phone,class_name\nسارة علي,2016-05-01,أنثى,أم سارة,0599222333,الخامس أ'} />
          <button className="btn ghost" style={{ marginTop: '.7rem' }} onClick={importCsv} disabled={!csv.trim()}>استيراد</button>
        </div>
      )}
      <ErrBox error={list.error} />
      {!list.data ? <Loading /> : list.data.items.length === 0 ? <div className="card empty">لا طلاب مطابقين</div> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>الرقم</th><th>الاسم</th><th>الصف</th><th>ولي الأمر</th><th>الهاتف</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{list.data.items.map((s: Row) => (
            <tr key={s.id}>
              <td dir="ltr">{s.code}</td>
              <td><strong>{s.name}</strong>{s.sibling_group && <span className="badge" style={{ marginInlineStart: '.4rem' }}>{s.sibling_group}</span>}</td>
              <td>{s.class_name || '—'}</td><td>{s.guardian_name || '—'}</td>
              <td dir="ltr">{s.guardian_phone || '—'}</td>
              <td>{s.status === 'active' ? <span className="badge green">نشط</span> : <span className="badge red">منسحب</span>}</td>
              <td><button className="btn ghost small" onClick={() => setSelected(s.id)}>الملف</button></td>
            </tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
}

function StudentProfile({ id, toast, school, terms, back }: { id: number; toast: Toast; school: Row; terms: Row[]; back: () => void }) {
  const [termId, setTermId] = useState<number | null>(null);
  const [card, setCard] = useState<Row>(null);
  const profile = useLoad(() => api('GET', `/api/students/${id}`), [id]);
  if (profile.error) return <ErrBox error={profile.error} />;
  if (!profile.data) return <Loading />;
  const { student, attendance, fees } = profile.data;
  const showCard = async () => {
    try { setCard(await api('GET', `/api/report-card/${id}${termId ? `?term_id=${termId}` : ''}`)); }
    catch (e) { toast((e as Error).message, true); }
  };
  if (card) return (
    <div>
      <div className="row no-print" style={{ marginBottom: '1rem' }}>
        <button className="btn ghost" onClick={() => setCard(null)}>← عودة للملف</button>
        <button className="btn amber" onClick={() => window.print()}>🖨️ طباعة الشهادة</button>
      </div>
      <div className="sheet">
        <div className="head">
          <div style={{ fontSize: '2rem' }}>🎒</div>
          <h2 style={{ margin: '.2rem 0' }}>{card.school.name}</h2>
          <div className="muted">{card.school.city} · العام الدراسي {card.school.academic_year}</div>
          <h3>شهادة علامات — {card.term.name}</h3>
        </div>
        <div className="spread">
          <span>الطالب: <strong>{card.student.name}</strong></span>
          <span>الصف: <strong>{card.student.class_name || '—'}</strong></span>
          <span>الرقم: <strong dir="ltr">{card.student.code}</strong></span>
        </div>
        <div className="table-wrap" style={{ marginTop: '1rem' }}><table>
          <thead><tr><th>المادة</th><th>العلامة</th><th>التقدير</th></tr></thead>
          <tbody>{card.subjects.map((s: Row) => (
            <tr key={s.subjectId}><td>{s.subjectName}</td><td><strong>{fmt(s.final)}</strong></td><td>{s.band?.arabic || '—'}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="grid cols-3" style={{ marginTop: '1.2rem', textAlign: 'center' }}>
          <div className="card"><div className="kpi">{fmt(card.average)}</div>المعدل العام<br /><span className="badge amber">{card.band?.arabic || '—'}</span></div>
          <div className="card"><div className="kpi">{card.rank ?? '—'}</div>الترتيب في الصف<br /><span className="muted small">من {card.classSize} طالب</span></div>
          <div className="card"><div className="kpi">{fmt(card.attendance.rate)}%</div>نسبة الحضور<br /><span className="muted small">غياب {card.attendance.absent} يوم</span></div>
        </div>
        <div className="spread" style={{ marginTop: '2rem' }}>
          <span>توقيع مربي الصف: ____________</span><span>ختم المدرسة: ____________</span>
        </div>
      </div>
    </div>
  );
  return (
    <div>
      <button className="btn ghost" onClick={back}>← كل الطلاب</button>
      <div className="card" style={{ margin: '1rem 0' }}>
        <div className="spread">
          <div><h2 style={{ margin: 0 }}>{student.name}</h2>
            <span className="muted">{student.class_name || 'بدون صف'} · <span dir="ltr">{student.code}</span> · ولي الأمر: {student.guardian_name} <span dir="ltr">{student.guardian_phone}</span></span></div>
          <div className="row">
            <select value={termId ?? ''} onChange={(e) => setTermId(e.target.value ? Number(e.target.value) : null)} style={{ width: 'auto' }}>
              <option value="">الفصل الحالي</option>
              {terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="btn amber" onClick={showCard}>📜 الشهادة</button>
          </div>
        </div>
        <div className="grid cols-3" style={{ marginTop: '1rem' }}>
          <div><span className="muted small">نسبة الحضور</span><div className="kpi">{fmt(attendance.rate)}%</div>
            <span className="small muted">غائب {attendance.absent} · متأخر {attendance.late} · بعذر {attendance.excused}</span></div>
          <div><span className="muted small">الرسوم المدفوعة</span><div className="kpi">{money(fees.paidMinor, school.currency)}</div>
            <span className="small muted">من {money(fees.totalMinor, school.currency)}</span></div>
          <div><span className="muted small">المتبقي</span><div className="kpi">{money(fees.balanceMinor, school.currency)}</div>
            {fees.overdueMinor > 0 && <span className="badge red">متأخر {money(fees.overdueMinor, school.currency)}</span>}</div>
        </div>
      </div>
      <div className="grid cols-2">
        {profile.data.terms.map((t: Row) => (
          <div className="card" key={t.term.id}>
            <div className="spread"><h3 style={{ margin: 0 }}>{t.term.name}</h3>
              <span className="badge">المعدل {fmt(t.average)} {t.band ? `· ${t.band.arabic}` : ''} · GPA {fmt(t.gpa)}</span></div>
            <div className="table-wrap"><table>
              <thead><tr><th>المادة</th><th>العلامة</th><th>التقدير</th></tr></thead>
              <tbody>{t.subjects.map((s: Row) => (
                <tr key={s.subjectId}><td>{s.subjectName}</td><td>{fmt(s.final)}{!s.complete && <span className="badge amber" style={{ marginInlineStart: '.4rem' }}>جارٍ</span>}</td><td>{s.band?.arabic || '—'}</td></tr>
              ))}</tbody></table></div>
            {t.subjects.length === 0 && <div className="empty">لا علامات بعد</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function Classes({ toast, classes, subjects, teachers, refreshLists }: Shared) {
  const [classForm, setClassForm] = useState({ name: '', grade_level: 5, section: 'أ', capacity: 30, homeroom_teacher_id: '' });
  const [subjectForm, setSubjectForm] = useState({ name: '', code: '', credit_hours: 2 });
  const [assign, setAssign] = useState({ teacher_id: '', class_id: '', subject_id: '' });
  const assignments = useLoad(() => api('GET', '/api/assignments'));
  const add = async (path: string, body: Row, ok: string) => {
    try { await api('POST', path, body); toast(ok); refreshLists(); assignments.reload(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const del = async (path: string) => {
    try { await api('DELETE', path); toast('حُذف'); refreshLists(); assignments.reload(); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div>
      <h2>🏫 الصفوف والمواد</h2>
      <div className="grid cols-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>الصفوف</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>الصف</th><th>المستوى</th><th>السعة</th><th>مربي الصف</th><th></th></tr></thead>
            <tbody>{classes.map((c) => (
              <tr key={c.id}><td><strong>{c.name}</strong></td><td>{c.grade_level}</td><td>{c.capacity}</td>
                <td>{teachers.find((t) => t.id === c.homeroom_teacher_id)?.name || '—'}</td>
                <td><button className="btn danger small" onClick={() => del(`/api/classes/${c.id}`)}>حذف</button></td></tr>
            ))}</tbody></table></div>
          {classes.length === 0 && <div className="empty">لا صفوف بعد</div>}
          <div className="form-grid" style={{ marginTop: '1rem' }}>
            <div><label>اسم الصف</label><input value={classForm.name} onChange={(e) => setClassForm({ ...classForm, name: e.target.value })} placeholder="الخامس أ" /></div>
            <div><label>المستوى (1-12)</label><input type="number" value={classForm.grade_level} onChange={(e) => setClassForm({ ...classForm, grade_level: Number(e.target.value) })} /></div>
            <div><label>الشعبة</label><input value={classForm.section} onChange={(e) => setClassForm({ ...classForm, section: e.target.value })} /></div>
            <div><label>السعة</label><input type="number" value={classForm.capacity} onChange={(e) => setClassForm({ ...classForm, capacity: Number(e.target.value) })} /></div>
            <div><label>مربي الصف</label><select value={classForm.homeroom_teacher_id} onChange={(e) => setClassForm({ ...classForm, homeroom_teacher_id: e.target.value })}>
              <option value="">—</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          </div>
          <button className="btn" style={{ marginTop: '.8rem' }} onClick={() => add('/api/classes',
            { ...classForm, homeroom_teacher_id: classForm.homeroom_teacher_id ? Number(classForm.homeroom_teacher_id) : null }, 'أُضيف الصف')}>إضافة صف</button>
        </div>
        <div className="grid">
          <div className="card">
            <h3 style={{ marginTop: 0 }}>المواد (الحصص الأسبوعية ترجّح المعدل)</h3>
            <div className="table-wrap"><table>
              <thead><tr><th>المادة</th><th>الرمز</th><th>الحصص</th><th></th></tr></thead>
              <tbody>{subjects.map((s) => (
                <tr key={s.id}><td><strong>{s.name}</strong></td><td dir="ltr">{s.code}</td><td>{s.credit_hours}</td>
                  <td><button className="btn danger small" onClick={() => del(`/api/subjects/${s.id}`)}>حذف</button></td></tr>
              ))}</tbody></table></div>
            <div className="form-grid" style={{ marginTop: '1rem' }}>
              <div><label>اسم المادة</label><input value={subjectForm.name} onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })} /></div>
              <div><label>الرمز</label><input dir="ltr" value={subjectForm.code} onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })} /></div>
              <div><label>الحصص الأسبوعية</label><input type="number" step="0.5" value={subjectForm.credit_hours} onChange={(e) => setSubjectForm({ ...subjectForm, credit_hours: Number(e.target.value) })} /></div>
            </div>
            <button className="btn" style={{ marginTop: '.8rem' }} onClick={() => add('/api/subjects', subjectForm, 'أُضيفت المادة')}>إضافة مادة</button>
          </div>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>إسناد المعلمين</h3>
            <div className="form-grid">
              <div><label>المعلم</label><select value={assign.teacher_id} onChange={(e) => setAssign({ ...assign, teacher_id: e.target.value })}>
                <option value="">اختر…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
              <div><label>الصف</label><select value={assign.class_id} onChange={(e) => setAssign({ ...assign, class_id: e.target.value })}>
                <option value="">اختر…</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div><label>المادة</label><select value={assign.subject_id} onChange={(e) => setAssign({ ...assign, subject_id: e.target.value })}>
                <option value="">اختر…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            </div>
            <button className="btn ghost" style={{ marginTop: '.8rem' }} onClick={() => add('/api/assignments',
              { teacher_id: Number(assign.teacher_id), class_id: Number(assign.class_id), subject_id: Number(assign.subject_id) }, 'تم الإسناد')}>إسناد</button>
            {!assignments.data ? <Loading /> : (
              <div className="table-wrap" style={{ marginTop: '.8rem', maxHeight: 260, overflowY: 'auto' }}><table>
                <tbody>{assignments.data.items.map((a: Row) => (
                  <tr key={a.id}><td>{a.teacher_name}</td><td>{a.subject_name}</td><td>{a.class_name}</td>
                    <td><button className="btn danger small" onClick={() => del(`/api/assignments/${a.id}`)}>حذف</button></td></tr>
                ))}</tbody></table></div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Teachers({ toast, teachers, refreshLists }: Shared) {
  const [form, setForm] = useState({ name: '', specialty: '', phone: '', email: '' });
  const add = async () => {
    try { await api('POST', '/api/teachers', form); toast('أُضيف المعلم'); setForm({ name: '', specialty: '', phone: '', email: '' }); refreshLists(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const del = async (id: number) => {
    try { await api('DELETE', `/api/teachers/${id}`); toast('حُذف المعلم'); refreshLists(); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div>
      <h2>👩‍🏫 المعلمون</h2>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="form-grid">
          <div><label>الاسم</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div><label>التخصص</label><input value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} /></div>
          <div><label>الهاتف</label><input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div><label>البريد</label><input dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        </div>
        <button className="btn" style={{ marginTop: '.8rem' }} onClick={add}>إضافة معلم</button>
      </div>
      {teachers.length === 0 ? <div className="card empty">لا معلمون بعد</div> : (
        <div className="grid cols-3">{teachers.map((t) => (
          <div className="card" key={t.id}>
            <div className="spread"><strong>{t.name}</strong><span className="badge">{t.specialty || 'عام'}</span></div>
            <p className="muted small" dir="ltr" style={{ textAlign: 'right' }}>{t.phone}<br />{t.email}</p>
            <button className="btn danger small" onClick={() => del(t.id)}>حذف</button>
          </div>
        ))}</div>
      )}
    </div>
  );
}

function Gradebook({ toast, classes, subjects, terms }: Shared) {
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [termId, setTermId] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [assessment, setAssessment] = useState({ category: 'quiz', title: '', max_score: 20 });
  const ready = classId && subjectId && termId;
  const gb = useLoad(
    () => (ready ? api('GET', `/api/gradebook?class_id=${classId}&subject_id=${subjectId}&term_id=${termId}`) : Promise.resolve(null)),
    [classId, subjectId, termId],
  );
  const save = async () => {
    const scores = Object.entries(edits).map(([key, value]) => {
      const [assessmentId, studentId] = key.split(':').map(Number);
      return { assessment_id: assessmentId, student_id: studentId, score: value === '' ? null : Number(value) };
    });
    if (!scores.length) { toast('لا تعديلات لحفظها'); return; }
    try {
      const r = await api('POST', '/api/scores', { scores });
      toast(`حُفظت ${r.saved} علامة ✅`); setEdits({}); gb.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const addAssessment = async () => {
    try {
      await api('POST', '/api/assessments', {
        ...assessment, class_id: Number(classId), subject_id: Number(subjectId), term_id: Number(termId),
      });
      toast('أُضيف التقييم'); setAssessment({ category: 'quiz', title: '', max_score: 20 }); gb.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div>
      <h2>📊 دفتر العلامات</h2>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="form-grid">
          <div><label>الصف</label><select value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">اختر الصف…</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label>المادة</label><select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">اختر المادة…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label>الفصل</label><select value={termId} onChange={(e) => setTermId(e.target.value)}>
            <option value="">اختر الفصل…</option>{terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
        </div>
      </div>
      {!ready ? <div className="card empty">اختر الصف والمادة والفصل لعرض دفتر العلامات</div>
        : gb.error ? <ErrBox error={gb.error} />
        : !gb.data ? <Loading /> : (
          <>
            <div className="card" style={{ marginBottom: '1rem' }}>
              <div className="spread">
                <span className="small muted">الأوزان: {CATEGORIES.map(([key, label]) => `${label} ${gb.data.weights[key]}%`).join(' · ')}</span>
                <div className="row">
                  <button className="btn ghost small" onClick={() => downloadCsv(
                    `/api/reports/class-results.csv?class_id=${classId}&term_id=${termId}`, 'class-results.csv',
                  ).catch((e) => toast(e.message, true))}>كشف نتائج الصف CSV</button>
                  <button className="btn amber" onClick={save} disabled={Object.keys(edits).length === 0}>
                    حفظ العلامات ({Object.keys(edits).length})</button>
                </div>
              </div>
              <div className="form-grid" style={{ marginTop: '1rem' }}>
                <div><label>نوع التقييم الجديد</label><select value={assessment.category}
                  onChange={(e) => setAssessment({ ...assessment, category: e.target.value })}>
                  {CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
                <div><label>العنوان</label><input value={assessment.title} placeholder="اختبار الوحدة الثانية"
                  onChange={(e) => setAssessment({ ...assessment, title: e.target.value })} /></div>
                <div><label>العلامة القصوى</label><input type="number" value={assessment.max_score}
                  onChange={(e) => setAssessment({ ...assessment, max_score: Number(e.target.value) })} /></div>
                <div style={{ alignSelf: 'end' }}><button className="btn ghost" onClick={addAssessment}>+ إضافة تقييم</button></div>
              </div>
            </div>
            {gb.data.assessments.length === 0 ? <div className="card empty">لا تقييمات بعد — أضف أول تقييم أعلاه</div> : (
              <div className="card table-wrap"><table>
                <thead><tr><th>الترتيب</th><th>الطالب</th>
                  {gb.data.assessments.map((a: Row) => (
                    <th key={a.id}>{a.title}<br /><span className="muted">/{a.max_score} · {CATEGORIES.find(([k]) => k === a.category)?.[1]}</span></th>
                  ))}
                  <th>النهائية</th><th>التقدير</th></tr></thead>
                <tbody>{gb.data.rows.map((r: Row) => (
                  <tr key={r.student.id}>
                    <td>{r.rank ?? '—'}</td>
                    <td><strong>{r.student.name}</strong><br /><span className="muted small" dir="ltr">{r.student.code}</span></td>
                    {gb.data.assessments.map((a: Row) => {
                      const key = `${a.id}:${r.student.id}`;
                      return <td key={a.id}><input className="score-input" type="number" min="0" max={a.max_score}
                        value={key in edits ? edits[key] : (r.scores[a.id] ?? '')}
                        onChange={(e) => setEdits({ ...edits, [key]: e.target.value })} /></td>;
                    })}
                    <td><strong>{fmt(r.final)}</strong>{!r.complete && <span className="badge amber" style={{ marginInlineStart: '.3rem' }}>جارٍ</span>}</td>
                    <td>{r.band?.arabic || '—'}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
            <p className="muted small">العلامة النهائية مرجحة بأوزان المدرسة، وكل تقييم يُطبَّع على علامته القصوى. الفئات الناقصة تُستبعد وتُعاد موازنة الأوزان حتى يكتمل الفصل.</p>
          </>
        )}
    </div>
  );
}

function Attendance({ toast, classes }: Shared) {
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(today());
  const [marks, setMarks] = useState<Record<number, string>>({});
  const roster = useLoad(
    () => (classId ? api('GET', `/api/attendance?class_id=${classId}&date=${date}`) : Promise.resolve(null)),
    [classId, date],
  );
  const risk = useLoad(() => api('GET', '/api/at-risk'));
  useEffect(() => { setMarks({}); }, [classId, date]);
  const save = async () => {
    if (!roster.data) return;
    const records = roster.data.rows.map((r: Row) => ({
      student_id: r.student.id, status: marks[r.student.id] || r.status,
    }));
    try {
      const r = await api('POST', '/api/attendance', { date, records });
      toast(`سُجّل حضور ${r.saved} طالب 🛎️`); roster.reload(); risk.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div>
      <h2>🛎️ الحضور والغياب</h2>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="form-grid">
          <div><label>الصف</label><select value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">اختر الصف…</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label>التاريخ</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div style={{ alignSelf: 'end' }}><button className="btn amber" onClick={save} disabled={!roster.data}>حفظ الحضور</button></div>
        </div>
      </div>
      {!classId ? <div className="card empty">اختر صفًا لتسجيل الحضور</div>
        : !roster.data ? <Loading /> : roster.data.rows.length === 0 ? <div className="card empty">لا طلاب في هذا الصف</div> : (
          <div className="card table-wrap" style={{ marginBottom: '1rem' }}><table>
            <thead><tr><th>الطالب</th><th>الحالة</th></tr></thead>
            <tbody>{roster.data.rows.map((r: Row) => {
              const current = marks[r.student.id] || r.status;
              return <tr key={r.student.id}>
                <td><strong>{r.student.name}</strong> <span className="muted small" dir="ltr">{r.student.code}</span>
                  {r.marked && <span className="badge" style={{ marginInlineStart: '.4rem' }}>مسجل</span>}</td>
                <td><div className="row">{ATT.map(([key, label]) => (
                  <button key={key} className={`att-btn${current === key ? ` on-${key}` : ''}`}
                    onClick={() => setMarks({ ...marks, [r.student.id]: key })}>{label}</button>
                ))}</div></td>
              </tr>;
            })}</tbody></table></div>
        )}
      <div className="card">
        <h3 style={{ marginTop: 0 }}>⚠️ قائمة الإنذار المبكر</h3>
        <p className="muted small">حضور أقل من 85%، أو غياب متتالٍ 3 أيام فأكثر، أو تراجع المعدل 10 علامات فأكثر بين الفصلين.</p>
        {!risk.data ? <Loading /> : risk.data.items.length === 0 ? <div className="empty">لا طلاب في منطقة الخطر 🎉</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>الطالب</th><th>الصف</th><th>الحضور</th><th>المعدل</th><th>الأسباب</th></tr></thead>
            <tbody>{risk.data.items.map((i: Row) => (
              <tr key={i.student.id}><td><strong>{i.student.name}</strong></td><td>{i.student.class_name}</td>
                <td>{fmt(i.attendance.rate)}%</td><td>{fmt(i.currentAverage)}</td>
                <td>{i.reasons.map((r: string) => <span key={r} className="badge red" style={{ margin: '.1rem' }}>{r}</span>)}</td></tr>
            ))}</tbody></table></div>
        )}
      </div>
    </div>
  );
}

function Timetable({ toast, classes, subjects, teachers }: Shared) {
  const [view, setView] = useState<'class' | 'teacher'>('class');
  const [classId, setClassId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [form, setForm] = useState({ class_id: '', subject_id: '', teacher_id: '', weekday: 0, period: 1, room: '' });
  const [suggestions, setSuggestions] = useState<Row[]>([]);
  const lessons = useLoad(() => api('GET', '/api/lessons'));
  const shown = (lessons.data?.items || []).filter((l: Row) =>
    view === 'class' ? String(l.class_id) === classId : String(l.teacher_id) === teacherId);
  const add = async () => {
    try {
      await api('POST', '/api/lessons', {
        class_id: Number(form.class_id), subject_id: Number(form.subject_id), teacher_id: Number(form.teacher_id),
        weekday: Number(form.weekday), period: Number(form.period), room: form.room,
      });
      toast('أُضيفت الحصة 🗓️'); setSuggestions([]); lessons.reload();
    } catch (e) {
      toast((e as Error).message, true);
      // Fetch free-slot suggestions for this teacher+class pair.
      if (form.teacher_id && form.class_id) {
        const r = await api('GET', `/api/free-slots?teacher_id=${form.teacher_id}&class_id=${form.class_id}`).catch(() => null);
        if (r) setSuggestions(r.items.slice(0, 10));
      }
    }
  };
  const del = async (id: number) => {
    try { await api('DELETE', `/api/lessons/${id}`); toast('حُذفت الحصة'); lessons.reload(); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div>
      <h2>🗓️ جدول الحصص</h2>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="row" style={{ marginBottom: '.8rem' }}>
          <button className={`btn small ${view === 'class' ? '' : 'ghost'}`} onClick={() => setView('class')}>حسب الصف</button>
          <button className={`btn small ${view === 'teacher' ? '' : 'ghost'}`} onClick={() => setView('teacher')}>حسب المعلم</button>
          {view === 'class'
            ? <select value={classId} onChange={(e) => setClassId(e.target.value)} style={{ width: 'auto' }}>
                <option value="">اختر الصف…</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            : <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)} style={{ width: 'auto' }}>
                <option value="">اختر المعلم…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
        </div>
        {!(view === 'class' ? classId : teacherId) ? <div className="empty">اختر {view === 'class' ? 'صفًا' : 'معلمًا'} لعرض الجدول الأسبوعي</div>
          : !lessons.data ? <Loading /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>الحصة</th>{WEEKDAYS.map((d) => <th key={d}>{d}</th>)}</tr></thead>
              <tbody>{[1, 2, 3, 4, 5, 6, 7].map((period) => (
                <tr key={period}><td><strong>{period}</strong></td>
                  {WEEKDAYS.map((_, weekday) => {
                    const lesson = shown.find((l: Row) => l.weekday === weekday && l.period === period);
                    return <td key={weekday}>{lesson ? (
                      <div><strong>{lesson.subject_name}</strong><br />
                        <span className="muted small">{view === 'class' ? lesson.teacher_name : lesson.class_name}
                          {lesson.room ? ` · ${lesson.room}` : ''}</span><br />
                        <button className="btn danger small" onClick={() => del(lesson.id)}>حذف</button></div>
                    ) : <span className="muted">—</span>}</td>;
                  })}</tr>
              ))}</tbody></table></div>
          )}
      </div>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>إضافة حصة (مع كشف التعارض)</h3>
        <div className="form-grid">
          <div><label>الصف</label><select value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value })}>
            <option value="">اختر…</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label>المادة</label><select value={form.subject_id} onChange={(e) => setForm({ ...form, subject_id: e.target.value })}>
            <option value="">اختر…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label>المعلم</label><select value={form.teacher_id} onChange={(e) => setForm({ ...form, teacher_id: e.target.value })}>
            <option value="">اختر…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div><label>اليوم</label><select value={form.weekday} onChange={(e) => setForm({ ...form, weekday: Number(e.target.value) })}>
            {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
          <div><label>الحصة</label><input type="number" min="1" max="10" value={form.period}
            onChange={(e) => setForm({ ...form, period: Number(e.target.value) })} /></div>
          <div><label>القاعة</label><input value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} /></div>
        </div>
        <button className="btn" style={{ marginTop: '.8rem' }} onClick={add}>إضافة الحصة</button>
        {suggestions.length > 0 && (
          <p className="small" style={{ marginTop: '1rem' }}>حصص حرة لهذا المعلم والصف:{' '}
            {suggestions.map((s) => (
              <button key={`${s.weekday}-${s.period}`} className="badge amber" style={{ border: 0, margin: '.15rem', cursor: 'pointer' }}
                onClick={() => setForm({ ...form, weekday: s.weekday, period: s.period })}>
                {WEEKDAYS[s.weekday]} · الحصة {s.period}</button>
            ))}</p>
        )}
      </div>
    </div>
  );
}

function Fees({ toast, school }: Shared) {
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [planForm, setPlanForm] = useState({ grade_level: 5, name: '', annual: 2000, sibling_discount_pct: 15, installments_count: 4 });
  const [generatePlan, setGeneratePlan] = useState('');
  const [startDate, setStartDate] = useState(today());
  const [payFor, setPayFor] = useState<Row>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [receipt, setReceipt] = useState<Row>(null);
  const plans = useLoad(() => api('GET', '/api/fee-plans'));
  const fees = useLoad(() => api('GET', `/api/fees${overdueOnly ? '?overdue=1' : ''}`), [overdueOnly]);
  const addPlan = async () => {
    try {
      await api('POST', '/api/fee-plans', {
        grade_level: Number(planForm.grade_level), name: planForm.name || `رسوم الصف ${planForm.grade_level}`,
        annual_minor: Math.round(Number(planForm.annual) * 100),
        sibling_discount_pct: Number(planForm.sibling_discount_pct),
        installments_count: Number(planForm.installments_count),
      });
      toast('أُضيفت خطة الرسوم'); plans.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const generate = async () => {
    if (!generatePlan) { toast('اختر خطة الرسوم أولًا', true); return; }
    try {
      const r = await api('POST', '/api/fees/generate', { plan_id: Number(generatePlan), start_date: startDate });
      toast(`وُلّدت رسوم ${r.created} طالب (تُخطي ${r.skipped} موجود مسبقًا)`); fees.reload();
    } catch (e) { toast((e as Error).message, true); }
  };
  const pay = async () => {
    try {
      const r = await api('POST', `/api/fees/${payFor.id}/payments`, {
        amount_minor: Math.round(Number(payAmount) * 100), method: payMethod,
      });
      toast(`سُجّلت الدفعة — إيصال ${r.receiptNo} 🧾`);
      setPayFor(null); setPayAmount(''); fees.reload();
      setReceipt(await api('GET', `/api/receipts/${r.paymentId}`));
    } catch (e) { toast((e as Error).message, true); }
  };
  if (receipt) return (
    <div>
      <div className="row no-print" style={{ marginBottom: '1rem' }}>
        <button className="btn ghost" onClick={() => setReceipt(null)}>← عودة للرسوم</button>
        <button className="btn amber" onClick={() => window.print()}>🖨️ طباعة الإيصال</button>
      </div>
      <div className="sheet" style={{ maxWidth: 560 }}>
        <div className="head"><div style={{ fontSize: '2rem' }}>🧾</div>
          <h2 style={{ margin: '.2rem 0' }}>{receipt.school.name}</h2>
          <div className="muted">إيصال قبض رسوم · {receipt.payment.receipt_no}</div></div>
        <table><tbody>
          <tr><td>الطالب</td><td><strong>{receipt.payment.student_name}</strong> ({receipt.payment.student_code})</td></tr>
          <tr><td>الصف</td><td>{receipt.payment.class_name || '—'}</td></tr>
          <tr><td>ولي الأمر</td><td>{receipt.payment.guardian_name || '—'}</td></tr>
          <tr><td>الخطة</td><td>{receipt.payment.plan_name}</td></tr>
          <tr><td>المبلغ</td><td><strong>{money(receipt.payment.amount_minor, receipt.school.currency)}</strong></td></tr>
          <tr><td>طريقة الدفع</td><td>{receipt.payment.method === 'cash' ? 'نقدًا' : receipt.payment.method === 'transfer' ? 'تحويل' : receipt.payment.method}</td></tr>
          <tr><td>التاريخ</td><td>{receipt.payment.date}</td></tr>
        </tbody></table>
        {receipt.qr && <div style={{ textAlign: 'center', marginTop: '1rem' }}>
          <img src={receipt.qr} alt="QR الإيصال" width="130" height="130" /></div>}
        <p className="muted small" style={{ textAlign: 'center' }}>شكرًا لثقتكم بمدرستنا 🎒</p>
      </div>
    </div>
  );
  return (
    <div>
      <div className="spread"><h2>🧾 الرسوم والأقساط</h2>
        <div className="row">
          <button className={`btn small ${overdueOnly ? 'amber' : 'ghost'}`} onClick={() => setOverdueOnly(!overdueOnly)}>
            {overdueOnly ? 'عرض الكل' : 'المتأخرات فقط'}</button>
          <button className="btn ghost small" onClick={() => downloadCsv('/api/reports/fees.csv', 'fees.csv').catch((e) => toast(e.message, true))}>تصدير CSV</button>
        </div></div>
      {fees.data && (
        <div className="grid cols-4" style={{ marginBottom: '1rem' }}>
          <div className="card"><div className="kpi">{money(fees.data.totals.totalMinor, school.currency)}</div><span className="muted">إجمالي الرسوم</span></div>
          <div className="card"><div className="kpi" style={{ color: 'var(--green)' }}>{money(fees.data.totals.paidMinor, school.currency)}</div><span className="muted">المحصّل</span></div>
          <div className="card"><div className="kpi">{money(fees.data.totals.balanceMinor, school.currency)}</div><span className="muted">المتبقي</span></div>
          <div className="card"><div className="kpi" style={{ color: 'var(--red)' }}>{money(fees.data.totals.overdueMinor, school.currency)}</div><span className="muted">المتأخر</span></div>
        </div>
      )}
      <div className="grid cols-2" style={{ marginBottom: '1rem' }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>خطط الرسوم</h3>
          {!plans.data ? <Loading /> : plans.data.items.length === 0 ? <div className="empty">لا خطط بعد</div> : (
            <div className="table-wrap"><table>
              <thead><tr><th>الخطة</th><th>السنوي</th><th>خصم الإخوة</th><th>الأقساط</th></tr></thead>
              <tbody>{plans.data.items.map((p: Row) => (
                <tr key={p.id}><td><strong>{p.name}</strong></td><td>{money(p.annual_minor, school.currency)}</td>
                  <td>{p.sibling_discount_pct}%</td><td>{p.installments_count}</td></tr>
              ))}</tbody></table></div>
          )}
          <div className="form-grid" style={{ marginTop: '1rem' }}>
            <div><label>المستوى</label><input type="number" value={planForm.grade_level}
              onChange={(e) => setPlanForm({ ...planForm, grade_level: Number(e.target.value) })} /></div>
            <div><label>الاسم</label><input value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} placeholder="رسوم الصف الخامس" /></div>
            <div><label>الرسوم السنوية</label><input type="number" value={planForm.annual}
              onChange={(e) => setPlanForm({ ...planForm, annual: Number(e.target.value) })} /></div>
            <div><label>خصم الإخوة %</label><input type="number" value={planForm.sibling_discount_pct}
              onChange={(e) => setPlanForm({ ...planForm, sibling_discount_pct: Number(e.target.value) })} /></div>
            <div><label>عدد الأقساط</label><input type="number" value={planForm.installments_count}
              onChange={(e) => setPlanForm({ ...planForm, installments_count: Number(e.target.value) })} /></div>
          </div>
          <button className="btn ghost" style={{ marginTop: '.8rem' }} onClick={addPlan}>إضافة خطة</button>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>توليد رسوم الطلاب</h3>
          <p className="muted small">ينشئ أقساطًا لكل طالب نشط في مستوى الخطة. الطفل الأول يدفع كاملًا، وإخوته يحصلون على الخصم. التوليد المتكرر آمن ولا يكرر.</p>
          <div className="form-grid">
            <div><label>الخطة</label><select value={generatePlan} onChange={(e) => setGeneratePlan(e.target.value)}>
              <option value="">اختر الخطة…</option>
              {(plans.data?.items || []).map((p: Row) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div><label>تاريخ أول قسط</label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
          </div>
          <button className="btn" style={{ marginTop: '.8rem' }} onClick={generate}>توليد الأقساط</button>
          {payFor && (
            <div style={{ marginTop: '1.4rem', borderTop: '1px solid var(--line)', paddingTop: '1rem' }}>
              <h4>تسجيل دفعة — {payFor.student_name} (المتبقي {money(payFor.balance_minor, school.currency)})</h4>
              <div className="form-grid">
                <div><label>المبلغ</label><input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></div>
                <div><label>الطريقة</label><select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="cash">نقدًا</option><option value="transfer">تحويل</option><option value="card">بطاقة</option></select></div>
              </div>
              <div className="row" style={{ marginTop: '.8rem' }}>
                <button className="btn amber" onClick={pay} disabled={!payAmount}>تسجيل وإصدار إيصال</button>
                <button className="btn ghost" onClick={() => setPayFor(null)}>إلغاء</button>
              </div>
              <p className="muted small">تُوزَّع الدفعة على الأقساط الأقدم استحقاقًا أولًا.</p>
            </div>
          )}
        </div>
      </div>
      <ErrBox error={fees.error} />
      {!fees.data ? <Loading /> : fees.data.items.length === 0
        ? <div className="card empty">{overdueOnly ? 'لا متأخرات 🎉' : 'لا رسوم مولّدة بعد'}</div> : (
          <div className="card table-wrap"><table>
            <thead><tr><th>الطالب</th><th>الصف</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>المتأخر</th><th>الأقساط</th><th></th></tr></thead>
            <tbody>{fees.data.items.map((f: Row) => (
              <tr key={f.id}>
                <td><strong>{f.student_name}</strong><br /><span className="muted small" dir="ltr">{f.student_code}</span>
                  {f.discount_minor > 0 && <span className="badge green" style={{ marginInlineStart: '.3rem' }}>خصم إخوة</span>}</td>
                <td>{f.class_name || '—'}</td>
                <td>{money(f.total_minor, school.currency)}</td>
                <td>{money(f.paid_minor, school.currency)}</td>
                <td><strong>{money(f.balance_minor, school.currency)}</strong></td>
                <td>{f.overdue_minor > 0 ? <span className="badge red">{money(f.overdue_minor, school.currency)}</span> : '—'}</td>
                <td>{f.installments.map((i: Row) => (
                  <span key={i.id} className={`badge ${i.paid_minor >= i.amount_minor ? 'green' : i.due_date < today() ? 'red' : ''}`}
                    style={{ margin: '.1rem' }} title={`${i.due_date} · ${money(i.amount_minor, school.currency)}`}>
                    {i.seq}{i.paid_minor >= i.amount_minor ? ' ✓' : ''}</span>
                ))}</td>
                <td>{f.balance_minor > 0 && <button className="btn small" onClick={() => setPayFor(f)}>دفعة</button>}</td>
              </tr>))}</tbody></table></div>
        )}
    </div>
  );
}

function Reports({ toast, classes, terms }: Shared) {
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const dash = useLoad(() => api('GET', '/api/dashboard'));
  const audit = useLoad(() => api('GET', '/api/audit'));
  const notes = useLoad(() => api('GET', '/api/notifications'));
  const dl = (path: string, name: string) => downloadCsv(path, name).catch((e) => toast(e.message, true));
  return (
    <div>
      <h2>📈 التقارير</h2>
      <div className="grid cols-3" style={{ marginBottom: '1rem' }}>
        <div className="card"><h3 style={{ marginTop: 0 }}>🎒 كشف الطلاب</h3>
          <p className="muted small">كل الطلاب مع الصف وولي الأمر والهاتف (CSV يفتح في إكسل بالعربية).</p>
          <button className="btn ghost" onClick={() => dl('/api/reports/students.csv', 'students.csv')}>تنزيل CSV</button></div>
        <div className="card"><h3 style={{ marginTop: 0 }}>🧾 كشف الرسوم</h3>
          <p className="muted small">الإجمالي والمدفوع والمتبقي والمتأخر لكل طالب.</p>
          <button className="btn ghost" onClick={() => dl('/api/reports/fees.csv', 'fees.csv')}>تنزيل CSV</button></div>
        <div className="card"><h3 style={{ marginTop: 0 }}>📊 نتائج صف</h3>
          <div className="form-grid">
            <div><label>الصف</label><select value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">اختر…</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label>الفصل</label><select value={termId} onChange={(e) => setTermId(e.target.value)}>
              <option value="">اختر…</option>{terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          </div>
          <button className="btn ghost" style={{ marginTop: '.7rem' }} disabled={!classId || !termId}
            onClick={() => dl(`/api/reports/class-results.csv?class_id=${classId}&term_id=${termId}`, 'class-results.csv')}>تنزيل CSV</button></div>
      </div>
      {dash.data && (
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h3 style={{ marginTop: 0 }}>ملخص المدرسة</h3>
          <p>الطلاب النشطون <strong>{dash.data.students}</strong> · المعلمون <strong>{dash.data.teachers}</strong> ·
            الصفوف <strong>{dash.data.classes}</strong> · تحصيل الرسوم <strong>{fmt(dash.data.collections.percent)}%</strong></p>
        </div>
      )}
      <div className="grid cols-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🔔 سجل الإشعارات</h3>
          <p className="muted small">القناة الحالية: سجل داخلي. واتساب/SMS قابلة للربط (انظر README).</p>
          {!notes.data ? <Loading /> : notes.data.items.length === 0 ? <div className="empty">لا إشعارات بعد</div> : (
            <div className="table-wrap"><table><tbody>
              {notes.data.items.slice(0, 12).map((n: Row) => (
                <tr key={n.id}><td><strong>{n.title}</strong><br /><span className="muted small">{n.body}</span></td>
                  <td className="muted small">{n.created_at}</td></tr>
              ))}</tbody></table></div>
          )}
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>🧾 سجل التدقيق</h3>
          {!audit.data ? <Loading /> : audit.data.items.length === 0 ? <div className="empty">لا نشاط بعد</div> : (
            <div className="table-wrap"><table><tbody>
              {audit.data.items.slice(0, 12).map((a: Row) => (
                <tr key={a.id}><td><strong>{a.action}</strong><br /><span className="muted small">{a.details} · {a.actor}</span></td>
                  <td className="muted small">{a.created_at}</td></tr>
              ))}</tbody></table></div>
          )}
        </div>
      </div>
    </div>
  );
}

function Settings({ toast, school, terms, refreshLists, reloadMe }: Shared & { reloadMe: () => void }) {
  const [form, setForm] = useState({
    name: school.name, city: school.city, currency: school.currency, academic_year: school.academic_year,
  });
  const [weights, setWeights] = useState<Record<string, number>>({ ...school.weights });
  const [termName, setTermName] = useState('');
  const sum = CATEGORIES.reduce((a, [key]) => a + (Number(weights[key]) || 0), 0);
  const saveSchool = async () => {
    try { await api('PUT', '/api/school', form); toast('حُفظت إعدادات المدرسة'); reloadMe(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const saveWeights = async () => {
    try { await api('PUT', '/api/school', { weights }); toast('حُفظت أوزان العلامات — تُعاد حساب النهائيات فورًا'); reloadMe(); }
    catch (e) { toast((e as Error).message, true); }
  };
  const addTerm = async () => {
    try {
      await api('POST', '/api/terms', { name: termName, sort: terms.length + 1 });
      toast('أُضيف الفصل'); setTermName(''); refreshLists();
    } catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div>
      <h2>⚙️ الإعدادات</h2>
      <div className="grid cols-2">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>بيانات المدرسة</h3>
          <div className="form-grid">
            <div><label>اسم المدرسة</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label>المدينة</label><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
            <div><label>العملة</label><select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
              <option value="ILS">شيكل ₪</option><option value="JOD">دينار أردني</option>
              <option value="USD">دولار</option><option value="EGP">جنيه مصري</option><option value="SAR">ريال سعودي</option></select></div>
            <div><label>العام الدراسي</label><input value={form.academic_year} onChange={(e) => setForm({ ...form, academic_year: e.target.value })} /></div>
          </div>
          <button className="btn" style={{ marginTop: '.9rem' }} onClick={saveSchool}>حفظ</button>
          <p className="muted small" style={{ marginTop: '1.2rem' }}>
            رابط بوابة الأهل: <span dir="ltr">/parent/{school.slug}</span><br />
            شاركه مع الأهل؛ يدخل ولي الأمر برقم هاتفه ورقم الطالب فقط.
          </p>
          <h4>الفصول الدراسية</h4>
          <div className="row">{terms.map((t) => <span key={t.id} className="badge">{t.name}</span>)}</div>
          <div className="row" style={{ marginTop: '.8rem' }}>
            <input value={termName} onChange={(e) => setTermName(e.target.value)} placeholder="فصل صيفي" style={{ maxWidth: 220 }} />
            <button className="btn ghost small" onClick={addTerm} disabled={!termName.trim()}>إضافة فصل</button>
          </div>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>أوزان العلامات (%)</h3>
          <p className="muted small">كيف تتكون العلامة النهائية لكل مادة. يجب أن يكون المجموع 100.</p>
          <div className="form-grid">
            {CATEGORIES.map(([key, label]) => (
              <div key={key}><label>{label}</label>
                <input type="number" min="0" max="100" value={weights[key] ?? 0}
                  onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })} /></div>
            ))}
          </div>
          <div className="spread" style={{ marginTop: '1rem' }}>
            <span>المجموع: <strong style={{ color: sum === 100 ? 'var(--green)' : 'var(--red)' }}>{sum}%</strong></span>
            <button className="btn amber" onClick={saveWeights} disabled={sum !== 100}>حفظ الأوزان</button>
          </div>
          <div className="bar" style={{ marginTop: '.8rem' }}><div style={{ width: `${Math.min(100, sum)}%` }} /></div>
          <p className="muted small">التقديرات: 90+ ممتاز · 80+ جيد جدًا · 70+ جيد · 60+ متوسط · 50+ مقبول · دون ذلك راسب.
            المعدل العام مرجح بالحصص الأسبوعية لكل مادة.</p>
        </div>
      </div>
    </div>
  );
}
