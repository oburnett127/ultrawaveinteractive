const logger = require("./logger.cjs");

function safeIdentifier(value) {
  return typeof value === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(value)
    ? value
    : undefined;
}

function operationalFields({ eventId, eventType, paymentId, localPaymentId, error } = {}) {
  const fields = {
    eventId: safeIdentifier(eventId),
    eventType: safeIdentifier(eventType),
    paymentId: safeIdentifier(paymentId),
    localPaymentId: safeIdentifier(localPaymentId),
  };

  if (error) {
    const names = new Set([
      "Error", "TypeError", "SyntaxError", "RangeError", "AbortError",
      "PrismaClientKnownRequestError", "PrismaClientUnknownRequestError",
      "PrismaClientValidationError", "PrismaClientInitializationError",
    ]);
    fields.errorType = names.has(error.name) ? error.name : "Error";
    if (typeof error.code === "string" && /^(P\d{4}|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)$/.test(error.code)) {
      fields.errorCode = error.code;
    }
    // Error messages, causes and full stacks may contain provider payloads or SQL
    // arguments. Keep only source locations from stack frames for diagnosis.
    if (typeof error.stack === "string") {
      fields.locations = error.stack.split("\n")
        .filter((line) => /^\s+at /.test(line))
        .map((line) => line.match(/([A-Za-z0-9_.-]+\.(?:cjs|mjs|js):\d+:\d+)\)?$/)?.[1])
        .filter(Boolean)
        .slice(0, 5);
    }
  }

  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

function logSquareWebhook(level, message, context) {
  // Serialize into the message because the current formatter drops metadata.
  logger[level](`[SquareWebhook] ${message} ${JSON.stringify(operationalFields(context))}`);
}

module.exports = { logSquareWebhook, operationalFields };
