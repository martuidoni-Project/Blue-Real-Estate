import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'visitor' | 'owner' | 'admin';
export type VerificationStatus = 'unverified' | 'verified' | 'rejected';
export type ListingType = 'sale' | 'rent';
export type PropertyType = 'house' | 'apartment' | 'villa' | 'commercial' | 'land';
export type PropertyStatus = 'pending' | 'active' | 'sold' | 'rented' | 'rejected';
export type NotificationCategory = 'status' | 'chat' | 'verification' | 'system';

export const ADMIN_EMAIL = 'martuidoni@gmail.com';

// Volumetric bounds synced verbatim with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  DISPLAY_NAME_MAX: 100,
  CITY_MAX: 80,
  ADDRESS_MAX: 240,
  PHONE_MIN: 6,
  PHONE_MAX: 24,
  ID_NUMBER_MIN: 8,
  ID_NUMBER_MAX: 32,
  TENANT_IC_MIN: 2,
  TENANT_IC_MAX: 40,
  TITLE_MIN: 5,
  TITLE_MAX: 140,
  DESCRIPTION_MIN: 10,
  DESCRIPTION_MAX: 2000,
  IMAGE_URL_MAX: 500,
  CHAT_MESSAGE_MAX: 1000,
  AUDIT_DETAILS_MAX: 500,
} as const;

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  verificationStatus: VerificationStatus;
  requestedRole?: 'none';
  city?: string;
  agencyLicense?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  idNumber?: string;
  address?: string;
  verificationNote?: string;
  updatedAt?: Timestamp;
}

export interface PropertyListing {
  id: string;
  title: string;
  description: string;
  price: number;
  listingType: ListingType;
  propertyType: PropertyType;
  status: PropertyStatus;
  city: string;
  address: string;
  lat: number;
  lng: number;
  bedrooms: number;
  bathrooms: number;
  landArea: number;
  buildingArea: number;
  imageUrl: string;
  ownerId: string;
  ownerName: string;
  agentId: string;
  agentName: string;
  featured: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatThread {
  id: string;
  propertyId: string;
  propertyTitle: string;
  propertyImage?: string;
  visitorId: string;
  visitorName: string;
  agentId: string;
  agentName: string;
  ownerId: string;
  status: 'open' | 'resolved';
  lastMessage: string;
  lastSenderId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  createdAt?: Timestamp;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  senderId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  propertyId?: string;
  read: boolean;
  createdAt?: Timestamp;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  targetType: 'property' | 'user' | 'chat' | 'tenant' | 'system';
  targetId: string;
  details: string;
  createdAt?: Timestamp;
}

export interface StorageStats {
  properties: number;
  tenants: number;
  users: number;
  chats: number;
  notifications: number;
  auditLogs: number;
}

export type TenantDurationDays = 7 | 14 | 30;
export type TenantListingStatus = 'active' | 'inactive';
export type TenantBookingStatus = 'active' | 'expired' | 'cancelled';

export interface TenantListing {
  id: string;
  title: string;
  description: string;
  icNumber?: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  imageUrl: string;
  totalRooms: number;
  occupiedRooms: number;
  price7Days: number;
  price14Days: number;
  price30Days: number;
  status: TenantListingStatus;
  ownerId: string;
  ownerName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TenantBooking {
  id: string;
  tenantId: string;
  tenantTitle: string;
  tenantImage: string;
  ownerId: string;
  ownerName: string;
  renterId: string;
  renterName: string;
  roomsCount: number;
  durationDays: TenantDurationDays;
  totalPrice: number;
  status: TenantBookingStatus;
  startedAt?: Timestamp;
  expiresAt?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TenantOccupancySummary {
  totalRooms: number;
  manualOccupied: number;
  bookedRooms: number;
  occupied: number;
  available: number;
  activeBookings: TenantBooking[];
}

export function computeTenantOccupancy(
  tenant: TenantListing,
  bookings: TenantBooking[],
  nowMs: number = Date.now()
): TenantOccupancySummary {
  const activeBookings = bookings.filter(
    (b) =>
      b.tenantId === tenant.id &&
      b.status === 'active' &&
      (b.expiresAt?.toMillis() ?? 0) > nowMs
  );
  const bookedRooms = activeBookings.reduce((sum, b) => sum + (b.roomsCount || 1), 0);
  const manualOccupied = Math.max(0, Math.min(tenant.totalRooms, tenant.occupiedRooms || 0));
  const occupied = Math.min(tenant.totalRooms, manualOccupied + bookedRooms);
  const available = Math.max(0, tenant.totalRooms - occupied);
  return {
    totalRooms: tenant.totalRooms,
    manualOccupied,
    bookedRooms,
    occupied,
    available,
    activeBookings,
  };
}

export function getTenantRemainingLabel(expiresAt?: Timestamp | null, nowMs: number = Date.now()): string {
  if (!expiresAt) return '-';
  const diff = expiresAt.toMillis() - nowMs;
  if (diff <= 0) return 'Expired (Otomatis Kosong)';
  const totalMinutes = Math.floor(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} hari ${hours} jam lagi`;
  if (hours > 0) return `${hours} jam ${minutes} menit lagi`;
  return `${Math.max(1, minutes)} menit lagi`;
}

export const GENERATED_PROPERTY_GALLERY = [
  {
    label: 'Vila Tropis Modern',
    url: '/src/assets/images/hero_modern_villa_1796553540474.jpg',
  },
  {
    label: 'Penthouse Pemandangan Kota',
    url: '/src/assets/images/prop_penthouse_jakarta_1796553540517.jpg',
  },
  {
    label: 'Townhouse Minimalis Vinewood',
    url: '/src/assets/images/prop_townhouse_kemang_1796553541100.jpg',
  },
  {
    label: 'Resort Villa Kolam Renang',
    url: '/src/assets/images/prop_villa_bali_1796553540836.jpg',
  },
  {
    label: 'Gedung Perkantoran Butik',
    url: '/src/assets/images/prop_commercial_office_1796553542150.jpg',
  },
] as const;

export const LEAD_AGENT_PHOTO = '/src/assets/images/agent_portrait_lead_1796553542399.jpg';

export function formatUSD(amount: number, listingType?: ListingType): string {
  if (!Number.isFinite(amount)) return '$0';
  const suffix = listingType === 'rent' ? ' / thn' : '';
  return `$${Math.round(amount).toLocaleString('en-US')}${suffix}`;
}

export function formatShortPinPrice(amount: number): string {
  if (!Number.isFinite(amount)) return '$0';
  if (amount >= 1_000_000_000) {
    return `$${(amount / 1_000_000_000).toFixed(1).replace('.0', '')}B`;
  }
  if (amount >= 1_000_000) {
    return `$${(amount / 1_000_000).toFixed(1).replace('.0', '')}M`;
  }
  if (amount >= 1_000) {
    return `$${Math.round(amount / 1_000)}K`;
  }
  return `$${Math.round(amount)}`;
}

export function formatTimestamp(ts?: Timestamp | null): string {
  if (!ts) return 'Baru saja';
  try {
    return ts.toDate().toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Baru saja';
  }
}

export const ROLE_LABELS: Record<UserRole, string> = {
  visitor: 'Visitor',
  owner: 'Pemilik Properti',
  admin: 'Administrator',
};

export function getRoleLabel(role?: string | null): string {
  if (role === 'admin') return ROLE_LABELS.admin;
  if (role === 'owner') return ROLE_LABELS.owner;
  return ROLE_LABELS.visitor;
}

export const STATUS_LABELS: Record<PropertyStatus, string> = {
  pending: 'Menunggu Tinjauan',
  active: 'Tayang Aktif',
  sold: 'Terjual',
  rented: 'Tersewa',
  rejected: 'Ditolak',
};

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  house: 'Rumah',
  apartment: 'Apartemen',
  villa: 'Vila',
  commercial: 'Komersial',
  land: 'Tanah',
};
