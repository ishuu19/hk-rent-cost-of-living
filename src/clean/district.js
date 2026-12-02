// Resolve a listing to one of the 18 districts + a neighbourhood from the gazetteer (Map_Neighbourhood tab).
import { DISTRICTS } from '../config.js';

const ALIASES = {
  'central & western': 'Central and Western', 'central and western district': 'Central and Western', 'c&w': 'Central and Western',
  'wanchai': 'Wan Chai', 'eastern district': 'Eastern', 'southern district': 'Southern',
  'yau tsim mong district': 'Yau Tsim Mong', 'ytm': 'Yau Tsim Mong', 'kowloon city district': 'Kowloon City',
  'north district': 'North', 'islands district': 'Islands', 'outlying islands': 'Islands',
};

export function haversineKm(a, b) {
  const R = 6371, toR = x => x * Math.PI / 180;
  const dLat = toR(b.lat - a.lat), dLon = toR(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// A blank coordinate cell must be NaN, not 0 (0 puts the neighbourhood in the Atlantic and wrecks district centroids).
const coord = v => (v === '' || v == null ? NaN : Number(v));

export class Gazetteer {
  /** rows: [{neighbourhood, district, latitude, longitude}] */
  constructor(rows) {
    this.hoods = rows
      .filter(r => r.neighbourhood && r.district)
      .map(r => ({ id: String(r.neighbourhood_id || ''), name: r.neighbourhood.trim(), key: key(r.neighbourhood), district: r.district.trim(), lat: coord(r.latitude), lon: coord(r.longitude) }));
    this.byId = new Map(this.hoods.filter(h => h.id).map(h => [h.id, h]));
    this.byKey = new Map();
    for (const h of this.hoods) {
      this.byKey.set(h.key, h);
      for (const part of h.name.split('/')) this.byKey.set(key(part), h);
    }
    this.districtSet = new Set(DISTRICTS);
  }
  normDistrict(d) {
    if (!d) return null;
    const t = String(d).trim();
    if (this.districtSet.has(t)) return t;
    const a = ALIASES[t.toLowerCase()];
    if (a) return a;
    const hit = DISTRICTS.find(x => x.toLowerCase() === t.toLowerCase());
    return hit || null;
  }
  findHood(text) {
    if (!text) return null;
    const k = key(text);
    if (this.byKey.has(k)) return this.byKey.get(k);
    // longest gazetteer name contained in the text
    let best = null;
    for (const h of this.hoods) if (h.key.length >= 4 && k.includes(h.key) && (!best || h.key.length > best.key.length)) best = h;
    return best;
  }
  nearest(lat, lon) {
    let best = null, bd = Infinity;
    for (const h of this.hoods) {
      if (!Number.isFinite(h.lat)) continue;
      const d = haversineKm({ lat, lon }, h);
      if (d < bd) { bd = d; best = h; }
    }
    return best ? { ...best, km: bd } : null;
  }
  /** Order: lat/lon -> neighbourhood text -> district text -> slug text. */
  resolve({ lat, lon, neighbourhood, district, text, hoodId }) {
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      const n = this.nearest(lat, lon);
      if (n && n.km < 3) return { district: n.district, neighbourhood: n.name, method: 'latlon' };
    }
    const h = this.findHood(neighbourhood);
    const d = this.normDistrict(district);
    if (h && (!d || d === h.district)) return { district: h.district, neighbourhood: h.name, method: 'neighbourhood' };
    // the site's own area id (Midland / Centaline maps), used when the card's area name is not in the gazetteer
    const byId = hoodId ? this.byId.get(String(hoodId)) : null;
    if (byId && !d) return { district: byId.district, neighbourhood: neighbourhood || byId.name, method: 'area_id' };
    if (d) return { district: d, neighbourhood: h?.name ?? (neighbourhood || null), method: 'district' };
    const h2 = this.findHood(text);
    if (h2) return { district: h2.district, neighbourhood: h2.name, method: 'text' };
    // the card's area name is itself a district ("Yuen Long", "Tuen Mun", "Sai Kung ...")
    const dn = this.normDistrict(neighbourhood)
      || (neighbourhood ? DISTRICTS.find(x => String(neighbourhood).toLowerCase().startsWith(x.toLowerCase())) : null);
    if (dn) return { district: dn, neighbourhood: neighbourhood || null, method: 'district_name' };
    return { district: null, neighbourhood: neighbourhood || null, method: null };
  }
  centroid(name) {
    const h = this.findHood(name);
    return h ? { lat: h.lat, lon: h.lon, district: h.district, name: h.name } : null;
  }
}

function key(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9一-鿿]/g, '');
}
