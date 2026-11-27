module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/setupEnv.js'],
  // Rebuilds the TEST database schema from migrations once per `npm test`.
  globalSetup: '<rootDir>/tests/globalSetup.js',
  clearMocks: true,
  restoreMocks: true,
};
