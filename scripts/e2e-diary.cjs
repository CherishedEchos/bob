/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run outside the app */
// The Diary (fictional demo data; nothing is sent):
//   BASE=http://localhost:3000 OUT=/tmp node scripts/e2e-diary.cjs
// Optional: E2E_DB=<path to the local server's BOB_DB_PATH> also checks that Staff open on their own diary
// (it links the demo "Site team" login to Callum in that local file — never point it at a real database).
//
// Covers the simplified Diary: opens on Team · Week; one "Add to diary" menu; weekends in view settings;
// person filter; no availability dots, but time off, clashes and today kept; location first, project second;
// Month with fixed widths, sideways scrolling, sticky dates and names; hover details; Projects and Combined
// (both sections collapsible); quiet Ask Bob bar; drag to assign and the clash check; Ryan sees changes;
// Staff keep their existing permissions; phone layout.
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
async function drag(p, from, to) {
  const a = await from.boundingBox();
  const t = await to.boundingBox();
  await p.mouse.move(a.x + 20, a.y + 15);
  await p.mouse.down();
  await p.mouse.move(a.x + 40, a.y + 25, { steps: 5 });
  await p.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 10 });
  await p.mouse.up();
}
const dayCols = (p) => p.getByRole('region', { name: 'Calendar', exact: true }).locator('div.sticky.top-0 > :not(:first-child)').count();

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const DESK = { viewport: { width: 1440, height: 900 } };
  const luke = await signIn(b, process.env.LUKE_EMAIL || 'owner@ninety3.example', DESK);
  luke.on('pageerror', (e) => errors.push(e.message));
  await luke.evaluate(() => fetch('/api/privacy/reset-sample', { method: 'POST' }));
  await luke.goto(BASE + '/');
  await luke.waitForURL('**/home');
  check('Signing in lands on Overview', await luke.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor({ timeout: 60000 }).then(() => true, () => false));

  // 1. Opens on Team · Week, current week, Everyone for an Admin.
  await luke.goto(BASE + '/week');
  const diary = luke.getByRole('region', { name: 'Calendar', exact: true });
  await diary.waitFor({ timeout: 60000 });
  await diary.locator('button[draggable]').first().waitFor({ timeout: 30000 });
  check('Opens on Week', (await luke.getByRole('radio', { name: 'Week' }).getAttribute('aria-checked')) === 'true');
  check('Opens on Team', (await luke.getByRole('radio', { name: 'Team' }).getAttribute('aria-checked')) === 'true');
  check('Display order is Team, Projects, Combined', (await luke.getByRole('radiogroup', { name: 'Calendar display' }).getByRole('radio').allInnerTexts()).join() === 'Team,Projects,Combined');
  check('Admin sees Everyone', (await luke.getByRole('combobox').first().inputValue()) === '');
  check('Today is highlighted', (await diary.getByText('(today)').count()) === 1);
  check('One scroll area: the page itself does not scroll as well', await luke.evaluate(() => { const m = document.querySelector('main'); return m.scrollHeight - m.clientHeight <= 1; }));
  const vs = await diary.evaluate((sec) => { const el = sec.querySelector(':scope > div'); const head = el.querySelector('div.sticky.top-0'); const y0 = head.getBoundingClientRect().top; el.scrollTop = 200; const y1 = head.getBoundingClientRect().top; el.scrollTop = 0; return { y0, y1, scrolled: el.scrollHeight > el.clientHeight }; });
  check('Dates stay pinned when scrolling down', !vs.scrolled || Math.abs(vs.y0 - vs.y1) < 2, JSON.stringify(vs));
  const sub = await luke.locator('header p').first().innerText();
  check('Summary: sites · people scheduled · clash', /\d+ active sites? · \d+ (people|person) scheduled/.test(sub) && /1 clash/.test(sub), sub);

  // 2. One "Add to calendar" button with three choices; weekends live in view settings.
  check('No separate add buttons in the header (besides Ask Bob)', (await luke.locator('header').getByRole('button').evaluateAll((els) => els.filter((e) => !e.closest('[aria-label="Ask Bob about the calendar"]')).length)) === 1);
  await luke.getByRole('button', { name: 'Add to calendar' }).click();
  const items = await luke.getByRole('menuitem').allInnerTexts();
  check('Add to calendar: Add entry, Allocate resource, Time off', /Add entry/.test(items.join()) && /Allocate resource/.test(items.join()) && /Time off/.test(items.join()), items.join(' | ').replace(/\n/g, ' '));
  await luke.getByRole('menuitem', { name: /Add entry/ }).click();
  check('Add entry opens the entry form', await luke.getByRole('dialog').waitFor({ timeout: 10000 }).then(() => true, () => false));
  await luke.keyboard.press('Escape');
  await luke.getByRole('button', { name: 'Add to calendar' }).click();
  await luke.getByRole('menuitem', { name: /Allocate resource/ }).click();
  check('Allocate resource opens the allocation form', await luke.getByRole('dialog').waitFor({ timeout: 10000 }).then(() => true, () => false));
  await luke.keyboard.press('Escape');
  check('No weekends checkbox in the toolbar', (await luke.getByRole('checkbox', { name: 'Weekends' }).count()) === 0);
  const full = await dayCols(luke);
  await luke.getByRole('button', { name: 'View settings' }).click();
  await luke.getByRole('menuitem', { name: /Hide weekends/ }).click();
  await luke.waitForTimeout(400);
  const today = new Date().getDay();
  const hidden = await dayCols(luke);
  check('View settings hides weekends (kept when today is a weekend day)', full === 7 && hidden === ([0, 6].includes(today) ? 6 : 5), `${full} → ${hidden}`);
  await luke.getByRole('button', { name: 'View settings' }).click();
  await luke.getByRole('menuitem', { name: /Show weekends/ }).click();
  await luke.waitForTimeout(400);
  check('…and shows them again', (await dayCols(luke)) === 7);

  // 3. Calm grid: no availability dots or "Free", but time off and clashes stay.
  const teamText = await diary.innerText();
  check('No "Free" availability indicator', !/\bFree\b/.test(teamText));
  check('Time off still shown', /Holiday|Unavailable|Sick|Away/.test(teamText));
  check('Clash shown on the block', (await diary.getByRole('button', { name: /Clash: / }).count()) > 0);
  check('Unassigned work has its own row', /Unassigned/.test(teamText));
  check('People as rows, Luke and Ryan included', /Liam Carter/.test(teamText) && /Ryan/.test(teamText));

  // 4. Location first, project underneath.
  const s0 = await snap(luke);
  const sophie = s0.jobs.find((j) => /Kitchen refit/.test(j.title));
  // The booking itself (not the dashed 'Unassigned' plan marker for the same project).
  const block = diary.locator('button:not([data-unassigned-project])').and(diary.getByRole('button', { name: /^Kitchen refit,/ })).first();
  const lines = (await block.innerText()).split('\n').map((x) => x.trim()).filter(Boolean);
  const town = (sophie.siteAddress || sophie.address || '').split(',').map((x) => x.trim()).filter(Boolean).find((x) => lines[0] === x) || lines[0];
  check('Booking shows location first, then the project', lines[0] === town && lines.slice(1).some((l) => /Kitchen refit/.test(l)), lines.slice(0, 3).join(' / '));

  // 5. Hover shows the details.
  await block.hover();
  const tip = luke.getByRole('tooltip');
  check('Hover shows booking details', await tip.waitFor({ timeout: 5000 }).then(async () => /Kitchen refit/.test(await tip.innerText()), () => false));
  await luke.mouse.move(5, 5);

  // 5b. Week: weekends a little narrower; every row lines up with the dates.
  const wk = await diary.evaluate((sec) => {
    const heads = [...sec.querySelectorAll('div.sticky.top-0 > h2')].map((h) => { const r = h.getBoundingClientRect(); return { l: Math.round(r.left), w: r.width, label: h.title }; });
    const cells = [...sec.querySelectorAll('button[aria-label^="Book "]')].map((btn) => { const r = btn.parentElement.getBoundingClientRect(); return Math.round(r.left); });
    const lefts = new Set(heads.map((h) => h.l));
    return { heads, aligned: cells.length > 0 && cells.every((x) => [...lefts].some((l) => Math.abs(l - x) <= 1)), cells: cells.length };
  });
  const wkd = wk.heads.filter((h) => !/^(Saturday|Sunday)/.test(h.label)), wke = wk.heads.filter((h) => /^(Saturday|Sunday)/.test(h.label));
  check('Week: weekend columns narrower than weekdays', wke.length === 0 || Math.max(...wke.map((h) => h.w)) < Math.min(...wkd.map((h) => h.w)), wk.heads.map((h) => Math.round(h.w)).join('/'));
  check('Week: people rows line up with the date columns', wk.aligned, `${wk.cells} cells`);

  // 5c. Unassigned row: full details on hover; tap opens the booking.
  const ua = diary.getByRole('button', { name: /nobody assigned/ }).first();
  await ua.hover();
  check('Unassigned booking: hover shows full details', await tip.waitFor({ timeout: 5000 }).then(async () => { const t = await tip.innerText(); return /Unassigned/.test(t) && t.split('\n').length >= 3; }, () => false));
  await luke.mouse.move(5, 5);
  await luke.screenshot({ path: path.join(OUT, 'diary-team-week.png') });

  // 6. Date navigation.
  const label = () => luke.getByRole('toolbar', { name: 'Calendar controls' }).locator('[aria-haspopup="dialog"]').innerText();
  const before = await label();
  await luke.getByRole('button', { name: 'Next week' }).click();
  await luke.waitForTimeout(400);
  const after = await label();
  check('Next week moves the diary', before !== after, `${before} → ${after}`);
  await luke.getByRole('toolbar', { name: 'Calendar controls' }).getByRole('button', { name: 'Today', exact: true }).click();
  await luke.waitForTimeout(400);
  check('Today returns to this week', (await label()) === before);

  // 7. Person filter.
  await luke.getByRole('combobox').first().selectOption({ label: 'Callum Price' });
  await luke.waitForTimeout(500);
  const callumOnly = await diary.innerText();
  check('Person filter narrows to one person', /Callum Price/.test(callumOnly) && !/Liam Carter/.test(callumOnly));
  await luke.getByRole('combobox').first().selectOption({ label: 'Everyone' });
  await luke.waitForTimeout(300);

  // 8. Month: no squeezing — fixed widths, sideways scroll, sticky dates and names.
  await luke.getByRole('radio', { name: 'Month' }).click();
  await luke.waitForTimeout(600);
  const m = await diary.evaluate((sec) => {
    const el = sec.querySelector('[data-calendar-scroll] > div') || sec;
    const head = el.querySelector('div.sticky.top-0');
    const cell = head?.children[1];
    const name = el.querySelector('.sticky.left-0');
    return { scroll: el.scrollWidth > el.clientWidth + 10, cellW: cell?.getBoundingClientRect().width ?? 0, headSticky: head ? getComputedStyle(head).position === 'sticky' : false, nameSticky: name ? getComputedStyle(name).position === 'sticky' : false };
  });
  check('Month scrolls sideways instead of squeezing', m.scroll, JSON.stringify(m));
  check('Month day columns keep a readable width', m.cellW >= 50, String(Math.round(m.cellW)));
  check('Month date header and name column stay fixed', m.headSticky && m.nameSticky);
  await diary.evaluate((sec) => { (sec.querySelector(':scope > div') || sec).scrollLeft = 600; });
  await luke.waitForTimeout(200);
  const nameX = await diary.locator('.sticky.left-0').first().evaluate((el) => el.getBoundingClientRect().left);
  const panelX = await diary.evaluate((el) => el.getBoundingClientRect().left);
  check('Names stay in view while scrolling sideways', Math.abs(nameX - panelX) < 4, `${nameX} vs ${panelX}`);
  await luke.screenshot({ path: path.join(OUT, 'diary-team-month.png') });

  // 8b. Optional "Fit month": the whole month on screen, no sideways scroll; scrolling stays the default.
  await luke.getByRole('button', { name: 'View settings' }).click();
  await luke.getByRole('menuitem', { name: /Fit month/ }).click();
  await luke.waitForTimeout(500);
  const fit = await diary.evaluate((sec) => {
    const el = sec.querySelector(':scope > div');
    const heads = [...el.querySelectorAll('div.sticky.top-0 > h2')];
    const last = heads.at(-1).getBoundingClientRect(), box = el.getBoundingClientRect();
    return { noScroll: el.scrollWidth <= el.clientWidth + 1, lastVisible: last.right <= box.right + 1, days: heads.length };
  });
  check('Fit month: every day visible with no sideways scroll', fit.noScroll && fit.lastVisible && fit.days >= 28, JSON.stringify(fit));
  await luke.screenshot({ path: path.join(OUT, 'diary-team-month-fit.png') });
  await luke.getByRole('button', { name: 'View settings' }).click();
  await luke.getByRole('menuitem', { name: /Scroll month/ }).click();
  await luke.waitForTimeout(400);
  check('…and back to the scrollable month', await diary.evaluate((sec) => { const el = sec.querySelector(':scope > div'); return el.scrollWidth > el.clientWidth + 10; }));
  await luke.getByRole('radio', { name: 'Week' }).click();
  await luke.waitForTimeout(300);
  await luke.getByRole('button', { name: 'View settings' }).click();
  check('Fit month is offered in Month view only', (await luke.getByRole('menuitem', { name: /Fit month|Scroll month/ }).count()) === 0);
  await luke.keyboard.press('Escape');

  // 9. Projects and Combined.
  await luke.getByRole('radio', { name: 'Projects' }).click();
  await diary.getByRole('button', { name: /^Open / }).first().waitFor({ timeout: 10000 });
  check('Projects view lists live projects', (await diary.getByRole('button', { name: /^Open / }).count()) > 0);
  await luke.screenshot({ path: path.join(OUT, 'diary-projects.png') });
  await luke.getByRole('radio', { name: 'Combined' }).click();
  const projSec = diary.getByRole('button', { name: /Project schedule/ });
  const teamSec = diary.getByRole('button', { name: /Team allocation/ });
  await teamSec.waitFor({ timeout: 10000 });
  check('Combined: projects above team', await projSec.isVisible() && await teamSec.isVisible() && (await projSec.boundingBox()).y < (await teamSec.boundingBox()).y);
  await teamSec.click();
  check('Combined: team section collapses', (await teamSec.getAttribute('aria-expanded')) === 'false' && (await diary.getByRole('button', { name: /^Book Callum Price/ }).count()) === 0);
  await teamSec.click();
  await projSec.click();
  check('Combined: project section collapses', (await projSec.getAttribute('aria-expanded')) === 'false' && (await diary.getByRole('button', { name: /^Open / }).count()) === 0);
  await projSec.click();
  await luke.screenshot({ path: path.join(OUT, 'diary-combined.png') });
  await luke.reload();
  await diary.waitFor();
  check('Chosen display is kept in the address while you work', (await luke.getByRole('radio', { name: 'Combined' }).getAttribute('aria-checked')) === 'true');
  await luke.goto(BASE + '/week');
  await diary.waitFor();
  check('Opening the Calendar again starts on Team · Week', (await luke.getByRole('radio', { name: 'Team' }).getAttribute('aria-checked')) === 'true' && (await luke.getByRole('radio', { name: 'Week' }).getAttribute('aria-checked')) === 'true');

  // 10. No separate Ask Bob bar in the Calendar header (approved simplification): Ask Bob stays in
  //     the sidebar / phone microphone, which already know which page you're on.
  check('No duplicate Ask Bob bar in the Calendar header', (await luke.getByRole('textbox', { name: 'Ask Bob about your calendar' }).count()) === 0);
  check('Ask Bob still one tap away in the sidebar', (await luke.getByRole('link', { name: /Ask Bob/ }).or(luke.getByRole('button', { name: /Ask Bob/ })).count()) > 0);

  // 11. Drag the unassigned templating visit onto Ellie → saved, Ryan sees it.
  await diary.locator('button[draggable]').first().waitFor({ timeout: 30000 });
  const tmpl = s0.bookings.find((x) => x.id === 'n93_bk_patel_templating');
  const dayLabel = new Date(`${tmpl.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  await drag(luke, diary.getByRole('button', { name: /^Kitchen renovation.*nobody assigned/ }), diary.getByRole('button', { name: `Book Ellie Ward on ${dayLabel}` }));
  let ok = false;
  for (let i = 0; i < 20 && !ok; i++) { await luke.waitForTimeout(500); ok = (await snap(luke)).bookings.find((x) => x.id === 'n93_bk_patel_templating').personIds.includes('n93_per_ellie'); }
  check('Drag onto a person assigns the work', ok);
  const ryan = await signIn(b, process.env.RYAN_EMAIL || 'office@ninety3.example', DESK);
  check('Ryan sees the reassignment', (await snap(ryan)).bookings.find((x) => x.id === 'n93_bk_patel_templating').personIds.includes('n93_per_ellie'));

  // 12. Drag Ellie's staircase snag onto Callum on a day he's busy → nothing saved until confirmed.
  const stair = s0.bookings.find((x) => x.id === 'n93_bk_smith_snag');
  const callumBusy = s0.bookings.find((x) => x.personIds.includes('n93_per_callum') && x.date >= s0.bookings.find((y) => y.id === 'n93_bk_sophie_fit').date && x.id !== 'n93_bk_smith_snag');
  const busyLabel = new Date(`${callumBusy.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  await drag(luke, diary.locator('button:not([data-unassigned-project])').and(diary.getByRole('button', { name: /^Oak staircase/ })).first(), diary.getByRole('button', { name: `Book Callum Price on ${busyLabel}` }));
  const dlg = luke.getByText('That would double-book someone');
  check('Moving onto a busy person asks first', await dlg.waitFor({ timeout: 20000 }).then(() => true, () => false));
  await luke.getByRole('button', { name: 'Leave it as it was' }).click();
  const still = (await snap(luke)).bookings.find((x) => x.id === 'n93_bk_smith_snag');
  check('…and leaving it changes nothing', still.date === stair.date && still.personIds.join() === stair.personIds.join());

  // 13. Staff: no admin actions; their own diary by default when linked to a person.
  if (process.env.E2E_DB) {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(process.env.E2E_DB);
    db.prepare("UPDATE people SET user_id = 'usr_n93_site' WHERE id = 'n93_per_callum'").run();
    db.close();
  }
  const site = await signIn(b, process.env.SITE_EMAIL || 'site@ninety3.example', DESK);
  site.on('pageerror', (e) => errors.push('staff: ' + e.message));
  await site.goto(BASE + '/week');
  await site.getByRole('region', { name: 'Calendar', exact: true }).waitFor({ timeout: 60000 });
  const addBtn = site.getByRole('button', { name: 'Add to calendar' });
  let staffItems = [];
  if (await addBtn.count()) { await addBtn.click(); staffItems = await site.getByRole('menuitem').allInnerTexts(); await site.keyboard.press('Escape'); }
  // Staff keep the diary permissions they had before (schedule.manage): the menu changes shape, not who can do what.
  check('Staff keep their diary permissions (add entry, allocate, time off)', /Add entry/.test(staffItems.join()) && /Allocate resource/.test(staffItems.join()) && /Time off/.test(staffItems.join()), staffItems.join(' | ').replace(/\n/g, ' '));
  check('Staff see no money in the Calendar', !/£/.test(await site.getByRole('region', { name: 'Calendar', exact: true }).innerText()));
  if (process.env.E2E_DB) {
    check('Staff open on their own diary', (await site.getByRole('combobox').first().inputValue()) === 'n93_per_callum');
    await site.getByRole('combobox').first().selectOption({ label: 'Everyone' });
    await site.waitForTimeout(400);
    check('…and can still choose Everyone', /person=all/.test(site.url()));
  }

  // 14. Phone.
  const phone = await signIn(b, process.env.LUKE_EMAIL || 'owner@ninety3.example', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
  await phone.goto(BASE + '/week');
  const ww = phone.getByRole('region', { name: "Who's where" });
  check("Phone: opens on Who's where (Team · Week)", await ww.waitFor({ timeout: 60000 }).then(() => true, () => false));
  check('Phone: not a squeezed desktop grid', (await phone.getByRole('region', { name: 'Calendar', exact: true }).isVisible().catch(() => false)) === false);
  check('Phone: Add to calendar is available', await phone.getByRole('button', { name: 'Add to calendar' }).isVisible());
  const wwText = await ww.innerText();
  check('Phone: no "Free" availability indicator', !/\bFree\b/.test(wwText));
  await phone.getByRole('combobox').last().selectOption({ label: 'Callum Price' });
  await phone.waitForTimeout(500);
  check('Phone: the person filter narrows to one person', /Callum/.test(await ww.innerText()) && !/Liam Carter/.test(await ww.innerText()));
  const ov = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check('Phone: no sideways scrolling', ov <= 1, String(ov));
  await phone.screenshot({ path: path.join(OUT, 'diary-phone-team.png') });
  await phone.getByRole('radio', { name: 'Projects' }).click();
  check('Phone: Projects view', await phone.getByRole('region', { name: 'Project schedule' }).waitFor({ timeout: 10000 }).then(() => true, () => false));
  await phone.screenshot({ path: path.join(OUT, 'diary-phone-projects.png') });
  await phone.getByRole('radio', { name: 'Month' }).click();
  check('Phone: Month view', await phone.getByRole('region', { name: 'Month' }).waitFor({ timeout: 10000 }).then(() => true, () => false));
  check('Phone: still no sideways scrolling', (await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1);

  check('No page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await b.close();
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
