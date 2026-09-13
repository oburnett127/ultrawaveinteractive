const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { randomUUID } = require('node:crypto');

const root = path.resolve(__dirname, "../../..");
const rules = fs.readFileSync(path.join(root, ".dockerignore"), "utf8")
  .split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));

test("root Docker context requires recursive env exclusion with only exact example exception", () => {
  const recursive = rules.indexOf("**/.env*");
  assert.ok(rules.includes(".env*"), "root env files must be excluded");
  assert.ok(recursive >= 0, "nested env files must be excluded");
  assert.deepEqual(rules.filter((rule) => rule.startsWith("!")), ["!**/.env.example"],
    "new exceptions require a security review; they can reinclude secrets");
  assert.ok(rules.indexOf("!**/.env.example") > recursive);
});

test("Docker itself excludes synthetic env fixtures from copied image contents", (t) => {
  if (spawnSync("docker", ["--version"]).error?.code === "ENOENT") {
    t.skip("Docker CLI unavailable; configuration contract checks still run");
    return;
  }
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "uw-docker-context-"));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const context = path.join(temporary, "context");
  const output = path.join(temporary, "output");
  fs.mkdirSync(context);
  fs.copyFileSync(path.join(root, ".dockerignore"), path.join(context, ".dockerignore"));
  fs.writeFileSync(path.join(context, "Dockerfile"), "FROM scratch\nCOPY . /\n");
  const excluded = [], included = [];
  const marker = `SYNTHETIC_SECRET_${randomUUID()}`;
  for (const directory of ["", "backend/", "frontend/", "nested/deployment/config/"]) {
    fs.mkdirSync(path.join(context, directory), { recursive: true });
    for (const name of [".env", ".env.local", ".env.production", ".env.production.local", ".env.test", ".env.backup", ".env.example.local", ".npmrc", "private.pem", "private.key", ".netrc"]) {
      excluded.push(directory + name);
      fs.writeFileSync(path.join(context, directory, name), marker);
    }
    for (const name of [".env.example", "source.txt"]) {
      included.push(directory + name);
      fs.writeFileSync(path.join(context, directory, name), "synthetic example\n");
    }
  }
  const result = spawnSync("docker", ["build", "--network=none", "--output", `type=local,dest=${output}`, context], {
    encoding: "utf8", timeout: 120000, env: { ...process.env, DOCKER_BUILDKIT: "1" },
  });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  for (const filename of excluded) assert.equal(fs.existsSync(path.join(output, filename)), false, filename);
  for (const filename of included) assert.equal(fs.existsSync(path.join(output, filename)), true, filename);
  function inspect(directory) {
    for (const entry of fs.readdirSync(directory,{withFileTypes:true})) {
      const filename=path.join(directory,entry.name);
      if(entry.isDirectory()) inspect(filename);
      else assert.ok(!fs.readFileSync(filename).includes(Buffer.from(marker)), 'sentinel must not enter copied contents');
    }
  }
  inspect(output);
});

test("no alternate Docker ignore file can override the reviewed root policy", () => {
  function inspect(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (["node_modules", ".git", ".next", ".agents", ".codex"].includes(entry.name)) continue;
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) inspect(filename);
      else if (entry.name === ".dockerignore" || entry.name.endsWith(".dockerignore")) {
        assert.equal(filename, path.join(root, ".dockerignore"), "review any alternate build context/ignore policy");
      }
    }
  }
  inspect(root);
});

test("both production Dockerfiles use the repository-root build context", () => {
  for (const directory of ["backend", "frontend"]) {
    const dockerfile = fs.readFileSync(path.join(root, directory, "Dockerfile"), "utf8");
    assert.match(dockerfile, new RegExp(`COPY ${directory}(?:/package\\.json| )`));
    assert.doesNotMatch(dockerfile, /^\s*(?:COPY|ADD).*\.env/m,
      "environment files must never be explicitly copied");
  }
});
