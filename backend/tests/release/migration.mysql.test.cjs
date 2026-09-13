const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');
const url = process.env.RELEASE_TEST_DATABASE_URL;
const backend = path.resolve(__dirname,'../..');
const schema = path.resolve(backend,'../prisma/schema.prisma');
if (!url) test('migration rehearsal requires disposable RELEASE_TEST_DATABASE_URL', {skip:true},()=>{});
else test('real MySQL guarded migration rehearsal', {timeout:180000}, async t=>{
  const parsed = new URL(url);
  assert.equal(parsed.protocol,'mysql:');assert.equal(parsed.pathname,'/release_safeguards_test');
  assert.ok(['localhost','127.0.0.1','mysql'].includes(parsed.hostname),'Only local or CI MySQL is permitted');
  if (parsed.searchParams.has('socket')) assert.equal(parsed.searchParams.get('socket'),'/tmp/commit4-mysql/mysql.sock');
  const admin = new PrismaClient({datasources:{db:{url}},log:[]});
  t.after(()=>admin.$disconnect());
  async function fixture() {
    const name='release_safeguards_test_'+randomUUID().replaceAll('-','');
    await admin.$executeRawUnsafe(`CREATE DATABASE \`${name}\``);
    const target=new URL(url);target.pathname='/'+name;
    const db=new PrismaClient({datasources:{db:{url:target.href}},log:[]});
    t.after(async()=>{await db.$disconnect();await admin.$executeRawUnsafe(`DROP DATABASE \`${name}\``);});
    const deploy=()=>spawnSync('npm',['run','prisma:migrate','--ignore-scripts'],{
      cwd:backend,env:{...process.env,NODE_ENV:'production',DATABASE_URL:target.href,PRISMA_HIDE_UPDATE_MESSAGE:'1'},encoding:'utf8',timeout:60000,
    });
    return {db,deploy,target};
  }
  const clean=await fixture();
  await t.test('empty database executes the complete unchanged historical chain',async()=>{
    const result=clean.deploy();assert.equal(result.status,0,result.stdout+result.stderr);
    const ledger=await clean.db.$queryRaw`SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    const names=fs.readdirSync(path.resolve(backend,'../prisma/migrations'),{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>e.name).sort();
    assert.deepEqual(ledger.map(r=>r.migration_name).sort(),names);
    const diff=spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','diff','--from-url',clean.target.href,'--to-schema-datamodel',schema,'--exit-code'],{cwd:backend,env:{...process.env,DATABASE_URL:clean.target.href},encoding:'utf8',timeout:30000});
    assert.equal(diff.status,0,diff.stdout+diff.stderr);
  });
  await t.test('second deploy is a no-op',()=>{const result=clean.deploy();assert.equal(result.status,0,result.stdout+result.stderr);assert.match(result.stdout,/No pending migrations/);});
  await t.test('populated current schema preserves credentials and payment relationships',async()=>{
    const db=clean.db;
    const user=await db.user.create({data:{email:'release@example.test',passwordHash:'synthetic-credential',isAdmin:true}});
    const payment=await db.payment.create({data:{userId:user.id,amount:500,squarePaymentId:randomUUID(),idempotencyKey:randomUUID(),status:'COMPLETED'}});
    const attempt=await db.paymentAttempt.create({data:{id:randomUUID(),userId:user.id,clientRequestId:randomUUID(),idempotencyKey:randomUUID(),amount:500,state:'REVIEW',activeUserId:user.id,sourceEncrypted:'synthetic-encrypted-envelope'}});
    await db.paymentReceipt.create({data:{id:randomUUID(),paymentId:payment.id,payloadEncrypted:'synthetic-receipt-envelope',state:'REVIEW'}});
    await db.paymentAttemptRecovery.create({data:{id:randomUUID(),attemptId:attempt.id,operatorId:user.id,action:'RESUME'}});
    await db.squareWebhookEvent.create({data:{id:randomUUID(),eventType:'payment.updated',squarePaymentId:payment.squarePaymentId}});
    const snapshot=()=>db.user.findUnique({where:{id:user.id},include:{payments:{include:{receipt:true}},paymentAttempts:{include:{recoveries:true}}}});
    const before=await snapshot();const result=clean.deploy();assert.equal(result.status,0,result.stdout+result.stderr);
    assert.deepEqual(await snapshot(),before);assert.equal(await db.squareWebhookEvent.count(),1);
  });
  for(const partial of [false,true]) await t.test(partial?'partial dangerous migration blocks before DDL':'populated predecessor blocks before DDL',async()=>{
    const f=await fixture();
    await f.db.$executeRawUnsafe('CREATE TABLE User (id VARCHAR(191) PRIMARY KEY, hashedPassword VARCHAR(191) NOT NULL)');
    await f.db.$executeRawUnsafe('CREATE TABLE Payment (id VARCHAR(191) PRIMARY KEY, userId VARCHAR(191) NOT NULL, FOREIGN KEY (userId) REFERENCES User(id))');
    await f.db.$executeRaw`INSERT INTO User VALUES ('legacy-id','synthetic-preserve-hash')`;
    await f.db.$executeRaw`INSERT INTO Payment VALUES ('legacy-payment','legacy-id')`;
    if(partial){
      await f.db.$executeRawUnsafe('CREATE TABLE _prisma_migrations (migration_name VARCHAR(255), finished_at DATETIME(3), rolled_back_at DATETIME(3))');
      await f.db.$executeRaw`INSERT INTO _prisma_migrations VALUES ('20260424164727_chg_pswd_field_name',NULL,NULL)`;
    }
    const result=f.deploy();assert.equal(result.status,1,result.stdout+result.stderr);assert.match(result.stderr,/Migration deployment blocked/);
    assert.ok(!result.stdout.includes('Applying migration'));
    assert.deepEqual(await f.db.$queryRaw`SELECT * FROM User`,[{id:'legacy-id',hashedPassword:'synthetic-preserve-hash'}]);
    assert.deepEqual(await f.db.$queryRaw`SELECT * FROM Payment`,[{id:'legacy-payment',userId:'legacy-id'}]);
  });
  await t.test('false applied ledger with predecessor schema is rejected',async()=>{
    const f=await fixture();
    await f.db.$executeRawUnsafe('CREATE TABLE _prisma_migrations (migration_name VARCHAR(255), finished_at DATETIME(3), rolled_back_at DATETIME(3))');
    await f.db.$executeRaw`INSERT INTO _prisma_migrations VALUES ('20260424164727_chg_pswd_field_name',NOW(),NULL)`;
    const result=f.deploy();assert.equal(result.status,1);assert.match(result.stderr,/schema disagree/);
  });
});
