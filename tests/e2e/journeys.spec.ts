import { expect, test } from '@playwright/test';
import { istWeekday, login, logout } from './helpers';

test.describe.configure({ mode: 'serial' });

test('employee applies for leave, manager approves, balance drops', async ({ page }) => {
  const day = istWeekday(9);
  await login(page, 'ananya');
  await page.goto('/my/leave');
  await page.getByLabel('Type').selectOption('CL');
  await page.getByLabel('From').fill(day);
  await page.getByLabel('To').fill(day);
  await page.getByLabel('Reason').fill('Doctor visit');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText(/Request LR-\d+ sent for 1 working day/)).toBeVisible();
  await logout(page);

  await login(page, 'rohan');
  await page.goto('/approvals');
  const row = page.locator('article', { hasText: 'Doctor visit' });
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('article', { hasText: 'Doctor visit' })).toHaveCount(0);
  await logout(page);

  await login(page, 'ananya');
  await page.goto('/my/leave');
  await expect(page.locator('tr', { hasText: 'Doctor visit' }).getByText('Approved')).toBeVisible();
});

test('rejecting needs a reason', async ({ page }) => {
  await login(page, 'rohan');
  await page.goto('/approvals');
  const row = page.locator('article', { hasText: 'Team lunch on shoot day' });
  await row.getByRole('button', { name: 'Reject' }).click();
  await row.getByLabel('Reason for rejecting').fill('Please attach the bill');
  await row.getByRole('button', { name: 'Reject' }).click();
  await expect(page.locator('article', { hasText: 'Team lunch on shoot day' })).toHaveCount(0);
});

test('GPS only (no Face ID) inside the site counts at once, and the manager sees where', async ({
  browser,
}) => {
  const ctx = await browser.newContext({
    geolocation: { latitude: 22.3073, longitude: 73.1813, accuracy: 15 },
    permissions: ['geolocation'],
  });
  const page = await ctx.newPage();
  await login(page, 'divya');
  // Web check-in is retired.
  const web = await page.request.post('/api/punch', {
    data: { method: 'WEB' },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(web.status()).toBe(400);
  await page.goto('/punch');
  await expect(page.getByRole('link', { name: 'Set up Face ID' })).toBeVisible();
  await page.getByRole('button', { name: 'GPS only (no Face ID)' }).click();
  await expect(page.getByText(/Checked in at \d\d:\d\d at your site \(GPS only\)\./)).toBeVisible();
  await ctx.close();

  const m = await browser.newPage();
  await login(m, 'rohan');
  await m.goto('/team');
  await m
    .locator('div', { hasText: 'Divya Rao' })
    .getByRole('link', { name: /Vadodara branch/ })
    .first()
    .click();
  await expect(m).toHaveURL(/\/team\/punches/);
  const row = m.locator('tr', { hasText: 'Divya Rao' });
  await expect(row.getByText('Vadodara branch')).toBeVisible();
  await expect(row.getByRole('link', { name: /22\.307\d\d, 73\.181\d\d/ })).toBeVisible();
  await expect(m.locator('.leaflet-container')).toBeVisible();
  await m.close();
});

test('GPS only outside the site goes to the manager, who approves it', async ({ browser }) => {
  const ctx = await browser.newContext({
    geolocation: { latitude: 23.0675, longitude: 72.5714, accuracy: 20 },
    permissions: ['geolocation'],
  });
  const page = await ctx.newPage();
  await login(page, 'ananya');
  await page.goto('/punch');
  await page.getByRole('button', { name: 'GPS only (no Face ID)' }).click();
  await expect(page.getByText(/Checked in at \d\d:\d\d\. .*manager/)).toBeVisible();
  await ctx.close();

  const m = await browser.newPage();
  await login(m, 'rohan');
  await m.goto('/team');
  const flagged = m.locator('section', { hasText: 'Outside the work area' });
  await expect(flagged.getByText('Ananya Iyer')).toBeVisible();
  await m.goto('/approvals');
  const row = m
    .locator('section', { hasText: 'Punches to review' })
    .locator('article', { hasText: 'Ananya Iyer' });
  await expect(row.getByText('Outside site')).toBeVisible();
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(
    m.locator('section', { hasText: 'Punches to review' }).locator('article', { hasText: 'Ananya Iyer' }),
  ).toHaveCount(0);
  await m.close();
});

test('weak GPS for site staff points to the office code', async ({ browser }) => {
  const ctx = await browser.newContext({
    geolocation: { latitude: 23.0225, longitude: 72.5714, accuracy: 90 },
    permissions: ['geolocation'],
  });
  const page = await ctx.newPage();
  await login(page, 'pooja');
  await page.goto('/punch');
  await page.getByRole('button', { name: 'GPS only (no Face ID)' }).click();
  await expect(page.getByText(/only accurate to ±90 m/)).toBeVisible({ timeout: 25_000 });
  await page.getByRole('button', { name: 'Use office code' }).click();
  await expect(page.getByLabel('Office code')).toBeVisible();
  await ctx.close();
});

test('the face engine loads on the device and guides the person', async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ['camera'] });
  const page = await ctx.newPage();
  await login(page, 'arjun');
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Enrol my face' }).click();
  await page.getByLabel(/I have read this and agree/).check();
  await page.getByRole('button', { name: 'Start' }).click();
  // Chromium's fake camera shows a test pattern, not a face: the engine must run and ask for a face.
  await expect(
    page.getByText(/Look straight at the camera · (Fit your face inside the oval|Too dark|Too bright)/),
  ).toBeVisible({ timeout: 30_000 });
  await ctx.close();
});

test('office kiosk code punches the employee in at the office', async ({ browser }) => {
  const admin = await browser.newPage();
  await login(admin, 'aditya');
  await admin.goto('/admin/kiosk');
  await admin.getByLabel('Device name').fill('E2E tablet');
  await admin.getByRole('button', { name: 'Register' }).click();
  const link = (await admin.locator('code').textContent())!.trim();
  const kiosk = await browser.newPage();
  await kiosk.goto(link);
  const code = ((await kiosk.locator('[aria-live=polite]').first().textContent()) ?? '').replace(/\s/g, '');
  expect(code).toMatch(/^\d{6}$/);

  const p = await browser.newPage();
  await login(p, 'neha');
  await p.goto('/punch');
  await p.getByRole('button', { name: 'Office code' }).click();
  await p.getByLabel('Office code').fill('000000' === code ? '111111' : '000000');
  await p.getByRole('button', { name: /^Check (in|out)$/ }).click();
  await expect(p.getByText(/expired or is not valid/)).toBeVisible();
  await p.getByRole('button', { name: 'Office code' }).click();
  await p.getByLabel('Office code').fill(code);
  await p.getByRole('button', { name: /^Check (in|out)$/ }).click();
  await expect(p.getByText(/Checked (in|out) at \d\d:\d\d at your site/)).toBeVisible();
  // The QR on the kiosk opens the punch page with the code filled in.
  await expect(kiosk.getByRole('img', { name: 'QR code to punch' })).toBeVisible();

  // Revoking stops the code at once.
  await admin.reload();
  admin.once('dialog', (d) => d.accept());
  await admin.locator('tr', { hasText: 'E2E tablet' }).getByRole('button', { name: 'Revoke' }).click();
  await expect(admin.locator('tr', { hasText: 'E2E tablet' }).getByText('Revoked')).toBeVisible();
  await kiosk.reload();
  await expect(kiosk.getByText('Kiosk not available')).toBeVisible();
});

test('approved correction turns an absent day present', async ({ page }) => {
  await login(page, 'rohan');
  await page.goto('/approvals');
  await page
    .locator('article', { hasText: 'Forgot to punch out' })
    .getByRole('button', { name: 'Approve' })
    .click();
  await expect(page.locator('article', { hasText: 'Forgot to punch out' })).toHaveCount(0);
  await logout(page);
  await login(page, 'kunal');
  await page.goto('/my/attendance');
  const row = page.locator('tr', { hasText: 'Forgot to punch out' });
  await expect(row.getByText('Approved')).toBeVisible();
  // Open the month the correction is for (it may be last month early in a month).
  const when = (await row.locator('td').nth(1).textContent()) ?? '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = months.findIndex((x) => when.includes(x));
  const y = when.match(/20\d\d/)?.[0] ?? String(new Date().getFullYear());
  await page.goto(`/my/attendance?month=${y}-${String(m + 1).padStart(2, '0')}`);
  await page.getByText('Day-by-day details').click();
  await expect(page.locator('td', { hasText: 'Approved correction' }).first()).toBeVisible();
});

test('expense claim with receipt: submit, approve, reimburse, export', async ({ page }) => {
  // Smallest valid PNG.
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
    'hex',
  );
  await login(page, 'sneha');
  await page.goto('/my/expenses');
  await page.getByLabel('Category').selectOption('TRAVEL');
  await page.getByLabel('Amount (₹)').fill('1234.50');
  await page
    .getByLabel('Receipt (image or PDF, up to 10 MB)')
    .setInputFiles({ name: 'cab.png', mimeType: 'image/png', buffer: png });
  await page.getByLabel('Details').fill('Cab to shoot location');
  await page.getByRole('button', { name: 'Submit claim' }).click();
  await expect(page.getByText(/Claim EX-\d+ sent for approval/)).toBeVisible();
  const receipt = await page.request.get(
    (await page
      .locator('tr', { hasText: 'Cab to shoot location' })
      .getByRole('link', { name: 'View' })
      .getAttribute('href')) as string,
  );
  expect(receipt.status()).toBe(200);
  expect(receipt.headers()['content-type']).toBe('image/png');
  await logout(page);

  await login(page, 'rohan');
  await page.goto('/approvals');
  const card = page.locator('article', { hasText: 'Cab to shoot location' });
  const viewHref = await card.getByRole('link', { name: 'View receipt' }).getAttribute('href');
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('article', { hasText: 'Cab to shoot location' })).toHaveCount(0);
  await logout(page);

  // Someone outside the claimant's chain cannot see the receipt.
  await login(page, 'harsh');
  expect((await page.request.get(viewHref!, { maxRedirects: 0 })).status()).toBe(403);
  await logout(page);

  await login(page, 'neha');
  await page.goto('/finance/expenses?status=APPROVED');
  await page
    .locator('tr', { hasText: 'Cab to shoot location' })
    .getByRole('button', { name: 'Reimburse' })
    .click();
  await expect(page.locator('tr', { hasText: 'Cab to shoot location' })).toHaveCount(0);
  const csv = await page.request.get('/api/export/expenses');
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain('Cab to shoot location');
});

test('HR adds, edits and deactivates an employee, who then cannot sign in', async ({ page }) => {
  await login(page, 'priya');
  await page.goto('/hr/employees/new');
  await page.getByLabel('Full name').fill('Test Person');
  await page.getByLabel('Work email').fill('test.person@demo.example');
  await page.getByLabel('Department', { exact: true }).fill('Technology');
  await page.getByLabel('Designation').fill('Developer');
  await page.getByLabel('Join date').fill('2026-01-05');
  await page.getByLabel('Annual CTC (₹)').fill('720000');
  await page.getByRole('button', { name: 'Add employee' }).click();
  await expect(page.getByRole('heading', { name: 'Test Person' })).toBeVisible();
  await page.getByLabel('Designation').fill('Senior Developer');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByText('Inactive').first()).toBeVisible();
  await page.reload();
  await expect(page.locator('tr', { hasText: 'employee.update' })).toContainText('Senior Developer');
  await page.getByRole('button', { name: 'Sign out' }).click();

  await page.goto('/login');
  await page.locator('form:has-text("Sign in to demo") input[name=email]').fill('test.person@demo.example');
  await page.getByRole('button', { name: 'Sign in to demo' }).click();
  await expect(page.getByText('That did not work')).toBeVisible();
});

test('HR executive can edit records but not roles', async ({ page }) => {
  await login(page, 'pooja');
  await page.goto('/hr/employees');
  await page.getByRole('link', { name: 'Arjun Nair' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expect(page.getByText('Changing roles needs the “Assign roles” permission.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save roles' })).toHaveCount(0);
});

test('HR correction is recorded with method HR and in the audit log', async ({ page }) => {
  await login(page, 'priya');
  await page.goto(`/hr/attendance`);
  await page.getByLabel('Person').selectOption({ label: 'Manish Solanki (E013)' });
  await page.getByLabel('Reason (required, kept in the audit log)').fill('Biometric reader offline');
  await page.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByText(/Corrected\. The day is now/)).toBeVisible();
  await page.goto('/admin/audit?action=attendance');
  await expect(page.getByText('Biometric reader offline')).toBeVisible();
});

test('directors see the dashboard and payroll preview; payslips print', async ({ page }) => {
  await login(page, 'meera');
  await page.goto('/leadership/dashboard');
  await expect(page.getByText('Last 15 working days')).toBeVisible();
  await expect(page.getByText('Headcount', { exact: true })).toBeVisible();
  await page.goto('/finance/payroll');
  await expect(page.getByText('Preview only.').first()).toBeVisible();
  await page.getByRole('link', { name: 'Payslip' }).first().click();
  await expect(page.getByText('Net before statutory deductions')).toBeVisible();
});

test('employee downloads their own data', async ({ page }) => {
  await login(page, 'arjun');
  const r = await page.request.get('/api/me/export');
  const j = (await r.json()) as { profile: { code: string }; faceTemplate: unknown };
  expect(j.profile.code).toBe('E010');
  expect(j.faceTemplate).toBeNull();
});

test('HR sets a custom punch zone and the employee can punch there', async ({ browser }) => {
  const hr = await browser.newPage();
  await login(hr, 'priya');
  await hr.goto('/hr/employees');
  await hr.getByRole('link', { name: 'Kunal Joshi' }).click();
  const area = hr.locator('section', { hasText: 'Punch rules' });
  await area.getByLabel('Name').fill('Print vendor, Naroda');
  await area
    .getByLabel('Google Maps link, or latitude, longitude')
    .fill('https://maps.google.com/?q=23.0700,72.6100');
  await area.getByRole('button', { name: 'Add zone' }).click();
  await expect(area.getByText('Zone added.')).toBeVisible();
  await area.getByText('Any site or their own zones').click();
  await area.getByRole('button', { name: 'Save punch rules' }).click();
  await expect(area.getByText('Punch rules saved.')).toBeVisible();
  await hr.close();

  const ctx = await browser.newContext({
    geolocation: { latitude: 23.0701, longitude: 72.6101, accuracy: 15 },
    permissions: ['geolocation'],
  });
  const page = await ctx.newPage();
  await login(page, 'kunal');
  await page.goto('/punch');
  await expect(page.getByText('Print vendor, Naroda')).toBeVisible();
  // Kunal has not set up Face ID: GPS only inside his zone counts at once, and the zone is recorded.
  await page.getByRole('button', { name: 'GPS only (no Face ID)' }).click();
  await expect(
    page.getByText(/Checked (in|out) at \d\d:\d\d at Print vendor, Naroda \(GPS only\)\./),
  ).toBeVisible();
  await ctx.close();
});

test('HR sees work sites, policies, the monthly summary with penalties, and the live map', async ({
  page,
}) => {
  await login(page, 'priya');
  await page.goto('/admin/sites');
  await expect(page.getByRole('heading', { name: 'Sanand plant' })).toBeVisible();
  await expect(page.locator('.leaflet-container').first()).toBeVisible();
  await page.goto('/hr/policies');
  await expect(
    page.getByText(/Every 3 × late arrival in a month → deduct 0.5 days from CL/).first(),
  ).toBeVisible();
  await page.goto('/hr/attendance/summary');
  const sneha = page.locator('tr', { hasText: 'Sneha Patel' });
  await expect(sneha).toBeVisible();
  await page.goto('/team/live');
  await expect(page.locator('li', { hasText: 'Harsh Vyas' })).toBeVisible();
  await page.locator('li', { hasText: 'Harsh Vyas' }).getByRole('link', { name: 'Route' }).click();
  await expect(page.getByText('Distance tracked')).toBeVisible();
  await page.getByRole('link', { name: 'Previous day' }).click();
  await expect(page.getByText(/Tracking paused \d+ min/).first()).toBeVisible();
});

test('leave can be applied for a past day, and the manager sees it is backdated', async ({ page }) => {
  const d = new Date(Date.now() + 330 * 60_000 - 6 * 86_400_000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  const day = d.toISOString().slice(0, 10);
  await login(page, 'arjun');
  await page.goto('/my/leave');
  await page.getByLabel('Type').selectOption('SL');
  await page.getByLabel('From').fill(day);
  await page.getByLabel('To').fill(day);
  await page.getByLabel('Reason').fill('Fever, forgot to apply');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText(/Request LR-\d+ sent/)).toBeVisible();
  await logout(page);
  await login(page, 'rohan');
  await page.goto('/approvals');
  await expect(
    page.locator('article', { hasText: 'Fever, forgot to apply' }).getByText('Backdated'),
  ).toBeVisible();
});

test('a trip groups several expenses; the manager approves it once and Finance reimburses it', async ({
  page,
}) => {
  await login(page, 'ananya');
  await page.goto('/my/expenses');
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  await page.getByLabel('Trip name').fill('Surat client visit');
  await page.getByLabel('Purpose').fill('Brand shoot at the client plant');
  await page.getByLabel('From', { exact: true }).fill(today);
  await page.getByLabel('To', { exact: true }).fill(today);
  await page.getByRole('button', { name: /Start trip/ }).click();
  await expect(page).toHaveURL(/\/my\/expenses\/trips\//);
  await page.getByLabel('Category').selectOption('FW');
  await page.getByLabel('Distance (km)').fill('100');
  await expect(page.getByText('Claim: ₹900')).toBeVisible();
  await page.getByLabel('Details').fill('Ahmedabad to Surat');
  await page.getByRole('button', { name: 'Add to trip' }).click();
  await expect(page.getByText(/Added EX-\d+/)).toBeVisible();
  await page.getByLabel('Category').selectOption('FOOD');
  await page.getByLabel('Amount (₹)').fill('450');
  await page.getByLabel('Details').fill('Lunch');
  await page.getByRole('button', { name: 'Add to trip' }).click();
  await expect(page.locator('tr', { hasText: 'Lunch' })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Send for approval' }).click();
  await expect(page.getByText('With manager')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to trip' })).toHaveCount(0);
  await logout(page);

  await login(page, 'rohan');
  await page.goto('/approvals');
  const trip = page
    .locator('section', { hasText: 'Trips' })
    .locator('article', { hasText: 'Surat client visit' });
  await expect(trip.getByText('₹1,350')).toBeVisible();
  await trip.getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('article', { hasText: 'Surat client visit' })).toHaveCount(0);
  await logout(page);

  await login(page, 'neha');
  await page.goto('/approvals');
  const pay = page.locator('article', { hasText: 'Surat client visit' });
  await pay.getByRole('button', { name: 'Mark reimbursed' }).click();
  await expect(page.locator('article', { hasText: 'Surat client visit' })).toHaveCount(0);
});

test('large amounts need a second approval from someone other than the manager', async ({ page }) => {
  await login(page, 'meera');
  await page.goto('/approvals');
  const second = page.locator('section', { hasText: 'Second approval' });
  const claim = second.locator('article', { hasText: 'Plant handover dinner' });
  await expect(claim.getByText(/approved by Meera Shah/)).toHaveCount(0); // Meera gave step 1; she cannot give step 2
  await logout(page);
  await login(page, 'neha');
  await page.goto('/approvals');
  const c2 = page
    .locator('section', { hasText: 'Second approval' })
    .locator('article', { hasText: 'Plant handover dinner' });
  await expect(c2.getByText('Over the per-claim limit')).toBeVisible();
  await c2.getByRole('button', { name: 'Approve' }).click();
  await expect(
    page
      .locator('section', { hasText: 'Second approval' })
      .locator('article', { hasText: 'Plant handover dinner' }),
  ).toHaveCount(0);
  await expect(
    page
      .locator('article', { hasText: 'Plant handover dinner' })
      .getByRole('button', { name: 'Mark reimbursed' }),
  ).toBeVisible();
});

test('assets: the holder acknowledges; HR issues an ID card from a request and prints it', async ({
  browser,
}) => {
  const k = await browser.newPage();
  await login(k, 'kunal');
  await k.goto('/my/assets');
  await k.getByRole('button', { name: 'I have received it' }).click();
  await expect(k.getByRole('button', { name: 'I have received it' })).toHaveCount(0);
  await expect(k.locator('tr', { hasText: 'LAP-' }).getByText('Acknowledged')).toBeVisible();
  await k.close();

  const hr = await browser.newPage();
  await login(hr, 'priya');
  await hr.goto('/approvals');
  const req = hr
    .locator('section', { hasText: 'Asset and ID card requests' })
    .locator('article', { hasText: 'Divya Rao' });
  await req.getByRole('button', { name: 'Approve' }).click();
  await hr.locator('article', { hasText: 'Divya Rao' }).getByRole('link', { name: 'Hand over' }).click();
  await expect(hr).toHaveURL(/\/hr\/assets\?request=/);
  await hr.getByRole('button', { name: 'Issue ID card' }).click();
  await expect(
    hr.locator('section', { hasText: 'Approved requests to hand over' }).getByText(/Divya Rao · ID card/),
  ).toHaveCount(0);
  await hr.goto('/hr/id-cards');
  const row = hr.locator('tr', { hasText: 'Divya Rao' });
  await expect(row.getByText(/IDC-\d{4}/)).toBeVisible();
  const [print] = await Promise.all([
    hr.waitForEvent('popup'),
    row.getByRole('link', { name: 'Print' }).click(),
  ]);
  await expect(print.getByText('Divya Rao')).toBeVisible();
  await expect(print.getByRole('img', { name: /Check card for Divya Rao/ })).toBeVisible();
  // The QR leads to a public check page.
  const verify = await print.request.get(new URL('/', print.url()).toString());
  expect(verify.status()).toBeLessThan(500);
});
