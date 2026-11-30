const assert = require('node:assert/strict');
const crypto = require('node:crypto');

// No external email is sent. The scoped SQL helper issues a hashed token for
// the harness's temporary buyer; transport delivery is reported separately.
module.exports = async function authJourney({web,api,browser,buyer,page,accounts,request,check,data,sensitiveValues}) {
  const oldPassword=accounts[0].password;
  await check('real-login-errors-visibility-and-safe-return',async()=>{
    await request(buyer,'POST','/api/v1/auth/logout',undefined,204);
    await page.goto(web+'/login?next=%2Faccount');
    await page.getByLabel('Email',{exact:true}).fill(accounts[0].email);
    await page.getByLabel('Password',{exact:true}).fill(oldPassword+'invalid');
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'Invalid credentials.'}).waitFor();
    await page.getByRole('button',{name:'Show password',exact:true}).click();
    assert.equal(await page.getByLabel('Password',{exact:true}).getAttribute('type'),'text');
    await page.getByRole('button',{name:'Hide password',exact:true}).click();
    await page.getByLabel('Password',{exact:true}).fill(oldPassword);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.waitForURL(web+'/account');
    await page.getByRole('heading',{name:'Personal details',exact:true}).waitFor();
  },page);
  const anonymous=await browser.newContext();const resetPage=await anonymous.newPage();
  resetPage.setDefaultTimeout(20000);
  try {
    await check('real-reset-link-single-use-and-prior-session-revocation',async()=>{
      const token=crypto.randomBytes(32).toString('base64url');sensitiveValues.push(token,oldPassword);
      data('RecoveryToken',crypto.createHash('sha256').update(token).digest('hex'));
      await resetPage.goto(web+'/reset-password#token='+token);
      await resetPage.getByRole('heading',{name:'Set a new password',exact:true}).waitFor();
      await resetPage.waitForFunction(()=>location.hash==='');
      assert.equal(new URL(resetPage.url()).hash,'');
      const newPassword=crypto.randomBytes(32).toString('hex');sensitiveValues.push(newPassword);
      await resetPage.getByLabel('Password',{exact:true}).fill(newPassword);
      await resetPage.getByLabel('Confirm password',{exact:true}).fill(newPassword);
      await resetPage.getByRole('button',{name:'Update password',exact:true}).click();
      await resetPage.getByText('Password updated. Sign in with your new password.',{exact:true}).waitFor();
      accounts[0].password=newPassword;
      await request(buyer,'GET','/api/v1/auth/me',undefined,401);
      await request(anonymous,'POST','/api/v1/auth/reset-password',{token,password:newPassword},400);
      await request(anonymous,'POST','/api/v1/auth/login',{email:accounts[0].email,password:oldPassword},401);
      assert(await resetPage.getByRole('button',{name:'Update password',exact:true}).isDisabled());
    },resetPage);
    await check('real-signin-with-new-password-and-recovery-capability',async()=>{
      await page.goto(web+'/login?next=%2Faccount');
      await page.getByLabel('Email',{exact:true}).fill(accounts[0].email);
      await page.getByLabel('Password',{exact:true}).fill(accounts[0].password);
      await page.getByRole('button',{name:'Sign in',exact:true}).click();
      await page.waitForURL(web+'/account');
      await page.getByRole('heading',{name:'Personal details',exact:true}).waitFor();
      const options=await request(buyer,'GET','/api/v1/auth/recovery-options');
      assert.equal(typeof options.passwordRecoveryAvailable,'boolean');
      await page.goto(web+'/forgot-password');
      await page.getByRole('heading',{name:'Forgot password?',exact:true}).waitFor();
      if(!options.passwordRecoveryAvailable){
        await page.getByRole('alert').filter({hasText:'Password recovery is currently unavailable'}).waitFor();
        assert(await page.getByRole('button',{name:'Send reset link',exact:true}).isDisabled());
      }
      for(const route of ['/login','/signup','/forgot-password','/reset-password'])assert.equal((await anonymous.request.get(web+route)).status(),200);
    },page);
  } finally {await anonymous.close();}
};
