/**
 * Phase 0: Dirty Dozen Security Test Specification for Izi AI Firestore Rules.
 * Covers /users/{userId}, /users/{userId}/private/{docId}, /userSettings/{userId},
 * /chats/{chatId}, and /chats/{chatId}/messages/{messageId}.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; token?: { email?: string; email_verified?: boolean } } | null;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated profile or chat read',
    operation: 'get',
    path: '/users/user123',
    auth: null,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user PII or settings snooping',
    operation: 'get',
    path: '/userSettings/victimUid',
    auth: { uid: 'attackerUid', token: { email_verified: true } },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Collection enumeration / scraping attempt on userSettings',
    operation: 'list',
    path: '/userSettings',
    auth: { uid: 'attackerUid', token: { email_verified: true } },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity spoofing on chat create',
    operation: 'create',
    path: '/chats/chat_spoof_1',
    auth: { uid: 'attackerUid', token: { email_verified: false } },
    payload: {
      chatId: 'chat_spoof_1',
      userId: 'victimUid',
      title: 'Spoofed chat',
      timestamp: 1732888000000,
      isNewsChannel: false,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow privilege escalation field on userSettings',
    operation: 'create',
    path: '/userSettings/attackerUid',
    auth: { uid: 'attackerUid', token: { email_verified: false } },
    payload: {
      userId: 'attackerUid',
      displayName: 'Attacker',
      customInstructions: '',
      newsCustomInstructions: '',
      theme: 'light',
      selectedModel: 'Kevin pro',
      autoSend: true,
      autoCall: true,
      autoPlayYouTube: true,
      whatsappAutoReply: false,
      whatsappAutoReplyPausedUntil: 0,
      whatsappReplyStyle: '',
      favoriteMatches: [],
      favoriteTeams: [],
      isAdmin: true,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Non-atomic profile creation without /private/info',
    operation: 'create',
    path: '/users/user123',
    auth: { uid: 'user123', token: { email_verified: false } },
    payload: {
      uid: 'user123',
      displayName: 'Test User',
      method: 'email',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned chat message without owned parent /chats/{chatId}',
    operation: 'create',
    path: '/chats/nonExistentOrVictimChat/messages/msg1',
    auth: { uid: 'attackerUid', token: { email_verified: false } },
    payload: {
      messageId: 'msg1',
      chatId: 'nonExistentOrVictimChat',
      userId: 'attackerUid',
      sender: 'user',
      text: 'Injected message',
      timestamp: '12:00',
      orderIndex: 0,
      status: 'read',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unverified account claiming google login method',
    operation: 'create',
    path: '/users/user123',
    auth: { uid: 'user123', token: { email: 'fake@gmail.com', email_verified: false } },
    payload: {
      uid: 'user123',
      displayName: 'Fake Google',
      method: 'google',
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client-forged backdated createdAt timestamp on chat',
    operation: 'create',
    path: '/chats/chat_backdated',
    auth: { uid: 'user123', token: { email_verified: false } },
    payload: {
      chatId: 'chat_backdated',
      userId: 'user123',
      title: 'Backdated',
      timestamp: 1732888000000,
      isNewsChannel: false,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immortal field mutation on message update (sender/userId)',
    operation: 'update',
    path: '/chats/chat1/messages/msg1',
    auth: { uid: 'user123', token: { email_verified: false } },
    payload: {
      sender: 'kevin',
      userId: 'victimUid',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value poisoning oversized customInstructions (>4000 chars)',
    operation: 'update',
    path: '/userSettings/user123',
    auth: { uid: 'user123', token: { email_verified: true } },
    payload: {
      customInstructions: 'A'.repeat(5000),
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Path variable poisoning with invalid characters',
    operation: 'get',
    path: '/chats/bad.id$123',
    auth: { uid: 'user123', token: { email_verified: true } },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];
