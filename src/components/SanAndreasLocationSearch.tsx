import { useMemo, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { SAN_ANDREAS_DISTRICTS, type SanAndreasDistrict } from '../data/sanAndreasMapData';

interface SanAndreasLocationSearchProps {
  placeholder?: string;
  onSelectDistrict: (district: SanAndreasDistrict) => void;
  className?: string;
}

export function SanAndreasLocationSearch({
  placeholder = 'Cari distrik GTA San Andreas (mis. Mulholland, Grove Street, The Strip, Paradiso)...',
  onSelectDistrict,
  className = '',
}: SanAndreasLocationSearchProps) {
  const [queryText, setQueryText] = useState('');
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return SAN_ANDREAS_DISTRICTS.slice(0, 8);
    return SAN_ANDREAS_DISTRICTS.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.city.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q)
    ).slice(0, 8);
  }, [queryText]);

  const handlePick = (district: SanAndreasDistrict) => {
    setQueryText(`${district.name}, ${district.city}`);
    setOpen(false);
    onSelectDistrict(district);
  };

  return (
    <div className={`relative ${className}`}>
      <div className="flex items-center bg-white border border-slate-300 rounded-lg px-3 py-2 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20">
        <Search className="w-4 h-4 text-slate-400 shrink-0 mr-2" />
        <input
          type="text"
          value={queryText}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 160)}
          onChange={(e) => {
            setQueryText(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full text-sm text-slate-900 focus:outline-none"
        />
      </div>

      {open && matches.length > 0 && (
        <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-30 max-h-64 overflow-y-auto divide-y divide-slate-100">
          {matches.map((d) => (
            <button
              key={d.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handlePick(d);
              }}
              className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50/70 transition-colors flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <span className="truncate">{d.name}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {d.city} · {d.description}
                </div>
              </div>
              <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0 pt-0.5">
                X:{d.saX} Y:{d.saY}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
