// Invalid startup must exit before importing either boundary. A listener of any
// duration or importing the worker would otherwise escape a post-exit port probe.
const Module = require('node:module');
const original = Module._load;
Module._load = function(name, ...args) {
  if (['./app.cjs','http','node:http','./lib/paymentRuntime.cjs'].includes(name)) {
    console.error('STARTUP_BOUNDARY_REACHED'); process.exit(88);
  }
  return original.call(this, name, ...args);
};
