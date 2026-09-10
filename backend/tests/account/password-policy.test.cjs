const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { validatePassword, supportedPassword, requirePassword } = require('../../lib/passwordPolicy.cjs');
const { comparePassword, hashPassword } = require('../../lib/passwords.cjs');
for (const [label, value, expected] of [
  ['registration composition', 'abc1234!', true], ['no uppercase requirement', 'abc1234!', true],
  ['short', 'a1!', false], ['missing letter', '1234567!', false], ['missing number', 'abcdefgh!', false],
  ['missing symbol', 'abcdefg1', false], ['72 ASCII bytes', 'a1!' + 'a'.repeat(69), true],
  ['73 ASCII bytes', 'a1!' + 'a'.repeat(70), false],
  ['72 multibyte bytes', 'a1!x' + 'é'.repeat(34), true],
  ['73 multibyte bytes', 'a1!xx' + 'é'.repeat(34), false],
  ['72 emoji bytes', 'a1!x' + '😀'.repeat(17), true],
  ['76 emoji bytes', 'a1!x' + '😀'.repeat(18), false],
  ['leading and trailing spaces preserved', ' abc1234! ', true],
  ['array', [], false], ['object', {}, false], ['null', null, false], ['number', 123456789, false],
]) test(`shared password contract: ${label}`, () => {
  assert.equal(validatePassword(value), expected);
  if (expected) assert.equal(requirePassword(value, {newPassword:true}), value);
  else assert.throws(() => requirePassword(value, {newPassword:true}));
});
test('login accepts historical composition but never unsupported bcrypt input', async () => {
  assert.equal(supportedPassword('legacy'), true);
  assert.equal(supportedPassword('é'.repeat(37)), false);
  await assert.rejects(comparePassword('x'.repeat(73), 'irrelevant'));
  await assert.rejects(hashPassword('x'.repeat(73)));
  const password = ' abc1234! ';
  const hash = await bcrypt.hash(password, 4);
  assert.equal(await comparePassword(password, hash), true);
  assert.equal(await comparePassword(password.trim(), hash), false);
});
