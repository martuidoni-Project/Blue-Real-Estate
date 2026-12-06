import { useState } from 'react';
import { Building2, CheckCircle2, Code2, Lock } from 'lucide-react';
import { formatAsBBCode, parsePropertyImageInput } from '../lib/bbcodeImage';
import { createPropertyListing } from '../lib/firestoreService';
import {
  FIELD_LIMITS,
  GENERATED_PROPERTY_GALLERY,
  type ListingType,
  type PropertyType,
  type UserProfile,
} from '../types';
import { LocationPickerMap } from './InteractivePropertyMap';
import { PropertyImage } from './PropertyImage';

interface VerificationAndPublishViewProps {
  user: UserProfile | null;
  userEmail: string;
  agents: UserProfile[];
  onSignIn: () => void;
  onPublished: (propertyId: string) => void;
}

export function VerificationAndPublishView({
  user,
  userEmail,
  agents,
  onSignIn,
  onPublished,
}: VerificationAndPublishViewProps) {
  // Listing State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('450000');
  const [listingType, setListingType] = useState<ListingType>('sale');
  const [propertyType, setPropertyType] = useState<PropertyType>('house');
  const [propCity, setPropCity] = useState('Los Santos');
  const [propAddress, setPropAddress] = useState('Mulholland Drive No. 18, Vinewood Hills');
  const [lat, setLat] = useState(-13);
  const [lng, setLng] = useState(21.3333);
  const [imageInput, setImageInput] = useState<string>('');
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedSuccess, setPublishedSuccess] = useState<string | null>(null);

  const parsedImage = parsePropertyImageInput(imageInput);

  if (!user) {
    return (
      <section className="max-w-3xl mx-auto py-12 px-4 sm:px-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 mx-auto mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 mb-2">
            Masuk untuk Memasarkan Properti Anda
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
            Setiap pengguna dapat langsung memasarkan properti di GTA San Andreas tanpa harus menunggu persetujuan Admin atau Agen—cukup masuk dengan akun Google Anda.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-6 py-3 text-sm font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-lg transition-colors"
          >
            Masuk dengan Google
          </button>
        </div>
      </section>
    );
  }

  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError(null);
    setPublishedSuccess(null);

    if (!parsedImage.url) {
      setPublishError(
        parsedImage.error || 'Masukkan kode BBCode [img]https://...[/img] untuk foto utama properti.'
      );
      return;
    }

    setPublishing(true);
    try {
      const assignedAgent = agents.find((a) => a.uid === selectedAgentId);
      const propId = await createPropertyListing({
        user,
        email: userEmail,
        title,
        description,
        price: Number(price),
        listingType,
        propertyType,
        city: propCity,
        address: propAddress,
        lat,
        lng,
        bedrooms: 0,
        bathrooms: 0,
        landArea: 0,
        buildingArea: 0,
        imageUrl: parsedImage.url,
        agentId: assignedAgent?.uid || user.uid,
        agentName: assignedAgent?.displayName || user.displayName,
      });
      setPublishedSuccess(`Properti "${title}" berhasil diterbitkan secara langsung!`);
      setTitle('');
      setDescription('');
      setImageInput('');
      onPublished(propId);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Gagal menerbitkan properti.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <section className="max-w-5xl mx-auto py-8 px-4 sm:px-6 space-y-6">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#0A1628] to-[#13294B] text-white border border-slate-800 rounded-2xl p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="text-xs font-medium text-[#D9B978] mb-1 tracking-wide">
            Pemasaran Properti Terbuka · Tanpa Persetujuan Admin & Agen
          </div>
          <h1 className="text-3xl font-semibold text-white">
            Terbitkan Iklan Properti Baru
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Semua pengguna dapat memasarkan properti secara langsung. Iklan langsung tayang di peta interaktif, sementara Admin dan Agen memantau chat serta aktivitas transaksi.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 rounded-lg border shrink-0 bg-white/10 border-white/15 text-white">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>Akses Langsung Aktif</span>
        </div>
      </div>

      <form onSubmit={handlePublishSubmit} className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-200">
          <Building2 className="w-5 h-5 text-blue-700" />
          <h2 className="text-lg font-bold text-slate-900">Detail Properti untuk Diiklankan</h2>
        </div>

        {publishError && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {publishError}
          </div>
        )}
        {publishedSuccess && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{publishedSuccess}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Judul Iklan Properti *
            </label>
            <input
              type="text"
              required
              minLength={FIELD_LIMITS.TITLE_MIN}
              maxLength={FIELD_LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Mansion Modern Mulholland Hills Los Santos"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Kategori Penawaran *
            </label>
            <select
              value={listingType}
              onChange={(e) => setListingType(e.target.value as ListingType)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="sale">Dijual</option>
              <option value="rent">Disewakan (per Tahun)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Tipe Properti *
            </label>
            <select
              value={propertyType}
              onChange={(e) => setPropertyType(e.target.value as PropertyType)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="house">Rumah</option>
              <option value="apartment">Apartemen / Penthouse</option>
              <option value="villa">Vila</option>
              <option value="commercial">Komersial / Kantor</option>
              <option value="land">Tanah / Kavling</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Harga (Dolar / USD) *
            </label>
            <input
              type="number"
              required
              min={1}
              step={1}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="450000"
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Pendamping Chat Calon Pembeli (Opsional)
            </label>
            <select
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Saya Sendiri ({user.displayName})</option>
              {agents
                .filter((a) => a.uid !== user.uid)
                .map((agent) => (
                  <option key={agent.uid} value={agent.uid}>
                    {agent.displayName} (Agen Properti)
                  </option>
                ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Deskripsi Lengkap *
            </label>
            <textarea
              required
              rows={4}
              minLength={FIELD_LIMITS.DESCRIPTION_MIN}
              maxLength={FIELD_LIMITS.DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan keunggulan lokasi, fasilitas properti, dan akses jalan di San Andreas..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        </div>

        {/* BBCode Photo Input & Live Preview */}
        <div className="space-y-4 pt-2 border-t border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <label
                htmlFor="property-bbcode-input"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
              >
                <Code2 className="w-4 h-4 text-blue-700" />
                <span>Foto Utama Properti (BBCode [img]...[/img]) *</span>
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Tempel BBCode dari host gambar eksternal (Imgur, Postimages, Discord CDN, dll.) agar penyimpanan Firebase tetap hemat.
              </p>
            </div>
            <span className="text-[11px] font-mono text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md self-start sm:self-center shrink-0">
              Hemat Kuota Firebase
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 space-y-2.5">
              <textarea
                id="property-bbcode-input"
                required
                rows={3}
                value={imageInput}
                onChange={(e) => setImageInput(e.target.value)}
                placeholder="[img]https://i.imgur.com/contoh-mansion-vinewood.jpg[/img]"
                className="w-full px-3.5 py-2.5 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  Format didukung: <code className="text-slate-700">[img]https://...[/img]</code> ·{' '}
                  <code className="text-slate-700">[url=...][img]...[/img][/url]</code>
                </span>
                <div className="flex items-center gap-2">
                  {parsedImage.sourceType === 'url' && (
                    <button
                      type="button"
                      onClick={() => setImageInput(formatAsBBCode(imageInput))}
                      className="text-blue-700 font-semibold hover:underline"
                    >
                      Format ke [img]
                    </button>
                  )}
                  {imageInput && (
                    <button
                      type="button"
                      onClick={() => setImageInput('')}
                      className="text-slate-600 hover:text-slate-900 hover:underline"
                    >
                      Bersihkan
                    </button>
                  )}
                </div>
              </div>

              {imageInput.trim() ? (
                parsedImage.error ? (
                  <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {parsedImage.error}
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-0.5">
                    <div className="font-semibold">
                      {parsedImage.sourceType === 'bbcode'
                        ? 'BBCode [img] valid · Tautan gambar berhasil diekstrak'
                        : 'Tautan gambar valid · Siap ditayangkan'}
                    </div>
                    <div className="font-mono text-[11px] text-emerald-700 truncate">
                      {parsedImage.url}
                    </div>
                  </div>
                )
              ) : null}
            </div>

            <div className="lg:col-span-5 border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
              <div className="aspect-[4/3] w-full bg-slate-100">
                <PropertyImage
                  src={parsedImage.url}
                  alt={title || 'Pratinjau Foto Utama Properti'}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="px-3 py-2 bg-white border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
                <span>Pratinjau Foto Utama</span>
                <span className="font-mono text-slate-400">
                  {parsedImage.url ? 'Siap tampil' : 'Menunggu BBCode'}
                </span>
              </div>
            </div>
          </div>

          {/* Optional quick BBCode template presets */}
          <div className="pt-2 space-y-2">
            <div className="text-[11px] font-medium text-slate-500">
              Atau pilih contoh BBCode properti siap pakai (opsional untuk uji coba cepat):
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {GENERATED_PROPERTY_GALLERY.map((item) => {
                const isSelected = parsedImage.url === item.url;
                return (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => setImageInput(formatAsBBCode(item.url))}
                    className={`text-left rounded-xl overflow-hidden border transition-all ${
                      isSelected
                        ? 'border-blue-700 ring-2 ring-blue-600/20'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="aspect-[4/3] w-full bg-slate-100">
                      <PropertyImage src={item.url} alt={item.label} className="w-full h-full object-cover" />
                    </div>
                    <div className="px-2 py-1.5 text-[11px] font-medium text-slate-700 truncate bg-white">
                      {item.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Interactive Location Picker */}
        <div className="space-y-3 pt-2 border-t border-slate-200">
          <label className="block text-xs font-semibold text-slate-700">
            Titik Lokasi pada Peta Interaktif GTA San Andreas
          </label>
          <LocationPickerMap
            lat={lat}
            lng={lng}
            onChangeLocation={(coords) => {
              setLat(coords.lat);
              setLng(coords.lng);
              if (coords.address) setPropAddress(coords.address);
              if (coords.city) setPropCity(coords.city);
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Wilayah / Kota San Andreas *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.CITY_MAX}
                value={propCity}
                onChange={(e) => setPropCity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Lengkap *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.ADDRESS_MAX}
                value={propAddress}
                onChange={(e) => setPropAddress(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={publishing}
            className="px-6 py-3 text-sm font-semibold text-white bg-[#0A1628] hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors shadow-sm"
          >
            {publishing ? 'Menerbitkan Iklan...' : 'Terbitkan Iklan Properti Sekarang'}
          </button>
        </div>
      </form>
    </section>
  );
}
