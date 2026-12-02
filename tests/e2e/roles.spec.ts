import { expect, test } from '@playwright/test';
import { login, navLabels } from './helpers';

const EXPECT: Record<string, { has: string[]; not: string[] }> = {
  aditya: {
    has: [
      'Roles and permissions',
      'Settings',
      'Office kiosk',
      'Audit log',
      'Executive dashboard',
      'Google Sheets sync',
    ],
    not: [],
  },
  meera: {
    has: ['Executive dashboard', 'Reports', 'Payroll preview', 'Audit log', 'Team overview'],
    not: ['Settings', 'Roles and permissions', 'Expense claims'],
  },
  priya: {
    has: ['Employee records', 'Attendance', 'Leave', 'Google Sheets sync', 'Audit log', 'Approvals'],
    not: ['Executive dashboard', 'Payroll preview', 'Settings'],
  },
  pooja: {
    has: ['Employee records', 'Attendance', 'Leave'],
    not: ['Approvals', 'Audit log', 'Roles and permissions'],
  },
  neha: {
    has: ['Expense claims', 'Payroll preview', 'Reports', 'Approvals'],
    not: ['Team overview', 'Executive dashboard', 'Attendance'],
  },
  rohan: {
    has: ['Team overview', 'Team attendance', 'Punch locations', 'People dashboard', 'Approvals'],
    not: ['Employee records', 'Reports'],
  },
  ananya: {
    has: ['Home', 'Punch in and out', 'My leave', 'Directory'],
    not: ['Approvals', 'Team overview', 'Employee records', 'People dashboard', 'Punch locations'],
  },
};

test.describe('menus per role', () => {
  for (const [who, exp] of Object.entries(EXPECT)) {
    test(`${who} sees only allowed items`, async ({ page }) => {
      await login(page, who);
      const labels = await navLabels(page);
      for (const l of exp.has) expect(labels).toContain(l);
      for (const l of exp.not) expect(labels).not.toContain(l);
    });
  }
});

test('a person with two roles can switch and the menu changes', async ({ page }) => {
  await login(page, 'priya');
  expect(await navLabels(page)).toContain('Employee records');
  await page.getByLabel('Viewing as').selectOption('Employee');
  await expect(page.getByText('viewing as Employee')).toBeVisible();
  expect(await navLabels(page)).not.toContain('Employee records');
  await page.getByLabel('Viewing as').selectOption('HR Admin');
  await expect(page.getByText('viewing as HR Admin')).toBeVisible();
});

test('pages and API routes refuse people without the permission', async ({ page }) => {
  await login(page, 'ananya');
  await page.goto('/hr/employees');
  await expect(page).toHaveURL('/');
  const csv = await page.request.get('/api/export/expenses');
  expect(csv.status()).toBe(403);
  const tmpl = await page.request.get('/api/import-template');
  expect(tmpl.status()).toBe(403);
});

test('anonymous and cross-site requests are refused', async ({ request }) => {
  expect((await request.get('/api/me/export')).status()).toBe(401);
  expect((await request.get('/api/cron/finalise-day')).status()).toBe(401);
  const punch = await request.post('/api/punch', {
    data: { method: 'WEB' },
    headers: { origin: 'https://evil.example' },
  });
  expect(punch.status()).toBe(403);
});

test('the shared demo password never works for real people', async ({ page }) => {
  await page.goto('/login');
  await page
    .locator('form:has-text("Sign in to demo") input[name=email]')
    .fill('shubham.thakkar@silvertouchgreen.com');
  await page.getByRole('button', { name: 'Sign in to demo' }).click();
  await expect(page.getByText('That did not work. Check the details and try again.')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('a Super Admin issues a temporary password; the new person must choose their own', async ({
  browser,
}) => {
  const admin = await browser.newPage();
  await login(admin, 'aditya');
  await admin.goto('/hr/employees');
  await admin.getByRole('link', { name: 'Shubham Thakkar' }).click();
  await expect(admin.locator('select[name=entityId]')).toHaveValue('ent_stg');
  await admin.getByRole('button', { name: 'Create temporary password' }).click();
  const pw = ((await admin.locator('[role=status] b').textContent()) ?? '').trim();
  expect(pw).toMatch(/^[a-z]+-\d{4}-[a-z]+$/);
  await admin.close();

  const page = await browser.newPage();
  await page.goto('/login');
  const form = page.locator('form', { has: page.getByLabel('Password', { exact: true }) });
  await form.getByLabel('Work email').fill('shubham.thakkar@silvertouchgreen.com');
  await form.getByLabel('Password', { exact: true }).fill(pw);
  await form.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Signing in with a temporary password leads straight to choosing a new one.
  await expect(page).toHaveURL(/\/account\/password/);
  await page.goto('/my/leave');
  await expect(page).toHaveURL(/\/account\/password/);
  await page.getByLabel('Current (or temporary) password').fill(pw);
  await page.locator('input[name=next]').fill('Green-energy-2026');
  await page.locator('input[name=again]').fill('Green-energy-2026');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page).toHaveURL('/');
  const labels = await navLabels(page);
  expect(labels).toEqual(expect.arrayContaining(['Roles and permissions', 'People dashboard']));
  await page.goto('/people');
  await expect(page.getByRole('heading', { name: 'People dashboard' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'By team', exact: true })).toBeVisible();
});
