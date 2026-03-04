const { getClientIp } = require("../utils/getClientIp.cjs");

function rateLimit(limiter, scope, isProd) {

  if (!isProd) {
    return (req, res, next) => next();
  }

  return async (req, res, next) => {

    try {

      const ip = getClientIp(req);
      const key = `${scope}:${ip}`;

      const result = await limiter.consume(key);

      res.setHeader("RateLimit-Limit", limiter.points);
      res.setHeader("RateLimit-Remaining", result.remainingPoints);
      res.setHeader("RateLimit-Reset", Math.ceil(result.msBeforeNext / 1000));

      next();

    } catch (err) {

      if (err.msBeforeNext) {

        res.setHeader("Retry-After", Math.ceil(err.msBeforeNext / 1000));

        return res.status(429).json({
          error: "Too many requests. Please slow down."
        });

      }

      console.error("Rate limiter error:", err);

      // Fail-open if Redis errors
      next();
    }
  };
}

module.exports = { rateLimit };