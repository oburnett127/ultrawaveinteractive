// Release-time cross-service check. Separate processes cannot inspect each
// other's injected environment; supply the actual intended settings together.
const { validateStartupConfig, ConfigurationError } = require('./startupConfig.cjs');
const { validateFrontendConfig } = require('../../frontend/lib/productionConfig.cjs');
function validateDeploymentConfig(backendEnv, frontendEnv) {
  if (backendEnv.NODE_ENV !== 'production' || frontendEnv.NODE_ENV !== 'production') {
    throw new ConfigurationError('NODE_ENV: deployment validation requires production for both services');
  }
  const backend = validateStartupConfig(backendEnv);
  const frontend = validateFrontendConfig(frontendEnv);
  if (backend.frontendOrigin !== frontend.siteOrigin) {
    throw new ConfigurationError('FRONTEND_URL/NEXT_PUBLIC_SITE_URL: production application origins must match');
  }
  return Object.freeze({ frontendOrigin: backend.frontendOrigin, backendOrigin: frontend.backendOrigin });
}
module.exports = { validateDeploymentConfig };
