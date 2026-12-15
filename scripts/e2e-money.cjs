/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run outside the app */
// Money redesign + simplified project page (fictional demo data; nothing is sent):
//   BASE=http://localhost:3000 OUT=/tmp node scripts/e2e-money.cjs
// Money opens on Commercial overview (summary cards, Live/Completed/All, dates, search); Invoices keeps
// deposits; Bills & costs has "Add a cost"; a project's commercial profile (/invoices?project=ID) shows
// price, extras (still editable), costs, invoices, payments, activity and the agreed profit wording; the
// project page shows two money figures and links there; old links still work; Staff see no money.
const { chromium } = require('playwright');
const path = require('node:path');
const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = process.env.OUT || '/tmp';
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
const snap = (p) => p.evaluate(async () => (await fetch('/api/data')).json());
async function signIn(b, email, opts) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem('bob.onboarding.done', '1'); localStorage.setItem('bob.tips.off', '1'); } catch { /* */ } });
  const p = await ctx.newPage();
  await p.goto(BASE + '/login');
  const s = await p.evaluate(async (email) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'bob-demo' }) })).status, email);
  if (s !== 200) throw new Error(`login ${email}: ${s}`);
  return p;
}
const money = async (p, q = '') => { await p.goto(BASE + '/invoices' + q); await p.getByRole('tablist', { name: 'Money sections' }).or(p.getByRole('link', { name: 'Commercial overview' })).first().waitFor({ timeout: 60000 }); await p.waitForTimeout(400); };

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const p = await signIn(b, process.env.LUKE_EMAIL || 'owner@ninety3.example', { viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.evaluate(() => fetch('/api/privacy/reset-sample', { method: 'POST' }));
  const s0 = await snap(p);

  await money(p);
  const tabs = p.getByRole('tablist', { name: 'Money sections' });
  check('Money tabs: Commercial overview, Invoices, Bills & costs', /Commercial overview/.test(await tabs.innerText()) && /Invoices/.test(await tabs.innerText()) && /Bills & costs/.test(await tabs.innerText()) && !/Deposits|Overview\b(?! )/.test((await tabs.innerText()).replace('Commercial overview', '')));
  check('Opens on Commercial overview', (await tabs.getByRole('tab', { name: /Commercial overview/ }).getAttribute('aria-selected')) === 'true');
  const summary = p.getByRole('region', { name: 'Commercial summary' });
  const st = await summary.innerText();
  check('Summary: contract value, recorded costs, outstanding invoices, payments received', ['Total contract value', 'Recorded costs', 'Outstanding invoices', 'Payments received'].every((t) => st.includes(t)));
  const table = p.getByRole('list', { name: 'Project commercial table' });
  const liveCount = await table.getByRole('link').count();
  check('Table lists live projects', liveCount > 0, String(liveCount));
  await p.getByRole('tablist', { name: 'Projects to show' }).getByRole('tab', { name: /Completed/ }).click();
  const doneText = await table.innerText().catch(() => '');
  check('Completed filter: actual gross profit wording only there', /margin|No costs recorded/.test(doneText) && !/left after recorded costs/.test(doneText));
  await p.getByRole('tablist', { name: 'Projects to show' }).getByRole('tab', { name: /^All/ }).click();
  const allCount = await table.getByRole('link').count();
  check('All shows live + completed', allCount >= liveCount, `${allCount}`);
  const live = s0.jobs.find((j) => !['completed', 'lost', 'quoted'].includes(j.status) && !j.deletedAt && s0.expenses.some((e) => e.jobId === j.id)) || s0.jobs.find((j) => !['completed', 'lost', 'quoted'].includes(j.status) && !j.deletedAt);
  await p.getByRole('searchbox', { name: 'Search projects' }).fill(live.title);
  check('Search narrows the table', (await table.getByRole('link').count()) >= 1 && (await table.getByRole('link').count()) < allCount);
  await p.getByRole('searchbox', { name: 'Search projects' }).fill('');
  await p.getByLabel('From date').fill('2099-01-01');
  check('Date range filters projects', (await table.count()) === 0 || (await table.getByRole('link').count()) === 0);
  await p.getByLabel('From date').fill('');
  check('Live projects never show a profit — remaining value after recorded costs instead', !/margin/.test(await p.getByRole('link', { name: `Open commercial profile: ${live.title}` }).first().innerText()));
  await p.screenshot({ path: path.join(OUT, 'money-commercial.png'), fullPage: true });

  // Project commercial profile.
  await p.getByRole('link', { name: `Open commercial profile: ${live.title}` }).first().click();
  await p.waitForURL(/project=/, { timeout: 20000 });
  await p.getByRole('heading', { name: live.title }).waitFor({ timeout: 20000 });
  const prof = await p.locator('main').innerText();
  check('Profile: original value, extras, contract value, payments, remaining balance, outstanding invoices, costs', ['Original agreed value', 'Approved extras', 'Total contract value', 'Payments received', 'Remaining balance', 'Outstanding on invoices', 'Recorded costs'].every((t) => prof.includes(t)));
  check('Profile (live): "Current commercial position", no profit figure', prof.includes('Current commercial position') && prof.includes('Remaining contract value after recorded costs') && !/Estimated profit|Actual gross profit/.test(prof));
  check('Profile: missing costs shown as Not recorded, not £0', !s0.expenses.some((e) => e.jobId === live.id && e.category === 'labour') ? prof.includes('Not recorded') : true);
  check('Profile: invoices, activity, VAT note and link back to the project', prof.includes('Invoices') && prof.includes('Activity') && /VAT/.test(prof) && (await p.getByRole('link', { name: 'Open project' }).getAttribute('href')) === `/jobs/${live.id}`);
  await p.getByRole('button', { name: /open Extras/ }).click();
  await p.getByRole('button', { name: /^Add extra/ }).first().waitFor({ timeout: 10000 }).catch(() => {});
  check('Extras stay editable from the profile', await p.getByRole('button', { name: /^Add extra/ }).first().isVisible());
  await p.screenshot({ path: path.join(OUT, 'money-profile.png'), fullPage: true });

  // Completed project profile: actual gross profit (or no costs note).
  const done = s0.jobs.find((j) => j.status === 'completed' && !j.deletedAt);
  if (done) {
    await money(p, `?project=${done.id}`);
    await p.getByRole('heading', { name: done.title }).waitFor({ timeout: 20000 });
    const dt = await p.locator('main').innerText();
    check('Completed project: gross profit (actual only when every cost type is recorded)', /(Actual|Provisional) gross profit|Gross profit/.test(dt) && !dt.includes('Current commercial position') && (!/Not recorded/.test(dt) || !dt.includes('Actual gross profit')));
  }

  // Invoices keeps deposits; old links.
  await money(p, '?view=deposits');
  check('Old ?view=deposits opens Invoices with Deposits due', (await tabs.getByRole('tab', { name: /Invoices/ }).getAttribute('aria-selected')) === 'true' && await p.locator('#deposits').or(p.getByText('No deposits due')).first().isVisible());
  await money(p, '?filter=overdue');
  check('?filter=overdue (Overview link) opens Invoices', (await tabs.getByRole('tab', { name: /Invoices/ }).getAttribute('aria-selected')) === 'true' && await p.getByRole('region', { name: 'Headline figures' }).isVisible());
  await money(p, '?view=overview');
  check('Old ?view=overview opens Commercial overview', (await tabs.getByRole('tab', { name: /Commercial overview/ }).getAttribute('aria-selected')) === 'true');

  // Bills & costs.
  await tabs.getByRole('tab', { name: /Bills & costs/ }).click();
  await p.getByRole('heading', { name: /Recorded project costs/ }).waitFor({ timeout: 20000 });
  check('Bills & costs: bills and recorded costs', await p.getByRole('button', { name: /New bill|Add bill/ }).isVisible() && await p.getByRole('heading', { name: /Recorded project costs/ }).isVisible());
  await p.getByRole('button', { name: 'Add a cost' }).click();
  check('"Add a cost" opens the cost form', await p.getByLabel('Amount (£)').isVisible());
  await p.keyboard.press('Escape');

  // Project page: simplified, two money figures, link to Money; old financials link redirects.
  await p.goto(BASE + `/jobs/${live.id}`);
  await p.getByRole('heading', { name: live.title }).first().waitFor({ timeout: 60000 });
  const pg = await p.locator('main').innerText();
  // Approved redesign: the Overview shows contract value, received and remaining; costs live only in Money.
  check('Project page: contract value, received, remaining; no costs to date', ['Contract value', 'Received', 'Remaining'].every((t) => pg.includes(t)) && !/Costs to date/.test(pg));
  await p.goto(BASE + `/jobs/${live.id}?tab=extras`); await p.getByTestId('contract-breakdown').waitFor({ timeout: 30000 }).catch(() => {});
  const cx = await p.locator('main').innerText();
  check('Commercial & extras: original value, approved extras, contract value', ['Original agreed value', 'Approved extras', 'Contract value'].every((t) => cx.includes(t)));
  check('Project page: no "Still to do", Team not Crew', !pg.includes('Still to do') && !/\bCrew\b/.test(pg));
  await p.goto(BASE + `/jobs/${live.id}?tab=financials`);
  await p.waitForURL(/invoices\?project=/, { timeout: 30000 }).catch(() => {});
  check('Old ?tab=financials link opens the commercial profile', /\/invoices\?project=/.test(p.url()));
  await p.goto(BASE + `/jobs/${live.id}?tab=extras`);
  await p.getByTestId('contract-panel').waitFor({ timeout: 30000 }).catch(() => {});
  check('?tab=extras opens Commercial & extras on the project page', /\/jobs\//.test(p.url()) && (await p.getByRole('tab', { name: /Commercial/ }).first().getAttribute('aria-selected')) === 'true');

  // Phone.
  const phone = await signIn(b, process.env.LUKE_EMAIL || 'owner@ninety3.example', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
  for (const q of ['', `?project=${live.id}`, '?view=invoices', '?view=bills']) {
    await money(phone, q);
    const ov = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`Phone ${q || 'commercial'}: no sideways scrolling`, ov <= 1, String(ov));
  }
  await money(phone);
  await phone.screenshot({ path: path.join(OUT, 'money-phone.png'), fullPage: true });
  await phone.goto(BASE + `/jobs/${live.id}`);
  await phone.getByRole('heading', { name: live.title }).first().waitFor({ timeout: 60000 });
  check('Phone project page: no sideways scrolling', (await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1);

  // Staff: no money anywhere.
  const site = await signIn(b, process.env.SITE_EMAIL || 'site@ninety3.example', { viewport: { width: 1440, height: 900 } });
  site.on('pageerror', (e) => errors.push('staff: ' + e.message));
  await site.goto(BASE + `/invoices?project=${live.id}`);
  await site.waitForTimeout(2500);
  check('Staff: commercial profile shows No access', /No access/.test(await site.locator('main').innerText()) && !/£/.test(await site.locator('main').innerText()));
  await site.goto(BASE + `/jobs/${live.id}`);
  await site.getByRole('heading', { name: live.title }).first().waitFor({ timeout: 60000 });
  check('Staff: no £ on the project page', !/£/.test(await site.locator('main').innerText()));

  check('No page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await b.close();
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
