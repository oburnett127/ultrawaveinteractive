// Run from a full release checkout with both services' intended configuration.
// No dotenv, providers, sockets, or secret output.
try {
  require('../lib/deploymentConfig.cjs').validateDeploymentConfig(process.env, process.env);
  process.stdout.write('Deployment configuration consistent; live routing, ingress and provider connectivity are not tested.\n');
} catch (error) {
  console.error(`Deployment configuration rejected: ${error.message}`);
  process.exitCode = 1;
}
