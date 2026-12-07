import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  MapPin,
  Maximize2,
  MessageSquare,
  Minus,
  Navigation,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  findNearestSADistrict,
  latLngToSACoords,
  saCoordsToLatLng,
  saCoordsToSvg,
  SAN_ANDREAS_REGIONS,
  type SanAndreasDistrict,
  svgToSACoords,
} from '../data/sanAndreasMapData';
import {
  formatUSD,
  formatShortPinPrice,
  PROPERTY_TYPE_LABELS,
  type PropertyListing,
} from '../types';
import { PropertyImage } from './PropertyImage';
import { SanAndreasLocationSearch } from './SanAndreasLocationSearch';

interface InteractivePropertyMapProps {
  properties: PropertyListing[];
  selectedPropertyId: string | null;
  hoveredPropertyId: string | null;
  onSelectProperty: (property: PropertyListing | null) => void;
  onOpenDetail: (property: PropertyListing) => void;
  onOpenChat: (property: PropertyListing) => void;
  filterByViewport: boolean;
  onToggleViewportFilter: (enabled: boolean) => void;
  onBoundsChange?: (bounds: { north: number; south: number; east: number; west: number } | null) => void;
}

/**
 * Stylized vector cartography of GTA San Andreas (6000x6000 world units mapped to 1000x1000 SVG).
 * Top-left: Tierra Robada / Bayside (-3000, +3000) -> (0, 0)
 * Bottom-right: Ocean Docks Los Santos (+3000, -3000) -> (1000, 1000)
 */
function SanAndreasBaseCartography() {
  return (
    <g>
      {/* Ocean Background */}
      <rect x="0" y="0" width="1000" height="1000" fill="#183554" />

      {/* Subtle Ocean Bathymetry / Radar Grid */}
      <g stroke="#22476D" strokeWidth="0.8" opacity="0.6">
        {[166.7, 333.3, 500, 666.7, 833.3].map((pos) => (
          <g key={pos}>
            <line x1={pos} y1="0" x2={pos} y2="1000" />
            <line x1="0" y1={pos} x2="1000" y2={pos} />
          </g>
        ))}
      </g>

      {/* Main Landmass: Whetstone + Flint County + Red County + Los Santos */}
      <path
        d="M 62 560 L 145 535 L 265 510 L 340 485 L 440 455 L 555 430 L 660 440 L 765 450 L 895 470 L 955 530 L 965 655 L 955 820 L 930 925 L 820 935 L 705 930 L 580 870 L 450 845 L 355 835 L 250 930 L 115 925 L 70 810 L 55 685 Z"
        fill="#536E52"
        stroke="#2F4A38"
        strokeWidth="2"
      />

      {/* Northern Landmass: Tierra Robada + Bone County + Las Venturas */}
      <path
        d="M 70 85 L 180 65 L 320 70 L 460 110 L 590 85 L 730 55 L 895 65 L 945 140 L 940 315 L 915 415 L 780 420 L 650 385 L 510 375 L 390 365 L 300 325 L 210 285 L 145 250 L 75 215 Z"
        fill="#B59B72"
        stroke="#7D6846"
        strokeWidth="2"
      />

      {/* San Fierro Peninsula (West) */}
      <path
        d="M 48 295 L 165 280 L 235 320 L 255 420 L 230 520 L 135 555 L 55 530 L 42 415 Z"
        fill="#6A736A"
        stroke="#3F4840"
        strokeWidth="2"
      />

      {/* San Fierro Urban District Blocks */}
      <g fill="#7A828C" stroke="#5B636E" strokeWidth="1">
        <rect x="65" y="305" width="130" height="190" rx="6" />
        {/* SF Airport Runway protruding into Bay */}
        <polygon points="195,435 285,450 285,495 195,495" fill="#4A515B" />
        <line x1="205" y1="470" x2="275" y2="475" stroke="#CBD5E1" strokeWidth="1.5" strokeDasharray="4 3" />
      </g>

      {/* Mount Chiliad Elevation Contours (Whetstone SW) */}
      <g fill="#425C43" stroke="#314732" strokeWidth="1">
        <ellipse cx="135" cy="785" rx="68" ry="52" />
        <ellipse cx="132" cy="782" rx="45" ry="34" fill="#3B533C" />
        <ellipse cx="130" cy="780" rx="22" ry="16" fill="#334834" />
      </g>

      {/* Los Santos Urban Basin & Vinewood Ridge */}
      <g>
        {/* Vinewood / Mulholland Ridge */}
        <path
          d="M 540 615 Q 670 595 815 625 L 845 675 L 525 675 Z"
          fill="#63785B"
        />
        {/* Los Santos Metropolis */}
        <rect x="530" y="675" width="405" height="225" rx="8" fill="#7D838B" stroke="#5A6068" strokeWidth="1.2" />
        {/* Santa Maria Beach Sand Strip */}
        <path d="M 510 815 Q 580 845 660 855 L 660 872 Q 565 862 495 832 Z" fill="#D4C098" />
        {/* Los Santos International Airport */}
        <rect x="680" y="855" width="135" height="58" rx="4" fill="#4A515B" />
        <line x1="690" y1="884" x2="805" y2="884" stroke="#E2E8F0" strokeWidth="1.5" strokeDasharray="5 4" />
        {/* Ocean Docks Harbor */}
        <rect x="840" y="865" width="85" height="55" fill="#5D646E" />
      </g>

      {/* Las Venturas Urban Metropolis (NE) */}
      <g>
        <rect x="675" y="78" width="245" height="285" rx="10" fill="#8A8884" stroke="#615F5B" strokeWidth="1.2" />
        {/* The Strip Avenue */}
        <rect x="832" y="160" width="22" height="175" rx="3" fill="#475569" stroke="#F59E0B" strokeWidth="0.9" />
        {/* Las Venturas Airport */}
        <rect x="705" y="210" width="95" height="115" rx="4" fill="#4B5563" />
        <line x1="752" y1="220" x2="752" y2="315" stroke="#E2E8F0" strokeWidth="1.5" strokeDasharray="5 4" />
      </g>

      {/* Sherman Reservoir & Lake (Bone County / Tierra Robada) */}
      <path
        d="M 270 185 Q 345 160 415 195 Q 445 245 385 275 Q 315 270 265 230 Z"
        fill="#1E466E"
        stroke="#163554"
        strokeWidth="1.2"
      />

      {/* Major Highways & Bridges */}
      <g fill="none" stroke="#D97706" strokeWidth="2.2" strokeLinecap="round" opacity="0.85">
        {/* Gant Bridge (San Fierro -> Tierra Robada) */}
        <line x1="115" y1="295" x2="115" y2="215" stroke="#DC2626" strokeWidth="3" />
        {/* Garver Bridge (San Fierro -> Tierra Robada East) */}
        <line x1="215" y1="335" x2="295" y2="305" stroke="#94A3B8" strokeWidth="2.8" />
        {/* Red County - Los Santos - San Fierro Highway */}
        <path d="M 185 525 L 365 510 L 530 560 L 650 650 L 740 760" />
        {/* Panopticon / Red County -> Las Venturas */}
        <path d="M 650 650 L 745 450 L 820 350 L 845 145" />
        {/* Julius Thruway Ring around Las Venturas */}
        <rect x="688" y="92" width="220" height="258" rx="18" stroke="#CBD5E1" strokeWidth="1.8" />
        {/* Flint County -> Whetstone -> San Fierro */}
        <path d="M 185 525 L 145 720 L 150 890 L 340 820 L 530 815" />
      </g>

      {/* Secondary Urban Road Grids */}
      <g stroke="#94A3B8" strokeWidth="0.7" opacity="0.45">
        {/* LS Grid */}
        <line x1="560" y1="700" x2="910" y2="700" />
        <line x1="560" y1="745" x2="910" y2="745" />
        <line x1="560" y1="790" x2="910" y2="790" />
        <line x1="620" y1="680" x2="620" y2="850" />
        <line x1="710" y1="680" x2="710" y2="850" />
        <line x1="800" y1="680" x2="800" y2="850" />
        <line x1="875" y1="680" x2="875" y2="850" />
        {/* SF Grid */}
        <line x1="70" y1="350" x2="190" y2="350" />
        <line x1="70" y1="400" x2="190" y2="400" />
        <line x1="70" y1="450" x2="190" y2="450" />
        <line x1="115" y1="310" x2="115" y2="490" />
        <line x1="155" y1="310" x2="155" y2="490" />
      </g>

      {/* Authentic Region Cartography Labels */}
      <g
        fill="#F8FAFC"
        fontFamily="Plus Jakarta Sans, sans-serif"
        fontWeight="700"
        textAnchor="middle"
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        <text x="745" y="752" fontSize="22" letterSpacing="2" opacity="0.92">
          LOS SANTOS
        </text>
        <text x="130" y="408" fontSize="18" letterSpacing="1.5" opacity="0.92">
          SAN FIERRO
        </text>
        <text x="802" y="155" fontSize="20" letterSpacing="1.8" opacity="0.92">
          LAS VENTURAS
        </text>
        <text x="640" y="535" fontSize="13" letterSpacing="1.2" opacity="0.78">
          RED COUNTY
        </text>
        <text x="485" y="295" fontSize="13" letterSpacing="1.2" opacity="0.78">
          BONE COUNTY
        </text>
        <text x="225" y="155" fontSize="12" letterSpacing="1" opacity="0.78">
          TIERRA ROBADA
        </text>
        <text x="165" y="845" fontSize="12" letterSpacing="1" opacity="0.78">
          WHETSTONE
        </text>
        <text x="385" y="675" fontSize="12" letterSpacing="1" opacity="0.78">
          FLINT COUNTY
        </text>
      </g>

      {/* District Micro-Labels */}
      <g
        fill="#E2E8F0"
        fontFamily="DM Sans, sans-serif"
        fontWeight="600"
        fontSize="9"
        textAnchor="middle"
        opacity="0.82"
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        <text x="713" y="644">Vinewood / Mulholland</text>
        <text x="580" y="738">Rodeo</text>
        <text x="553" y="836">Santa Maria Beach</text>
        <text x="908" y="786">Ganton</text>
        <text x="845" y="255">The Strip</text>
        <text x="730" y="65">Prickle Pine</text>
        <text x="92" y="318">Paradiso</text>
        <text x="610" y="592">Dillimore</text>
        <text x="145" y="902">Angel Pine</text>
        <text x="108" y="112">Bayside</text>
      </g>
    </g>
  );
}

export function InteractivePropertyMap({
  properties,
  selectedPropertyId,
  hoveredPropertyId,
  onSelectProperty,
  onOpenDetail,
  onOpenChat,
  filterByViewport,
  onToggleViewportFilter,
  onBoundsChange,
}: InteractivePropertyMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  // pan represents SVG center coordinate (500, 500 is full map center)
  const [centerSvg, setCenterSvg] = useState({ x: 500, y: 500 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ clientX: number; clientY: number; startX: number; startY: number; moved: boolean }>({
    clientX: 0,
    clientY: 0,
    startX: 500,
    startY: 500,
    moved: false,
  });
  const [searchedMarker, setSearchedMarker] = useState<SanAndreasDistrict | null>(null);

  const selectedProperty = properties.find((p) => p.id === selectedPropertyId) || null;

  const clampCenter = useCallback((x: number, y: number, z: number) => {
    const halfSpan = 500 / z;
    return {
      x: Math.max(halfSpan, Math.min(1000 - halfSpan, x)),
      y: Math.max(halfSpan, Math.min(1000 - halfSpan, y)),
    };
  }, []);

  // Report current map bounds in lat/lng space whenever pan or zoom changes
  useEffect(() => {
    if (!onBoundsChange) return;
    const halfSpan = 500 / zoom;
    const minSvgX = centerSvg.x - halfSpan;
    const maxSvgX = centerSvg.x + halfSpan;
    const minSvgY = centerSvg.y - halfSpan;
    const maxSvgY = centerSvg.y + halfSpan;

    const nwSA = svgToSACoords(minSvgX, minSvgY);
    const seSA = svgToSACoords(maxSvgX, maxSvgY);
    const nwLatLng = saCoordsToLatLng(nwSA.saX, nwSA.saY);
    const seLatLng = saCoordsToLatLng(seSA.saX, seSA.saY);

    onBoundsChange({
      north: nwLatLng.lat,
      south: seLatLng.lat,
      west: nwLatLng.lng,
      east: seLatLng.lng,
    });
  }, [centerSvg, zoom, onBoundsChange]);

  // Center on selected property when clicked in the list
  useEffect(() => {
    if (!selectedProperty) return;
    const sa = latLngToSACoords(selectedProperty.lat, selectedProperty.lng);
    const svg = saCoordsToSvg(sa.saX, sa.saY);
    const targetZoom = Math.max(zoom, 1.8);
    setZoom(targetZoom);
    setCenterSvg(clampCenter(svg.x, svg.y, targetZoom));
  }, [selectedPropertyId]);

  const handleSelectDistrict = (district: SanAndreasDistrict) => {
    setSearchedMarker(district);
    const svg = saCoordsToSvg(district.saX, district.saY);
    const nextZoom = 2.4;
    setZoom(nextZoom);
    setCenterSvg(clampCenter(svg.x, svg.y, nextZoom));
  };

  const jumpToRegion = (regionId: (typeof SAN_ANDREAS_REGIONS)[number]['id']) => {
    const reg = SAN_ANDREAS_REGIONS.find((r) => r.id === regionId);
    if (!reg) return;
    const svg = saCoordsToSvg(reg.centerX, reg.centerY);
    setZoom(reg.zoom);
    setCenterSvg(clampCenter(svg.x, svg.y, reg.zoom));
  };

  const adjustZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.max(1, Math.min(4, Number((prev + delta).toFixed(2))));
      setCenterSvg((c) => clampCenter(c.x, c.y, next));
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    setDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: centerSvg.x,
      startY: centerSvg.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const dx = e.clientX - dragStartRef.current.clientX;
    const dy = e.clientY - dragStartRef.current.clientY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragStartRef.current.moved = true;
    }
    const viewSpan = 1000 / zoom;
    const svgDx = (dx / rect.width) * viewSpan;
    const svgDy = (dy / rect.height) * viewSpan;
    setCenterSvg(clampCenter(dragStartRef.current.startX - svgDx, dragStartRef.current.startY - svgDy, zoom));
  };

  const handlePointerUp = () => {
    if (dragging && !dragStartRef.current.moved) {
      onSelectProperty(null);
    }
    setDragging(false);
  };

  const viewSpan = 1000 / zoom;
  const viewBoxX = centerSvg.x - viewSpan / 2;
  const viewBoxY = centerSvg.y - viewSpan / 2;

  return (
    <div className="flex flex-col border border-slate-200 rounded-xl bg-white overflow-hidden">
      {/* San Andreas Search & Region Jump Bar */}
      <div className="p-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <SanAndreasLocationSearch
            className="flex-1 min-w-0"
            onSelectDistrict={handleSelectDistrict}
          />
          <button
            type="button"
            onClick={() => onToggleViewportFilter(!filterByViewport)}
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              filterByViewport
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            Filter Area Peta
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {SAN_ANDREAS_REGIONS.map((reg) => (
            <button
              key={reg.id}
              type="button"
              onClick={() => jumpToRegion(reg.id)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-blue-400 hover:text-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {reg.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Pan/Zoom Map Viewport */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => setDragging(false)}
        className={`relative w-full h-[460px] lg:h-[600px] bg-[#183554] overflow-hidden select-none ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <svg
          viewBox={`${viewBoxX} ${viewBoxY} ${viewSpan} ${viewSpan}`}
          preserveAspectRatio="xMidYMid slice"
          className="w-full h-full block"
          aria-label="Peta Interaktif GTA San Andreas"
        >
          <SanAndreasBaseCartography />
        </svg>

        {/* HTML Overlay Layer for Crisp Unscaled Markers */}
        <div className="absolute inset-0 pointer-events-none">
          {/* District Search Marker */}
          {searchedMarker && (() => {
            const svg = saCoordsToSvg(searchedMarker.saX, searchedMarker.saY);
            const leftPct = ((svg.x - viewBoxX) / viewSpan) * 100;
            const topPct = ((svg.y - viewBoxY) / viewSpan) * 100;
            if (leftPct < -10 || leftPct > 110 || topPct < -10 || topPct > 110) return null;
            return (
              <div
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                className="absolute -translate-x-1/2 -translate-y-full pointer-events-auto z-10"
              >
                <div className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium shadow-md border border-white whitespace-nowrap">
                  <Navigation className="w-3 h-3 text-blue-300" />
                  <span>{searchedMarker.name}</span>
                </div>
              </div>
            );
          })()}

          {/* Property Price Markers */}
          {properties.map((prop) => {
            const sa = latLngToSACoords(prop.lat, prop.lng);
            const svg = saCoordsToSvg(sa.saX, sa.saY);
            const leftPct = ((svg.x - viewBoxX) / viewSpan) * 100;
            const topPct = ((svg.y - viewBoxY) / viewSpan) * 100;
            if (leftPct < -5 || leftPct > 105 || topPct < -5 || topPct > 105) return null;

            const isActive = selectedPropertyId === prop.id || hoveredPropertyId === prop.id;
            return (
              <button
                key={prop.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectProperty(prop);
                }}
                style={{ left: `${leftPct}%`, top: `${topPct}%`, zIndex: isActive ? 30 : 15 }}
                aria-label={`${prop.title} ${formatUSD(prop.price, prop.listingType)}`}
                className={`absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto px-2.5 py-1 rounded-lg text-xs font-semibold tabular-nums border shadow-md transition-transform cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-700 text-white border-white scale-110'
                    : 'bg-white text-slate-900 border-slate-300 hover:border-blue-600 hover:text-blue-700'
                }`}
              >
                {formatShortPinPrice(prop.price)}
              </button>
            );
          })}
        </div>

        {/* Zoom & Reset Controls */}
        <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => adjustZoom(0.5)}
            aria-label="Perbesar peta"
            className="w-9 h-9 rounded-lg bg-white/95 border border-slate-300 text-slate-800 hover:bg-slate-100 flex items-center justify-center shadow-sm"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => adjustZoom(-0.5)}
            aria-label="Perkecil peta"
            className="w-9 h-9 rounded-lg bg-white/95 border border-slate-300 text-slate-800 hover:bg-slate-100 flex items-center justify-center shadow-sm"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => jumpToRegion('all')}
            aria-label="Reset posisi peta"
            className="w-9 h-9 rounded-lg bg-white/95 border border-slate-300 text-slate-800 hover:bg-slate-100 flex items-center justify-center shadow-sm"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Scale & Legend Indicator */}
        <div className="absolute bottom-3 left-3 z-20 px-3 py-1.5 rounded-lg bg-slate-900/80 text-white text-[11px] font-mono tabular-nums backdrop-blur-xs">
          Peta GTA San Andreas · Zoom {zoom.toFixed(1)}x · Geser untuk eksplorasi
        </div>

        {/* Selected Property Info Card */}
        {selectedProperty && (() => {
          const sa = latLngToSACoords(selectedProperty.lat, selectedProperty.lng);
          return (
            <div
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              className="absolute bottom-3 right-3 z-30 w-[290px] sm:w-[310px] bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
            >
              <div className="relative aspect-[16/9] w-full bg-slate-100">
                <PropertyImage
                  src={selectedProperty.imageUrl}
                  alt={selectedProperty.title}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => onSelectProperty(null)}
                  aria-label="Tutup info properti"
                  className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-white/90 text-slate-700 hover:bg-white flex items-center justify-center shadow"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3.5 space-y-2">
                <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <span>{PROPERTY_TYPE_LABELS[selectedProperty.propertyType]}</span>
                  <span>·</span>
                  <span>{selectedProperty.listingType === 'sale' ? 'Dijual' : 'Disewa'}</span>
                </div>
                <h4 className="text-sm font-bold text-slate-900 line-clamp-1">{selectedProperty.title}</h4>
                <p className="text-xs text-slate-600 flex items-center gap-1 line-clamp-1">
                  <MapPin className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <span>{selectedProperty.city}</span>
                  <span className="text-slate-400 font-mono text-[10px] ml-auto">
                    X:{sa.saX} Y:{sa.saY}
                  </span>
                </p>
                <div className="text-sm font-bold text-blue-700 tabular-nums">
                  {formatUSD(selectedProperty.price, selectedProperty.listingType)}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(selectedProperty)}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Maximize2 className="w-3 h-3" />
                    Detail
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenChat(selectedProperty)}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <MessageSquare className="w-3 h-3" />
                    Tanya Pemilik
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

interface LocationPickerMapProps {
  lat: number;
  lng: number;
  onChangeLocation: (coords: { lat: number; lng: number; address?: string; city?: string }) => void;
}

export function LocationPickerMap({ lat, lng, onChangeLocation }: LocationPickerMapProps) {
  const sa = latLngToSACoords(lat, lng);
  const pinSvg = saCoordsToSvg(sa.saX, sa.saY);
  const svgRef = useRef<SVGSVGElement>(null);

  const handleDistrictSelect = (district: SanAndreasDistrict) => {
    const converted = saCoordsToLatLng(district.saX, district.saY);
    onChangeLocation({
      lat: converted.lat,
      lng: converted.lng,
      address: `${district.name}, ${district.city}`,
      city: district.city,
    });
  };

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * 1000;
    const relY = ((e.clientY - rect.top) / rect.height) * 1000;
    const clickedSA = svgToSACoords(relX, relY);
    const converted = saCoordsToLatLng(clickedSA.saX, clickedSA.saY);
    const nearest = findNearestSADistrict(clickedSA.saX, clickedSA.saY);
    onChangeLocation({
      lat: converted.lat,
      lng: converted.lng,
      city: nearest.city,
      address: `Dekat ${nearest.name}, ${nearest.city}`,
    });
  };

  return (
    <div className="space-y-2.5">
      <SanAndreasLocationSearch
        placeholder="Pilih distrik GTA San Andreas agar titik koordinat terisi otomatis..."
        onSelectDistrict={handleDistrictSelect}
      />
      <div className="relative w-full h-[300px] rounded-xl overflow-hidden border border-slate-200 bg-[#183554]">
        <svg
          ref={svgRef}
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          onClick={handleMapClick}
          className="w-full h-full cursor-crosshair block"
          aria-label="Pilih lokasi properti pada peta GTA San Andreas"
        >
          <SanAndreasBaseCartography />
          {/* Selected Pin */}
          <g transform={`translate(${pinSvg.x}, ${pinSvg.y})`}>
            <circle r="18" fill="#1D4ED8" fillOpacity="0.28" />
            <circle r="9" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="3" />
          </g>
        </svg>
      </div>
      <p className="text-xs text-slate-500 font-mono tabular-nums">
        Koordinat GTA San Andreas terpilih: X: {sa.saX}, Y: {sa.saY} (klik peta untuk memindahkan pin)
      </p>
    </div>
  );
}
