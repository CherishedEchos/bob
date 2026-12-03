// Merchant form: several email addresses and an optional encrypted, Admin-only password.
// Local server with demo data only (resets the demo sample). Start the server with BOB_ENCRYPTION_KEY set.
//   BASE=http://localhost:3000 OUT=/tmp SERVER_LOG=/tmp/server.log node scripts/e2e-merchant-passwords.cjs
const fs = require('fs');
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = process.env.OUT || '/tmp';
const PW = 'Fictional-Merchant-Pw-42!';
const results = [];
const check = (n, ok, x = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ' — ' + x : ''}`); };

async function signIn(b, email, opts) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { localStorage.setItem('bob.onboarding.done', '1'); localStorage.setItem('bob.tips.off', '1'); });
  const p = await ctx.newPage(); await p.goto(BASE + '/login');
  await p.evaluate(async (email) => fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'bob-demo' }) }), email);
  return p;
}
const dataText = (p) => p.evaluate(async () => (await fetch('/api/data')).text());
const data = async (p) => JSON.parse(await dataText(p));
const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth <= 1);
const reveal = (p, id, purpose = 'view') => p.evaluate(async ([id, purpose]) => { const r = await fetch(`/api/merchants/${id}/password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose }) }); return { status: r.status, cache: r.headers.get('cache-control'), pragma: r.headers.get('pragma'), body: await r.text() }; }, [id, purpose]);

(async () => {
  const b = await chromium.launch(); const errors = [];
  const p = await signIn(b, 'owner@ninety3.example', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.evaluate(() => fetch('/api/privacy/reset-sample', { method: 'POST' }));
  const d0 = await data(p);
  const m = d0.merchants.find((x) => x.accountRef && x.email && !x.archivedAt);
  check('An existing merchant has previously recorded account details to preserve', !!m, m && m.name);

  // Existing record: previous details kept, shown read-only to Admins.
  await p.goto(BASE + '/merchants'); await p.getByRole('row').filter({ hasText: m.name }).first().click();
  const access = p.getByTestId('account-access'); await access.waitFor({ timeout: 60000 });
  const at = await access.innerText();
  check('Account access (Admins): "Previously recorded" keeps the trade account', at.includes('Previously recorded') && at.includes(m.accountRef));
  check('No password saved yet', /No password saved/.test(at));

  // The simplified form.
  await p.getByRole('button', { name: /Edit merchant/ }).click();
  const f = p.getByRole('dialog').last(); await f.getByLabel('Email address 1', { exact: true }).waitFor();
  const ft = await f.innerText();
  check('Form keeps name, branch, phone, website, notes', ['Name', 'Branch', 'Phone', 'Website', 'Notes'].every((t) => ft.includes(t)));
  check('Form no longer has trade account, login managed by or password manager link', !/Trade account reference|Login managed by|Password manager link/.test(ft));
  check('Existing email is the first address', (await f.getByLabel('Email address 1', { exact: true }).inputValue()) === m.email);
  check('Account access with a single optional Password field', /Account access/.test(ft) && await f.getByLabel('Password (optional)').isVisible());
  check('Password is masked while typing', (await f.getByLabel('Password (optional)').getAttribute('type')) === 'password');
  await f.getByRole('button', { name: /Add email address/ }).click();
  await f.getByLabel('Email address 2', { exact: true }).fill('second@fictional.example');
  await f.getByLabel('Password (optional)').fill(PW);
  await f.getByRole('button', { name: 'Show password' }).click();
  check('Show reveals what was typed', (await f.getByLabel('Password (optional)').getAttribute('type')) === 'text');
  await p.screenshot({ path: `${OUT}/merchant-form-desktop.png` });
  await f.getByRole('button', { name: /Save merchant/ }).click(); await f.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(800);

  const t1 = await dataText(p); const d1 = JSON.parse(t1); const m1 = d1.merchants.find((x) => x.id === m.id);
  check('Saved: two email addresses, first unchanged', JSON.stringify(m1.emails) === JSON.stringify([m.email, 'second@fictional.example']) && m1.email === m.email);
  check('Saved: page data says a password is saved, never the password', m1.hasPassword === true && !t1.includes(PW) && !t1.includes('passwordEnc'));
  check('Previously recorded details untouched', m1.accountRef === m.accountRef && m1.accessManagedBy === m.accessManagedBy && m1.passwordManagerUrl === m.passwordManagerUrl);

  // Reveal / copy for Admins; the response is never cached.
  const sheetPw = p.getByTestId('merchant-password'); await sheetPw.waitFor();
  check('Password masked by default', !(await sheetPw.innerText()).includes(PW));
  const [resp] = await Promise.all([p.waitForResponse((r) => r.url().includes('/password')), p.getByRole('button', { name: /Reveal/ }).click()]);
  const h = resp.headers();
  check('Reveal shows the password', (await sheetPw.innerText()).includes(PW));
  check('Reveal response is not cacheable', /no-store/.test(h['cache-control'] || '') && /no-cache/.test(h['cache-control'] || '') && h['pragma'] === 'no-cache', h['cache-control']);
  await p.screenshot({ path: `${OUT}/merchant-sheet-desktop.png` });
  await p.getByRole('button', { name: /Hide/ }).click();
  check('Hide masks it again', !(await sheetPw.innerText()).includes(PW));
  await p.getByRole('button', { name: /^Copy/ }).click(); await p.waitForTimeout(500);
  check('Copy puts it on the clipboard without showing it', (await p.evaluate(() => navigator.clipboard.readText())) === PW && !(await sheetPw.innerText()).includes(PW));
  const acts = (await data(p)).activity ?? [];
  check('Viewing and copying are recorded, without the password', acts.some((a) => a.action === 'merchants.password_viewed') && acts.some((a) => a.action === 'merchants.password_copied') && !JSON.stringify(acts).includes(PW));

  // Edit / remove individual email addresses; blank password keeps the saved one.
  await p.getByRole('button', { name: /Edit merchant/ }).click();
  const f2 = p.getByRole('dialog').last(); await f2.getByLabel('Email address 2', { exact: true }).waitFor();
  check('Saved password shown as saved, not as text', /Password saved/.test(await f2.innerText()) && !(await f2.innerText()).includes(PW));
  await f2.getByLabel('Email address 2', { exact: true }).fill('orders@fictional.example');
  await f2.getByRole('button', { name: 'Remove email address 1' }).click();
  await f2.getByRole('button', { name: /Save merchant/ }).click(); await f2.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(800);
  const m2 = (await data(p)).merchants.find((x) => x.id === m.id);
  check('An address can be edited and another removed', JSON.stringify(m2.emails) === JSON.stringify(['orders@fictional.example']) && m2.email === 'orders@fictional.example');
  check('Password kept when the field is left alone', m2.hasPassword === true && JSON.parse((await reveal(p, m.id)).body).password === PW);

  // Ask Bob and the data export never include it.
  const bob = await p.evaluate(async (name) => (await (await fetch('/api/bob/message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `What is the password for ${name}?` }) })).text()), m.name);
  const bob2 = await p.evaluate(async () => (await (await fetch('/api/bob/message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Which merchants do I need to contact?' }) })).text()));
  check('Ask Bob never gives the password', !bob.includes(PW) && !bob2.includes(PW));
  const exp = await p.evaluate(async () => (await fetch('/api/privacy/export')).text());
  check('Full data export has no password, encrypted or not', exp.length > 1000 && !exp.includes(PW) && !exp.includes('passwordEnc'));

  // Phone.
  const ph = await signIn(b, 'owner@ninety3.example', { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
  ph.on('pageerror', (e) => errors.push(e.message));
  await ph.goto(BASE + '/merchants'); await ph.getByRole('button', { name: `Open ${m.name}` }).first().click({ timeout: 60000 });
  await ph.getByTestId('account-access').waitFor();
  check('Phone: merchant panel has no sideways scrolling', await noSideways(ph));
  await ph.screenshot({ path: `${OUT}/merchant-sheet-phone.png` });
  await ph.getByRole('button', { name: /Edit merchant/ }).click();
  const pf = ph.getByRole('dialog').last(); await pf.getByLabel('Email address 1', { exact: true }).waitFor();
  await pf.getByRole('button', { name: /Add email address/ }).click();
  check('Phone: form fits with no sideways scrolling', await noSideways(ph));
  const boxes = await Promise.all([pf.getByLabel('Email address 1', { exact: true }), pf.getByLabel('Email address 2', { exact: true })].map((l) => l.boundingBox()));
  check('Phone: email fields are full width with their remove buttons', boxes.every((x) => x && x.width > 250 && x.x + x.width <= 390));
  await ph.screenshot({ path: `${OUT}/merchant-form-phone.png` });
  await pf.getByRole('button', { name: /Account access|Change/ }).first().scrollIntoViewIfNeeded().catch(() => {});
  await ph.screenshot({ path: `${OUT}/merchant-form-phone-access.png`, fullPage: false });

  // Staff.
  const st = await signIn(b, 'site@ninety3.example', { viewport: { width: 1440, height: 900 } });
  st.on('pageerror', (e) => errors.push(e.message));
  const sd = await dataText(st); const sm = JSON.parse(sd).merchants.find((x) => x.id === m.id);
  check('Staff: no password, flag or account details in their data', sm && !('hasPassword' in sm) && !('accountRef' in sm) && !sd.includes(PW) && !sd.includes('passwordEnc'));
  const sr = await reveal(st, m.id);
  check('Staff: reveal refused by the server', sr.status === 403 && !sr.body.includes(PW) && /no-store/.test(sr.cache || ''), String(sr.status));
  await st.goto(BASE + '/merchants'); await st.getByRole('row').filter({ hasText: m.name }).first().click();
  await st.getByRole('heading', { name: m.name, exact: true }).waitFor({ timeout: 30000 });
  check('Staff: no Account access panel', (await st.getByTestId('account-access').count()) === 0 && !(await st.locator('body').innerText()).includes(PW));

  // Logs.
  if (process.env.SERVER_LOG) check('Server log never contains the password', !fs.readFileSync(process.env.SERVER_LOG, 'utf8').includes(PW));
  check('No page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await b.close();
  const f3 = results.filter((r) => !r).length; console.log(`\n${results.length - f3}/${results.length} checks passed`); process.exit(f3 ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
