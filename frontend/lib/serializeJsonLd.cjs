// JSON string escaping alone does not prevent HTML script-element termination.
function serializeJsonLd(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

module.exports = { serializeJsonLd };
