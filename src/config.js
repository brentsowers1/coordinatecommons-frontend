// Environment-specific settings, read from environment variables at build
// time (vite.config.mjs substitutes them) with local-development fallbacks.
// None of these are secrets: the Google Maps API key and Cognito app client
// ID are always visible to the browser.

export const config = {
  visitRecordApiBaseUrl:
    process.env.VISIT_RECORD_API_BASE_URL || 'https://api.example.com/prod',
  // The backend stack's PlaceBoundariesEndpoint output. Requests append
  // `/<placeCategory>`.
  placeBoundariesApiUrl:
    process.env.PLACE_BOUNDARIES_API_URL ||
    'https://re6wjp0g60.execute-api.us-east-1.amazonaws.com/backend/place-boundaries',
  googleMaps: {
    apiKey: process.env.GOOGLE_MAPS_API_KEY || '',
  },
  cognito: {
    userPoolId: process.env.COGNITO_USER_POOL_ID || '',
    clientId: process.env.COGNITO_CLIENT_ID || '',
    region: process.env.COGNITO_REGION || 'us-east-1',
  },
};
