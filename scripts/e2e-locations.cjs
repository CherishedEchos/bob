/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run outside the app */
// Customers & Locations (fictional demo data; nothing is sent):
//   BASE=http://localhost:3000 OUT=/tmp node scripts/e2e-locations.cjs
// Locations page (search, details, directions, projects); customer profile Details / Locations / Projects with
// "+ Add location"; picking a saved location when adding a project or tender fills the site; contact address
// never used as the site; phone layout.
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

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const p = await signIn(b, process.env.LUKE_EMAIL || 'owner@ninety3.example', { viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => errors.push(e.message));
  const s0 = await snap(p);
  check('Existing site addresses became saved locations', s0.locations.length > 0 && s0.jobs.filter((j) => j.siteAddress).every((j) => j.locationId), String(s0.locations.length));

  // Locations page under Database.
  await p.goto(BASE + '/locations');
  await p.getByRole('heading', { name: 'Locations', exact: true }).waitFor({ timeout: 60000 });
  check('Locations is in the navigation', (await p.getByRole('link', { name: 'Locations' }).count()) > 0);
  const job = s0.jobs.find((j) => j.locationId);
  const loc = s0.locations.find((l) => l.id === job.locationId);
  const customer = s0.customers.find((c) => c.id === loc.customerId);
  await p.getByRole('searchbox', { name: 'Search locations' }).fill(job.title);
  const rows = p.getByRole('list', { name: 'Locations' }).getByRole('button');
  check('Search finds a location by its project', (await rows.count()) >= 1 && /./.test(await rows.first().innerText()));
  await p.getByRole('searchbox', { name: 'Search locations' }).fill(customer.name.split(' ')[0]);
  check('Search finds a location by its customer', (await rows.count()) >= 1);
  await p.getByRole('searchbox', { name: 'Search locations' }).fill('');
  await p.getByRole('button', { name: `Open location ${loc.name}` }).first().click();
  const detail = p.getByRole('complementary', { name: `Location: ${loc.name}` });
  check('Choosing a location shows its address and directions', await detail.getByRole('link', { name: /Directions/ }).isVisible() && (await detail.innerText()).includes(loc.address));
  check('…and the projects there', (await detail.getByRole('button', { name: job.title }).count()) > 0);
  await p.screenshot({ path: path.join(OUT, 'locations-page.png') });

  // Customer profile tabs and + Add location.
  await p.goto(BASE + '/customers');
  await p.getByRole('button', { name: `Open ${customer.name}` }).first().click();
  const tabs = p.getByRole('tablist', { name: 'Customer' });
  check('Customer profile: Details, Locations and Projects tabs', /Details/.test(await tabs.innerText()) && /Locations/.test(await tabs.innerText()) && /Projects/.test(await tabs.innerText()));
  await tabs.getByRole('tab', { name: /Locations/ }).click();
  await p.getByRole('button', { name: 'Add location' }).click();
  await p.getByLabel('Site address').fill('Unit 4, Fictional Business Park, Crawley, RH10 9ZZ');
  await p.getByLabel('Site name (optional)').fill('Workshop');
  await p.getByLabel('what3words (optional)').fill('///filled.count.soap');
  await p.getByRole('button', { name: /Save|Add location/ }).last().click();
  await p.waitForTimeout(800);
  const s1 = await snap(p);
  const added = s1.locations.find((l) => l.name === 'Workshop');
  check('+ Add location saves it for the customer', !!added && added.customerId === customer.id && added.what3words === 'filled.count.soap');
  check('…and it appears on the profile', await p.getByRole('region', { name: 'Workshop' }).isVisible());
  await tabs.getByRole('tab', { name: /Projects/ }).click();
  check('Projects tab lists their projects', (await p.getByRole('button', { name: new RegExp(job.title) }).count()) > 0);
  await p.keyboard.press('Escape');

  // New project: pick the saved location → site filled.
  await p.goto(BASE + '/customers');
  await p.getByRole('button', { name: `Open ${customer.name}` }).first().click();
  await p.getByRole('button', { name: 'New project' }).click();
  await p.getByRole('combobox', { name: 'Site location' }).selectOption({ label: `Workshop — ${added.address}` });
  check('Picking a location fills the site address and what3words', (await p.locator('#jf-site').inputValue()) === added.address && /filled\.count\.soap/.test(await p.locator('#jf-w3w').inputValue()));
  await p.locator('#jf-title').fill('Workshop racking');
  if (!(await p.locator('#jf-loc').inputValue())) await p.locator('#jf-loc').fill('Crawley');
  await p.getByRole('button', { name: 'Add project' }).click();
  await p.waitForURL(/\/jobs\//, { timeout: 20000 }).catch(() => {});
  const s2 = await snap(p);
  const nj = s2.jobs.find((j) => j.title === 'Workshop racking');
  check('The new project is linked to the location with its own copy of the site', nj && nj.locationId === added.id && nj.siteAddress === added.address);
  check('Project page shows the saved location', await p.getByText('Saved location: Workshop').isVisible().catch(() => false));

  // Tender: existing customer → no contact address copied; pick a location.
  await p.goto(BASE + '/pricing');
  await p.getByRole('button', { name: /New tender|Add tender/ }).first().click();
  await p.locator('#pr-name').fill(customer.name.slice(0, 5));
  await p.getByRole('button', { name: new RegExp(`Use existing customer: ${customer.name}`) }).first().click();
  check("Choosing a customer doesn't put their contact address in the site", (await p.locator('#pr-site').inputValue()) === '' || (await p.locator('#pr-site').inputValue()) !== (customer.address || '__'));
  await p.getByRole('combobox', { name: 'Site location' }).selectOption({ label: `Workshop — ${added.address}` });
  check('Tender: picking a location fills the site', (await p.locator('#pr-site').inputValue()) === added.address);
  await p.locator('#pr-title').fill('Mezzanine stairs');
  await p.getByRole('button', { name: 'Add to tenders' }).click();
  await p.waitForTimeout(800);
  const t = (await snap(p)).enquiries.find((e) => e.title === 'Mezzanine stairs');
  check('Tender saved with the location', t && t.locationId === added.id && t.siteAddress === added.address);

  // Phone.
  const phone = await signIn(b, process.env.LUKE_EMAIL || 'owner@ninety3.example', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
  await phone.goto(BASE + '/locations');
  await phone.getByRole('heading', { name: 'Locations', exact: true }).waitFor({ timeout: 60000 });
  check('Phone: no sideways scrolling', (await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1);
  await phone.getByRole('button', { name: /^Open location / }).first().click();
  check('Phone: location details open full screen with a close button', await phone.getByRole('button', { name: 'Close location' }).isVisible());
  await phone.screenshot({ path: path.join(OUT, 'locations-phone.png') });

  check('No page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await b.close();
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
