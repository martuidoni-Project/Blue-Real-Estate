# Security Specification — Blue Real Estate

## 1. Data Invariants
1. **Default-Deny Baseline**: Every unspecified path in Firestore is denied (`match /{document=**}`).
2. **Open Direct Property Publishing**: Any authenticated user (`isSignedIn()` with `request.auth.token.email_verified == true`) may create a `properties` document directly with `ownerId == request.auth.uid` and `status in ['active', 'pending']` without needing prior KYC verification or Admin/Agent approval.
3. **Admin & Agent Oversight (Read-Only Monitoring)**: Both `isAdmin()` and `isAgent()` may read and list all `properties`, all `chats`, all `chats/{chatId}/messages`, and all `auditLogs` to monitor ongoing conversations and transaction activities across the platform.
4. **PII Isolation**: Sensitive PII (`email`, `phone`, `idNumber`, `address`) lives strictly in `users/{userId}/private/info`, readable and writable only by the user (`uid == userId`) or an Admin (`isAdmin()`). Agents never receive PII access.
5. **Privilege Escalation Prevention**: Users cannot self-assign `role: 'admin'` or `role: 'agent'`. Users start as `'visitor'` (`unverified`); only `isAdmin()` can promote users to `'agent'` or `'admin'`.
6. **Terminal State Locking**: Once a property reaches `status: 'sold'` or `'rented'`, owners/agents cannot alter its fields unless overridden by `isAdmin()`.
7. **Master Gate Chat Isolation**: Messages in `chats/{chatId}/messages/{messageId}` validate parent `chats/{chatId}` membership (`visitorId`, `agentId`, `ownerId`, `isAgent()` for read oversight, or `isAdmin()`).
8. **Immutable Audit Trail**: `auditLogs` can only be appended with `actorId == request.auth.uid` and `createdAt == request.time`; updates are unconditionally denied (`allow update: if false`), and only `isAdmin()` may hard-delete logs.
9. **Admin Hard Delete Cascade**: Only `isAdmin()` may delete properties, chats, chat messages, audit logs, and cross-user notifications to prevent orphan storage bloat.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Admin Registration**: `POST /users/{uid}` with `{ role: "admin", verificationStatus: "verified" }` by non-admin user -> DENIED.
2. **Self-Agent Escalation**: `PATCH /users/{uid}` with `{ role: "agent" }` by visitor/owner -> DENIED.
3. **Unauthenticated Property Creation**: `POST /properties/{id}` without Firebase Auth -> DENIED.
4. **Owner Spoofing**: `POST /properties/{id}` by signed-in user with `ownerId: "victim_uid"` -> DENIED.
5. **Shadow Ghost Field Injection**: `POST /properties/{id}` adding extra field `isPromotedBySystem: true` -> DENIED (`hasOnly` check).
6. **Client Timestamp Forgery**: `POST /auditLogs/{id}` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> DENIED.
7. **Audit Log Tampering**: `PATCH /auditLogs/{id}` attempting to modify `details` -> DENIED (`allow update: if false`).
8. **PII Scraping**: `GET /users/victim_uid/private/info` by another user or non-admin agent -> DENIED.
9. **Unauthorized Chat Message Injection**: `POST /chats/{chatId}/messages/{msgId}` by an uninvolved third-party user -> DENIED by Master Gate `get()`.
10. **Non-Admin Hard Delete**: `DELETE /properties/{id}`, `DELETE /chats/{id}`, or `DELETE /auditLogs/{id}` by a visitor, owner, or agent -> DENIED.
11. **Terminal Listing Mutation**: `PATCH /properties/{id}` by owner after status is `'sold'` -> DENIED.
12. **Blanket Unscoped List Scrape**: `LIST /notifications` without `recipientId == request.auth.uid` filter by non-admin -> DENIED.
