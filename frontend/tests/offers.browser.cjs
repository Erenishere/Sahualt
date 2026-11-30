// Visible verification of the built artifact with labelled API fixtures, never live acceptance.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {checkoutButton,reviewStoreCheckout}=require('./support/checkout-journey.cjs');
const web='http://127.0.0.1:3002',api='http://127.0.0.1:5273';
const root=path.resolve(__dirname,'..'),build=path.join(root,'.next-offers-preview'),output=path.resolve(root,'../docs/uat/phase-two-offers/fixtures');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const now=Date.now(),timestamp=new Date(now-3600000).toISOString();
const base={offerId:id(1),offerNumber:'FIXTURE-OFFER-1',listingId:id(4),productId:id(5),productName:'Fixture cotton kurta',vendorId:id(2),vendorName:'Fixture store',listedPrice:1000,offeredPrice:800,counterPrice:950,currency:'PKR',status:'countered',customerMessage:'Fixture note',expiresAt:new Date(now+3600000).toISOString(),createdAt:timestamp,updatedAt:timestamp,roundNo:2,maxRounds:3,ruleId:id(30),ruleVersion:1,
 events:[{eventId:id(10),actor:'buyer',action:'created',previousStatus:null,status:'pending',amount:800,roundNo:1,occurredAt:timestamp,source:'live'},{eventId:id(11),actor:'vendor',action:'countered',previousStatus:'pending',status:'countered',amount:950,roundNo:2,occurredAt:timestamp,source:'live'}]};
const results=[];let browser;
async function check(name,options,run){
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const state={rows:[structuredClone(base)],session:{userId:id(100),roles:['customer'],vendors:[]},requests:[],rules:{ruleId:id(30),version:1,floorPrice:600,autoAcceptPrice:980,currency:'PKR',validFrom:timestamp,maxRounds:3},...options};
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===api){
   const headers={'access-control-allow-origin':web,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
   const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const body=request.postData()?request.postDataJSON():null;state.requests.push({path:url.pathname,method:request.method(),query:url.searchParams,body});
   if(url.pathname.endsWith('/auth/me'))return reply(state.session || {},state.session?200:401);
   if(url.pathname==='/api/v1/cart')return reply(state.cart || {revision:0,groups:[],savedItems:[]});
   if(url.pathname==='/api/v1/account/profile' && state.cartHappy)return reply({userId:id(100),displayName:'Fixture customer',phone:null,addresses:[]});
   if(url.pathname==='/api/v1/cart/checkout' && state.cartHappy){
    assert.equal(body.vendorId,id(2));assert.equal(body.expectedQuote,'a'.repeat(64));assert(body.idempotencyKey);
    if(!state.placedOrder){state.placedOrder={orderId:id(80),orderNumber:'FIXTURE-CHECKOUT-850',customerUserId:id(100),vendorId:id(2),vendorName:'Fixture store',status:'placed',paymentMethod:'cash_on_delivery',paymentStatus:'cod_due',currency:'PKR',subtotal:1000,discountTotal:150,deliveryTotal:0,total:850,delivery:body.delivery,placedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),items:[]};state.cart={revision:2,groups:[],savedItems:[]};}
    return reply(state.placedOrder);
   }
   if(url.pathname.startsWith('/api/v1/cart/items/') && request.method()==='PUT' && state.cartHappy){
    state.cart={revision:1,savedItems:[],groups:[{vendorId:id(2),vendorName:'Fixture store',vendorSlug:'fixture-store',currency:'PKR',acceptedOfferId:id(1),promotionCode:null,pricingError:null,
     lines:[{listingId:id(4),productId:id(5),vendorId:id(2),productName:'Fixture cotton kurta',vendorName:'Fixture store',vendorSlug:'fixture-store',variantLabel:'Medium',imageId:null,unitPrice:1000,quantity:1,lineTotal:1000,availableStock:10,blockedReason:null,acceptedOfferId:id(1)}],
     pricing:{subtotal:1000,discountTotal:150,deliveryTotal:0,total:850,baseDeliveryFee:0,freeDeliveryThreshold:null,promotionCode:null,fingerprint:'a'.repeat(64)}}]};
    return route.fulfill({status:204,headers});
   }
   if(url.pathname.startsWith('/api/v1/cart/'))return reply({title:'Fixture cart temporarily unavailable'},503);
   if(url.pathname.endsWith('/offer-rules')){
    if(state.rulesFailure)return reply({title:'Fixture rules unavailable'},503);
    if(request.method()==='PUT'){assert.equal(body.expectedVersion,state.rules.version);Object.assign(state.rules,body,{version:state.rules.version+1});return route.fulfill({status:204,headers});}
    return reply(state.rules);
   }
   if(url.pathname==='/api/v1/offers' || url.pathname.endsWith('/commerce/offers')){
    if(state.failure)return reply({title:'Fixture offers unavailable'},503);
    let rows=state.rows.filter(row=>!url.searchParams.get('status') || row.status===url.searchParams.get('status'));
    const before=url.searchParams.get('before');if(before)rows=rows.slice(rows.findIndex(row=>row.offerId===before)+1);
    return reply(rows.slice(0,Number(url.searchParams.get('limit') || 20)));
   }
   const offer=state.rows.find(row=>url.pathname.includes(row.offerId));
   if(offer){
    if(request.method()==='GET')return state.failure?reply({title:'Fixture offer unavailable'},503):reply(offer);
    if(url.pathname.endsWith('/decision') && state.decisionConflict){offer.status='expired';return reply({title:'Offer changed on server'},409);}
    const previousStatus=offer.status;let actor='buyer',action;
    if(url.pathname.endsWith('/accept-counter')){offer.status='accepted';action='accepted';}
    else if(url.pathname.endsWith('/withdraw')){offer.status='withdrawn';action='withdrawn';}
    else if(url.pathname.endsWith('/counter')){assert.equal(body.expectedUpdatedAt,offer.updatedAt);offer.offeredPrice=body.amount;offer.counterPrice=null;offer.status='pending';offer.roundNo++;action='countered';offer.expiresAt=new Date(Date.now()+86400000).toISOString();}
    else if(url.pathname.endsWith('/decision')){assert.equal(body.expectedUpdatedAt,offer.updatedAt);actor='vendor';action=body.action==='counter'?'countered':body.action==='accept'?'accepted':'rejected';offer.status=action;if(action==='countered'){offer.counterPrice=body.counterPrice;offer.roundNo++;offer.expiresAt=new Date(Date.now()+86400000).toISOString();}}
    if(action){offer.updatedAt=new Date().toISOString();offer.events.push({eventId:id(90+state.requests.length),actor,action,previousStatus,status:offer.status,amount:offer.counterPrice ?? offer.offeredPrice,roundNo:offer.roundNo,occurredAt:offer.updatedAt,source:'live'});return route.fulfill({status:204,headers});}
   }
   return reply({},404);
  }
  if(url.origin!==web)return route.fulfill({status:204,body:''});
  const isStatic=url.pathname.startsWith('/_next/static/'),directory=isStatic?path.join(build,'static'):path.join(root,'public');
  const file=path.resolve(directory,decodeURIComponent(isStatic?url.pathname.slice('/_next/static/'.length):url.pathname.slice(1)));
  if(file.startsWith(directory+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({contentType:({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
  if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(build,url.pathname==='/vendor/offers'?'server/app/vendor/offers.html':'server/app/index.html'))});
  return route.fulfill({status:404,body:''});
 });
 const page=await context.newPage();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
 try{await run({page,state});assert.deepEqual(errors,[]);results.push({name,status:'PASS'});console.log('PASS '+name);}
 catch(error){results.push({name,status:'FAIL',error:error.message});console.log('FAIL '+name+': '+error.message);await page.screenshot({path:path.join(output,'failure-'+name+'.png'),fullPage:true});}
 finally{await context.close();}
}
const detail=async page=>{await page.goto(web+'/account/offers/'+id(1));await page.getByRole('heading',{name:base.offerNumber,exact:true}).waitFor();};
const vendor={userId:id(100),roles:['customer'],vendors:[{vendorId:id(2),displayName:'Fixture store',role:'owner'}]};
(async()=>{
 fs.mkdirSync(output,{recursive:true});browser=await chromium.launch({channel:'chrome',headless:false});
 try{
  await check('canonical-list-server-filters-rounds-and-no-fake-images',{},async({page,state})=>{
   await page.goto(web+'/account/offers');await page.getByRole('button',{name:'View offer and history',exact:true}).waitFor();assert.equal(await page.locator('.controlled-offer-list img').count(),0);
   await page.getByText('Round 2 of 3',{exact:false}).waitFor();await page.getByRole('button',{name:'Countered',exact:true}).click();await page.getByRole('button',{name:'View offer and history',exact:true}).waitFor();assert(state.requests.some(row=>row.query.get('status')==='countered'));
  });
  await check('list-error-is-not-empty-and-retry-recovers',{failure:true},async({page,state})=>{
   await page.goto(web+'/account/offers');await page.getByRole('button',{name:'Try again',exact:true}).waitFor();await page.waitForLoadState('networkidle');assert.equal(await page.getByRole('heading',{name:'No offers found',exact:true}).count(),0);state.failure=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByRole('button',{name:'View offer and history',exact:true}).waitFor();
  });
  await check('detail-real-history-and-responsive-layout',{},async({page})=>{
   await detail(page);assert.equal(await page.locator('.order-history li').count(),2);await page.getByText('Vendor counter',{exact:true}).first().waitFor();
   for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(output,`fixture-offer-${width}.png`),fullPage:true});}
  });
  await check('buyer-counter-validation-cas-reset-and-history',{},async({page,state})=>{
   await detail(page);await page.getByRole('button',{name:'Send counter',exact:true}).click();await page.getByRole('region',{name:'Error notifications'}).getByText('Enter a positive amount with at most two decimal places.',{exact:true}).waitFor();
   await page.getByLabel('Your counter (PKR)',{exact:true}).fill('900');await page.getByRole('button',{name:'Send counter',exact:true}).click();await page.getByText('Round 3 of 3',{exact:false}).waitFor();assert.equal(state.rows[0].offeredPrice,900);assert.equal(state.rows[0].events.length,3);assert(Date.parse(state.rows[0].expiresAt)>now+23*3600000);
  });
  await check('accepted-server-state-survives-cart-failure',{},async({page,state})=>{
   await detail(page);await page.getByRole('button',{name:'Accept counter and add to cart',exact:true}).click();await page.getByRole('button',{name:'Use accepted offer in cart',exact:true}).waitFor();await page.getByRole('alert').filter({hasText:'Fixture cart temporarily unavailable'}).waitFor();assert.equal(state.rows[0].status,'accepted');assert.equal(state.requests.filter(row=>row.path.endsWith('/accept-counter')).length,1);
  });
  await check('accepted-offer-checkout-controls-complete-confirmed-order',{cartHappy:true,rows:[{...structuredClone(base),status:'accepted',offeredPrice:850,counterPrice:null}]},async({page,state})=>{
   await detail(page);await page.getByRole('button',{name:'Use accepted offer in cart',exact:true}).click();await page.waitForURL(web+'/cart');
   const checkout=checkoutButton(page,'Checkout this store');await checkout.waitFor();assert.match(await checkout.innerText(),/Checkout this store.*\u2192/);assert(await checkout.isEnabled());assert.equal(state.cart.groups[0].pricing.total,850);
   await reviewStoreCheckout(page,{name:'Fixture negotiated buyer',phone:'03001234567',addressLine1:'Fixture address',city:'Lahore'});
   await page.getByText('Agreed offer applied',{exact:true}).waitFor();await page.getByRole('button',{name:'Place order',exact:true}).click();await page.getByRole('heading',{name:'Order placed',exact:true}).waitFor();
   assert.equal(state.placedOrder.total,850);assert.equal(state.requests.filter(row=>row.path==='/api/v1/cart/checkout').length,1);assert.equal(state.cart.groups.length,0);
  });
  await check('round-limit-keeps-accept-and-withdraw-without-counter',{rows:[{...structuredClone(base),roundNo:3}]},async({page})=>{
   await detail(page);assert.equal(await page.getByRole('button',{name:'Send counter',exact:true}).count(),0);await page.getByRole('button',{name:'Accept counter and add to cart',exact:true}).waitFor();await page.getByRole('button',{name:'Withdraw offer',exact:true}).click();await page.getByText('This negotiation is closed.',{exact:true}).waitFor();
  });
  await check('expired-offers-have-no-accept-action',{rows:[{...structuredClone(base),status:'expired',expiresAt:new Date(now-1000).toISOString()}]},async({page})=>{await detail(page);assert.equal(await page.getByRole('button',{name:'Accept counter and add to cart',exact:true}).count(),0);});
  await check('snapshot-history-does-not-invent-missing-rounds',{rows:[{...structuredClone(base),events:[{...base.events[0],source:'snapshot',action:'snapshot',status:'countered'}]}]},async({page})=>{await detail(page);await page.getByText('Earlier negotiation events were not recorded.',{exact:false}).waitFor();assert.equal(await page.locator('.order-history li').count(),1);});
  await check('pagination-reaches-all-older-offers',{rows:Array.from({length:27},(_,n)=>({...structuredClone(base),offerId:id(200+n),offerNumber:'FIXTURE-PAGE-'+n}))},async({page,state})=>{
   await page.goto(web+'/account/offers');await page.getByRole('button',{name:'Load more offers',exact:true}).click();await page.locator('.offer-record-card').nth(26).waitFor();assert(state.requests.some(row=>row.query.get('before')===id(219)));assert.equal(await page.getByRole('button',{name:'Load more offers',exact:true}).count(),0);
  });
  await check('guest-deep-link-never-loads-private-offer',{session:null},async({page,state})=>{await page.goto(web+'/account/offers/'+id(1));await page.getByRole('heading',{name:'Sign in to view offers',exact:true}).waitFor();assert(!state.requests.some(row=>row.path.startsWith('/api/v1/offers')));});
  await check('vendor-rule-validation-and-new-version',{session:vendor},async({page,state})=>{
   await page.goto(web+'/vendor/offers');await page.getByLabel('Private floor price (PKR)',{exact:true}).fill('990');await page.getByRole('button',{name:'Save new rules version',exact:true}).click();await page.getByRole('alert').filter({hasText:'auto-accept must be at least the floor'}).waitFor();
   await page.getByLabel('Private floor price (PKR)',{exact:true}).fill('650');await page.getByRole('button',{name:'Save new rules version',exact:true}).click();await page.getByText('Rules version: 2',{exact:false}).waitFor();assert.equal(state.rules.floorPrice,650);await page.screenshot({path:path.join(output,'fixture-vendor-rules.png'),fullPage:true});
   for(const width of [390,320]){await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(output,`fixture-vendor-${width}.png`),fullPage:true});}
  });
  await check('vendor-refetches-authority-after-rejected-decision',{session:vendor,decisionConflict:true,rows:[{...structuredClone(base),status:'pending',counterPrice:null,roundNo:1}]},async({page,state})=>{
   await page.goto(web+'/vendor/offers');await page.getByRole('button',{name:'Accept offer',exact:true}).click();await page.locator('.offer-record-card .status').filter({hasText:'Expired'}).waitFor();assert.equal(state.rows[0].status,'expired');assert(state.requests.filter(row=>row.path.endsWith('/commerce/offers')&&row.method==='GET').length>=2);
  });
  await check('vendor-actions-disable-when-deadline-passes',{session:vendor,rows:[{...structuredClone(base),status:'pending',counterPrice:null,roundNo:1,expiresAt:new Date(Date.now()+5000).toISOString()}]},async({page,state})=>{
   await page.goto(web+'/vendor/offers');const accept=page.getByRole('button',{name:'Accept offer',exact:true});await accept.waitFor();assert(await accept.isEnabled());
   await page.waitForFunction(()=>document.querySelector('.offer-record-card .order-actions button')?.disabled,null,{timeout:10000});assert(await page.getByRole('button',{name:'Send counter',exact:true}).isDisabled());assert(!state.requests.some(row=>row.path.endsWith('/decision')));
  });
  await check('vendor-rules-reload-failure-hides-stale-settings',{session:vendor},async({page,state})=>{
   await page.goto(web+'/vendor/offers');await page.getByLabel('Private floor price (PKR)',{exact:true}).waitFor();state.rulesFailure=true;await page.getByRole('button',{name:'Refresh offers',exact:true}).click();
   await page.getByRole('alert').filter({hasText:'Fixture rules unavailable'}).waitFor();assert.equal(await page.getByRole('button',{name:'Save new rules version',exact:true}).count(),0);
   state.rulesFailure=false;await page.getByRole('button',{name:'Reload rules',exact:true}).click();await page.getByLabel('Private floor price (PKR)',{exact:true}).waitFor();
  });
 }finally{await browser?.close();const report={mode:'built-artifact-api-fixtures',visibleBrowser:true,liveDatabaseWrites:false,passed:results.filter(row=>row.status==='PASS').length,failed:results.filter(row=>row.status==='FAIL').length,results};fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,failed:report.failed}));if(report.failed)process.exitCode=1;}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
