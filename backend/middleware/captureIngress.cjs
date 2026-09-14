const express = require('express');
// Capture IP policies do not need a parsed body. Count even malformed JSON, and
// keep parser diagnostics (which can include submitted text) out of responses/logs.
function makeCaptureIngress(limiterFor) {
  const parse = express.json();
  const limiters = new Map();
  return (req,res,next) => {
    const match = /^\/api\/(salesbot(?:\/init)?|contact|leads)(?:\/|$)/i.exec(req.path);
    if (!match) return next();
    const name = match[1].toLowerCase() === 'salesbot/init' ? 'salesbotInit' : match[1].toLowerCase();
    res.setHeader('Cache-Control','private, no-store');
    if (!limiters.has(name)) limiters.set(name,limiterFor(name));
    return limiters.get(name)(req,res,()=>parse(req,res,error=>{
      if (error) return res.status(error.status===413 ? 413 : 400).json({ok:false,error:'Invalid request body.'});
      return next();
    }));
  };
}
module.exports = {makeCaptureIngress};
