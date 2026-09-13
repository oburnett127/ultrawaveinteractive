// Production build verification with disposable blog data; never a deploy build.
const {run,startBlogFixture,root}=require('./release-tools.cjs');
async function main(){
  const fixture=await startBlogFixture();
  try {run('npm',['run','build','--workspace','frontend'],{cwd:root,env:{...process.env,...fixture.env}});}
  finally{fixture.child.kill();}
}
main().catch(()=>{console.error('Frontend fixture build failed; see the build diagnostics above.');process.exitCode=1;});
