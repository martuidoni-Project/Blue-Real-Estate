import { Bath, BedDouble, Bookmark, CheckCircle2, MapPin, Maximize2, MessageSquare, Ruler, X } from 'lucide-react';
import { latLngToSACoords } from '../data/sanAndreasMapData';
import {
  formatUSD,
  formatTimestamp,
  LEAD_AGENT_PHOTO,
  PROPERTY_TYPE_LABELS,
  type PropertyListing,
  STATUS_LABELS,
} from '../types';
import { PropertyImage } from './PropertyImage';

interface PropertyDetailModalProps {
  property: PropertyListing | null;
  isFavorite: boolean;
  onClose: () => void;
  onToggleFavorite: (property: PropertyListing) => void;
  onStartChat: (property: PropertyListing) => void;
}

export function PropertyDetailModal({
  property,
  isFavorite,
  onClose,
  onToggleFavorite,
  onStartChat,
}: PropertyDetailModalProps) {
  if (!property) return null;
  const sa = latLngToSACoords(property.lat, property.lng);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={property.title}
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 mb-0.5">
              <span>{PROPERTY_TYPE_LABELS[property.propertyType]}</span>
              <span aria-hidden="true">·</span>
              <span>{property.listingType === 'sale' ? 'Dijual' : 'Disewa'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-blue-700">{STATUS_LABELS[property.status]}</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 truncate">{property.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail properti"
            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <div className="aspect-[16/9] w-full rounded-xl overflow-hidden bg-slate-100 border border-slate-200">
            <PropertyImage
              src={property.imageUrl}
              alt={property.title}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="text-2xl font-bold text-blue-700 tabular-nums">
                {formatUSD(property.price, property.listingType)}
              </div>
              <p className="text-sm text-slate-600 flex items-center gap-1.5 mt-1">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                <span>{property.address}, {property.city}</span>
              </p>
              <p className="text-xs text-slate-400 font-mono tabular-nums mt-1">
                Koordinat San Andreas: X: {sa.saX}, Y: {sa.saY} · Diperbarui {formatTimestamp(property.updatedAt)}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onToggleFavorite(property)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isFavorite
                    ? 'bg-blue-50 border-blue-300 text-blue-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isFavorite ? 'fill-blue-700 text-blue-700' : ''}`} />
                {isFavorite ? 'Tersimpan' : 'Simpan'}
              </button>
              <button
                type="button"
                onClick={() => onStartChat(property)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-4 h-4" />
                Tanya Agen Langsung
              </button>
            </div>
          </div>

          {/* Specifications Grid (shown only when specs exist) */}
          {(property.bedrooms > 0 || property.bathrooms > 0 || property.landArea > 0 || property.buildingArea > 0) && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-1">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                  <BedDouble className="w-4 h-4 text-blue-700" />
                  <span>Kamar Tidur</span>
                </div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">{property.bedrooms}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                  <Bath className="w-4 h-4 text-blue-700" />
                  <span>Kamar Mandi</span>
                </div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">{property.bathrooms}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                  <Maximize2 className="w-4 h-4 text-blue-700" />
                  <span>Luas Tanah</span>
                </div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">{property.landArea} m²</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                  <Ruler className="w-4 h-4 text-blue-700" />
                  <span>Luas Bangunan</span>
                </div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">{property.buildingArea} m²</div>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Deskripsi Properti</h3>
            <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">{property.description}</p>
          </div>

          {/* Agent & Verified Owner Attribution */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-full overflow-hidden border border-slate-200 bg-white shrink-0">
                <PropertyImage
                  src={LEAD_AGENT_PHOTO}
                  alt={property.agentName}
                  className="w-full h-full object-cover"
                />
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs text-blue-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Penanggung Jawab Iklan</span>
                </div>
                <div className="text-sm font-bold text-slate-900">{property.agentName}</div>
                <div className="text-xs text-slate-500">Dipasarkan oleh: {property.ownerName}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onStartChat(property)}
              className="px-4 py-2 text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Mulai Konsultasi Chat
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
