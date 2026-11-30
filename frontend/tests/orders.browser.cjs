// Visible built-artifact verification with labelled API fixtures; no service or database mutations.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const web = 'http://127.0.0.1:3002', api = 'http://127.0.0.1:5273';
const root = path.resolve(__dirname, '..'), build = path.join(root, '.next-orders-preview');
const output = path.resolve(root, '../docs/uat/phase-two-orders/fixtures');
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const order = { orderId:id(1), orderNumber:'FIXTURE-ORDER-1', customerUserId:id(100), vendorId:id(2), vendorName:'Fixture store', status:'completed', paymentMethod:'cash_on_delivery', paymentStatus:'cod_due', currency:'PKR', subtotal:2000, discountTotal:200, deliveryTotal:150,total:1950,
  delivery:{name:'Fixture buyer',phone:'03001234567',addressLine1:'Fixture address',addressLine2:null,city:'Lahore',province:null,postalCode:null}, placedAt:'2026-11-01T10:00:00Z', updatedAt:'2026-11-05T10:00:00Z',
  items:[{orderItemId:id(3),listingId:id(4),productId:id(5),variantId:id(6),itemName:'Fixture cotton kurta',variantCode:'Old medium',sku:'SNAPSHOT-SKU',unitPrice:1000,currency:'PKR',quantity:2,discountTotal:200,lineTotal:1800}],
  events:['placed','confirmed','processing','shipped','completed'].map((status,n)=>({eventId:id(20+n),status,occurredAt:`2026-11-0${n+1}T10:00:00Z`,source:'live'})), shipment:{courier:'Fixture courier',trackingNumber:'FIXTURE-TRACK-1',updatedAt:'2026-11-04T10:00:00Z'},reviews:[],codCollectedAt:null };
const results=[];let browser;
async function check(name, options, run) {
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
  const state={rows:[structuredClone(order)],session:{userId:id(100),roles:['customer'],vendors:[]},cart:{revision:0,groups:[],savedItems:[]},requests:[],...options};
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===api){
      const headers={'access-control-allow-origin':web,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'};
      const reply=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
      if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
      const body=request.postData()?request.postDataJSON():null;state.requests.push({path:url.pathname,query:url.searchParams,method:request.method(),body});
      if(url.pathname.endsWith('/auth/me'))return reply(state.session||{},state.session?200:401);
      if(url.pathname==='/api/v1/cart')return reply(state.cart);
      if(url.pathname==='/api/v1/cart/merge'){
        state.cart.groups=[{vendorId:id(2),vendorName:'Fixture store',vendorSlug:'fixture-store',currency:'PKR',acceptedOfferId:null,promotionCode:null,pricingError:state.blocked?'This item is unavailable.':null,
          lines:body.items.map(item=>({...item,productId:id(5),vendorId:id(2),productName:'Fixture cotton kurta',vendorName:'Fixture store',vendorSlug:'fixture-store',variantLabel:'Current medium',imageId:null,unitPrice:3000,lineTotal:3000*item.quantity,availableStock:10,blockedReason:state.blocked?'This product is no longer available.':null,acceptedOfferId:null})),
          pricing:state.blocked?null:{subtotal:6000,discountTotal:0,deliveryTotal:0,total:6000,baseDeliveryFee:0,freeDeliveryThreshold:2500,promotionCode:null,fingerprint:'a'.repeat(64)}}];
        return route.fulfill({status:204,headers});
      }
      if(url.pathname==='/api/v1/orders'){
        if(state.failure)return reply({title:'Orders unavailable'},503);
        let rows=state.rows.filter(row=>!url.searchParams.get('status')||row.status===url.searchParams.get('status'));
        const before=url.searchParams.get('before');if(before)rows=rows.slice(rows.findIndex(row=>row.orderId===before)+1);
        return reply(rows.slice(0,Number(url.searchParams.get('limit')||20)));
      }
      const target=state.rows.find(row=>url.pathname.includes(row.orderId));
      if(url.pathname.startsWith('/api/v1/orders/')){
        if(state.detailGate)await state.detailGate;
        if(state.failure)return reply({title:'Order unavailable'},503);
        if(!target)return reply({},404);
        if(url.pathname.endsWith('/cancel')){target.status='cancelled';target.events.push({eventId:id(70),status:'cancelled',occurredAt:'2026-11-06T10:00:00Z',source:'live'});return route.fulfill({status:204,headers});}
        if(url.pathname.endsWith('/review')){target.reviews.push({reviewId:id(71),productId:target.items[0].productId,...body,createdAt:'2026-11-06T10:00:00Z'});return route.fulfill({status:204,headers});}
        return reply(target);
      }
      if(url.pathname===`/api/v1/vendors/${id(2)}/commerce/orders`)return reply(state.rows);
      if(url.pathname.endsWith('/cod-collection')){target.paymentStatus='paid';target.codCollectedAt='2026-11-06T10:00:00Z';return route.fulfill({status:204,headers});}
      return reply([]);
    }
    if(url.origin!==web)return route.fulfill({status:204,body:''});
    const isStatic=url.pathname.startsWith('/_next/static/'),directory=isStatic?path.join(build,'static'):path.join(root,'public');
    const file=path.resolve(directory,decodeURIComponent(isStatic?url.pathname.slice('/_next/static/'.length):url.pathname.slice(1)));
    if(file.startsWith(directory+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({contentType:({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
    if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(build,url.pathname==='/vendor/orders'?'server/app/vendor/orders.html':'server/app/index.html'))});
    return route.fulfill({status:404,body:''});
  });
  const page=await context.newPage();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
  try{await run({page,state,context});assert.deepEqual(errors,[]);results.push({name,status:'PASS'});console.log('PASS '+name);}
  catch(error){results.push({name,status:'FAIL',error:error.message});console.log('FAIL '+name+': '+error.message);await page.screenshot({path:path.join(output,'failure-'+name+'.png'),fullPage:true});}
  finally{await context.close();}
}
async function detail(page){await page.goto(web+'/orders/'+id(1));await page.getByRole('heading',{name:'FIXTURE-ORDER-1',exact:true}).waitFor();}
(async()=>{
  fs.mkdirSync(output,{recursive:true});browser=await chromium.launch({channel:'chrome',headless:false});
  try{
    await check('list-filtering-and-real-delivered-vocabulary',{},async({page,state})=>{
      await page.goto(web+'/orders');await page.getByRole('button',{name:'View order',exact:true}).waitFor();assert.equal(await page.locator('.order-cards img').count(),0);
      await page.getByRole('tab',{name:'Delivered',exact:true}).click();await page.getByRole('button',{name:'View order',exact:true}).waitFor();
      assert(state.requests.some(row=>row.path==='/api/v1/orders'&&row.query.get('status')==='completed'));assert.equal(await page.getByText('Completed',{exact:true}).count(),0);
    });
    await check('failure-is-never-an-empty-order-history',{failure:true},async({page,state})=>{
      await page.goto(web+'/orders');await page.getByRole('alert').waitFor();assert.equal(await page.getByRole('heading',{name:'No orders found',exact:true}).count(),0);
      await page.getByRole('button',{name:'Try again',exact:true}).waitFor();await page.waitForLoadState('networkidle');
      state.failure=false;await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByRole('button',{name:'View order',exact:true}).waitFor();
    });
    await check('historical-timestamps-tracking-and-unpaid-delivery',{},async({page})=>{
      await detail(page);assert.equal(await page.locator('.order-history li').count(),5);await page.getByText('FIXTURE-TRACK-1',{exact:true}).waitFor();
      await page.getByText('Delivered — COD payment outstanding',{exact:true}).waitFor();assert.equal(await page.getByText('COD collected',{exact:true}).count(),0);
      for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(output,`fixture-order-${width}.png`),fullPage:true});}
    });
    await check('legacy-snapshots-are-not-fabricated-full-history',{rows:[{...structuredClone(order),events:[{eventId:id(80),status:'completed',occurredAt:order.updatedAt,source:'snapshot'}]}]},async({page})=>{
      await detail(page);await page.getByText('Some earlier events were not recorded.',{exact:false}).waitFor();assert.equal(await page.locator('.order-history li').count(),1);
    });
    await check('cancel-confirmation-and-recorded-cancellation',{rows:[{...structuredClone(order),status:'placed',events:[order.events[0]]}]},async({page,state})=>{
      await detail(page);await page.getByRole('button',{name:'Cancel order',exact:true}).click();await page.getByRole('dialog').waitFor();assert(!state.requests.some(row=>row.path.endsWith('/cancel')));
      await page.getByRole('button',{name:'Keep order',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
      await page.getByRole('button',{name:'Cancel order',exact:true}).click();await page.getByRole('button',{name:'Confirm cancellation',exact:true}).click();
      await page.locator('.order-history li').filter({hasText:'Cancelled'}).waitFor();assert.equal(state.requests.filter(row=>row.path.endsWith('/cancel')).length,1);
    });
    await check('buy-again-uses-current-cart-prices-and-no-old-offer',{},async({page,state})=>{
      await detail(page);await page.getByRole('button',{name:'Buy again',exact:true}).click();await page.waitForURL(web+'/cart');await page.getByRole('button',{name:'Checkout this store'}).waitFor();
      const sent=state.requests.find(row=>row.path==='/api/v1/cart/merge').body.items[0];assert.deepEqual(sent,{listingId:id(4),quantity:2});assert.equal(state.cart.groups[0].pricing.total,6000);
    });
    await check('buy-again-retains-unavailable-lines-in-cart',{blocked:true},async({page})=>{
      await detail(page);await page.getByRole('button',{name:'Buy again',exact:true}).click();await page.waitForURL(web+'/cart');await page.getByText('This product is no longer available.',{exact:true}).waitFor();assert(await page.getByRole('button',{name:'Checkout this store'}).isDisabled());
    });
    await check('invoice-download-uses-snapshots-and-print-frame',{},async({page})=>{
      await detail(page);await page.getByRole('button',{name:'View invoice',exact:true}).click();await page.waitForURL(web+'/orders/'+id(1)+'/invoice');
      const invoice=page.frameLocator('iframe');await invoice.getByRole('heading',{name:'Order invoice',exact:true}).waitFor();await invoice.getByText('PKR 1,950.00',{exact:true}).waitFor();await invoice.getByText('SNAPSHOT-SKU',{exact:false}).waitFor();
      await page.locator('iframe').evaluate(frame=>{frame.contentWindow.print=()=>{frame.contentWindow.__printRequested=true;};});
      await page.getByRole('button',{name:'Print / Save PDF',exact:true}).click();assert(await page.locator('iframe').evaluate(frame=>frame.contentWindow.__printRequested));
      const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download invoice (HTML)',exact:true}).click();const download=await downloadPromise;await download.saveAs(path.join(output,'fixture-invoice.html'));assert(fs.readFileSync(path.join(output,'fixture-invoice.html'),'utf8').includes('PKR 1,950.00'));
      await page.screenshot({path:path.join(output,'fixture-invoice.png'),fullPage:true});
    });
    await check('delivered-only-review-submission-and-inline-validation',{},async({page,state})=>{
      await detail(page);await page.getByRole('button',{name:'Submit review',exact:true}).click();await page.getByText('Choose a rating.',{exact:true}).waitFor();
      await page.getByLabel('Rating for Fixture cotton kurta',{exact:true}).selectOption('5');await page.getByLabel('Your review of Fixture cotton kurta',{exact:true}).fill('Fixture delivered purchase review');await page.getByRole('button',{name:'Submit review',exact:true}).click();
      await page.getByText('Your rating: 5 out of 5',{exact:false}).waitFor();assert.equal(state.requests.filter(row=>row.path.endsWith('/review')).length,1);
    });
    await check('pending-order-does-not-offer-review',{rows:[{...structuredClone(order),status:'shipped'}]},async({page})=>{
      await detail(page);assert.equal(await page.getByRole('button',{name:'Submit review',exact:true}).count(),0);
    });
    const rows=Array.from({length:27},(_,n)=>({...structuredClone(order),orderId:id(200+n),orderNumber:`FIXTURE-PAGE-${n}`}));
    await check('pagination-keeps-older-orders-reachable',{rows},async({page,state})=>{
      await page.goto(web+'/orders');await page.getByRole('button',{name:'Load more orders',exact:true}).click();await page.locator('.order-cards article').nth(26).waitFor();assert(state.requests.some(row=>row.path==='/api/v1/orders'&&row.query.get('before')===id(219)));assert.equal(await page.getByRole('button',{name:'Load more orders',exact:true}).count(),0);
    });
    await check('private-invoice-requires-signin',{session:null},async({page,state})=>{
      await page.goto(web+'/orders/'+id(1)+'/invoice');await page.getByRole('heading',{name:'Sign in to view orders',exact:true}).waitFor();assert(!state.requests.some(row=>row.path.startsWith('/api/v1/orders')));
    });
    await check('vendor-cod-collection-needs-explicit-confirmation',{session:{userId:id(100),roles:['customer'],vendors:[{vendorId:id(2),displayName:'Fixture store',role:'owner'}]}},async({page,state})=>{
      await page.goto(web+'/vendor/orders');const button=page.getByRole('button',{name:'Record COD collection',exact:true});await button.waitFor();assert(await button.isDisabled());
      await page.getByLabel('I confirm the full COD amount was received.',{exact:true}).check();await button.click();await page.getByText('COD collected',{exact:true}).waitFor();assert.equal(state.requests.filter(row=>row.path.endsWith('/cod-collection')).length,1);
    });
  }finally{await browser?.close();const report={mode:'built-artifact-api-fixtures',visibleBrowser:true,liveDatabaseWrites:false,passed:results.filter(row=>row.status==='PASS').length,failed:results.filter(row=>row.status==='FAIL').length,results};fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,failed:report.failed}));if(report.failed)process.exitCode=1;}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
