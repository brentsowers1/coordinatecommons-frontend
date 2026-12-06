const ENV_NAMES = [
  'VISIT_RECORD_API_BASE_URL',
  'COUNTY_BOUNDARIES_API_URL',
  'GOOGLE_MAPS_API_KEY',
  'COGNITO_USER_POOL_ID',
  'COGNITO_CLIENT_ID',
  'COGNITO_REGION',
];

// Loads a fresh copy of the config module, so each test sees the
// process.env values it set (config.js reads them once at import time).
function loadConfig() {
  let loaded;
  jest.isolateModules(() => {
    loaded = require('./config').config;
  });
  return loaded;
}

describe('config', () => {
  let originalEnv;

  beforeEach(() => {
    originalEnv = {};
    ENV_NAMES.forEach((name) => {
      originalEnv[name] = process.env[name];
      delete process.env[name];
    });
  });

  afterEach(() => {
    ENV_NAMES.forEach((name) => {
      if (originalEnv[name] === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = originalEnv[name];
      }
    });
  });

  it('falls back to the documented defaults when no environment variables are set', () => {
    expect(loadConfig()).toEqual({
      visitRecordApiBaseUrl: 'https://api.example.com/prod',
      countyBoundariesApiUrl:
        'https://re6wjp0g60.execute-api.us-east-1.amazonaws.com/backend/county-boundaries',
      googleMaps: { apiKey: '' },
      cognito: { userPoolId: '', clientId: '', region: 'us-east-1' },
    });
  });

  it('reflects each environment variable in the matching setting', () => {
    process.env.VISIT_RECORD_API_BASE_URL = 'https://visits.test/prod';
    process.env.COUNTY_BOUNDARIES_API_URL = 'https://counties.test/county-boundaries';
    process.env.GOOGLE_MAPS_API_KEY = 'maps-key';
    process.env.COGNITO_USER_POOL_ID = 'us-west-2_pool';
    process.env.COGNITO_CLIENT_ID = 'client-id';
    process.env.COGNITO_REGION = 'us-west-2';

    expect(loadConfig()).toEqual({
      visitRecordApiBaseUrl: 'https://visits.test/prod',
      countyBoundariesApiUrl: 'https://counties.test/county-boundaries',
      googleMaps: { apiKey: 'maps-key' },
      cognito: { userPoolId: 'us-west-2_pool', clientId: 'client-id', region: 'us-west-2' },
    });
  });

  it('uses the defaults for variables that are set to an empty string, as the Vite build does for unset values', () => {
    ENV_NAMES.forEach((name) => {
      process.env[name] = '';
    });

    const config = loadConfig();

    expect(config.visitRecordApiBaseUrl).toBe('https://api.example.com/prod');
    expect(config.countyBoundariesApiUrl).toBe(
      'https://re6wjp0g60.execute-api.us-east-1.amazonaws.com/backend/county-boundaries'
    );
    expect(config.googleMaps.apiKey).toBe('');
    expect(config.cognito).toEqual({ userPoolId: '', clientId: '', region: 'us-east-1' });
  });

  it('only overrides the variables that are set', () => {
    process.env.COGNITO_REGION = 'eu-west-1';

    const config = loadConfig();

    expect(config.cognito.region).toBe('eu-west-1');
    expect(config.visitRecordApiBaseUrl).toBe('https://api.example.com/prod');
    expect(config.cognito.clientId).toBe('');
  });
});
