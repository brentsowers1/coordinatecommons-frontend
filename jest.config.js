module.exports = {
  testEnvironment: 'jsdom',
  // jsdom suites are memory- and CPU-intensive. A bounded pool completes
  // this project faster than Jest's default near-all-core worker count.
  maxWorkers: 4,
  setupFilesAfterEnv: ['@testing-library/jest-dom'],
  testMatch: ['**/__tests__/**/*.[jt]s?(x)', '**/?(*.)+(spec|test).[jt]s?(x)'],
  // e2e/ holds the Playwright suite, whose *.spec.js files would otherwise
  // match testMatch.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/e2e/'],
  // make-shared-state-hook and fast-check ship untranspiled ESM, so babel-jest
  // has to transform them like the app's own source.
  transformIgnorePatterns: ['/node_modules/(?!make-shared-state-hook/|fast-check/)'],
};
