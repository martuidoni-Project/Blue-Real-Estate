import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  BedDouble,
  Bell,
  Bookmark,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Edit3,
  Eye,
  MessageSquare,
  Plus,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { formatAsBBCode, parsePropertyImageInput } from '../lib/bbcodeImage';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  cancelTenantBooking,
  fetchStorageStats,
  getUserPrivateInfo,
  hardDeleteAuditLogAdmin,
  hardDeleteChatMessageAdmin,
  hardDeleteChatThreadCascade,
  hardDeletePropertyCascade,
  hardDeleteTenantCascade,
  markNotificationRead,
  purgeAuditLogsAdmin,
  purgeReadNotificationsAdmin,
  seedInitialCatalog,
  seedInitialTenants,
  sendChatMessage,
  syncExpiredTenantBookings,
  updatePropertyDetails,
  updatePropertyStatus,
  updateTenantListing,
  updateUserRoleAdmin,
} from '../lib/firestoreService';
import {
  type AppNotification,
  type AuditLogEntry,
  type ChatMessage,
  type ChatThread,
  computeTenantOccupancy,
  FIELD_LIMITS,
  formatUSD,
  formatTimestamp,
  getRoleLabel,
  getTenantRemainingLabel,
  PROPERTY_TYPE_LABELS,
  type PropertyListing,
  type PropertyStatus,
  STATUS_LABELS,
  type StorageStats,
  type TenantBooking,
  type TenantListing,
  type TenantListingStatus,
  type UserPrivateInfo,
  type UserProfile,
  type UserRole,
  type VerificationStatus,
} from '../types';
import { PropertyImage } from './PropertyImage';

interface RoleDashboardsProps {
  user: UserProfile;
  userEmail: string;
  allActiveProperties: PropertyListing[];
  favoriteIds: string[];
  notifications: AppNotification[];
  onGoToPublish: () => void;
  onGoToTenant?: () => void;
  onOpenDetail: (property: PropertyListing) => void;
  onOpenChat: (property: PropertyListing) => void;
}

type DashboardSection =
  | 'overview'
  | 'my-properties'
  | 'tenant-rooms'
  | 'favorites'
  | 'chat-inbox'
  | 'notifications'
  | 'admin-properties'
  | 'admin-users'
  | 'admin-audit';

export function RoleDashboards({
  user,
  userEmail,
  allActiveProperties,
  favoriteIds,
  notifications,
  onGoToPublish,
  onGoToTenant,
  onOpenDetail,
  onOpenChat,
}: RoleDashboardsProps) {
  const defaultSection: DashboardSection =
    user.role === 'admin'
      ? 'admin-properties'
      : user.role === 'owner'
      ? 'my-properties'
      : 'overview';

  const [section, setSection] = useState<DashboardSection>(defaultSection);

  // Scoped Firestore data states
  const [myProperties, setMyProperties] = useState<PropertyListing[]>([]);
  const [adminProperties, setAdminProperties] = useState<PropertyListing[]>([]);
  const [myTenants, setMyTenants] = useState<TenantListing[]>([]);
  const [adminTenants, setAdminTenants] = useState<TenantListing[]>([]);
  const [tenantBookings, setTenantBookings] = useState<TenantBooking[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);

  // UI feedback & confirmation modals (no window.alert / window.confirm)
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [hardDeleteTarget, setHardDeleteTarget] = useState<PropertyListing | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [hardDeleteTenantTarget, setHardDeleteTenantTarget] = useState<TenantListing | null>(null);
  const [deletingTenant, setDeletingTenant] = useState(false);
  const [hardDeleteChatTarget, setHardDeleteChatTarget] = useState<ChatThread | null>(null);
  const [deletingChat, setDeletingChat] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [hardDeleteAuditTarget, setHardDeleteAuditTarget] = useState<AuditLogEntry | 'ALL' | null>(null);
  const [deletingAudit, setDeletingAudit] = useState(false);
  const [editingProperty, setEditingProperty] = useState<PropertyListing | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editImageInput, setEditImageInput] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editingTenant, setEditingTenant] = useState<TenantListing | null>(null);
  const [editTenantTitle, setEditTenantTitle] = useState('');
  const [editTenantIcNumber, setEditTenantIcNumber] = useState('');
  const [editTenantAddress, setEditTenantAddress] = useState('');
  const [editTotalRooms, setEditTotalRooms] = useState('1');
  const [editOccupiedRooms, setEditOccupiedRooms] = useState('0');
  const [editPrice7, setEditPrice7] = useState('500');
  const [editPrice14, setEditPrice14] = useState('900');
  const [editPrice30, setEditPrice30] = useState('1700');
  const [editTenantStatus, setEditTenantStatus] = useState<TenantListingStatus>('active');
  const [editTenantError, setEditTenantError] = useState<string | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [inspectedUserPII, setInspectedUserPII] = useState<{ profile: UserProfile; pii: UserPrivateInfo | null } | null>(null);
  const [auditFilter, setAuditFilter] = useState<string>('ALL');
  const [seeding, setSeeding] = useState(false);
  const [seedingTenants, setSeedingTenants] = useState(false);

  // Reset default section when role changes
  useEffect(() => {
    setSection(
      user.role === 'admin'
        ? 'admin-properties'
        : user.role === 'owner'
        ? 'my-properties'
        : 'overview'
    );
  }, [user.role]);

  // 1. Personal Published Properties listener (available for ALL signed-in roles)
  useEffect(() => {
    const q = query(
      collection(db, 'properties'),
      where('ownerId', '==', user.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PropertyListing, 'id'>),
        }));
        items.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setMyProperties(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'properties')
    );
    return unsub;
  }, [user.uid]);

  // 1b. Personal Tenant Listings & Bookings listeners + 30s expiration ticker
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const qTenants = query(
      collection(db, 'tenantListings'),
      where('ownerId', '==', user.uid),
      limit(50)
    );
    const unsubTenants = onSnapshot(
      qTenants,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TenantListing, 'id'>),
        }));
        items.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setMyTenants(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tenantListings')
    );

    const renterMap = new Map<string, TenantBooking>();
    const ownerBookingMap = new Map<string, TenantBooking>();
    const mergeBookings = () => {
      const merged = new Map<string, TenantBooking>();
      renterMap.forEach((v, k) => merged.set(k, v));
      ownerBookingMap.forEach((v, k) => merged.set(k, v));
      const list = Array.from(merged.values()).sort(
        (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
      );
      setTenantBookings(list);
      void syncExpiredTenantBookings(list, user);
    };

    const unsubRenterBookings = onSnapshot(
      query(collection(db, 'tenantBookings'), where('renterId', '==', user.uid), limit(80)),
      (snap) => {
        renterMap.clear();
        snap.docs.forEach((d) =>
          renterMap.set(d.id, { id: d.id, ...(d.data() as Omit<TenantBooking, 'id'>) })
        );
        mergeBookings();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tenantBookings')
    );

    const unsubOwnerBookings = onSnapshot(
      query(collection(db, 'tenantBookings'), where('ownerId', '==', user.uid), limit(80)),
      (snap) => {
        ownerBookingMap.clear();
        snap.docs.forEach((d) =>
          ownerBookingMap.set(d.id, { id: d.id, ...(d.data() as Omit<TenantBooking, 'id'>) })
        );
        mergeBookings();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tenantBookings')
    );

    return () => {
      unsubTenants();
      unsubRenterBookings();
      unsubOwnerBookings();
    };
  }, [user]);

  // 2. Chat Threads listener (Admin sees ALL chat panels; Visitor & Pemilik Properti see chats as buyer or seller)
  useEffect(() => {
    const canMonitorAll = user.role === 'admin';

    if (canMonitorAll) {
      const q = query(collection(db, 'chats'), orderBy('updatedAt', 'desc'), limit(50));
      const unsub = onSnapshot(
        q,
        (snap) => {
          const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatThread, 'id'>) }));
          items.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
          setChatThreads(items);
          setSelectedChatId((prev) =>
            prev && items.some((t) => t.id === prev) ? prev : items[0]?.id ?? null
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
      );
      return unsub;
    }

    const visitorMap = new Map<string, ChatThread>();
    const ownerMap = new Map<string, ChatThread>();

    const syncMerged = () => {
      const merged = new Map<string, ChatThread>();
      visitorMap.forEach((v, k) => merged.set(k, v));
      ownerMap.forEach((v, k) => merged.set(k, v));
      const items = Array.from(merged.values()).sort(
        (a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0)
      );
      setChatThreads(items);
      setSelectedChatId((prev) =>
        prev && items.some((t) => t.id === prev) ? prev : items[0]?.id ?? null
      );
    };

    const unsubVisitor = onSnapshot(
      query(collection(db, 'chats'), where('visitorId', '==', user.uid), limit(40)),
      (snap) => {
        visitorMap.clear();
        snap.docs.forEach((d) =>
          visitorMap.set(d.id, { id: d.id, ...(d.data() as Omit<ChatThread, 'id'>) })
        );
        syncMerged();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
    );

    const unsubOwner = onSnapshot(
      query(collection(db, 'chats'), where('ownerId', '==', user.uid), limit(40)),
      (snap) => {
        ownerMap.clear();
        snap.docs.forEach((d) =>
          ownerMap.set(d.id, { id: d.id, ...(d.data() as Omit<ChatThread, 'id'>) })
        );
        syncMerged();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
    );

    return () => {
      unsubVisitor();
      unsubOwner();
    };
  }, [user.uid, user.role]);

  // 3. Selected Chat Messages listener
  useEffect(() => {
    if (!selectedChatId) {
      setChatMessages([]);
      return;
    }
    const path = `chats/${selectedChatId}/messages`;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setChatMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
    return unsub;
  }, [selectedChatId]);

  // 4. Admin Monitoring Listeners (All properties, All Tenants, & All Audit/Transaction Logs)
  useEffect(() => {
    if (user.role !== 'admin') return;

    const unsubProps = onSnapshot(
      query(collection(db, 'properties'), orderBy('createdAt', 'desc'), limit(80)),
      (snap) => {
        setAdminProperties(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PropertyListing, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'properties')
    );

    const unsubTenants = onSnapshot(
      query(collection(db, 'tenantListings'), orderBy('createdAt', 'desc'), limit(80)),
      (snap) => {
        setAdminTenants(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TenantListing, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tenantListings')
    );

    const unsubAudit = onSnapshot(
      query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(80)),
      (snap) => {
        setAuditLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
    );

    return () => {
      unsubProps();
      unsubTenants();
      unsubAudit();
    };
  }, [user.role]);

  // 5. Admin-Only Users & Storage Stats Listeners
  useEffect(() => {
    if (user.role !== 'admin') return;

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(80)),
      (snap) => {
        setUsersList(snap.docs.map((d) => d.data() as UserProfile));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    void fetchStorageStats().then(setStorageStats);

    return () => {
      unsubUsers();
    };
  }, [user.role]);

  // Personal Audit Logs for Visitor & Pemilik Properti
  useEffect(() => {
    if (user.role === 'admin') return;
    const q = query(
      collection(db, 'auditLogs'),
      where('actorId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAuditLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
    );
    return unsub;
  }, [user.uid, user.role]);

  const favoriteProperties = useMemo(
    () => allActiveProperties.filter((p) => favoriteIds.includes(p.id)),
    [allActiveProperties, favoriteIds]
  );

  const selectedThread = chatThreads.find((t) => t.id === selectedChatId) || null;

  const filteredAuditLogs = useMemo(() => {
    if (auditFilter === 'ALL') return auditLogs;
    return auditLogs.filter((l) => l.action === auditFilter);
  }, [auditLogs, auditFilter]);

  const navItems: { id: DashboardSection; label: string; icon: typeof Building2; visible: boolean }[] = [
    { id: 'overview', label: 'Ringkasan Akun', icon: ShieldCheck, visible: true },
    { id: 'favorites', label: 'Properti Tersimpan', icon: Bookmark, visible: true },
    {
      id: 'my-properties',
      label: 'Properti Saya',
      icon: Building2,
      visible: true,
    },
    {
      id: 'tenant-rooms',
      label: 'Sewa Kamar / Tenant',
      icon: BedDouble,
      visible: true,
    },
    { id: 'chat-inbox', label: 'Panel Chat Properti', icon: MessageSquare, visible: true },
    { id: 'notifications', label: 'Notifikasi Real-Time', icon: Bell, visible: true },
    {
      id: 'admin-properties',
      label: 'Moderasi & Hard Delete',
      icon: Trash2,
      visible: user.role === 'admin',
    },
    {
      id: 'admin-users',
      label: 'Manajemen Pengguna',
      icon: Users,
      visible: user.role === 'admin',
    },
    {
      id: 'admin-audit',
      label: user.role === 'admin' ? 'Aktivitas & Log Audit' : 'Riwayat Aktivitas Saya',
      icon: Activity,
      visible: true,
    },
  ];

  const handleSendInboxMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !chatDraft.trim()) return;
    const text = chatDraft.trim();
    setChatDraft('');
    await sendChatMessage({
      chatId: selectedThread.id,
      thread: selectedThread,
      sender: user,
      senderEmail: userEmail,
      text,
    });
  };

  const handleConfirmHardDelete = async () => {
    if (!hardDeleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await hardDeletePropertyCascade({
        property: hardDeleteTarget,
        actor: user,
        actorEmail: userEmail,
      });
      setActionMessage(
        `Hard Delete permanen selesai: "${hardDeleteTarget.title}" dihapus beserta ${res.deletedChats} chat, ${res.deletedMessages} pesan, dan ${res.deletedNotifications} notifikasi.`
      );
      setHardDeleteTarget(null);
      const stats = await fetchStorageStats();
      setStorageStats(stats);
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmHardDeleteChat = async () => {
    if (!hardDeleteChatTarget || deletingChat || user.role !== 'admin') return;
    setDeletingChat(true);
    try {
      const deletedId = hardDeleteChatTarget.id;
      const res = await hardDeleteChatThreadCascade({
        thread: hardDeleteChatTarget,
        actor: user,
        actorEmail: userEmail,
      });
      if (selectedChatId === deletedId) {
        const nextThread = chatThreads.find((t) => t.id !== deletedId);
        setSelectedChatId(nextThread ? nextThread.id : null);
      }
      setActionMessage(
        `Hard Delete panel chat selesai: "${hardDeleteChatTarget.propertyTitle}" (${hardDeleteChatTarget.visitorName}) dihapus permanen beserta ${res.deletedMessages} pesan.`
      );
      setHardDeleteChatTarget(null);
      const stats = await fetchStorageStats();
      setStorageStats(stats);
    } finally {
      setDeletingChat(false);
    }
  };

  const handleHardDeleteInboxMessage = async (msg: ChatMessage) => {
    if (!selectedThread || user.role !== 'admin' || deletingMessageId) return;
    setDeletingMessageId(msg.id);
    try {
      await hardDeleteChatMessageAdmin({
        thread: selectedThread,
        message: msg,
        actor: user,
        actorEmail: userEmail,
      });
      setActionMessage(`Pesan dari ${msg.senderName} telah dihapus permanen oleh Administrator.`);
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleConfirmHardDeleteAudit = async () => {
    if (!hardDeleteAuditTarget || deletingAudit || user.role !== 'admin') return;
    setDeletingAudit(true);
    try {
      if (hardDeleteAuditTarget === 'ALL') {
        const deletedCount = await purgeAuditLogsAdmin({
          actor: user,
          actionFilter: auditFilter,
        });
        setActionMessage(
          deletedCount > 0
            ? `Hard Delete selesai: ${deletedCount} entri log audit dihapus permanen untuk menjaga performa Website dan Firebase.`
            : 'Tidak ada entri log audit yang perlu dihapus.'
        );
      } else {
        await hardDeleteAuditLogAdmin({
          logId: hardDeleteAuditTarget.id,
          actor: user,
        });
        setActionMessage(`1 entri log audit (${hardDeleteAuditTarget.action}) telah dihapus permanen.`);
      }
      setHardDeleteAuditTarget(null);
      const stats = await fetchStorageStats();
      setStorageStats(stats);
    } finally {
      setDeletingAudit(false);
    }
  };

  const handlePurgeNotifications = async () => {
    const count = await purgeReadNotificationsAdmin({ actor: user, actorEmail: userEmail });
    setActionMessage(
      count > 0
        ? `${count} notifikasi terbaca berhasil dibersihkan secara permanen.`
        : 'Tidak ada notifikasi terbaca yang perlu dibersihkan.'
    );
    const stats = await fetchStorageStats();
    setStorageStats(stats);
  };

  const handleSeedCatalog = async () => {
    setSeeding(true);
    try {
      const didSeed = await seedInitialCatalog(user, userEmail);
      setActionMessage(
        didSeed
          ? '5 properti awal Blue Real Estate berhasil diinisialisasi ke Firestore.'
          : 'Katalog awal sudah pernah diinisialisasi sebelumnya.'
      );
      const stats = await fetchStorageStats();
      setStorageStats(stats);
    } finally {
      setSeeding(false);
    }
  };

  const handleSeedTenants = async () => {
    setSeedingTenants(true);
    try {
      const didSeed = await seedInitialTenants(user, userEmail);
      setActionMessage(
        didSeed
          ? '3 properti Tenant / Sewa Kamar awal berhasil diinisialisasi ke Firestore.'
          : 'Katalog Tenant awal sudah pernah diinisialisasi sebelumnya.'
      );
      const stats = await fetchStorageStats();
      setStorageStats(stats);
    } finally {
      setSeedingTenants(false);
    }
  };

  const handleSaveTenantEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant) return;
    setEditTenantError(null);
    try {
      await updateTenantListing({
        tenant: editingTenant,
        updates: {
          title: editTenantTitle.trim(),
          icNumber: editTenantIcNumber.trim(),
          address: editTenantAddress.trim(),
          totalRooms: Number(editTotalRooms),
          occupiedRooms: Number(editOccupiedRooms),
          price7Days: Number(editPrice7),
          price14Days: Number(editPrice14),
          price30Days: Number(editPrice30),
          status: editTenantStatus,
        },
        actor: user,
        actorEmail: userEmail,
      });
      setActionMessage(`Data kamar Tenant "${editTenantTitle.trim()}" berhasil diperbarui.`);
      setEditingTenant(null);
    } catch (err) {
      setEditTenantError(err instanceof Error ? err.message : 'Gagal memperbarui Tenant.');
    }
  };

  const handleCancelTenantBooking = async (booking: TenantBooking) => {
    if (cancellingBookingId) return;
    setCancellingBookingId(booking.id);
    try {
      await cancelTenantBooking({
        booking,
        actor: user,
        actorEmail: userEmail,
      });
      setActionMessage(
        `Sewa ${booking.roomsCount} kamar di "${booking.tenantTitle}" (${booking.renterName}) telah dikosongkan.`
      );
    } finally {
      setCancellingBookingId(null);
    }
  };

  const handleConfirmHardDeleteTenant = async () => {
    if (
      !hardDeleteTenantTarget ||
      deletingTenant ||
      (user.role !== 'admin' && user.uid !== hardDeleteTenantTarget.ownerId)
    ) {
      return;
    }
    setDeletingTenant(true);
    try {
      const res = await hardDeleteTenantCascade({
        tenant: hardDeleteTenantTarget,
        actor: user,
        actorEmail: userEmail,
      });
      setActionMessage(
        `Hard Delete Tenant permanen selesai: "${hardDeleteTenantTarget.title}" dihapus beserta ${res.deletedBookings} riwayat sewa, ${res.deletedChats} chat, ${res.deletedMessages} pesan, dan ${res.deletedNotifications} notifikasi agar Firebase tetap ringan.`
      );
      setHardDeleteTenantTarget(null);
      if (user.role === 'admin') {
        const stats = await fetchStorageStats();
        setStorageStats(stats);
      }
    } finally {
      setDeletingTenant(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProperty) return;
    setEditError(null);

    const parsed = parsePropertyImageInput(editImageInput);
    if (!parsed.url) {
      setEditError(parsed.error || 'Format BBCode / URL foto tidak valid.');
      return;
    }

    try {
      await updatePropertyDetails({
        property: editingProperty,
        updates: {
          title: editTitle.trim(),
          price: Number(editPrice),
          imageUrl: parsed.url,
        },
        actor: user,
        actorEmail: userEmail,
      });
      setActionMessage(`Properti "${editTitle}" berhasil diperbarui.`);
      setEditingProperty(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui properti.');
    }
  };

  const handleInspectUser = async (target: UserProfile) => {
    const pii = await getUserPrivateInfo(target.uid);
    setInspectedUserPII({ profile: target, pii });
  };

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col lg:flex-row gap-6">
        {/* Sidebar Navigation (240px width per 3_saas_dashboard.md) */}
        <aside className="w-full lg:w-[250px] shrink-0">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="pb-4 border-b border-slate-200">
              <div className="text-xs text-slate-500 mb-0.5">
                Dasbor {getRoleLabel(user.role)}
              </div>
              <div className="text-base font-bold text-slate-900 truncate">{user.displayName}</div>
              <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                <span>{user.verificationStatus === 'verified' ? 'Terverifikasi' : 'Akses Aktif'}</span>
                <span aria-hidden="true">·</span>
                <span>{user.city || 'San Andreas'}</span>
              </div>
            </div>

            <nav className="space-y-1" aria-label="Menu Dasbor">
              {navItems
                .filter((i) => i.visible)
                .map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSection(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors text-left whitespace-nowrap ${
                        active
                          ? 'bg-[#0A1628] text-white border border-[#0A1628]'
                          : 'text-slate-600 hover:text-[#0A1628] hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#D9B978]' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </nav>

            <div className="pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={onGoToPublish}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Pasang Iklan Properti
              </button>
            </div>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <div className="flex-1 min-w-0 space-y-5">
          {actionMessage && (
            <div className="bg-blue-50 border border-blue-200 text-blue-900 px-4 py-3 rounded-xl text-sm flex items-center justify-between gap-4">
              <span>{actionMessage}</span>
              <button
                type="button"
                onClick={() => setActionMessage(null)}
                className="text-xs font-semibold text-blue-700 hover:underline shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {/* OVERVIEW SECTION */}
          {section === 'overview' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    Workspace {getRoleLabel(user.role)}
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    Ringkasan akun, iklan properti Anda, serta akses pesan dan notifikasi real-time.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onGoToPublish}
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Pasarkan Properti Sekarang
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Peran Aktif</div>
                  <div className="text-base font-bold text-slate-900 mt-1">{getRoleLabel(user.role)}</div>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Iklan Saya</div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">{myProperties.length}</div>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Properti Tersimpan</div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">{favoriteIds.length}</div>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Sesi Chat Aktif</div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">{chatThreads.length}</div>
                </div>
              </div>

              <div className="p-5 rounded-xl bg-blue-50/70 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {user.role === 'admin'
                      ? 'Kontrol Penuh Administrator & Pengawasan Transaksi'
                      : user.role === 'owner'
                      ? 'Status Aktif: Pemilik Properti'
                      : 'Pasang Iklan Otomatis Menjadi Pemilik Properti'}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 max-w-xl">
                    {user.role === 'admin'
                      ? 'Anda dapat memantau seluruh panel chat, aktivitas transaksi, mengelola 3 peran pengguna (Visitor, Pemilik Properti, Admin), dan melakukan Hard Delete.'
                      : 'Visitor dan Pemilik Properti dapat langsung bertransaksi secara real-time di Panel Chat tanpa izin Admin. Memasang iklan otomatis mengubah peran Visitor menjadi Pemilik Properti.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSection(user.role === 'admin' ? 'admin-properties' : 'chat-inbox')
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {user.role === 'admin' ? 'Kelola Moderasi' : 'Buka Panel Chat'}
                </button>
              </div>
            </div>
          )}

          {/* FAVORITES SECTION */}
          {section === 'favorites' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <h2 className="text-lg font-bold text-slate-900">Properti Tersimpan</h2>
                <span className="text-xs text-slate-500 tabular-nums">{favoriteProperties.length} properti</span>
              </div>
              {favoriteProperties.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Belum ada properti yang disimpan. Tandai ikon simpan pada kartu properti di halaman utama.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {favoriteProperties.map((prop) => (
                    <div key={prop.id} className="border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                      <div className="aspect-[4/3] bg-slate-100">
                        <PropertyImage src={prop.imageUrl} alt={prop.title} className="w-full h-full object-cover" />
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                        <div>
                          <div className="text-xs text-slate-500">
                            {PROPERTY_TYPE_LABELS[prop.propertyType]} · {prop.city}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 mt-0.5 line-clamp-1">{prop.title}</h3>
                          <div className="text-sm font-bold text-blue-700 tabular-nums mt-1">
                            {formatUSD(prop.price, prop.listingType)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenDetail(prop)}
                            className="flex-1 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                          >
                            Detail
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenChat(prop)}
                            className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                          >
                            Chat Pemilik
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MY PROPERTIES SECTION (All users) */}
          {section === 'my-properties' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Iklan Properti Milik Saya
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Saat Visitor memasang iklan, peran otomatis menjadi Pemilik Properti tanpa persetujuan Admin.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onGoToPublish}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Pasang Iklan Baru
                </button>
              </div>

              {myProperties.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-sm text-slate-500">Anda belum memiliki properti yang terdaftar.</p>
                  <button
                    type="button"
                    onClick={onGoToPublish}
                    className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg"
                  >
                    Pasarkan Properti Pertama Anda
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500">
                        <th className="py-2.5 pr-4 font-semibold">Properti</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Harga</th>
                        <th className="py-2.5 px-3 font-semibold">Status</th>
                        <th className="py-2.5 pl-3 font-semibold text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {myProperties.map((prop) => {
                        const isTerminal = prop.status === 'sold' || prop.status === 'rented';
                        return (
                          <tr key={prop.id} className="hover:bg-slate-50/70">
                            <td className="py-3 pr-4">
                              <div className="font-semibold text-slate-900 line-clamp-1">{prop.title}</div>
                              <div className="text-xs text-slate-500">
                                {PROPERTY_TYPE_LABELS[prop.propertyType]} · {prop.city}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {formatUSD(prop.price, prop.listingType)}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`text-xs font-semibold ${
                                  prop.status === 'active'
                                    ? 'text-emerald-700'
                                    : prop.status === 'rejected'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {STATUS_LABELS[prop.status]}
                              </span>
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap space-x-2">
                              <button
                                type="button"
                                onClick={() => onOpenDetail(prop)}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100"
                              >
                                Lihat
                              </button>
                              {!isTerminal && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingProperty(prop);
                                      setEditTitle(prop.title);
                                      setEditPrice(String(prop.price));
                                      setEditImageInput(formatAsBBCode(prop.imageUrl));
                                      setEditError(null);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    Ubah
                                  </button>
                                  <select
                                    aria-label={`Ubah status ${prop.title}`}
                                    value={prop.status}
                                    onChange={(e) =>
                                      void updatePropertyStatus({
                                        property: prop,
                                        newStatus: e.target.value as PropertyStatus,
                                        actor: user,
                                        actorEmail: userEmail,
                                      }).then(() => setActionMessage(`Status "${prop.title}" diperbarui.`))
                                    }
                                    className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                                  >
                                    <option value="active">Aktif</option>
                                    <option value="pending">Tinjauan</option>
                                    <option value="sold">Terjual</option>
                                    <option value="rented">Tersewa</option>
                                  </select>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* CHAT INBOX SECTION (Visitor, Pemilik Properti, Admin) */}
          {section === 'chat-inbox' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Panel Chat Transaksi Properti</h2>
                  <p className="text-xs text-slate-500">
                    {user.role === 'admin'
                      ? 'Mode Pengawasan Admin: Dapat memantau seluruh percakapan dan melakukan Hard Delete.'
                      : 'Transaksi real-time langsung antara Visitor dan Pemilik Properti tanpa izin Admin.'}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">{chatThreads.length} percakapan</span>
              </div>

              {chatThreads.length === 0 ? (
                <div className="p-12 text-center text-sm text-slate-500">
                  Belum ada percakapan aktif. Klik tombol "Tanya Pemilik" pada salah satu properti untuk memulai chat.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-12 md:min-h-[440px]">
                  <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-slate-200 divide-y divide-slate-100 max-h-[200px] md:max-h-[500px] overflow-y-auto">
                    {chatThreads.map((t) => {
                      const active = t.id === selectedChatId;
                      return (
                        <div
                          key={t.id}
                          className={`flex items-start justify-between gap-2 p-4 transition-colors ${
                            active ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedChatId(t.id)}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="text-xs text-blue-700 font-medium truncate">
                              Visitor: {t.visitorName} · Pemilik: {t.agentName}
                            </div>
                            <div className="text-sm font-bold text-slate-900 truncate mt-0.5">
                              {t.propertyTitle}
                            </div>
                            <div className="text-xs text-slate-500 truncate mt-1">{t.lastMessage}</div>
                          </button>
                          {user.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => setHardDeleteChatTarget(t)}
                              title={`Hard Delete panel chat ${t.propertyTitle}`}
                              aria-label={`Hard Delete chat ${t.propertyTitle}`}
                              className="p-1.5 text-red-600 hover:bg-red-50 border border-transparent hover:border-red-200 rounded-md shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="md:col-span-7 flex flex-col bg-slate-50">
                    {selectedThread ? (
                      <>
                        <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">
                              {selectedThread.propertyTitle}
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              Visitor: {selectedThread.visitorName} · Pemilik Properti: {selectedThread.agentName}
                            </div>
                          </div>
                          {user.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => setHardDeleteChatTarget(selectedThread)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hard Delete Chat
                            </button>
                          )}
                        </div>
                        <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[340px]">
                          {chatMessages.map((m) => {
                            const mine = m.senderId === user.uid;
                            return (
                              <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                                <div className="flex items-center gap-2 mb-0.5">
                                  <span className="text-[11px] text-slate-500">
                                    {m.senderName} ({getRoleLabel(m.senderRole)})
                                  </span>
                                  {user.role === 'admin' && (
                                    <button
                                      type="button"
                                      disabled={deletingMessageId === m.id}
                                      onClick={() => void handleHardDeleteInboxMessage(m)}
                                      title="Hard Delete pesan ini (Admin)"
                                      className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-red-600 hover:text-red-800 disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>{deletingMessageId === m.id ? 'Menghapus...' : 'Hapus'}</span>
                                    </button>
                                  )}
                                </div>
                                <div
                                  className={`max-w-[82%] px-3.5 py-2 rounded-xl text-sm ${
                                    mine
                                      ? 'bg-blue-700 text-white'
                                      : 'bg-white border border-slate-200 text-slate-800'
                                  }`}
                                >
                                  {m.text}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <form
                          onSubmit={handleSendInboxMessage}
                          className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={chatDraft}
                            onChange={(e) => setChatDraft(e.target.value)}
                            maxLength={FIELD_LIMITS.CHAT_MESSAGE_MAX}
                            placeholder="Ketik balasan real-time..."
                            className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                          />
                          <button
                            type="submit"
                            disabled={!chatDraft.trim()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Kirim
                          </button>
                        </form>
                      </>
                    ) : (
                      <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
                        Pilih percakapan untuk membalas pesan.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* REAL-TIME NOTIFICATIONS SECTION */}
          {section === 'notifications' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Notifikasi Real-Time</h2>
                  <p className="text-xs text-slate-500">
                    Pembaruan status iklan properti, pesan chat, dan verifikasi akun secara langsung.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {notifications.filter((n) => !n.read).length} belum dibaca
                </span>
              </div>

              {notifications.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Belum ada notifikasi.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`py-3.5 flex items-start justify-between gap-4 ${
                        !n.read ? 'bg-blue-50/40 -mx-3 px-3 rounded-lg' : ''
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-semibold text-slate-900 text-sm">{n.title}</span>
                          {!n.read && <span className="text-blue-700 font-semibold">· Baru</span>}
                        </div>
                        <p className="text-sm text-slate-600">{n.message}</p>
                        <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {formatTimestamp(n.createdAt)}
                        </div>
                      </div>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className="px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 bg-white hover:bg-blue-50 rounded-lg shrink-0"
                        >
                          Tandai Dibaca
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TENANT ROOMS MANAGEMENT SECTION */}
          {section === 'tenant-rooms' && (
            <div className="space-y-5">
              {/* My Tenant Listings */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      Panel Sewa Kamar / Tenant Milik Saya ({myTenants.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Kelola jumlah total kamar tersedia, jumlah kamar sedang terisi, serta tarif sewa 7 hari, 14 hari, dan 30 hari.
                    </p>
                  </div>
                  {onGoToTenant && (
                    <button
                      type="button"
                      onClick={onGoToTenant}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0A1628] hover:bg-blue-900 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      Buka Panel Sewa Kamar
                    </button>
                  )}
                </div>

                {myTenants.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <p className="text-sm text-slate-500">
                      Anda belum memasang iklan Sewa Kamar / Tenant.
                    </p>
                    {onGoToTenant && (
                      <button
                        type="button"
                        onClick={onGoToTenant}
                        className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg"
                      >
                        Pasang Iklan Sewa Kamar Sekarang
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500">
                          <th className="py-2.5 pr-4 font-semibold">Properti Tenant</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Kamar (Terisi / Total)</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Kosong</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Tarif 7H / 14H / 30H</th>
                          <th className="py-2.5 pl-3 font-semibold text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {myTenants.map((tenant) => {
                          const occ = computeTenantOccupancy(tenant, tenantBookings, nowMs);
                          return (
                            <tr key={tenant.id} className="hover:bg-slate-50/70">
                              <td className="py-3 pr-4">
                                <div className="font-semibold text-slate-900 line-clamp-1">{tenant.title}</div>
                                <div className="text-xs text-slate-500 line-clamp-1">
                                  {tenant.icNumber ? `IC: ${tenant.icNumber} · ` : ''}
                                  {tenant.address}, {tenant.city} · Status: {tenant.status === 'active' ? 'Aktif' : 'Nonaktif'}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                {occ.occupied} / {occ.totalRooms} kamar
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                <span className={occ.available > 0 ? 'font-bold text-emerald-700' : 'font-bold text-red-600'}>
                                  {occ.available}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                                {formatUSD(tenant.price7Days)} / {formatUSD(tenant.price14Days)} / {formatUSD(tenant.price30Days)}
                              </td>
                              <td className="py-3 pl-3 text-right whitespace-nowrap space-x-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTenant(tenant);
                                    setEditTenantTitle(tenant.title);
                                    setEditTenantIcNumber(tenant.icNumber || '');
                                    setEditTenantAddress(tenant.address);
                                    setEditTotalRooms(String(tenant.totalRooms));
                                    setEditOccupiedRooms(String(tenant.occupiedRooms));
                                    setEditPrice7(String(tenant.price7Days));
                                    setEditPrice14(String(tenant.price14Days));
                                    setEditPrice30(String(tenant.price30Days));
                                    setEditTenantStatus(tenant.status);
                                    setEditTenantError(null);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 rounded-md hover:bg-blue-50"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Atur Kamar & Harga
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setHardDeleteTenantTarget(tenant)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Hard Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Active Bookings & Expiry Auto-Vacate Tracker */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Riwayat & Masa Sewa Kamar Tenant ({tenantBookings.length})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sewa 7 hari, 14 hari, dan 30 hari otomatis berubah menjadi kosong saat melewati tanggal expired.
                  </p>
                </div>

                {tenantBookings.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500">
                    Belum ada riwayat sewa kamar Tenant untuk akun Anda.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500">
                          <th className="py-2.5 pr-3 font-semibold">Tenant & Penyewa</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Paket / Total</th>
                          <th className="py-2.5 px-3 font-semibold">Status & Sisa Waktu</th>
                          <th className="py-2.5 pl-3 font-semibold text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {tenantBookings.map((b) => {
                          const isExpiredNow =
                            b.status === 'expired' ||
                            (b.status === 'active' && (b.expiresAt?.toMillis() ?? 0) <= nowMs);
                          return (
                            <tr key={b.id} className="hover:bg-slate-50/70">
                              <td className="py-3 pr-3">
                                <div className="font-semibold text-slate-900">{b.tenantTitle}</div>
                                <div className="text-slate-500">
                                  Penyewa: {b.renterName} · Pemilik: {b.ownerName}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                <div className="font-semibold text-slate-900">
                                  {b.roomsCount} kamar · {b.durationDays} hari
                                </div>
                                <div className="text-blue-700">{formatUSD(b.totalPrice)}</div>
                              </td>
                              <td className="py-3 px-3">
                                {b.status === 'cancelled' ? (
                                  <span className="font-semibold text-slate-500">Dikosongkan Lebih Awal</span>
                                ) : isExpiredNow ? (
                                  <span className="font-semibold text-amber-700">Expired (Otomatis Kosong)</span>
                                ) : (
                                  <div className="space-y-0.5">
                                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 tabular-nums">
                                      <Clock className="w-3 h-3" />
                                      {getTenantRemainingLabel(b.expiresAt, nowMs)}
                                    </span>
                                    <div className="text-[11px] font-mono text-slate-500">
                                      Exp: {formatTimestamp(b.expiresAt)}
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td className="py-3 pl-3 text-right whitespace-nowrap">
                                {b.status === 'active' && !isExpiredNow && (
                                  <button
                                    type="button"
                                    disabled={cancellingBookingId === b.id}
                                    onClick={() => void handleCancelTenantBooking(b)}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                                  >
                                    {cancellingBookingId === b.id ? 'Memproses...' : 'Kosongkan Kamar'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ADMIN: MODERASI & HARD DELETE */}
          {section === 'admin-properties' && user.role === 'admin' && (
            <div className="space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div className="flex items-center gap-2.5">
                    <Database className="w-5 h-5 text-blue-700" />
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">
                        Kapasitas Firebase & Hard Delete Administrator
                      </h2>
                      <p className="text-xs text-slate-500">
                        Pantau jumlah dokumen aktif serta bersihkan data permanen agar Firebase tidak penuh.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSeedCatalog}
                      disabled={seeding}
                      className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap"
                    >
                      {seeding ? 'Memuat...' : 'Inisialisasi 5 Properti Awal'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSeedTenants}
                      disabled={seedingTenants}
                      className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap"
                    >
                      {seedingTenants ? 'Memuat...' : 'Inisialisasi 3 Tenant Awal'}
                    </button>
                    <button
                      type="button"
                      onClick={handlePurgeNotifications}
                      className="px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg whitespace-nowrap"
                    >
                      Bersihkan Notifikasi Terbaca
                    </button>
                    <button
                      type="button"
                      onClick={() => setHardDeleteAuditTarget('ALL')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hard Delete Log Audit
                    </button>
                  </div>
                </div>

                {storageStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">Properti</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{storageStats.properties}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">Tenant</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{storageStats.tenants}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">Pengguna</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{storageStats.users}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">Thread Chat</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{storageStats.chats}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">Notifikasi</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{storageStats.notifications}</div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-xs text-slate-500">Log Audit</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900">{storageStats.auditLogs}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* All Properties & Transactions Table */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-base font-bold text-slate-900">
                  Seluruh Properti & Transaksi ({adminProperties.length})
                </h3>
                {adminProperties.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    Belum ada data properti di Firestore.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500">
                          <th className="py-2.5 pr-4 font-semibold">Properti & Pemilik</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Harga</th>
                          <th className="py-2.5 px-3 font-semibold">Status Transaksi</th>
                          <th className="py-2.5 pl-3 font-semibold text-right">Kontrol Admin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {adminProperties.map((prop) => (
                          <tr key={prop.id} className="hover:bg-slate-50/70">
                            <td className="py-3 pr-4">
                              <div className="font-semibold text-slate-900 line-clamp-1">{prop.title}</div>
                              <div className="text-xs text-slate-500">
                                Pemilik: {prop.ownerName} · {prop.city}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {formatUSD(prop.price, prop.listingType)}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <select
                                aria-label={`Status ${prop.title}`}
                                value={prop.status}
                                onChange={(e) =>
                                  void updatePropertyStatus({
                                    property: prop,
                                    newStatus: e.target.value as PropertyStatus,
                                    actor: user,
                                    actorEmail: userEmail,
                                  }).then(() =>
                                    setActionMessage(`Status "${prop.title}" diperbarui dan notifikasi real-time dikirim ke pemilik.`)
                                  )
                                }
                                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                              >
                                <option value="active">Tayang Aktif</option>
                                <option value="pending">Menunggu Tinjauan</option>
                                <option value="sold">Terjual</option>
                                <option value="rented">Tersewa</option>
                                <option value="rejected">Ditolak</option>
                              </select>
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap space-x-2">
                              <button
                                type="button"
                                onClick={() => onOpenDetail(prop)}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100"
                              >
                                Detail
                              </button>
                              <button
                                type="button"
                                onClick={() => setHardDeleteTarget(prop)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hard Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* All Tenant / Room Rental Listings Table */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-base font-bold text-slate-900">
                  Seluruh Panel Tenant / Sewa Kamar ({adminTenants.length})
                </h3>
                {adminTenants.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500">
                    Belum ada data Tenant / Sewa Kamar di Firestore.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500">
                          <th className="py-2.5 pr-4 font-semibold">Tenant & Pemilik</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Kamar (Terisi Manual / Total)</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Tarif 7H / 14H / 30H</th>
                          <th className="py-2.5 pl-3 font-semibold text-right">Kontrol Admin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {adminTenants.map((t) => (
                          <tr key={t.id} className="hover:bg-slate-50/70">
                            <td className="py-3 pr-4">
                              <div className="font-semibold text-slate-900 line-clamp-1">{t.title}</div>
                              <div className="text-xs text-slate-500 line-clamp-1">
                                Pemilik: {t.ownerName}
                                {t.icNumber ? ` · IC: ${t.icNumber}` : ''}
                                {` · ${t.address}, ${t.city}`}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {t.occupiedRooms} / {t.totalRooms} kamar
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                              {formatUSD(t.price7Days)} / {formatUSD(t.price14Days)} / {formatUSD(t.price30Days)}
                            </td>
                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setHardDeleteTenantTarget(t)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hard Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ADMIN: USER & ROLE MANAGEMENT */}
          {section === 'admin-users' && user.role === 'admin' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="pb-4 border-b border-slate-200">
                <h2 className="text-lg font-bold text-slate-900">Manajemen Pengguna & Peran (3 Role)</h2>
                <p className="text-xs text-slate-500">
                  Kelola peran Visitor, Pemilik Properti, dan Administrator serta periksa data identitas terisolasi.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2.5 pr-4 font-semibold">Pengguna</th>
                      <th className="py-2.5 px-3 font-semibold">Verifikasi</th>
                      <th className="py-2.5 px-3 font-semibold">Peran</th>
                      <th className="py-2.5 pl-3 font-semibold text-right">Data KYC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {usersList.map((u) => {
                      const normalizedRole: UserRole =
                        (u.role as string) === 'agent' ? 'owner' : u.role;
                      return (
                        <tr key={u.uid} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-slate-900">{u.displayName}</div>
                            <div className="text-xs text-slate-500 font-mono">
                              {u.uid.slice(0, 12)}... · {u.city || '-'}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <select
                              aria-label={`Verifikasi ${u.displayName}`}
                              value={u.verificationStatus}
                              onChange={(e) =>
                                void updateUserRoleAdmin({
                                  targetUser: u,
                                  newRole: normalizedRole,
                                  newVerificationStatus: e.target.value as VerificationStatus,
                                  actor: user,
                                  actorEmail: userEmail,
                                }).then(() => setActionMessage(`Status verifikasi ${u.displayName} diperbarui.`))
                              }
                              className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                            >
                              <option value="unverified">Belum Verifikasi</option>
                              <option value="verified">Terverifikasi</option>
                              <option value="rejected">Ditolak</option>
                            </select>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <select
                              aria-label={`Peran ${u.displayName}`}
                              value={normalizedRole}
                              onChange={(e) =>
                                void updateUserRoleAdmin({
                                  targetUser: u,
                                  newRole: e.target.value as UserRole,
                                  newVerificationStatus:
                                    e.target.value === 'visitor' ? u.verificationStatus : 'verified',
                                  actor: user,
                                  actorEmail: userEmail,
                                }).then(() => setActionMessage(`Peran ${u.displayName} diperbarui.`))
                              }
                              className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                            >
                              <option value="visitor">Visitor</option>
                              <option value="owner">Pemilik Properti</option>
                              <option value="admin">Administrator</option>
                            </select>
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => void handleInspectUser(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-100"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Lihat PII
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SECURITY & TRANSACTION AUDIT LOG SECTION */}
          {section === 'admin-audit' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div className="flex items-center gap-2.5">
                  <Shield className="w-5 h-5 text-blue-700" />
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {user.role === 'admin'
                        ? 'Aktivitas Transaksi & Log Audit'
                        : 'Riwayat Aktivitas Akun Saya'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {user.role === 'admin'
                        ? 'Pemantauan aktivitas penerbitan properti, perubahan status transaksi, dan sesi chat yang berlangsung.'
                        : 'Catatan aktivitas publikasi properti dan interaksi akun Anda.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter aksi audit"
                    value={auditFilter}
                    onChange={(e) => setAuditFilter(e.target.value)}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="ALL">Semua Aktivitas</option>
                    <option value="PROPERTY_CREATED">Terbit Properti</option>
                    <option value="PROPERTY_STATUS_UPDATED">Transaksi / Status Properti</option>
                    <option value="PROPERTY_UPDATED">Perubahan Detail Properti</option>
                    <option value="TENANT_CREATED">Terbit Tenant / Sewa Kamar</option>
                    <option value="TENANT_UPDATED">Pembaruan Kamar Tenant</option>
                    <option value="TENANT_ROOM_RENTED">Sewa Kamar Tenant</option>
                    <option value="TENANT_BOOKING_CANCELLED">Pengosongan Kamar Tenant</option>
                    <option value="TENANT_HARD_DELETED">Hard Delete Tenant</option>
                    <option value="CHAT_STARTED">Sesi Chat Dimulai</option>
                    <option value="ACCOUNT_REGISTERED">Registrasi Akun</option>
                    <option value="USER_ROLE_UPDATED">Perubahan Peran</option>
                    <option value="PROPERTY_HARD_DELETED">Hard Delete Properti</option>
                    <option value="CHAT_HARD_DELETED">Hard Delete Panel Chat</option>
                    <option value="CHAT_MESSAGE_HARD_DELETED">Hard Delete Pesan Chat</option>
                  </select>
                  {user.role === 'admin' && (
                    <button
                      type="button"
                      disabled={filteredAuditLogs.length === 0}
                      onClick={() => setHardDeleteAuditTarget('ALL')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 disabled:opacity-50 rounded-lg whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>
                        {auditFilter === 'ALL' ? 'Hard Delete Semua Log' : 'Hard Delete Log Terfilter'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {filteredAuditLogs.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  Belum ada catatan aktivitas yang cocok dengan filter ini.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500">
                        <th className="py-2.5 pr-3 font-semibold">Waktu</th>
                        <th className="py-2.5 px-3 font-semibold">Aktor</th>
                        <th className="py-2.5 px-3 font-semibold">Aksi</th>
                        <th className="py-2.5 px-3 font-semibold">Detail Aktivitas</th>
                        {user.role === 'admin' && (
                          <th className="py-2.5 pl-3 font-semibold text-right">Kontrol Admin</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredAuditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {formatTimestamp(log.createdAt)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{log.actorName}</div>
                            <div className="text-slate-500">{getRoleLabel(log.actorRole)}</div>
                          </td>
                          <td className="py-3 px-3 font-mono font-medium text-blue-800 whitespace-nowrap">
                            {log.action}
                          </td>
                          <td className="py-3 px-3 text-slate-700 min-w-[240px]">{log.details}</td>
                          {user.role === 'admin' && (
                            <td className="py-3 pl-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setHardDeleteAuditTarget(log)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md"
                              >
                                <Trash2 className="w-3 h-3" />
                                Hard Delete
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Hard Delete Confirmation Modal */}
      {hardDeleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-3 text-red-700">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Konfirmasi Hard Delete Permanen</h3>
                <p className="text-xs text-slate-500">Tindakan ini tidak dapat dibatalkan.</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Anda akan menghapus secara permanen properti <strong>{hardDeleteTarget.title}</strong> beserta seluruh thread chat, pesan percakapan, dan notifikasi terkait agar kapasitas Firebase tetap optimal.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setHardDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmHardDelete()}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg"
              >
                {deleting ? 'Menghapus Permanen...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hard Delete Chat Panel Confirmation Modal (Admin Only) */}
      {hardDeleteChatTarget && user.role === 'admin' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-3 text-red-700">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Hard Delete Panel Chat (Admin)</h3>
                <p className="text-xs text-slate-500">Tindakan ini menghapus data percakapan permanen.</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Anda akan menghapus secara permanen panel chat properti{' '}
              <strong>{hardDeleteChatTarget.propertyTitle}</strong> antara{' '}
              <strong>{hardDeleteChatTarget.visitorName}</strong> dan{' '}
              <strong>{hardDeleteChatTarget.agentName}</strong> beserta seluruh pesan di dalamnya dari Firebase.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deletingChat}
                onClick={() => setHardDeleteChatTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingChat}
                onClick={() => void handleConfirmHardDeleteChat()}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg"
              >
                {deletingChat ? 'Menghapus Permanen...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hard Delete Audit Log Confirmation Modal (Admin Only) */}
      {hardDeleteAuditTarget && user.role === 'admin' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-3 text-red-700">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Hard Delete Log Audit (Admin)</h3>
                <p className="text-xs text-slate-500">Data log akan dihapus permanen dari Firebase.</p>
              </div>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {hardDeleteAuditTarget === 'ALL' ? (
                <>
                  Anda akan menghapus secara permanen{' '}
                  <strong>
                    {auditFilter === 'ALL'
                      ? 'seluruh entri Log Audit Aktivitas'
                      : `seluruh entri log aksi ${auditFilter}`}
                  </strong>{' '}
                  agar beban website dan kuota penyimpanan Firebase tetap ringan.
                </>
              ) : (
                <>
                  Anda akan menghapus permanen log aktivitas{' '}
                  <strong className="font-mono">{hardDeleteAuditTarget.action}</strong> oleh{' '}
                  <strong>{hardDeleteAuditTarget.actorName}</strong> dari Firebase.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deletingAudit}
                onClick={() => setHardDeleteAuditTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingAudit}
                onClick={() => void handleConfirmHardDeleteAudit()}
                className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg"
              >
                {deletingAudit ? 'Menghapus Permanen...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Property Modal */}
      {editingProperty && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Ubah Informasi Properti</h3>
            {editError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {editError}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Iklan</label>
              <input
                type="text"
                required
                minLength={FIELD_LIMITS.TITLE_MIN}
                maxLength={FIELD_LIMITS.TITLE_MAX}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Harga (USD / $)</label>
              <input
                type="number"
                required
                min={1}
                step={1}
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Foto Utama (BBCode [img]...[/img])
              </label>
              <textarea
                rows={2}
                required
                value={editImageInput}
                onChange={(e) => setEditImageInput(e.target.value)}
                placeholder="[img]https://i.imgur.com/contoh.jpg[/img]"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50"
              />
              <div className="mt-2 h-24 w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
                <PropertyImage
                  src={parsePropertyImageInput(editImageInput).url}
                  alt={editTitle || 'Pratinjau Foto'}
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingProperty(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Tenant Room & Pricing Modal */}
      {editingTenant && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveTenantEdit}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Atur Kamar & Harga Tenant</h3>
            {editTenantError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {editTenantError}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Tenant</label>
              <input
                type="text"
                required
                minLength={FIELD_LIMITS.TITLE_MIN}
                maxLength={FIELD_LIMITS.TITLE_MAX}
                value={editTenantTitle}
                onChange={(e) => setEditTenantTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor IC *</label>
                <input
                  type="text"
                  required
                  minLength={FIELD_LIMITS.TENANT_IC_MIN}
                  maxLength={FIELD_LIMITS.TENANT_IC_MAX}
                  value={editTenantIcNumber}
                  onChange={(e) => setEditTenantIcNumber(e.target.value)}
                  placeholder="Contoh: 714208"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Property *</label>
                <input
                  type="text"
                  required
                  minLength={5}
                  maxLength={FIELD_LIMITS.ADDRESS_MAX}
                  value={editTenantAddress}
                  onChange={(e) => setEditTenantAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Total Kamar Tersedia</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={500}
                  value={editTotalRooms}
                  onChange={(e) => setEditTotalRooms(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Terisi Manual</label>
                <input
                  type="number"
                  required
                  min={0}
                  max={Math.max(1, Number(editTotalRooms) || 1)}
                  value={editOccupiedRooms}
                  onChange={(e) => setEditOccupiedRooms(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">7 Hari ($)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={editPrice7}
                  onChange={(e) => setEditPrice7(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">14 Hari ($)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={editPrice14}
                  onChange={(e) => setEditPrice14(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">30 Hari ($)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={editPrice30}
                  onChange={(e) => setEditPrice30(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status Tayang</label>
              <select
                value={editTenantStatus}
                onChange={(e) => setEditTenantStatus(e.target.value as TenantListingStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="active">Aktif (Tampil di Panel Sewa Kamar)</option>
                <option value="inactive">Nonaktif</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Hard Delete Tenant Confirmation Modal (Admin & Tenant Owner) */}
      {hardDeleteTenantTarget &&
        (user.role === 'admin' || user.uid === hardDeleteTenantTarget.ownerId) && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
              <div className="flex items-center gap-3 text-red-700">
                <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Konfirmasi Hard Delete Tenant
                  </h3>
                  <p className="text-xs text-slate-500">
                    Data Tenant & relasinya akan dihapus permanen agar Firebase tetap ringan.
                  </p>
                </div>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Anda akan menghapus secara permanen panel Tenant{' '}
                <strong>{hardDeleteTenantTarget.title}</strong> beserta seluruh riwayat sewa kamar, thread chat, pesan percakapan, dan notifikasi terkait dari Firebase.
              </p>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={deletingTenant}
                  onClick={() => setHardDeleteTenantTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deletingTenant}
                  onClick={() => void handleConfirmHardDeleteTenant()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg"
                >
                  {deletingTenant ? 'Menghapus Permanen...' : 'Ya, Hard Delete Permanen'}
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Isolated PII Inspector Modal for Admin */}
      {inspectedUserPII && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Data Verifikasi Terisolasi (KYC)</h3>
              <CheckCircle2 className="w-5 h-5 text-blue-700" />
            </div>
            <div className="space-y-2.5 text-sm">
              <div>
                <span className="text-xs text-slate-500 block">Nama Pengguna</span>
                <span className="font-semibold text-slate-900">{inspectedUserPII.profile.displayName}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Email</span>
                <span className="font-mono text-xs text-slate-800">{inspectedUserPII.pii?.email || '-'}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Telepon / WhatsApp</span>
                <span className="font-mono text-xs text-slate-800">{inspectedUserPII.pii?.phone || 'Belum diisi'}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Nomor Identitas (KTP/Paspor)</span>
                <span className="font-mono text-xs text-slate-800">{inspectedUserPII.pii?.idNumber || 'Belum diisi'}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Alamat Domisili</span>
                <span className="text-xs text-slate-700">{inspectedUserPII.pii?.address || 'Belum diisi'}</span>
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setInspectedUserPII(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
