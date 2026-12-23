import { urlUtil } from '@grafana/data';

/** Builds a link that opens the given queries in Grafana Explore. */
export function exploreUrl(datasourceUid: string, exprs: string[], from = 'now-1h', to = 'now'): string {
  const panes = {
    k8s: {
      datasource: datasourceUid,
      queries: exprs.map((expr, i) => ({
        refId: String.fromCharCode(65 + i),
        expr,
        datasource: { uid: datasourceUid },
      })),
      range: { from, to },
    },
  };
  return urlUtil.renderUrl('/explore', { schemaVersion: 1, panes: JSON.stringify(panes) });
}
