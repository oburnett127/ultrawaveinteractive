const { RateLimiterRedis } = require("rate-limiter-flexible");

function createLimiters(redis) {
  return {

    // ---------------------------
    // Salesbot AI chat
    // ---------------------------
    salesbot: new RateLimiterRedis({
      storeClient: redis,
      keyPrefix: "rl:salesbot",
      points: 15,
      duration: 60,      // 15 requests per minute
      blockDuration: 60
    }),

    // ---------------------------
    // Contact form
    // ---------------------------
    contact: new RateLimiterRedis({
      storeClient: redis,
      keyPrefix: "rl:contact",
      points: 5,
      duration: 300,     // 5 submissions per 5 minutes
      blockDuration: 600
    }),

    // ---------------------------
    // Login attempts
    // ---------------------------
    login: new RateLimiterRedis({
      storeClient: redis,
      keyPrefix: "rl:login",
      points: 10,
      duration: 300,     // 10 attempts per 5 minutes
      blockDuration: 900
    }),

    // ---------------------------
    // OTP send
    // ---------------------------
    otpSend: new RateLimiterRedis({
      storeClient: redis,
      keyPrefix: "rl:otpSend",
      points: 5,
      duration: 300,     // 5 OTP emails per 5 minutes
      blockDuration: 600
    }),

    // ---------------------------
    // OTP verify attempts
    // ---------------------------
    otpVerify: new RateLimiterRedis({
      storeClient: redis,
      keyPrefix: "rl:otpVerify",
      points: 10,
      duration: 300,
      blockDuration: 600
    }),

    // ---------------------------
    // Payment route protection
    // ---------------------------
    payment: new RateLimiterRedis({
      storeClient: redis,
      keyPrefix: "rl:payment",
      points: 10,
      duration: 60,
      blockDuration: 120
    })

  };
}

module.exports = { createLimiters };