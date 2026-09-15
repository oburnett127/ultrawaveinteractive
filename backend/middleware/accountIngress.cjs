const express = require('express');
function makeAccountIngress(limiterFor) {
  const parse = express.json();
  const limiters = new Map();
  return (req, res, next) => {
    const match = /^\/api\/(auth\/login|register(?:\/verify)?)(?:\/|$)/i.exec(req.path);
    if (!match) return next();
    const route = match[1].toLowerCase();
    const name = route === 'register/verify' ? 'registrationVerify' : route === 'register' ? 'register' : 'login';
    res.setHeader('Cache-Control', 'private, no-store');
    if (!limiters.has(name)) limiters.set(name, limiterFor(name));
    return limiters.get(name)(req, res, () => parse(req, res, error => {
      if (error) return res.status(error.status === 413 ? 413 : 400).json({ ok: false, error: 'Invalid request body.' });
      next();
    }));
  };
}
module.exports = { makeAccountIngress };
