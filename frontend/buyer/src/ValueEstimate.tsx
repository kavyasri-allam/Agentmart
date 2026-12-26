import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { roadPositions, typesWithRoadPosition } from '../../shared/property-fields';
import { estimateValue, roadPositionOf, valuationMinimum } from '../../shared/valuation';
import { AppText as Text } from './AppText';
import { money } from './components';
import type { BuyerListing } from './data/listings';
import { t } from './i18n';
import { useBuyer } from './state';
import { colors, themed } from './theme';

// Estimated value today of a property for sale, on its page.
export default function ValueEstimate({ property }: { property: BuyerListing }) {
  const { listings, live } = useBuyer();
  const found = useMemo(() => estimateValue(property, listings), [property, listings]);
  const position = roadPositionOf(property);
  // What this property's area would be worth at main-road prices and at inside-village prices.
  const byRoad = useMemo(() => typesWithRoadPosition.has(property.type) ? roadPositions.map(name => ({ name, result: estimateValue(property, listings, name) })) : [], [property, listings]);
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.title}>{t('Estimated value')}</Text>
    {found ? <>
      <Text style={s.value}>{money(found.value)}</Text>
      <Text style={s.text}>{t('Likely range: {low} to {high}', { low: money(found.low), high: money(found.high) })}</Text>
      <Text style={s.text}>{t('Asking price: {price}', { price: money(property.price) })}</Text>
      <Text style={s.small}>{t('Based on the price per sq ft of {count} similar listings in {place}.', { count: found.count, place: found.place })}</Text>
    </> : <Text style={s.text}>{t('Not enough similar listings nearby to estimate a value. At least {count} are needed.', { count: valuationMinimum })}</Text>}
    {byRoad.length > 0 && <>
      <Text style={s.small}>{position ? t('This property: {position}. Only listings in the same position are compared.', { position: t(position) }) : t('The seller has not said whether this is on a main road or inside the village, so the estimate mixes both.')}</Text>
      {byRoad.map(x => <Text key={x.name} style={s.text}>{t(x.name)}: {x.result ? money(x.result.value) : t('not enough listings')}</Text>)}
    </>}
    <Text style={s.small}>{t(live ? 'An automated estimate from asking prices, not from completed sales. It is not a valuation report.' : 'This uses fictional sample listings. It is not a real price.')}</Text>
  </View>;
}

const s = themed(() => StyleSheet.create({
  card: { gap: 6, backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.line, padding: 18 },
  title: { fontSize: 16, fontWeight: '800', color: colors.ink },
  value: { fontSize: 24, fontWeight: '800', color: colors.green },
  text: { fontSize: 14, lineHeight: 20, color: colors.ink },
  small: { fontSize: 11, lineHeight: 16, color: colors.muted },
}));
