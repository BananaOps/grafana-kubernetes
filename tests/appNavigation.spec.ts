import { test, expect } from './fixtures';
import { ROUTES } from '../src/constants';
import { testIds } from '../src/components/testIds';

// The provisioned app runs in demo mode (see provisioning/plugins/apps.yaml).
test.describe('Kubernetes Explorer pages', () => {
  test('overview shows the cluster summary', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Overview}`);
    await expect(page.getByTestId(testIds.overview.container)).toBeVisible();
    await expect(page.getByText('Needs attention')).toBeVisible();
  });

  test('cluster map renders pod cells and opens the drawer', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Map}`);
    const cells = page.getByTestId(testIds.map.container).getByRole('listitem');
    await expect(cells.first()).toBeVisible();
    await cells.first().click();
    await expect(page.getByTestId(testIds.drawer.container)).toBeVisible();
  });

  test('topology shows namespaces lanes', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Topology}?ns=shop`);
    await expect(page.getByTestId(testIds.topology.container).getByText('Workloads & pods')).toBeVisible();
  });

  test('explorer lists pods', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Explorer}`);
    await page.getByRole('tab', { name: /Pods/ }).click();
    await expect(page.getByText('CrashLoopBackOff').first()).toBeVisible();
  });
});
