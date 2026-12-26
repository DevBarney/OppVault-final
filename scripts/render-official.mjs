// OVBot page reader. Runs in GitHub Actions (see .github/workflows/render-official.yml).
// For each official apply page the site asks for: respect the host's robots.txt, open it in a real browser so script-built pages
// show their text, and take the visible text. If the page gives almost no text (the words are in pictures), take a screenshot and
// read it with OCR (tesseract). Then send the text back to the site. Nothing here is published as it is: it is only what we read
// when we write our own description.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SITE = (process.env.SITE_URL || 'https://www.oppvault.app').replace(/\/+$/, '');
const SECRET = process.env.CRON_SECRET;
const UA = 'Mozilla/5.0 (compatible; OVBot/1.0; +https://www.oppvault.app; hello@oppvault.app)';
if (!SECRET) {
  console.error('CRON_SECRET is not set.');
  process.exit(1);
}
const auth = { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' };

// Does a robots path rule match this path? Supports * (anything) and a trailing $ (end of path).
function ruleMatches(rule, path) {
  const end = rule.endsWith('$');
  const body = end ? rule.slice(0, -1) : rule;
  const re = new RegExp('^' + body.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (end ? '$' : ''));
  return re.test(path);
}

// Rules for OVBot if the file names it, otherwise the rules for everyone. The longest matching rule wins, and Allow beats Disallow on a tie.
export function robotsAllows(txt, path) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim();
    const m = l.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase();
    const v = m[2].trim();
    if (k === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(v.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (cur && (k === 'allow' || k === 'disallow')) cur.rules.push({ allow: k === 'allow', rule: v });
  }
  const mine = groups.filter((g) => g.agents.some((a) => a.includes('ovbot')));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  let best = null;
  for (const g of use) {
    for (const r of g.rules) {
      if (!r.rule) continue; // an empty Disallow allows everything
      if (!ruleMatches(r.rule, path)) continue;
      if (!best || r.rule.length > best.rule.length || (r.rule.length === best.rule.length && r.allow)) best = r;
    }
  }
  return !best || best.allow;
}

async function allowedByRobots(url) {
  try {
    const u = new URL(url);
    const res = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return true; // no robots file means no rules
    return robotsAllows(await res.text(), u.pathname + u.search);
  } catch {
    return true;
  }
}

function ocr(png) {
  const dir = mkdtempSync(join(tmpdir(), 'ovbot-'));
  const file = join(dir, 'page.png');
  writeFileSync(file, png);
  return execFileSync('tesseract', [file, 'stdout', '-l', 'eng'], { encoding: 'utf8', timeout: 90000, maxBuffer: 20 * 1024 * 1024 });
}

const tidy = (t) => t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

// First try: an ordinary download, like OVBot does everywhere else. Fast and light.
async function plainRead(url) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/html|text/i.test(type)) return '';
    const html = (await res.text()).slice(0, 1_500_000);
    return tidy(
      html
        .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<\/(p|div|li|h\d|tr|br)>|<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&#?\w+;/g, ' ')
    );
  } catch {
    return '';
  }
}

async function readPage(browser, url) {
  if (!(await allowedByRobots(url))) return { status: 'blocked', text: null, method: null };
  const plain = await plainRead(url);
  if (plain.length >= 600) return { status: 'ok', text: plain, method: 'page' };
  // The ordinary read got too little (the page builds its text with scripts, or blocks plain downloads): use the browser.
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  try {
    const res = await page.goto(url, { timeout: 25000, waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    if (!res || res.status() >= 400) return { status: 'failed', text: null, method: null };
    let text = tidy(await page.evaluate(() => document.body.innerText));
    if (text.length >= 600) return { status: 'ok', text, method: 'page' };
    // little text: the words may be in pictures, so read a screenshot
    const shot = await page.screenshot({ fullPage: true, type: 'png' });
    const ocrText = tidy(ocr(shot));
    const best = ocrText.length > text.length ? ocrText : text;
    return { status: best.length >= 300 ? 'ok' : 'thin', text: best || null, method: ocrText.length > text.length ? 'ocr' : 'page' };
  } finally {
    await ctx.close();
  }
}

const queue = await fetch(`${SITE}/api/cron/render`, { headers: auth });
if (!queue.ok) {
  console.error('Could not get the list:', queue.status);
  process.exit(1);
}
const { items } = await queue.json();
console.log(`${items.length} pages to read`);
const browser = await chromium.launch();
const tally = { ok: 0, thin: 0, blocked: 0, failed: 0 };
for (const it of items) {
  let out;
  try {
    out = await readPage(browser, it.url);
  } catch (e) {
    out = { status: 'failed', text: null, method: null };
  }
  tally[out.status]++;
  await fetch(`${SITE}/api/cron/render`, { method: 'POST', headers: auth, body: JSON.stringify({ id: it.id, ...out }) });
  await new Promise((r) => setTimeout(r, 1500)); // be gentle with each site
}
await browser.close();
console.log(JSON.stringify(tally));
