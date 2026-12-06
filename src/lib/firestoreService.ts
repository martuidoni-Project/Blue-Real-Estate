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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  type AuditLogEntry,
  type ChatMessage,
  type ChatThread,
  FIELD_LIMITS,
  GENERATED_PROPERTY_GALLERY,
  type ListingType,
  type NotificationCategory,
  type PropertyListing,
  type PropertyStatus,
  type PropertyType,
  type StorageStats,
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
      return userSnap.data() as UserProfile;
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

export async function submitAccountVerification(params: {
  user: UserProfile;
  email: string;
  phone: string;
  idNumber: string;
  address: string;
  city: string;
  requestAgentRole?: boolean;
  agencyLicense?: string;
}): Promise<void> {
  const { user } = params;
  const cleanPhone = clampString(params.phone, FIELD_LIMITS.PHONE_MAX);
  const cleanId = clampString(params.idNumber, FIELD_LIMITS.ID_NUMBER_MAX);
  const cleanAddress = clampString(params.address, FIELD_LIMITS.ADDRESS_MAX);
  const cleanCity = clampString(params.city, FIELD_LIMITS.CITY_MAX);

  if (cleanPhone.length < FIELD_LIMITS.PHONE_MIN) {
    throw new Error('Nomor telepon minimal 6 karakter.');
  }
  if (cleanId.length < FIELD_LIMITS.ID_NUMBER_MIN) {
    throw new Error('Nomor identitas (KTP/Paspor) minimal 8 karakter.');
  }

  const batch = writeBatch(db);
  const privateRef = doc(db, 'users', user.uid, 'private', 'info');
  const userRef = doc(db, 'users', user.uid);

  batch.set(
    privateRef,
    {
      uid: user.uid,
      email: clampString(params.email, 150),
      phone: cleanPhone,
      idNumber: cleanId,
      address: cleanAddress,
      verificationNote: params.requestAgentRole
        ? 'Terverifikasi sebagai Pemilik; mengajukan verifikasi Agen Properti.'
        : 'Terverifikasi otomatis melalui form identitas KYC.',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  if (user.role === 'visitor') {
    batch.update(userRef, {
      role: 'owner',
      verificationStatus: 'verified',
      city: cleanCity,
      requestedRole: params.requestAgentRole ? 'agent' : 'none',
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(userRef, {
      city: cleanCity,
      requestedRole: params.requestAgentRole ? 'agent' : user.requestedRole || 'none',
      agencyLicense: clampString(params.agencyLicense || user.agencyLicense || '', 64),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }

  await writeAuditLog({
    actorId: user.uid,
    actorName: user.displayName,
    actorEmail: params.email,
    actorRole: user.role === 'visitor' ? 'owner' : user.role,
    action: 'ACCOUNT_VERIFIED',
    targetType: 'user',
    targetId: user.uid,
    details: `Akun terverifikasi untuk wilayah ${cleanCity}. Akses pemasaran properti langsung diaktifkan.`,
  });

  await sendRealtimeNotification({
    recipientId: user.uid,
    senderId: user.uid,
    title: 'Akun Berhasil Terverifikasi',
    message: 'Identitas Anda telah terverifikasi. Anda kini dapat memasarkan properti secara langsung di Blue Real Estate.',
    category: 'verification',
  });
}

export async function requestAgentUpgrade(params: {
  user: UserProfile;
  email: string;
  agencyLicense: string;
  city: string;
}): Promise<void> {
  const path = `users/${params.user.uid}`;
  try {
    await updateDoc(doc(db, 'users', params.user.uid), {
      requestedRole: 'agent',
      agencyLicense: clampString(params.agencyLicense, 64),
      city: clampString(params.city, FIELD_LIMITS.CITY_MAX),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorId: params.user.uid,
      actorName: params.user.displayName,
      actorEmail: params.email,
      actorRole: params.user.role,
      action: 'AGENT_UPGRADE_REQUESTED',
      targetType: 'user',
      targetId: params.user.uid,
      details: `Mengajukan kenaikan peran menjadi Agen Properti (Lisensi: ${clampString(params.agencyLicense, 64) || '-'}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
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
  agentId: string;
  agentName: string;
}): Promise<string> {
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

  try {
    const docRef = await addDoc(collection(db, path), {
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
      agentId: params.agentId || params.user.uid,
      agentName: clampString(params.agentName || params.user.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
      featured: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorId: params.user.uid,
      actorName: params.user.displayName,
      actorEmail: params.email,
      actorRole: params.user.role,
      action: 'PROPERTY_CREATED',
      targetType: 'property',
      targetId: docRef.id,
      details: `Menerbitkan iklan langsung "${cleanTitle}" (${
        params.listingType === 'sale' ? 'Dijual' : 'Disewa'
      } $${Math.round(params.price).toLocaleString('en-US')}) di ${cleanCity}.`,
    });

    await sendRealtimeNotification({
      recipientId: params.user.uid,
      senderId: params.user.uid,
      title: 'Iklan Properti Tayang',
      message: `Properti "${cleanTitle}" kini aktif dan dapat dicari melalui peta interaktif.`,
      category: 'status',
      propertyId: docRef.id,
    });

    if (params.agentId && params.agentId !== params.user.uid) {
      await sendRealtimeNotification({
        recipientId: params.agentId,
        senderId: params.user.uid,
        title: 'Penugasan Properti Baru',
        message: `Anda ditunjuk sebagai agen pendamping untuk "${cleanTitle}" (${cleanCity}).`,
        category: 'status',
        propertyId: docRef.id,
      });
    }

    return docRef.id;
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
      // 1. Check deterministic chat thread first
      const snap = await getDoc(chatRef);
      if (snap.exists()) {
        return { id: snap.id, ...(snap.data() as Omit<ChatThread, 'id'>) };
      }

      // 2. Fallback check for any existing thread between this visitor and property
      const existingByVisitor = await getDocs(
        query(collection(db, 'chats'), where('visitorId', '==', params.visitor.uid), limit(50))
      );
      const matchedDoc = existingByVisitor.docs.find(
        (d) => (d.data() as Omit<ChatThread, 'id'>).propertyId === params.property.id
      );
      if (matchedDoc) {
        return { id: matchedDoc.id, ...(matchedDoc.data() as Omit<ChatThread, 'id'>) };
      }

      // 3. Create once if no previous thread exists
      await setDoc(chatRef, {
        propertyId: params.property.id,
        propertyTitle: clampString(params.property.title, FIELD_LIMITS.TITLE_MAX),
        propertyImage: clampString(params.property.imageUrl, FIELD_LIMITS.IMAGE_URL_MAX),
        visitorId: params.visitor.uid,
        visitorName: clampString(params.visitor.displayName, FIELD_LIMITS.DISPLAY_NAME_MAX),
        agentId: params.property.agentId,
        agentName: clampString(params.property.agentName, FIELD_LIMITS.DISPLAY_NAME_MAX),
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
        ? params.thread.agentId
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
    const [propC, userC, chatC, notifC, auditC] = await Promise.all([
      getCountFromServer(collection(db, 'properties')),
      getCountFromServer(collection(db, 'users')),
      getCountFromServer(collection(db, 'chats')),
      getCountFromServer(collection(db, 'notifications')),
      getCountFromServer(collection(db, 'auditLogs')),
    ]);
    return {
      properties: propC.data().count,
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
