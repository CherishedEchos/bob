/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run outside the app */
/**
 * Screenshots for the quick-start guide "Meet Bob. Let's get to work.", taken
 * from a running copy of Bob with the fictional Ridgeway demo business (nothing
 * real, nothing sent). Run against the current build so they match production:
 *
 *   BASE=http://localhost:3000 node docs/quickstart/capture.cjs
 *
 * Writes docs/quickstart/images/*.jpg
 */
const { chromium, devices } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = path.join(__dirname, 'images');
fs.mkdirSync(OUT, { recursive: true });
const DESK = { viewport: { width: 1360, height: 860 }, deviceScaleFactor: 2 };
const PHONE = { ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };

/** The guide shows Bob as a customer sees it: hide demo-only labels and the simulated accounting line. */
async function clean(p) {
  await p.evaluate(() => {
    for (const el of document.querySelectorAll('div[role="note"], span, p, a')) {
      const t = el.textContent || '';
      if (/Demo workspace|Demo · sample data|sample data|simulated|sample records/i.test(t) && t.length < 220) el.style.visibility = 'hidden';
    }
    for (const el of document.querySelectorAll('body *')) if ((el.textContent || '').trim() === 'Demo' && el.getBoundingClientRect().width < 120) el.style.visibility = 'hidden';
    for (const el of document.querySelectorAll('div[role="note"]')) if (/Demo workspace/.test(el.textContent || '')) el.style.display = 'none';
  });
}
async function save(p, name, clip) {
  await clean(p);
  const png = path.join(OUT, `${name}.png`);
  await p.screenshot({ path: png, clip });
  execFileSync('python3', ['-c', `from PIL import Image; im=Image.open(${JSON.stringify(png)}).convert('RGB'); im.save(${JSON.stringify(png.replace(/\.png$/, '.jpg'))}, quality=82, optimize=True)`]);
  fs.unlinkSync(png);
  console.log('saved', name);
}
async function settle(p) {
  await p.waitForLoadState('networkidle').catch(() => {});
  await p.getByText('Opening your workspace').waitFor({ state: 'hidden', timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(900);
}
async function session(b, opts, email = 'alex@ridgeway.example') {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => {
    try { localStorage.setItem('bob.onboarding.done', '1'); localStorage.setItem('bob.tips.off', '1'); } catch { /* private mode */ }
  });
  const p = await ctx.newPage();
  await p.goto(BASE + '/login');
  const s = await p.evaluate(async (email) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'bob-demo' }) })).status, email);
  if (s !== 200) throw new Error(`sign-in failed: ${s}`);
  return p;
}
const go = async (p, url) => { await p.goto(BASE + url).catch(() => p.goto(BASE + url)); await settle(p); };

(async () => {
  const b = await chromium.launch();

  // Sign-in on a phone (signed out)
  { const p = await (await b.newContext(PHONE)).newPage(); await p.goto(BASE + '/login'); await settle(p); await save(p, 'signin-phone'); }

  const m = await session(b, PHONE);
  await go(m, '/home'); await save(m, 'home-phone');

  // Ask Bob on a phone, with a real answer
  await go(m, '/assistant');
  await m.getByRole('button', { name: /^Type$/ }).first().click().catch(() => {});
  const box = m.getByRole('textbox', { name: 'Message Bob' }).first();
  await box.fill("What needs my attention today?");
  await box.press('Enter');
  await m.waitForTimeout(4000); await settle(m);
  // Show the question and the start of Bob's answer.
  await m.getByText("What needs my attention today?").last().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await m.waitForTimeout(500);
  await save(m, 'askbob-phone');

  await go(m, '/team');
  await m.getByRole('button', { name: /Invite someone/ }).first().click();
  await m.getByRole('dialog').first().waitFor();
  await m.waitForTimeout(600);
  await save(m, 'invite-phone');
  await go(m, '/tasks'); await save(m, 'tasks-phone');
  await go(m, '/pricing'); await save(m, 'pricing-phone');

  const d = await session(b, DESK);
  await go(d, '/week'); await save(d, 'diary-desk', { x: 244, y: 0, width: 1116, height: 860 });
  await go(d, '/jobs'); 
  const s0 = await d.evaluate(async () => (await fetch('/api/data')).json());
  const job = s0.jobs.find((j) => j.status === 'in_progress') ?? s0.jobs[0];
  await go(d, `/jobs/${job.id}`); await save(d, 'job-desk', { x: 244, y: 0, width: 1116, height: 860 });
  await go(d, '/invoices'); await save(d, 'money-desk', { x: 244, y: 0, width: 1116, height: 860 });
  await go(d, '/materials'); await save(d, 'materials-desk', { x: 244, y: 0, width: 1116, height: 860 });
  const gr = 'rdg_job_gardenroom_lingfield';
  await go(d, `/jobs/${gr}/handover?step=5`); await save(d, 'handover-desk', { x: 425, y: 112, width: 700, height: 410 });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
