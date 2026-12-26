// Automated valuation: what a property for sale may be worth today, from the price per sq ft of similar published listings.
// These are asking prices, not recorded sale prices, so it is a guide only. No outside service is called.
import { areaSqFt, localityOf } from './property-filters';
import { roadPositions } from './property-fields';

type ValuationListing = { id: string; type?: string; purpose?: string; price: number; area?: number; unit?: string; city?: string; locality?: string; insights?: Record<string, unknown> };
export type Valuation = { value: number; low: number; high: number; count: number; place: string };
export const valuationMinimum = 3;

const valuationRec = (p: ValuationListing) => p as unknown as Parameters<typeof areaSqFt>[0];
const valuationSame = (a: unknown, b: unknown) => { const x = String(a ?? '').trim().toLowerCase(); return !!x && x === String(b ?? '').trim().toLowerCase(); };
// The value at a share of the way through a sorted list, between the two nearest entries.
const valuationAt = (sorted: number[], share: number) => {
  const at = (sorted.length - 1) * share, below = Math.floor(at);
  return sorted[below] + (sorted[Math.min(below + 1, sorted.length - 1)] - sorted[below]) * (at - below);
};

// '' when the seller has not said whether it is on a main road or inside the village.
export const roadPositionOf = (p: ValuationListing) => roadPositions.find(x => valuationSame(x, p.insights?.roadPosition)) || '';

// Listings of the same type for sale in the same locality are used, or in the whole city when the locality has too few.
// The property itself is never counted. Null when there are not enough to compare.
// With a road position, only listings in that position are compared; without one, all of them.
export function estimateValue(property: ValuationListing, listings: ValuationListing[], position = roadPositionOf(property)): Valuation | null {
  const sqft = areaSqFt(valuationRec(property));
  if (property.purpose === 'Rent' || !(sqft > 0)) return null;
  const inCity = listings.filter(o => o.id !== property.id && o.purpose !== 'Rent' && o.price > 0 && valuationSame(o.type, property.type) && valuationSame(o.city, property.city) && (!position || roadPositionOf(o) === position));
  const rates = (list: ValuationListing[]) => list.map(o => o.price / areaSqFt(valuationRec(o))).filter(v => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  const locality = localityOf(valuationRec(property));
  let place = String(locality || ''), found = rates(inCity.filter(o => valuationSame(localityOf(valuationRec(o)), locality)));
  if (found.length < valuationMinimum) { place = String(property.city || ''); found = rates(inCity); }
  if (found.length < valuationMinimum) return null;
  // Rounded to the nearest thousand: a closer figure would look more certain than it is.
  const worth = (share: number) => Math.round(valuationAt(found, share) * sqft / 1000) * 1000;
  return { value: worth(0.5), low: worth(0.25), high: worth(0.75), count: found.length, place };
}
