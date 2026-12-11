// Visible built-artifact QA with isolated, explicitly labelled API fixtures.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),build=path.join(root,process.env.UI_TEST_BUILD || '.next-auth-preview'),output=path.resolve(root,process.env.UI_TEST_OUTPUT || '../docs/uat/auth-2026-11-15/fixtures');
const web=process.env.UI_TEST_URL || 'http://127.0.0.1:3002',api=process.env.UI_TEST_API || 'http://127.0.0.1:5273';
const resetToken='A'.repeat(43);
const results=[];let browser;
async function check(name,options,run){
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const state={session:null,requests:[],available:true,...options};
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===api){
   const headers={'access-control-allow-origin':web,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
   const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const body=request.postData()?request.postDataJSON():null;state.requests.push({path:url.pathname,query:url.searchParams,method:request.method(),body});
   if(url.pathname.endsWith('/auth/me'))return reply(state.session || {},state.session?200:401);
   if(url.pathname==='/api/v1/auth/recovery-options')return reply(state.optionsFailure?{title:'Fixture unavailable'}:{passwordRecoveryAvailable:state.available},state.optionsFailure?503:200);
   if(url.pathname==='/api/v1/auth/login'){
    if(state.loginFailure)return reply({title:'Invalid credentials.'},401);
    state.session={userId:'00000000-0000-0000-0000-000000000100',roles:['customer'],vendors:[]};return reply({userId:state.session.userId});
   }
   if(url.pathname==='/api/v1/auth/customer-registrations')return reply({message:'If eligible, ready.'},202);
   if(url.pathname==='/api/v1/auth/forgot-password')return reply({message:'If this email belongs to an eligible account, you will receive a reset link. Check your inbox and spam folder.',title:'Fixture recovery unavailable'},state.recoveryFailure?503:202);
   if(url.pathname==='/api/v1/auth/reset-password'){
    if(state.resetFailure)return reply({title:'This reset link is invalid, expired or already used. Request a new link.'},400);
    assert.equal(body.token,resetToken);return reply({message:'Password updated. Sign in with your new password.'});
   }
   if(url.pathname==='/api/v1/cart')return reply({revision:0,groups:[],savedItems:[]});
   if(url.pathname==='/api/v1/orders')return reply([]);
   return reply([],404);
  }
  if(url.origin!==web)return route.fulfill({status:204,body:''});
  if(process.env.UI_TEST_LIVE_FRONTEND==='1')return route.continue();
  const isStatic=url.pathname.startsWith('/_next/static/'),directory=isStatic?path.join(build,'static'):path.join(root,'public');
  const file=path.resolve(directory,decodeURIComponent(isStatic?url.pathname.slice('/_next/static/'.length):url.pathname.slice(1)));
  if(file.startsWith(directory+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({contentType:({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
  if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(build,'server/app/index.html'))});
  return route.fulfill({status:404,body:''});
 });
 const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
 try{await run({page,state});assert.deepEqual(errors,[]);results.push({name,status:'PASS'});console.log('PASS '+name);}
 catch(error){results.push({name,status:'FAIL',error:error.message});console.log('FAIL '+name+': '+error.message);await page.screenshot({path:path.join(output,'failure-'+name+'.png'),fullPage:true});}
 finally{await context.close();}
}
async function open(page,route){await page.goto(web+route);await page.locator('form.auth-card').waitFor();}
async function credentials(page){await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid');await page.getByLabel('Password',{exact:true}).fill('fixture-password-123');}
(async()=>{
 fs.mkdirSync(output,{recursive:true});browser=await chromium.launch({channel:'chrome',headless:false});
 try {
  await check('login-field-errors-do-not-send-empty-credentials',{},async({page,state})=>{await open(page,'/login');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('alert').getByText('Enter a valid email address.',{exact:true}).waitFor();await page.getByRole('alert').getByText('Enter your password.',{exact:true}).waitFor();assert(!state.requests.some(row=>row.path.endsWith('/login')));});
  await check('invalid-login-preserves-input-and-shows-real-error',{loginFailure:true},async({page})=>{await open(page,'/login');await credentials(page);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('alert').filter({hasText:'Invalid credentials.'}).waitFor();assert.equal(await page.getByLabel('Email',{exact:true}).inputValue(),'fixture@example.invalid');});
  await check('password-visibility-toggle-is-accessible',{},async({page})=>{await open(page,'/login');assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('type'),'password');await page.getByRole('button',{name:'Show password',exact:true}).click();assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('type'),'text');await page.getByRole('button',{name:'Hide password',exact:true}).click();assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('type'),'password');});
  await check('login-preserves-return-path-and-remembers-email-only',{},async({page})=>{await open(page,'/login?next=%2Forders');await credentials(page);await page.getByLabel('Remember email',{exact:true}).check();await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL(web+'/orders');const storage=await page.evaluate(()=>({...localStorage}));assert.equal(storage['sahulat-login-email'],'fixture@example.invalid');assert(!JSON.stringify(storage).includes('fixture-password-123'));});
  await check('signup-field-password-confirmation-and-consent-validation',{},async({page,state})=>{await open(page,'/signup');await page.getByRole('button',{name:'Create account',exact:true}).click();await page.getByRole('alert').getByText('Enter a name of 1–200 characters.',{exact:true}).waitFor();await credentials(page);await page.getByLabel('Full name',{exact:true}).fill('Fixture buyer');await page.getByLabel('Confirm password',{exact:true}).fill('different-password');await page.getByRole('button',{name:'Create account',exact:true}).click();await page.getByRole('alert').getByText('Passwords do not match.',{exact:true}).waitFor();assert(!state.requests.some(row=>row.path.endsWith('/customer-registrations')));});
  await check('signup-completes-registration-and-signin',{},async({page,state})=>{await open(page,'/signup?next=%2Forders');await credentials(page);await page.getByLabel('Full name',{exact:true}).fill('Fixture buyer');await page.getByLabel('Confirm password',{exact:true}).fill('fixture-password-123');await page.getByLabel('I agree to the Terms of Service and Privacy Policy.',{exact:true}).check();await page.getByRole('button',{name:'Create account',exact:true}).click();await page.waitForURL(web+'/orders');assert(state.requests.some(row=>row.path.endsWith('/customer-registrations')));});
  await check('forgot-password-link-preserves-allowed-return-path',{},async({page})=>{await open(page,'/login?next=%2Forders');await page.getByRole('button',{name:'Forgot password?',exact:true}).click();await page.waitForURL(web+'/forgot-password?next=%2Forders');await page.getByRole('heading',{name:'Forgot password?',exact:true}).waitFor();await page.getByRole('button',{name:'Back to sign in',exact:true}).click();await page.waitForURL(web+'/login?next=%2Forders');});
  await check('forgot-request-returns-generic-eligible-account-message',{},async({page,state})=>{await open(page,'/forgot-password');await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid');await page.getByRole('button',{name:'Send reset link',exact:true}).click();await page.getByRole('status').filter({hasText:'If this email belongs to an eligible account'}).waitFor();assert.equal(state.requests.filter(row=>row.path.endsWith('/forgot-password')).length,1);});
  await check('unconfigured-provider-is-visibly-unavailable',{available:false},async({page,state})=>{await open(page,'/forgot-password');await page.getByRole('alert').filter({hasText:'Password recovery is currently unavailable'}).waitFor();assert(await page.getByRole('button',{name:'Send reset link',exact:true}).isDisabled());assert(!state.requests.some(row=>row.path.endsWith('/forgot-password')));});
  await check('provider-options-failure-can-retry-without-fake-success',{optionsFailure:true},async({page,state})=>{await open(page,'/forgot-password');await page.getByRole('button',{name:'Retry recovery availability',exact:true}).waitFor();state.optionsFailure=false;await page.getByRole('button',{name:'Retry recovery availability',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.auth-submit').disabled);});
  await check('failed-recovery-keeps-email-and-reports-service-error',{recoveryFailure:true},async({page})=>{await open(page,'/forgot-password');await page.getByLabel('Email',{exact:true}).fill('fixture@example.invalid');await page.getByRole('button',{name:'Send reset link',exact:true}).click();await page.getByRole('alert').filter({hasText:'Fixture recovery unavailable'}).waitFor();assert.equal(await page.getByLabel('Email',{exact:true}).inputValue(),'fixture@example.invalid');});
  await check('reset-without-token-cannot-submit',{},async({page,state})=>{await open(page,'/reset-password');await page.getByRole('alert').filter({hasText:'This reset link is missing or invalid'}).waitFor();assert(await page.getByRole('button',{name:'Update password',exact:true}).isDisabled());assert(!state.requests.some(row=>row.path.endsWith('/reset-password')));});
  await check('reset-validates-new-password-and-confirmation',{},async({page,state})=>{await open(page,'/reset-password#token='+resetToken);await page.getByLabel('Password',{exact:true}).fill('short');await page.getByRole('button',{name:'Update password',exact:true}).click();await page.getByRole('alert').getByText('Use 12–128 characters for your password.',{exact:true}).waitFor();await page.getByRole('alert').getByText('Passwords do not match.',{exact:true}).waitFor();assert(!state.requests.some(row=>row.path.endsWith('/reset-password')));});
  await check('reset-scrubs-fragment-and-completes-without-storing-secret',{},async({page,state})=>{await open(page,'/reset-password#token='+resetToken);assert.equal(new URL(page.url()).hash,'');await page.getByLabel('Password',{exact:true}).fill('replacement-password-123');await page.getByLabel('Confirm password',{exact:true}).fill('replacement-password-123');await page.getByRole('button',{name:'Update password',exact:true}).click();await page.getByText('Password updated. Sign in with your new password.',{exact:true}).waitFor();assert.equal(state.requests.filter(row=>row.path.endsWith('/reset-password')).length,1);assert.equal(await page.getByLabel('Password',{exact:true}).inputValue(),'');assert(!(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}))).includes(resetToken));assert(await page.getByRole('button',{name:'Update password',exact:true}).isDisabled());});
  await check('expired-link-error-offers-a-new-link',{resetFailure:true},async({page})=>{await open(page,'/reset-password#token='+resetToken);await page.getByLabel('Password',{exact:true}).fill('replacement-password-123');await page.getByLabel('Confirm password',{exact:true}).fill('replacement-password-123');await page.getByRole('button',{name:'Update password',exact:true}).click();await page.getByRole('alert').filter({hasText:'invalid, expired or already used'}).waitFor();await page.getByRole('button',{name:'Request a new link',exact:true}).click();await page.waitForURL(web+'/forgot-password');});
  await check('all-auth-pages-are-responsive-and-inspectable',{},async({page})=>{for(const route of ['login','signup','forgot-password','reset-password']){await open(page,'/'+route+(route==='reset-password'?'#token='+resetToken:''));for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(output,`${route}-${width}.png`),fullPage:true});}}});
 } finally {
  await browser?.close();const report={mode:'built-artifact-api-fixtures',visibleBrowser:true,liveEmailSent:false,liveDatabaseWrites:false,passed:results.filter(row=>row.status==='PASS').length,failed:results.filter(row=>row.status==='FAIL').length,results};
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,failed:report.failed}));if(report.failed)process.exitCode=1;
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
