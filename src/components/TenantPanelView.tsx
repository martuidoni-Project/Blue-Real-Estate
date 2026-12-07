import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BedDouble,
  CalendarClock,
  CheckCircle2,
  Clock,
  Code2,
  DoorOpen,
  Lock,
  MapPin,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { latLngToSACoords } from '../data/sanAndreasMapData';
import { formatAsBBCode, parsePropertyImageInput } from '../lib/bbcodeImage';
import {
  cancelTenantBooking,
  createTenantListing,
  hardDeleteTenantCascade,
  rentTenantRoom,
} from '../lib/firestoreService';
import {
  computeTenantOccupancy,
  FIELD_LIMITS,
  formatTimestamp,
  formatUSD,
  GENERATED_PROPERTY_GALLERY,
  getRoleLabel,
  getTenantRemainingLabel,
  type PropertyListing,
  type TenantBooking,
  type TenantDurationDays,
  type TenantListing,
  type UserProfile,
} from '../types';
import { InteractivePropertyMap, LocationPickerMap } from './InteractivePropertyMap';
import { PropertyImage } from './PropertyImage';

interface TenantPanelViewProps {
  user: UserProfile | null;
  userEmail: string;
  tenants: TenantListing[];
  activeBookings: TenantBooking[];
  nowMs: number;
  loadingTenants: boolean;
  seedingTenants: boolean;
  onSeedTenants: () => void;
  onSignIn: () => void;
  onOpenChatWithTenant: (tenant: TenantListing) => void;
  onGoToDashboard: () => void;
}

const DURATION_OPTIONS: { days: TenantDurationDays; label: string }[] = [
  { days: 7, label: '7 Hari' },
  { days: 14, label: '14 Hari' },
  { days: 30, label: '30 Hari' },
];

export function TenantPanelView({
  user,
  userEmail,
  tenants,
  activeBookings,
  nowMs,
  loadingTenants,
  seedingTenants,
  onSeedTenants,
  onSignIn,
  onOpenChatWithTenant,
  onGoToDashboard,
}: TenantPanelViewProps) {
  // Catalog Filters & Map State
  const [searchQuery, setSearchQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [filterByViewport, setFilterByViewport] = useState(false);
  const [mapBounds, setMapBounds] = useState<{
    north: number;
    south: number;
    east: number;
    west: number;
  } | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [hoveredTenantId, setHoveredTenantId] = useState<string | null>(null);

  // Selected Duration per Tenant Card
  const [selectedDurations, setSelectedDurations] = useState<Record<string, TenantDurationDays>>({});

  // Publish Form Drawer/Section State
  const [showPublishForm, setShowPublishForm] = useState(false);
  const [title, setTitle] = useState('');
  const [icNumber, setIcNumber] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState('Los Santos');
  const [address, setAddress] = useState('Vinewood Boulevard Kav. 21, Vinewood');
  const [lat, setLat] = useState(-10.8333);
  const [lng, setLng] = useState(18.6667);
  const [totalRooms, setTotalRooms] = useState('10');
  const [occupiedRooms, setOccupiedRooms] = useState('2');
  const [price7Days, setPrice7Days] = useState('650');
  const [price14Days, setPrice14Days] = useState('1200');
  const [price30Days, setPrice30Days] = useState('2200');
  const [imageInput, setImageInput] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Booking Modal & Feedback State
  const [rentModalTenant, setRentModalTenant] = useState<TenantListing | null>(null);
  const [rentDuration, setRentDuration] = useState<TenantDurationDays>(7);
  const [rentRoomsCount, setRentRoomsCount] = useState(1);
  const [renting, setRenting] = useState(false);
  const [rentError, setRentError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [hardDeleteTarget, setHardDeleteTarget] = useState<TenantListing | null>(null);
  const [deletingTenant, setDeletingTenant] = useState(false);
  const [hardDeleteError, setHardDeleteError] = useState<string | null>(null);

  const parsedImage = parsePropertyImageInput(imageInput);
  const parsedTotal = Math.max(1, Number(totalRooms) || 1);
  const parsedOccupied = Math.max(0, Math.min(parsedTotal, Number(occupiedRooms) || 0));
  const previewAvailable = Math.max(0, parsedTotal - parsedOccupied);

  // Aggregate summary
  const tenantStats = useMemo(() => {
    let totalAllRooms = 0;
    let totalVacantRooms = 0;
    let totalOccupiedRooms = 0;
    tenants.forEach((t) => {
      const occ = computeTenantOccupancy(t, activeBookings, nowMs);
      totalAllRooms += occ.totalRooms;
      totalVacantRooms += occ.available;
      totalOccupiedRooms += occ.occupied;
    });
    return {
      totalTenants: tenants.length,
      totalAllRooms,
      totalVacantRooms,
      totalOccupiedRooms,
    };
  }, [tenants, activeBookings, nowMs]);

  const myActiveBookings = useMemo(() => {
    if (!user) return [];
    return activeBookings.filter(
      (b) =>
        b.renterId === user.uid &&
        b.status === 'active' &&
        (b.expiresAt?.toMillis() ?? 0) > nowMs
    );
  }, [activeBookings, user, nowMs]);

  const uniqueCities = useMemo(() => {
    return Array.from(new Set(tenants.map((t) => t.city))).sort();
  }, [tenants]);

  const filteredTenants = useMemo(() => {
    return tenants.filter((t) => {
      if (cityFilter !== 'all' && t.city !== cityFilter) return false;
      if (onlyAvailable) {
        const occ = computeTenantOccupancy(t, activeBookings, nowMs);
        if (occ.available <= 0) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${t.title} ${t.city} ${t.address} ${t.ownerName} ${t.icNumber || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filterByViewport && mapBounds) {
        if (
          t.lat > mapBounds.north ||
          t.lat < mapBounds.south ||
          t.lng > mapBounds.east ||
          t.lng < mapBounds.west
        ) {
          return false;
        }
      }
      return true;
    });
  }, [tenants, activeBookings, nowMs, cityFilter, onlyAvailable, searchQuery, filterByViewport, mapBounds]);

  // Adapt TenantListing to PropertyListing for seamless reuse of InteractivePropertyMap
  const mappedTenantsForMap: PropertyListing[] = useMemo(() => {
    return filteredTenants.map((t) => {
      const occ = computeTenantOccupancy(t, activeBookings, nowMs);
      return {
        id: t.id,
        title: `${t.title} (${occ.available}/${occ.totalRooms} Kosong)`,
        description: t.description,
        price: t.price7Days,
        listingType: 'rent',
        propertyType: 'apartment',
        status: 'active',
        city: t.city,
        address: t.address,
        lat: t.lat,
        lng: t.lng,
        bedrooms: occ.available,
        bathrooms: occ.occupied,
        landArea: 0,
        buildingArea: 0,
        imageUrl: t.imageUrl,
        ownerId: t.ownerId,
        ownerName: t.ownerName,
        agentId: t.ownerId,
        agentName: t.ownerName,
        featured: false,
      };
    });
  }, [filteredTenants, activeBookings, nowMs]);

  const getDurationForTenant = (tenantId: string): TenantDurationDays => {
    return selectedDurations[tenantId] || 7;
  };

  const getPriceForDuration = (tenant: TenantListing, days: TenantDurationDays): number => {
    if (days === 7) return tenant.price7Days;
    if (days === 14) return tenant.price14Days;
    return tenant.price30Days;
  };

  const handlePublishTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onSignIn();
      return;
    }
    setPublishError(null);

    if (!parsedImage.url) {
      setPublishError(
        parsedImage.error || 'Masukkan kode BBCode [img]https://...[/img] untuk foto utama Tenant.'
      );
      return;
    }

    setPublishing(true);
    try {
      const { tenantId, promotedToOwner } = await createTenantListing({
        user,
        email: userEmail,
        title,
        description,
        icNumber,
        city,
        address,
        lat,
        lng,
        imageUrl: parsedImage.url,
        totalRooms: Number(totalRooms),
        occupiedRooms: Number(occupiedRooms),
        price7Days: Number(price7Days),
        price14Days: Number(price14Days),
        price30Days: Number(price30Days),
      });

      setStatusBanner(
        promotedToOwner
          ? `Tenant "${title}" berhasil diterbitkan (${previewAvailable} kamar kosong) dan peran Anda otomatis menjadi Pemilik Properti!`
          : `Tenant "${title}" berhasil diterbitkan dengan ${previewAvailable} kamar kosong siap sewa.`
      );
      setTitle('');
      setIcNumber('');
      setDescription('');
      setImageInput('');
      setShowPublishForm(false);
      setSelectedTenantId(tenantId);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Gagal menerbitkan iklan Tenant.');
    } finally {
      setPublishing(false);
    }
  };

  const handleOpenRentModal = (tenant: TenantListing, initialDuration?: TenantDurationDays) => {
    if (!user) {
      onSignIn();
      return;
    }
    setRentError(null);
    setRentModalTenant(tenant);
    setRentDuration(initialDuration || getDurationForTenant(tenant.id));
    setRentRoomsCount(1);
  };

  const handleConfirmRent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !rentModalTenant || renting) return;
    setRentError(null);
    setRenting(true);
    try {
      const res = await rentTenantRoom({
        tenant: rentModalTenant,
        durationDays: rentDuration,
        roomsCount: rentRoomsCount,
        renter: user,
        renterEmail: userEmail,
      });
      const expStr = new Date(res.expiresAtMs).toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      setStatusBanner(
        `Berhasil menyewa ${rentRoomsCount} kamar di "${rentModalTenant.title}" selama ${rentDuration} hari. Kamar akan otomatis kosong pada ${expStr}.`
      );
      setRentModalTenant(null);
    } catch (err) {
      setRentError(err instanceof Error ? err.message : 'Gagal memproses sewa kamar Tenant.');
    } finally {
      setRenting(false);
    }
  };

  const handleVacateEarly = async (booking: TenantBooking) => {
    if (!user || cancellingBookingId) return;
    setCancellingBookingId(booking.id);
    try {
      await cancelTenantBooking({
        booking,
        actor: user,
        actorEmail: userEmail,
      });
      setStatusBanner(
        `Kamar di "${booking.tenantTitle}" telah dikosongkan dan kembali tersedia untuk disewa.`
      );
    } finally {
      setCancellingBookingId(null);
    }
  };

  const handleConfirmHardDelete = async () => {
    if (
      !user ||
      !hardDeleteTarget ||
      deletingTenant ||
      (user.role !== 'admin' && user.uid !== hardDeleteTarget.ownerId)
    ) {
      return;
    }
    setHardDeleteError(null);
    setDeletingTenant(true);
    try {
      const res = await hardDeleteTenantCascade({
        tenant: hardDeleteTarget,
        actor: user,
        actorEmail: userEmail,
      });
      setStatusBanner(
        `Hard Delete permanen selesai: "${hardDeleteTarget.title}" dihapus beserta ${res.deletedBookings} sewa kamar, ${res.deletedChats} chat, dan ${res.deletedMessages} pesan agar Firebase tetap ringan.`
      );
      if (selectedTenantId === hardDeleteTarget.id) {
        setSelectedTenantId(null);
      }
      setHardDeleteTarget(null);
    } catch (err) {
      setHardDeleteError(err instanceof Error ? err.message : 'Gagal melakukan Hard Delete Tenant.');
    } finally {
      setDeletingTenant(false);
    }
  };

  const rentModalOccupancy = rentModalTenant
    ? computeTenantOccupancy(rentModalTenant, activeBookings, nowMs)
    : null;

  return (
    <div className="space-y-8 pb-12">
      {/* 1. Navy Editorial Hero for Sewa Kamar / Tenant */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#060E1B] via-[#0B1F42] to-[#0A1628] text-white border-b border-slate-800">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-30 bg-[linear-gradient(to_right,rgba(148,163,184,0.12)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.12)_1px,transparent_1px)] bg-[size:48px_48px]"
        />
        <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-10 lg:py-12">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-3xl space-y-3">
              <div className="text-xs font-medium text-[#D9B978] tracking-wide">
                Blue Real Estate · Panel Sewa Kamar & Tenant GTA San Andreas
              </div>
              <h1 className="text-3xl sm:text-4xl font-semibold text-white leading-tight tracking-tight">
                Sewa Kamar & Tenant Fleksibel (7, 14, & 30 Hari)
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
                Pemilik properti dapat mengatur jumlah kamar tersedia dan kamar yang sedang terisi. Penyewa dapat memilih paket sewa 7 hari, 14 hari, atau 30 hari—kamar otomatis kembali kosong saat masa sewa berakhir.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowPublishForm((prev) => !prev)}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#0A1628] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shadow-sm"
              >
                <Plus className="w-4 h-4" />
                {showPublishForm ? 'Tutup Form Tenant' : 'Pasang Iklan Sewa Kamar'}
              </button>
              {user && (
                <button
                  type="button"
                  onClick={onGoToDashboard}
                  className="px-4 py-3 text-sm font-semibold text-white bg-white/10 border border-white/25 hover:bg-white/15 rounded-lg transition-colors whitespace-nowrap"
                >
                  Kelola Kamar di Dasbor
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8 pt-6 border-t border-white/15">
            <div>
              <div className="text-xs text-slate-400">Properti Tenant Aktif</div>
              <div className="text-2xl font-bold text-white font-mono tabular-nums mt-0.5">
                {tenantStats.totalTenants}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Total Kapasitas Kamar</div>
              <div className="text-2xl font-bold text-white font-mono tabular-nums mt-0.5">
                {tenantStats.totalAllRooms} Kamar
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Kamar Kosong Siap Sewa</div>
              <div className="text-2xl font-bold text-emerald-300 font-mono tabular-nums mt-0.5">
                {tenantStats.totalVacantRooms} Kamar
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Paket Durasi Otomatis</div>
              <div className="text-2xl font-bold text-white mt-0.5">7 · 14 · 30 Hari</div>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 space-y-6">
        {statusBanner && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{statusBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="text-xs font-semibold text-emerald-800 hover:underline shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Active Rentals Strip for Current User */}
        {myActiveBookings.length > 0 && (
          <div className="bg-white border border-blue-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0A1628]">
                <CalendarClock className="w-4 h-4 text-blue-700" />
                <span>Sewaan Kamar Tenant Aktif Anda ({myActiveBookings.length})</span>
              </div>
              <span className="text-xs text-slate-500">
                Otomatis kosong ketika tanggal expired tercapai
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {myActiveBookings.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="text-xs font-semibold text-blue-800 flex items-center justify-between">
                      <span>{b.roomsCount} Kamar · Paket {b.durationDays} Hari</span>
                      <span className="font-mono tabular-nums">{formatUSD(b.totalPrice)}</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 mt-0.5 line-clamp-1">
                      {b.tenantTitle}
                    </div>
                    <div className="text-xs text-emerald-700 font-medium flex items-center gap-1 mt-1 tabular-nums">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>{getTenantRemainingLabel(b.expiresAt, nowMs)}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      Expired: {formatTimestamp(b.expiresAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={cancellingBookingId === b.id}
                    onClick={() => void handleVacateEarly(b)}
                    className="w-full px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 rounded-md"
                  >
                    {cancellingBookingId === b.id ? 'Mengosongkan...' : 'Kosongkan Kamar Sekarang'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Collapsible Publish Tenant Listing Form */}
        {showPublishForm && (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
            {!user ? (
              <div className="text-center py-6 space-y-4">
                <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <h2 className="text-xl font-bold text-slate-900">
                  Masuk untuk Memasang Iklan Sewa Kamar / Tenant
                </h2>
                <p className="text-sm text-slate-600 max-w-lg mx-auto">
                  Sama seperti properti lainnya: saat Visitor memasang iklan Tenant, peran Anda otomatis berubah menjadi Pemilik Properti tanpa perlu izin Admin dan dapat langsung bertransaksi di Panel Chat.
                </p>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-6 py-2.5 text-sm font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-lg"
                >
                  Masuk dengan Google
                </button>
              </div>
            ) : (
              <form onSubmit={handlePublishTenant} className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs font-medium text-blue-700 mb-0.5">
                      Peran Saat Ini: {getRoleLabel(user.role)} · Publikasi Langsung Tanpa Persetujuan Admin
                    </div>
                    <h2 className="text-xl font-bold text-slate-900">
                      Pasang Iklan Sewa Kamar / Tenant Baru
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPublishForm(false)}
                    className="self-start sm:self-center text-xs font-semibold text-slate-500 hover:text-slate-800"
                  >
                    Tutup Form
                  </button>
                </div>

                {publishError && (
                  <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                    {publishError}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nama Kost / Apartemen / Properti Tenant *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={FIELD_LIMITS.TITLE_MIN}
                      maxLength={FIELD_LIMITS.TITLE_MAX}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Contoh: Kost Eksklusif Vinewood Hills Suites"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Nomor IC *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={FIELD_LIMITS.TENANT_IC_MIN}
                      maxLength={FIELD_LIMITS.TENANT_IC_MAX}
                      value={icNumber}
                      onChange={(e) => setIcNumber(e.target.value)}
                      placeholder="Contoh: 714208 / Nomor IC Jogjagamers"
                      className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Alamat Property *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={5}
                      maxLength={FIELD_LIMITS.ADDRESS_MAX}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Contoh: Vinewood Boulevard Kav. 21, Vinewood"
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  {/* Room Inventory: Available vs Currently Occupied */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Jumlah Total Kamar yang Tersedia (Unit) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={500}
                      step={1}
                      value={totalRooms}
                      onChange={(e) => setTotalRooms(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Jumlah Kamar yang Sedang Terisi Saat Ini *
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      max={parsedTotal}
                      step={1}
                      value={occupiedRooms}
                      onChange={(e) => setOccupiedRooms(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                    />
                    <p className="text-[11px] text-emerald-700 font-medium mt-1 tabular-nums">
                      Kamar kosong siap disewa otomatis dihitung: {previewAvailable} dari {parsedTotal} kamar
                    </p>
                  </div>

                  {/* 7 / 14 / 30 Days Pricing */}
                  <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Harga Sewa 7 Hari (USD / $) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        step={1}
                        value={price7Days}
                        onChange={(e) => setPrice7Days(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Harga Sewa 14 Hari (USD / $) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        step={1}
                        value={price14Days}
                        onChange={(e) => setPrice14Days(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Harga Sewa 30 Hari (USD / $) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        step={1}
                        value={price30Days}
                        onChange={(e) => setPrice30Days(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Fasilitas & Deskripsi Kamar *
                    </label>
                    <textarea
                      required
                      rows={3}
                      minLength={FIELD_LIMITS.DESCRIPTION_MIN}
                      maxLength={FIELD_LIMITS.DESCRIPTION_MAX}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Jelaskan fasilitas kamar, Wi-Fi, parkir, akses jalan, dan ketentuan sewa 7/14/30 hari..."
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                {/* BBCode Photo Input */}
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Code2 className="w-4 h-4 text-blue-700" />
                    <span>Foto Kamar / Bangunan Tenant (BBCode [img]...[/img]) *</span>
                  </label>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    <div className="lg:col-span-7 space-y-2">
                      <textarea
                        required
                        rows={3}
                        value={imageInput}
                        onChange={(e) => setImageInput(e.target.value)}
                        placeholder="[img]https://i.imgur.com/contoh-kamar.jpg[/img]"
                        className="w-full px-3.5 py-2.5 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50/70"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>Format: [img]https://...[/img]</span>
                        {parsedImage.sourceType === 'url' && (
                          <button
                            type="button"
                            onClick={() => setImageInput(formatAsBBCode(imageInput))}
                            className="text-blue-700 font-semibold hover:underline"
                          >
                            Format ke [img]
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="lg:col-span-5 border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                      <div className="aspect-[4/3] w-full bg-slate-100">
                        <PropertyImage
                          src={parsedImage.url}
                          alt={title || 'Pratinjau Foto Tenant'}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {GENERATED_PROPERTY_GALLERY.map((item) => (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() => setImageInput(formatAsBBCode(item.url))}
                        className={`text-left rounded-lg overflow-hidden border transition-all ${
                          parsedImage.url === item.url
                            ? 'border-blue-700 ring-2 ring-blue-600/20'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="aspect-[4/3] w-full bg-slate-100">
                          <PropertyImage src={item.url} alt={item.label} className="w-full h-full object-cover" />
                        </div>
                        <div className="px-2 py-1 text-[11px] font-medium text-slate-700 truncate bg-white">
                          {item.label}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Location Picker */}
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <label className="block text-xs font-semibold text-slate-700">
                    Titik Lokasi Tenant pada Peta GTA San Andreas
                  </label>
                  <LocationPickerMap
                    lat={lat}
                    lng={lng}
                    onChangeLocation={(coords) => {
                      setLat(coords.lat);
                      setLng(coords.lng);
                      if (coords.address) setAddress(coords.address);
                      if (coords.city) setCity(coords.city);
                    }}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Kota San Andreas *</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={FIELD_LIMITS.CITY_MAX}
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Sinkronisasi Alamat Property *</label>
                      <input
                        type="text"
                        required
                        minLength={5}
                        maxLength={FIELD_LIMITS.ADDRESS_MAX}
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50/70"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPublishForm(false)}
                    className="px-5 py-2.5 text-sm font-semibold text-slate-700 border border-slate-300 rounded-lg"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={publishing}
                    className="px-6 py-2.5 text-sm font-semibold text-white bg-[#0A1628] hover:bg-blue-900 disabled:opacity-60 rounded-lg"
                  >
                    {publishing ? 'Menerbitkan Tenant...' : 'Terbitkan Iklan Sewa Kamar'}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* Filter Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-semibold text-[#0A1628] tracking-tight">
              Daftar Kamar & Tenant Tersedia
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Pilih durasi 7 hari, 14 hari, atau 30 hari lalu sewa langsung atau tanyakan pemilik di Panel Chat.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter kota Tenant"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">Semua Kota</option>
              {uniqueCities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setOnlyAvailable((v) => !v)}
              className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                onlyAvailable
                  ? 'bg-[#0A1628] text-white border-[#0A1628]'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-blue-400'
              }`}
            >
              Hanya Ada Kamar Kosong
            </button>
          </div>
        </div>

        {/* Empty DB Seed Banner */}
        {!loadingTenants && tenants.length === 0 && (
          <div className="bg-white border border-blue-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Belum Ada Iklan Sewa Kamar / Tenant
              </h3>
              <p className="text-sm text-slate-600 mt-0.5">
                {user?.role === 'admin'
                  ? 'Sebagai Administrator, Anda dapat memuat 3 properti Tenant awal (Los Santos, San Fierro, Las Venturas) dengan satu klik.'
                  : 'Pasang iklan Sewa Kamar / Tenant pertama Anda sekarang dan atur jumlah kamar tersedia serta yang sedang terisi.'}
              </p>
            </div>
            {user?.role === 'admin' ? (
              <button
                type="button"
                disabled={seedingTenants}
                onClick={onSeedTenants}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
              >
                {seedingTenants ? 'Memuat Tenant...' : 'Muat 3 Tenant Awal'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowPublishForm(true)}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
              >
                Pasang Iklan Sewa Kamar
              </button>
            )}
          </div>
        )}

        {/* Split Catalog & Interactive Map (Consistent with Main Explorer) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Tenant List */}
          <div className="lg:col-span-6 space-y-4">
            <div className="relative flex items-center bg-white border border-slate-300 rounded-lg px-3 py-2">
              <Search className="w-4 h-4 text-slate-400 mr-2 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama kost, tenant, jalan, atau kota..."
                className="w-full text-sm focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="tabular-nums">Menampilkan {filteredTenants.length} lokasi Tenant</span>
              {filterByViewport && (
                <button
                  type="button"
                  onClick={() => setFilterByViewport(false)}
                  className="text-blue-700 font-semibold hover:underline"
                >
                  Reset Filter Area Peta
                </button>
              )}
            </div>

            <div className="space-y-4 lg:max-h-[640px] lg:overflow-y-auto pr-0.5">
              {loadingTenants ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="h-52 rounded-xl bg-slate-200/70 animate-pulse border border-slate-200" />
                ))
              ) : filteredTenants.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                  Tidak ada kamar Tenant yang cocok dengan pencarian Anda.
                </div>
              ) : (
                filteredTenants.map((tenant) => {
                  const occ = computeTenantOccupancy(tenant, activeBookings, nowMs);
                  const chosenDuration = getDurationForTenant(tenant.id);
                  const activePrice = getPriceForDuration(tenant, chosenDuration);
                  const sa = latLngToSACoords(tenant.lat, tenant.lng);
                  const occupancyPct = occ.totalRooms > 0 ? Math.round((occ.occupied / occ.totalRooms) * 100) : 0;
                  const nearestExpiring = [...occ.activeBookings].sort(
                    (a, b) => (a.expiresAt?.toMillis() ?? Infinity) - (b.expiresAt?.toMillis() ?? Infinity)
                  )[0];
                  const isSelected = selectedTenantId === tenant.id;

                  return (
                    <article
                      key={tenant.id}
                      onMouseEnter={() => setHoveredTenantId(tenant.id)}
                      onMouseLeave={() => setHoveredTenantId(null)}
                      onClick={() => setSelectedTenantId(tenant.id)}
                      className={`bg-white border rounded-xl overflow-hidden transition-all cursor-pointer ${
                        isSelected
                          ? 'border-blue-800 ring-2 ring-blue-900/15 shadow-sm'
                          : 'border-slate-200/90 hover:border-blue-300 hover:shadow-md'
                      }`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12">
                        <div className="sm:col-span-5 relative aspect-[4/3] sm:aspect-auto sm:h-full bg-slate-100">
                          <PropertyImage
                            src={tenant.imageUrl}
                            alt={tenant.title}
                            className="w-full h-full object-cover"
                          />
                          <div
                            className={`absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md text-[11px] font-bold shadow-sm ${
                              occ.available > 0
                                ? 'bg-emerald-600 text-white'
                                : 'bg-red-600 text-white'
                            }`}
                          >
                            {occ.available > 0 ? `${occ.available} Kamar Kosong` : 'Penuh'}
                          </div>
                        </div>

                        <div className="sm:col-span-7 p-4 flex flex-col justify-between space-y-3">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span className="font-medium text-blue-800 truncate">
                                Pemilik: {tenant.ownerName}
                                {tenant.icNumber ? ` · IC: ${tenant.icNumber}` : ''}
                              </span>
                              <span className="font-mono shrink-0">X:{sa.saX} Y:{sa.saY}</span>
                            </div>
                            <h3 className="text-base font-bold text-[#0A1628] line-clamp-1">
                              {tenant.title}
                            </h3>
                            <p className="text-xs text-slate-500 flex items-center gap-1 line-clamp-1">
                              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{tenant.address}, {tenant.city}</span>
                            </p>

                            {/* Occupancy Progress & Room Counters */}
                            <div className="pt-1.5 space-y-1.5">
                              <div className="flex items-center justify-between text-xs tabular-nums">
                                <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                  <BedDouble className="w-3.5 h-3.5 text-blue-700" />
                                  Tersedia {occ.totalRooms} Kamar
                                </span>
                                <span className="inline-flex items-center gap-1 text-slate-600">
                                  <Users className="w-3.5 h-3.5 text-amber-600" />
                                  Terisi {occ.occupied} · Kosong{' '}
                                  <strong className={occ.available > 0 ? 'text-emerald-700' : 'text-red-600'}>
                                    {occ.available}
                                  </strong>
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    occ.available === 0 ? 'bg-red-600' : 'bg-blue-700'
                                  }`}
                                  style={{ width: `${occupancyPct}%` }}
                                />
                              </div>
                              {nearestExpiring && (
                                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1 flex items-center gap-1.5 tabular-nums">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>
                                    1 sewa otomatis kosong: {getTenantRemainingLabel(nearestExpiring.expiresAt, nowMs)}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* 7 / 14 / 30 Day Duration Selector */}
                            <div
                              className="pt-1.5 grid grid-cols-3 gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {DURATION_OPTIONS.map((opt) => {
                                const selected = chosenDuration === opt.days;
                                const price = getPriceForDuration(tenant, opt.days);
                                return (
                                  <button
                                    key={opt.days}
                                    type="button"
                                    onClick={() =>
                                      setSelectedDurations((prev) => ({
                                        ...prev,
                                        [tenant.id]: opt.days,
                                      }))
                                    }
                                    className={`px-2 py-1.5 rounded-lg border text-left transition-all ${
                                      selected
                                        ? 'bg-blue-50 border-blue-700 text-blue-900 ring-1 ring-blue-700/20'
                                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                                    }`}
                                  >
                                    <div className="text-[10px] font-semibold">{opt.label}</div>
                                    <div className="text-xs font-bold font-mono tabular-nums">
                                      {formatUSD(price)}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div
                            className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={occ.available <= 0}
                              onClick={() => handleOpenRentModal(tenant, chosenDuration)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-600 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <DoorOpen className="w-3.5 h-3.5" />
                              {occ.available > 0
                                ? `Sewa ${chosenDuration}H (${formatUSD(activePrice)})`
                                : 'Kamar Penuh'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenChatWithTenant(tenant)}
                              className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              Tanya Pemilik
                            </button>
                            {user && (user.role === 'admin' || user.uid === tenant.ownerId) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setHardDeleteError(null);
                                  setHardDeleteTarget(tenant);
                                }}
                                title="Hard Delete Tenant ini secara permanen"
                                aria-label={`Hard Delete ${tenant.title}`}
                                className="inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hard Delete
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Interactive GTA San Andreas Map */}
          <div className="lg:col-span-6">
            <InteractivePropertyMap
              properties={mappedTenantsForMap}
              selectedPropertyId={selectedTenantId}
              hoveredPropertyId={hoveredTenantId}
              onSelectProperty={(p) => setSelectedTenantId(p ? p.id : null)}
              onOpenDetail={(p) => {
                const target = tenants.find((t) => t.id === p.id);
                if (target) handleOpenRentModal(target);
              }}
              onOpenChat={(p) => {
                const target = tenants.find((t) => t.id === p.id);
                if (target) onOpenChatWithTenant(target);
              }}
              filterByViewport={filterByViewport}
              onToggleViewportFilter={setFilterByViewport}
              onBoundsChange={setMapBounds}
            />
          </div>
        </div>
      </div>

      {/* Room Rental Modal (7 / 14 / 30 Hari) */}
      {rentModalTenant && rentModalOccupancy && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmRent}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-blue-700">Konfirmasi Sewa Kamar Tenant</div>
                <h3 className="text-base font-bold text-slate-900 mt-0.5 line-clamp-1">
                  {rentModalTenant.title}
                </h3>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {rentModalTenant.address}, {rentModalTenant.city}
                  {rentModalTenant.icNumber ? ` · IC: ${rentModalTenant.icNumber}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRentModalTenant(null)}
                className="p-1 text-slate-500 hover:text-slate-800 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {rentError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {rentError}
              </div>
            )}

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center justify-between tabular-nums">
              <span>Kamar Kosong Saat Ini:</span>
              <strong className="text-emerald-700">
                {rentModalOccupancy.available} dari {rentModalOccupancy.totalRooms} Kamar
              </strong>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Pilih Durasi Sewa Kamar *
              </label>
              <div className="grid grid-cols-3 gap-2">
                {DURATION_OPTIONS.map((opt) => {
                  const active = rentDuration === opt.days;
                  const price = getPriceForDuration(rentModalTenant, opt.days);
                  return (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setRentDuration(opt.days)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        active
                          ? 'bg-blue-50 border-blue-700 text-blue-900 ring-2 ring-blue-600/20'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
                        {formatUSD(price)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Jumlah Kamar yang Disewa *
              </label>
              <input
                type="number"
                required
                min={1}
                max={Math.max(1, rentModalOccupancy.available)}
                value={rentRoomsCount}
                onChange={(e) =>
                  setRentRoomsCount(
                    Math.max(1, Math.min(Math.max(1, rentModalOccupancy.available), Number(e.target.value) || 1))
                  )
                }
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1 text-xs">
              <div className="flex items-center justify-between text-slate-700">
                <span>Total Biaya Sewa ({rentRoomsCount} kamar × {rentDuration} hari)</span>
                <span className="text-sm font-bold font-mono tabular-nums text-blue-800">
                  {formatUSD(getPriceForDuration(rentModalTenant, rentDuration) * rentRoomsCount)}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Otomatis Kosong (Expired) Pada:</span>
                <span className="font-mono">
                  {new Date(nowMs + rentDuration * 86400_000).toLocaleString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={renting}
                onClick={() => setRentModalTenant(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={renting || rentModalOccupancy.available < rentRoomsCount}
                className="px-5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg"
              >
                {renting ? 'Memproses Sewa...' : 'Konfirmasi Sewa Kamar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Hard Delete Tenant Confirmation Modal (Admin & Owner) */}
      {hardDeleteTarget &&
        user &&
        (user.role === 'admin' || user.uid === hardDeleteTarget.ownerId) && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3 text-red-700">
                <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Konfirmasi Hard Delete Tenant
                  </h3>
                  <p className="text-xs text-slate-500">
                    Menghapus permanen agar penyimpanan Firebase tetap ringan.
                  </p>
                </div>
              </div>
              {hardDeleteError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {hardDeleteError}
                </div>
              )}
              <p className="text-sm text-slate-600 leading-relaxed">
                Anda akan menghapus secara permanen panel Tenant{' '}
                <strong>{hardDeleteTarget.title}</strong> beserta seluruh riwayat sewa kamar, percakapan chat, dan notifikasi terkait dari Firebase.
              </p>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={deletingTenant}
                  onClick={() => setHardDeleteTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingTenant}
                  onClick={() => void handleConfirmHardDelete()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg"
                >
                  {deletingTenant ? 'Menghapus Permanen...' : 'Ya, Hard Delete Permanen'}
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
