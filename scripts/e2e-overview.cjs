/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run outside the app */
// Overview (Home) is an informational dashboard (fictional demo data; nothing is sent):
//   BASE=http://localhost:3000 OUT=/tmp node scripts/e2e-overview.cjs
// No quick-action buttons or duplicated task list; Today's work and Coming up rows (and their chevrons) open
// the project page at /jobs/[id] — never the Allocate Resource editor; every "at a glance" figure opens its
// section; holidays open the holidays list; Staff see no money; desktop and phone.
const { chromium } = require('playwright');
const path = require('node:path');
const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = process.env.OUT || '/tmp';
const results = [];
const check = (name, ok, extra = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
async function signIn(b, email, opts) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem('bob.onboarding.done', '1'); localStorage.setItem('bob.tips.off', '1'); } catch { /* */ } });
  const p = await ctx.newPage();
  await p.goto(BASE + '/login');
  const s = await p.evaluate(async (email) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'bob-demo' }) })).status, email);
  if (s !== 200) throw new Error(`login ${email}: ${s}`);
  return p;
}
const home = async (p) => { await p.goto(BASE + '/home'); await p.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor({ timeout: 60000 }); await p.waitForTimeout(500); };
const notFound = (p) => p.getByText(/This page could not be found|404/).first().isVisible().catch(() => false);

(async () => {
  const b = await chromium.launch();
  const errors = [];
  for (const [label, opts] of [['Desktop', { viewport: { width: 1440, height: 900 } }], ['Phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
    const p = await signIn(b, process.env.LUKE_EMAIL || 'owner@ninety3.example', opts);
    p.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
    await p.evaluate(() => fetch('/api/privacy/reset-sample', { method: 'POST' }));
    await home(p);
    check(`${label}: no quick-action buttons`, (await p.locator('[aria-label="Quick actions"]').count()) === 0 && (await p.locator('main').getByRole('button', { name: /^(Add project|Allocate Resource|Add task|Add enquiry)$/ }).count()) === 0);
    check(`${label}: one task list at most`, (await p.getByRole('heading', { name: /to-do list/i }).count()) <= 1);
    check(`${label}: metrics, today's work and coming up are kept`, await p.getByRole('heading', { name: 'Your business at a glance' }).isVisible() && await p.getByRole('heading', { name: /Today's work|Next up/ }).isVisible() && await p.getByRole('heading', { name: 'Coming up' }).isVisible());
    await p.screenshot({ path: path.join(OUT, `overview-${label.toLowerCase()}.png`), fullPage: true });

    // Today's work: the row opens the project page, not the allocation editor.
    const row = p.getByRole('region', { name: /Today's work|Next up/ }).or(p.locator('section[aria-labelledby="today-h"]')).first().getByRole('button', { name: /^Open project: / }).first();
    const rowName = await row.getAttribute('aria-label');
    await row.click();
    await p.waitForURL(/\/jobs\/[^/?]+/, { timeout: 20000 }).catch(() => {});
    check(`${label}: Today's work row opens the project page`, /\/jobs\/[^/?]+/.test(p.url()) && !(await notFound(p)), `${rowName} → ${p.url().replace(BASE, '')}`);
    check(`${label}: …not the Allocate Resource editor`, (await p.getByRole('dialog').count()) === 0);
    await home(p);
    // The chevron is part of the same row button.
    const chev = p.locator('section[aria-labelledby="today-h"] li button svg').last();
    await chev.click({ force: true });
    await p.waitForURL(/\/jobs\/[^/?]+/, { timeout: 20000 }).catch(() => {});
    check(`${label}: the chevron opens the project page too`, /\/jobs\/[^/?]+/.test(p.url()));

    // Coming up: upcoming project opens its page.
    await home(p);
    const up = p.locator('section[aria-labelledby="coming-h"]').getByRole('button', { name: /^Open project: / }).first();
    if (await up.count()) {
      await up.click();
      await p.waitForURL(/\/jobs\/[^/?]+/, { timeout: 20000 }).catch(() => {});
      check(`${label}: upcoming project opens the project page`, /\/jobs\/[^/?]+/.test(p.url()) && !(await notFound(p)));
    } else check(`${label}: upcoming project opens the project page`, false, 'no upcoming project in demo data');

    // Each figure opens its section.
    await home(p);
    const tiles = await p.locator('section[aria-labelledby="glance-h"] a').evaluateAll((as) => as.map((a) => ({ text: a.innerText.split('\n')[0], href: a.getAttribute('href') })));
    for (const t of tiles) {
      await home(p);
      await p.locator(`section[aria-labelledby="glance-h"] a[href="${t.href}"]`).click();
      await p.waitForURL((u) => !u.pathname.startsWith('/home'), { timeout: 20000 }).catch(() => {});
      check(`${label}: "${t.text}" opens ${t.href}`, p.url().includes(t.href.split('?')[0]) && !(await notFound(p)), p.url().replace(BASE, ''));
    }

    // Holidays open the holidays list.
    await home(p);
    const hol = p.locator('section[aria-labelledby="coming-h"] a[href="/team?view=holidays"]').first();
    if (await hol.count()) { await hol.click(); await p.waitForURL(/\/team/, { timeout: 20000 }).catch(() => {}); check(`${label}: a holiday opens the holidays list`, /\/team\?view=holidays/.test(p.url())); }
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${label}: no sideways scrolling`, ov <= 1, String(ov));
  }

  // Staff: same dashboard, no money.
  const site = await signIn(b, process.env.SITE_EMAIL || 'site@ninety3.example', { viewport: { width: 1440, height: 900 } });
  site.on('pageerror', (e) => errors.push(`Staff: ${e.message}`));
  await home(site);
  check('Staff: no Money owed figure', (await site.locator('section[aria-labelledby="glance-h"]').getByText('Money owed').count()) === 0);
  check('Staff: no £ amounts on the Overview', !/£/.test(await site.locator('main').innerText()));
  const srow = site.locator('section[aria-labelledby="today-h"]').getByRole('button', { name: /^Open project: / }).first();
  if (await srow.count()) { await srow.click(); await site.waitForURL(/\/jobs\/[^/?]+/, { timeout: 20000 }).catch(() => {}); check('Staff: project row opens the project page', /\/jobs\/[^/?]+/.test(site.url()) && !(await notFound(site))); }

  check('No page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await b.close();
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
