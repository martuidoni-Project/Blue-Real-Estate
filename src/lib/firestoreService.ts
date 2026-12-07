import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  type AuditLogEntry,
  type ChatMessage,
  type ChatThread,
  computeTenantOccupancy,
  FIELD_LIMITS,
  GENERATED_PROPERTY_GALLERY,
  type ListingType,
  type NotificationCategory,
  type PropertyListing,
  type PropertyStatus,
  type PropertyType,
  type StorageStats,
  type TenantBooking,
  type TenantDurationDays,
  type TenantListing,
  type TenantListingStatus,
  type UserPrivateInfo,
  type UserProfile,
  type UserRole,
  type VerificationStatus,
} from '../types';
import { parsePropertyImageInput } from './bbcodeImage';
import { db, handleFirestoreError, OperationType } from './firebase';

function clampString(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export async function writeAuditLog(params: {
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  targetType: AuditLogEntry['targetType'];
  targetId: string;
  details: string;
}): Promise<void> {
  const path = 'auditLogs';
  try {
    await addDoc(collection(db, path), {
      actorId: params.actorId,
      actorName: clampString(params.actorName || 'Pengguna', FIELD_LIMITS.DISPLAY_NAME_MAX),
      actorEmail: clampString(params.actorEmail || '', 150),
      actorRole: params.actorRole,
      action: clampString(params.action, 64),
      targetType: params.targetType,
      targetId: clampString(params.targetId, 128),
      details: clampString(params.details, FIELD_LIMITS.AUDIT_DETAILS_MAX),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function sendRealtimeNotification(params: {
  recipientId: string;
  senderId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  propertyId?: string;
}): Promise<void> {
  const path = 'notifications';
  try {
    const payload: Record<string, unknown> = {
      recipientId: params.recipientId,
      senderId: params.senderId,
      title: clampString(params.title, 120),
      message: clampString(params.message, 400),
      category: params.category,
      read: false,
      createdAt: serverTimestamp(),
    };
    if (params.propertyId) {
      payload.propertyId = clampString(params.propertyId, 128);
    }
    await addDoc(collection(db, path), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function ensureUserProfile(firebaseUser: User): Promise<UserProfile> {
  const uid = firebaseUser.uid;
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;

  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (userSnap.exists()) {
      const existingData = userSnap.data() as Omit<UserProfile, 'role'> & { role: string };
      if (existingData.role === 'agent') {
        return { ...existingData, role: 'owner' } as UserProfile;
      }
      return existingData as UserProfile;
    }

    const isRootAdmin = firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
    const initialRole: UserRole = isRootAdmin ? 'admin' : 'visitor';
    const initialVerification: VerificationStatus = isRootAdmin ? 'verified' : 'unverified';
    const displayName = clampString(
      firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Pengguna Blue',
      FIELD_LIMITS.DISPLAY_NAME_MAX
    );

    const newProfile: Record<string, unknown> = {
      uid,
      displayName,
      photoURL: clampString(firebaseUser.photoURL || '', FIELD_LIMITS.IMAGE_URL_MAX),
      role: initialRole,
      verificationStatus: initialVerification,
      requestedRole: 'none',
      city: 'Los Santos',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), newProfile);
    batch.set(doc(db, 'users', uid, 'private', 'info'), {
      uid,
      email: clampString(firebaseUser.email || 'user@bluerealestate.id', 150),
      updatedAt: serverTimestamp(),
    });
    if (isRootAdmin) {
      batch.set(doc(db, 'admins', uid), {
        seededBy: uid,
        seededAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await writeAuditLog({
      actorId: uid,
      actorName: displayName,
      actorEmail: firebaseUser.email || '',
      actorRole: initialRole,
      action: 'ACCOUNT_REGISTERED',
      targetType: 'user',
      targetId: uid,
      details: `Akun baru terdaftar dengan peran awal ${initialRole}.`,
    });

    const createdSnap = await getDoc(doc(db, 'users', uid));
    return createdSnap.data() as UserProfile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${userPath} / ${privatePath}`);
  }
}

export async function getUserPrivateInfo(uid: string): Promise<UserPrivateInfo | null> {
  const path = `users/${uid}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    return snap.exists() ? (snap.data() as UserPrivateInfo) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createPropertyListing(params: {
  user: UserProfile;
  email: string;
  title: string;
  description: string;
  price: number;
  listingType: ListingType;
  propertyType: PropertyType;
  city: string;
  address: string;
  lat: number;
  lng: number;
  bedrooms: number;
  bathrooms: number;
  landArea: number;
  buildingArea: number;
  imageUrl: string;
}): Promise<{ propertyId: string; promotedToOwner: boolean }> {
  const path = 'properties';
  const cleanTitle = clampString(params.title, FIELD_LIMITS.TITLE_MAX);
  const cleanDesc = clampString(params.description, FIELD_LIMITS.DESCRIPTION_MAX);
  const cleanCity = clampString(params.city, FIELD_LIMITS.CITY_MAX);
  const cleanAddress = clampString(params.address, FIELD_LIMITS.ADDRESS_MAX);

  if (cleanTitle.length < FIELD_LIMITS.TITLE_MIN) {
    throw new Error('Judul properti minimal 5 karakter.');
  }
  if (cleanDesc.length < FIELD_LIMITS.DESCRIPTION_MIN) {
    throw new Error('Deskripsi properti minimal 10 karakter.');
  }
  if (!Number.isFinite(params.price) || params.price <= 0) {
    throw new Error('Harga properti harus lebih dari 0.');
  }

  const parsedImage = parsePropertyImageInput(params.imageUrl || '');
  if (!parsedImage.url) {
    throw new Error(parsedImage.error || 'Format BBCode / URL foto properti tidak valid.');
  }

  const shouldPromote = params.user.role === 'visitor';
  const effectiveRole: UserRole = shouldPromote ? 'owner' : params.user.role;

  try {
    const propRef = doc(collection(db, path));
    const batch = writeBatch(db);

    batch.set(propRef, {
      title: cleanTitle,
      description: cleanDesc,
      price: Math.round(params.price),
      listingType: params.listingType,
      propertyType: params.propertyType,
      status: 'active',
      city: cleanCity,
      address: cleanAddress,
      lat: Number(params.lat),
      lng: Number(params.lng),
      bedrooms: Math.max(0, Math.min(50, Math.round(params.bedrooms))),
      bathrooms: Math.max(0, Math.min(50, Math.round(params.bathrooms))),
      landArea: Math.max(0, Math.round(params.landArea)),
      buildingArea: Math.max(0, Math.round(params.buildingArea)),
      imageUrl: clampString(parsedImage.url, FIELD_LIMITS.IMAGE_URL_MAX),
      ownerId: params.user.uid,
      ownerName: clampString(params.user.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
      agentId: params.user.uid,
      agentName: clampString(params.user.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
      featured: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (shouldPromote) {
      batch.update(doc(db, 'users', params.user.uid), {
        role: 'owner',
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    await writeAuditLog({
      actorId: params.user.uid,
      actorName: params.user.displayName,
      actorEmail: params.email,
      actorRole: effectiveRole,
      action: 'PROPERTY_CREATED',
      targetType: 'property',
      targetId: propRef.id,
      details: `${
        shouldPromote ? 'Visitor otomatis menjadi Pemilik Properti & menerbitkan' : 'Menerbitkan'
      } iklan "${cleanTitle}" (${
        params.listingType === 'sale' ? 'Dijual' : 'Disewa'
      } $${Math.round(params.price).toLocaleString('en-US')}) di ${cleanCity}.`,
    });

    await sendRealtimeNotification({
      recipientId: params.user.uid,
      senderId: params.user.uid,
      title: shouldPromote
        ? 'Peran Aktif: Pemilik Properti'
        : 'Iklan Properti Tayang',
      message: shouldPromote
        ? `Properti "${cleanTitle}" kini tayang dan peran Anda otomatis menjadi Pemilik Properti.`
        : `Properti "${cleanTitle}" kini aktif dan dapat dicari melalui peta interaktif.`,
      category: 'status',
      propertyId: propRef.id,
    });

    return { propertyId: propRef.id, promotedToOwner: shouldPromote };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePropertyStatus(params: {
  property: PropertyListing;
  newStatus: PropertyStatus;
  actor: UserProfile;
  actorEmail: string;
}): Promise<void> {
  const path = `properties/${params.property.id}`;
  try {
    await updateDoc(doc(db, 'properties', params.property.id), {
      status: params.newStatus,
      updatedAt: serverTimestamp(),
    });

    const statusLabelMap: Record<PropertyStatus, string> = {
      active: 'Tayang Aktif',
      pending: 'Menunggu Tinjauan',
      sold: 'Terjual',
      rented: 'Tersewa',
      rejected: 'Ditolak',
    };

    await writeAuditLog({
      actorId: params.actor.uid,
      actorName: params.actor.displayName,
      actorEmail: params.actorEmail,
      actorRole: params.actor.role,
      action: 'PROPERTY_STATUS_UPDATED',
      targetType: 'property',
      targetId: params.property.id,
      details: `Transaksi/status "${params.property.title}" ($${Math.round(params.property.price).toLocaleString('en-US')}) diubah dari ${params.property.status} ke ${params.newStatus}.`,
    });

    await sendRealtimeNotification({
      recipientId: params.property.ownerId,
      senderId: params.actor.uid,
      title: `Pembaruan Status: ${statusLabelMap[params.newStatus]}`,
      message: `Status iklan "${params.property.title}" telah diperbarui menjadi ${statusLabelMap[params.newStatus]} oleh ${params.actor.displayName}.`,
      category: 'status',
      propertyId: params.property.id,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updatePropertyDetails(params: {
  property: PropertyListing;
  updates: Partial<
    Pick<
      PropertyListing,
      | 'title'
      | 'description'
      | 'price'
      | 'city'
      | 'address'
      | 'bedrooms'
      | 'bathrooms'
      | 'landArea'
      | 'buildingArea'
      | 'imageUrl'
    >
  >;
  actor: UserProfile;
  actorEmail: string;
}): Promise<void> {
  const path = `properties/${params.property.id}`;
  const cleanUpdates: Record<string, unknown> = { ...params.updates };
  if (typeof params.updates.imageUrl === 'string') {
    const parsedImage = parsePropertyImageInput(params.updates.imageUrl);
    if (!parsedImage.url) {
      throw new Error(parsedImage.error || 'Format BBCode / URL foto properti tidak valid.');
    }
    cleanUpdates.imageUrl = clampString(parsedImage.url, FIELD_LIMITS.IMAGE_URL_MAX);
  }

  try {
    await updateDoc(doc(db, 'properties', params.property.id), {
      ...cleanUpdates,
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorId: params.actor.uid,
      actorName: params.actor.displayName,
      actorEmail: params.actorEmail,
      actorRole: params.actor.role,
      action: 'PROPERTY_UPDATED',
      targetType: 'property',
      targetId: params.property.id,
      details: `Memperbarui detail informasi properti "${params.updates.title || params.property.title}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUserRoleAdmin(params: {
  targetUser: UserProfile;
  newRole: UserRole;
  newVerificationStatus: VerificationStatus;
  actor: UserProfile;
  actorEmail: string;
}): Promise<void> {
  const path = `users/${params.targetUser.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', params.targetUser.uid), {
      role: params.newRole,
      verificationStatus: params.newVerificationStatus,
      requestedRole: 'none',
      updatedAt: serverTimestamp(),
    });

    if (params.newRole === 'admin') {
      batch.set(doc(db, 'admins', params.targetUser.uid), {
        seededBy: params.actor.uid,
        seededAt: serverTimestamp(),
      });
    } else if (params.targetUser.role === 'admin' && params.targetUser.uid !== params.actor.uid) {
      batch.delete(doc(db, 'admins', params.targetUser.uid));
    }

    await batch.commit();

    await writeAuditLog({
      actorId: params.actor.uid,
      actorName: params.actor.displayName,
      actorEmail: params.actorEmail,
      actorRole: params.actor.role,
      action: 'USER_ROLE_UPDATED',
      targetType: 'user',
      targetId: params.targetUser.uid,
      details: `Peran ${params.targetUser.displayName} diubah menjadi ${params.newRole} (${params.newVerificationStatus}).`,
    });

    await sendRealtimeNotification({
      recipientId: params.targetUser.uid,
      senderId: params.actor.uid,
      title: 'Pembaruan Peran & Verifikasi Akun',
      message: `Administrator memperbarui peran akun Anda menjadi ${params.newRole.toUpperCase()} (${params.newVerificationStatus}).`,
      category: 'verification',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Administrator Hard Delete Cascade:
 * Menghapus dokumen properti BESERTA seluruh chat thread, subkoleksi pesan, dan notifikasi terkait
 * agar kuota penyimpanan Firebase tetap bersih dan mencegah referensi yatim (orphan records).
 */
export async function hardDeletePropertyCascade(params: {
  property: PropertyListing;
  actor: UserProfile;
  actorEmail: string;
}): Promise<{ deletedChats: number; deletedMessages: number; deletedNotifications: number }> {
  const { property, actor, actorEmail } = params;
  const refsToDelete: ReturnType<typeof doc>[] = [];
  let deletedChats = 0;
  let deletedMessages = 0;
  let deletedNotifications = 0;

  try {
    // 1. Find related chat threads & subcollection messages
    const chatsSnap = await getDocs(
      query(collection(db, 'chats'), where('propertyId', '==', property.id), limit(100))
    );
    for (const chatDoc of chatsSnap.docs) {
      deletedChats += 1;
      const msgsSnap = await getDocs(
        query(collection(db, 'chats', chatDoc.id, 'messages'), limit(300))
      );
      for (const msgDoc of msgsSnap.docs) {
        deletedMessages += 1;
        refsToDelete.push(msgDoc.ref);
      }
      refsToDelete.push(chatDoc.ref);
    }

    // 2. Find related notifications
    const notifSnap = await getDocs(
      query(collection(db, 'notifications'), where('propertyId', '==', property.id), limit(200))
    );
    for (const nDoc of notifSnap.docs) {
      deletedNotifications += 1;
      refsToDelete.push(nDoc.ref);
    }

    // 3. Delete property document itself
    refsToDelete.push(doc(db, 'properties', property.id));

    // Commit in chunks of 400 to respect Firestore 500-op batch ceiling
    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = refsToDelete.slice(i, i + 400);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    await writeAuditLog({
      actorId: actor.uid,
      actorName: actor.displayName,
      actorEmail,
      actorRole: actor.role,
      action: 'PROPERTY_HARD_DELETED',
      targetType: 'property',
      targetId: property.id,
      details: `Hard delete permanen "${property.title}" (${deletedChats} chat, ${deletedMessages} pesan, ${deletedNotifications} notifikasi dibersihkan).`,
    });

    return { deletedChats, deletedMessages, deletedNotifications };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `properties/${property.id}`);
  }
}

export async function purgeReadNotificationsAdmin(params: {
  actor: UserProfile;
  actorEmail: string;
}): Promise<number> {
  try {
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('read', '==', true), limit(300))
    );
    if (snap.empty) return 0;

    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    await writeAuditLog({
      actorId: params.actor.uid,
      actorName: params.actor.displayName,
      actorEmail: params.actorEmail,
      actorRole: params.actor.role,
      action: 'NOTIFICATIONS_PURGED',
      targetType: 'system',
      targetId: 'notifications',
      details: `Membersihkan ${snap.size} notifikasi terbaca secara permanen untuk efisiensi ruang Firestore.`,
    });

    return snap.size;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'notifications');
  }
}

/**
 * Administrator-Only Hard Delete Panel Chat:
 * Menghapus permanen dokumen thread chat BESERTA seluruh pesan di subkoleksi messages
 * agar kapasitas Firebase tetap bersih. Hanya dapat dijalankan oleh Administrator.
 */
export async function hardDeleteChatThreadCascade(params: {
  thread: ChatThread;
  actor: UserProfile;
  actorEmail: string;
}): Promise<{ deletedMessages: number }> {
  const { thread, actor, actorEmail } = params;
  if (actor.role !== 'admin') {
    throw new Error('Akses ditolak: Hard Delete panel chat hanya tersedia untuk Administrator.');
  }

  let deletedMessages = 0;
  try {
    // Delete all messages in subcollection in chunks of 400
    while (true) {
      const msgsSnap = await getDocs(
        query(collection(db, 'chats', thread.id, 'messages'), limit(400))
      );
      if (msgsSnap.empty) break;

      const batch = writeBatch(db);
      msgsSnap.docs.forEach((mDoc) => {
        deletedMessages += 1;
        batch.delete(mDoc.ref);
      });
      await batch.commit();

      if (msgsSnap.size < 400) break;
    }

    await deleteDoc(doc(db, 'chats', thread.id));

    await writeAuditLog({
      actorId: actor.uid,
      actorName: actor.displayName,
      actorEmail,
      actorRole: actor.role,
      action: 'CHAT_HARD_DELETED',
      targetType: 'chat',
      targetId: thread.id,
      details: `Hard delete permanen panel chat "${thread.propertyTitle}" (${thread.visitorName} ↔ ${thread.agentName}, ${deletedMessages} pesan dihapus).`,
    });

    return { deletedMessages };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `chats/${thread.id}`);
  }
}

/**
 * Administrator-Only Hard Delete Single Chat Message:
 * Menghapus satu pesan tertentu secara permanen dari subkoleksi messages.
 */
export async function hardDeleteChatMessageAdmin(params: {
  thread: ChatThread;
  message: ChatMessage;
  actor: UserProfile;
  actorEmail: string;
}): Promise<void> {
  const { thread, message, actor, actorEmail } = params;
  if (actor.role !== 'admin') {
    throw new Error('Akses ditolak: Hard Delete pesan chat hanya tersedia untuk Administrator.');
  }

  const msgPath = `chats/${thread.id}/messages/${message.id}`;
  try {
    await deleteDoc(doc(db, 'chats', thread.id, 'messages', message.id));

    const latestSnap = await getDocs(
      query(collection(db, 'chats', thread.id, 'messages'), orderBy('createdAt', 'desc'), limit(1))
    );
    const newestMsg = latestSnap.docs[0]?.data() as Omit<ChatMessage, 'id'> | undefined;
    await updateDoc(doc(db, 'chats', thread.id), {
      lastMessage: newestMsg ? clampString(newestMsg.text, 500) : 'Pesan dihapus oleh Administrator.',
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorId: actor.uid,
      actorName: actor.displayName,
      actorEmail,
      actorRole: actor.role,
      action: 'CHAT_MESSAGE_HARD_DELETED',
      targetType: 'chat',
      targetId: thread.id,
      details: `Hard delete pesan dari ${message.senderName} pada chat "${thread.propertyTitle}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, msgPath);
  }
}

/**
 * Administrator-Only Hard Delete Single Audit Log:
 * Menghapus satu entri log audit secara permanen tanpa menciptakan log baru agar kapasitas tetap ringan.
 */
export async function hardDeleteAuditLogAdmin(params: {
  logId: string;
  actor: UserProfile;
}): Promise<void> {
  if (params.actor.role !== 'admin') {
    throw new Error('Akses ditolak: Hard Delete log audit hanya dapat diakses oleh Administrator.');
  }
  const path = `auditLogs/${params.logId}`;
  try {
    await deleteDoc(doc(db, 'auditLogs', params.logId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Administrator-Only Hard Delete Bulk Audit Logs:
 * Menghapus log audit secara permanen dalam batch 400 dokumen (seluruhnya atau sesuai filter aksi)
 * agar tidak memberatkan website ataupun kuota penyimpanan Firebase.
 */
export async function purgeAuditLogsAdmin(params: {
  actor: UserProfile;
  actionFilter?: string;
}): Promise<number> {
  if (params.actor.role !== 'admin') {
    throw new Error('Akses ditolak: Hard Delete log audit hanya dapat diakses oleh Administrator.');
  }

  let deletedCount = 0;
  try {
    while (true) {
      const q =
        params.actionFilter && params.actionFilter !== 'ALL'
          ? query(
              collection(db, 'auditLogs'),
              where('action', '==', params.actionFilter),
              limit(400)
            )
          : query(collection(db, 'auditLogs'), limit(400));

      const snap = await getDocs(q);
      if (snap.empty) break;

      const batch = writeBatch(db);
      snap.docs.forEach((d) => {
        deletedCount += 1;
        batch.delete(d.ref);
      });
      await batch.commit();

      if (snap.size < 400) break;
    }

    return deletedCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'auditLogs');
  }
}

const inFlightChatThreads = new Map<string, Promise<ChatThread>>();

export async function getOrCreateChatThread(params: {
  property: PropertyListing;
  visitor: UserProfile;
  visitorEmail?: string;
}): Promise<ChatThread> {
  const deterministicId = `${params.property.id}_${params.visitor.uid}`.slice(0, 128);
  const existingFlight = inFlightChatThreads.get(deterministicId);
  if (existingFlight) {
    return existingFlight;
  }

  const task = (async (): Promise<ChatThread> => {
    const chatRef = doc(db, 'chats', deterministicId);
    try {
      // 1. Query existing threads by this visitor first (safe when thread does not exist yet)
      const existingByVisitor = await getDocs(
        query(collection(db, 'chats'), where('visitorId', '==', params.visitor.uid), limit(100))
      );
      const matchedDoc = existingByVisitor.docs.find(
        (d) => d.id === deterministicId || (d.data() as Omit<ChatThread, 'id'>).propertyId === params.property.id
      );
      if (matchedDoc) {
        return { id: matchedDoc.id, ...(matchedDoc.data() as Omit<ChatThread, 'id'>) };
      }

      // 2. Create once if no previous thread exists (Visitor <-> Pemilik Properti realtime chat)
      await setDoc(chatRef, {
        propertyId: params.property.id,
        propertyTitle: clampString(params.property.title, FIELD_LIMITS.TITLE_MAX),
        propertyImage: clampString(params.property.imageUrl, FIELD_LIMITS.IMAGE_URL_MAX),
        visitorId: params.visitor.uid,
        visitorName: clampString(params.visitor.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
        agentId: params.property.ownerId || params.property.agentId,
        agentName: clampString(params.property.ownerName || params.property.agentName, FIELD_LIMITS.DISPLAY_NAME_MAX),
        ownerId: params.property.ownerId,
        status: 'open',
        lastMessage: 'Memulai konsultasi properti...',
        lastSenderId: params.visitor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await writeAuditLog({
        actorId: params.visitor.uid,
        actorName: params.visitor.displayName,
        actorEmail: params.visitorEmail || '',
        actorRole: params.visitor.role,
        action: 'CHAT_STARTED',
        targetType: 'chat',
        targetId: deterministicId,
        details: `Memulai sesi chat properti "${params.property.title}" ($${Math.round(params.property.price).toLocaleString('en-US')}) bersama ${params.property.agentName}.`,
      });

      const createdSnap = await getDoc(chatRef);
      return {
        id: createdSnap.id,
        ...(createdSnap.data() as Omit<ChatThread, 'id'>),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `chats/${deterministicId}`);
    } finally {
      inFlightChatThreads.delete(deterministicId);
    }
  })();

  inFlightChatThreads.set(deterministicId, task);
  return task;
}

export async function sendChatMessage(params: {
  chatId: string;
  thread: ChatThread;
  sender: UserProfile;
  senderEmail: string;
  text: string;
}): Promise<void> {
  const cleanText = clampString(params.text, FIELD_LIMITS.CHAT_MESSAGE_MAX);
  if (!cleanText) return;

  const msgPath = `chats/${params.chatId}/messages`;
  try {
    await addDoc(collection(db, msgPath), {
      chatId: params.chatId,
      senderId: params.sender.uid,
      senderName: clampString(params.sender.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
      senderRole: params.sender.role,
      text: cleanText,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'chats', params.chatId), {
      lastMessage: clampString(cleanText, 500),
      lastSenderId: params.sender.uid,
      updatedAt: serverTimestamp(),
    });

    const recipientId =
      params.sender.uid === params.thread.visitorId
        ? params.thread.ownerId || params.thread.agentId
        : params.thread.visitorId;

    if (recipientId && recipientId !== params.sender.uid) {
      await sendRealtimeNotification({
        recipientId,
        senderId: params.sender.uid,
        title: `Pesan Baru: ${params.thread.propertyTitle}`,
        message: `${params.sender.displayName}: "${clampString(cleanText, 120)}"`,
        category: 'chat',
        propertyId: params.thread.propertyId,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, msgPath);
  }
}

export async function toggleFavoriteProperty(params: {
  userId: string;
  propertyId: string;
  isCurrentlyFavorite: boolean;
}): Promise<void> {
  const favRef = doc(db, 'users', params.userId, 'favorites', params.propertyId);
  try {
    if (params.isCurrentlyFavorite) {
      await deleteDoc(favRef);
    } else {
      await setDoc(favRef, {
        userId: params.userId,
        propertyId: params.propertyId,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(
      err,
      params.isCurrentlyFavorite ? OperationType.DELETE : OperationType.CREATE,
      `users/${params.userId}/favorites/${params.propertyId}`
    );
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function fetchStorageStats(): Promise<StorageStats> {
  try {
    const [propC, tenantC, userC, chatC, notifC, auditC] = await Promise.all([
      getCountFromServer(collection(db, 'properties')),
      getCountFromServer(collection(db, 'tenantListings')),
      getCountFromServer(collection(db, 'users')),
      getCountFromServer(collection(db, 'chats')),
      getCountFromServer(collection(db, 'notifications')),
      getCountFromServer(collection(db, 'auditLogs')),
    ]);
    return {
      properties: propC.data().count,
      tenants: tenantC.data().count,
      users: userC.data().count,
      chats: chatC.data().count,
      notifications: notifC.data().count,
      auditLogs: auditC.data().count,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'stats');
  }
}

export async function seedInitialCatalog(adminUser: UserProfile, adminEmail: string): Promise<boolean> {
  const sentinelRef = doc(db, 'system', 'seed_sa_v1');
  try {
    const sentinel = await getDoc(sentinelRef);
    if (sentinel.exists()) {
      return false;
    }

    const batch = writeBatch(db);
    const seedItems = [
      {
        id: 'prop_ls_mulholland_01',
        title: 'Mansion Klasik Mulholland Vinewood Hills',
        description:
          'Vila mewah di perbukitan Mulholland dengan kolam renang pribadi, teras pandang ke pusat kota Los Santos, garasi luas untuk 4 kendaraan, serta akses cepat ke Vinewood Boulevard.',
        price: 1450000,
        listingType: 'sale',
        propertyType: 'villa',
        status: 'active',
        city: 'Los Santos',
        address: 'Mulholland Drive No. 18, Vinewood Hills',
        lat: -780 / 60,
        lng: 1280 / 60,
        bedrooms: 5,
        bathrooms: 5,
        landArea: 620,
        buildingArea: 480,
        imageUrl: GENERATED_PROPERTY_GALLERY[0].url,
        featured: true,
      },
      {
        id: 'prop_ls_rodeo_02',
        title: 'Sky Penthouse Rodeo Central Tower',
        description:
          'Unit penthouse eksklusif di distrik elite Rodeo Los Santos dengan jendela panoramik 270 derajat, ruang tamu marmer travertine, serta akses helipad dan lift pribadi.',
        price: 1950000,
        listingType: 'sale',
        propertyType: 'apartment',
        status: 'active',
        city: 'Los Santos',
        address: 'Rodeo Avenue Kav. 52, Rodeo',
        lat: -1350 / 60,
        lng: 480 / 60,
        bedrooms: 4,
        bathrooms: 4,
        landArea: 0,
        buildingArea: 340,
        imageUrl: GENERATED_PROPERTY_GALLERY[1].url,
        featured: true,
      },
      {
        id: 'prop_sf_paradiso_03',
        title: 'Townhouse Minimalis Paradiso Bay',
        description:
          'Townhouse dua lantai berkonsep modern di kawasan tenang Paradiso San Fierro, dekat Gant Bridge dan distrik bisnis Financial District dengan halaman tropis asri.',
        price: 680000,
        listingType: 'sale',
        propertyType: 'house',
        status: 'active',
        city: 'San Fierro',
        address: 'Paradiso Hill No. 14, Paradiso',
        lat: 1050 / 60,
        lng: -2480 / 60,
        bedrooms: 4,
        bathrooms: 3,
        landArea: 280,
        buildingArea: 310,
        imageUrl: GENERATED_PROPERTY_GALLERY[2].url,
        featured: false,
      },
      {
        id: 'prop_ls_santamaria_04',
        title: 'Vila Resor Tepi Pantai Santa Maria Beach',
        description:
          'Vila resor menghadap Samudra Pasifik tepat di Santa Maria Beach lengkap dengan kolam renang pribadi, gazebo santai, serta akses langsung ke dermaga pantai selatan Los Santos.',
        price: 48000,
        listingType: 'rent',
        propertyType: 'villa',
        status: 'active',
        city: 'Los Santos',
        address: 'Santa Maria Boardwalk No. 45, Santa Maria Beach',
        lat: -1950 / 60,
        lng: 320 / 60,
        bedrooms: 3,
        bathrooms: 3,
        landArea: 500,
        buildingArea: 320,
        imageUrl: GENERATED_PROPERTY_GALLERY[3].url,
        featured: true,
      },
      {
        id: 'prop_lv_strip_05',
        title: 'Gedung Komersial The Strip Suites',
        description:
          'Bangunan komersial 5 lantai di koridor paling strategis The Strip Las Venturas dengan fasad kaca modern, lobi representatif, dan akses langsung menuju Julius Thruway.',
        price: 125000,
        listingType: 'rent',
        propertyType: 'commercial',
        status: 'active',
        city: 'Las Venturas',
        address: 'The Strip Boulevard No. 72, Las Venturas',
        lat: 1420 / 60,
        lng: 2080 / 60,
        bedrooms: 0,
        bathrooms: 6,
        landArea: 450,
        buildingArea: 1200,
        imageUrl: GENERATED_PROPERTY_GALLERY[4].url,
        featured: false,
      },
    ];

    for (const item of seedItems) {
      batch.set(doc(db, 'properties', item.id), {
        title: item.title,
        description: item.description,
        price: item.price,
        listingType: item.listingType,
        propertyType: item.propertyType,
        status: item.status,
        city: item.city,
        address: item.address,
        lat: item.lat,
        lng: item.lng,
        bedrooms: item.bedrooms,
        bathrooms: item.bathrooms,
        landArea: item.landArea,
        buildingArea: item.buildingArea,
        imageUrl: item.imageUrl,
        ownerId: adminUser.uid,
        ownerName: adminUser.displayName,
        agentId: adminUser.uid,
        agentName: adminUser.displayName,
        featured: item.featured,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(sentinelRef, {
      seededBy: adminUser.uid,
      seededAt: serverTimestamp(),
    });

    await batch.commit();

    await writeAuditLog({
      actorId: adminUser.uid,
      actorName: adminUser.displayName,
      actorEmail: adminEmail,
      actorRole: adminUser.role,
      action: 'CATALOG_SEEDED',
      targetType: 'system',
      targetId: 'seed_sa_v1',
      details: 'Menginisialisasi 5 properti GTA San Andreas (Los Santos, San Fierro, Las Venturas).',
    });

    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system/seed_sa_v1');
  }
}

export async function createTenantListing(params: {
  user: UserProfile;
  email: string;
  title: string;
  description: string;
  icNumber: string;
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
}): Promise<{ tenantId: string; promotedToOwner: boolean }> {
  const path = 'tenantListings';
  const cleanTitle = clampString(params.title, FIELD_LIMITS.TITLE_MAX);
  const cleanDesc = clampString(params.description, FIELD_LIMITS.DESCRIPTION_MAX);
  const cleanIcNumber = clampString(params.icNumber, FIELD_LIMITS.TENANT_IC_MAX);
  const cleanCity = clampString(params.city, FIELD_LIMITS.CITY_MAX);
  const cleanAddress = clampString(params.address, FIELD_LIMITS.ADDRESS_MAX);

  if (cleanTitle.length < FIELD_LIMITS.TITLE_MIN) {
    throw new Error('Judul iklan Tenant minimal 5 karakter.');
  }
  if (cleanIcNumber.length < FIELD_LIMITS.TENANT_IC_MIN) {
    throw new Error('Nomor IC minimal 2 karakter.');
  }
  if (cleanAddress.length < 5) {
    throw new Error('Alamat Property minimal 5 karakter.');
  }
  if (cleanCity.length < 2) {
    throw new Error('Nama kota minimal 2 karakter.');
  }
  if (cleanDesc.length < FIELD_LIMITS.DESCRIPTION_MIN) {
    throw new Error('Deskripsi kamar Tenant minimal 10 karakter.');
  }

  const totalRooms = Math.round(params.totalRooms);
  const occupiedRooms = Math.round(params.occupiedRooms);
  if (!Number.isFinite(totalRooms) || totalRooms < 1 || totalRooms > 500) {
    throw new Error('Jumlah total kamar tersedia harus antara 1 sampai 500.');
  }
  if (!Number.isFinite(occupiedRooms) || occupiedRooms < 0 || occupiedRooms > totalRooms) {
    throw new Error('Jumlah kamar sedang terisi tidak boleh kurang dari 0 atau melebihi total kamar.');
  }
  if (
    !Number.isFinite(params.price7Days) ||
    params.price7Days <= 0 ||
    !Number.isFinite(params.price14Days) ||
    params.price14Days <= 0 ||
    !Number.isFinite(params.price30Days) ||
    params.price30Days <= 0
  ) {
    throw new Error('Harga sewa 7 hari, 14 hari, dan 30 hari harus lebih dari $0.');
  }

  const parsedImage = parsePropertyImageInput(params.imageUrl || '');
  if (!parsedImage.url) {
    throw new Error(parsedImage.error || 'Format BBCode / URL foto Tenant tidak valid.');
  }

  const shouldPromote = params.user.role === 'visitor';
  const effectiveRole: UserRole = shouldPromote ? 'owner' : params.user.role;

  try {
    const tenantRef = doc(collection(db, path));
    const batch = writeBatch(db);

    batch.set(tenantRef, {
      title: cleanTitle,
      description: cleanDesc,
      icNumber: cleanIcNumber,
      city: cleanCity,
      address: cleanAddress,
      lat: Number(params.lat),
      lng: Number(params.lng),
      imageUrl: clampString(parsedImage.url, FIELD_LIMITS.IMAGE_URL_MAX),
      totalRooms,
      occupiedRooms,
      price7Days: Math.round(params.price7Days),
      price14Days: Math.round(params.price14Days),
      price30Days: Math.round(params.price30Days),
      status: 'active',
      ownerId: params.user.uid,
      ownerName: clampString(params.user.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (shouldPromote) {
      batch.update(doc(db, 'users', params.user.uid), {
        role: 'owner',
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    await writeAuditLog({
      actorId: params.user.uid,
      actorName: params.user.displayName,
      actorEmail: params.email,
      actorRole: effectiveRole,
      action: 'TENANT_CREATED',
      targetType: 'tenant',
      targetId: tenantRef.id,
      details: `${
        shouldPromote ? 'Visitor otomatis menjadi Pemilik Properti & menerbitkan' : 'Menerbitkan'
      } Tenant "${cleanTitle}" (IC: ${cleanIcNumber}, Alamat: ${cleanAddress}, ${totalRooms} kamar, ${occupiedRooms} terisi awal) di ${cleanCity}.`,
    });

    await sendRealtimeNotification({
      recipientId: params.user.uid,
      senderId: params.user.uid,
      title: shouldPromote ? 'Peran Aktif: Pemilik Properti (Tenant)' : 'Panel Tenant Tayang',
      message: shouldPromote
        ? `Tenant "${cleanTitle}" kini tayang (${totalRooms - occupiedRooms} kamar kosong) dan peran Anda otomatis menjadi Pemilik Properti.`
        : `Tenant "${cleanTitle}" kini aktif dengan ${totalRooms - occupiedRooms} kamar kosong.`,
      category: 'status',
      propertyId: tenantRef.id,
    });

    return { tenantId: tenantRef.id, promotedToOwner: shouldPromote };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTenantListing(params: {
  tenant: TenantListing;
  updates: {
    title?: string;
    description?: string;
    icNumber?: string;
    address?: string;
    totalRooms?: number;
    occupiedRooms?: number;
    price7Days?: number;
    price14Days?: number;
    price30Days?: number;
    status?: TenantListingStatus;
    imageUrl?: string;
  };
  actor: UserProfile;
  actorEmail: string;
}): Promise<void> {
  const path = `tenantListings/${params.tenant.id}`;
  const totalRooms = Math.round(params.updates.totalRooms ?? params.tenant.totalRooms);
  const occupiedRooms = Math.round(params.updates.occupiedRooms ?? params.tenant.occupiedRooms);

  if (!Number.isFinite(totalRooms) || totalRooms < 1 || totalRooms > 500) {
    throw new Error('Jumlah total kamar harus antara 1 sampai 500.');
  }
  if (!Number.isFinite(occupiedRooms) || occupiedRooms < 0 || occupiedRooms > totalRooms) {
    throw new Error('Jumlah kamar sedang terisi tidak boleh melebihi jumlah kamar tersedia.');
  }

  const payload: Record<string, unknown> = {
    totalRooms,
    occupiedRooms,
    updatedAt: serverTimestamp(),
  };

  if (typeof params.updates.title === 'string') {
    const t = clampString(params.updates.title, FIELD_LIMITS.TITLE_MAX);
    if (t.length < FIELD_LIMITS.TITLE_MIN) throw new Error('Judul minimal 5 karakter.');
    payload.title = t;
  }
  if (typeof params.updates.description === 'string') {
    const d = clampString(params.updates.description, FIELD_LIMITS.DESCRIPTION_MAX);
    if (d.length < FIELD_LIMITS.DESCRIPTION_MIN) throw new Error('Deskripsi minimal 10 karakter.');
    payload.description = d;
  }
  if (typeof params.updates.icNumber === 'string' && params.updates.icNumber.trim().length > 0) {
    const ic = clampString(params.updates.icNumber, FIELD_LIMITS.TENANT_IC_MAX);
    if (ic.length < FIELD_LIMITS.TENANT_IC_MIN) throw new Error('Nomor IC minimal 2 karakter.');
    payload.icNumber = ic;
  }
  if (typeof params.updates.address === 'string') {
    const addr = clampString(params.updates.address, FIELD_LIMITS.ADDRESS_MAX);
    if (addr.length < 5) throw new Error('Alamat Property minimal 5 karakter.');
    payload.address = addr;
  }
  if (typeof params.updates.price7Days === 'number' && params.updates.price7Days > 0) {
    payload.price7Days = Math.round(params.updates.price7Days);
  }
  if (typeof params.updates.price14Days === 'number' && params.updates.price14Days > 0) {
    payload.price14Days = Math.round(params.updates.price14Days);
  }
  if (typeof params.updates.price30Days === 'number' && params.updates.price30Days > 0) {
    payload.price30Days = Math.round(params.updates.price30Days);
  }
  if (params.updates.status) {
    payload.status = params.updates.status;
  }
  if (typeof params.updates.imageUrl === 'string') {
    const parsedImage = parsePropertyImageInput(params.updates.imageUrl);
    if (!parsedImage.url) {
      throw new Error(parsedImage.error || 'Format BBCode / URL foto tidak valid.');
    }
    payload.imageUrl = clampString(parsedImage.url, FIELD_LIMITS.IMAGE_URL_MAX);
  }

  try {
    await updateDoc(doc(db, 'tenantListings', params.tenant.id), payload);
    await writeAuditLog({
      actorId: params.actor.uid,
      actorName: params.actor.displayName,
      actorEmail: params.actorEmail,
      actorRole: params.actor.role,
      action: 'TENANT_UPDATED',
      targetType: 'tenant',
      targetId: params.tenant.id,
      details: `Memperbarui kamar Tenant "${params.updates.title || params.tenant.title}" (Total ${totalRooms}, Terisi Manual ${occupiedRooms}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function rentTenantRoom(params: {
  tenant: TenantListing;
  durationDays: TenantDurationDays;
  roomsCount?: number;
  renter: UserProfile;
  renterEmail: string;
}): Promise<{ bookingId: string; expiresAtMs: number }> {
  const roomsCount = Math.max(1, Math.min(10, Math.round(params.roomsCount ?? 1)));
  if (![7, 14, 30].includes(params.durationDays)) {
    throw new Error('Pilihan durasi sewa hanya tersedia untuk 7 hari, 14 hari, atau 30 hari.');
  }

  const activeSnap = await getDocs(
    query(collection(db, 'tenantBookings'), where('status', '==', 'active'), limit(200))
  );
  const allActiveBookings = activeSnap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<TenantBooking, 'id'>),
  }));
  const occupancy = computeTenantOccupancy(params.tenant, allActiveBookings, Date.now());
  if (occupancy.available < roomsCount) {
    throw new Error(
      occupancy.available === 0
        ? 'Maaf, seluruh kamar pada Tenant ini sedang terisi penuh.'
        : `Hanya tersisa ${occupancy.available} kamar kosong.`
    );
  }

  const unitPrice =
    params.durationDays === 7
      ? params.tenant.price7Days
      : params.durationDays === 14
      ? params.tenant.price14Days
      : params.tenant.price30Days;
  const totalPrice = Math.round(unitPrice * roomsCount);
  const expiresAtMs = Date.now() + params.durationDays * 24 * 60 * 60 * 1000;
  const expiresAtTs = Timestamp.fromMillis(expiresAtMs);

  const path = 'tenantBookings';
  try {
    const bookingRef = await addDoc(collection(db, path), {
      tenantId: params.tenant.id,
      tenantTitle: clampString(params.tenant.title, FIELD_LIMITS.TITLE_MAX),
      tenantImage: clampString(params.tenant.imageUrl || '', FIELD_LIMITS.IMAGE_URL_MAX),
      ownerId: params.tenant.ownerId,
      ownerName: clampString(params.tenant.ownerName, FIELD_LIMITS.DISPLAY_NAME_MAX),
      renterId: params.renter.uid,
      renterName: clampString(params.renter.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
      roomsCount,
      durationDays: params.durationDays,
      totalPrice,
      status: 'active',
      startedAt: serverTimestamp(),
      expiresAt: expiresAtTs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorId: params.renter.uid,
      actorName: params.renter.displayName,
      actorEmail: params.renterEmail,
      actorRole: params.renter.role,
      action: 'TENANT_ROOM_RENTED',
      targetType: 'tenant',
      targetId: bookingRef.id,
      details: `Menyewa ${roomsCount} kamar di "${params.tenant.title}" selama ${params.durationDays} hari ($${totalPrice.toLocaleString('en-US')}).`,
    });

    if (params.tenant.ownerId !== params.renter.uid) {
      await sendRealtimeNotification({
        recipientId: params.tenant.ownerId,
        senderId: params.renter.uid,
        title: `Penyewa Baru (${params.durationDays} Hari)`,
        message: `${params.renter.displayName} menyewa ${roomsCount} kamar di "${params.tenant.title}" untuk ${params.durationDays} hari ($${totalPrice.toLocaleString('en-US')}).`,
        category: 'status',
        propertyId: params.tenant.id,
      });
    }

    return { bookingId: bookingRef.id, expiresAtMs };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

/**
 * Menandai booking yang sudah melewati tanggal expired sebagai 'expired' di Firestore
 * agar status kamar terisi otomatis kembali kosong secara persisten.
 */
export async function syncExpiredTenantBookings(
  bookings: TenantBooking[],
  currentUser: UserProfile | null
): Promise<number> {
  if (!currentUser) return 0;
  const nowMs = Date.now();
  const expiredEligible = bookings.filter(
    (b) =>
      b.status === 'active' &&
      b.expiresAt &&
      b.expiresAt.toMillis() <= nowMs &&
      (currentUser.role === 'admin' || b.renterId === currentUser.uid || b.ownerId === currentUser.uid)
  );
  if (expiredEligible.length === 0) return 0;

  let synced = 0;
  try {
    for (let i = 0; i < expiredEligible.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = expiredEligible.slice(i, i + 400);
      for (const item of chunk) {
        synced += 1;
        batch.update(doc(db, 'tenantBookings', item.id), {
          status: 'expired',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return synced;
  } catch (err) {
    console.warn('Auto-expire sync skipped or deferred:', err);
    return 0;
  }
}

export async function cancelTenantBooking(params: {
  booking: TenantBooking;
  actor: UserProfile;
  actorEmail: string;
}): Promise<void> {
  const path = `tenantBookings/${params.booking.id}`;
  try {
    await updateDoc(doc(db, 'tenantBookings', params.booking.id), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorId: params.actor.uid,
      actorName: params.actor.displayName,
      actorEmail: params.actorEmail,
      actorRole: params.actor.role,
      action: 'TENANT_BOOKING_CANCELLED',
      targetType: 'tenant',
      targetId: params.booking.id,
      details: `Mengosongkan ${params.booking.roomsCount} kamar di "${params.booking.tenantTitle}" (sewa ${params.booking.durationDays} hari oleh ${params.booking.renterName}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function hardDeleteTenantCascade(params: {
  tenant: TenantListing;
  actor: UserProfile;
  actorEmail: string;
}): Promise<{
  deletedBookings: number;
  deletedChats: number;
  deletedMessages: number;
  deletedNotifications: number;
}> {
  const { tenant, actor, actorEmail } = params;
  const isOwner = actor.uid === tenant.ownerId;
  if (actor.role !== 'admin' && !isOwner) {
    throw new Error('Akses ditolak: Hard Delete Tenant hanya tersedia untuk Administrator atau Pemilik Properti ini.');
  }

  const refsToDelete: ReturnType<typeof doc>[] = [];
  let deletedBookings = 0;
  let deletedChats = 0;
  let deletedMessages = 0;
  let deletedNotifications = 0;

  try {
    // 1. Clean up bookings (Admin queries by tenantId; owner queries by ownerId to satisfy allow list rules)
    const bookingsSnap =
      actor.role === 'admin'
        ? await getDocs(
            query(collection(db, 'tenantBookings'), where('tenantId', '==', tenant.id), limit(300))
          )
        : await getDocs(
            query(collection(db, 'tenantBookings'), where('ownerId', '==', actor.uid), limit(300))
          );

    bookingsSnap.docs.forEach((bDoc) => {
      if ((bDoc.data() as Omit<TenantBooking, 'id'>).tenantId === tenant.id) {
        deletedBookings += 1;
        refsToDelete.push(bDoc.ref);
      }
    });

    // 2. Clean up notifications linked to this Tenant
    const notifSnap =
      actor.role === 'admin'
        ? await getDocs(
            query(collection(db, 'notifications'), where('propertyId', '==', tenant.id), limit(200))
          )
        : await getDocs(
            query(collection(db, 'notifications'), where('recipientId', '==', actor.uid), limit(200))
          );

    notifSnap.docs.forEach((nDoc) => {
      if ((nDoc.data() as { propertyId?: string }).propertyId === tenant.id) {
        deletedNotifications += 1;
        refsToDelete.push(nDoc.ref);
      }
    });

    // 3. Clean up Tenant chat threads & subcollection messages
    const chatsSnap =
      actor.role === 'admin'
        ? await getDocs(
            query(collection(db, 'chats'), where('propertyId', '==', tenant.id), limit(100))
          )
        : await getDocs(
            query(collection(db, 'chats'), where('ownerId', '==', actor.uid), limit(100))
          );

    for (const chatDoc of chatsSnap.docs) {
      if ((chatDoc.data() as Omit<ChatThread, 'id'>).propertyId !== tenant.id) continue;
      deletedChats += 1;
      const msgsSnap = await getDocs(
        query(collection(db, 'chats', chatDoc.id, 'messages'), limit(300))
      );
      msgsSnap.docs.forEach((mDoc) => {
        deletedMessages += 1;
        refsToDelete.push(mDoc.ref);
      });
      refsToDelete.push(chatDoc.ref);
    }

    // 4. Push tenantListings doc LAST so child rule lookups see it before final delete
    refsToDelete.push(doc(db, 'tenantListings', tenant.id));

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = refsToDelete.slice(i, i + 400);
      chunk.forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    await writeAuditLog({
      actorId: actor.uid,
      actorName: actor.displayName,
      actorEmail,
      actorRole: actor.role,
      action: 'TENANT_HARD_DELETED',
      targetType: 'tenant',
      targetId: tenant.id,
      details: `Hard delete permanen Tenant "${tenant.title}" oleh ${actor.role === 'admin' ? 'Admin' : 'Pemilik'} (${deletedBookings} sewa kamar, ${deletedChats} chat, ${deletedMessages} pesan, ${deletedNotifications} notifikasi dihapus).`,
    });

    return { deletedBookings, deletedChats, deletedMessages, deletedNotifications };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tenantListings/${tenant.id}`);
  }
}

export async function seedInitialTenants(adminUser: UserProfile, adminEmail: string): Promise<boolean> {
  const sentinelRef = doc(db, 'system', 'seed_tenant_v1');
  try {
    const sentinel = await getDoc(sentinelRef);
    if (sentinel.exists()) {
      return false;
    }

    const batch = writeBatch(db);
    const seedTenants = [
      {
        id: 'tenant_ls_vinewood_01',
        title: 'Kost Eksklusif Vinewood Hills Suites',
        description:
          'Kamar kost modern di kawasan Vinewood Hills dengan tempat tidur king-size, AC, kamar mandi dalam, parkir aman, dan akses cepat ke pusat Los Santos.',
        icNumber: '714208',
        city: 'Los Santos',
        address: 'Vinewood Boulevard Kav. 21, Vinewood',
        lat: -650 / 60,
        lng: 1120 / 60,
        imageUrl: GENERATED_PROPERTY_GALLERY[2].url,
        totalRooms: 10,
        occupiedRooms: 3,
        price7Days: 650,
        price14Days: 1200,
        price30Days: 2200,
      },
      {
        id: 'tenant_sf_paradiso_02',
        title: 'Apartemen Tenant Paradiso Bay View',
        description:
          'Kamar tenant strategis menghadap teluk San Fierro lengkap dengan dapur bersama, Wi-Fi berkecepatan tinggi, dan layanan kebersihan mingguan.',
        icNumber: '339150',
        city: 'San Fierro',
        address: 'Paradiso Avenue No. 88, San Fierro',
        lat: 1100 / 60,
        lng: -2350 / 60,
        imageUrl: GENERATED_PROPERTY_GALLERY[1].url,
        totalRooms: 12,
        occupiedRooms: 4,
        price7Days: 550,
        price14Days: 1000,
        price30Days: 1850,
      },
      {
        id: 'tenant_lv_strip_03',
        title: 'Suite Sewa Kamar The Strip Oasis',
        description:
          'Kamar sewa harian, mingguan, hingga bulanan tepat di koridor The Strip Las Venturas dengan kolam renang bersama dan keamanan 24 jam.',
        icNumber: '882419',
        city: 'Las Venturas',
        address: 'The Strip North No. 34, Las Venturas',
        lat: 1520 / 60,
        lng: 2040 / 60,
        imageUrl: GENERATED_PROPERTY_GALLERY[3].url,
        totalRooms: 8,
        occupiedRooms: 2,
        price7Days: 750,
        price14Days: 1400,
        price30Days: 2600,
      },
    ];

    for (const item of seedTenants) {
      batch.set(doc(db, 'tenantListings', item.id), {
        title: item.title,
        description: item.description,
        icNumber: item.icNumber,
        city: item.city,
        address: item.address,
        lat: item.lat,
        lng: item.lng,
        imageUrl: item.imageUrl,
        totalRooms: item.totalRooms,
        occupiedRooms: item.occupiedRooms,
        price7Days: item.price7Days,
        price14Days: item.price14Days,
        price30Days: item.price30Days,
        status: 'active',
        ownerId: adminUser.uid,
        ownerName: adminUser.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(sentinelRef, {
      seededBy: adminUser.uid,
      seededAt: serverTimestamp(),
    });

    await batch.commit();

    await writeAuditLog({
      actorId: adminUser.uid,
      actorName: adminUser.displayName,
      actorEmail: adminEmail,
      actorRole: adminUser.role,
      action: 'TENANT_SEEDED',
      targetType: 'system',
      targetId: 'seed_tenant_v1',
      details: 'Menginisialisasi 3 properti Tenant / Sewa Kamar di GTA San Andreas.',
    });

    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system/seed_tenant_v1');
  }
}
