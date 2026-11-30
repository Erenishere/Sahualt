import type { OfferRecord } from '../types/marketplace';

export function offerTimeRemaining(expiresAt: string, now: number): string {
  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  if (!Number.isFinite(seconds)) return 'Expiry unavailable';
  if (!seconds) return 'Expiry time reached. Refresh to confirm status.';
  return `${String(Math.floor(seconds / 3600)).padStart(2,'0')}:${String(Math.floor(seconds / 60) % 60).padStart(2,'0')}:${String(seconds % 60).padStart(2,'0')}`;
}

export function counterValidation(raw: string, offer: OfferRecord, actor: 'buyer' | 'vendor'): string | null {
  const value = Number(raw);
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(raw) || !Number.isFinite(value) || value <= 0 || value > 10_000_000) return 'Enter a positive amount with at most two decimal places.';
  if (!offer.maxRounds || !offer.roundNo || offer.roundNo >= offer.maxRounds) return 'The counter-round limit has been reached.';
  if (value <= offer.offeredPrice) return 'The counter must exceed the current buyer offer.';
  if (actor === 'buyer' && (offer.counterPrice == null || value >= offer.counterPrice)) return 'Offer less than the vendor counter, or accept it.';
  if (actor === 'vendor' && value > offer.listedPrice) return 'The counter cannot exceed the listed price.';
  return null;
}
