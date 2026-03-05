// NOTE: Update these when you change models.
// Prices are per 1M tokens. (Prompt = input, Completion = output)
const MODEL_PRICING_PER_1M = {
  "gpt-4o-mini": {
    input: 0.15,
    output: 0.60
  }
};

function dollarsToCents(d) {
  return Math.round(d * 100);
}

function tokensToCostCents({ model, inputTokens = 0, outputTokens = 0 }) {
  const p = MODEL_PRICING_PER_1M[model];
  if (!p) return null;

  const dollars =
    (inputTokens / 1_000_000) * p.input + (outputTokens / 1_000_000) * p.output;

  return dollarsToCents(dollars);
}

// crude but safe “reserve” estimate if you don’t know tokens yet
function estimateReserveCents({ model, maxOutputTokens = 400, promptChars = 2000 }) {
  // Very rough token estimates:
  // ~4 chars/token for English-ish text.
  const estInputTokens = Math.ceil(promptChars / 4);

  const cents = tokensToCostCents({
    model,
    inputTokens: estInputTokens,
    outputTokens: maxOutputTokens,
  });

  // If model unknown, fail closed or open (I recommend fail closed for cost).
  return cents == null ? null : Math.max(cents, 1); // minimum 1 cent reserve if known
}

module.exports = {
  tokensToCostCents,
  estimateReserveCents,
  MODEL_PRICING_PER_1M,
};