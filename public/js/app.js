// College ERP front end: a small hash-routed single page app. No inline handlers (strict CSP).
// All dynamic values go through html`` which HTML-escapes them (XSS protection).
(() => {
  const state = { user: null };
  const $app = document.getElementById('app');

  // ---------- helpers ----------
  class Raw { constructor(s) { this.s = s; } }
  const raw = (s) => new Raw(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = (strings, ...vals) => new Raw(strings.reduce((out, s, i) => {
    let v = vals[i - 1];
    v = v instanceof Raw ? v.s : Array.isArray(v) ? v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('') : esc(v);
    return out + v + s;
  }));
  const money = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const $ = (sel, root = document) => root.querySelector(sel);

  let toastTimer;
  function toast(msg, error = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (error ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 4500);
  }
  const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

  const badge = (text) => {
    const color = { 'Fully Paid': 'green', Settled: 'green', Active: 'green', 'Partially Paid': 'amber', 'Due Today': 'amber', Unpaid: 'red', Overdue: 'red', Reversed: 'red', Upcoming: 'blue' }[text] || '';
    return html`<span class="badge ${color}">${text}</span>`;
  };

  // Modal with a form. fields: [{name,label,type,options,value,required}]
  function modal(title, fields, onSubmit, submitLabel = 'Save') {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    const field = (f) => {
      const common = `name="${esc(f.name)}" ${f.required === false ? '' : 'required'}`;
      let input;
      if (f.type === 'select') input = html`<select ${raw(common)}>${f.options.map((o) => html`<option value="${o.value}" ${o.value == f.value ? raw('selected') : ''}>${o.label}</option>`)}</select>`;
      else if (f.type === 'textarea') input = html`<textarea ${raw(common)} rows="3">${f.value || ''}</textarea>`;
      else input = html`<input ${raw(common)} type="${f.type || 'text'}" value="${f.value ?? ''}" ${f.step ? raw(`step="${esc(f.step)}"`) : ''} ${f.min !== undefined ? raw(`min="${esc(f.min)}"`) : ''} ${f.minlength ? raw(`minlength="${esc(f.minlength)}"`) : ''}>`;
      return html`<div><label>${f.label}</label>${input}</div>`;
    };
    bg.innerHTML = html`<form class="modal"><h2>${title}</h2><div class="form-grid">${fields.map(field)}</div>
      <div class="actions"><button type="button" class="secondary" data-close>Cancel</button><button type="submit">${submitLabel}</button></div></form>`.s;
    document.body.appendChild(bg);
    const close = () => bg.remove();
    $('[data-close]', bg).addEventListener('click', close);
    $('form', bg).addEventListener('submit', guard(async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target).entries());
      await onSubmit(data);
      close();
    }));
    const first = $('input,select,textarea', bg);
    if (first) first.focus();
  }

  // ---------- layout ----------
  const NAV = {
    admin: [['dashboard', 'Dashboard'], ['students', 'Students'], ['courses', 'Courses & Fees'], ['payments', 'Payments'], ['users', 'User Management'], ['reports', 'Reports'], ['audit', 'Audit Logs']],
    accountant: [['dashboard', 'Dashboard'], ['collect', 'Collect Payment'], ['students', 'Student Fees'], ['payments', 'Payment History'], ['reports', 'Reports']],
    student: [['dashboard', 'My Fees']],
  };

  function shell(content, route) {
    $app.innerHTML = html`<div class="layout"><nav class="sidebar"><div class="brand">College ERP</div>
      ${NAV[state.user.role].map(([r, label]) => html`<a href="#/${r}" class="${route === r ? 'active' : ''}">${label}</a>`)}
      <div class="user">${state.user.full_name}<br>${state.user.role}</div>
      <button class="secondary small" data-action="password">Change password</button>
      <button class="secondary small" data-action="logout">Log out</button></nav>
      <main class="main">${content}</main></div>`.s;
  }

  function renderLogin() {
    $app.innerHTML = html`<div class="login"><div class="card"><h1>College ERP</h1><p class="muted">Student fee management</p>
      <form id="login"><div class="mb12"><label>Username</label><input name="username" required autofocus></div>
      <div class="mb16"><label>Password</label><input name="password" type="password" required></div>
      <button type="submit" class="w100">Sign in</button></form></div></div>`.s;
    $('#login').addEventListener('submit', guard(async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.target).entries());
      const r = await api.post('/auth/login', d);
      api.setToken(r.token);
      state.user = r.user;
      location.hash = '#/dashboard';
      route();
    }));
  }

  // ---------- reusable fragments ----------
  const stat = (label, value) => html`<div class="card"><div class="label">${label}</div><div class="stat">${value}</div></div>`;
  const money2 = (v) => `NPR ${money(v)}`;

  function installmentsTable(list) {
    return html`<table><thead><tr><th>#</th><th>Due date</th><th class="num">Amount</th><th class="num">Adjusted</th><th class="num">Paid</th><th class="num">Balance</th><th>Payment</th><th>Due</th></tr></thead><tbody>
      ${list.map((i) => html`<tr><td>${i.installment_no}</td><td>${i.due_date}</td><td class="num">${money(i.amount_due)}</td><td class="num">${money(i.adjusted)}</td><td class="num">${money(i.paid)}</td><td class="num">${money(i.remaining)}</td><td>${badge(i.payment_status)}</td><td>${badge(i.due_status)}</td></tr>`)}
      </tbody></table>`;
  }

  function paymentsTable(list, { canReverse, showStudent }) {
    return html`<table><thead><tr><th>Receipt</th>${showStudent ? raw('<th>Student</th>') : ''}<th>Date</th><th>Method</th><th>Reference</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((p) => html`<tr><td>${p.receipt_no}</td>${showStudent ? html`<td>${p.registration_no} - ${p.student_name}</td>` : ''}<td>${p.payment_date}</td><td>${p.method === 'cash' ? 'Cash' : 'Bank transfer'}</td><td>${p.reference_no || ''}</td><td class="num">${money(p.amount)}</td>
      <td>${p.reversed ? html`${badge('Reversed')} <span class="muted">${p.reversal_reason}</span>` : badge('Active')}</td>
      <td class="row"><button class="small secondary" data-action="receipt" data-id="${p.id}" data-no="${p.receipt_no}">Receipt PDF</button>
      ${canReverse && !p.reversed ? html`<button class="small danger" data-action="reverse" data-id="${p.id}" data-no="${p.receipt_no}">Reverse</button>` : ''}</td></tr>`)}
      </tbody></table>`;
  }

  // ---------- views ----------
  const views = {};

  views.dashboard = async () => {
    const role = state.user.role;
    if (role === 'admin') {
      const d = await api.get('/dashboard/admin');
      return html`<h1>Admin Dashboard</h1><div class="cards">${stat('Total students', d.total_students)}${stat('Active students', d.active_students)}${stat('Fees collected', money2(d.fees_collected))}${stat('Outstanding dues', money2(d.outstanding_dues))}${stat('Overdue', money2(d.overdue_amount))}</div>
        <div class="card"><h2>Quick links</h2><div class="row"><a class="btn" href="#/students">Manage students</a><a class="btn" href="#/courses">Fee configuration</a><a class="btn" href="#/users">User management</a><a class="btn" href="#/reports">Reports</a><a class="btn" href="#/audit">Audit logs</a></div></div>`;
    }
    if (role === 'accountant') {
      const d = await api.get('/dashboard/accountant');
      return html`<h1>Accountant Dashboard</h1><div class="cards">${stat("Today's collection", money2(d.todays_collection))}${stat('Pending dues', money2(d.pending_dues))}${stat('Overdue installments', d.overdue_installments)}${stat('Payments recorded today', d.payments_recorded_today)}</div>
        <div class="card"><div class="row"><a class="btn" href="#/collect">Collect payment</a><a class="btn secondary" href="#/students">Student fee details</a><a class="btn secondary" href="#/payments">Payment history</a></div></div>`;
    }
    return studentDashboard();
  };

  async function studentDashboard() {
    const id = state.user.student_id;
    const [fees, pays, notes] = await Promise.all([api.get(`/students/${id}/fees`), api.get(`/students/${id}/payments`), api.get('/dashboard/student/notifications')]);
    const s = fees.summary;
    return html`<h1>My Fees</h1><div class="cards">${stat('Total assigned', money2(s.total_assigned))}${stat('Adjustments', money2(s.total_adjusted))}${stat('Total paid', money2(s.total_paid))}${stat('Outstanding', money2(s.outstanding))}</div>
      <div class="card"><h2>Notifications</h2>${notes.length ? notes.map((n) => html`<div class="notice ${n.level}">${n.message}</div>`) : html`<span class="muted">No notifications.</span>`}</div>
      <div class="card"><div class="spread"><h2>Installments</h2>${fees.assignments.map((a) => html`<button class="small secondary" data-action="invoice" data-id="${a.id}">Invoice ${a.academic_year} (PDF)</button>`)}</div>${installmentsTable(fees.installments)}</div>
      <div class="card"><h2>Payment history & receipts</h2>${pays.length ? paymentsTable(pays, {}) : html`<span class="muted">No payments yet.</span>`}</div>`;
  }

  // --- students (admin/accountant)
  const studentFields = (s = {}, courses) => [
    { name: 'registration_no', label: 'Registration no.', value: s.registration_no },
    { name: 'first_name', label: 'First name', value: s.first_name },
    { name: 'last_name', label: 'Last name', value: s.last_name },
    { name: 'date_of_birth', label: 'Date of birth', type: 'date', value: s.date_of_birth },
    { name: 'gender', label: 'Gender', type: 'select', value: s.gender || 'male', options: ['male', 'female', 'other'].map((g) => ({ value: g, label: g })) },
    { name: 'phone', label: 'Phone', value: s.phone },
    { name: 'email', label: 'Email (optional)', type: 'email', value: s.email, required: false },
    { name: 'address', label: 'Address', value: s.address },
    { name: 'guardian_name', label: 'Guardian name', value: s.guardian_name },
    { name: 'guardian_phone', label: 'Guardian phone', value: s.guardian_phone },
    { name: 'course_id', label: 'Course', type: 'select', value: s.course_id, options: courses.map((c) => ({ value: c.id, label: c.name })) },
    { name: 'enrollment_date', label: 'Enrollment date', type: 'date', value: s.enrollment_date || today() },
  ];
  const cleanStudent = (d) => ({ ...d, course_id: Number(d.course_id), email: d.email || null });

  views.students = async (_p, q = {}) => {
    const isAdmin = state.user.role === 'admin';
    const qs = new URLSearchParams(q).toString();
    const [students, courses] = await Promise.all([api.get('/students' + (qs ? '?' + qs : '')), api.get('/courses')]);
    window.__courses = courses;
    return html`<div class="spread"><h1>${isAdmin ? 'Students' : 'Student Fees'}</h1>${isAdmin ? html`<button data-action="new-student">+ Register student</button>` : ''}</div>
      <div class="card"><form class="toolbar" id="student-search"><div><label>Search</label><input name="q" value="${q.q || ''}" placeholder="Reg no or name"></div>
      <div><label>Course</label><select name="course_id"><option value="">All</option>${courses.map((c) => html`<option value="${c.id}" ${String(c.id) === String(q.course_id) ? raw('selected') : ''}>${c.name}</option>`)}</select></div>
      <div><button type="submit">Search</button></div></form>
      <table><thead><tr><th>Reg no</th><th>Name</th><th>Course</th><th>Enrolled</th><th>Status</th><th></th></tr></thead><tbody>
      ${students.map((s) => html`<tr><td>${s.registration_no}</td><td>${s.first_name} ${s.last_name}</td><td>${s.course_name}</td><td>${s.enrollment_date}</td><td>${s.is_active ? badge('Active') : raw('<span class="badge">Inactive</span>')}</td>
      <td class="row"><a class="btn small secondary" href="#/student/${s.id}">Fees</a>
      ${isAdmin ? html`<button class="small secondary" data-action="edit-student" data-id="${s.id}">Edit</button><button class="small ${s.is_active ? 'danger' : ''}" data-action="toggle-student" data-id="${s.id}" data-active="${s.is_active ? 0 : 1}">${s.is_active ? 'Deactivate' : 'Activate'}</button>` : ''}</td></tr>`)}
      </tbody></table>${students.length ? '' : html`<p class="muted">No students found.</p>`}</div>`;
  };

  views.student = async ([id]) => {
    const isAdmin = state.user.role === 'admin';
    const [student, fees, pays] = await Promise.all([api.get(`/students/${id}`), api.get(`/students/${id}/fees`), api.get(`/students/${id}/payments`)]);
    const s = fees.summary;
    return html`<p><a href="#/students">&larr; Back to students</a></p>
      <div class="spread"><h1>${student.first_name} ${student.last_name} <span class="muted">(${student.registration_no})</span></h1>
      <div class="row">${isAdmin ? html`<button data-action="assign-fee" data-id="${id}" data-course="${student.course_id}">Assign fee</button>` : ''}
      ${state.user.role === 'accountant' ? html`<a class="btn" href="#/collect/${id}">Collect payment</a>` : ''}</div></div>
      <p class="muted">${student.course_name} &middot; Guardian: ${student.guardian_name} (${student.guardian_phone}) &middot; Phone: ${student.phone} &middot; ${student.is_active ? 'Active' : 'Inactive'}</p>
      <div class="cards">${stat('Total assigned', money2(s.total_assigned))}${stat('Adjustments', money2(s.total_adjusted))}${stat('Total paid', money2(s.total_paid))}${stat('Outstanding', money2(s.outstanding))}${stat('Overdue', money2(s.overdue))}</div>
      ${fees.assignments.map((a) => html`<div class="card"><div class="spread"><h2>${a.academic_year} - NPR ${money(a.total_fee)}</h2><div class="row">
        <button class="small secondary" data-action="invoice" data-id="${a.id}">Invoice PDF</button>
        ${isAdmin ? html`<button class="small" data-action="new-adjustment" data-id="${a.id}">+ Adjustment</button>` : ''}</div></div>
        ${installmentsTable(fees.installments.filter((i) => i.fee_assignment_id === a.id))}
        ${fees.adjustments.filter((j) => j.fee_assignment_id === a.id).length ? html`<h2 class="mt14">Adjustments</h2><table><thead><tr><th>Type</th><th class="num">Amount</th><th>Reason</th><th>Approved</th><th></th></tr></thead><tbody>
        ${fees.adjustments.filter((j) => j.fee_assignment_id === a.id).map((j) => html`<tr><td>${j.type}</td><td class="num">${money(j.amount)}</td><td>${j.reason}</td><td>${j.approved_at}</td>
        <td>${isAdmin ? html`<button class="small secondary" data-action="correct-adjustment" data-id="${j.id}" data-amount="${j.amount}">Correct</button>` : ''}</td></tr>`)}</tbody></table>` : ''}</div>`)}
      ${fees.assignments.length ? '' : html`<div class="card muted">No fees assigned yet.</div>`}
      <div class="card"><h2>Payments</h2>${pays.length ? paymentsTable(pays.map((p) => ({ ...p })), { canReverse: true }) : html`<span class="muted">No payments yet.</span>`}</div>`;
  };

  // --- collect payment (accountant)
  views.collect = async ([presetId]) => {
    return html`<h1>Collect Payment</h1><div class="card"><div class="toolbar"><div class="minw260"><label>Find student</label><input id="collect-q" placeholder="Reg no or name"></div><div><button id="collect-search">Search</button></div></div>
      <div id="collect-results"></div></div><div id="collect-form" data-preset="${presetId || ''}"></div>`;
  };
  views.collect.after = () => {
    const results = $('#collect-results');
    const formBox = $('#collect-form');
    const pick = guardAsync(async (id) => {
      const [student, fees] = await Promise.all([api.get(`/students/${id}`), api.get(`/students/${id}/fees`)]);
      const due = fees.installments.filter((i) => Number(i.remaining) > 0 && (i.due_status === 'Overdue' || i.due_status === 'Due Today'));
      const total = due.reduce((a, i) => a + Number(i.remaining), 0);
      formBox.innerHTML = html`<div class="card"><h2>${student.registration_no} - ${student.first_name} ${student.last_name}</h2>
        <p>Payable now (due + overdue): <strong>NPR ${money(total)}</strong> &middot; Total outstanding: NPR ${money(fees.summary.outstanding)}</p>
        ${due.length ? html`<form id="pay-form"><div class="form-grid">
        <div><label>Amount</label><input name="amount" type="number" step="0.01" min="0.01" max="${total.toFixed(2)}" required></div>
        <div><label>Method</label><select name="method"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option></select></div>
        <div><label>Reference no. (optional)</label><input name="reference_no"></div>
        <div><label>Payment date</label><input name="payment_date" type="date" value="${today()}" max="${today()}" required></div></div>
        <h2>Allocation</h2><p class="muted">Leave all boxes empty to allocate automatically to the oldest installments. To override, enter amounts below (they must add up to the payment amount).</p>
        <table><thead><tr><th>#</th><th>Due date</th><th class="num">Balance</th><th>Status</th><th>Allocate</th></tr></thead><tbody>
        ${due.map((i) => html`<tr><td>${i.installment_no}</td><td>${i.due_date}</td><td class="num">${money(i.remaining)}</td><td>${badge(i.due_status)}</td><td><input type="number" step="0.01" min="0" max="${i.remaining}" data-alloc="${i.id}" class="w120"></td></tr>`)}</tbody></table>
        <p><button type="submit">Record payment</button></p></form>` : html`<p class="muted">Nothing is due for this student.</p>`}</div>`.s;
      const form = $('#pay-form');
      if (form) form.addEventListener('submit', guard(async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(form).entries());
        const allocations = [...form.querySelectorAll('[data-alloc]')].filter((x) => Number(x.value) > 0)
          .map((x) => ({ installment_id: Number(x.dataset.alloc), amount: Number(x.value) }));
        const body = { student_id: Number(id), amount: Number(d.amount), method: d.method, payment_date: d.payment_date, reference_no: d.reference_no || undefined };
        if (allocations.length) body.allocations = allocations;
        const r = await api.post('/payments', body);
        toast(`Payment recorded. Receipt ${r.receipt_no}`);
        await api.download(`/payments/${r.id}/receipt.pdf`, `${r.receipt_no}.pdf`);
        pick(id);
      }));
    });
    const search = guard(async () => {
      const list = await api.get('/students?active=1&q=' + encodeURIComponent($('#collect-q').value));
      results.innerHTML = html`<table><tbody>${list.slice(0, 10).map((s) => html`<tr><td>${s.registration_no}</td><td>${s.first_name} ${s.last_name}</td><td>${s.course_name}</td><td><button class="small" data-pick="${s.id}">Select</button></td></tr>`)}</tbody></table>`.s;
      results.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => pick(b.dataset.pick)));
    });
    $('#collect-search').addEventListener('click', search);
    $('#collect-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
    if (formBox.dataset.preset) pick(formBox.dataset.preset);
  };
  const guardAsync = guard;

  views.payments = async () => {
    const list = await api.get('/payments');
    return html`<h1>Payment History</h1><div class="card">${paymentsTable(list, { canReverse: true, showStudent: true })}</div>`;
  };

  // --- courses & fee structures (admin)
  views.courses = async () => {
    const [courses, structures] = await Promise.all([api.get('/courses'), api.get('/fee-structures')]);
    window.__courses = courses;
    return html`<div class="spread"><h1>Courses & Fee Structures</h1><div class="row"><button data-action="new-course">+ Course</button><button class="secondary" data-action="new-structure">+ Fee structure</button></div></div>
      <div class="card"><h2>Courses</h2><table><thead><tr><th>Name</th><th>Duration (months)</th><th>Status</th><th></th></tr></thead><tbody>
      ${courses.map((c) => html`<tr><td>${c.name}</td><td>${c.duration_months}</td><td>${c.is_active ? badge('Active') : raw('<span class="badge">Inactive</span>')}</td>
      <td><button class="small secondary" data-action="edit-course" data-id="${c.id}">Edit</button></td></tr>`)}</tbody></table></div>
      <div class="card"><h2>Fee structures</h2><table><thead><tr><th>Course</th><th>Academic year</th><th class="num">Total fee (NPR)</th></tr></thead><tbody>
      ${structures.map((s) => html`<tr><td>${s.course_name}</td><td>${s.academic_year}</td><td class="num">${money(s.total_fee)}</td></tr>`)}</tbody></table></div>`;
  };

  views.users = async () => {
    const users = await api.get('/users');
    return html`<div class="spread"><h1>User Management</h1><button data-action="new-user">+ Staff account</button></div>
      <div class="card"><p class="muted">Student accounts are created when registering a student with a password.</p><table><thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
      ${users.map((u) => html`<tr><td>${u.username}</td><td>${u.full_name}</td><td>${u.role}</td><td>${u.is_active ? badge('Active') : raw('<span class="badge">Inactive</span>')}</td>
      <td class="row"><button class="small secondary" data-action="toggle-user" data-id="${u.id}" data-active="${u.is_active ? 0 : 1}">${u.is_active ? 'Deactivate' : 'Activate'}</button>
      <button class="small secondary" data-action="reset-password" data-id="${u.id}">Reset password</button></td></tr>`)}</tbody></table></div>`;
  };

  const REPORTS = [['student-fees', 'Student fee report'], ['collection', 'Fee collection report'], ['outstanding', 'Outstanding dues report'], ['transactions', 'Payment transaction report']];
  views.reports = async (_p, q = {}) => {
    const name = q.name || 'student-fees';
    const params = new URLSearchParams(Object.fromEntries(Object.entries({ from: q.from, to: q.to }).filter(([, v]) => v))).toString();
    const data = await api.get(`/reports/${name}${params ? '?' + params : ''}`);
    return html`<h1>Reports</h1><div class="card"><form class="toolbar" id="report-form"><div><label>Report</label><select name="name">${REPORTS.map(([v, l]) => html`<option value="${v}" ${v === name ? raw('selected') : ''}>${l}</option>`)}</select></div>
      <div><label>From</label><input type="date" name="from" value="${q.from || ''}"></div><div><label>To</label><input type="date" name="to" value="${q.to || ''}"></div>
      <div><button type="submit">Run</button></div>
      <div class="row"><button type="button" class="secondary" data-action="export" data-name="${name}" data-format="xlsx" data-qs="${params}">Excel</button><button type="button" class="secondary" data-action="export" data-name="${name}" data-format="pdf" data-qs="${params}">PDF</button></div></form>
      <h2>${data.title}</h2><table><thead><tr>${data.columns.map((c) => html`<th class="${c.numeric ? 'num' : ''}">${c.header}</th>`)}</tr></thead><tbody>
      ${data.rows.map((r) => html`<tr>${data.columns.map((c) => html`<td class="${c.numeric ? 'num' : ''}">${c.numeric && c.key !== 'payments' && c.key !== 'installment' ? money(r[c.key]) : r[c.key]}</td>`)}</tr>`)}</tbody></table>
      ${data.rows.length ? '' : html`<p class="muted">No data.</p>`}</div>`;
  };

  views.audit = async (_p, q = {}) => {
    const logs = await api.get('/audit-logs' + (q.action ? `?action=${encodeURIComponent(q.action)}` : ''));
    return html`<h1>Audit Logs</h1><div class="card"><form class="toolbar" id="audit-form"><div><label>Action</label><input name="action" value="${q.action || ''}" placeholder="e.g. PAYMENT_REVERSED"></div><div><button type="submit">Filter</button></div></form>
      <table><thead><tr><th>When</th><th>User</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>
      ${logs.map((l) => html`<tr><td>${l.created_at}</td><td>${l.username || ''}</td><td>${l.action}</td><td>${l.entity_type} #${l.entity_id ?? ''}</td><td><pre class="json">${l.details ? JSON.stringify(typeof l.details === 'string' ? JSON.parse(l.details) : l.details, null, 1) : ''}</pre></td></tr>`)}</tbody></table></div>`;
  };

  // ---------- actions (click delegation) ----------
  const refresh = () => route();
  const actions = {
    logout() { api.clear(); state.user = null; renderLogin(); },
    password() {
      modal('Change password', [
        { name: 'current_password', label: 'Current password', type: 'password' },
        { name: 'new_password', label: 'New password (min 8 chars)', type: 'password', minlength: 8 }],
      async (d) => { await api.post('/auth/change-password', d); toast('Password changed'); });
    },
    'new-student'() {
      modal('Register student', [...studentFields({}, window.__courses), { name: 'password', label: 'Student login password (optional, min 8)', type: 'password', required: false }],
        async (d) => { const b = cleanStudent(d); if (!b.password) delete b.password; await api.post('/students', b); toast('Student registered'); refresh(); });
    },
    async 'edit-student'({ id }) {
      const s = await api.get(`/students/${id}`);
      modal('Edit student', studentFields(s, window.__courses), async (d) => { await api.put(`/students/${id}`, cleanStudent(d)); toast('Student updated'); refresh(); });
    },
    async 'toggle-student'({ id, active }) {
      if (!confirm(active === '1' ? 'Activate this student?' : 'Deactivate this student? Financial history is kept.')) return;
      await api.patch(`/students/${id}/status`, { is_active: active === '1' }); refresh();
    },
    'new-course'() {
      modal('New course', [{ name: 'name', label: 'Course name' }, { name: 'duration_months', label: 'Duration (months)', type: 'number', min: 1 }],
        async (d) => { await api.post('/courses', { name: d.name, duration_months: Number(d.duration_months) }); refresh(); });
    },
    async 'edit-course'({ id }) {
      const c = (await api.get('/courses')).find((x) => String(x.id) === id);
      modal('Edit course', [{ name: 'name', label: 'Course name', value: c.name }, { name: 'duration_months', label: 'Duration (months)', type: 'number', value: c.duration_months, min: 1 },
        { name: 'is_active', label: 'Status', type: 'select', value: c.is_active ? '1' : '0', options: [{ value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }] }],
      async (d) => { await api.put(`/courses/${id}`, { name: d.name, duration_months: Number(d.duration_months), is_active: d.is_active === '1' }); refresh(); });
    },
    'new-structure'() {
      modal('New fee structure', [
        { name: 'course_id', label: 'Course', type: 'select', options: window.__courses.map((c) => ({ value: c.id, label: c.name })) },
        { name: 'academic_year', label: 'Academic year (2025/2026)', value: '2025/2026' },
        { name: 'total_fee', label: 'Total fee (NPR)', type: 'number', step: '0.01', min: 0.01 }],
      async (d) => { await api.post('/fee-structures', { course_id: Number(d.course_id), academic_year: d.academic_year, total_fee: Number(d.total_fee) }); refresh(); });
    },
    async 'assign-fee'({ id, course }) {
      const structures = await api.get(`/fee-structures?course_id=${course}`);
      if (!structures.length) return toast('No fee structure exists for this course yet (Courses & Fees)', true);
      modal('Assign fee (12 monthly installments)', [
        { name: 'structure_id', label: 'Fee structure', type: 'select', options: structures.map((s) => ({ value: s.id, label: `${s.academic_year} - NPR ${money(s.total_fee)}` })) },
        { name: 'first_due_date', label: 'First installment due date', type: 'date', value: today() }],
      async (d) => { await api.post('/fee-assignments', { student_id: Number(id), structure_id: Number(d.structure_id), first_due_date: d.first_due_date }); toast('Fee assigned'); refresh(); });
    },
    'new-adjustment'({ id }) {
      modal('Fee adjustment (approved immediately by admin)', [
        { name: 'type', label: 'Type', type: 'select', options: [{ value: 'scholarship', label: 'Scholarship' }, { value: 'deduction', label: 'Deduction' }] },
        { name: 'amount', label: 'Amount (NPR)', type: 'number', step: '0.01', min: 0.01 }, { name: 'reason', label: 'Reason', type: 'textarea' }],
      async (d) => { await api.post('/adjustments', { fee_assignment_id: Number(id), type: d.type, amount: Number(d.amount), reason: d.reason }); toast('Adjustment approved'); refresh(); });
    },
    'correct-adjustment'({ id, amount }) {
      modal('Correct adjustment', [
        { name: 'amount', label: 'Corrected amount (NPR)', type: 'number', step: '0.01', min: 0.01, value: amount }, { name: 'reason', label: 'Reason for correction (mandatory)', type: 'textarea' }],
      async (d) => { await api.put(`/adjustments/${id}/correct`, { amount: Number(d.amount), reason: d.reason }); toast('Adjustment corrected'); refresh(); }, 'Apply correction');
    },
    reverse({ id, no }) {
      modal(`Reverse payment ${no}`, [{ name: 'reason', label: 'Reason (mandatory)', type: 'textarea' }],
        async (d) => { await api.post(`/payments/${id}/reverse`, { reason: d.reason }); toast('Payment reversed'); refresh(); }, 'Reverse payment');
    },
    'new-user'() {
      modal('New staff account', [{ name: 'username', label: 'Username' }, { name: 'full_name', label: 'Full name' },
        { name: 'role', label: 'Role', type: 'select', options: [{ value: 'accountant', label: 'Accountant' }, { value: 'admin', label: 'Admin' }] },
        { name: 'password', label: 'Password (min 8)', type: 'password', minlength: 8 }],
      async (d) => { await api.post('/users', d); refresh(); });
    },
    async 'toggle-user'({ id, active }) { await api.patch(`/users/${id}`, { is_active: active === '1' }); refresh(); },
    'reset-password'({ id }) {
      modal('Reset password', [{ name: 'password', label: 'New password (min 8)', type: 'password', minlength: 8 }],
        async (d) => { await api.patch(`/users/${id}`, { password: d.password }); toast('Password reset'); });
    },
    receipt({ id, no }) { return api.download(`/payments/${id}/receipt.pdf`, `${no}.pdf`); },
    invoice({ id }) { return api.download(`/fee-assignments/${id}/invoice.pdf`, `invoice-${id}.pdf`); },
    export({ name, format, qs }) {
      return api.download(`/reports/${name}?format=${format}${qs ? '&' + qs : ''}`, `${name}.${format}`);
    },
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = actions[el.dataset.action];
    if (fn) guard(fn)(el.dataset);
  });

  document.addEventListener('submit', (e) => {
    const go = (path, form) => {
      e.preventDefault();
      const q = new URLSearchParams(Object.fromEntries([...new FormData(form).entries()].filter(([, v]) => v))).toString();
      location.hash = `#/${path}${q ? '?' + q : ''}`;
      if (!q) route();
    };
    if (e.target.id === 'student-search') go('students', e.target);
    if (e.target.id === 'report-form') go('reports', e.target);
    if (e.target.id === 'audit-form') go('audit', e.target);
  });

  // ---------- router ----------
  async function route() {
    if (!state.user) {
      if (!api.hasToken()) return renderLogin();
      try { state.user = (await api.get('/auth/me')).user; } catch { api.clear(); return renderLogin(); }
    }
    const [path, query] = location.hash.replace(/^#\//, '').split('?');
    const [name, ...params] = (path || 'dashboard').split('/');
    const extra = { admin: ['student'], accountant: ['student', 'collect'], student: [] }[state.user.role];
    const allowed = NAV[state.user.role].map(([r]) => r).concat(extra);
    const key = allowed.includes(name) && views[name] ? name : 'dashboard';
    const q = Object.fromEntries(new URLSearchParams(query || ''));
    shell(html`<p class="muted">Loading...</p>`, key);
    try {
      const content = await views[key](params, q);
      shell(content, key);
      if (views[key].after) views[key].after();
    } catch (e) {
      shell(html`<div class="card"><h2>Something went wrong</h2><p>${e.message}</p></div>`, key);
    }
  }

  api.onUnauthorized(() => { state.user = null; renderLogin(); toast('Session expired. Please sign in again.', true); });
  window.addEventListener('hashchange', route);
  route();
})();
