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
    const cells = page.getByTestId(testIds.map.container).getByRole('button', { name: /^Pod / });
    await expect(cells.first()).toBeVisible();
    await cells.first().click();
    await expect(page.getByTestId(testIds.drawer.container)).toBeVisible();
  });

  test('workload timeline shows the last rollout', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Overview}?sel=${encodeURIComponent('workload:Deployment/shop/payment')}`);
    await page.getByRole('tab', { name: 'Timeline' }).click();
    const drawer = page.getByTestId(testIds.drawer.container);
    await expect(drawer.getByText('Last change')).toBeVisible();
    await expect(drawer.getByText(/^Rollout payment/).first()).toBeVisible();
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

  test('gitops lists applications and links them to their source', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.GitOps}`);
    const gitops = page.getByTestId(testIds.gitops.container);
    const drawer = page.getByTestId(testIds.drawer.container);
    await expect(gitops.getByText('Sync failed')).toBeVisible();
    await gitops.getByRole('button', { name: 'kube-prometheus-stack', exact: true }).press('Enter');
    await drawer.getByRole('button', { name: /prometheus-community/ }).click();
    await expect(page).toHaveURL(/HelmRepository/);
    await expect(drawer.getByText('Used by')).toBeVisible();
  });

  test('gitops filters by tool', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.GitOps}?tool=flux`);
    const gitops = page.getByTestId(testIds.gitops.container);
    await expect(gitops.getByText('Flux sources')).toBeVisible();
    await expect(gitops.getByRole('button', { name: 'payment', exact: true })).toHaveCount(0);
    await gitops.getByRole('radio', { name: 'Argo CD' }).check({ force: true });
    await expect(gitops.getByRole('button', { name: 'payment', exact: true })).toBeVisible();
    await expect(gitops.getByText('Flux sources')).toBeHidden();
  });

  test('optimization lists containers and opens the sizing of a workload', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Optimization}?ns=catalog`);
    const optimization = page.getByTestId(testIds.optimization.container);
    const drawer = page.getByTestId(testIds.drawer.container);
    await expect(optimization.getByRole('cell', { name: /Killed, out of memory/ })).toBeVisible();
    await optimization.getByRole('button', { name: 'search', exact: true }).press('Enter');
    await expect(page).toHaveURL(/tab=sizing/);
    await expect(drawer.getByText(/^containers:/)).toBeVisible();
    await page.goBack();
    await optimization.getByRole('radio', { name: /^Oversized/ }).check({ force: true });
    await expect(optimization.getByRole('cell', { name: /Killed, out of memory/ })).toHaveCount(0);
  });

  test('costs are shown by namespace, workload and node', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Costs}`);
    const costs = page.getByTestId(testIds.costs.container);
    await expect(costs.getByRole('button', { name: 'shop', exact: true })).toBeVisible();
    await costs.getByRole('radio', { name: /^Workloads/ }).check({ force: true });
    await costs.getByRole('button', { name: 'payment', exact: true }).click();
    await expect(page.getByTestId(testIds.drawer.container).getByText('Estimated cost')).toBeVisible();
  });

  test('explorer shows one kind of workload with its own columns', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Explorer}?kind=CronJob`);
    const explorer = page.getByTestId(testIds.explorer.container);
    await expect(explorer.getByRole('columnheader', { name: 'Schedule' })).toBeVisible();
    await expect(explorer.getByText('Last run failed')).toBeVisible();
    await explorer.getByRole('radio', { name: /^DaemonSets/ }).check({ force: true });
    await expect(explorer.getByRole('columnheader', { name: 'Nodes ready' })).toBeVisible();
    await expect(explorer.getByRole('button', { name: 'payment', exact: true })).toHaveCount(0);
  });

  test('map cells work with the keyboard', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Map}`);
    const group = page
      .getByTestId(testIds.map.container)
      .getByRole('group', { name: /^Pods on / })
      .first();
    const cells = group.getByRole('button');
    await cells.first().focus();
    await page.keyboard.press('ArrowRight');
    await expect(cells.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(testIds.drawer.container)).toBeVisible();
  });

  test('topology boxes and pods work with the keyboard', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Topology}?ns=shop`);
    const topology = page.getByTestId(testIds.topology.container);
    await topology.getByRole('button', { name: 'payment', exact: true }).last().press('Enter');
    await expect(page).toHaveURL(/sel=workload/);
    await page.goBack();
    await topology.getByRole('group', { name: 'Pods of payment' }).getByRole('button').first().press('Enter');
    await expect(page).toHaveURL(/sel=pod/);
  });

  test('tables sort and open rows with the keyboard', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Explorer}`);
    const explorer = page.getByTestId(testIds.explorer.container);
    await explorer.getByRole('button', { name: 'Name', exact: true }).press('Enter');
    await expect(explorer.getByRole('columnheader', { name: 'Name', exact: true })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );
    await explorer.getByRole('button', { name: 'payment', exact: true }).press('Enter');
    await expect(page.getByTestId(testIds.drawer.container)).toBeVisible();
  });

  test('Back returns to the previous object, then closes the drawer', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Explorer}?list=pods`);
    const drawer = page.getByTestId(testIds.drawer.container);
    await page.getByRole('button', { name: 'prometheus-0', exact: true }).click();
    await drawer.getByRole('button', { name: /^StatefulSet prometheus/ }).click();
    await expect(page).toHaveURL(/sel=workload/);
    await page.goBack();
    await expect(page).toHaveURL(/sel=pod/);
    await expect(drawer).toBeVisible();
    await page.goBack();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/list=pods/);
  });

  test('a link opens the same view', async ({ gotoPage, page }) => {
    const sel = encodeURIComponent('workload:Deployment/shop/payment');
    await gotoPage(`/${ROUTES.Map}?group=namespace&color=memory&sel=${sel}&tab=timeline&range=24h`);
    await expect(page.getByRole('tab', { name: 'Timeline' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId(testIds.drawer.container).getByRole('radio', { name: '24h' })).toBeChecked();
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('radio', { name: 'Namespace' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Memory' })).toBeChecked();
  });

  test('refresh button has a name', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Overview}`);
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible();
  });

  for (const width of [375, 768]) {
    test(`pages fit in ${width}px`, async ({ gotoPage, page }) => {
      await page.setViewportSize({ width, height: 900 });
      for (const [route, testId] of [
        [ROUTES.Overview, testIds.overview.container],
        [ROUTES.Map, testIds.map.container],
        [ROUTES.Topology, testIds.topology.container],
        [ROUTES.GitOps, testIds.gitops.container],
        [ROUTES.Explorer, testIds.explorer.container],
        [ROUTES.Optimization, testIds.optimization.container],
        [ROUTES.Costs, testIds.costs.container],
      ]) {
        await gotoPage(`/${route}`);
        await expect(page.getByTestId(testId)).toBeVisible();
        await expect(page.getByTestId(testId).getByRole('button').first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(width);
      }
    });
  }

  test('typing in the filter updates the URL and Back keeps them in sync', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Explorer}`);
    const explorer = page.getByTestId(testIds.explorer.container);
    const search = explorer.getByRole('textbox', { name: 'Search' });
    await search.pressSequentially('payment');
    await expect(page).toHaveURL(/q=payment/);
    await expect(search).toHaveValue('payment');
    await explorer.getByRole('button', { name: 'payment', exact: true }).click();
    await page.goBack();
    await expect(page).toHaveURL(/q=payment/);
    await expect(search).toHaveValue('payment');
  });

  test('restarts are not a color option for nodes', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Map}?color=restarts`);
    await expect(page.getByRole('radio', { name: 'Restarts' })).toBeChecked();
    await gotoPage(`/${ROUTES.Map}?color=restarts&show=nodes`);
    await expect(page.getByRole('radio', { name: 'Status' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Restarts' })).toHaveCount(0);
  });
});
