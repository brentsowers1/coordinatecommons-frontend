const ENV = {
  VISIT_RECORD_API_BASE_URL: 'https://visits.test/prod',
  COUNTY_BOUNDARIES_API_URL: 'https://counties.test/boundaries',
  GOOGLE_MAPS_API_KEY: 'maps-key',
  COGNITO_USER_POOL_ID: 'pool-id',
  COGNITO_CLIENT_ID: 'client-id',
  COGNITO_REGION: 'eu-west-1',
};

function loadConfig(env) {
  const savedEnv = process.env;
  process.env = { ...savedEnv, ...env };
  try {
    let loaded;
    jest.isolateModules(() => {
      loaded = require('./config').config;
    });
    return loaded;
  } finally {
    process.env = savedEnv;
  }
}

describe('config', () => {
  it('reads its values from the environment', () => {
    expect(loadConfig(ENV)).toEqual({
      visitRecordApiBaseUrl: ENV.VISIT_RECORD_API_BASE_URL,
      countyBoundariesApiUrl: ENV.COUNTY_BOUNDARIES_API_URL,
      googleMaps: { apiKey: ENV.GOOGLE_MAPS_API_KEY },
      cognito: { userPoolId: 'pool-id', clientId: 'client-id', region: 'eu-west-1' },
    });
  });

  it('falls back to defaults for empty variables (as the Vite build supplies them)', () => {
    const config = loadConfig(Object.fromEntries(Object.keys(ENV).map((name) => [name, ''])));

    expect(config.visitRecordApiBaseUrl).toBe('https://api.example.com/prod');
    expect(config.cognito).toEqual({ userPoolId: '', clientId: '', region: 'us-east-1' });
  });
});
