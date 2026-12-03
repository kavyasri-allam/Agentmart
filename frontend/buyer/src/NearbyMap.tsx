import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, PanResponder, Platform, Pressable, StyleSheet, View } from 'react-native';
import { AppText as Text } from './AppText';
import { planningRequest, type PlanningFeature } from './master-plan/api';
import GoogleFrame from './GoogleFrame';
import { categoryInfo, distanceText, streetViewPanoUrl, streetViewUrl, type Place } from './nearby';
import { mapView, MAX_ZOOM, MIN_ZOOM, pinColor, TILE, tileCredit, googleCredit, googleMapsKey, googleTileTemplate } from './nearby-map';
import { colors, styles as s } from './theme';

const HEIGHT = 360, MAX_PINS = 60, PIN = 28;
const agent = 'AgentMart/1.0 (property listing app)';
// Google Maps (the free embed, no key): the map is shown at the property's position and zoom, and the ring and landmark pins are laid over it with the same map maths.
// The embed cannot be dragged, so zooming is done with the + and − buttons. With a Map Tiles key the app draws Google's tiles itself instead.
const googleEmbedUrl = (lat: number, lon: number, zoom: number) => `https://www.google.com/maps/embed?origin=mfe&pb=!1m3!2m1!1s${lat},${lon}!6i${zoom}!3m1!1sen`;
const open = (url: string) => { void Linking.openURL(url).catch(() => undefined); };

type Props = { latitude: number; longitude: number; radius: number; places: Place[]; selectedId: string | null; onSelect: (id: string | null) => void };

// Landmarks as pins on an OpenStreetMap background, centred on the property, with a ring for the chosen distance.
export default function NearbyMap({ latitude, longitude, radius, places, selectedId, onSelect }: Props) {
  const [width, setWidth] = useState(0), [tileFailed, setTileFailed] = useState(false);
  const [zoomBy, setZoomBy] = useState(0), [pan, setPan] = useState({ x: 0, y: 0 }), [google, setGoogle] = useState<string | undefined>();
  const showGoogle = !googleMapsKey;
  // Tapping empty map asks APCRDA which plot is there, and shows its CRDA plot code.
  type Lookup = { x: number; y: number; state: 'loading' | 'found' | 'none' | 'error'; code?: string; note?: string; rows?: [string, string][] };
  const [lookup, setLookup] = useState<Lookup | null>(null), lookupId = useRef(0);
  const identify = (x: number, y: number) => {
    if (!view) return;
    const id = ++lookupId.current, { latitude: lat, longitude: lon } = view.coords(x, y);
    onSelect(null); setLookup({ x, y, state: 'loading' });
    planningRequest({ action: 'identify', layer: 'plots', lat, lon }).then(result => {
      if (id !== lookupId.current) return;
      const withCode = result.features.find((feature: PlanningFeature) => String(feature.properties?.plot_code ?? '').trim());
      const p = withCode?.properties;
      if (!p) {
        // Roads, reserved land and the like have a land-use zone but no plot code.
        const zone = result.features[0]?.properties, use = zone?.lu_desc ? String(zone.lu_desc) : '';
        setLookup({ x, y, state: 'none', note: use ? `No CRDA plot code here. APCRDA lists this spot as: ${use}${zone?.village ? ` (${zone.village})` : ''}.` : undefined });
        return;
      }
      const rows = ([['Plot number', p.plot_no], ['Village', p.village || p.lpsvillage], ['Survey number', p.rs_no], ['Land use', p.lu_desc], ['Area (sq yd)', p.extn_sqyrd]] as [string, unknown][])
        .filter(([, value]) => value !== null && value !== undefined && value !== '').map(([label, value]) => [label, String(value)] as [string, string]);
      setLookup({ x, y, state: 'found', code: String(p.plot_code).trim(), rows });
    }).catch(() => { if (id === lookupId.current) setLookup({ x, y, state: 'error' }); });
  };
  // A new view (zoom, drag, other radius) moves the map under the marker, so the old answer is cleared.
  useEffect(() => { lookupId.current++; setLookup(null); }, [latitude, longitude, radius, zoomBy, pan]);
  // With a Google Maps key the background is Google's map; if Google cannot be reached the default map is used instead.
  useEffect(() => { if (googleMapsKey) googleTileTemplate().then(setGoogle).catch(() => setGoogle(undefined)); }, []);
  const view = useMemo(() => (width > 0 ? mapView({ latitude, longitude, radius, width, height: HEIGHT, zoomBy, panX: pan.x, panY: pan.y, template: google }) : null), [latitude, longitude, radius, width, zoomBy, pan, google]);
  // Zooming keeps the middle of the map fixed, so the drag offset grows or shrinks with the zoom.
  const zoomTo = (delta: number) => {
    if (!view) return;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom + delta)), scale = 2 ** (zoom - view.zoom);
    if (zoom === view.zoom) return;
    setZoomBy(value => value + (zoom - view.zoom)); setPan(value => ({ x: value.x * scale, y: value.y * scale }));
  };
  const zoomRef = useRef(zoomTo); zoomRef.current = zoomTo;
  const start = useRef({ x: 0, y: 0 }), current = useRef(pan), locked = useRef(false); current.current = pan; locked.current = showGoogle;
  useEffect(() => { if (showGoogle) setPan({ x: 0, y: 0 }); }, [showGoogle]);
  const drag = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_event, g) => !locked.current && Math.abs(g.dx) + Math.abs(g.dy) > 6,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { start.current = current.current; },
    onPanResponderMove: (_event, g) => setPan({ x: start.current.x - g.dx, y: start.current.y - g.dy }),
  })).current;
  // Web: the wheel and trackpad pinch zoom only this map. A non-passive listener is needed to stop the browser zooming or scrolling the whole page.
  const box = useRef<unknown>(null), lastWheel = useRef(0);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = box.current as unknown as HTMLElement | null;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      // Plain scrolling must scroll the page; only Ctrl/Cmd + wheel (and trackpad pinch) zooms the map.
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const now = Date.now();
      if (now - lastWheel.current < 200) return;
      lastWheel.current = now; zoomRef.current(event.deltaY < 0 ? 1 : -1);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);
  // A new distance or property starts again at the zoom that fits the ring.
  useEffect(() => { setZoomBy(0); setPan({ x: 0, y: 0 }); }, [latitude, longitude, radius]);
  const home = view ? view.point(latitude, longitude) : { x: 0, y: 0 };
  const zoomButton = (label: string, icon: 'add' | 'remove', delta: number, disabled: boolean, top: number) => <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={() => zoomTo(delta)} style={[st.zoom, { top }, disabled && { opacity: 0.4 }]}><Ionicons name={icon} size={22} color={colors.ink} /></Pressable>;
  const selected = places.find(place => place.id === selectedId) || null;
  const pins = places.slice(0, MAX_PINS);
  if (selected && !pins.includes(selected)) pins.push(selected);

  return <View style={st.wrap}>
    <View accessibilityLabel="Map of nearby landmarks" ref={box as never} style={[st.map, { touchAction: 'none' } as object]} {...drag.panHandlers} onLayout={event => setWidth(Math.round(event.nativeEvent.layout.width))}>
      {view && <>
        {showGoogle ? <GoogleFrame url={googleEmbedUrl(latitude, longitude, view.zoom)} /> : view.tiles.map(tile => <Image key={tile.key} accessible={false} resizeMode="stretch" onError={() => setTileFailed(true)}
          source={Platform.OS === 'web' ? { uri: tile.url } : { uri: tile.url, headers: { 'User-Agent': agent } }}
          style={{ position: 'absolute', left: tile.left, top: tile.top, width: TILE, height: TILE }} />)}
        <Pressable accessibilityRole="button" accessibilityLabel="Tap the map to find the CRDA plot number" onPress={event => { const p = tapPoint(event); if (p) identify(p.x, p.y); }} style={StyleSheet.absoluteFill} />
        <View pointerEvents="none" style={[st.ring, { width: view.ringRadiusPx * 2, height: view.ringRadiusPx * 2, borderRadius: view.ringRadiusPx, left: home.x - view.ringRadiusPx, top: home.y - view.ringRadiusPx }]} />
        {pins.filter(place => place.id !== selectedId).map(place => <Pin key={place.id} place={place} view={view} width={width} selected={false} onSelect={onSelect} />)}
        <View accessibilityLabel="This property" style={[st.home, { left: home.x - 17, top: home.y - 17 }]}><Ionicons name="home" size={18} color="white" /></View>
        {selected && <Pin place={selected} view={view} width={width} selected onSelect={onSelect} />}
        {lookup && <View pointerEvents="none" style={[st.tap, { left: lookup.x - 7, top: lookup.y - 7 }]} />}
        {zoomButton('Zoom in', 'add', 1, view.zoom >= MAX_ZOOM, 10)}
        {zoomButton('Zoom out', 'remove', -1, view.zoom <= MIN_ZOOM, 56)}
        {(zoomBy !== 0 || pan.x !== 0 || pan.y !== 0) && <Pressable accessibilityRole="button" accessibilityLabel="Reset map" onPress={() => { setZoomBy(0); setPan({ x: 0, y: 0 }); }} style={[st.zoom, { top: 102 }]}><Ionicons name="locate" size={20} color={colors.ink} /></Pressable>}
      </>}
    </View>
    {tileFailed && <Text style={s.location}>The map background could not load. Pins are still placed by distance from the property.</Text>}
    {lookup && <View style={st.plot} accessibilityLiveRegion="polite">
      {lookup.state === 'loading' && <Text style={s.location}>Looking up the CRDA plot…</Text>}
      {lookup.state === 'none' && <Text style={s.location}>{lookup.note || 'No CRDA plot found at that spot. Try tapping inside a plot.'}</Text>}
      {lookup.state === 'error' && <Text style={s.location}>Could not reach APCRDA. Try again.</Text>}
      {lookup.state === 'found' && <>
        <Text style={st.title}>CRDA plot code: {lookup.code}</Text>
        {lookup.rows?.map(([label, value]) => <Text key={label} style={s.location}>{label}: {value}</Text>)}
      </>}
    </View>}
    {selected
      ? <View style={st.callout}>
        <View style={st.calloutTop}>
        <View style={[st.dot, { backgroundColor: pinColor(selected.category) }]}><Ionicons name={categoryInfo(selected.category).icon as 'school-outline'} size={18} color="white" /></View>
        <View style={{ flex: 1 }}><Text style={st.title}>{selected.name}</Text><Text style={s.location}>{categoryInfo(selected.category).label.replace(/s$/, '')} · {distanceText(selected.distanceM)} away</Text></View>
        </View>
        <View style={st.calloutActions}>
        <Pressable accessibilityRole="link" accessibilityLabel={`Open ${selected.name} in Google Maps`} onPress={() => open(streetViewUrl(selected))} style={s.chip}><Text style={s.chipText}>Google Maps</Text></Pressable>
        <Pressable accessibilityRole="link" accessibilityLabel={`Open Street View of ${selected.name}`} onPress={() => open(streetViewPanoUrl(selected))} style={s.chip}><Text style={s.chipText}>Street View</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close details" onPress={() => onSelect(null)} style={st.close}><Ionicons name="close" size={18} color={colors.muted} /></Pressable>
        </View>
      </View>
      : <Text style={s.location}>Tap a pin for details, or tap the map for its CRDA plot number. {showGoogle ? 'Use + and − to zoom; this map cannot be dragged.' : 'Use + and − or drag the map to look closer (Ctrl + scroll also zooms).'} The ring marks {radius / 1000} km from the property{places.length > MAX_PINS ? `; the nearest ${MAX_PINS} places are pinned` : ''}.</Text>}
    {showGoogle ? <Text style={st.credit}>Map data © Google</Text> : <Pressable accessibilityRole="link" onPress={() => open('https://www.openstreetmap.org/copyright')}><Text style={st.credit}>{google ? googleCredit : tileCredit}</Text></Pressable>}
  </View>;
}

// Where a tap landed inside the map, in map pixels. Native gives locationX/Y; the web gives the click's page position.
function tapPoint(event: { nativeEvent: unknown; currentTarget: unknown }) {
  const e = event.nativeEvent as { locationX?: number; locationY?: number; clientX?: number; clientY?: number };
  if (Platform.OS === 'web') {
    const node = event.currentTarget as unknown as { getBoundingClientRect?: () => { left: number; top: number } } | null, rect = node?.getBoundingClientRect?.();
    if (rect && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) return { x: e.clientX! - rect.left, y: e.clientY! - rect.top };
    return null;
  }
  return Number.isFinite(e.locationX) && Number.isFinite(e.locationY) ? { x: e.locationX!, y: e.locationY! } : null;
}

function Pin({ place, view, width, selected, onSelect }: { place: Place; view: NonNullable<ReturnType<typeof mapView>>; width: number; selected: boolean; onSelect: (id: string | null) => void }) {
  const { x, y } = view.point(place.lat, place.lon);
  if (x < -PIN || y < -PIN || x > width + PIN || y > HEIGHT + PIN) return null;
  const size = selected ? PIN + 8 : PIN;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${place.name}, ${distanceText(place.distanceM)}`} accessibilityState={{ selected }} hitSlop={6}
    onPress={() => onSelect(selected ? null : place.id)}
    style={[st.pin, { left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: size / 2, backgroundColor: pinColor(place.category), zIndex: selected ? 5 : 2 }, selected && st.pinOn]}>
    <Ionicons name={categoryInfo(place.category).icon as 'school-outline'} size={selected ? 20 : 15} color="white" />
  </Pressable>;
}

const st = StyleSheet.create({
  tap: { position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: '#dc2626', borderWidth: 2, borderColor: 'white' },
  plot: { gap: 2, backgroundColor: colors.soft, borderRadius: 10, padding: 12 },
  wrap: { gap: 8 },
  map: { height: HEIGHT, borderRadius: 12, overflow: 'hidden', backgroundColor: '#e3e9f0', borderWidth: 1, borderColor: colors.line },
  ring: { position: 'absolute', borderWidth: 2, borderColor: colors.green, backgroundColor: 'rgba(30,90,168,0.08)' },
  zoom: { position: 'absolute', right: 10, width: 38, height: 38, borderRadius: 19, backgroundColor: 'white', borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', zIndex: 10 },
  home: { position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: colors.deep, borderWidth: 3, borderColor: 'white', alignItems: 'center', justifyContent: 'center', zIndex: 4 },
  pin: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'white' },
  pinOn: { borderColor: colors.deep, borderWidth: 3 },
  callout: { gap: 10, backgroundColor: colors.soft, borderRadius: 12, padding: 10 },
  calloutTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  calloutActions: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  dot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  credit: { color: colors.muted, fontSize: 11 },
});
