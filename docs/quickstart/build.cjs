/* eslint-disable @typescript-eslint/no-require-imports -- plain Node script run outside the app */
/**
 * Builds the quick-start guide "Meet Bob. Let's get to work." — eight A4 pages,
 * about a five-minute read, for every Bob customer (not one business).
 *
 *   node docs/quickstart/build.cjs
 *
 * Writes:
 *   docs/quickstart/Meet-Bob-quick-start.pdf
 *   docs/quickstart/meet-bob-quick-start.html   (the page the PDF is printed from)
 *   public/guide/meet-bob-quick-start.pdf       (the copy Bob opens from Help)
 *
 * Words live in this file, page by page. Screenshots: docs/quickstart/capture.cjs.
 * The full reference manual is separate (docs/manual) and stays available in Help.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const VERSION = '1.1';
const PUBLISHED = 'December 2026';
const SUPPORT_WEB = 'cresaro.co';

const DIR = __dirname;
const ROOT = path.join(DIR, '..', '..');
const b64 = (f) => fs.readFileSync(f).toString('base64');
const img = (n) => `data:image/jpeg;base64,${b64(path.join(DIR, 'images', `${n}.jpg`))}`;
const font = `data:font/woff2;base64,${b64(path.join(ROOT, 'src/app/fonts/InterVariable-latin.woff2'))}`;
const bobLight = fs.readFileSync(path.join(ROOT, 'public/brand/bob-wordmark.svg'), 'utf8');
const bobDark = fs.readFileSync(path.join(ROOT, 'public/brand/bob-wordmark-dark.svg'), 'utf8');
const bobByCresaro = fs.readFileSync(path.join(ROOT, 'public/brand/bob-wordmark-by-cresaro.svg'), 'utf8');

/* Little helpers for the page markup. */
const phone = (n, cls = '') => `<div class="phone ${cls}"><img src="${img(n)}" alt=""/></div>`;
const shot = (n, cls = '') => `<div class="shot ${cls}"><img src="${img(n)}" alt=""/></div>`;
const say = (lines, title = 'Say to Bob') => `<div class="say"><div class="say-h"><span class="mic"></span>${title}</div>${lines.map((l) => `<p>“${l}”</p>`).join('')}</div>`;
const head = (n, title, intro) => `<header class="ph"><div class="num">${n}</div><div><h2>${title}</h2><p class="intro">${intro}</p></div></header>`;
const foot = (n) => `<footer class="pf"><span class="fl">${bobDark}</span><span>Meet Bob. Let's get to work.</span><span>${n} / 8</span></footer>`;
const card = (title, body, icon = '') => `<div class="card">${icon ? `<div class="ic">${icon}</div>` : ''}<h4>${title}</h4>${body}</div>`;
const steps = (items) => `<ol class="steps">${items.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>`;

/* Simple line icons (stroke, currentColor), drawn to match Bob's icon style. */
const I = {
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  team: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2A5 5 0 0 1 21.5 19"/></svg>',
  job: '<svg viewBox="0 0 24 24"><path d="M3 18h18M5 18v-3a7 7 0 0 1 14 0v3M10 8V5h4v3"/></svg>',
  task: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="m3 7.5 9 4.5 9-4.5M12 12v9"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  shop: '<svg viewBox="0 0 24 24"><path d="M3 9h18l-1.5-5h-15zM5 9v11h14V9M9 20v-6h6v6"/></svg>',
  pound: '<svg viewBox="0 0 24 24"><path d="M16 6.5A4 4 0 0 0 9 9v3m0 0v3c0 2-1 4-3 5h12M6 12h8"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg>',
  help: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.2v.3"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
};

/* ---------------------------------- Pages ---------------------------------- */

const P1 = `<section class="page cover">
  <div class="glow"></div>
  <div class="logo">${bobLight}</div>
  <div class="cover-grid">
    <div>
      <div class="bar"></div>
      <h1>Meet Bob.<br/><span>Let's get to work.</span></h1>
      <p class="lede">You do the work. Bob does the admin.</p>
      <p class="cover-p">Bob keeps your calendar, jobs, team, customers and money in one place. You can tap, or just talk to it. This guide takes about five minutes. Keep it on your phone, or print it for the van.</p>
      <ul class="cover-list">
        <li><span>${I.mic}</span><div><b>Talk, don't type</b>Ask Bob what's on, who's free or who owes you.</div></li>
        <li><span>${I.cal}</span><div><b>One calendar for everyone</b>See who's where, and spot clashes before they happen.</div></li>
        <li><span>${I.job}</span><div><b>Every job in one place</b>From the first enquiry to the final handover.</div></li>
      </ul>
    </div>
    <div class="cover-phone">${phone('home-phone', 'big')}</div>
  </div>
  <div class="cover-meta"><span>Quick-start guide · v${VERSION} · ${PUBLISHED}</span><span class="by">${bobByCresaro}</span></div>
</section>`;

const P2 = `<section class="page">
  ${head(1, 'Getting started', 'Sign in, put Bob on your phone and bring your team in. About ten minutes, once.')}
  <div class="grid g-3-2">
    <div class="stack">
      ${card('Your first sign-in', `${steps([
        'Open the email that says <b>“… has invited you to … on Bob”</b>.',
        'Tap <b>Set up your account</b> and choose a password (at least 8 characters).',
        'That\'s it, you\'re in. The link works once, for 7 days, and only for your email.',
      ])}`, I.mail)}
      ${card('Forgotten your password?', `<p>On the sign-in page, tap <b>Forgotten your password?</b> and enter your email. We'll email you a link to choose a new one. It works once, for 60 minutes, and signs you out everywhere else.</p>`, I.lock)}
      ${card('Put Bob on your home screen', `<div class="two"><div><h5>iPhone (Safari)</h5>${steps(['Open Bob in Safari.', 'Tap <b>Share</b> <span class="k">⬆︎</span>.', 'Tap <b>Add to Home Screen</b>.'])}</div><div><h5>Android (Chrome)</h5>${steps(['Open Bob in Chrome.', 'Tap the menu <span class="k">⋮</span>.', 'Tap <b>Install app</b> or <b>Add to Home screen</b>.'])}</div></div><p class="small">Bob then opens full screen, like any other app.</p>`, I.phone)}
    </div>
    <div class="stack">
      <div class="figure">${phone('invite-phone')}<p class="cap"><b>Team → Invite someone.</b> Name, email, then what they can see.</p></div>
      ${card('Invite your team', `${steps([
        'Go to <b>Team</b> and tap <b>Invite someone</b>.',
        'Add their name and email, and choose <b>Employee</b> or <b>Subcontractor</b>.',
        'Choose <b>Staff</b> (everything day to day, but no money or settings) or <b>Admin</b> (everything).',
        'Tap <b>Send invite</b>. Bob emails them a secure link.',
      ])}<p class="small">Email not arrived? Tap <b>Resend invite</b>; the old link stops working. Tap someone in <b>Team</b> to change their access, remove it, or archive them.</p>`, I.team)}
    </div>
  </div>
  ${foot(2)}
</section>`;

const P3 = `<section class="page">
  ${head(2, 'Talk to Bob', 'The quickest way to use Bob. Ask a question or give a job, the way you would to someone in the office.')}
  <div class="grid g-2-3">
    <div class="stack">
      <div class="figure">${phone('askbob-phone', 'hero')}<p class="cap">Ask a question. Bob answers, and shows what to do next.</p></div>
    </div>
    <div class="stack">
      <div class="how">
        <div><span class="dot">${I.mic}</span><span><b>Tap the orange microphone</b> and speak. It's in the middle of the bar at the bottom of your phone.</span></div>
        <div><span class="dot">Aa</span><span><b>Prefer to type?</b> Tap <b>Type</b> and write your message instead.</span></div>
        <div><span class="dot">${I.check}</span><span><b>You're always in charge.</b> Before Bob books, changes or sends anything, it shows you exactly what it will do. Nothing happens until you tap to confirm.</span></div>
      </div>
      <div class="says">
        ${say(["What needs my attention today?", "Where is everyone working tomorrow?", "Hear today's briefing"], 'Your day')}
        ${say(["Who's free next Wednesday?", "Have I double-booked anyone this week?", "Move Amira onto the kitchen job tomorrow"], 'Your calendar')}
        ${say(["Tell me about the Khans' job", "Add an enquiry from Sarah Mills for a new staircase", "Which materials still need ordering?"], 'Your jobs')}
        ${say(["Who hasn't paid?", "Create an invoice for the Khans for £2,500", "Remind me to call Dave tomorrow at 9"], 'Money and reminders')}
      </div>
      <p class="small">Bob can read its answers out loud. Turn this on or off with the speaker button at the top of Ask Bob. Use the names of your own jobs, people and customers.</p>
    </div>
  </div>
  ${foot(3)}
</section>`;

const P4 = `<section class="page">
  ${head(3, 'Your calendar', 'Who is working where, and when. Everyone sees the same calendar, so there\'s no more ringing round.')}
  ${shot('diary-desk', 'wide')}
  <div class="grid g-4 tight">
    ${card('Add to calendar', '<p>Tap <b>Add to calendar</b>, then <b>Allocate resource</b>. Choose the project, the people and the days. Drag a booking to move it.</p>', I.cal)}
    ${card('Nothing missed', '<p>Work with nobody on it sits in the <b>Unassigned</b> row at the top. Drag it onto a person.</p>', I.team)}
    ${card('No double-booking', '<p>If someone is already booked or on holiday, Bob warns you before you save.</p>', I.check)}
    ${card('Holidays and time off', '<p>Tap <b>Add to calendar</b>, then <b>Time off</b>, to record holidays and sickness. Bob keeps a history for each person.</p>', I.clock)}
  </div>
  <div class="grid g-2 tight">
    <div class="note"><b>Team, Projects or Combined; Week or Month.</b> Switch at the top of the calendar. <b>Fit month</b> (in View settings) shows the whole month at once. On a phone, tap through the days.</div>
    <div class="note"><b>Everyone sees the same calendar.</b> Staff see the whole calendar and every job, but never prices, invoices or payments.</div>
  </div>
  ${say(["Who's free on Friday?", "Book Tom on the loft conversion next Monday and Tuesday", "Jack is on holiday from 14 to 18 December"], 'Say to Bob')}
  ${foot(4)}
</section>`;

const P5 = `<section class="page">
  ${head(4, 'Your jobs', 'Every job, from the first call to the final handover, in one place.')}
  <div class="flow">
    <div><b>Enquiry</b><span>A new customer gets in touch</span></div><i></i>
    <div><b>Jobs to price</b><span>Site visit, notes, photos, measurements</span></div><i></i>
    <div><b>Quote</b><span>Your price, ready to send</span></div><i></i>
    <div class="hl"><b>Job won</b><span>It becomes a job, in one tap</span></div><i></i>
    <div><b>Handover</b><span>A report for your customer</span></div>
  </div>
  <div class="grid g-3-2">
    <div class="stack">
      ${shot('job-desk')}
      <p class="cap">A job page: dates, address, crew, updates, photos, documents and money, all together.</p>
    </div>
    <div class="stack">
      <div class="figure">${phone('pricing-phone', 'short')}</div>
    </div>
  </div>
  <div class="grid g-3 tight">
    ${card('Enquiries', '<p>Add them yourself, ask Bob, or let your website form send them in. Bob drafts a reply for you to check.</p>', I.mail)}
    ${card('Photos and documents', '<p>Take photos on site and add drawings, certificates and quotes. Choose what your team can see.</p>', I.doc)}
    ${card('Find the site', '<p>Every job has its address, a <b>Directions</b> button and, if you use it, a what3words location.</p>', I.job)}
  </div>
  ${say(["Add an enquiry from Sarah Mills for a new staircase", "Tell me about the Khans' job", "Draft a reply to Harry Lewis"], 'Say to Bob')}
  ${foot(5)}
</section>`;

const P6 = `<section class="page">
  ${head(5, 'Staying organised', 'Tasks, orders, customers and suppliers. The little things that usually live on scraps of paper.')}
  <div class="grid g-2-3">
    <div class="figure">${phone('tasks-phone')}<p class="cap">Tasks: today, upcoming and done.</p></div>
    <div class="stack">
      ${shot('materials-desk')}
      <p class="cap">Materials: grouped by supplier, so one call orders the lot.</p>
    </div>
  </div>
  <div class="grid g-4 tight">
    ${card('Tasks', '<p>Reminders for you or the office, with a due date and a job. Tick them off when they\'re done.</p>', I.task)}
    ${card('Materials', '<p>What each job needs, from which supplier, by when. Move items from <b>To order</b> to <b>Ordered</b> to <b>Delivered</b>.</p>', I.box)}
    ${card('Customers', '<p>Home owners and companies, with contacts, addresses and every past job.</p>', I.user)}
    ${card('Merchants', '<p>Your suppliers, with phone numbers and account details in one place.</p>', I.shop)}
  </div>
  <div class="note"><b>Tip:</b> choose a merchant for each material and Bob groups your order list by supplier, with their phone number, so one call orders everything for the week.</div>
  ${say(["Remind me to order the worktop for the Khans by Friday", "Add 10 sheets of 18mm MDF to the kitchen renovation", "What tasks are overdue?"], 'Say to Bob')}
  ${foot(6)}
</section>`;

const P7 = `<section class="page">
  ${head(6, 'Money and finishing jobs', 'Know who owes you, what you owe, and finish every job properly.')}
  <div class="grid g-3-2">
    <div class="stack">${shot('money-desk')}<p class="cap">Money: owed to you, overdue and received, at a glance.</p></div>
    <div class="stack">
      ${card('Invoices and payments', '<p>Create invoices in Bob and record payments as they come in. Bob shows what\'s overdue and which deposits haven\'t been paid. New invoices stay as drafts. Nothing goes to a customer until you choose to send it.</p>', I.pound)}
      ${card('Bills to pay', '<p>Keep supplier bills and subcontractor invoices in one place, and mark them paid.</p>', I.doc)}
    </div>
  </div>
  <div class="grid g-2-3 mid">
    <div class="stack">${shot('handover-desk')}</div>
    <div class="stack">
      ${card('Customer handover report', '<p>At the end of a job, Bob puts together a professional report in your company\'s name: what was done, your best photos and any certificates. Bob writes the first draft, so it takes about five minutes. You check it, then send it.</p>', I.check)}
    </div>
  </div>
  <div class="status">
    <div class="ok"><h4>${I.check} Working now</h4><p>Calendar, jobs, enquiries, Jobs to price, quotes, invoices and payments, bills, tasks, materials, customers, merchants, team invitations, handover reports, your website enquiry form, and talking to Bob.</p></div>
    <div class="soon"><h4>${I.clock} Coming soon</h4><p><b>Xero and QuickBooks</b>: send invoices from your accounting software. <b>Gmail and Outlook</b>: enquiries arrive in Bob straight from your inbox. Until then, send invoices the way you do now. Settings shows these as “Coming soon”.</p></div>
  </div>
  ${say(["Who hasn't paid?", "Create an invoice for the Khans for £2,500", "Remind me to chase Sarah's deposit on Friday"], 'Say to Bob')}
  ${foot(7)}
</section>`;

const P8 = `<section class="page last">
  ${head(7, 'Your first day', 'Do these once and Bob is ready for the week ahead.')}
  <div class="grid g-2">
    <div class="checklist">
      ${[
        ['Sign in and add Bob to your home screen', 'Page 2'],
        ['Check your business details', 'Settings: your logo, contact details, VAT and payment terms'],
        ['Invite your team', 'Team → Invite someone'],
        ['Add your first job', 'Or just tell Bob about it'],
        ['Put it in the calendar', 'Add to calendar, then add your people'],
        ['Record any booked holidays', 'Calendar → Add to calendar → Time off'],
        ['Ask Bob “What needs my attention today?”', 'Make it your first question every morning'],
      ].map(([t, s]) => `<div class="ci"><span class="box"></span><div><b>${t}</b><span>${s}</span></div></div>`).join('')}
    </div>
    <div class="stack">
      ${card('Help inside Bob', '<p>Open the menu (your name, or <b>More</b> on a phone), then <b>Help</b>. You\'ll find this guide and the full user manual, which covers every screen in detail.</p>', I.help)}
      ${card('Talk to Cresaro', `<p>Cresaro builds and looks after Bob. If something isn't working, or you'd like a hand getting set up, get in touch at <b>${SUPPORT_WEB}</b>.</p><p class="small">With your permission, Cresaro can open your Bob to help. Every visit is listed in your Activity, with the reason.</p>`, I.team)}
      ${card('Keep your account safe', '<p>Never share your password. Cresaro will never ask for it. When someone leaves, remove their access in <b>Team</b>; it stops straight away.</p>', I.lock)}
    </div>
  </div>
  <div class="closing">
    <div class="cl-logo">${bobLight}</div>
    <p><b>That's it. You're ready.</b> Tap the microphone and ask Bob anything.</p>
  </div>
  ${foot(8)}
</section>`;

/* ---------------------------------- Styles ---------------------------------- */

const CSS = `
@font-face { font-family: Inter; src: url(${font}) format('woff2'); font-weight: 100 900; }
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: Inter, sans-serif; color: #1d1b19; font-size: 10.4pt; line-height: 1.45; font-feature-settings: "cv11"; background: #e9e6e0; }
b, strong { font-weight: 650; color: #151311; }
.page { width: 210mm; height: 297mm; padding: 13mm 14mm 16mm; position: relative; overflow: hidden; background: #FAF9F6; break-after: page; display: flex; flex-direction: column; gap: 4.2mm; }
.page:last-child { break-after: auto; }
@media screen { .page { margin: 0 auto 8mm; box-shadow: 0 2mm 8mm rgba(0,0,0,0.12); } }

/* Cover */
.cover { background: #141416; color: #FAF9F6; padding: 16mm 16mm 14mm; }
.cover b { color: #fff; }
.glow { position: absolute; right: -70mm; top: 20mm; width: 230mm; height: 230mm; border-radius: 50%; background: radial-gradient(circle, rgba(243,135,53,0.30), rgba(243,135,53,0) 62%); }
.logo { width: 34mm; position: relative; }
.logo svg, .by svg, .cl-logo svg, .fl svg { width: 100%; height: auto; display: block; }
.cover-grid { position: relative; display: grid; grid-template-columns: 1fr 74mm; gap: 8mm; align-items: center; flex: 1; }
.bar { width: 16mm; height: 2mm; background: #F38735; border-radius: 2mm; margin-bottom: 7mm; }
h1 { font-size: 35pt; line-height: 1.02; letter-spacing: -0.035em; margin: 0 0 6mm; font-weight: 760; }
h1 span { color: #F38735; }
.lede { font-size: 15pt; font-weight: 600; margin: 0 0 4mm; color: #fff; }
.cover-p { font-size: 11.5pt; color: rgba(250,249,246,0.72); margin: 0 0 8mm; max-width: 100mm; line-height: 1.55; }
.cover-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 4mm; }
.cover-list li { display: flex; gap: 3.5mm; align-items: flex-start; font-size: 10.5pt; color: rgba(250,249,246,0.72); }
.cover-list li b { display: block; font-size: 11pt; margin-bottom: 0.4mm; }
.cover-list span { flex: none; width: 9mm; height: 9mm; border-radius: 2.6mm; background: rgba(243,135,53,0.16); display: grid; place-items: center; color: #F38735; }
.cover-list svg { width: 5mm; height: 5mm; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.cover-phone { display: flex; justify-content: center; }
.cover-meta { position: relative; display: flex; justify-content: space-between; align-items: flex-end; font-size: 9pt; color: rgba(250,249,246,0.5); }
.by { width: 30mm; }

/* Page header and footer */
.ph { display: flex; gap: 4.5mm; align-items: center; padding-bottom: 3.5mm; border-bottom: 1.6pt solid #F38735; }
.num { flex: none; width: 12mm; height: 12mm; border-radius: 3.4mm; background: #141416; color: #F38735; font-weight: 750; font-size: 16pt; display: grid; place-items: center; }
.ph h2 { font-size: 22pt; line-height: 1.05; letter-spacing: -0.025em; margin: 0 0 1mm; font-weight: 740; }
.intro { margin: 0; font-size: 11pt; color: #5b544d; }
.pf { position: absolute; left: 14mm; right: 14mm; bottom: 7mm; display: flex; justify-content: space-between; align-items: center; font-size: 8pt; color: #8a8178; }
.fl { width: 11mm; }

/* Layout */
.grid { display: grid; gap: 4.2mm; }
.g-2 { grid-template-columns: 1fr 1fr; } .g-3 { grid-template-columns: repeat(3, 1fr); } .g-4 { grid-template-columns: repeat(4, 1fr); }
.g-3-2 { grid-template-columns: 1.45fr 1fr; } .g-2-3 { grid-template-columns: 1fr 1.6fr; }
.mid { align-items: center; }
.tight { gap: 3.2mm; }
.stack { display: flex; flex-direction: column; gap: 3.6mm; min-width: 0; }
.figure { display: flex; flex-direction: column; align-items: center; gap: 2mm; }

/* Cards */
.card { background: #fff; border: 0.5pt solid #e4ddd2; border-radius: 3.2mm; padding: 3.6mm 4mm; position: relative; }
.card h4 { margin: 0 0 1.4mm; font-size: 11pt; letter-spacing: -0.01em; }
.card h5 { margin: 0 0 1mm; font-size: 9.5pt; color: #5b544d; }
.card p { margin: 0 0 1.4mm; } .card p:last-child { margin-bottom: 0; }
.card .ic { width: 7.4mm; height: 7.4mm; border-radius: 2.2mm; background: #fdeedf; color: #d9661c; display: grid; place-items: center; margin-bottom: 2mm; }
.card .ic svg, .how .dot svg, .status svg { width: 4.4mm; height: 4.4mm; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.g-4 .card { font-size: 9.6pt; } .g-3 .card { font-size: 9.8pt; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
.small { font-size: 9pt; color: #6f675e; margin: 1.4mm 0 0; }
.k { display: inline-block; min-width: 4.6mm; padding: 0 1mm; border: 0.5pt solid #d8d0c4; border-radius: 1.2mm; text-align: center; font-size: 8.5pt; background: #faf7f2; }
ol.steps { list-style: none; counter-reset: s; padding: 0; margin: 0; }
ol.steps li { counter-increment: s; display: flex; gap: 2.4mm; margin: 0 0 1.3mm; }
ol.steps li::before { content: counter(s); flex: none; width: 4.8mm; height: 4.8mm; border-radius: 50%; background: #F38735; color: #fff; font-weight: 700; font-size: 7.8pt; display: grid; place-items: center; margin-top: 0.3mm; }
.cap { margin: 0; font-size: 8.8pt; color: #6f675e; text-align: center; }
.cap b { color: #3a352f; }
.note { background: #f3efe8; border-radius: 3mm; padding: 3mm 4mm; font-size: 9.8pt; }

/* Screenshots */
.phone { width: 52mm; border-radius: 6.4mm; border: 1.6mm solid #141416; overflow: hidden; background: #141416; box-shadow: 0 2mm 6mm rgba(0,0,0,0.18); }
.phone img { display: block; width: 100%; height: auto; }
.phone.big { width: 66mm; border-width: 2mm; border-radius: 8mm; box-shadow: 0 4mm 14mm rgba(0,0,0,0.5); }
.phone.hero { width: 64mm; }
.phone.short { max-height: 92mm; }
.phone.short img { height: 100%; object-fit: cover; object-position: top; }
.shot { border-radius: 2.6mm; overflow: hidden; border: 0.5pt solid #ddd6cb; box-shadow: 0 1mm 3.5mm rgba(0,0,0,0.08); background: #fff; }
.shot img { display: block; width: 100%; height: auto; }
.shot.wide { max-height: 112mm; } .shot.wide img { height: 112mm; object-fit: cover; object-position: top left; }

/* Ask Bob */
.how { display: grid; gap: 2.6mm; }
.how > div { display: flex; gap: 3mm; align-items: flex-start; background: #fff; border: 0.5pt solid #e4ddd2; border-radius: 3mm; padding: 2.8mm 3.4mm; font-size: 10pt; }
.how .dot { flex: none; width: 7mm; height: 7mm; border-radius: 50%; background: #F38735; color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 8.5pt; }
.says { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; }
.say { background: #141416; color: #FAF9F6; border-radius: 3.2mm; padding: 3.2mm 4mm; }
.say-h { display: flex; align-items: center; gap: 2mm; font-size: 7.8pt; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #F38735; margin-bottom: 1.6mm; }
.mic { width: 2.2mm; height: 2.2mm; border-radius: 50%; background: #F38735; box-shadow: 0 0 0 1.2mm rgba(243,135,53,0.25); }
.say p { margin: 0 0 1.2mm; font-size: 10.2pt; line-height: 1.35; }
.say p:last-child { margin: 0; }
.page > .say { display: grid; grid-template-columns: auto 1fr 1fr 1fr; gap: 4mm; align-items: center; }
.page > .say .say-h { margin: 0; }

/* Job flow */
.flow { display: flex; align-items: stretch; gap: 1.6mm; }
.flow > div { flex: 1; background: #fff; border: 0.5pt solid #e4ddd2; border-radius: 3mm; padding: 2.6mm 3mm; }
.flow > div b { display: block; font-size: 10pt; }
.flow > div span { font-size: 8.4pt; color: #6f675e; line-height: 1.3; display: block; margin-top: 0.6mm; }
.flow > div.hl { background: #141416; border-color: #141416; } .flow > div.hl b { color: #F38735; } .flow > div.hl span { color: rgba(250,249,246,0.7); }
.flow i { flex: none; width: 3mm; align-self: center; height: 0; border-top: 1.4pt solid #F38735; position: relative; }
.flow i::after { content: ''; position: absolute; right: -0.6mm; top: -1.5mm; border: 1.3mm solid transparent; border-left-color: #F38735; border-right: 0; }

/* Working now / coming soon */
.status { display: grid; grid-template-columns: 1.15fr 1fr; gap: 3.2mm; }
.status > div { border-radius: 3.2mm; padding: 3.2mm 4mm; font-size: 9.6pt; }
.status h4 { display: flex; align-items: center; gap: 1.6mm; margin: 0 0 1.2mm; font-size: 10.5pt; }
.status p { margin: 0; }
.status .ok { background: #e9f6ee; color: #1f4d33; } .status .ok h4 { color: #19703f; }
.status .soon { background: #eef1f6; color: #2b3a55; } .status .soon h4 { color: #34508a; }

/* Checklist */
.checklist { background: #fff; border: 0.5pt solid #e4ddd2; border-radius: 3.2mm; padding: 2mm 4.5mm; }
.ci { display: flex; gap: 3.6mm; align-items: flex-start; padding: 4.6mm 0; border-bottom: 0.4pt solid #ece6dc; }
.ci:last-child { border-bottom: 0; }
.ci .box { flex: none; width: 5.4mm; height: 5.4mm; border: 1.3pt solid #F38735; border-radius: 1.4mm; margin-top: 0.2mm; }
.ci b { display: block; font-size: 10.8pt; } .ci span { font-size: 9.2pt; color: #6f675e; }
.closing { margin-top: auto; background: #141416; color: #FAF9F6; border-radius: 4mm; padding: 6mm 7mm; display: flex; align-items: center; gap: 7mm; }
.closing b { color: #F38735; }
.closing p { margin: 0; font-size: 13pt; }
.cl-logo { width: 22mm; flex: none; }
.last { padding-bottom: 18mm; }
`;

const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Meet Bob. Let's get to work.</title><style>${CSS}</style></head><body>${[P1, P2, P3, P4, P5, P6, P7, P8].join('\n')}</body></html>`;

(async () => {
  const OUT_HTML = path.join(DIR, 'meet-bob-quick-start.html');
  const OUT_PDF = path.join(DIR, 'Meet-Bob-quick-start.pdf');
  const PUBLIC_PDF = path.join(ROOT, 'public', 'guide', 'meet-bob-quick-start.pdf');
  fs.writeFileSync(OUT_HTML, html);
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent(html, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  // Fail loudly if any page's content runs past its bottom edge.
  const over = await p.evaluate(() => [...document.querySelectorAll('.page')].map((pg, i) => {
    const limit = pg.getBoundingClientRect().bottom - (pg.classList.contains('cover') ? 0 : 14 * 3.78);
    const worst = Math.max(...[...pg.children].filter((c) => !c.matches('footer, .glow')).map((c) => c.getBoundingClientRect().bottom));
    return worst > limit + 1 ? `page ${i + 1} overflows by ${Math.round((worst - limit) / 3.78)}mm` : null;
  }).filter(Boolean));
  if (over.length) console.warn('LAYOUT:', over.join('; '));
  await p.pdf({ path: OUT_PDF, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await b.close();
  fs.copyFileSync(OUT_PDF, PUBLIC_PDF);
  console.log('Built', path.relative(ROOT, OUT_PDF), `(${Math.round(fs.statSync(OUT_PDF).size / 1024)} KB) → public/guide/meet-bob-quick-start.pdf`);
})().catch((e) => { console.error(e); process.exit(1); });
