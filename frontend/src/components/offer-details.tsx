"use client";

import { useEffect, useState } from 'react';
import type { OfferRecord } from '@/types/marketplace';
import { formatMoney, formatOfferStatus } from '@/services/marketplace-api';
import { offerTimeRemaining } from '@/lib/offer-presentation';

export function OfferCountdown({ offer }: { offer: OfferRecord }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { setNow(Date.now()); const timer = setInterval(() => setNow(Date.now()),1000); return () => clearInterval(timer); },[]);
  if (!['pending','countered','accepted'].includes(offer.status)) return null;
  const remaining = now === null ? null : Date.parse(offer.expiresAt) - now;
  const urgent = remaining !== null && Number.isFinite(remaining) && remaining > 0 && remaining < 2 * 60 * 60 * 1000;
  return <p className={`offer-countdown${urgent ? ' urgent' : ''}`}><span>Time remaining: </span><time dateTime={offer.expiresAt}>{now === null ? 'Loading timer…' : offerTimeRemaining(offer.expiresAt,now)}</time></p>;
}

export function OfferStatusBadge({ offer }: { offer: OfferRecord }) {
  return <span className="status">{formatOfferStatus(offer.status)}{offer.maxRounds ? ` · Round ${offer.roundNo} of ${offer.maxRounds}` : ''}</span>;
}

export function OfferHistory({ offer }: { offer: OfferRecord }) {
  return <section className="panel order-history"><h2>Offer history</h2>
    {offer.events?.length ? <>
      {offer.events.some(event=>event.source==='snapshot') && <p>Earlier negotiation events were not recorded. A snapshot shows the stored offer record.</p>}
      <ol>{offer.events.map(event=><li key={event.eventId}>
        <strong>{event.action === 'countered' ? `${event.actor === 'buyer' ? 'Buyer' : 'Vendor'} counter` : event.action === 'created' ? 'Offer submitted' : formatOfferStatus(event.status)}</strong>
        <span>{formatMoney(event.amount,offer.currency)} · Round {event.roundNo} · {event.actor === 'system' ? 'System' : event.actor === 'buyer' ? 'Buyer' : 'Vendor'}</span>
        <time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString('en-PK')}</time>
        {event.source==='snapshot' && <small>Stored record snapshot</small>}
      </li>)}</ol>
    </> : <p>Historical negotiation events are unavailable on this server.</p>}
  </section>;
}

export function OfferCard({ offer, open }: { offer: OfferRecord; open: () => void }) {
  return <article className="offer-record-card panel">
    <div className="title-row"><div><small>{offer.offerNumber} · {new Date(offer.createdAt).toLocaleDateString('en-PK')}</small><h2>{offer.productName}</h2><p>{offer.vendorName}</p></div><OfferStatusBadge offer={offer} /></div>
    <div className="offer-price-row"><p>Listed <strong>{formatMoney(offer.listedPrice,offer.currency)}</strong></p><p>Buyer offer <strong>{formatMoney(offer.offeredPrice,offer.currency)}</strong></p>{offer.counterPrice != null && <p>Vendor counter <strong>{formatMoney(offer.counterPrice,offer.currency)}</strong></p>}</div>
    <OfferCountdown offer={offer} /><button type="button" onClick={open}>View offer and history</button>
  </article>;
}
