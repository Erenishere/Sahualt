"use client";

import { useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react';
import type { OfferRecord } from '@/types/marketplace';
import { useSession } from '@/context/session-context';
import { useCart } from '@/context/cart-context';
import { acceptCounterOffer, counterOffer, formatMoney, formatOfferStatus, getOffer, listOffers, withdrawOffer } from '@/services/marketplace-api';
import { loginUrlFor } from '@/lib/route-policy';
import { counterValidation } from '@/lib/offer-presentation';
import { OfferCard, OfferCountdown, OfferHistory, OfferStatusBadge } from './offer-details';
import { useFormNotifications } from '@/context/notification-context';

const statuses=['','pending','countered','accepted','rejected','expired','withdrawn','converted'];
const reason=(error: unknown)=>error instanceof Error ? error.message : 'The offer could not be updated. Try again.';

export function CustomerOffers({header,navigate,offerId}: {header: ReactNode; navigate: (path: string)=>void; offerId?: string}) {
  const {showErrors,dismissErrors}=useFormNotifications();
  const {session,loading:sessionLoading}=useSession(); const cart=useCart();
  const [rows,setRows]=useState<OfferRecord[]>([]); const [offer,setOffer]=useState<OfferRecord | null>(null);
  const [loading,setLoading]=useState(true); const [loadError,setLoadError]=useState(''); const [actionError,setActionError]=useState('');
  const [status,setStatus]=useState(''); const [revision,setRevision]=useState(0); const [busy,setBusy]=useState(false);
  const [more,setMore]=useState(false); const [loadingMore,setLoadingMore]=useState(false);
  const [amount,setAmount]=useState(''); const [counterError,setCounterError]=useState('');
  const generation=useRef(0); const acting=useRef(false); const alive=useRef(true);
  useEffect(()=>{alive.current=true; const stop=()=>{alive.current=false;generation.current++;};return stop;},[]);
  useEffect(()=>{
    if(sessionLoading || !session) return;
    const current=++generation.current; setLoading(true); setLoadError(''); setLoadingMore(false); setMore(false);
    (offerId ? getOffer(offerId).then(value=>{if(current===generation.current)setOffer(value);}) : listOffers(status || undefined).then(value=>{if(current===generation.current){setRows(value);setMore(value.length===20);}}))
      .catch(error=>{if(current===generation.current)setLoadError(reason(error));})
      .finally(()=>{if(current===generation.current)setLoading(false);});
    const stop=()=>{generation.current++;};return stop;
  },[session,sessionLoading,offerId,status,revision]);
  // Expiry is decided by the server; only refresh the record when its deadline arrives.
  useEffect(()=>{
    if(loading || loadError) return;
    const deadlines=(offerId ? offer ? [offer] : [] : rows).filter(row=>['pending','countered','accepted'].includes(row.status)).map(row=>Date.parse(row.expiresAt)).filter(Number.isFinite);
    if(!deadlines.length) return;
    const timer=setTimeout(()=>setRevision(value=>value+1),Math.min(2_000_000_000,Math.max(5000,Math.min(...deadlines)-Date.now()+500)));
    return ()=>clearTimeout(timer);
  },[offerId,offer,rows,loading,loadError]);
  async function loadMore() {
    if(loadingMore || !rows.length)return; const current=generation.current; setLoadingMore(true); setLoadError('');
    try { const next=await listOffers(status || undefined,rows.at(-1)!.offerId); if(current!==generation.current)return;
      const unseen=next.filter(row=>!rows.some(old=>old.offerId===row.offerId));setRows(previous=>[...previous,...unseen]);setMore(next.length===20 && unseen.length>0);
      if(next.length && !unseen.length)setLoadError('Older offers could not be loaded. Refresh and try again.');
    } catch(error){if(current===generation.current)setLoadError(reason(error));} finally {if(current===generation.current)setLoadingMore(false);}
  }
  async function act(work: ()=>Promise<void>) {
    if(acting.current)return;acting.current=true;setBusy(true);setActionError('');dismissErrors();
    try {await work();} catch(error){if(alive.current){setActionError(reason(error));showErrors(reason(error));}}
    finally {acting.current=false;if(alive.current){setBusy(false);setRevision(value=>value+1);}}
  }
  function checkout(target: OfferRecord,accept: boolean) {
    void act(async()=>{
      if(accept) await acceptCounterOffer(target.offerId,target.updatedAt);
      await cart.setItem({listingId:target.listingId,quantity:1,acceptedOfferId:target.offerId});
      if(alive.current)navigate('/cart');
    });
  }
  function counter(event: FormEvent) {
    event.preventDefault();if(!offer)return;const error=counterValidation(amount,offer,'buyer');setCounterError(error || '');if(error){showErrors(error,event.currentTarget);return;}
    void act(async()=>{await counterOffer(offer,Number(amount));if(alive.current)setAmount('');});
  }
  if(sessionLoading)return <>{header}<main className="page"><p role="status">Loading your account…</p></main></>;
  if(!session)return <>{header}<main className="page"><section className="panel"><h1>Sign in to view offers</h1><p>Your negotiations belong to your account.</p><button className="primary" type="button" onClick={()=>navigate(loginUrlFor(offerId ? `/account/offers/${offerId}` : '/account/offers'))}>Sign in</button></section></main></>;
  const errors=<>{loadError && <div role="alert" className="error-state"><p>{loadError}</p><button type="button" onClick={()=>setRevision(value=>value+1)}>Try again</button></div>}{actionError && <span className="sr-only">{actionError}</span>}</>;
  if(offerId) {
    const expired=offer ? Date.parse(offer.expiresAt)<=Date.now() : false;
    const disabled=busy || cart.loading || cart.busy || expired;
    return <>{header}<main className="page narrow controlled-offers">
      <button type="button" className="text-action" onClick={()=>navigate('/account/offers')}>Back to My Offers</button>
      {errors}{loading ? <p role="status">Loading offer…</p> : loadError ? <h1>Offer unavailable</h1> : !offer ? <section className="panel"><h1>Offer not found</h1><p>This offer could not be found in your account.</p></section> : <>
        <div className="title-row"><div><p className="eyebrow">PRICE NEGOTIATION</p><h1>{offer.offerNumber}</h1><p>{offer.productName} · {offer.vendorName}</p></div><OfferStatusBadge offer={offer} /></div>
        <section className="panel"><h2>Current offer</h2><div className="offer-price-row"><p>Listed <strong>{formatMoney(offer.listedPrice,offer.currency)}</strong></p><p>Your offer <strong>{formatMoney(offer.offeredPrice,offer.currency)}</strong></p>{offer.counterPrice != null && <p>Vendor counter <strong>{formatMoney(offer.counterPrice,offer.currency)}</strong></p>}</div>
          <OfferCountdown offer={offer} />{offer.customerMessage && <p>Your note: {offer.customerMessage}</p>}
          <button type="button" onClick={()=>navigate(`/product/${offer.productId}?listingId=${offer.listingId}`)}>View product</button>
          <button type="button" disabled={busy} onClick={()=>setRevision(value=>value+1)}>Refresh status</button>
        </section>
        <OfferHistory offer={offer} />
        {offer.status==='accepted' && <section className="panel"><h2>Offer accepted</h2><p>The server checks the agreed price, stock and expiry again at checkout.</p><button type="button" className="primary" disabled={disabled} onClick={()=>checkout(offer,false)}>Use accepted offer in cart</button></section>}
        {offer.status==='countered' && <section className="panel"><h2>Respond to the vendor</h2><button type="button" className="primary" disabled={disabled} onClick={()=>checkout(offer,true)}>Accept counter and add to cart</button>
          {!!offer.maxRounds && offer.roundNo!<offer.maxRounds && <form className="offer-counter-form" noValidate onSubmit={counter}><label className="field"><span>Your counter (PKR)</span><input aria-label="Your counter (PKR)" inputMode="decimal" value={amount} disabled={disabled} onChange={event=>setAmount(event.target.value)} aria-invalid={!!counterError} aria-describedby={counterError?'buyer-counter-error':undefined} /></label>{counterError && <p id="buyer-counter-error" className="sr-only">{counterError}</p>}<button type="submit" disabled={disabled}>Send counter</button></form>}
          {!!offer.maxRounds && offer.roundNo!>=offer.maxRounds && <p>Counter-round limit reached. You can accept or withdraw.</p>}
        </section>}
        {['pending','countered'].includes(offer.status) && <section className="panel"><p>{offer.status==='pending' ? 'Awaiting the vendor response.' : 'You can withdraw this negotiation.'}</p><button type="button" disabled={busy || expired} onClick={()=>void act(()=>withdrawOffer(offer.offerId))}>Withdraw offer</button></section>}
        {['expired','rejected','withdrawn','converted'].includes(offer.status) && <section className="panel"><p>{offer.status==='converted'?'This offer has already been used for an order.':'This negotiation is closed.'}</p>{offer.status==='converted' && <button type="button" onClick={()=>navigate('/orders')}>View my orders</button>}</section>}
      </>}
    </main></>;
  }
  return <>{header}<main className="page controlled-offers"><div className="title-row"><div><p className="eyebrow">CUSTOMER NEGOTIATIONS</p><h1>My Offers</h1><p>Your offers, responses and negotiation history.</p></div><button type="button" onClick={()=>navigate('/search')}>Browse catalog</button></div>
    <div className="tabs order-filters" aria-label="Filter offers">{statuses.map(value=><button type="button" key={value} className={status===value?'on':''} aria-pressed={status===value} onClick={()=>{setStatus(value);setRows([]);setActionError('');}}>{value?formatOfferStatus(value):'All'}</button>)}</div>
    {errors}{loading?<p role="status">Loading offers…</p>:!loadError && !rows.length?<section className="panel empty-state"><h2>No offers found</h2><p>{status?'No offers match this status.':'Open an eligible product to submit an offer manually.'}</p></section>:!loading && <div className="controlled-offer-list">{rows.map(row=><OfferCard key={row.offerId} offer={row} open={()=>navigate(`/account/offers/${row.offerId}`)} />)}</div>}
    {more && <button type="button" disabled={loadingMore} onClick={()=>void loadMore()}>{loadingMore?'Loading more…':'Load more offers'}</button>}
  </main></>;
}
