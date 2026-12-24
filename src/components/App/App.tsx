import React, { Suspense, useMemo } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppRootProps } from '@grafana/data';
import { LoadingPlaceholder } from '@grafana/ui';
import { ROUTES } from '../../constants';
import { ClusterProvider } from '../../hooks/useCluster';
import { AppSettings, resolveSettings } from '../../settings';

const Overview = React.lazy(() => import('../../pages/Overview'));
const ClusterMap = React.lazy(() => import('../../pages/ClusterMap'));
const Topology = React.lazy(() => import('../../pages/Topology'));
const GitOps = React.lazy(() => import('../../pages/GitOps'));
const Explorer = React.lazy(() => import('../../pages/Explorer'));
const Optimization = React.lazy(() => import('../../pages/Optimization'));
const Costs = React.lazy(() => import('../../pages/Costs'));

function App(props: AppRootProps<AppSettings>) {
  const settings = useMemo(() => resolveSettings(props.meta.jsonData), [props.meta.jsonData]);
  return (
    <ClusterProvider settings={settings}>
      <Suspense fallback={<LoadingPlaceholder text="Loading…" />}>
        <Routes>
          <Route path={ROUTES.Overview} element={<Overview />} />
          <Route path={ROUTES.Map} element={<ClusterMap />} />
          <Route path={ROUTES.Topology} element={<Topology />} />
          <Route path={ROUTES.GitOps} element={<GitOps />} />
          <Route path={ROUTES.Explorer} element={<Explorer />} />
          <Route path={ROUTES.Optimization} element={<Optimization />} />
          <Route path={ROUTES.Costs} element={<Costs />} />
          <Route path="*" element={<Navigate to={ROUTES.Overview} replace />} />
        </Routes>
      </Suspense>
    </ClusterProvider>
  );
}

export default App;
