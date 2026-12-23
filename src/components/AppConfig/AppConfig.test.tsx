import React from 'react';
import { render, screen } from '@testing-library/react';
import { PluginType } from '@grafana/data';
import AppConfig, { AppConfigProps } from './AppConfig';
import { testIds } from 'components/testIds';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  DataSourcePicker: () => <div>datasource picker</div>,
}));

describe('Components/AppConfig', () => {
  test('renders the datasource and query settings', () => {
    const props = {
      plugin: { meta: { id: 'sample-app', name: 'Sample App', type: PluginType.app, enabled: true, jsonData: {} } },
      query: {},
    } as unknown as AppConfigProps;

    render(<AppConfig {...props} />);

    expect(screen.getByRole('group', { name: /data sources/i })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /labels and queries/i })).toBeInTheDocument();
    expect(screen.getByTestId(testIds.appConfig.demoMode)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /cluster label/i })).toHaveValue('cluster');
    // Saving is impossible until a metrics datasource is selected (or demo mode is enabled).
    expect(screen.getByRole('button', { name: /save settings/i })).toBeDisabled();
  });
});
