"use client";

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { OfferRecord, VendorOfferRules } from '@/types/marketplace';
import { vendorOffers, vendorDecideOffer, vendorOfferRules, saveVendorOfferRules, vendorError } from '@/services/vendor-api';
import { formatMoney, formatOfferStatus } from '@/services/marketplace-api';
import { counterValidation } from '@/lib/offer-presentation';
import { OfferCountdown, OfferHistory, OfferStatusBadge } from './offer-details';
import { useFormNotifications } from '@/context/notification-context';

export function VendorOfferManager({vendorId,role}: {vendorId: string;role: string}) {
  const {showErrors,dismissErrors}=useFormNotifications();
  const canWrite=['owner','manager','staff'].includes(role); const canManage=['owner','manager'].includes(role);
  const [rows,setRows]=useState<OfferRecord[]>([]); const [status,setStatus]=useState(''); const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true); const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
  const [more,setMore]=useState(false); const [loadingMore,setLoadingMore]=useState(false); const [history,setHistory]=useState<string | null>(null);
  const [amounts,setAmounts]=useState<Record<string,string>>({}); const [counterErrors,setCounterErrors]=useState<Record<string,string>>({});
  const [rules,setRules]=useState<VendorOfferRules | null>(null); const [rulesError,setRulesError]=useState(''); const [rulesLoading,setRulesLoading]=useState(false);
  const [floor,setFloor]=useState(''); const [auto,setAuto]=useState(''); const [saved,setSaved]=useState(false);
  const [now,setNow]=useState<number | null>(null);
  const generation=useRef(0); const writing=useRef(false); const live=useRef(true);
  useEffect(()=>{live.current=true;const stop=()=>{live.current=false;generation.current++;};return stop;},[]);
  useEffect(()=>{
    const current=++generation.current;setLoading(true);setError('');setLoadingMore(false);
    vendorOffers(vendorId,status || undefined).then(value=>{if(current===generation.current){setRows(value);setMore(value.length===20);}})
      .catch(reason=>{if(current===generation.current)setError(vendorError(reason));}).finally(()=>{if(current===generation.current)setLoading(false);});
    const stop=()=>{generation.current++;};return stop;
  },[vendorId,status,revision]);
  useEffect(()=>{
    if(!canManage)return;let current=true;setRulesLoading(true);setRulesError('');
    vendorOfferRules(vendorId).then(value=>{if(current){setRules(value);setFloor(value.floorPrice?.toString() || '');setAuto(value.autoAcceptPrice?.toString() || '');}})
      .catch(reason=>{if(current){setRules(null);setRulesError(vendorError(reason));}}).finally(()=>{if(current)setRulesLoading(false);});
    return ()=>{current=false;};
  },[vendorId,canManage,revision]);
  useEffect(()=>{
    if(!rows.some(offer=>['pending','countered'].includes(offer.status)))return;
    setNow(Date.now());
    const timer=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>window.clearInterval(timer);
  },[rows]);
  async function decide(offer: OfferRecord, action: 'accept'|'counter'|'reject') {
    if(writing.current)return;
    if(action==='counter') {const invalid=counterValidation(amounts[offer.offerId] || '',offer,'vendor');setCounterErrors(previous=>({...previous,[offer.offerId]:invalid || ''}));if(invalid){showErrors(invalid);return;}}
    writing.current=true;setBusy(true);setError('');dismissErrors();
    try {await vendorDecideOffer(vendorId,offer.offerId,action,action==='counter'?Number(amounts[offer.offerId]):undefined,offer.updatedAt);}
    catch(reason){if(live.current)setError(vendorError(reason));}
    finally {
      // Read fresh authority after successful and rejected transitions, including expiry.
      try {const refreshed=await vendorOffers(vendorId,status || undefined);if(live.current){setRows(refreshed);setMore(refreshed.length===20);}}
      catch(reason){if(live.current){setRows([]);setError(vendorError(reason));}}
      writing.current=false;if(live.current)setBusy(false);
    }
  }
  async function loadMore() {
    if(loadingMore || !rows.length)return;const current=generation.current;setLoadingMore(true);
    try {const next=await vendorOffers(vendorId,status || undefined,rows.at(-1)!.offerId);if(current===generation.current){const unseen=next.filter(row=>!rows.some(old=>old.offerId===row.offerId));setRows(previous=>[...previous,...unseen]);setMore(next.length===20 && !!unseen.length);}}
    catch(reason){if(current===generation.current)setError(vendorError(reason));}finally{if(current===generation.current)setLoadingMore(false);}
  }
  async function saveRules(event: FormEvent) {
    event.preventDefault();if(!rules || writing.current)return;
    const price=(raw:string)=>!raw.trim() || (/^(?:\d+|\d*\.\d{1,2})$/.test(raw) && Number(raw)>0 && Number(raw)<=10_000_000);
    if(!price(floor) || !price(auto) || (floor && auto && Number(floor)>Number(auto))){const message='Use positive PKR amounts; auto-accept must be at least the floor. Leave blanks for manual review.';setRulesError('');showErrors(message,event.currentTarget);return;}
    dismissErrors();
    writing.current=true;setBusy(true);setRulesError('');setSaved(false);
    try {await saveVendorOfferRules(vendorId,rules.version,floor.trim()?Number(floor):null,auto.trim()?Number(auto):null);if(live.current){setSaved(true);setRevision(value=>value+1);}}
    catch(reason){if(live.current)setRulesError(vendorError(reason));}
    finally{writing.current=false;if(live.current)setBusy(false);}
  }
  return <div className="controlled-offers"><div className="title-row"><div><p className="eyebrow">VENDOR NEGOTIATIONS</p><h1>Customer offers</h1><p>Review buyer proposals, respond manually and track every round.</p></div><button type="button" disabled={busy} onClick={()=>setRevision(value=>value+1)}>Refresh offers</button></div>
    {canManage && <section className="panel"><h2>Offer rules</h2><p>PKR thresholds apply to new offers across this store. Existing offers keep their rules version. Blank thresholds send all offers for manual review.</p>
      {rulesLoading?<p role="status">Loading private rules…</p>:rules && <form noValidate onSubmit={saveRules}><p>Rules version: {rules.version || 'Unconfigured'} · Maximum {rules.maxRounds} rounds</p>
        <div className="offer-rule-fields"><label className="field"><span>Private floor price (PKR)</span><input aria-label="Private floor price (PKR)" inputMode="decimal" value={floor} disabled={busy} onChange={event=>setFloor(event.target.value)} /></label><label className="field"><span>Auto-accept from (PKR)</span><input aria-label="Auto-accept from (PKR)" inputMode="decimal" value={auto} disabled={busy} onChange={event=>setAuto(event.target.value)} /></label></div>
        <p>Manual review band: {floor?`from PKR ${floor}`:'any positive amount'}{auto?`, below PKR ${auto}`:', up to the listed price'}. Only configured rules can accept or decline automatically.</p>
        <button type="submit" className="primary" disabled={busy}>Save new rules version</button></form>}
      {rulesError && <div role="alert" className="error-state"><p>{rulesError}</p><button type="button" onClick={()=>{setRulesError('');setRevision(value=>value+1);}}>Reload rules</button></div>}{saved && <p role="status">New rules version saved.</p>}
    </section>}
    <div className="tabs order-filters" aria-label="Filter offers">{['','pending','countered','accepted','rejected','expired','withdrawn','converted'].map(value=><button type="button" key={value} className={status===value?'on':''} aria-pressed={status===value} disabled={busy} onClick={()=>{setStatus(value);setRows([]);}}>{value?formatOfferStatus(value):'All'}</button>)}</div>
    {error && <p role="alert" className="error-state">{error}</p>}
    {loading?<p role="status">Loading offers…</p>:!error && !rows.length?<section className="panel"><h2>No offers found</h2><p>Customer proposals will appear here.</p></section>:<div className="controlled-offer-list">{rows.map(offer=>{
      const deadline=Date.parse(offer.expiresAt);
      const expired=now===null || !Number.isFinite(deadline) || deadline<=now;
      return <article key={offer.offerId} className="panel offer-record-card"><div className="title-row"><div><small>{offer.offerNumber}</small><h2>{offer.productName}</h2></div><OfferStatusBadge offer={offer} /></div>
        <p>Rules version: {offer.ruleVersion ?? 'Legacy / manual review'}</p><div className="offer-price-row"><p>Listed <strong>{formatMoney(offer.listedPrice,offer.currency)}</strong></p><p>Buyer offer <strong>{formatMoney(offer.offeredPrice,offer.currency)}</strong></p>{offer.counterPrice != null && <p>Vendor counter <strong>{formatMoney(offer.counterPrice,offer.currency)}</strong></p>}</div>
        <OfferCountdown offer={offer} />{offer.customerMessage && <p>Customer note: {offer.customerMessage}</p>}
        <button type="button" aria-expanded={history===offer.offerId} onClick={()=>setHistory(history===offer.offerId?null:offer.offerId)}>View history</button>{history===offer.offerId && <OfferHistory offer={offer} />}
        {canWrite && ['pending','countered'].includes(offer.status) && <div className="order-actions">{offer.status==='pending' && <button type="button" className="primary" disabled={busy || expired} onClick={()=>void decide(offer,'accept')}>Accept offer</button>}<button type="button" disabled={busy || expired} onClick={()=>void decide(offer,'reject')}>Reject offer</button></div>}
        {canWrite && offer.status==='pending' && !!offer.maxRounds && offer.roundNo!<offer.maxRounds && <form className="offer-counter-form" noValidate onSubmit={event=>{event.preventDefault();void decide(offer,'counter');}}><label className="field"><span>Counter price for {offer.offerNumber} (PKR)</span><input aria-label={`Counter price for ${offer.offerNumber} (PKR)`} inputMode="decimal" value={amounts[offer.offerId] || ''} disabled={busy || expired} onChange={event=>setAmounts(previous=>({...previous,[offer.offerId]:event.target.value}))} aria-invalid={!!counterErrors[offer.offerId]} aria-describedby={counterErrors[offer.offerId] ? `vendor-counter-${offer.offerId}` : undefined} /></label>{counterErrors[offer.offerId] && <p id={`vendor-counter-${offer.offerId}`} className="sr-only">{counterErrors[offer.offerId]}</p>}<button type="submit" disabled={busy || expired}>Send counter</button></form>}
      </article>;
    })}</div>}
    {more && <button type="button" disabled={loadingMore || busy} onClick={()=>void loadMore()}>{loadingMore?'Loading more…':'Load more offers'}</button>}
  </div>;
}
