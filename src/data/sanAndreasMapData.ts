export interface SanAndreasDistrict {
  id: string;
  name: string;
  city: 'Los Santos' | 'San Fierro' | 'Las Venturas' | 'Red County' | 'Flint County' | 'Whetstone' | 'Tierra Robada' | 'Bone County';
  saX: number;
  saY: number;
  description: string;
}

export const SAN_ANDREAS_REGIONS = [
  { id: 'all', label: 'Semua San Andreas', centerX: 0, centerY: 0, zoom: 1 },
  { id: 'ls', label: 'Los Santos', centerX: 1550, centerY: -1500, zoom: 2.2 },
  { id: 'sf', label: 'San Fierro', centerX: -2100, centerY: 450, zoom: 2.3 },
  { id: 'lv', label: 'Las Venturas', centerX: 1950, centerY: 1850, zoom: 2.2 },
  { id: 'county', label: 'Red & Bone County', centerX: 150, centerY: 450, zoom: 1.8 },
] as const;

export const SAN_ANDREAS_DISTRICTS: SanAndreasDistrict[] = [
  // Los Santos
  { id: 'mulholland', name: 'Mulholland & Vinewood Hills', city: 'Los Santos', saX: 1280, saY: -780, description: 'Kawasan perbukitan mewah di utara Los Santos.' },
  { id: 'rodeo', name: 'Rodeo & Richman', city: 'Los Santos', saX: 480, saY: -1350, description: 'Distrik butik eksklusif dan residensial elit barat LS.' },
  { id: 'santamaria', name: 'Santa Maria Beach', city: 'Los Santos', saX: 320, saY: -1950, description: 'Pesisir selatan dengan pemandangan laut dan dermaga.' },
  { id: 'downtown_ls', name: 'Downtown Los Santos', city: 'Los Santos', saX: 1480, saY: -1620, description: 'Pusat bisnis pencakar langit dan Pershing Square.' },
  { id: 'ganton', name: 'Ganton (Grove Street)', city: 'Los Santos', saX: 2450, saY: -1680, description: 'Kawasan hunian ikonik di timur Los Santos.' },
  { id: 'east_beach', name: 'East Beach & Las Colinas', city: 'Los Santos', saX: 2650, saY: -1250, description: 'Koridor tepi pantai timur dan perbukitan LS.' },
  { id: 'ocean_docks', name: 'Ocean Docks', city: 'Los Santos', saX: 2550, saY: -2450, description: 'Zona industri dan logistik pelabuhan selatan.' },

  // Red County, Flint County, Whetstone
  { id: 'dillimore', name: 'Dillimore', city: 'Red County', saX: 660, saY: -540, description: 'Kota kecil asri di utara perbukitan Vinewood.' },
  { id: 'palomino', name: 'Palomino Creek', city: 'Red County', saX: 2320, saY: 90, description: 'Desa tenang tepi danau di timur Red County.' },
  { id: 'montgomery', name: 'Montgomery', city: 'Red County', saX: 1320, saY: 360, description: 'Permukiman strategis persimpangan tengah San Andreas.' },
  { id: 'blueberry', name: 'Blueberry', city: 'Red County', saX: 220, saY: -120, description: 'Kawasan agrikultur di pusat peta San Andreas.' },
  { id: 'angel_pine', name: 'Angel Pine', city: 'Whetstone', saX: -2120, saY: -2420, description: 'Kota hutan pinus di kaki Gunung Chiliad.' },

  // San Fierro
  { id: 'paradiso', name: 'Paradiso & Juniper Hollow', city: 'San Fierro', saX: -2480, saY: 1050, description: 'Kawasan hunian lereng bukit dekat Gant Bridge.' },
  { id: 'calton', name: 'Calton Heights', city: 'San Fierro', saX: -2050, saY: 1120, description: 'Perumahan klasik dengan panorama teluk San Fierro.' },
  { id: 'financial_sf', name: 'Financial & Downtown SF', city: 'San Fierro', saX: -1750, saY: 820, description: 'Pusat perkantoran modern dan menara Point SF.' },
  { id: 'queens', name: 'Queens & Garcia', city: 'San Fierro', saX: -2220, saY: 320, description: 'Lingkungan urban strategis di jantung San Fierro.' },
  { id: 'doherty', name: 'Doherty', city: 'San Fierro', saX: -2020, saY: 180, description: 'Area komersial, garasi, dan stasiun Cranberry.' },
  { id: 'ocean_flats', name: 'Ocean Flats & Avispa', city: 'San Fierro', saX: -2580, saY: -320, description: 'Hunian tepi Samudra Pasifik dan lapangan golf.' },

  // Tierra Robada & Bone County
  { id: 'bayside', name: 'Bayside Marina', city: 'Tierra Robada', saX: -2350, saY: 2380, description: 'Kota pelabuhan tenang di ujung barat laut.' },
  { id: 'el_quebrados', name: 'El Quebrados', city: 'Tierra Robada', saX: -1480, saY: 2580, description: 'Permukiman utara dekat danau dan bukit pasir.' },
  { id: 'fort_carson', name: 'Fort Carson', city: 'Bone County', saX: -140, saY: 1080, description: 'Pusat aktivitas Bone County dekat bendungan Sherman.' },

  // Las Venturas
  { id: 'prickle_pine', name: 'Prickle Pine', city: 'Las Venturas', saX: 1380, saY: 2650, description: 'Kompleks hunian elit utara Las Venturas.' },
  { id: 'whitewood', name: 'Whitewood Estates', city: 'Las Venturas', saX: 1020, saY: 2050, description: 'Kawasan residensial modern di sisi barat LV.' },
  { id: 'the_strip', name: 'The Strip', city: 'Las Venturas', saX: 2080, saY: 1420, description: 'Koridor komersial dan resor paling bergengsi di LV.' },
  { id: 'roca_escalante', name: 'Roca Escalante', city: 'Las Venturas', saX: 2350, saY: 2480, description: 'Area bisnis dan residensial timur laut Las Venturas.' },
  { id: 'creek_lv', name: 'Creek & Pilgrim', city: 'Las Venturas', saX: 2620, saY: 1820, description: 'Kawasan ritel dan apartemen timur Las Venturas.' },
];

export function saCoordsToLatLng(saX: number, saY: number): { lat: number; lng: number } {
  const clampedX = Math.max(-3000, Math.min(3000, saX));
  const clampedY = Math.max(-3000, Math.min(3000, saY));
  return {
    lat: Number((clampedY / 60).toFixed(4)),
    lng: Number((clampedX / 60).toFixed(4)),
  };
}

export function latLngToSACoords(lat: number, lng: number): { saX: number; saY: number } {
  return {
    saX: Math.round(Math.max(-50, Math.min(50, lng)) * 60),
    saY: Math.round(Math.max(-50, Math.min(50, lat)) * 60),
  };
}

export function saCoordsToSvg(saX: number, saY: number): { x: number; y: number } {
  return {
    x: ((saX + 3000) / 6000) * 1000,
    y: ((3000 - saY) / 6000) * 1000,
  };
}

export function svgToSACoords(svgX: number, svgY: number): { saX: number; saY: number } {
  const clampedSvgX = Math.max(0, Math.min(1000, svgX));
  const clampedSvgY = Math.max(0, Math.min(1000, svgY));
  return {
    saX: Math.round((clampedSvgX / 1000) * 6000 - 3000),
    saY: Math.round(3000 - (clampedSvgY / 1000) * 6000),
  };
}

export function findNearestSADistrict(saX: number, saY: number): SanAndreasDistrict {
  let best = SAN_ANDREAS_DISTRICTS[0];
  let bestDist = Infinity;
  for (const d of SAN_ANDREAS_DISTRICTS) {
    const dx = d.saX - saX;
    const dy = d.saY - saY;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}
