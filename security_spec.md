# Security Specification — Blue Real Estate

## 1. Data Invariants
1. **Default-Deny Baseline**: Every unspecified path in Firestore is denied (`match /{document=**}`).
2. **Three-Role Model Only**: Valid roles are strictly `'visitor'`, `'owner'` (Pemilik Properti), and `'admin'` (Administrator).
3. **Automatic Visitor-to-Owner Promotion & Direct Publishing**: Any authenticated user (`isSignedIn()` with `request.auth.token.email_verified == true`) may create a `properties` document directly with `ownerId == request.auth.uid` and `status in ['active', 'pending']`. When a `'visitor'` publishes a property, they automatically upgrade to `'owner'` (`Pemilik Properti`) without Admin approval.
4. **Direct Visitor-Owner Real-Time Chat**: Visitors can initiate and participate in real-time chat threads with property owners (`chats` and `chats/{chatId}/messages`) without Admin approval.
5. **PII Isolation**: Sensitive PII (`email`, `phone`, `idNumber`, `address`) lives strictly in `users/{userId}/private/info`, readable and writable only by the user (`uid == userId`) or an Admin (`isAdmin()`).
6. **Admin Privilege Protection**: Users cannot self-assign `role: 'admin'`. Users start as `'visitor'` and may only self-upgrade to `'owner'` upon listing a property; only `isAdmin()` can assign `'admin'`.
7. **Terminal State Locking**: Once a property reaches `status: 'sold'` or `'rented'`, owners cannot alter its fields unless overridden by `isAdmin()`.
8. **Master Gate Chat Isolation**: Messages in `chats/{chatId}/messages/{messageId}` validate parent `chats/{chatId}` membership (`visitorId`, `ownerId`, or `isAdmin()`).
9. **Immutable Audit Trail**: `auditLogs` can only be appended with `actorId == request.auth.uid` and `createdAt == request.time`; updates are unconditionally denied (`allow update: if false`), and only `isAdmin()` may hard-delete logs.
10. **Admin & Tenant Owner Hard Delete Cascade**: `isAdmin()` may hard-delete any property, tenant listing/booking, chat, chat message, audit log, or notification. Tenant listing owners (`ownerId == request.auth.uid`) may also permanently hard-delete their own `tenantListings` along with associated `tenantBookings` (`ownerId == request.auth.uid`) and Tenant-scoped `chats`/messages (`ownerId == request.auth.uid && exists(/tenantListings/propertyId)`) to keep Firebase storage lean.
11. **Tenant Room Rental & Auto-Expiry Invariant**: Owners may publish `tenantListings` with a valid `icNumber` (2..40 chars), `address` (5..240 chars), and `0 <= occupiedRooms <= totalRooms` (`1..500`). Any signed-in user may create `tenantBookings` for `7`, `14`, or `30` days (`expiresAt > request.time`), referencing an active `tenantListing` via `exists()`/`get()`. Bookings auto-vacate once `expiresAt <= request.time` and can only transition to `'expired'` or `'cancelled'` by the renter, property owner, or Admin.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Admin Registration**: `POST /users/{uid}` with `{ role: "admin" }` by non-admin user -> DENIED.
2. **Self-Admin Escalation**: `PATCH /users/{uid}` with `{ role: "admin" }` by visitor/owner -> DENIED.
3. **Invalid Role Injection**: `PATCH /users/{uid}` with `{ role: "agent" }` -> DENIED (`isValidRole` only allows `visitor`, `owner`, `admin`).
4. **Unauthenticated Property / Tenant Creation**: `POST /properties/{id}` or `POST /tenantListings/{id}` without Firebase Auth -> DENIED.
5. **Owner Spoofing**: `POST /properties/{id}` or `POST /tenantListings/{id}` by signed-in user with `ownerId: "victim_uid"` -> DENIED.
6. **Shadow Ghost Field Injection**: `POST /properties/{id}` or `POST /tenantListings/{id}` adding extra field `isPromotedBySystem: true` -> DENIED (`hasOnly` check).
7. **Client Timestamp Forgery**: `POST /auditLogs/{id}` or `POST /tenantBookings/{id}` with forged `createdAt`/`startedAt` -> DENIED.
8. **Invalid Tenant Duration / Backdated Expiry**: `POST /tenantBookings/{id}` with `durationDays: 99` or `expiresAt <= request.time` -> DENIED.
9. **PII Scraping**: `GET /users/victim_uid/private/info` by another user -> DENIED.
10. **Unauthorized Chat Message Injection**: `POST /chats/{chatId}/messages/{msgId}` by an uninvolved third-party user -> DENIED by Master Gate `get()`.
11. **Unauthorized Hard Delete**: `DELETE /properties/{id}`, `DELETE /chats/{id}` (for regular properties), `DELETE /auditLogs/{id}`, or `DELETE /tenantListings/{otherOwnersTenantId}` by a non-owner/non-admin -> DENIED.
12. **Blanket Unscoped List Scrape**: `LIST /notifications` without `recipientId == request.auth.uid` filter by non-admin -> DENIED.
