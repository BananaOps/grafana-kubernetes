import pluginJson from './plugin.json';

export const PLUGIN_ID = pluginJson.id;
export const PLUGIN_BASE_URL = `/a/${pluginJson.id}`;

export enum ROUTES {
  Overview = 'overview',
  Map = 'map',
  Topology = 'topology',
  GitOps = 'gitops',
  Explorer = 'explorer',
  Optimization = 'optimization',
  Costs = 'costs',
}

export const NAV: Array<{ route: ROUTES; text: string; icon: string }> = [
  { route: ROUTES.Overview, text: 'Overview', icon: 'apps' },
  { route: ROUTES.Map, text: 'Cluster map', icon: 'gf-grid' },
  { route: ROUTES.Topology, text: 'Topology', icon: 'sitemap' },
  { route: ROUTES.GitOps, text: 'GitOps', icon: 'code-branch' },
  { route: ROUTES.Explorer, text: 'Explorer', icon: 'list-ul' },
  { route: ROUTES.Optimization, text: 'Optimization', icon: 'sliders-v-alt' },
  { route: ROUTES.Costs, text: 'Costs', icon: 'dollar-alt' },
];
