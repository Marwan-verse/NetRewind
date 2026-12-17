import { chromium } from 'playwright';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qa = 'test-results';
await mkdir(qa, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true });
const context = await browser.newContext({
  viewport: { width: 1360, height: 970 },
  timezoneId: 'Europe/Dublin',
  reducedMotion: 'reduce',
});
const errors = [],
  requests = [],
  audits = {},
  metrics = {};
await context.route(/^https?:/, (route) => {
  requests.push(route.request().url());
  return route.abort();
});
const page = await context.newPage();
page.setDefaultTimeout(7500);
page.on('pageerror', (err) => errors.push(err.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 200));
});
const file = pathToFileURL(path.resolve('ui-build/NetRewind-Demo.html')).href;
const axe = await readFile(require.resolve('axe-core/axe.min.js'), 'utf8');
const button = (name) =>
  page.getByRole('button', { name: name === 'Alerts' ? /^Alerts(?: |$)/ : name, exact: true });
const click = (name) => button(name).click();
const title = (title) => page.getByRole('heading', { name: title, exact: true }).first().waitFor();
const size = (width, height) => page.setViewportSize({ width, height });
async function snap(name, check = false) {
  const tall = [
    'apps',
    'daily',
    'weekly',
    'rewind',
    'alert-replay',
    'application',
    'settings',
    'preferences',
  ].includes(name);
  if (tall) {
    const height = await page.locator('main').evaluate((el) => el.scrollHeight);
    await size(1360, Math.max(970, height));
  }
  await page.mouse.move(1, 1);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(100);
  const dims = await page.evaluate(() => [
    innerWidth,
    document.documentElement.scrollWidth,
    ...['main', '.container'].map((s) => {
      const el = document.querySelector(s);
      if (!el && document.querySelector('.loading')) return 0;
      return el.scrollWidth - el.clientWidth;
    }),
  ]);
  assert.ok(dims[0] === dims[1] && dims[2] < 3 && dims[3] < 3, name + ' overflow ' + dims);
  await page.screenshot({ path: qa + '/' + name + '.png', fullPage: true });
  if (tall) await size(1360, 970);
  if (check) {
    if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(axe);
    audits[name] = await page.evaluate(async () =>
      (
        await window.axe.run({
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
          },
        })
      ).violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary])]),
    );
    if (audits[name].length) console.log(name, JSON.stringify(audits[name]).slice(0, 620));
  }
}
try {
  await page.addInitScript(() => {
    window.timing = { lcp: 0, cls: 0 };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.timing.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => {
      window.timing.lcp = list.getEntries().at(-1)?.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  await page.goto(file);
  await title('Overview');
  await page.locator('canvas').waitFor();
  assert.equal(await page.locator('.record').count(), 5);
  await snap('overview', true);
  metrics.overview = await page.evaluate(() => window.timing);
  await size(1360, 900);
  await snap('desktop');
  await size(1360, 970);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('title')), 'Overview');
  await snap('keyboard');
  await click('Pause sample');
  await click('Resume sample');
  await click('5m');
  await snap('recent');
  await click('24h');
  const graph = page.locator('.graph canvas');
  const box = await graph.boundingBox();
  await page.mouse.click(box.x + box.width * 0.88, box.y + box.height * 0.52);
  await title('Interval activity');
  await snap('rewind', true);
  const slider = page.getByRole('slider');
  const value = Number(await slider.inputValue());
  await slider.press('ArrowLeft');
  assert.equal(+(await slider.inputValue()), value - 1);
  await click('Next interval');
  await click('Play timeline');
  await page.waitForTimeout(800);
  await click('Pause replay');
  assert.ok(+(await slider.inputValue()) > value);
  await click('Previous interval');
  await click('Go live');
  await title('Top applications');
  await click('Applications');
  await title('Traffic by application 10');
  await snap('apps', true);
  await page
    .getByRole('button', { name: /^Upload/ })
    .first()
    .click();
  await page.getByLabel('Search apps').fill('drive');
  assert.equal(await page.locator('.record').count(), 1);
  await snap('filter');
  await page.locator('.record').first().click();
  await title('OneDrive');
  await snap('application', true);
  await click('Back to applications');
  await page.getByLabel('Search apps').fill('nothing-matches');
  await snap('empty');
  await click('Alerts');
  await snap('alerts', true);
  await click('Unread (2)');
  assert.equal(await page.locator('.alertrow').count(), 2);
  await page.locator('.alertrow').first().click();
  await title('Interval activity');
  await snap('alert-replay');
  await click('Alerts');
  await click('Mark all read');
  await click('Unread (0)');
  await page.getByText('No alerts here').waitFor();
  await click('Reports');
  await title('Usage breakdown');
  await snap('daily', true);
  await click('Previous period');
  await click('Next period');
  await click('Weekly');
  await snap('weekly');
  const download = page.waitForEvent('download');
  await click('Export CSV');
  const result = await download;
  await result.saveAs(qa + '/report.csv');
  const content = await readFile(qa + '/report.csv', 'utf8');
  assert.ok(
    content.includes('OneDrive.exe') &&
      content.includes('Upload bytes') &&
      content.split('\r\n').length === 11,
  );
  await page.locator('.record').first().click();
  await button('7d').waitFor();
  await click('Back to reports');
  await click('Settings');
  await page.getByLabel('Upload threshold').fill('0');
  assert.ok(await button('Save settings').isDisabled());
  await page.getByLabel('Upload threshold').fill('750');
  await page.getByLabel('Alert window').selectOption('15');
  await page.getByRole('switch', { name: 'Windows notifications' }).click();
  await click('Save settings');
  await page.getByText('Sample settings updated for this preview').waitFor();
  await click('Alerts');
  await page.getByText(/750 MB in 15 min/).waitFor();
  await click('Settings');
  await page.waitForFunction(() => !document.querySelector('.toast'));
  await snap('settings', true);
  await click('Overview');
  await size(960, 720);
  await snap('window');
  await size(390, 844);
  await snap('narrow', true);
  await click('Applications');
  await snap('narrow-apps');
  await click('Reports');
  await snap('narrow-reports');
  await click('Settings');
  await snap('narrow-settings');
  await size(1360, 970);
  // Simulate native bridge messages with anonymous samples. No Windows traffic is captured.
  await page.addInitScript(() => {
    const listeners = [];
    const send = (m) => queueMicrotask(() => listeners.forEach((f) => f({ data: m })));
    const s = {
      type: 'status',
      mode: 'device',
      now: 1790278802,
      download: 820000,
      upload: 92000,
      lost: 0,
      paused: false,
      settings: { alerts: true, threshold: 100, minutes: 5, days: 7, notify: true, tray: true },
    };
    let started = false;
    window.connect = () => {
      started = true;
      send({ type: 'init', demo: false });
      send(s);
    };
    window.setFault = (fault) => send({ ...s, fault });
    window.chrome.webview = {
      addEventListener: (name, h) => listeners.push(h),
      removeEventListener: (name, h) => listeners.splice(listeners.indexOf(h), 1),
      postMessage: (m) => {
        if (m.type === 'ready' && started) window.connect();
        if (m.type === 'toggle') {
          s.paused = !s.paused;
          send({ ...s, download: 0, upload: 0 });
        }
        if (m.type === 'query') {
          const points = Array.from({ length: 110 }, (_, i) => ({
            time: s.now - 218 + i * 2,
            down: Math.round((0.5 + 0.45 * Math.sin(i / 9)) * (1 + Math.cos(i * 0.72) * 0.44) * 2e6),
            up: Math.round((0.17 + 0.13 * Math.cos(i / 6)) * 1e6),
            seconds: 2,
          }));
          const sum = (k) => points.reduce((n, p) => n + p[k], 0);
          send({
            type: 'data',
            data: {
              key: m.key,
              start: s.now - 298,
              end: s.now + 2,
              step: 2,
              points,
              apps: [
                { name: 'Device total', down: sum('down'), up: sum('up'), background: 0, last: s.now },
              ],
            },
          });
        }
        if (m.type === 'apps')
          send({ type: 'toast', message: 'Permission canceled. Device totals are still available.' });
        if (m.type === 'save') send({ ...s, settings: m.settings });
      },
    };
  });
  await page.reload();
  await page.getByText('Connecting to Windows…').waitFor();
  await snap('loading');
  await page.evaluate(() => window.connect());
  await title('Device traffic');
  await snap('device', true);
  await page.evaluate(() =>
    window.setFault(
      'Couldn’t save this sample. Check disk space and network adapters. Recording will retry.',
    ),
  );
  await page.getByRole('alert').waitFor();
  await snap('fault');
  await page.evaluate(() => window.setFault(null));
  await page.getByRole('alert').waitFor({ state: 'hidden' });
  await click('Enable app tracking');
  await page.getByRole('status').waitFor();
  await snap('permission');
  await click('Dismiss');
  await click('Pause recording');
  await snap('paused');
  await click('Resume recording');
  await click('Explore sample data');
  await title('Top applications');
  await click('Exit sample mode');
  await title('Device traffic');
  await click('Settings');
  await snap('preferences');
  console.log(
    'Navigation, time selection, replay, reports, filtering, alerts, preferences, demo and device states passed.',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  assert.equal(Object.values(audits).flat().length, 0, 'Review axe issues');
} finally {
  console.log('Page errors', errors, 'HTTP requests', requests);
  await writeFile(qa + '/qa.json', JSON.stringify({ errors, requests, audits, metrics }, null, 2));
  await browser.close();
}
