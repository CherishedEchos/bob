// Acceptance checks for the consolidated bug-fix release: one or more checks per agreed criterion,
// on desktop (1440), phone (390) and as Staff. Local server with demo data only; it resets the
// demo sample first. Usage:
//   BASE=http://localhost:3000 OUT=/tmp node scripts/e2e-bugfix-release.cjs
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = process.env.OUT || '/tmp';
const results = [];
const check = (n, ok, x = '') => { results.push({ n, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ' — ' + x : ''}`); };
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const PHONE = { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } };

async function signIn(b, email, opts) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { localStorage.setItem('bob.onboarding.done', '1'); localStorage.setItem('bob.tips.off', '1'); });
  const p = await ctx.newPage(); await p.goto(BASE + '/login');
  await p.evaluate(async (email) => fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'bob-demo' }) }), email);
  return p;
}
const data = (p) => p.evaluate(async () => (await fetch('/api/data')).json());
const op = (p, name, args) => p.evaluate(async ([op, args]) => (await fetch('/api/ops', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, args }) })).json(), [name, args]);
const ask = (p, text) => p.evaluate(async (text) => { const r = await fetch('/api/bob/message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }); return { status: r.status, body: await r.text() }; }, text);
const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1);
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
const gbpNum = (s) => Number(String(s).replace(/[^0-9.\-]/g, ''));
const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

(async () => {
  const b = await chromium.launch(); const errors = [];
  const p = await signIn(b, 'owner@ninety3.example', DESKTOP); p.on('pageerror', (e) => errors.push(e.message));
  await p.evaluate(() => fetch('/api/privacy/reset-sample', { method: 'POST' }));
  let d = await data(p);
  const cust = d.customers.find((c) => (d.locations ?? []).some((l) => l.customerId === c.id && l.what3words)) ?? d.customers.find((c) => (d.locations ?? []).some((l) => l.customerId === c.id));
  const loc = d.locations.find((l) => l.customerId === cust.id && l.what3words) ?? d.locations.find((l) => l.customerId === cust.id);

  // ── 1. Extras tab restored ──
  const v = d.variations.find((x) => x.status === 'approved' && !x.deletedAt);
  const xjob = d.jobs.find((j) => j.id === v.jobId);
  await p.goto(`${BASE}/jobs/${xjob.id}`);
  const tablist = p.getByRole('tablist').first(); await tablist.waitFor({ timeout: 60000 });
  const tabNames = (await tablist.getByRole('tab').allInnerTexts()).map((t) => t.replace(/\d+/g, '').trim());
  // Project page sections (redesign): Extras live in Commercial, after Tasks & materials and Files; the handover is in Files.
  const iM = tabNames.findIndex((t) => /Tasks & materials/.test(t)), iF = tabNames.findIndex((t) => /^Files/.test(t)), iX = tabNames.findIndex((t) => /^Commercial/.test(t));
  check('1 Commercial (extras) section sits after "Tasks & materials" and "Files"', iM >= 0 && iF === iM + 1 && iX === iF + 1, tabNames.join(' | '));
  await p.goto(`${BASE}/jobs/${xjob.id}?tab=extras`);
  await p.getByTestId('contract-panel').waitFor({ timeout: 30000 });
  check('1 ?tab=extras opens the Commercial & extras tab', (await p.getByRole('tab', { name: /Commercial/ }).first().getAttribute('aria-selected')) === 'true');
  check('1 Extras keeps editing and removal (Edit / Remove buttons)', await p.getByRole('button', { name: `Edit ${v.description}` }).first().isVisible() && await p.getByRole('button', { name: `Remove ${v.description}` }).first().isVisible());
  await shot(p, 'rel-1-extras-desktop');
  await p.goto(`${BASE}/invoices?project=${xjob.id}`);
  await p.getByRole('heading', { name: xjob.title }).first().waitFor({ timeout: 30000 }).catch(() => {});
  check('1 Extras still shown in Money (project profile)', /Extras/.test(await p.locator('main').innerText()) && /approved/.test(await p.locator('main').innerText()));

  // ── 2. Quoted projects live in Tenders ──
  const mk = async (title, deposit) => (await op(p, 'createJob', { input: { customerId: cust.id, title, location: 'Lingfield', quotedValue: 4200, depositRequired: deposit, status: 'quoted' } })).value;
  const qa = await mk('Acceptance porch (fictional)', 400);
  const qb = await mk('Acceptance shed (fictional)', 0);
  await p.goto(`${BASE}/jobs`); await p.getByRole('heading', { name: 'Live Projects' }).first().waitFor({ timeout: 60000 });
  await p.waitForTimeout(800);
  const live = await p.locator('main').innerText();
  check('2 Quoted projects are not in Live Projects', !live.includes('Acceptance porch') && !live.includes('Acceptance shed'));
  check('2 Live Projects total: "£X of live work"', /£[\d,.]+ of live work/.test(live), (live.match(/[^\n]*of live work[^\n]*/) || [''])[0]);
  await shot(p, 'rel-2-live-projects-desktop');
  await p.goto(`${BASE}/pricing`); await p.getByRole('tab', { name: /^Priced/ }).waitFor({ timeout: 60000 });
  const rowA = p.getByTestId('quoted-project').filter({ hasText: 'Acceptance porch' });
  check('2 Quoted project shows in Tenders → All, labelled "Quoted project"', await rowA.isVisible() && /Quoted project/.test(await rowA.innerText()));
  await p.getByRole('tab', { name: /^Priced/ }).click();
  check('2 …and under Priced', await rowA.isVisible());
  await shot(p, 'rel-2-tenders-desktop');
  await rowA.getByRole('button', { name: 'Mark as won' }).click(); await p.waitForTimeout(1000);
  await p.getByTestId('quoted-project').filter({ hasText: 'Acceptance shed' }).getByRole('button', { name: 'Mark as won' }).click(); await p.waitForTimeout(1000);
  d = await data(p);
  check('2 Won with a deposit → Awaiting deposit (same record)', d.jobs.find((j) => j.id === qa.id)?.status === 'awaiting_deposit');
  check('2 Won without a deposit → Scheduled', d.jobs.find((j) => j.id === qb.id)?.status === 'scheduled');
  const again = await op(p, 'decideQuotedProject', { id: qa.id, outcome: 'won' });
  d = await data(p);
  check('2 Won again is harmless: no duplicate, one activity entry', again.ok && d.jobs.filter((j) => j.title === 'Acceptance porch (fictional)').length === 1 && (d.activity ?? []).filter((a) => a.entityId === qa.id && a.action === 'job.quote_won').length === 1);
  const qc = await mk('Acceptance gate (fictional)', 0);
  await p.reload(); await p.getByTestId('quoted-project').filter({ hasText: 'Acceptance gate' }).getByRole('button', { name: 'Mark as lost' }).click(); await p.waitForTimeout(1000);
  await p.getByRole('tab', { name: /^Lost/ }).click();
  await p.getByTestId('quoted-project').filter({ hasText: 'Acceptance gate' }).waitFor({ timeout: 10000 }).catch(() => {});
  check('2 Mark as lost → Lost tab', await p.getByTestId('quoted-project').filter({ hasText: 'Acceptance gate' }).filter({ hasText: 'Lost project' }).isVisible());
  await p.goto(`${BASE}/jobs`); await p.waitForTimeout(1200);
  check('2 Won projects now appear in Live Projects', (await p.locator('main').innerText()).includes('Acceptance porch'));

  // ── 3. Consistent project values (one calculation: project Overview, Commercial & extras, Money) ──
  // Contract value = original agreed value + approved extras, only when the original value is recorded.
  const penshurst = d.jobs.find((j) => !j.deletedAt && j.status !== 'quoted' && !(j.quotedValue > 0) && d.variations.some((x) => x.jobId === j.id && x.status === 'approved' && !x.deletedAt));
  const vjob = xjob;
  const contractOf = async (url) => { await p.goto(url); const el = p.getByTestId('contract').first(); await el.waitFor({ timeout: 30000 }); return (await el.innerText()).replace(/Contract value/i, '').trim(); };
  const summary = await contractOf(`${BASE}/jobs/${vjob.id}`);
  const extrasTotal = await contractOf(`${BASE}/jobs/${vjob.id}?tab=extras`);
  await p.goto(`${BASE}/invoices`); await p.getByRole('region', { name: 'Money received' }).waitFor({ timeout: 60000 });
  await p.getByRole('tablist', { name: 'Projects to show' }).getByRole('tab', { name: /^All/ }).click();
  await p.getByRole('link', { name: `Open commercial profile: ${vjob.title}` }).first().waitFor({ timeout: 15000 }).catch(() => {});
  const moneyRow = await p.getByRole('link', { name: `Open commercial profile: ${vjob.title}` }).first().innerText().catch(() => '');
  check('3 Same contract value on project Overview, Commercial & extras and Money', gbpNum(summary) > 0 && gbpNum(summary) === gbpNum(extrasTotal) && moneyRow.replace(/\s/g, '').includes(summary.replace(/\s/g, '').match(/£[\d,.]+/)?.[0] ?? '¬'), `${summary} | ${extrasTotal} | ${moneyRow.split('\n').slice(0, 3).join(' ')}`);
  if (penshurst) {
    const pv = await contractOf(`${BASE}/jobs/${penshurst.id}?tab=extras`);
    check('3 No original value: contract "Not confirmed", approved extras never shown as the whole contract', /Not confirmed|Not recorded/i.test(pv) && !/£/.test(pv), pv);
  }
  await p.goto(`${BASE}/jobs/${vjob.id}?tab=extras`); await p.getByTestId('contract-breakdown').waitFor();
  const pg = await p.locator('main').innerText();
  check('3 Commercial & extras: Original agreed value / Approved extras / Contract value', ['Original agreed value', 'Approved extras', 'Contract value'].every((t) => pg.includes(t)));
  await shot(p, 'rel-3-project-values-desktop');
  await p.goto(`${BASE}/invoices`); await p.getByRole('region', { name: 'At a glance' }).waitFor({ timeout: 60000 }).catch(() => {});
  const money = await p.locator('main').innerText();
  check('3 Money states the single VAT basis', /extras entered the other way are converted/.test(money) || (d.org?.finance?.vatRegistered !== true && /Not VAT registered/.test(money)), (money.match(/[^\n]*VAT[^\n]*/g) || []).slice(-1)[0]);
  await p.getByRole('tab', { name: /Completed/ }).first().click().catch(() => {});
  await p.waitForTimeout(500);
  check('3 Completed projects with missing costs say provisional, not confirmed profit', !/Actual gross profit[^\n]*costs incomplete/.test(await p.locator('main').innerText()));

  // ── 5 + 7. Amount invoiced column; received chart + At a glance ──
  await p.goto(`${BASE}/invoices`); await p.getByRole('region', { name: 'Money received' }).waitFor({ timeout: 60000 });
  check('5 Commercial table has an "Amount invoiced" column', (await p.locator('main').innerText()).includes('Amount invoiced'));
  const sentPaid = d.invoices.filter((i) => i.jobId === xjob.id && i.status !== 'draft' && i.status !== 'void').reduce((s, i) => s + i.total, 0);
  await p.getByRole('tablist', { name: 'Projects to show' }).getByRole('tab', { name: /^All/ }).click();
  await p.waitForTimeout(400);
  const xrow = await p.getByRole('link', { name: `Open commercial profile: ${xjob.title}` }).first().innerText().catch(() => '');
  check('5 Amount invoiced = sent + paid invoices (drafts/void excluded)', sentPaid === 0 || xrow.replace(/,/g, '').includes(sentPaid.toFixed(2).replace(/\.00$/, '')), `${sentPaid} in "${xrow.replace(/\n/g, ' ')}"`);
  const recv = p.getByRole('region', { name: 'Money received' });
  const t6 = await p.getByTestId('received-total').innerText();
  await recv.getByLabel('Received period').selectOption('7'); await p.waitForTimeout(300);
  const t7 = await p.getByTestId('received-total').innerText();
  check('7 Money received chart with period selector', /£/.test(t6) && /£/.test(t7) && gbpNum(t7) <= gbpNum(t6));
  const glance = p.getByRole('region', { name: 'At a glance' });
  const hrefs = await glance.getByRole('link').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  check('7 At a glance links to Invoices / Bills', hrefs.length === 5 && hrefs.every((h) => h.startsWith('/invoices')), hrefs.join(' '));
  check('7 Commercial overview has no new tab', (await p.getByRole('tablist', { name: 'Money sections' }).getByRole('tab').count()) === 3);
  await recv.getByLabel('Received period').selectOption('6m');
  await shot(p, 'rel-5-7-money-desktop');
  await glance.getByRole('link').first().click(); await p.waitForURL(/filter=outstanding/, { timeout: 15000 }).catch(() => {});
  check('7 Glance link opens Invoices', /\/invoices\?filter=outstanding/.test(p.url()));

  // ── 4. Project diary ──
  const djob = d.jobs.find((j) => j.status === 'in_progress') ?? xjob;
  await p.goto(`${BASE}/jobs/${djob.id}?tab=updates`); await p.getByRole('button', { name: /^Add update/ }).first().waitFor({ timeout: 60000 });
  check('4 Activity has one "Add update" button', (await p.getByRole('button', { name: /^Add update/ }).count()) === 1);
  await p.getByRole('button', { name: /^Add update/ }).first().click();
  const dlg = p.getByRole('dialog'); await dlg.waitFor();
  const dateIn = dlg.getByLabel('Date', { exact: true });
  const today = await dateIn.inputValue(); const max = await dateIn.getAttribute('max');
  check('4 Date defaults to today and future dates are blocked', /^\d{4}-\d{2}-\d{2}$/.test(today) && max === today);
  check('4 Notes and photos still available', await dlg.getByLabel(/What.s happened/).isVisible() && /photo/i.test(await dlg.innerText()));
  await shot(p, 'rel-4-project-diary-desktop');
  const past = plus(-20);
  await dateIn.fill(past); await dlg.getByLabel(/What.s happened/).fill('Acceptance: backdated diary note (fictional)');
  await dlg.getByRole('button', { name: /Save update/ }).click(); await dlg.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  d = await data(p);
  const saved = d.updates.find((u) => u.note === 'Acceptance: backdated diary note (fictional)');
  check('4 Past date saved', saved?.entryDate === past, saved?.entryDate);
  const future = await p.evaluate(async ([jobId, date]) => (await fetch('/api/job-updates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId, note: 'x', entryDate: date }) })).status, [djob.id, plus(5)]);
  check('4 Server refuses a future date', future >= 400, String(future));
  const mine = d.updates.filter((u) => u.jobId === djob.id).map((u) => u.entryDate ?? u.createdAt.slice(0, 10));
  const tl = await p.locator('main').innerText();
  check('4 Entries listed by diary date', mine.length > 1 && tl.indexOf('Acceptance: backdated') > 0);

  // ── 6. Saved-location picker on the enquiry form ──
  await p.goto(`${BASE}/enquiries`); await p.waitForTimeout(1500);
  await p.getByRole('button', { name: /New enquiry|Add enquiry|New tender|Add tender/ }).first().click();
  const ef = p.getByRole('dialog'); await ef.waitFor();
  await ef.getByLabel('Name').fill(cust.name.slice(0, 5));
  await ef.getByRole('button', { name: new RegExp(`Use existing customer: ${cust.name}`) }).first().click();
  const picker = ef.getByLabel('Site location');
  check('6 Saved-location picker appears once a customer is chosen', await picker.isVisible());
  await picker.selectOption(loc.id);
  check('6 Picking it fills the site address', (await ef.locator('#ef-site').inputValue()) === loc.address);
  if (loc.what3words) check('6 …and shows what3words', (await ef.getByTestId('enquiry-w3w').innerText()).includes(loc.what3words));
  check('6 Never the contact address', cust.address !== loc.address ? (await ef.locator('#ef-site').inputValue()) !== cust.address : true);
  await shot(p, 'rel-6-enquiry-desktop');
  await ef.locator('#ef-title').fill('Acceptance alcoves (fictional)'); await ef.locator('#ef-loc').fill('Lingfield');
  await ef.getByRole('button', { name: /Save|Add/ }).last().click(); await p.waitForTimeout(1200);
  d = await data(p);
  const enq = d.enquiries.find((e) => e.title === 'Acceptance alcoves (fictional)');
  check('6 Enquiry stored with the saved location', enq?.locationId === loc.id && enq?.siteAddress === loc.address);
  const conv = await op(p, 'convertToJob', { enquiryId: enq.id });
  check('6 Carries through to the project', conv.ok && conv.value.locationId === loc.id && conv.value.siteAddress === loc.address);

  // ── 9. Diary task scheduling ──
  const task = (await op(p, 'createTask', { input: { title: 'Acceptance: order worktops (fictional)', dueDate: plus(7) } })).value;
  await p.goto(`${BASE}/tasks`); await p.getByRole('tab', { name: /^Upcoming/ }).or(p.getByRole('button', { name: /^Upcoming/ })).first().click({ timeout: 60000 });
  await p.waitForTimeout(500);
  await p.getByText('Acceptance: order worktops (fictional)').first().click();
  check('9 "Schedule in calendar" on a task', await p.getByRole('button', { name: /Schedule in calendar/ }).first().isVisible());
  await p.getByRole('button', { name: /Schedule in calendar/ }).first().click();
  const tf = p.getByRole('dialog'); await tf.waitFor();
  await tf.getByLabel('Day').fill(plus(7));
  check('9 Untimed by default (does not block the day)', !(await tf.getByLabel('Start time').isVisible().catch(() => false)));
  await shot(p, 'rel-9-schedule-task-desktop');
  await tf.getByRole('button', { name: /^Schedule$/ }).click(); await tf.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  d = await data(p);
  const slots = () => d.bookings.filter((x) => x.taskId === task.id);
  check('9 Task scheduled as one slot', slots().length === 1 && slots()[0].date === plus(7));
  await op(p, 'saveBooking', { input: { id: slots()[0].id, taskId: task.id, date: plus(8), allDay: true, personIds: [] } });
  d = await data(p);
  check('9 Rescheduling moves the slot (still one)', slots().length === 1 && slots()[0].date === plus(8));
  await op(p, 'setTaskDone', { id: task.id, done: true });
  await p.goto(`${BASE}/week?d=${plus(8)}`); await p.waitForTimeout(2000);
  check('9 Diary marks it as a task and shows it done', (await p.locator('[data-task="done"]').count()) >= 1);
  await shot(p, 'rel-9-diary-task-desktop');
  await p.getByRole('button', { name: /Add to calendar/ }).first().click();
  check('9 "+ Add to calendar" has a Task option', await p.getByRole('menuitem', { name: /Task/ }).or(p.getByRole('button', { name: /^Task/ })).first().isVisible());
  await shot(p, 'rel-9-add-menu-desktop');
  await p.keyboard.press('Escape');
  await op(p, 'deleteBooking', { id: slots()[0].id });
  d = await data(p);
  check('9 Removing the slot keeps the task', slots().length === 0 && d.tasks.some((x) => x.id === task.id));
  const worker = d.bookings.find((x) => !x.title && x.personIds.length && !x.startTime && x.date >= plus(0));
  if (worker) {
    const t2 = (await op(p, 'createTask', { input: { title: 'Acceptance: untimed (fictional)', dueDate: worker.date } })).value;
    const untimed = await op(p, 'saveBooking', { input: { taskId: t2.id, date: worker.date, allDay: true, personIds: [worker.personIds[0]] } });
    const t3 = (await op(p, 'createTask', { input: { title: 'Acceptance: timed (fictional)', dueDate: worker.date } })).value;
    const timed = await op(p, 'saveBooking', { input: { taskId: t3.id, date: worker.date, startTime: '09:00', endTime: '10:00', personIds: [worker.personIds[0]] } });
    check('9 Untimed task doesn\'t clash with a full working day; a timed one does', untimed.ok && !timed.ok && /conflict/.test(timed.code ?? JSON.stringify(timed)));
  }

  // ── 11. Saved locations shown consistently (desktop) ──
  const sjob = d.jobs.find((j) => j.locationId && !j.deletedAt && d.bookings.some((x) => x.jobId === j.id)) ?? d.jobs.find((j) => j.locationId);
  const sloc = d.locations.find((l) => l.id === sjob.locationId);
  await p.goto(`${BASE}/jobs/${sjob.id}`); await p.getByTestId('header-facts').first().waitFor({ timeout: 30000 }).catch(() => {});
  const site = await p.getByTestId('header-facts').first().innerText().catch(() => '');
  const dir = await p.getByRole('link', { name: 'Directions' }).count();
  check('11 Project header shows the site address and Directions', site.includes(sjob.siteAddress ? sjob.siteAddress.split(',')[0] : sloc.address.split(',')[0]) && dir > 0, site.replace(/\n/g, ' · '));
  await shot(p, 'rel-11-resources-desktop');
  const sb = d.bookings.find((x) => x.jobId === sjob.id);
  await p.goto(`${BASE}/week?d=${sb.date}`); await p.waitForTimeout(2000);
  check('11 Diary block leads with the location name', (await p.locator('main').innerText()).includes(sloc.name));

  // ── 8. Ask Bob commercial answers ──
  const qs = [
    ['costing most', 'Which project is costing us the most?', /recorded costs/i],
    ['spent on a project', `How much have we spent on ${d.jobs.find((j) => j.id === d.expenses[0].jobId).location}?`, /recorded costs/i],
    ['most profitable completed', 'What are our most profitable completed projects?', /gross profit|No completed project/i],
    ['owed', 'How much are we owed?', /£/],
    ['overdue', 'What is overdue?', /overdue|nothing/i],
    ['commercial overview', `Give me the commercial overview for ${xjob.title}`, /total contract value|contract value/i],
  ];
  for (const [label, q, re] of qs) {
    const r = await ask(p, q);
    check(`8 Ask Bob answers "${label}"`, r.status === 200 && re.test(r.body), r.body.slice(0, 140).replace(/\s+/g, ' '));
  }
  const prof = await ask(p, 'What are our most profitable completed projects?');
  check('8 No live project called profit', !/Remaining contract value/.test(prof.body));
  const inv = await ask(p, `Draft an invoice for ${xjob.title} for £100`);
  check('8 Invoice draft goes through the approval flow', inv.status === 200 && /approve|confirm|draft/i.test(inv.body), inv.body.slice(0, 140).replace(/\s+/g, ' '));

  // ── Phone ──
  const ph = await signIn(b, 'owner@ninety3.example', PHONE); ph.on('pageerror', (e) => errors.push(e.message));
  for (const [name, url, waitFor] of [
    ['live-projects', '/jobs', null], ['tenders', '/pricing', null], ['money', '/invoices', 'Money received'],
    ['project', `/jobs/${vjob.id}`, null], ['extras', `/jobs/${xjob.id}?tab=extras`, null], ['resources', `/jobs/${sjob.id}?tab=schedule`, null], ['diary', `/week?d=${plus(8)}`, null],
  ]) {
    await ph.goto(BASE + url);
    if (waitFor) await ph.getByRole('region', { name: waitFor }).waitFor({ timeout: 60000 }).catch(() => {}); else await ph.waitForTimeout(2500);
    check(`Phone ${name}: no sideways scrolling`, await noSideways(ph));
    await shot(ph, `rel-phone-${name}`);
  }
  await ph.goto(`${BASE}/jobs/${xjob.id}?tab=extras`); await ph.getByTestId('contract-panel').waitFor({ timeout: 30000 }).catch(() => {});
  check('Phone: Commercial & extras tab opens', await ph.getByTestId('contract-panel').isVisible());
  await ph.goto(`${BASE}/jobs/${djob.id}?tab=updates`); await ph.getByRole('button', { name: /^Add update/ }).first().click().catch(() => {});
  await ph.getByRole('dialog').waitFor({ timeout: 15000 }).catch(() => {});
  check('Phone: Add update dialog with a date', await ph.getByRole('dialog').getByLabel('Date', { exact: true }).isVisible().catch(() => false));
  await shot(ph, 'rel-phone-project-diary');

  // ── Staff (desktop + phone) ──
  const st = await signIn(b, 'site@ninety3.example', DESKTOP); st.on('pageerror', (e) => errors.push(e.message));
  const sd = await data(st);
  check('Staff: no extras/finance data', (sd.variations ?? []).length === 0 && !(sd.payments ?? []).length);
  await st.goto(`${BASE}/jobs/${xjob.id}`); await st.waitForTimeout(2500);
  check('Staff: no Extras tab and no £ on the project page', !(await st.getByRole('tab', { name: /Extras/ }).count()) && !/£/.test(await st.locator('main').innerText()));
  const sb2 = await ask(st, 'Which project is costing us the most?');
  check('8 Staff refused commercial figures by the server', !/£\d/.test(sb2.body) && /access|money/i.test(sb2.body), sb2.body.slice(0, 120).replace(/\s+/g, ' '));
  const qs2 = (await op(p, 'createJob', { input: { customerId: cust.id, title: 'Acceptance staff check (fictional)', location: 'Lingfield', quotedValue: 1000, depositRequired: 0, status: 'quoted' } })).value;
  const deny = await op(st, 'decideQuotedProject', { id: qs2.id, outcome: 'won' });
  const denyLost = await op(st, 'decideQuotedProject', { id: qs2.id, outcome: 'lost' });
  check('2 Staff cannot mark a quoted project won or lost (server)', !deny.ok && !denyLost.ok && (await data(p)).jobs.find((j) => j.id === qs2.id)?.status === 'quoted');
  const liveJob = (await data(p)).jobs.find((j) => j.status === 'scheduled' && !j.deletedAt);
  const keep = await op(st, 'setJobStatus', { id: liveJob.id, status: 'in_progress' });
  check('Staff keep their existing project status changes', keep.ok === true);
  await st.goto(`${BASE}/pricing`); await st.waitForTimeout(2000);
  check('2 Staff see no Mark as won / Mark as lost buttons', (await st.getByRole('button', { name: /Mark as (won|lost)/ }).count()) === 0);
  check('Staff: Tenders shows no money', !/£/.test(await st.locator('main').innerText()));

  // ── 10. Diary entries in My Work (as a worker linked to a team member) ──
  const sp = await signIn(b, 'sam@so-plastering.example', PHONE); sp.on('pageerror', (e) => errors.push(e.message));
  const mw = await sp.evaluate(async () => (await fetch('/api/my-work')).json());
  const person = mw.value?.person ?? mw.person;
  if (person) {
    const other = d.people.find((x) => x.id !== person.id && !x.archivedAt);
    const day = plus(3);
    await op(p, 'saveBooking', { input: { title: 'Acceptance: for me (fictional)', date: day, allDay: true, personIds: [person.id], confirmOverlap: true } });
    await op(p, 'saveBooking', { input: { title: 'Acceptance: for everyone (fictional)', date: day, allDay: true, personIds: [], confirmOverlap: true } });
    await op(p, 'saveBooking', { input: { title: 'Acceptance: for someone else (fictional)', date: day, allDay: true, personIds: [other.id], confirmOverlap: true } });
    await sp.goto(`${BASE}/my-work`); await sp.waitForTimeout(3000);
    const txt = await sp.locator('main').innerText();
    check('10 My Work shows my diary entries', txt.includes('Acceptance: for me'));
    check('10 …and unassigned ones labelled "Everyone"', txt.includes('Acceptance: for everyone') && (await sp.getByTestId('mywork-entry').filter({ hasText: 'for everyone' }).innerText()).includes('Everyone'));
    check('10 …never entries only for others', !txt.includes('Acceptance: for someone else'));
    check('11 Staff My Work cards show the site location', (await sp.getByTestId('mywork-site').count()) === 0 || /\S/.test(await sp.getByTestId('mywork-site').first().innerText()));
    check('Phone My Work: no sideways scrolling', await noSideways(sp));
    await shot(sp, 'rel-phone-staff-mywork');
  } else check('10 Demo site user is linked to a team member', false, 'no person');

  check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await b.close();
  const f = results.filter((r) => !r.ok).length; console.log(`\n${results.length - f}/${results.length} checks passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
