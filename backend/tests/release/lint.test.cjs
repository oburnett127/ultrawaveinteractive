const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {createRequire} = require('node:module');
test('backend committed lint config rejects undefined identifiers and duplicate declarations',async()=>{
  const backend=path.resolve(__dirname,'../..');
  const {ESLint}=require('eslint');const eslint=new ESLint({cwd:backend});
  const [result]=await eslint.lintText('function duplicate() {} function duplicate() {}\nmissingReleaseIdentifier();',{filePath:path.join(backend,'scripts/lint-fixture.cjs')});
  assert.ok(result.messages.some(m=>m.ruleId==='no-undef'&&m.severity===2));
  assert.ok(result.messages.some(m=>m.ruleId==='no-redeclare'&&m.severity===2));
});
test('frontend committed lint config rejects conditional hooks and undefined JSX identifiers',async()=>{
  const frontend=path.resolve(__dirname,'../../../frontend');
  const {ESLint}=createRequire(path.join(frontend,'package.json'))('eslint');
  const eslint=new ESLint({cwd:frontend});
  const [result]=await eslint.lintText('import {useState} from "react"; export default function Broken({active}) { if(active) useState(0); return <div>{missingReleaseIdentifier}</div>; }',{filePath:path.join(frontend,'components/LintFixture.jsx')});
  assert.ok(result.messages.some(m=>m.ruleId==='react-hooks/rules-of-hooks'&&m.severity===2));
  assert.ok(result.messages.some(m=>m.ruleId==='no-undef'&&m.severity===2));
});
