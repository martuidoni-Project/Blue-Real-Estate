import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Bell,
  Bookmark,
  Building2,
  ChevronDown,
  LogOut,
  MapPin,
  MessageSquare,
  Search,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { ChatPanel } from './components/ChatPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InteractivePropertyMap } from './components/InteractivePropertyMap';
import { PropertyDetailModal } from './components/PropertyDetailModal';
import { PropertyImage } from './components/PropertyImage';
import { RoleDashboards } from './components/RoleDashboards';
import { TenantPanelView } from './components/TenantPanelView';
import { VerificationAndPublishView } from './components/VerificationAndPublishView';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  ensureUserProfile,
  getOrCreateChatThread,
  markNotificationRead,
  seedInitialCatalog,
  seedInitialTenants,
  syncExpiredTenantBookings,
  toggleFavoriteProperty,
} from './lib/firestoreService';
import {
  type AppNotification,
  type ChatThread,
  formatUSD,
  formatTimestamp,
  getRoleLabel,
  type ListingType,
  PROPERTY_TYPE_LABELS,
  type PropertyListing,
  type PropertyType,
  type TenantBooking,
  type TenantListing,
  type UserProfile,
} from './types';

type AppView = 'explore' | 'tenant' | 'publish' | 'dashboard';

function BlueRealEstateApp() {
  const [view, setView] = useState<AppView>('explore');

  // Auth & Profile
  const [authReady, setAuthReady] = useState(false);
  const [firebaseEmail, setFirebaseEmail] = useState('');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Catalog & Map States
  const [activeProperties, setActiveProperties] = useState<PropertyListing[]>([]);
  const [loadingProperties, setLoadingProperties] = useState(true);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<PropertyListing | null>(null);
  const [detailProperty, setDetailProperty] = useState<PropertyListing | null>(null);
  const [hoveredPropertyId, setHoveredPropertyId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [listingFilter, setListingFilter] = useState<'all' | ListingType>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | PropertyType>('all');
  const [maxPrice, setMaxPrice] = useState<number>(0);
  const [filterByViewport, setFilterByViewport] = useState(false);
  const [mapBounds, setMapBounds] = useState<{
    north: number;
    south: number;
    east: number;
    west: number;
  } | null>(null);

  // Real-time Chat & Notifications
  const [activeChatThread, setActiveChatThread] = useState<ChatThread | null>(null);
  const [chatOpenSignal, setChatOpenSignal] = useState(0);
  const [chatSyncing, setChatSyncing] = useState(false);
  const openingChatRef = useRef<string | null>(null);
  const pendingChatPropertyRef = useRef<PropertyListing | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [liveToast, setLiveToast] = useState<AppNotification | null>(null);
  const seenNotifIdsRef = useRef<Record<string, boolean>>({});
  const initialNotifLoadRef = useRef(true);
  const [seeding, setSeeding] = useState(false);

  // Tenant / Sewa Kamar States
  const [activeTenants, setActiveTenants] = useState<TenantListing[]>([]);
  const [loadingTenants, setLoadingTenants] = useState(true);
  const [activeTenantBookings, setActiveTenantBookings] = useState<TenantBooking[]>([]);
  const [seedingTenants, setSeedingTenants] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const mapSectionRef = useRef<HTMLElement>(null);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserProfile(null);
        setFirebaseEmail('');
        setFavoriteIds([]);
        setNotifications([]);
        setActiveChatThread(null);
        setAuthReady(true);
        return;
      }
      setFirebaseEmail(fbUser.email || '');
      try {
        const profile = await ensureUserProfile(fbUser);
        setUserProfile(profile);
      } catch (err) {
        console.error('Auth profile error:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Live User Profile listener (reflects automatic Visitor -> Pemilik Properti promotion immediately)
  useEffect(() => {
    if (!authReady || !userProfile?.uid) return;
    const unsub = onSnapshot(
      doc(db, 'users', userProfile.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Omit<UserProfile, 'role'> & { role: string };
          setUserProfile(
            data.role === 'agent'
              ? ({ ...data, role: 'owner' } as UserProfile)
              : (data as UserProfile)
          );
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${userProfile.uid}`)
    );
    return unsub;
  }, [authReady, userProfile?.uid]);

  // Public Active Properties listener
  useEffect(() => {
    const q = query(
      collection(db, 'properties'),
      where('status', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PropertyListing, 'id'>),
        }));
        setActiveProperties(list);
        setLoadingProperties(false);
      },
      (err) => {
        setLoadingProperties(false);
        handleFirestoreError(err, OperationType.LIST, 'properties');
      }
    );
    return unsub;
  }, []);

  // Public Active Tenant Listings & Active Bookings listeners + 30s auto-vacate ticker
  useEffect(() => {
    const ticker = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(ticker);
  }, []);

  useEffect(() => {
    const qTenants = query(
      collection(db, 'tenantListings'),
      where('status', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const unsubTenants = onSnapshot(
      qTenants,
      (snap) => {
        setActiveTenants(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TenantListing, 'id'>),
          }))
        );
        setLoadingTenants(false);
      },
      (err) => {
        setLoadingTenants(false);
        handleFirestoreError(err, OperationType.LIST, 'tenantListings');
      }
    );

    const qBookings = query(
      collection(db, 'tenantBookings'),
      where('status', '==', 'active'),
      limit(200)
    );
    const unsubBookings = onSnapshot(
      qBookings,
      (snap) => {
        setActiveTenantBookings(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TenantBooking, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tenantBookings')
    );

    return () => {
      unsubTenants();
      unsubBookings();
    };
  }, []);

  // Automatically persist 'expired' status when active bookings pass their expiration timestamp
  useEffect(() => {
    if (!userProfile || activeTenantBookings.length === 0) return;
    void syncExpiredTenantBookings(activeTenantBookings, userProfile);
  }, [userProfile, activeTenantBookings, nowMs]);

  // Signed-in Listeners: Favorites & Notifications
  useEffect(() => {
    if (!authReady || !userProfile?.uid) return;

    const uid = userProfile.uid;
    initialNotifLoadRef.current = true;
    seenNotifIdsRef.current = {};

    const unsubFav = onSnapshot(
      query(collection(db, 'users', uid, 'favorites'), limit(50)),
      (snap) => {
        setFavoriteIds(snap.docs.map((d) => d.id));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/favorites`)
    );

    const unsubNotif = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('recipientId', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(25)
      ),
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AppNotification, 'id'>),
        }));
        setNotifications(items);

        if (initialNotifLoadRef.current) {
          items.forEach((n) => {
            seenNotifIdsRef.current[n.id] = true;
          });
          initialNotifLoadRef.current = false;
        } else {
          const newest = items.find((n) => !n.read && !seenNotifIdsRef.current[n.id]);
          if (newest) {
            seenNotifIdsRef.current[newest.id] = true;
            setLiveToast(newest);
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    return () => {
      unsubFav();
      unsubNotif();
    };
  }, [authReady, userProfile?.uid]);

  // Auto-dismiss live toast
  useEffect(() => {
    if (!liveToast) return;
    const timer = setTimeout(() => setLiveToast(null), 6500);
    return () => clearTimeout(timer);
  }, [liveToast]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      pendingChatPropertyRef.current = null;
      setAuthError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
    }
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    pendingChatPropertyRef.current = null;
    await signOut(auth);
    setView('explore');
  };

  const handleOpenChatForProperty = async (property: PropertyListing) => {
    if (!userProfile) {
      pendingChatPropertyRef.current = property;
      await handleSignIn();
      return;
    }
    if (activeChatThread?.propertyId === property.id) {
      setChatOpenSignal((n) => n + 1);
      setDetailProperty(null);
      return;
    }
    if (openingChatRef.current === property.id) {
      return;
    }
    openingChatRef.current = property.id;
    setAuthError(null);

    const deterministicId = `${property.id}_${userProfile.uid}`.slice(0, 128);
    const optimisticThread: ChatThread = {
      id: deterministicId,
      propertyId: property.id,
      propertyTitle: property.title,
      propertyImage: property.imageUrl,
      visitorId: userProfile.uid,
      visitorName: userProfile.displayName,
      agentId: property.ownerId || property.agentId,
      agentName: property.ownerName || property.agentName || 'Pemilik Properti',
      ownerId: property.ownerId,
      status: 'open',
      lastMessage: 'Memulai konsultasi properti...',
      lastSenderId: userProfile.uid,
    };

    // Pop open panel immediately on click/tap (especially responsive on mobile)
    setActiveChatThread(optimisticThread);
    setChatSyncing(true);
    setChatOpenSignal((n) => n + 1);
    setDetailProperty(null);

    try {
      const thread = await getOrCreateChatThread({
        property,
        visitor: userProfile,
        visitorEmail: firebaseEmail,
      });
      setActiveChatThread(thread);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal membuka panel chat.');
      setActiveChatThread(null);
    } finally {
      setChatSyncing(false);
      if (openingChatRef.current === property.id) {
        openingChatRef.current = null;
      }
    }
  };

  // Auto-open pending chat immediately after Google Sign-In finishes
  useEffect(() => {
    if (userProfile && pendingChatPropertyRef.current) {
      const pending = pendingChatPropertyRef.current;
      pendingChatPropertyRef.current = null;
      void handleOpenChatForProperty(pending);
    }
  }, [userProfile?.uid]);

  const handleToggleFavorite = async (property: PropertyListing) => {
    if (!userProfile) {
      await handleSignIn();
      return;
    }
    await toggleFavoriteProperty({
      userId: userProfile.uid,
      propertyId: property.id,
      isCurrentlyFavorite: favoriteIds.includes(property.id),
    });
  };

  const handleSeedFromBanner = async () => {
    if (!userProfile || userProfile.role !== 'admin' || seeding) return;
    setSeeding(true);
    try {
      await seedInitialCatalog(userProfile, firebaseEmail);
    } finally {
      setSeeding(false);
    }
  };

  const handleSeedTenants = async () => {
    if (!userProfile || userProfile.role !== 'admin' || seedingTenants) return;
    setSeedingTenants(true);
    try {
      await seedInitialTenants(userProfile, firebaseEmail);
    } finally {
      setSeedingTenants(false);
    }
  };

  const handleOpenChatForTenant = async (tenant: TenantListing) => {
    const adapted: PropertyListing = {
      id: tenant.id,
      title: tenant.title,
      description: tenant.description,
      price: tenant.price7Days,
      listingType: 'rent',
      propertyType: 'apartment',
      status: 'active',
      city: tenant.city,
      address: tenant.address,
      lat: tenant.lat,
      lng: tenant.lng,
      bedrooms: tenant.totalRooms,
      bathrooms: 1,
      landArea: 0,
      buildingArea: 0,
      imageUrl: tenant.imageUrl,
      ownerId: tenant.ownerId,
      ownerName: tenant.ownerName,
      agentId: tenant.ownerId,
      agentName: tenant.ownerName,
      featured: false,
    };
    await handleOpenChatForProperty(adapted);
  };

  const filteredProperties = useMemo(() => {
    return activeProperties.filter((p) => {
      if (listingFilter !== 'all' && p.listingType !== listingFilter) return false;
      if (typeFilter !== 'all' && p.propertyType !== typeFilter) return false;
      if (maxPrice > 0 && p.price > maxPrice) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${p.title} ${p.city} ${p.address}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filterByViewport && mapBounds) {
        if (
          p.lat > mapBounds.north ||
          p.lat < mapBounds.south ||
          p.lng > mapBounds.east ||
          p.lng < mapBounds.west
        ) {
          return false;
        }
      }
      return true;
    });
  }, [activeProperties, listingFilter, typeFilter, maxPrice, searchQuery, filterByViewport, mapBounds]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const uniqueCitiesCount = new Set(activeProperties.map((p) => p.city)).size;

  const scrollToMap = () => {
    setView('explore');
    setTimeout(() => {
      mapSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">

      {/* Real-Time Notification Toast */}
      {liveToast && (
        <div
          role="status"
          className="fixed top-20 right-4 z-50 max-w-sm w-full bg-white border border-blue-200 rounded-xl shadow-lg p-4 flex items-start gap-3"
        >
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-slate-900">{liveToast.title}</div>
            <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{liveToast.message}</p>
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  void markNotificationRead(liveToast.id);
                  setLiveToast(null);
                  setView('dashboard');
                }}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                Buka Dasbor
              </button>
              <button
                type="button"
                onClick={() => setLiveToast(null)}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Navigation Bar: Strict 3-Zone Contract */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <button
            type="button"
            onClick={() => setView('explore')}
            className="text-2xl font-semibold tracking-tight text-[#0A1628] font-display whitespace-nowrap shrink-0 cursor-pointer"
          >
            Blue Real Estate
          </button>

          {/* Zone 2: Concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setView('explore')}
              className={`hover:text-[#0A1628] transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                view === 'explore' ? 'text-[#0A1628] border-[#0A1628]' : 'border-transparent'
              }`}
            >
              Properti
            </button>
            <button
              type="button"
              onClick={scrollToMap}
              className="hover:text-[#0A1628] transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 border-transparent"
            >
              Peta Interaktif
            </button>
            <button
              type="button"
              onClick={() => setView('tenant')}
              className={`hover:text-[#0A1628] transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                view === 'tenant' ? 'text-[#0A1628] border-[#0A1628]' : 'border-transparent'
              }`}
            >
              Sewa Kamar
            </button>
            <button
              type="button"
              onClick={() => setView('publish')}
              className={`hover:text-[#0A1628] transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                view === 'publish' ? 'text-[#0A1628] border-[#0A1628]' : 'border-transparent'
              }`}
            >
              Pasarkan Properti
            </button>
            <button
              type="button"
              onClick={() => (userProfile ? setView('dashboard') : void handleSignIn())}
              className={`hover:text-[#0A1628] transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                view === 'dashboard' ? 'text-[#0A1628] border-[#0A1628]' : 'border-transparent'
              }`}
            >
              Dasbor
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="relative shrink-0">
            {!userProfile ? (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Masuk dengan Google
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <UserIcon className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <span className="max-w-[120px] truncate">{userProfile.displayName}</span>
                  {unreadCount > 0 && (
                    <span className="font-mono tabular-nums text-blue-700">({unreadCount})</span>
                  )}
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden z-50">
                    <div className="p-4 border-b border-slate-200 bg-slate-50">
                      <div className="text-sm font-bold text-slate-900 truncate">{userProfile.displayName}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {getRoleLabel(userProfile.role)}
                      </div>
                    </div>

                    {/* Recent Real-Time Notifications Preview */}
                    <div className="p-3 border-b border-slate-200">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
                        <span>Notifikasi Terbaru</span>
                        <span className="font-mono tabular-nums text-blue-700">{unreadCount} baru</span>
                      </div>
                      {notifications.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">Belum ada notifikasi.</p>
                      ) : (
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {notifications.slice(0, 4).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => {
                                void markNotificationRead(n.id);
                                setAccountMenuOpen(false);
                                setView('dashboard');
                              }}
                              className={`w-full text-left p-2 rounded-lg text-xs transition-colors ${
                                n.read ? 'hover:bg-slate-50 text-slate-600' : 'bg-blue-50 text-slate-900'
                              }`}
                            >
                              <div className="font-semibold truncate">{n.title}</div>
                              <div className="text-slate-500 line-clamp-1">{n.message}</div>
                              <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                {formatTimestamp(n.createdAt)}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="p-2 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setView('dashboard');
                        }}
                        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                      >
                        Buka Dasbor {getRoleLabel(userProfile.role)}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setView('tenant');
                        }}
                        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                      >
                        Sewa Kamar / Tenant
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setView('publish');
                        }}
                        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                      >
                        Pasarkan Properti
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="w-full flex items-center gap-2 text-left px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Keluar Akun
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Mobile Secondary Quick Nav */}
        <div className="flex md:hidden border-t border-slate-100 px-4 py-2 gap-4 overflow-x-auto text-xs font-medium text-slate-600">
          <button type="button" onClick={() => setView('explore')} className="whitespace-nowrap shrink-0">
            Properti
          </button>
          <button type="button" onClick={scrollToMap} className="whitespace-nowrap shrink-0">
            Peta Interaktif
          </button>
          <button
            type="button"
            onClick={() => setView('tenant')}
            className={`whitespace-nowrap shrink-0 ${view === 'tenant' ? 'text-[#0A1628] font-semibold' : ''}`}
          >
            Sewa Kamar
          </button>
          <button type="button" onClick={() => setView('publish')} className="whitespace-nowrap shrink-0">
            Pasarkan Properti
          </button>
          <button
            type="button"
            onClick={() => (userProfile ? setView('dashboard') : void handleSignIn())}
            className="whitespace-nowrap shrink-0"
          >
            Dasbor
          </button>
        </div>
      </header>

      {authError && (
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 mt-4">
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between">
            <span>{authError}</span>
            <button type="button" onClick={() => setAuthError(null)} className="font-semibold underline">
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* MAIN CONTENT ROUTER */}
      <main className="flex-1">
        {view === 'explore' && (
          <>
            {/* 1. Storefront Hero Section — Elegant Architectural Background */}
            <section className="relative overflow-hidden bg-gradient-to-br from-[#060E1B] via-[#0B1F42] to-[#0A1628] text-white border-b border-slate-800">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-35 bg-[linear-gradient(to_right,rgba(148,163,184,0.12)_1px,transparent_1px),linear-gradient(to_bottom,rgba(148,163,184,0.12)_1px,transparent_1px)] bg-[size:48px_48px]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-28 -right-24 w-[460px] h-[460px] rounded-full bg-blue-600/20 blur-3xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-32 left-1/3 w-[380px] h-[380px] rounded-full bg-sky-400/10 blur-3xl"
              />

              <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 py-12 lg:py-16">
                <div className="max-w-3xl space-y-5">
                  <div className="text-xs font-medium text-[#D9B978] tracking-wide">
                    Blue Real Estate · Portal Properti GTA San Andreas
                  </div>
                  <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] font-semibold text-white leading-[1.08] tracking-tight text-balance">
                    Temukan & Pasarkan Property di kota Jogjagamers
                  </h1>
                  <p className="text-base text-slate-300 leading-relaxed max-w-2xl">
                    Jelajahi properti di Los Santos, San Fierro, Las Venturas, hingga Red County melalui peta interaktif San Andreas. Saat Visitor memasang iklan, peran otomatis berubah menjadi Pemilik Properti dan langsung dapat bertransaksi real-time dengan Visitor di Panel Chat tanpa izin Admin.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={scrollToMap}
                      className="px-5 py-3 text-sm font-semibold text-[#0A1628] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shadow-sm"
                    >
                      Jelajahi Peta Properti
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('tenant')}
                      className="px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shadow-sm"
                    >
                      Sewa Kamar / Tenant
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('publish')}
                      className="px-5 py-3 text-sm font-semibold text-white bg-white/10 border border-white/25 hover:bg-white/15 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Pasarkan Properti Saya
                    </button>
                  </div>
                </div>

                {/* Full-Width 4-Column Summary Strip Below Hero */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-10 pt-8 border-t border-white/15">
                  <div>
                    <div className="text-xs text-slate-400">Iklan Properti Aktif</div>
                    <div className="text-2xl font-bold text-white font-mono tabular-nums mt-0.5">
                      {activeProperties.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Wilayah Cakupan</div>
                    <div className="text-2xl font-bold text-white font-mono tabular-nums mt-0.5">
                      {uniqueCitiesCount || 1} Kota
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Sistem Peran</div>
                    <div className="text-2xl font-bold text-white mt-0.5">Visitor · Pemilik · Admin</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Transaksi Panel Chat</div>
                    <div className="text-2xl font-bold text-white mt-0.5">Real-Time Langsung</div>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. Interactive Map & Property Catalog Split */}
            <section ref={mapSectionRef} id="map-explorer" className="max-w-[1400px] mx-auto px-4 sm:px-6 py-10 space-y-6">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <h2 className="text-3xl font-semibold text-[#0A1628] tracking-tight">
                    Pencarian Lokasi Properti pada Peta GTA San Andreas
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Klik penanda harga pada peta atau pilih distrik San Andreas untuk menyaring daftar properti yang tersedia.
                  </p>
                </div>

                {/* Interactive Filter Tabs */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                    {(
                      [
                        { id: 'all', label: 'Semua' },
                        { id: 'sale', label: 'Dijual' },
                        { id: 'rent', label: 'Disewa' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setListingFilter(tab.id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          listingFilter === tab.id
                            ? 'bg-white text-blue-800 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="Filter tipe properti"
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as 'all' | PropertyType)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="all">Semua Tipe</option>
                    <option value="house">Rumah</option>
                    <option value="apartment">Apartemen</option>
                    <option value="villa">Vila</option>
                    <option value="commercial">Komersial</option>
                    <option value="land">Tanah</option>
                  </select>

                  <select
                    aria-label="Filter harga maksimum"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(Number(e.target.value))}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    <option value={0}>Semua Harga</option>
                    <option value={250000}>Maks $250,000</option>
                    <option value={500000}>Maks $500,000</option>
                    <option value={1000000}>Maks $1,000,000</option>
                    <option value={2500000}>Maks $2,500,000</option>
                  </select>
                </div>
              </div>

              {/* Admin Empty-DB One-Click Catalog Seed Banner */}
              {!loadingProperties && activeProperties.length === 0 && (
                <div className="bg-white border border-blue-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Katalog Properti Belum Terisi
                    </h3>
                    <p className="text-sm text-slate-600 mt-0.5">
                      {userProfile?.role === 'admin'
                        ? 'Sebagai Administrator, Anda dapat memuat 5 properti awal GTA San Andreas (Los Santos, San Fierro, Las Venturas) ke Firestore dengan satu klik.'
                        : 'Masuk sebagai Visitor dan pasang iklan pertama Anda—peran Anda otomatis berubah menjadi Pemilik Properti tanpa persetujuan Admin.'}
                    </p>
                  </div>
                  {userProfile?.role === 'admin' ? (
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={() => void handleSeedFromBanner()}
                      className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      {seeding ? 'Memuat Properti...' : 'Muat 5 Properti Awal'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setView('publish')}
                      className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Pasarkan Properti
                    </button>
                  )}
                </div>
              )}

              {/* Split Catalog & Google Map */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Property List Column */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="relative flex items-center bg-white border border-slate-300 rounded-lg px-3 py-2">
                    <Search className="w-4 h-4 text-slate-400 mr-2 shrink-0" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari nama properti, jalan, atau kota..."
                      className="w-full text-sm focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="tabular-nums">
                      Menampilkan {filteredProperties.length} properti
                    </span>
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

                  <div className="space-y-3.5 lg:max-h-[600px] lg:overflow-y-auto pr-0.5">
                    {loadingProperties ? (
                      Array.from({ length: 3 }).map((_, idx) => (
                        <div
                          key={idx}
                          className="h-44 rounded-xl bg-slate-200/70 animate-pulse border border-slate-200"
                        />
                      ))
                    ) : filteredProperties.length === 0 ? (
                      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                        Tidak ada properti yang sesuai dengan filter pencarian Anda.
                      </div>
                    ) : (
                      filteredProperties.map((prop) => {
                        const isSelected = selectedProperty?.id === prop.id;
                        const isFav = favoriteIds.includes(prop.id);
                        return (
                          <article
                            key={prop.id}
                            onMouseEnter={() => setHoveredPropertyId(prop.id)}
                            onMouseLeave={() => setHoveredPropertyId(null)}
                            onClick={() => setSelectedProperty(prop)}
                            className={`bg-white border rounded-xl overflow-hidden transition-all cursor-pointer ${
                              isSelected
                                ? 'border-blue-800 ring-2 ring-blue-900/15 shadow-sm'
                                : 'border-slate-200/90 hover:border-blue-300 hover:shadow-[0_12px_32px_-16px_rgba(10,22,40,0.18)]'
                            }`}
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-12">
                              <div className="sm:col-span-5 aspect-[4/3] sm:aspect-auto sm:h-full bg-slate-100">
                                <PropertyImage
                                  src={prop.imageUrl}
                                  alt={prop.title}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="sm:col-span-7 p-4 flex flex-col justify-between space-y-2.5">
                                <div>
                                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                                    <span>{PROPERTY_TYPE_LABELS[prop.propertyType]}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{prop.listingType === 'sale' ? 'Dijual' : 'Disewa'}</span>
                                  </div>
                                  <h3 className="text-base font-semibold text-[#0A1628] mt-0.5 line-clamp-1">
                                    {prop.title}
                                  </h3>
                                  <div className="text-base font-bold text-blue-800 tabular-nums mt-1">
                                    {formatUSD(prop.price, prop.listingType)}
                                  </div>
                                  <p className="text-xs text-slate-500 flex items-center gap-1 mt-1 line-clamp-1">
                                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span>{prop.address}, {prop.city}</span>
                                  </p>
                                  {(prop.bedrooms > 0 || prop.bathrooms > 0 || prop.buildingArea > 0) && (
                                    <div className="text-xs text-slate-600 mt-1.5 tabular-nums">
                                      {prop.bedrooms > 0 ? `${prop.bedrooms} KT · ` : ''}
                                      {prop.bathrooms > 0 ? `${prop.bathrooms} KM · ` : ''}
                                      {prop.buildingArea > 0 ? `LB ${prop.buildingArea} m²` : ''}
                                    </div>
                                  )}
                                </div>

                                <div
                                  className="flex items-center gap-2 pt-1 border-t border-slate-100"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => setDetailProperty(prop)}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                                  >
                                    Detail
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenChatForProperty(prop)}
                                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-md transition-colors whitespace-nowrap"
                                  >
                                    <MessageSquare className="w-3 h-3" />
                                    Tanya Pemilik
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Simpan ${prop.title}`}
                                    onClick={() => void handleToggleFavorite(prop)}
                                    className={`p-1.5 rounded-md border transition-colors ${
                                      isFav
                                        ? 'border-blue-300 bg-blue-50 text-blue-700'
                                        : 'border-slate-200 text-slate-500 hover:text-blue-700'
                                    }`}
                                  >
                                    <Bookmark className={`w-3.5 h-3.5 ${isFav ? 'fill-blue-700' : ''}`} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* GTA San Andreas Interactive Map Panel */}
                <div className="lg:col-span-7">
                  <InteractivePropertyMap
                    properties={filteredProperties}
                    selectedPropertyId={selectedProperty?.id || null}
                    hoveredPropertyId={hoveredPropertyId}
                    onSelectProperty={setSelectedProperty}
                    onOpenDetail={setDetailProperty}
                    onOpenChat={(prop) => void handleOpenChatForProperty(prop)}
                    filterByViewport={filterByViewport}
                    onToggleViewportFilter={setFilterByViewport}
                    onBoundsChange={setMapBounds}
                  />
                </div>
              </div>
            </section>

            {/* 3. Trust & Direct Marketing Process Section */}
            <section className="bg-white border-t border-slate-200/80 py-14">
              <div className="max-w-[1400px] mx-auto px-4 sm:px-6">
                <div className="max-w-2xl mb-8">
                  <h2 className="text-3xl font-semibold text-[#0A1628] tracking-tight">
                    Pasarkan & Transaksikan Properti Secara Langsung dalam Tiga Langkah
                  </h2>
                  <p className="text-sm text-slate-600 mt-1.5">
                    Platform ini menggunakan 3 peran (Visitor, Pemilik Properti, Admin) agar transaksi properti berlangsung cepat dan transparan.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="p-6 rounded-xl bg-[#f7f8fb] border border-slate-200/90 space-y-2.5">
                    <div className="flex items-center gap-2 text-[#0A1628] font-semibold text-sm">
                      <ShieldCheck className="w-4 h-4 text-blue-800" />
                      <span>01. Masuk Sebagai Visitor</span>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Setiap pengguna baru masuk sebagai Visitor dan dapat langsung menanyakan properti kepada Pemilik Properti tanpa perlu izin Admin.
                    </p>
                  </div>
                  <div className="p-6 rounded-xl bg-[#f7f8fb] border border-slate-200/90 space-y-2.5">
                    <div className="flex items-center gap-2 text-[#0A1628] font-semibold text-sm">
                      <Building2 className="w-4 h-4 text-blue-800" />
                      <span>02. Otomatis Jadi Pemilik Properti</span>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Saat Visitor memasang iklan dengan harga Dolar ($), BBCode foto, dan titik peta GTA San Andreas, peran otomatis berubah menjadi Pemilik Properti.
                    </p>
                  </div>
                  <div className="p-6 rounded-xl bg-[#f7f8fb] border border-slate-200/90 space-y-2.5">
                    <div className="flex items-center gap-2 text-[#0A1628] font-semibold text-sm">
                      <MessageSquare className="w-4 h-4 text-blue-800" />
                      <span>03. Transaksi Real-Time di Panel Chat</span>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Visitor dan Pemilik Properti dapat bernegosiasi dan bertransaksi secara real-time di Panel Chat sementara Admin menjaga keamanan platform.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {view === 'tenant' && (
          <TenantPanelView
            user={userProfile}
            userEmail={firebaseEmail}
            tenants={activeTenants}
            activeBookings={activeTenantBookings}
            nowMs={nowMs}
            loadingTenants={loadingTenants}
            seedingTenants={seedingTenants}
            onSeedTenants={() => void handleSeedTenants()}
            onSignIn={() => void handleSignIn()}
            onOpenChatWithTenant={(tenant) => void handleOpenChatForTenant(tenant)}
            onGoToDashboard={() => (userProfile ? setView('dashboard') : void handleSignIn())}
          />
        )}

        {view === 'publish' && (
          <VerificationAndPublishView
            user={userProfile}
            userEmail={firebaseEmail}
            onSignIn={() => void handleSignIn()}
            onPublished={() => setView('dashboard')}
          />
        )}

        {view === 'dashboard' && userProfile && (
          <RoleDashboards
            user={userProfile}
            userEmail={firebaseEmail}
            allActiveProperties={activeProperties}
            favoriteIds={favoriteIds}
            notifications={notifications}
            onGoToPublish={() => setView('publish')}
            onGoToTenant={() => setView('tenant')}
            onOpenDetail={setDetailProperty}
            onOpenChat={(prop) => void handleOpenChatForProperty(prop)}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="bg-[#070F1E] border-t border-slate-800 py-8 mt-auto text-slate-400">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs">
          <div>
            <span className="font-display text-base font-semibold text-white">Blue Real Estate</span>
            <span className="mx-2 text-slate-600">·</span>
            <span>© {new Date().getFullYear()} Seluruh hak cipta dilindungi.</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-slate-400">
            <span>
              Peta Interaktif Wilayah San Andreas · Los Santos · San Fierro · Las Venturas
            </span>
          </div>
        </div>
      </footer>

      {/* Property Detail Modal */}
      <PropertyDetailModal
        property={detailProperty}
        isFavorite={detailProperty ? favoriteIds.includes(detailProperty.id) : false}
        onClose={() => setDetailProperty(null)}
        onToggleFavorite={(prop) => void handleToggleFavorite(prop)}
        onStartChat={(prop) => void handleOpenChatForProperty(prop)}
      />

      {/* Floating Visitor-to-Owner Live Chat Panel */}
      <ChatPanel
        thread={activeChatThread}
        currentUser={userProfile}
        currentEmail={firebaseEmail}
        openSignal={chatOpenSignal}
        syncing={chatSyncing}
        onClose={() => {
          setActiveChatThread(null);
          setChatSyncing(false);
        }}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BlueRealEstateApp />
    </ErrorBoundary>
  );
}
