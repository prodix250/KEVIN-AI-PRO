# Izi AI — Firestore Security Specification (Phase 0: Payload-First TDD)

## 1. Data Invariants
1. **Authenticated Ownership**: Every read and write requires `request.auth != null` and `request.auth.uid == userId`. Unauthenticated requests are unconditionally denied by the default-deny safety net (`match /{document=**} { allow read, write: if false; }`).
2. **Account Registration Source of Truth**: An Email or Phone account is only considered registered in the database when BOTH `/users/{userId}` (`UserProfile`) and `/users/{userId}/private/info` (`UserPrivateInfo`) exist.
3. **Atomic Split-Collection Creation**: Creating a user profile (`/users/{userId}`) and creating their private PII record (`/users/{userId}/private/info`) must occur atomically in the same batch (`existsAfter(...)` enforced in both directions).
4. **Strict PII Isolation**: Emails, phone numbers, and login identifiers are stored exclusively inside `/users/{userId}/private/info`, strictly readable only by `request.auth.uid == userId`. Collection `list` queries are disabled (`allow list: if false`).
5. **Immutable Fields & Temporal Integrity**: `uid`, `userId`, `chatId`, `messageId`, `sender`, `method`, `identifier`, and `createdAt` cannot be modified after creation; `createdAt` and `updatedAt` must equal `request.time`.
6. **Provider Verification Integrity**: Claiming `method == 'google'` requires `request.auth.token.email_verified == true`.
7. **Cloud Chat & Message Isolation**: Every `/chats/{chatId}` and `/chats/{chatId}/messages/{messageId}` record MUST carry `userId == request.auth.uid`. Collection `list` rules explicitly enforce `resource.data.userId == request.auth.uid` (no client trust), and message creation/updates verify parent chat ownership via `getAfter` / `get`.
8. **User Settings Isolation & Schema Bounds**: `/userSettings/{userId}` allows `get`, `create`, and `update` strictly when `request.auth.uid == userId`, with `allow list: if false` and bounded arrays/strings on all preference fields.
9. **AI Memory Isolation & Immutability**: `/users/{userId}/memories/{memoryId}` allows `get`, `list`, `create`, `update`, and `delete` strictly when `request.auth.uid == userId` (`resource == null || existing().userId == request.auth.uid` on `get`; `data.userId == request.auth.uid` on `list` and writes), with `memoryId`, `userId`, and `createdAt` immutable, bounded `content` (<= 600 chars), and strict `category` enum validation.
10. **Library, Chunks & Cloud Integrations Isolation**: `/users/{userId}/library/{itemId}`, `/users/{userId}/libraryChunks/{chunkId}`, and `/users/{userId}/integrations/{integrationId}` (`googleDrive` / `googlePhotos` only) allow `get` strictly when `isOwner(userId)` and `(resource == null || existing().userId == request.auth.uid)` so existence checks on not-yet-created documents under the caller's own `/users/{uid}` subtree succeed cleanly while still verifying `userId` on existing documents and strictly filtering `list` queries via `existing().userId == request.auth.uid`.
11. **15-Day Chat Trash Isolation & Atomic Archival**: `/users/{userId}/chatTrash/{trashId}` and `/users/{userId}/chatTrash/{trashId}/messages/{messageId}` allow `get`, `list`, `create`, and `delete` strictly when `isOwner(userId)` and `userId == request.auth.uid`, forbid `update` (`allow update: if false;`), validate bounded fields and `expiresAtMs >= deletedAtMs`, and enforce atomic parent-child integrity on archived messages via `existsAfter` / `getAfter` and `get`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Profile Read (`GET /users/user123`)**: `auth: null` -> Denied.
2. **Cross-User PII Snooping (`GET /users/victimUid/private/info`)**: `auth.uid: "attackerUid"` -> Denied.
3. **Collection Enumeration (`LIST /users` or `LIST /userSettings`)**: `auth.uid: "attackerUid"` -> Denied (`allow list: if false`).
4. **Identity Spoofing on Create (`CREATE /users/victimUid` or `CREATE /chats/chat1` with `userId: victimUid`)**: `auth.uid: "attackerUid"` -> Denied.
5. **Shadow / Ghost Privilege Field (`CREATE /users/attackerUid` or `CREATE /userSettings/attackerUid`)**: Includes extra field `{ ..., isAdmin: true, role: "superadmin" }` -> Denied by `keys().hasOnly(...)`.
6. **Missing PII Atomic Batch (`CREATE /users/user123` alone without `/private/info`)**: Fails `existsAfter(/users/user123/private/info)` -> Denied.
7. **Orphaned Chat Message (`CREATE /chats/victimChat/messages/msg1` where parent chat belongs to victim or does not exist)**: Fails `getAfter(/chats/chatId).data.userId == request.auth.uid` -> Denied.
8. **Unfiltered Chat List Scraping (`LIST /chats` without `where('userId', '==', auth.uid)`)**: `resource.data.userId == request.auth.uid` rejects cross-user / unfiltered list queries -> Denied.
9. **Client Timestamp Forgery (`CREATE /chats/chat1` or `CREATE /userSettings/user123`)**: `createdAt: new Date("2020-01-01")` instead of `request.time` -> Denied.
10. **Immortal Field Mutation (`UPDATE /chats/chat1/messages/msg1`)**: Attempts to change `sender`, `userId`, `chatId`, or `createdAt` -> Denied.
11. **Value Poisoning / Oversized Payload (`UPDATE /userSettings/user123` or `CREATE /chats/chat1/messages/msg1`)**: Sets `customInstructions` > 4,000 chars, `displayName` > 100 chars, or `favoriteTeams.size() > 100` -> Denied.
12. **Path Poisoning (`GET /chats/bad.id$123`)**: Non-alphanumeric path ID failing `isValidId` regex `^[a-zA-Z0-9_-]+$` -> Denied.
