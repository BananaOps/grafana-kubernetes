import { test, expect } from './fixtures';

test('configuration page shows the datasource settings', async ({ appConfigPage, page }) => {
  await expect(page.getByRole('group', { name: /data sources/i })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Cluster label' })).toHaveValue('cluster');
  await expect(page.getByRole('button', { name: /save settings/i })).toBeEnabled();
});
