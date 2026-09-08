const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { parseDocument } = require("htmlparser2");
const { serializeJsonLd } = require("../../../frontend/lib/serializeJsonLd.cjs");

for (const attack of [
  '</script><script>alert("xss")</script>',
  '</ScRiPt ><img src=x onerror=alert(1)>',
  '<!--<script>\u2028\u2029 & "quotes" \\ backslash',
]) {
  test(`JSON-LD remains one inert script: ${JSON.stringify(attack)}`, () => {
    const data = { headline: attack, nested: { description: attack }, items: [attack] };
    const serialized = serializeJsonLd(data);
    assert.equal(serialized.includes("<"), false);
    assert.deepEqual(JSON.parse(serialized), data, "JSON values must be preserved");
    const html = renderToStaticMarkup(React.createElement("script", {
      type: "application/ld+json",
      dangerouslySetInnerHTML: { __html: serialized },
    }));
    const document = parseDocument(html);
    assert.equal(document.children.length, 1);
    const script = document.children[0];
    assert.equal(script.name, "script");
    assert.equal(script.attribs.type, "application/ld+json");
    assert.deepEqual(JSON.parse(script.children[0].data), data);
  });
}

test("public blog uses safe serialization and retains article HTML handling", () => {
  const page = fs.readFileSync(path.resolve(__dirname, "../../../frontend/app/blog/[slug]/page.jsx"), "utf8");
  assert.match(page, /import \{ serializeJsonLd \} from "@\/lib\/serializeJsonLd.cjs"/);
  assert.match(page, /__html: serializeJsonLd\(jsonLd\)/);
  assert.match(page, /__html: post.content/);
  assert.match(page, /\{post.title\}<\/h1>/);
});
