// Visible built-artifact QA with isolated, explicitly labelled API fixtures.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),build=path.join(root,'.next-account-preview'),output=path.resolve(root,'../docs/uat/phase-two-account/fixtures');
const web='http://127.0.0.1:3002',api='http://127.0.0.1:5273',id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const stamp='2026-11-14T10:00:00Z';
const home={addressId:id(3),label:'Home',recipientName:'Fixture recipient',phone:'03001234567',addressLine1:'Fixture address',addressLine2:null,city:'Lahore',province:'Punjab',postalCode:'54000',isDefault:true,updatedAt:stamp};
const types=['offer_created','offer_countered','offer_accepted','offer_rejected','offer_expired','order_confirmed','order_shipped','order_delivered','order_cancelled','low_stock'];
const notifications=Array.from({length:27},(_,n)=>({notificationId:id(200+n),type:'offer_accepted',title:'Fixture update '+n,body:'Labelled fixture notification.',targetPath:'/account/offers/'+id(20),occurredAt:new Date(Date.parse(stamp)-n*1000).toISOString(),readAt:n%2?stamp:null}));
const results=[];let browser;
async function check(name,options,run){
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const state={session:{userId:id(100),roles:['customer'],vendors:[]},profile:{userId:id(100),displayName:'Fixture buyer',email:'fixture@example.invalid',phone:'03001234567',emailVerifiedAt:stamp,addresses:[structuredClone(home)]},follows:[{vendorId:id(2),displayName:'Fixture store',slug:'fixture-store',available:true,followedAt:stamp}],items:structuredClone(notifications),prefs:types.map(eventType=>({eventType,channel:'in_app',enabled:true})),requests:[],...options};
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===api){
   const headers={'access-control-allow-origin':web,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
   const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const body=request.postData()?request.postDataJSON():null;state.requests.push({path:url.pathname,query:url.searchParams,method:request.method(),body});
   if(url.pathname.endsWith('/auth/me'))return reply(state.session || {},state.session?200:401);
   if(url.pathname==='/api/v1/cart')return reply({revision:0,groups:[],savedItems:[]});
   if(url.pathname==='/api/v1/account/profile'){
    if(state.profileGate)await state.profileGate;
    if(state.profileFailure)return reply({title:'Fixture profile unavailable'},503);
    if(request.method()==='PUT'){if(state.saveFailure)return reply({title:'Fixture save unavailable'},503);Object.assign(state.profile,body);return route.fulfill({status:204,headers});}
    return reply(state.profile);
   }
   if(url.pathname.startsWith('/api/v1/account/addresses')){
    if(state.addressConflict)return reply({title:'This address changed. Reload it before saving.'},409);
    const key=url.pathname.split('/').at(-1),old=state.profile.addresses.find(row=>row.addressId===key);
    if(request.method()==='DELETE'){assert.equal(url.searchParams.get('expectedUpdatedAt'),old.updatedAt);state.profile.addresses=state.profile.addresses.filter(row=>row!==old);if(old.isDefault&&state.profile.addresses[0])state.profile.addresses[0].isDefault=true;return route.fulfill({status:204,headers});}
    if(old)assert.equal(body.expectedUpdatedAt,old.updatedAt);
    if(body.isDefault)state.profile.addresses.forEach(row=>row.isDefault=false);
    const saved={...body,addressId:old?.addressId || id(4),updatedAt:new Date().toISOString()};
    if(old)Object.assign(old,saved);else state.profile.addresses.push(saved);return reply(saved,old?200:201);
   }
   if(url.pathname==='/api/v1/account/followed-stores'){if(state.followFailure)return reply({title:'Fixture follows unavailable'},503);return reply(state.follows);}
   if(url.pathname.startsWith('/api/v1/account/followed-stores/')){state.follows=request.method()==='DELETE'?[]:[{vendorId:id(2),displayName:'Fixture store',slug:'fixture-store',available:true,followedAt:stamp}];return route.fulfill({status:204,headers});}
   if(url.pathname==='/api/v1/account/notifications/preferences'){
    if(state.prefsFailure)return reply({title:'Fixture preferences unavailable'},503);
    if(request.method()==='PUT'){state.prefs=body.preferences;return route.fulfill({status:204,headers});}return reply({preferences:state.prefs,channels:['in_app']});
   }
   if(url.pathname==='/api/v1/account/notifications'){
    if(state.inboxFailure)return reply({title:'Fixture inbox unavailable'},503);
    const rows=state.items.filter(row=>url.searchParams.get('unreadOnly')!=='true'||!row.readAt).sort((a,b)=>Number(!!a.readAt)-Number(!!b.readAt)||Date.parse(b.occurredAt)-Date.parse(a.occurredAt));
    const offset=Number(url.searchParams.get('cursor')||0);return reply({items:rows.slice(offset,offset+20),nextCursor:rows.length>offset+20?String(offset+20):null,unreadCount:state.items.filter(row=>!row.readAt).length});
   }
   if(url.pathname.startsWith('/api/v1/account/notifications/')&&url.pathname.endsWith('/read')){const item=state.items.find(row=>url.pathname.includes(row.notificationId));item.readAt=body.read?stamp:null;return route.fulfill({status:204,headers});}
   if(url.pathname==='/api/v1/stores/fixture-store')return reply({vendorId:id(2),displayName:'Fixture store',slug:'fixture-store',description:'Fixture storefront',allowCustomerOffers:true,products:[]});
   return reply([],404);
  }
  if(url.origin!==web)return route.fulfill({status:204,body:''});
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
async function account(page){await page.goto(web+'/account');await page.getByRole('heading',{name:'Personal details',exact:true}).waitFor();}
async function inbox(page){await page.goto(web+'/account/notifications');await page.locator('.notification-card').first().waitFor();}
(async()=>{
 fs.mkdirSync(output,{recursive:true});browser=await chromium.launch({channel:'chrome',headless:false});
 try{
  await check('private-account-data-and-responsive-layout',{},async({page})=>{await account(page);await page.getByText('Email verified',{exact:true}).waitFor();assert.equal(await page.getByLabel('Email',{exact:true}).inputValue(),'fixture@example.invalid');assert(await page.getByLabel('Email',{exact:true}).getAttribute('readonly')!==null);
   for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(output,`fixture-account-${width}.png`),fullPage:true});}
  });
  await check('profile-error-never-becomes-empty-editable-profile',{profileFailure:true},async({page,state})=>{await page.goto(web+'/account');await page.getByRole('heading',{name:'Account unavailable',exact:true}).waitFor();assert.equal(await page.getByLabel('Display name',{exact:true}).count(),0);await page.waitForLoadState('networkidle');state.profileFailure=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByLabel('Display name',{exact:true}).waitFor();});
  await check('profile-validation-and-failed-save-preserve-draft',{saveFailure:true},async({page,state})=>{await account(page);await page.getByLabel('Display name',{exact:true}).fill('');await page.getByRole('button',{name:'Save profile',exact:true}).click();await page.getByText('Use a name of 1 to 200 characters.',{exact:true}).waitFor();assert(!state.requests.some(row=>row.path.endsWith('/profile')&&row.method==='PUT'));
   await page.getByLabel('Display name',{exact:true}).fill('Edited fixture buyer');await page.getByRole('button',{name:'Save profile',exact:true}).click();await page.getByRole('alert').filter({hasText:'Fixture save unavailable'}).waitFor();assert.equal(await page.getByLabel('Display name',{exact:true}).inputValue(),'Edited fixture buyer');state.saveFailure=false;await page.getByRole('button',{name:'Save profile',exact:true}).click();await page.getByText('Profile saved.',{exact:true}).waitFor();assert.equal(state.profile.displayName,'Edited fixture buyer');
  });
  await check('address-validation-create-and-real-versioned-edit',{},async({page,state})=>{await account(page);await page.getByRole('button',{name:'Save address',exact:true}).click();await page.getByText('Address is required.',{exact:true}).waitFor();
   for(const [label,value] of [['Address label','Office'],['Recipient name','Fixture recipient'],['Delivery phone','03001234567'],['Address line 1','Fixture office'],['City','Karachi'],['Postal code (optional)','75000']])await page.getByLabel(label,{exact:true}).fill(value);
   await page.getByLabel('Use as default delivery address',{exact:true}).check();await page.getByRole('button',{name:'Save address',exact:true}).click();await page.getByRole('heading',{name:'Office · Default',exact:true}).waitFor();assert.equal(state.profile.addresses.length,2);
   await page.getByRole('button',{name:'Edit Office',exact:true}).click();await page.getByLabel('City',{exact:true}).fill('Islamabad');await page.getByRole('button',{name:'Update address',exact:true}).click();await page.getByText('Address updated.',{exact:true}).waitFor();assert.equal(state.profile.addresses[1].city,'Islamabad');assert(state.requests.find(row=>row.method==='PUT'&&row.path.includes('/addresses/')).body.expectedUpdatedAt);
  });
  await check('stale-address-edit-is-visible-and-preserves-input',{addressConflict:true},async({page})=>{await account(page);await page.getByRole('button',{name:'Edit Home',exact:true}).click();await page.getByLabel('City',{exact:true}).fill('Karachi');await page.getByRole('button',{name:'Update address',exact:true}).click();await page.getByRole('alert').filter({hasText:'This address changed'}).waitFor();assert.equal(await page.getByLabel('City',{exact:true}).inputValue(),'Karachi');});
  await check('address-removal-needs-confirmation',{},async({page,state})=>{await account(page);await page.getByRole('button',{name:'Remove Home',exact:true}).click();await page.getByRole('dialog').waitFor();assert(!state.requests.some(row=>row.method==='DELETE'));await page.getByRole('button',{name:'Keep address',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await page.getByRole('button',{name:'Remove Home',exact:true}).click();await page.getByRole('button',{name:'Confirm removal',exact:true}).click();await page.getByText('No delivery addresses saved yet.',{exact:true}).waitFor();assert.equal(state.profile.addresses.length,0);});
  await check('followed-stores-are-private-bookmarks-and-can-unfollow',{},async({page,state})=>{await account(page);await page.getByRole('button',{name:'Unfollow Fixture store',exact:true}).click();await page.getByText('No followed stores yet. Follow a store from its storefront.',{exact:true}).waitFor();assert.equal(state.follows.length,0);});
  await check('follows-failure-does-not-hide-profile',{followFailure:true},async({page,state})=>{await account(page);await page.getByRole('button',{name:'Retry followed stores',exact:true}).waitFor();state.followFailure=false;await page.getByRole('button',{name:'Retry followed stores',exact:true}).click();await page.getByRole('button',{name:'Unfollow Fixture store',exact:true}).waitFor();assert(await page.getByLabel('Display name',{exact:true}).isVisible());});
  await check('deferred-password-recovery-never-promises-an-email',{},async({page,state})=>{await account(page);assert(await page.getByRole('button',{name:'Recovery email unavailable',exact:true}).isDisabled());assert(!state.requests.some(row=>/reset|recovery/.test(row.path)));});
  await check('guest-account-does-not-request-private-data',{session:null},async({page,state})=>{await page.goto(web+'/account');await page.getByRole('heading',{name:'Sign in to view your account',exact:true}).waitFor();assert(!state.requests.some(row=>row.path.startsWith('/api/v1/account/')));});
  await check('inbox-unread-first-and-paginated',{},async({page,state})=>{await inbox(page);assert.equal(await page.locator('.notification-card').count(),20);await page.getByRole('button',{name:'Load more notifications',exact:true}).click();await page.locator('.notification-card').nth(26).waitFor();assert(state.requests.some(row=>row.path==='/api/v1/account/notifications'&&row.query.get('cursor')==='20'));await page.setViewportSize({width:390,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:path.join(output,'fixture-notifications-390.png'),fullPage:false});});
  await check('mark-read-unread-and-filter-reflect-server-state',{},async({page,state})=>{await inbox(page);const card=page.locator('.notification-card').filter({has:page.getByRole('heading',{name:'Fixture update 0',exact:true})});await card.getByRole('button',{name:'Mark read',exact:true}).click();await card.getByRole('button',{name:'Mark unread',exact:true}).waitFor();assert(state.items[0].readAt);await card.getByRole('button',{name:'Mark unread',exact:true}).click();await card.getByRole('button',{name:'Mark read',exact:true}).waitFor();assert.equal(state.items[0].readAt,null);const filtered=page.waitForResponse(response=>response.url().includes('/api/v1/account/notifications?')&&new URL(response.url()).searchParams.get('unreadOnly')==='true');await page.getByRole('button',{name:'Unread',exact:true}).click();await filtered;await page.waitForFunction(()=>document.querySelectorAll('.notification-card').length===14);assert.equal(await page.locator('.notification-card').filter({hasText:'Mark unread'}).count(),0);});
  await check('notification-preferences-save-only-supported-channel',{},async({page,state})=>{await inbox(page);const toggle=page.getByLabel('Offer submitted · In-app',{exact:true});await toggle.uncheck();await page.getByRole('button',{name:'Save notification preferences',exact:true}).click();await page.getByText('Notification preferences saved. They apply to future delivery.',{exact:true}).waitFor();assert.equal(state.prefs.find(row=>row.eventType==='offer_created').enabled,false);assert(state.prefs.every(row=>row.channel==='in_app'));await page.setViewportSize({width:390,height:900});await page.locator('.notification-preferences').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output,'fixture-preferences-390.png'),fullPage:false});});
  await check('inbox-failure-never-looks-empty',{inboxFailure:true},async({page,state})=>{await page.goto(web+'/account/notifications');await page.getByRole('button',{name:'Try again',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'No notifications yet',exact:true}).count(),0);await page.waitForLoadState('networkidle');state.inboxFailure=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.locator('.notification-card').first().waitFor();});
  await check('preferences-failure-does-not-invent-default-options',{prefsFailure:true},async({page,state})=>{await inbox(page);await page.getByRole('button',{name:'Reload preferences',exact:true}).waitFor();assert.equal(await page.getByRole('checkbox').count(),0);state.prefsFailure=false;await page.getByRole('button',{name:'Reload preferences',exact:true}).click();await page.getByRole('checkbox').first().waitFor();assert.equal(await page.getByRole('checkbox').count(),10);});
  await check('guest-inbox-never-requests-private-notifications',{session:null},async({page,state})=>{await page.goto(web+'/account/notifications');await page.getByRole('heading',{name:'Sign in to view notifications',exact:true}).waitFor();assert(!state.requests.some(row=>row.path.startsWith('/api/v1/account/')));});
  await check('vendor-only-user-can-read-own-inbox-without-customer-profile',{session:{userId:id(100),roles:[],vendors:[{vendorId:id(2),displayName:'Fixture store',role:'owner'}]}},async({page,state})=>{await inbox(page);assert(!state.requests.some(row=>row.path==='/api/v1/account/profile'));});
  await check('store-follow-button-persists-a-bookmark',{follows:[]},async({page,state})=>{await page.goto(web+'/shop/fixture-store');await page.getByRole('button',{name:'Follow store',exact:true}).click();await page.getByRole('button',{name:'Unfollow store',exact:true}).waitFor();assert.equal(state.follows.length,1);await page.reload();await page.getByRole('button',{name:'Unfollow store',exact:true}).waitFor();});
 }finally{await browser?.close();const report={mode:'built-artifact-api-fixtures',visibleBrowser:true,liveDatabaseWrites:false,passed:results.filter(row=>row.status==='PASS').length,failed:results.filter(row=>row.status==='FAIL').length,results};fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,failed:report.failed}));if(report.failed)process.exitCode=1;}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
