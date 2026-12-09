import { test, expect } from '@playwright/test';
test('signed-out website explains setup and release scope', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'A place for your AI on your to-do list.' })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(
    page.getByText('Item inspection and editing tools are the next step.')
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: `test-results/landing-${test.info().project.name}.png`,
    fullPage: true
  });
});
test('dashboard creates a connection and exports client JSON', async ({ page }) => {
  await page.goto('/tests/fixtures/dashboard.html');
  await expect(page.getByRole('heading', { name: 'Meal planner', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New integration' }).click();
  await page
    .getByRole('textbox', { name: 'Integration name', exact: true })
    .fill('Garden assistant');
  await page.getByRole('button', { name: 'Create integration', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Garden assistant is ready to connect' })
  ).toBeVisible();
  await expect(page.getByLabel('Secret MCP URL')).toHaveAttribute('type', 'password');
  await page.getByRole('tab', { name: 'VS Code' }).click();
  await page.getByText('View configuration JSON').click();
  await expect(page.locator('pre')).toContainText('"servers"');
  await expect(page.locator('pre')).toContainText('Garden assistant');
  await page.screenshot({
    path: `test-results/created-${test.info().project.name}.png`,
    fullPage: true
  });
});
test('failed source authentication leaves no fake connection', async ({ page }) => {
  await page.goto('/tests/fixtures/dashboard.html?fail=1');
  await page.getByRole('button', { name: 'New integration' }).click();
  await page.getByRole('textbox', { name: 'Integration name', exact: true }).fill('Planner');
  await page.getByRole('button', { name: 'Create integration', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Anonymous Todo sign-in is not enabled');
  await expect(page.getByLabel('Secret MCP URL')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create integration', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).not.toBeVisible();
});
test('rename and disable are reflected without exposing secrets', async ({ page }) => {
  await page.goto('/tests/fixtures/dashboard.html');
  const card = page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Meal planner', exact: true }) });
  await card.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('textbox', { name: 'Integration name', exact: true }).fill('Dinner planner');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Dinner planner', exact: true })).toBeVisible();
  const renamed = page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: 'Dinner planner', exact: true }) });
  await renamed.getByRole('button', { name: 'Disable', exact: true }).click();
  await expect(renamed.locator('.status')).toHaveText('Disabled');
  await expect(page.getByLabel('Secret MCP URL')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({
    path: `test-results/dashboard-${test.info().project.name}.png`,
    fullPage: true
  });
});
