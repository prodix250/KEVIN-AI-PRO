const kevin2Url = '/src/assets/kevin_2.jpg';
const popSoundUrl = '/src/assets/pop_sound.wav';
const newsWhistleUrl = '/src/assets/kevin_news_whistle.mp3';
import { auth } from './firebaseClient';
import {
  buildShortTermConversationWindow,
  fetchUserMemoriesFromCloud,
  formatMemoriesForSystemPrompt,
  getCachedUserMemories,
  isAiMemoryEnabled,
  scheduleSilentMemoryExtraction,
  type UserMemoryItem,
} from './memoryService';

export interface AttachmentItem {
  data?: string;
  base64?: string;
  blob?: Blob;
  mimeType: string;
  name?: string;
  size?: string;
  textContent?: string;
}

export interface AgentPermissions {
  autoSend: boolean;
  autoCall: boolean;
  autoPlayYouTube: boolean;
  whatsappAutoReply: boolean;
  whatsappAutoReplyPausedUntil?: number;
  whatsappReplyStyle: string;
}

export interface AdvancedAiSettings {
  fastAnswers: boolean;
  personalizedSuggestions: boolean;
  webSearchEnabled: boolean;
  voiceAudioOutput: boolean;
  referenceRecordHistory: boolean;
}

export interface NativeAgentStatus {
  isAndroid: boolean;
  hasSmsPermission?: boolean;
  hasCallPermission?: boolean;
  hasContactsPermission?: boolean;
  hasMicPermission?: boolean;
  hasAccessibility?: boolean;
  hasNotificationAccess?: boolean;
  isDefaultAssistant?: boolean;
  autoSendEnabled?: boolean;
  whatsappAutoReplyEnabled?: boolean;
  whatsappAutoReplyPausedUntil?: number;
  whatsappAutoReplyPaused?: boolean;
  whatsappAutoReplyCurrentlyActive?: boolean;
  wakeWordEnabled?: boolean;
  wakeWordActive?: boolean;
  wakeWordEngine?: string;
  wakeWordDiag?: string;
  hasOverlayPermission?: boolean;
  hasNotificationPermission?: boolean;
  speechRecognizerAvailable?: boolean;
  hasMusicPermission?: boolean;
  larkPlayerInstalled?: boolean;
  audiomackInstalled?: boolean;
}

export interface DeviceSong {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  uri: string;
  path: string;
}

export function getDeviceSongs(query = ''): DeviceSong[] {
  if (typeof window === 'undefined') return [];
  const bridge = (window as any).KevinAgentBridge;
  if (bridge?.lookupDeviceMusicJson) {
    try {
      const raw = bridge.lookupDeviceMusicJson(query || '');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as DeviceSong[];
    } catch {
      return [];
    }
  }
  return [];
}

export function playSongInLarkPlayer(songIdOrQuery: string, title?: string, artist?: string): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = (window as any).KevinAgentBridge;
  if (bridge?.playInLarkPlayer) {
    try {
      return Boolean(bridge.playInLarkPlayer(songIdOrQuery || '', title || '', artist || ''));
    } catch {
      return false;
    }
  }
  return false;
}

export interface LarkPlaylistItem {
  name: string;
  updatedAt?: number;
  songs: DeviceSong[];
}

export function normalizeRequestedSongsList(rawSongs: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const pushClean = (raw: string) => {
    const cleaned = raw
      .replace(/^\s*(?:\d+[\.\)]\s*|[-*•]+\s*)/, '')
      .replace(/^["'“”`]+|["'“”`]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned || cleaned.length < 1) return;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  };

  if (Array.isArray(rawSongs)) {
    for (const item of rawSongs) {
      if (typeof item === 'string') {
        pushClean(item);
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, any>;
        const title = String(obj.title || obj.song_title || obj.name || '').trim();
        const artist = String(obj.artist || '').trim();
        if (title) {
          pushClean(artist && !title.toLowerCase().includes(artist.toLowerCase()) ? `${title} ${artist}` : title);
        }
      }
    }
  } else if (typeof rawSongs === 'string' && rawSongs.trim()) {
    for (const part of rawSongs.split(/[\n,;]+/)) {
      pushClean(part);
    }
  }
  return out;
}

function findStrictMatchingDeviceSong(
  bridge: any,
  songQuery: string,
  usedIds: Set<string>
): DeviceSong | null {
  const cleanQuery = String(songQuery || '').trim();
  if (!cleanQuery || !bridge?.lookupDeviceMusicJson) return null;

  const norm = (v: string) =>
    v
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const stopWords = new Set(['by', 'ya', 'za', 'na', 'the', 'and', 'indirimbo', 'song', 'music', 'track']);
  const normQuery = norm(cleanQuery);
  const tokens = normQuery
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  try {
    const raw = bridge.lookupDeviceMusicJson(cleanQuery);
    const parsed = JSON.parse(raw || '[]');
    if (!Array.isArray(parsed) || parsed.length === 0) return null;

    let best: DeviceSong | null = null;
    let bestScore = -1;

    for (const cand of parsed as DeviceSong[]) {
      if (!cand) continue;
      const cid = String(cand.id || cand.title || '').trim();
      if (cid && usedIds.has(cid)) continue;

      const normTitle = norm(String(cand.title || ''));
      const normArtist = norm(String(cand.artist || ''));
      if (!normTitle) continue;

      const titleWords = new Set(normTitle.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean));
      const artistWords = new Set(normArtist.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean));

      let score = 0;
      let matchedTokens = 0;
      let exactWordMatches = 0;

      for (const tok of tokens) {
        if (titleWords.has(tok)) {
          score += 9;
          matchedTokens++;
          exactWordMatches++;
        } else if (tok.length >= 3 && normTitle.includes(tok)) {
          score += 5;
          matchedTokens++;
        } else if (artistWords.has(tok)) {
          score += 6;
          matchedTokens++;
          exactWordMatches++;
        } else if (tok.length >= 4 && normArtist.includes(tok)) {
          score += 4;
          matchedTokens++;
        }
      }

      const exactTitle = normQuery.length > 0 && normTitle === normQuery;
      const containsPhrase = normQuery.length >= 3 && normTitle.includes(normQuery);
      const containsArtistTitlePhrase =
        normQuery.length >= 4 &&
        (`${normTitle} ${normArtist}`.includes(normQuery) || `${normArtist} ${normTitle}`.includes(normQuery));

      if (exactTitle) score += 40;
      else if (containsPhrase) score += 18;
      else if (containsArtistTitlePhrase) score += 14;
      if (tokens.length >= 2 && matchedTokens === tokens.length) score += 12;

      let passes = false;
      if (exactTitle || containsPhrase || containsArtistTitlePhrase) {
        passes = true;
      } else if (tokens.length === 1) {
        const single = tokens[0];
        passes = exactWordMatches > 0 || normTitle.startsWith(single) || (single.length >= 4 && (normTitle.includes(single) || normArtist.includes(single)));
      } else if (tokens.length >= 2) {
        const minNeeded = Math.max(2, Math.ceil(tokens.length * 0.6));
        passes = matchedTokens >= minNeeded;
      }

      if (passes && score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (best) {
      const pickedId = String(best.id || best.title || '').trim();
      if (pickedId) usedIds.add(pickedId);
    }
    return best;
  } catch {
    return null;
  }
}

export function executeLarkPlayerCommand(payload: Record<string, any>): Record<string, any> {
  if (typeof window === 'undefined') return { ok: false };
  const bridge = (window as any).KevinAgentBridge;
  const cleanPayload = { ...(payload || {}) };
  if (cleanPayload.songs !== undefined) {
    const normalizedSongs = normalizeRequestedSongsList(cleanPayload.songs);
    if (normalizedSongs.length > 0) {
      cleanPayload.songs = normalizedSongs;
    } else {
      delete cleanPayload.songs;
    }
  }
  if (bridge?.executeLarkPlayerAction) {
    try {
      const raw = bridge.executeLarkPlayerAction(JSON.stringify(cleanPayload));
      const parsed = JSON.parse(raw || '{}');
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.playlists)) {
          try {
            window.localStorage.setItem('kevin_lark_playlists', JSON.stringify(parsed.playlists));
          } catch {}
        }
        return parsed;
      }
    } catch {}
  }
  const action = String(cleanPayload?.action || 'play').toLowerCase();
  if ((action === 'play' || action === 'play_song' || action === 'open') && bridge?.playInLarkPlayer) {
    const ok = bridge.playInLarkPlayer(
      String(cleanPayload?.query || cleanPayload?.songTitle || cleanPayload?.song_title || ''),
      String(cleanPayload?.songTitle || cleanPayload?.song_title || ''),
      String(cleanPayload?.artist || '')
    );
    return { ok: Boolean(ok), action };
  }
  return { ok: false, action };
}

export function getLarkPlaylists(): LarkPlaylistItem[] {
  if (typeof window === 'undefined') return [];
  const bridge = (window as any).KevinAgentBridge;
  if (bridge?.getLarkPlaylistsJson) {
    try {
      const parsed = JSON.parse(bridge.getLarkPlaylistsJson() || '[]');
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  try {
    const raw = window.localStorage.getItem('kevin_lark_playlists');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getLarkNowPlaying(): Record<string, any> | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).KevinAgentBridge;
  if (bridge?.getLarkNowPlayingJson) {
    try {
      return JSON.parse(bridge.getLarkNowPlayingJson() || '{}');
    } catch {}
  }
  return null;
}

export function executeAudiomackCommand(payload: Record<string, any>): Record<string, any> {
  if (typeof window === 'undefined') return { ok: false };
  const bridge = (window as any).KevinAgentBridge;
  if (bridge?.executeAudiomackAction) {
    try {
      const raw = bridge.executeAudiomackAction(JSON.stringify(payload || {}));
      const parsed = JSON.parse(raw || '{}');
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.playlists)) {
          try {
            window.localStorage.setItem('kevin_audiomack_playlists', JSON.stringify(parsed.playlists));
          } catch {}
        }
        return parsed;
      }
    } catch {}
  }
  const q = String(payload?.query || payload?.songTitle || payload?.song_title || payload?.artist || '').trim();
  const action = String(payload?.action || (q ? 'play' : 'open')).toLowerCase();
  if (bridge?.openAudiomack) {
    try {
      const ok = bridge.openAudiomack(q, action);
      return { ok: Boolean(ok), action };
    } catch {}
  }
  const webUrl = q ? `https://audiomack.com/search?q=${encodeURIComponent(q)}` : 'https://audiomack.com';
  return { ok: true, action, webFallbackUrl: webUrl };
}

export function getAudiomackNowPlaying(): Record<string, any> | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as any).KevinAgentBridge;
  if (bridge?.getAudiomackNowPlayingJson) {
    try {
      return JSON.parse(bridge.getAudiomackNowPlayingJson() || '{}');
    } catch {}
  }
  return null;
}

export interface AgentOutboxItem {
  id: string;
  channel: 'sms' | 'whatsapp' | 'whatsapp-autoreply' | 'call';
  recipient: string;
  incoming?: string;
  message: string;
  timestamp: string;
  status: 'sent' | 'queued';
}

export interface SavedContact {
  id: string;
  name: string;
  phone: string;
}

export const CHAT_HISTORY_STORAGE_KEY = 'kevin_ai_chat_history';
export const AGENT_PERMISSIONS_STORAGE_KEY = 'kevin_ai_agent_permissions';
export const AGENT_OUTBOX_STORAGE_KEY = 'kevin_ai_agent_outbox';
export const CONTACTS_STORAGE_KEY = 'kevin_ai_contacts';

const DEFAULT_AGENT_PERMISSIONS: AgentPermissions = {
  autoSend: true,
  autoCall: true,
  autoPlayYouTube: true,
  whatsappAutoReply: false,
  whatsappAutoReplyPausedUntil: 0,
  whatsappReplyStyle: '',
};

export const ADVANCED_AI_SETTINGS_STORAGE_KEY = 'izi_ai_advanced_settings_v1';

export const DEFAULT_ADVANCED_AI_SETTINGS: AdvancedAiSettings = {
  fastAnswers: false,
  personalizedSuggestions: true,
  webSearchEnabled: true,
  voiceAudioOutput: false,
  referenceRecordHistory: true,
};

export function getAdvancedAiSettings(): AdvancedAiSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_ADVANCED_AI_SETTINGS };
  try {
    const raw = window.localStorage.getItem(ADVANCED_AI_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ADVANCED_AI_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AdvancedAiSettings>;
    return {
      fastAnswers: parsed.fastAnswers === true,
      personalizedSuggestions: parsed.personalizedSuggestions !== false,
      webSearchEnabled: parsed.webSearchEnabled !== false,
      voiceAudioOutput: parsed.voiceAudioOutput === true,
      referenceRecordHistory: parsed.referenceRecordHistory !== false,
    };
  } catch {
    return { ...DEFAULT_ADVANCED_AI_SETTINGS };
  }
}

export function saveAdvancedAiSettings(next: Partial<AdvancedAiSettings>): AdvancedAiSettings {
  const current = getAdvancedAiSettings();
  const normalized: AdvancedAiSettings = {
    fastAnswers: next.fastAnswers !== undefined ? next.fastAnswers === true : current.fastAnswers,
    personalizedSuggestions:
      next.personalizedSuggestions !== undefined ? next.personalizedSuggestions !== false : current.personalizedSuggestions,
    webSearchEnabled:
      next.webSearchEnabled !== undefined ? next.webSearchEnabled !== false : current.webSearchEnabled,
    voiceAudioOutput:
      next.voiceAudioOutput !== undefined ? next.voiceAudioOutput === true : current.voiceAudioOutput,
    referenceRecordHistory:
      next.referenceRecordHistory !== undefined ? next.referenceRecordHistory !== false : current.referenceRecordHistory,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ADVANCED_AI_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function getWhatsAppAutoReplyState(perms: AgentPermissions): {
  enabled: boolean;
  paused: boolean;
  active: boolean;
  pausedUntil: number;
  remainingMs: number;
} {
  const enabled = Boolean(perms.whatsappAutoReply);
  const rawUntil = Number(perms.whatsappAutoReplyPausedUntil || 0);
  const now = Date.now();
  const paused = enabled && rawUntil > now;
  return {
    enabled,
    paused,
    active: enabled && !paused,
    pausedUntil: paused ? rawUntil : 0,
    remainingMs: paused ? Math.max(0, rawUntil - now) : 0,
  };
}

export function formatRemainingPauseDuration(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  if (totalMinutes < 60) {
    return totalMinutes === 1 ? 'umunota 1' : `iminota ${totalMinutes}`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const hourStr = hours === 1 ? 'isaha 1' : `amasaha ${hours}`;
  if (mins === 0) return hourStr;
  return `${hourStr} n'iminota ${mins}`;
}

export function getAgentPermissions(): AgentPermissions {
  if (typeof window === 'undefined') return DEFAULT_AGENT_PERMISSIONS;
  try {
    const raw = window.localStorage.getItem(AGENT_PERMISSIONS_STORAGE_KEY);
    if (!raw) return DEFAULT_AGENT_PERMISSIONS;
    const parsed = { ...DEFAULT_AGENT_PERMISSIONS, ...JSON.parse(raw) } as AgentPermissions;
    if (!parsed.whatsappAutoReply || !parsed.whatsappAutoReplyPausedUntil || parsed.whatsappAutoReplyPausedUntil <= Date.now()) {
      parsed.whatsappAutoReplyPausedUntil = 0;
    }
    return parsed;
  } catch {
    return DEFAULT_AGENT_PERMISSIONS;
  }
}

export function saveAgentPermissions(perms: AgentPermissions): void {
  if (typeof window === 'undefined') return;
  try {
    const normalizedPausedUntil = perms.whatsappAutoReply
      && perms.whatsappAutoReplyPausedUntil
      && perms.whatsappAutoReplyPausedUntil > Date.now()
      ? perms.whatsappAutoReplyPausedUntil
      : 0;
    const normalizedPerms: AgentPermissions = {
      ...perms,
      whatsappAutoReplyPausedUntil: normalizedPausedUntil,
    };
    window.localStorage.setItem(AGENT_PERMISSIONS_STORAGE_KEY, JSON.stringify(normalizedPerms));
    const userName = window.localStorage.getItem('kevin_user_name')
      || window.localStorage.getItem('kevin_ai_user_name')
      || 'Kevin';
    const resolvedBackend = resolveApiEndpoint('');
    const backendBaseUrl = resolvedBackend || window.location.origin;
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.setAgentConfig) {
      bridge.setAgentConfig(
        Boolean(normalizedPerms.autoSend),
        Boolean(normalizedPerms.whatsappAutoReply),
        normalizedPerms.whatsappReplyStyle || '',
        userName,
        backendBaseUrl
      );
    }
    if (bridge?.setWhatsAppAutoReplyPause) {
      bridge.setWhatsAppAutoReplyPause(Number(normalizedPausedUntil));
    }
    if (bridge?.setAgentApiKeys) {
      bridge.setAgentApiKeys(JSON.stringify(getGeminiApiKeysArray()));
    }
    window.dispatchEvent(new CustomEvent('kevinAgentPermissionsUpdated', { detail: normalizedPerms }));
  } catch (error) {
    console.error('Unable to save Kevin AI agent permissions.', error);
  }
}

export function getNativeAgentStatus(): NativeAgentStatus {
  if (typeof window === 'undefined') return { isAndroid: false };
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.getStatusJson) {
      return JSON.parse(bridge.getStatusJson()) as NativeAgentStatus;
    }
  } catch {
    // Not on Android
  }
  return { isAndroid: false };
}

export function getAgentOutbox(): AgentOutboxItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AGENT_OUTBOX_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AgentOutboxItem[]) : [];
  } catch {
    return [];
  }
}

export function appendAgentOutbox(item: Omit<AgentOutboxItem, 'id' | 'timestamp'>): AgentOutboxItem {
  const entry: AgentOutboxItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      const prev = getAgentOutbox();
      const updated = [entry, ...prev].slice(0, 50);
      window.localStorage.setItem(AGENT_OUTBOX_STORAGE_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent('kevinAgentOutboxUpdated', { detail: updated }));
    } catch {
      // Ignore storage failures
    }
  }
  return entry;
}

export function clearAgentOutbox(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AGENT_OUTBOX_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent('kevinAgentOutboxUpdated', { detail: [] }));
  } catch {
    // Ignore storage failures
  }
}

export function sanitizePhoneNumber(raw: string): string {
  return String(raw || '').trim().replace(/[^\d+*#]/g, '');
}

export function formatWhatsAppPhoneNumber(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('+')) {
    return trimmed.replace(/[^\d]/g, '');
  }

  let digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (digits.startsWith('250')) {
    return digits;
  }

  // Rwandan local format with leading 0 (e.g. 078..., 079..., 072..., 073...) - 10 digits
  if (digits.startsWith('0') && digits.length === 10) {
    return `250${digits.slice(1)}`;
  }

  // Rwandan local format without leading 0 (e.g. 78..., 79..., 72..., 73...) - 9 digits
  if (digits.length === 9 && digits.startsWith('7')) {
    return `250${digits}`;
  }

  // Any 10-digit number starting with 0 in Rwanda
  if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 11) {
    return `250${digits.replace(/^0+/, '')}`;
  }

  // Standard 9-digit Rwandan number
  if (digits.length === 9) {
    return `250${digits}`;
  }

  return digits;
}

export function isValidWhatsAppTargetNumber(raw: string): boolean {
  const digits = formatWhatsAppPhoneNumber(raw).replace(/[^\d]/g, '');
  if (digits.length < 9 || digits.length > 15) return false;
  if (/^(\d)\1{6,}$/.test(digits)) return false;
  if (digits.startsWith('250')) {
    return /^2507[2389]\d{7}$/.test(digits);
  }
  return true;
}

export interface GroundingSource {
  title: string;
  url: string;
  domain?: string;
}

export function extractMarkdownUrls(text: string): GroundingSource[] {
  const sources: GroundingSource[] = [];
  const seen = new Set<string>();
  const linkRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let match;
  while ((match = linkRegex.exec(text)) !== null) {
    const title = match[1].trim();
    const url = match[2].trim();
    if (url && !seen.has(url) && !url.includes('image.pollinations.ai') && !url.includes('localhost')) {
      seen.add(url);
      sources.push({ title, url });
    }
  }
  return sources;
}

export function isLikelyPhoneNumber(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /[a-zA-Z]/.test(trimmed)) return false;
  const digits = sanitizePhoneNumber(trimmed).replace(/[^\d]/g, '');
  return digits.length >= 3;
}

function normalizePhoneKey(phone: string): string {
  const clean = phone.replace(/[^\d]/g, '');
  if (clean.length >= 9) return clean.slice(-9);
  return clean;
}

export function getSavedContacts(): SavedContact[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CONTACTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((c: any) => ({
        id: String(c.id || c.phone || Math.random()),
        name: String(c.name || '').trim(),
        phone: sanitizePhoneNumber(c.phone || ''),
      })).filter((c: SavedContact) => c.name && c.phone);
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveContact(name: string, phone: string): SavedContact[] {
  const cleanName = name.trim();
  const cleanPhone = sanitizePhoneNumber(phone);
  const contacts = getSavedContacts();
  const existingIndex = contacts.findIndex((c) => normalizePhoneKey(c.phone) === normalizePhoneKey(cleanPhone));
  const newContact: SavedContact = {
    id: existingIndex >= 0 ? contacts[existingIndex].id : `contact-${Date.now()}`,
    name: cleanName,
    phone: cleanPhone,
  };
  if (existingIndex >= 0) {
    contacts[existingIndex] = newContact;
  } else {
    contacts.unshift(newContact);
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(contacts));
    window.dispatchEvent(new CustomEvent('kevinContactsUpdated', { detail: contacts }));
  }
  return contacts;
}

export function deleteSavedContact(id: string): SavedContact[] {
  if (typeof window === 'undefined') return getSavedContacts();
  const contacts = getSavedContacts().filter((c) => c.id !== id);
  window.localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(contacts));
  window.dispatchEvent(new CustomEvent('kevinContactsUpdated', { detail: contacts }));
  return contacts;
}

export function mergeContactsBatch(incoming: Array<{ name: string; phone: string }>): { added: number; contacts: SavedContact[] } {
  const current = getSavedContacts();
  const phoneMap = new Map<string, SavedContact>();
  for (const c of current) {
    phoneMap.set(normalizePhoneKey(c.phone), c);
  }
  let addedCount = 0;
  for (const item of incoming) {
    const cleanPhone = sanitizePhoneNumber(item.phone);
    const cleanName = item.name.trim();
    if (!cleanPhone || !cleanName || !isLikelyPhoneNumber(cleanPhone)) continue;
    const key = normalizePhoneKey(cleanPhone);
    if (!phoneMap.has(key)) {
      const newC: SavedContact = {
        id: `contact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        phone: cleanPhone,
      };
      phoneMap.set(key, newC);
      current.push(newC);
      addedCount++;
    }
  }
  if (addedCount > 0 && typeof window !== 'undefined') {
    window.localStorage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(current));
    window.dispatchEvent(new CustomEvent('kevinContactsUpdated', { detail: current }));
  }
  return { added: addedCount, contacts: current };
}

export function importContactsFromVcfText(vcfText: string): { added: number; contacts: SavedContact[] } {
  const lines = vcfText.split(/\r?\n/);
  let fullName = '';
  const phones: string[] = [];
  const extracted: Array<{ name: string; phone: string }> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('BEGIN:VCARD')) {
      fullName = '';
      phones.length = 0;
    } else if (trimmed.startsWith('FN:') || trimmed.startsWith('FN;')) {
      fullName = trimmed.split(':').slice(1).join(':').trim();
    } else if (trimmed.startsWith('N:') && !fullName) {
      const parts = trimmed.split(':').slice(1).join(':').split(';');
      const nameParts = [parts[1], parts[0]].filter(Boolean);
      if (nameParts.length > 0) fullName = nameParts.join(' ').trim();
    } else if (trimmed.startsWith('TEL') || trimmed.includes('TEL')) {
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx !== -1) {
        const num = sanitizePhoneNumber(trimmed.substring(colonIdx + 1));
        if (isLikelyPhoneNumber(num)) phones.push(num);
      }
    } else if (trimmed.startsWith('END:VCARD')) {
      if (fullName && phones.length > 0) {
        extracted.push({ name: fullName, phone: phones[0] });
      }
    }
  }

  if (fullName && phones.length > 0) {
    extracted.push({ name: fullName, phone: phones[0] });
  }

  return mergeContactsBatch(extracted);
}

export async function importContactsFromDevice(): Promise<{
  added: number;
  source: 'android' | 'web-picker' | 'needs_permission' | 'unsupported';
  contacts: SavedContact[];
}> {
  if (typeof window === 'undefined') {
    return { added: 0, source: 'unsupported', contacts: [] };
  }
  const bridge = (window as any).KevinAgentBridge;
  if (bridge?.lookupContactsJson) {
    const status = getNativeAgentStatus();
    if (!status.hasContactsPermission) {
      bridge.requestAgentPermissions?.();
      return { added: 0, source: 'needs_permission', contacts: getSavedContacts() };
    }
    try {
      const list = JSON.parse(bridge.lookupContactsJson('')) as Array<{ name: string; phone: string }>;
      const res = mergeContactsBatch(Array.isArray(list) ? list : []);
      return { ...res, source: 'android' };
    } catch {
      return { added: 0, source: 'android', contacts: getSavedContacts() };
    }
  }

  const navContacts = (navigator as any).contacts;
  if (navContacts?.select) {
    const picked = await navContacts.select(['name', 'tel'], { multiple: true }) as Array<{
      name?: string[];
      tel?: string[];
    }>;
    const entries: Array<{ name: string; phone: string }> = [];
    for (const person of picked || []) {
      const name = person.name?.[0]?.trim() || '';
      const tel = person.tel?.[0]?.trim() || '';
      if (name && tel) entries.push({ name, phone: tel });
    }
    const res = mergeContactsBatch(entries);
    return { ...res, source: 'web-picker' };
  }

  return { added: 0, source: 'unsupported', contacts: getSavedContacts() };
}

function normalizeContactSearchText(val: string): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function resolveContactMatches(query: string): SavedContact[] {
  const cleanQuery = normalizeContactSearchText(query);
  if (!cleanQuery) return [];
  const tokens = cleanQuery.split(/\s+/).filter(Boolean);

  const combined: SavedContact[] = [...getSavedContacts()];
  if (typeof window !== 'undefined') {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.lookupContactsJson) {
      try {
        const nativeMatches = JSON.parse(bridge.lookupContactsJson(query)) as Array<{ name: string; phone: string }>;
        for (const item of nativeMatches || []) {
          if (item?.name && item?.phone) {
            combined.push({
              id: `native-${normalizePhoneKey(item.phone)}`,
              name: item.name,
              phone: sanitizePhoneNumber(item.phone),
            });
          }
        }
      } catch {
        // Ignore bridge errors
      }
    }
  }

  const deduped = new Map<string, SavedContact>();
  for (const c of combined) {
    const lowerName = normalizeContactSearchText(c.name);
    const digitsOnly = c.phone.replace(/[^\d]/g, '');
    const matchesAll = tokens.every((t) => {
      const tDigits = t.replace(/[^\d]/g, '');
      return lowerName.includes(t) || c.phone.includes(t) || (tDigits.length >= 2 && digitsOnly.includes(tDigits));
    });
    if (!matchesAll) continue;
    const key = `${lowerName}|${normalizePhoneKey(c.phone)}`;
    if (!deduped.has(key)) deduped.set(key, c);
  }

  const allMatches = Array.from(deduped.values());
  const exactMatches = allMatches.filter((c) => normalizeContactSearchText(c.name) === cleanQuery);
  if (exactMatches.length === 1) return exactMatches;
  return allMatches.slice(0, 12);
}

export function readNativeCompressedImage(
  uriOrPath: string,
  options?: { name?: string; maxDim?: number; quality?: number }
): AttachmentItem | null {
  if (typeof window === 'undefined' || !uriOrPath) return null;
  const bridge = (window as any).KevinAgentBridge;
  if (!bridge?.readAndCompressImage) return null;
  try {
    const rawJson = bridge.readAndCompressImage(
      uriOrPath,
      options?.maxDim ?? 1280,
      options?.quality ?? 82
    );
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as { base64?: string; sizeKb?: number };
    if (!parsed?.base64 || !cleanBase64(parsed.base64)) return null;
    return {
      base64: parsed.base64,
      mimeType: 'image/jpeg',
      name: options?.name || `image_${Date.now()}.jpg`,
      size: `${Math.max(1, parsed.sizeKb || 1)} KB`,
    };
  } catch {
    return null;
  }
}

export async function compressImageToAttachment(
  file: Blob,
  options?: { name?: string; mimeType?: string; maxDim?: number; quality?: number }
): Promise<AttachmentItem> {
  const maxDim = options?.maxDim ?? 1024;
  const quality = options?.quality ?? 0.78;
  const fileName = options?.name || (file instanceof File ? file.name : '') || `image_${Date.now()}.jpg`;
  const origType = options?.mimeType || file.type || 'image/jpeg';

  const readAsDataUrlSafe = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string'
          ? resolve(reader.result)
          : reject(new Error('The selected image could not be read.'));
      reader.onerror = () => reject(reader.error || new Error('The selected image could not be read.'));
      reader.readAsDataURL(blob);
    });

  let dataUrl = '';
  let finalMime = origType;
  const needsHeavyResize =
    file.size > 350 * 1024 || origType === 'image/heic' || origType === 'image/heif';

  // Fast low-memory downsampled decode (avoids 100MB-400MB full RGBA allocation in WebView)
  if (needsHeavyResize && typeof document !== 'undefined' && typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file, {
        resizeWidth: Math.min(maxDim, 1024),
        resizeQuality: 'medium',
      });
      const srcW = bitmap.width || 0;
      const srcH = bitmap.height || 0;
      if (srcW > 0 && srcH > 0) {
        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(bitmap, 0, 0, targetW, targetH);
          dataUrl = canvas.toDataURL('image/jpeg', quality);
          finalMime = 'image/jpeg';
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    } catch {
      // Fallback below
    } finally {
      try {
        bitmap?.close();
      } catch {
        // ignore
      }
    }
  }

  if (!dataUrl && typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Image decode failed'));
        image.src = objectUrl;
      });

      const srcW = img.naturalWidth || img.width || 0;
      const srcH = img.naturalHeight || img.height || 0;
      if (srcW > 0 && srcH > 0) {
        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        // Re-encode if image is larger than maxDim or file is > 350KB to avoid WebView OOM / quota crash
        if (scale < 1 || needsHeavyResize) {
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);
            dataUrl = canvas.toDataURL('image/jpeg', quality);
            finalMime = 'image/jpeg';
            canvas.width = 0;
            canvas.height = 0;
          }
        }
      }
    } catch {
      // Fallback below if canvas decode fails
    } finally {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  }

  if (!dataUrl) {
    if (file.size > 4_000_000) {
      throw new Error('Ifoto ni nini cyane ku buryo itabashije guhindurwa.');
    }
    dataUrl = await readAsDataUrlSafe(file);
  }

  if (!cleanBase64(dataUrl)) {
    throw new Error('The selected image could not be encoded.');
  }

  const approxBytes = Math.round((cleanBase64(dataUrl).length * 3) / 4);
  return {
    base64: dataUrl,
    mimeType: finalMime,
    name: fileName,
    size: `${Math.max(1, Math.round(approxBytes / 1024))} KB`,
  };
}

export function loadChatHistory<T>(fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = window.localStorage.getItem(CHAT_HISTORY_STORAGE_KEY);
    return saved ? JSON.parse(saved) as T : fallback;
  } catch (error) {
    console.error('Unable to load Kevin AI chat history.', error);
    return fallback;
  }
}

function stripHeavyMediaFromSessions(history: unknown, stripAllImages: boolean): unknown {
  if (!Array.isArray(history)) return history;
  return history.map((session, sIdx) => {
    if (!session || typeof session !== 'object') return session;
    const msgs = Array.isArray((session as any).messages) ? (session as any).messages : [];
    const prunedMsgs = msgs.map((msg: any, mIdx: number) => {
      if (!msg || typeof msg !== 'object') return msg;
      const hasLargeDataImage =
        (typeof msg.image === 'string' && msg.image.startsWith('data:') && msg.image.length > 4096) ||
        (Array.isArray(msg.images) && msg.images.some((im: any) => typeof im === 'string' && im.startsWith('data:') && im.length > 4096));
      const isRecent = sIdx === 0 && mIdx >= Math.max(0, msgs.length - 4);
      if (hasLargeDataImage && (stripAllImages || !isRecent)) {
        const { image: _dropped, images: _droppedList, ...rest } = msg;
        return rest;
      }
      return msg;
    });
    return { ...(session as any), messages: prunedMsgs };
  });
}

export function saveChatHistory(history: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = JSON.stringify(history);
    if (raw.length <= 2_000_000) {
      window.localStorage.setItem(CHAT_HISTORY_STORAGE_KEY, raw);
      return;
    }
    const recentOnly = JSON.stringify(stripHeavyMediaFromSessions(history, false));
    if (recentOnly.length <= 2_400_000) {
      window.localStorage.setItem(CHAT_HISTORY_STORAGE_KEY, recentOnly);
      return;
    }
    const textOnly = JSON.stringify(stripHeavyMediaFromSessions(history, true));
    window.localStorage.setItem(CHAT_HISTORY_STORAGE_KEY, textOnly);
  } catch {
    try {
      window.localStorage.removeItem('kevin_ai_chats');
      const textOnly = JSON.stringify(stripHeavyMediaFromSessions(history, true));
      window.localStorage.setItem(CHAT_HISTORY_STORAGE_KEY, textOnly);
    } catch (innerErr) {
      console.error('Unable to save Kevin AI chat history.', innerErr);
    }
  }
}

export interface DeviceAction {
  name: string;
  args: Record<string, any>;
  label: string;
  url?: string;
  intentUrl?: string;
  fallbackUrl?: string;
  embedUrl?: string;
  videoId?: string;
  videoTitle?: string;
  channel?: string;
  phoneNumber?: string;
  messageText?: string;
  contactName?: string;
  contactMatches?: SavedContact[];
  songTitle?: string;
  artist?: string;
  playlistName?: string;
  songs?: DeviceSong[];
  larkResult?: Record<string, any>;
  audiomackResult?: Record<string, any>;
  status?: 'executed' | 'needs_permission' | 'dialed_needs_permission' | 'choose_contact' | 'contact_not_found' | 'pending';
}

export function playWhatsAppSound(type: 'pop' | 'send' | 'receive' = 'pop') {
  if (typeof window === 'undefined') return;

  // 1. If running on Android APK with KevinAgentBridge, trigger native MediaPlayer sound
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.playPopSound) {
      bridge.playPopSound();
      return;
    }
    if (bridge?.playBeep) {
      bridge.playBeep();
      return;
    }
  } catch {
    // ignore
  }

  // 2. Play the exact Mixkit pop audio file in browser / webview
  try {
    const audio = new Audio(popSoundUrl);
    audio.volume = 0.9;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        try {
          const fallback = new Audio('/assets/aistudio/mixkit-long-pop-2358_551c9e9a.wav');
          fallback.volume = 0.9;
          void fallback.play().catch(() => {});
        } catch {}
      });
    }
  } catch {
    // fail silently if audio autoplay policy blocks
  }
}

export function playNewsNotificationSound() {
  if (typeof window === 'undefined') return;

  // 1. If running on Android APK with KevinAgentBridge, trigger native whistle MediaPlayer sound
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.playNewsNotificationSound) {
      bridge.playNewsNotificationSound();
      return;
    }
  } catch {
    // ignore
  }

  // 2. Play the custom Samsung whistle audio file in browser / webview
  try {
    const audio = new Audio(newsWhistleUrl);
    audio.volume = 0.95;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => {
        try {
          const fallback = new Audio('/assets/aistudio/samsung_whistle_cce9e4f7.mp3');
          fallback.volume = 0.95;
          void fallback.play().catch(() => {});
        } catch {}
      });
    }
  } catch {
    // fail silently if audio autoplay policy blocks
  }
}

export function runDeviceAction(action: DeviceAction, forceExecute = false): boolean {
  const bridge = (window as any).KevinAgentBridge;
  const perms = getAgentPermissions();

  if (action.name === 'open_camera') {
    window.dispatchEvent(new CustomEvent("open-device-camera"));
    return true;
  }

  if (action.name === 'open_lark_player') {
    const hasEqArgs = Boolean(
      action.args?.eq_enabled !== undefined || action.args?.eqEnabled !== undefined
      || action.args?.eq_preset || action.args?.eqPreset
      || action.args?.bass_boost !== undefined || action.args?.bassBoost !== undefined
      || action.args?.virtualizer !== undefined
      || action.args?.reverb
      || action.args?.loudness !== undefined || action.args?.preamp !== undefined
      || action.args?.eq_bands || action.args?.eqBands
    );
    const larkAction = String(
      action.args?.action
      || (hasEqArgs ? 'equalizer' : (action.playlistName ? 'create_playlist' : 'play'))
    ).trim().toLowerCase();
    const songTarget = String(action.args?.song_uri || action.args?.song_id || action.args?.query || action.songTitle || '').trim();
    const title = String(action.songTitle || action.args?.song_title || action.args?.query || '').trim();
    const artist = String(action.artist || action.args?.artist || '').trim();
    const playlistName = String(action.playlistName || action.args?.playlist_name || '').trim();

    const normalizedSongs = normalizeRequestedSongsList(action.args?.songs);
    if (bridge?.executeLarkPlayerAction) {
      const larkRes = executeLarkPlayerCommand({
        action: larkAction,
        query: String(action.args?.query || songTarget || '').trim(),
        songTitle: title,
        artist,
        playlistName,
        songs: normalizedSongs.length > 0 ? normalizedSongs : undefined,
        tab: action.args?.tab,
        volumePercent: action.args?.volume_percent,
        seekSeconds: action.args?.seek_seconds,
        eqEnabled: action.args?.eq_enabled ?? action.args?.eqEnabled,
        eqPreset: action.args?.eq_preset ?? action.args?.eqPreset,
        bassBoost: action.args?.bass_boost ?? action.args?.bassBoost,
        virtualizer: action.args?.virtualizer ?? action.args?.surround,
        reverb: action.args?.reverb,
        loudness: action.args?.loudness ?? action.args?.preamp,
        eqBands: action.args?.eq_bands ?? action.args?.eqBands,
      });
      action.larkResult = larkRes;
      if (Array.isArray(larkRes.songs)) {
        action.songs = larkRes.songs;
      }
      if (larkRes.playlistName && !action.playlistName) {
        action.playlistName = String(larkRes.playlistName);
      }
      action.status = 'executed';
      return true;
    }

    if (bridge?.playInLarkPlayer) {
      bridge.playInLarkPlayer(songTarget, title, artist);
      action.status = 'executed';
      return true;
    }
    // Fallback if not on Android bridge
    action.status = 'executed';
    return true;
  }

  if (action.name === 'query_device_music') {
    if (bridge?.lookupDeviceMusicJson) {
      try {
        const raw = bridge.lookupDeviceMusicJson(action.args?.query || '');
        const list = JSON.parse(raw);
        if (Array.isArray(list)) action.songs = list;
      } catch {}
    }
    action.status = 'executed';
    return true;
  }

  if (action.name === 'open_audiomack') {
    const hasEqArgs = Boolean(
      action.args?.eq_enabled !== undefined || action.args?.eqEnabled !== undefined
      || action.args?.eq_preset || action.args?.eqPreset
      || action.args?.bass_boost !== undefined || action.args?.bassBoost !== undefined
      || action.args?.virtualizer !== undefined
      || action.args?.reverb
      || action.args?.loudness !== undefined || action.args?.preamp !== undefined
      || action.args?.eq_bands || action.args?.eqBands
    );
    const amAction = String(
      action.args?.action
      || (hasEqArgs ? 'equalizer' : (action.playlistName ? 'create_playlist' : (action.args?.query || action.songTitle || action.artist ? 'play' : 'open')))
    ).trim().toLowerCase();
    const title = String(action.songTitle || action.args?.song_title || '').trim();
    const artist = String(action.artist || action.args?.artist || '').trim();
    const q = String(action.args?.query || [title, artist].filter(Boolean).join(' ') || '').trim();
    const playlistName = String(action.playlistName || action.args?.playlist_name || '').trim();

    if (bridge?.executeAudiomackAction) {
      const amRes = executeAudiomackCommand({
        action: amAction,
        query: q,
        songTitle: title,
        artist,
        playlistName,
        tab: action.args?.tab,
        volumePercent: action.args?.volume_percent,
        seekSeconds: action.args?.seek_seconds,
        eqEnabled: action.args?.eq_enabled ?? action.args?.eqEnabled,
        eqPreset: action.args?.eq_preset ?? action.args?.eqPreset,
        bassBoost: action.args?.bass_boost ?? action.args?.bassBoost,
        virtualizer: action.args?.virtualizer ?? action.args?.surround,
        reverb: action.args?.reverb,
        loudness: action.args?.loudness ?? action.args?.preamp,
        eqBands: action.args?.eq_bands ?? action.args?.eqBands,
      });
      action.audiomackResult = amRes;
      if (amRes.playlistName && !action.playlistName) {
        action.playlistName = String(amRes.playlistName);
      }
      if (!amRes.audiomackInstalled && amRes.webFallbackUrl && !bridge?.openAudiomack) {
        const link = document.createElement('a');
        link.href = String(amRes.webFallbackUrl);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
      action.status = 'executed';
      return true;
    }

    const fallbackUrl = action.url || action.fallbackUrl || (q ? `https://audiomack.com/search?q=${encodeURIComponent(q)}` : 'https://audiomack.com');
    const link = document.createElement('a');
    link.href = fallbackUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    action.status = 'executed';
    return true;
  }

  if (action.name === 'open_youtube') {
    const videoId = action.videoId || action.args?.videoId;
    const query = action.args?.query || '';
    const shouldAutoPlay = perms.autoPlayYouTube !== false || forceExecute;
    if (action.embedUrl && shouldAutoPlay) {
      return true;
    }
    if (bridge?.playYouTube && shouldAutoPlay) {
      bridge.playYouTube(videoId || '', query);
      return true;
    }
    const target = shouldAutoPlay
      ? (action.url || action.fallbackUrl)
      : (action.fallbackUrl || action.url);
    if (target) {
      const link = document.createElement('a');
      link.href = target;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return true;
    }
    return false;
  }

  if (action.name === 'send_sms') {
    if (!perms.autoSend && !forceExecute) {
      action.status = 'needs_permission';
      return false;
    }
    const phone = sanitizePhoneNumber(action.phoneNumber || action.args?.phone_number || '');
    const msg = action.messageText || action.args?.message || '';
    if (!isLikelyPhoneNumber(phone)) return false;
    if (bridge?.sendSms) {
      const sent = bridge.sendSms(phone, msg);
      if (!sent) {
        bridge.requestAgentPermissions?.();
        action.status = 'needs_permission';
        return false;
      }
    }
    action.status = 'executed';
    appendAgentOutbox({
      channel: 'sms',
      recipient: action.contactName ? `${action.contactName} (${phone})` : phone,
      message: msg,
      status: 'sent',
    });
    return true;
  }

  if (action.name === 'open_whatsapp') {
    if (!perms.autoSend && !forceExecute) {
      action.status = 'needs_permission';
      return false;
    }
    const rawPhone = action.phoneNumber || action.args?.phone_number || '';
    const phone = formatWhatsAppPhoneNumber(rawPhone);
    const msg = action.messageText || action.args?.message || '';
    if (!isValidWhatsAppTargetNumber(phone)) {
      action.status = 'contact_not_found';
      return false;
    }

    if (bridge?.verifyWhatsAppRecipientJson) {
      try {
        const verifyRaw = bridge.verifyWhatsAppRecipientJson(phone);
        const verified = JSON.parse(verifyRaw || '{}') as { whatsappInstalled?: boolean };
        if (verified && verified.whatsappInstalled === false) {
          action.status = 'needs_permission';
          return false;
        }
      } catch {
        // continue to bridge.sendWhatsApp
      }
    }

    if (bridge?.sendWhatsApp) {
      const sent = Boolean(bridge.sendWhatsApp(phone, msg));
      if (!sent) {
        action.status = 'contact_not_found';
        return false;
      }
      playWhatsAppSound('send');
    } else {
      playWhatsAppSound('send');
      const waAppUrl = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(msg)}`;
      const link = document.createElement('a');
      link.href = waAppUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    action.status = 'executed';
    appendAgentOutbox({
      channel: 'whatsapp',
      recipient: action.contactName ? `${action.contactName} (+${phone})` : `+${phone}`,
      message: msg,
      status: 'sent',
    });
    return true;
  }

  if (action.name === 'make_call') {
    if (!perms.autoCall && !forceExecute) {
      action.status = 'needs_permission';
      return false;
    }
    const phone = sanitizePhoneNumber(action.phoneNumber || action.args?.phone_number || '');
    if (!isLikelyPhoneNumber(phone)) return false;
    if (bridge?.placeCall) {
      const result = bridge.placeCall(phone);
      if (result === 'invalid_number') return false;
      action.status = result === 'dialed_needs_permission' ? 'dialed_needs_permission' : 'executed';
    } else {
      const telUrl = `tel:${phone}`;
      const link = document.createElement('a');
      link.href = telUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      action.status = 'executed';
    }
    appendAgentOutbox({
      channel: 'call',
      recipient: action.contactName ? `${action.contactName} (${phone})` : phone,
      message: 'Outgoing Phone Call',
      status: 'sent',
    });
    return true;
  }

  if (action.name === 'configure_whatsapp_autoreply') {
    const pauseMinutes = Number(action.args?.pause_minutes || 0);
    const hasPause = Number.isFinite(pauseMinutes) && pauseMinutes > 0;
    const enabled = hasPause ? true : action.args?.enabled !== false;
    const pausedUntil = hasPause ? Date.now() + Math.round(pauseMinutes * 60_000) : 0;
    const replyStyle = typeof action.args?.reply_style === 'string' && action.args.reply_style.trim()
      ? action.args.reply_style.trim()
      : perms.whatsappReplyStyle;
    saveAgentPermissions({
      ...perms,
      whatsappAutoReply: enabled,
      whatsappAutoReplyPausedUntil: pausedUntil,
      whatsappReplyStyle: replyStyle,
    });
    if (enabled && !hasPause && bridge?.scanAndReplyWhatsAppChats) {
      try {
        const scanRaw = bridge.scanAndReplyWhatsAppChats();
        action.args = { ...action.args, scanResult: JSON.parse(scanRaw || '{}') };
      } catch {}
    }
    action.status = 'executed';
    return true;
  }

  if (action.name === 'scan_whatsapp_chats') {
    const replyStyle = typeof action.args?.reply_style === 'string' && action.args.reply_style.trim()
      ? action.args.reply_style.trim()
      : perms.whatsappReplyStyle;
    if (!perms.whatsappAutoReply || perms.whatsappAutoReplyPausedUntil || replyStyle !== perms.whatsappReplyStyle) {
      saveAgentPermissions({
        ...perms,
        whatsappAutoReply: true,
        whatsappAutoReplyPausedUntil: 0,
        whatsappReplyStyle: replyStyle,
      });
    }
    if (bridge?.scanAndReplyWhatsAppChats) {
      try {
        const parsed = JSON.parse(bridge.scanAndReplyWhatsAppChats() || '{}') as {
          activeNotifQueued?: number;
          openedWhatsAppForScan?: boolean;
          hasNotificationAccess?: boolean;
          hasAccessibility?: boolean;
        };
        action.args = { ...action.args, scanResult: parsed };
        if (!parsed.hasNotificationAccess && !parsed.hasAccessibility) {
          action.status = 'needs_permission';
          return false;
        }
        action.status = 'executed';
        return true;
      } catch {}
    }
    action.status = 'needs_permission';
    return false;
  }

  if (action.name === 'open_app') {
    const rawApp = String(action.args?.app_name || action.label || '').replace(/^Fungura\s+/i, '').trim();
    const lowerApp = rawApp.toLowerCase();
    if (lowerApp.includes('lark')) {
      return runDeviceAction({ ...action, name: 'open_lark_player', args: { action: 'open' } }, forceExecute);
    }
    if (lowerApp.includes('audiomack') || lowerApp.includes('audio mack')) {
      return runDeviceAction({ ...action, name: 'open_audiomack', args: { action: 'open' } }, forceExecute);
    }
    if (bridge?.openApp && rawApp) {
      try {
        const parsed = JSON.parse(bridge.openApp(rawApp) || '{}') as { launched?: boolean };
        if (parsed?.launched) {
          action.status = 'executed';
          return true;
        }
      } catch {}
    }
    const appFallback = action.fallbackUrl || action.url;
    if (appFallback) {
      const link = document.createElement('a');
      link.href = appFallback;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      action.status = 'executed';
      return true;
    }
    action.status = 'executed';
    return true;
  }

  const intentUrl = action.intentUrl;
  const fallbackUrl = action.fallbackUrl || action.url;
  if (!intentUrl && !fallbackUrl) return false;

  if (intentUrl && bridge) {
    window.location.assign(intentUrl);
    if (fallbackUrl && fallbackUrl !== intentUrl) {
      window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          window.location.assign(fallbackUrl);
        }
      }, 900);
    }
    return true;
  }

  if (fallbackUrl) {
    const link = document.createElement('a');
    link.href = fallbackUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  }
  return false;
}

export function executeDeviceAction(name: string, args: Record<string, any>): DeviceAction | null {
  const query = String(args.query || "");
  const rawPhoneNumber = String(args.phone_number || "");
  const messageText = String(args.message || "");
  const rawContactName = args.contact_name ? String(args.contact_name) : undefined;
  const appName = String(args.app_name || "").toLowerCase();
  const perms = getAgentPermissions();

  let url: string | undefined;
  let intentUrl: string | undefined;
  let fallbackUrl: string | undefined;
  let embedUrl: string | undefined;
  let videoId: string | undefined;
  let videoTitle: string | undefined;
  let channel: string | undefined;
  let label = name;

  if (name === "make_call" || name === "send_sms" || name === "open_whatsapp") {
    let resolvedPhone = isLikelyPhoneNumber(rawPhoneNumber) ? sanitizePhoneNumber(rawPhoneNumber) : "";
    let resolvedName = rawContactName?.trim() || (!resolvedPhone && rawPhoneNumber.trim() ? rawPhoneNumber.trim() : undefined);

    if (!resolvedPhone && (!resolvedName || /^(unknown|someone|anybody|none)$/i.test(resolvedName))) {
      return null;
    }

    if (!resolvedPhone && resolvedName) {
      const matches = resolveContactMatches(resolvedName);
      if (matches.length === 1) {
        resolvedPhone = sanitizePhoneNumber(matches[0].phone);
        resolvedName = matches[0].name;
      } else if (matches.length > 1) {
        return {
          name,
          args,
          label: name === "make_call"
            ? `Hitamo uwo uhamagara (${resolvedName})`
            : `${name === "send_sms" ? "SMS" : "WhatsApp"} → ${resolvedName}`,
          contactName: resolvedName,
          messageText,
          contactMatches: matches,
          status: 'choose_contact',
        };
      } else {
        let verifiedFromBridge = false;
        if (name === "open_whatsapp" && typeof window !== 'undefined') {
          const bridge = (window as any).KevinAgentBridge;
          if (bridge?.verifyWhatsAppRecipientJson) {
            try {
              const raw = bridge.verifyWhatsAppRecipientJson(resolvedName);
              const info = JSON.parse(raw || '{}') as {
                existsInContacts?: boolean;
                resolvedPhone?: string;
                resolvedName?: string;
              };
              if (info.existsInContacts && info.resolvedPhone && isValidWhatsAppTargetNumber(info.resolvedPhone)) {
                resolvedPhone = sanitizePhoneNumber(info.resolvedPhone);
                resolvedName = info.resolvedName?.trim() || resolvedName;
                verifiedFromBridge = true;
              }
            } catch {}
          }
        }
        if (!verifiedFromBridge) {
          return {
            name,
            args,
            label: name === "make_call"
              ? `Hamagara ${resolvedName}`
              : `${name === "send_sms" ? "SMS" : "WhatsApp"} → ${resolvedName}`,
            contactName: resolvedName,
            messageText,
            status: 'contact_not_found',
          };
        }
      }
    }

    const finalPhone = name === "open_whatsapp"
      ? formatWhatsAppPhoneNumber(resolvedPhone || rawPhoneNumber)
      : (resolvedPhone || rawPhoneNumber);

    if (name === "open_whatsapp" && !isValidWhatsAppTargetNumber(finalPhone)) {
      return {
        name,
        args,
        label: `WhatsApp → ${resolvedName || rawPhoneNumber || 'Numero ntibaho'}`,
        contactName: resolvedName,
        messageText,
        status: 'contact_not_found',
      };
    }

    label = name === "make_call"
      ? `Hamagara ${resolvedName ? `${resolvedName} (${finalPhone})` : finalPhone}`
      : name === "send_sms"
        ? `SMS → ${resolvedName ? `${resolvedName} (${finalPhone})` : finalPhone}`
        : `WhatsApp → ${resolvedName ? `${resolvedName} (+${finalPhone})` : `+${finalPhone}`}`;

    const waAppUri = `whatsapp://send?phone=${finalPhone}&text=${encodeURIComponent(messageText || '')}`;
    const actionObj: DeviceAction = {
      name,
      args: { ...args, phone_number: finalPhone, contact_name: resolvedName },
      label,
      phoneNumber: finalPhone,
      contactName: resolvedName,
      messageText,
      url: name === "open_whatsapp" ? waAppUri : undefined,
      fallbackUrl: name === "open_whatsapp" ? waAppUri : undefined,
      status: 'executed',
    };

    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "open_lark_player") {
    const playlistName = String(args.playlist_name || args.playlistName || "").trim();
    const artist = String(args.artist || "").trim();
    const rawSongTitle = String(args.song_title || args.songTitle || "").trim();
    const q = String(args.query || rawSongTitle || "").trim();
    const normalizedSongs = normalizeRequestedSongsList(args.songs);
    const hasEqArgs = Boolean(
      args.eq_enabled !== undefined || args.eqEnabled !== undefined
      || args.eq_preset || args.eqPreset
      || args.bass_boost !== undefined || args.bassBoost !== undefined
      || args.virtualizer !== undefined || args.surround !== undefined
      || args.reverb
      || args.loudness !== undefined || args.preamp !== undefined
      || args.eq_bands || args.eqBands
    );
    const actionType = String(args.action || (hasEqArgs ? "equalizer" : (playlistName || normalizedSongs.length > 0 ? "create_playlist" : "play"))).toLowerCase();
    const isPlaylistEdit = actionType === 'create_playlist' || actionType === 'add_to_playlist';
    const songTitle = isPlaylistEdit ? rawSongTitle : String(rawSongTitle || q).trim();

    let requestedSongs = normalizedSongs;
    if (isPlaylistEdit && requestedSongs.length === 0 && rawSongTitle) {
      requestedSongs = normalizeRequestedSongsList(rawSongTitle);
    }

    let matchedSongs: DeviceSong[] = [];
    if (typeof window !== 'undefined') {
      const bridge = (window as any).KevinAgentBridge;
      if (bridge?.lookupDeviceMusicJson) {
        if (isPlaylistEdit) {
          if (requestedSongs.length > 0) {
            const usedIds = new Set<string>();
            for (const reqTitle of requestedSongs) {
              const strictHit = findStrictMatchingDeviceSong(bridge, reqTitle, usedIds);
              if (strictHit) matchedSongs.push(strictHit);
            }
          } else {
            const specificFilter = artist || rawSongTitle || (q && q.toLowerCase() !== playlistName.toLowerCase() ? q : '');
            if (specificFilter) {
              try {
                const raw = bridge.lookupDeviceMusicJson(specificFilter);
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) matchedSongs = parsed;
              } catch {}
            }
          }
        } else if (['play', 'play_song', 'search', 'list_songs'].includes(actionType)) {
          try {
            const lookupTerm = actionType === 'list_songs' ? (q || artist || songTitle || '') : (q || artist || songTitle);
            if (lookupTerm || actionType === 'list_songs') {
              const raw = bridge.lookupDeviceMusicJson(lookupTerm);
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) matchedSongs = parsed;
            }
          } catch {}
        }
      }
    }

    const eqDetails: string[] = [];
    const presetStr = String(args.eq_preset || args.eqPreset || '').trim();
    const bassNum = args.bass_boost ?? args.bassBoost;
    const virtNum = args.virtualizer ?? args.surround;
    const loudNum = args.loudness ?? args.preamp;
    const reverbStr = String(args.reverb || '').trim();
    if (args.eq_enabled === false || args.eqEnabled === false) eqDetails.push('OFF');
    if (presetStr) eqDetails.push(presetStr);
    if (typeof bassNum === 'number') eqDetails.push(`Bass ${bassNum}%`);
    if (typeof virtNum === 'number') eqDetails.push(`3D ${virtNum}%`);
    if (reverbStr && reverbStr.toLowerCase() !== 'none') eqDetails.push(reverbStr);
    if (typeof loudNum === 'number') eqDetails.push(`Loudness ${loudNum}%`);
    const eqLabelSuffix = eqDetails.length > 0 ? ` (${eqDetails.join(' • ')})` : ' (EQ)';

    const labelMap: Record<string, string> = {
      open: 'Fungura Lark Player',
      open_app: 'Fungura Lark Player',
      pause: 'Lark Player: Hagarika indirimbo (Pause)',
      resume: 'Lark Player: Komeza indirimbo (Play)',
      toggle: 'Lark Player: Play / Pause',
      stop: 'Lark Player: Hagarika burundu (Stop)',
      next: 'Lark Player: Indirimbo ikurikira (Next)',
      previous: 'Lark Player: Indirimbo ibanza (Previous)',
      prev: 'Lark Player: Indirimbo ibanza (Previous)',
      fast_forward: 'Lark Player: Imbere vuba (Forward)',
      rewind: 'Lark Player: Subiza inyuma (Rewind)',
      seek: 'Lark Player: Simbuka umwanya w\'indirimbo',
      volume_up: 'Lark Player: Ongera ijwi (Volume Up)',
      volume_down: 'Lark Player: Gabanya ijwi (Volume Down)',
      set_volume: `Lark Player: Ijwi kuri ${args.volume_percent ?? 50}%`,
      mute: 'Lark Player: Cecekesha (Mute)',
      unmute: 'Lark Player: Subiza ijwi (Unmute)',
      shuffle: 'Lark Player: Vanga indirimbo (Shuffle)',
      shuffle_all: 'Lark Player: Vanga indirimbo zose (Shuffle All)',
      play_all: 'Lark Player: Curanga indirimbo zose',
      repeat: 'Lark Player: Subiramo (Repeat)',
      loop: 'Lark Player: Subiramo (Loop)',
      favorite: 'Lark Player: Kunda indirimbo (Favorite)',
      equalizer: `Lark Player: Equalizer${eqLabelSuffix}`,
      eq: `Lark Player: Equalizer${eqLabelSuffix}`,
      set_equalizer: `Lark Player: Equalizer${eqLabelSuffix}`,
      toggle_equalizer: `Lark Player: Equalizer${eqLabelSuffix}`,
      bass_boost: `Lark Player: Bass Boost${typeof bassNum === 'number' ? ` (${bassNum}%)` : ''}`,
      sleep_timer: 'Lark Player: Sleep Timer',
      lyrics: 'Lark Player: Reba Lyrics',
      queue: 'Lark Player: Reba Queue (Playing Next)',
      add_to_queue: `Lark Player: Shyira "${songTitle || q}" muri Queue`,
      play_next: `Lark Player: Curanga ikurikira "${songTitle || q}"`,
      now_playing: 'Lark Player: Indirimbo irimo gucurangwa',
      list_playlists: 'Lark Player: Urutonde rwa Playlists',
      list_artists: 'Lark Player: Abahanzi bo muri telefone',
      list_albums: 'Lark Player: Albums zo muri telefone',
      list_folders: 'Lark Player: Folders z\'indirimbo',
      list_songs: `Lark Player: Indirimbo (${matchedSongs.length})`,
      play_playlist: `Lark Player: Curanga playlist "${playlistName || q}"`,
      delete_playlist: `Lark Player: Siba playlist "${playlistName || q}"`,
      add_to_playlist: `Lark Player: Ongera muri playlist "${playlistName || 'Playlist'}"`,
      open_tab: `Lark Player: Fungura igice cya "${args.tab || q || 'Music'}"`,
      share: 'Lark Player: Sangiza indirimbo (Share)',
      ringtone: 'Lark Player: Gira indirimbo Ringtone',
      speed: 'Lark Player: Hindura umuvuduko (Speed)',
      search: `Lark Player: Shakisha "${q || songTitle}"`,
    };

    const playlistSongsCount = matchedSongs.length > 0 ? matchedSongs.length : requestedSongs.length;
    if (actionType === 'create_playlist' || (playlistName && actionType === 'play' && !songTitle)) {
      label = `Lark Player: Kora playlist "${playlistName || songTitle || 'Kevin Mix'}" (${playlistSongsCount > 0 ? `${playlistSongsCount} indirimbo` : 'indirimbo'})`;
    } else if (labelMap[actionType]) {
      label = labelMap[actionType];
    } else {
      label = `Lark Player: Curanga ${songTitle || q || 'indirimbo'}${artist ? ` - ${artist}` : ''}`;
    }

    const cleanArgs: Record<string, any> = {
      ...args,
      action: actionType,
      ...(requestedSongs.length > 0 ? { songs: requestedSongs } : {}),
    };

    const actionObj: DeviceAction = {
      name,
      args: cleanArgs,
      label,
      songTitle,
      artist,
      playlistName,
      songs: matchedSongs,
      status: 'executed',
    };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "query_device_music") {
    const q = String(args.query || "").trim();
    let foundSongs: DeviceSong[] = [];
    if (typeof window !== 'undefined') {
      const bridge = (window as any).KevinAgentBridge;
      if (bridge?.lookupDeviceMusicJson) {
        try {
          const raw = bridge.lookupDeviceMusicJson(q);
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) foundSongs = parsed;
        } catch {}
      }
    }
    const label = q
      ? `Shakisha muri telefone: "${q}" (${foundSongs.length} zibonetse)`
      : `Indirimbo zo muri telefone (${foundSongs.length} zose)`;
    const actionObj: DeviceAction = {
      name,
      args,
      label,
      songs: foundSongs,
      status: 'executed',
    };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "open_audiomack") {
    const q = String(args.query || args.song_title || "").trim();
    const songTitle = String(args.song_title || q).trim();
    const artist = String(args.artist || "").trim();
    const playlistName = String(args.playlist_name || "").trim();
    const hasEqArgs = Boolean(
      args.eq_enabled !== undefined || args.eqEnabled !== undefined
      || args.eq_preset || args.eqPreset
      || args.bass_boost !== undefined || args.bassBoost !== undefined
      || args.virtualizer !== undefined || args.surround !== undefined
      || args.reverb
      || args.loudness !== undefined || args.preamp !== undefined
      || args.eq_bands || args.eqBands
    );
    const actionType = String(args.action || (hasEqArgs ? "equalizer" : (playlistName ? "create_playlist" : (q || songTitle || artist ? "play" : "open")))).toLowerCase();
    const effectiveQuery = q || [songTitle, artist].filter(Boolean).join(" ").trim();
    const searchUrl = effectiveQuery
      ? `https://audiomack.com/search?q=${encodeURIComponent(effectiveQuery)}`
      : "https://audiomack.com";

    const eqDetails: string[] = [];
    const presetStr = String(args.eq_preset || args.eqPreset || '').trim();
    const bassNum = args.bass_boost ?? args.bassBoost;
    const virtNum = args.virtualizer ?? args.surround;
    if (args.eq_enabled === false || args.eqEnabled === false) eqDetails.push('OFF');
    if (presetStr) eqDetails.push(presetStr);
    if (typeof bassNum === 'number') eqDetails.push(`Bass ${bassNum}%`);
    if (typeof virtNum === 'number') eqDetails.push(`3D ${virtNum}%`);
    const eqLabelSuffix = eqDetails.length > 0 ? ` (${eqDetails.join(' • ')})` : ' (EQ)';

    const labelMap: Record<string, string> = {
      open: 'Fungura Audiomack',
      open_app: 'Fungura Audiomack',
      search: `Audiomack: Shakisha "${effectiveQuery || 'umuziki'}"`,
      pause: 'Audiomack: Hagarika indirimbo (Pause)',
      resume: 'Audiomack: Komeza indirimbo (Play)',
      toggle: 'Audiomack: Play / Pause',
      stop: 'Audiomack: Hagarika burundu (Stop)',
      next: 'Audiomack: Indirimbo ikurikira (Next)',
      previous: 'Audiomack: Indirimbo ibanza (Previous)',
      prev: 'Audiomack: Indirimbo ibanza (Previous)',
      fast_forward: 'Audiomack: Imbere vuba (Forward)',
      rewind: 'Audiomack: Subiza inyuma (Rewind)',
      seek: 'Audiomack: Simbuka umwanya w\'indirimbo',
      volume_up: 'Audiomack: Ongera ijwi (Volume Up)',
      volume_down: 'Audiomack: Gabanya ijwi (Volume Down)',
      set_volume: `Audiomack: Ijwi kuri ${args.volume_percent ?? 50}%`,
      mute: 'Audiomack: Cecekesha (Mute)',
      unmute: 'Audiomack: Subiza ijwi (Unmute)',
      shuffle: 'Audiomack: Vanga indirimbo (Shuffle)',
      repeat: 'Audiomack: Subiramo (Repeat)',
      loop: 'Audiomack: Subiramo (Loop)',
      download: `Audiomack: Download "${songTitle || effectiveQuery || 'indirimbo'}"`,
      favorite: `Audiomack: Kunda "${songTitle || effectiveQuery || 'indirimbo'}"`,
      like: `Audiomack: Kunda "${songTitle || effectiveQuery || 'indirimbo'}"`,
      repost: `Audiomack: Repost "${songTitle || effectiveQuery || 'indirimbo'}"`,
      follow: `Audiomack: Follow ${artist || effectiveQuery || 'umuhanzi'}`,
      queue: 'Audiomack: Reba Queue',
      add_to_queue: `Audiomack: Shyira "${songTitle || effectiveQuery}" muri Queue`,
      play_next: `Audiomack: Curanga ikurikira "${songTitle || effectiveQuery}"`,
      equalizer: `Audiomack: Equalizer${eqLabelSuffix}`,
      eq: `Audiomack: Equalizer${eqLabelSuffix}`,
      set_equalizer: `Audiomack: Equalizer${eqLabelSuffix}`,
      toggle_equalizer: `Audiomack: Equalizer${eqLabelSuffix}`,
      bass_boost: `Audiomack: Bass Boost${typeof bassNum === 'number' ? ` (${bassNum}%)` : ''}`,
      sleep_timer: 'Audiomack: Sleep Timer',
      lyrics: 'Audiomack: Reba Lyrics',
      share: 'Audiomack: Sangiza (Share)',
      list_playlists: 'Audiomack: Urutonde rwa Playlists',
      play_playlist: `Audiomack: Curanga playlist "${playlistName || effectiveQuery}"`,
      add_to_playlist: `Audiomack: Ongera muri playlist "${playlistName || 'Playlist'}"`,
      create_playlist: `Audiomack: Kora playlist "${playlistName || 'Kevin Mix'}"`,
      open_tab: `Audiomack: Fungura igice cya "${args.tab || effectiveQuery || 'Home'}"`,
      now_playing: 'Audiomack: Indirimbo irimo gucurangwa',
    };

    label = labelMap[actionType] || `Audiomack: Curanga ${songTitle || effectiveQuery || 'indirimbo'}${artist ? ` - ${artist}` : ''}`;

    const actionObj: DeviceAction = {
      name,
      args: { ...args, action: actionType },
      label,
      url: searchUrl,
      fallbackUrl: searchUrl,
      songTitle,
      artist,
      playlistName,
      status: 'executed',
    };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "open_youtube") {
    const q = query || "trending music";
    const resolvedVideoId = typeof args.videoId === 'string' && args.videoId.trim() ? args.videoId.trim() : undefined;
    const resolvedVideoTitle = typeof args.videoTitle === 'string' && args.videoTitle.trim() ? args.videoTitle.trim() : q;
    const resolvedChannel = typeof args.channel === 'string' && args.channel.trim() ? args.channel.trim() : undefined;
    videoId = resolvedVideoId || (q.length === 11 && /^[a-zA-Z0-9_-]+$/.test(q) ? q : undefined);
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    const watchUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}&autoplay=1` : undefined;
    embedUrl = videoId && perms.autoPlayYouTube !== false
      ? `https://www.youtube.com/embed/${videoId}?autoplay=1&enablejsapi=1&playsinline=1`
      : undefined;
    url = watchUrl || searchUrl;
    fallbackUrl = searchUrl;
    channel = resolvedChannel;
    label = `Curanga: ${resolvedVideoTitle}`;
    const actionObj: DeviceAction = {
      name,
      args,
      label,
      url,
      fallbackUrl,
      embedUrl,
      videoId,
      videoTitle: resolvedVideoTitle,
      channel,
      status: 'executed',
    };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "open_camera") {
    label = "Fungura Kamera";
    const actionObj: DeviceAction = { name, args, label, status: 'executed' };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "open_app" && appName && !appName.includes('google search')) {
    const rawApp = String(args.app_name || 'App').trim();
    label = `Fungura ${rawApp}`;
    const appUrls: Record<string, string> = {
      instagram: 'https://www.instagram.com',
      tiktok: 'https://www.tiktok.com',
      spotify: 'https://open.spotify.com',
      maps: 'https://maps.google.com',
      youtube: 'https://www.youtube.com',
    };
    const matchedUrl = Object.entries(appUrls).find(([key]) => appName.includes(key))?.[1];
    const actionObj: DeviceAction = {
      name,
      args,
      label,
      url: matchedUrl,
      fallbackUrl: matchedUrl,
      status: 'executed',
    };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "configure_whatsapp_autoreply") {
    const pauseMinutes = Number(args.pause_minutes || 0);
    const hasPause = Number.isFinite(pauseMinutes) && pauseMinutes > 0;
    const enabled = hasPause ? true : args.enabled !== false;
    label = hasPause
      ? `Hagarika WhatsApp Auto-Reply (${formatRemainingPauseDuration(pauseMinutes * 60_000)})`
      : enabled
        ? "Fungura WhatsApp Auto-Reply"
        : "Funga WhatsApp Auto-Reply";
    const actionObj: DeviceAction = {
      name,
      args,
      label,
      status: 'executed',
    };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  if (name === "scan_whatsapp_chats") {
    label = "Reba & Subiza WhatsApp zose";
    const actionObj: DeviceAction = {
      name,
      args,
      label,
      status: 'executed',
    };
    runDeviceAction(actionObj, false);
    return actionObj;
  }

  return null;
}

function actionConfirmation(action: DeviceAction): string {
  if (action.name === 'open_lark_player') {
    const act = String(action.args?.action || 'play').toLowerCase();
    const lr = action.larkResult || {};
    const songCount = action.songs?.length || 0;
    if (act === 'create_playlist' || act === 'add_to_playlist') {
      const requested = normalizeRequestedSongsList(action.args?.songs);
      const matchedTitles: string[] = Array.isArray(lr.matchedTitles) && lr.matchedTitles.length > 0
        ? lr.matchedTitles.map((t: any) => String(t).trim()).filter(Boolean)
        : (action.songs || []).map((s) => String(s?.title || '').trim()).filter(Boolean);
      const missingSongs: string[] = Array.isArray(lr.missingSongs)
        ? lr.missingSongs.map((t: any) => String(t).trim()).filter(Boolean)
        : [];
      const pTitle = action.playlistName || (act === 'create_playlist' ? 'Nshya' : 'Playlist');
      const verb = act === 'create_playlist' ? 'yakozwe' : 'yongewemo';

      if (requested.length > 0) {
        if (matchedTitles.length > 0 && missingSongs.length === 0) {
          return `🎵 Playlist **${pTitle}** ${verb} muri **Lark Player** ikubiyemo indirimbo watanze gusa (**${matchedTitles.length}**): ${matchedTitles.join(', ')}! 🎶✨`;
        }
        if (matchedTitles.length > 0 && missingSongs.length > 0) {
          return `🎵 Playlist **${pTitle}** ${verb} muri **Lark Player** n'indirimbo zabonetse (**${matchedTitles.length}**): ${matchedTitles.join(', ')}. Izitabonetse muri telefone yawe: ${missingSongs.join(', ')} (nta zindi zasimbujwe). 🎶`;
        }
        return `🎵 Playlist **${pTitle}** yateguwe muri **Lark Player** ku mazina watanze (${requested.join(', ')}), ariko izo ndirimbo ntizabonetse mu bubiko bw'indirimbo za telefone yawe (nta zindi zidasabwe zashyizwemo).`;
      }
      return `🎵 Playlist **${pTitle}** ${verb} muri **Lark Player**${songCount > 0 ? ` ikubiyemo indirimbo **${songCount}**` : ''}! 🎶✨`;
    }
    if (act === 'play_playlist') {
      return `▶️ Playlist **${action.playlistName || action.args?.query || ''}** irimo gucurangwa muri **Lark Player**! 🎧`;
    }
    if (act === 'delete_playlist') {
      return `🗑️ Playlist **${action.playlistName || action.args?.query || ''}** yasibwe!`;
    }
    if (act === 'list_playlists') {
      const pls: any[] = Array.isArray(lr.playlists) ? lr.playlists : [];
      return pls.length > 0
        ? `📋 Playlists zibonetse muri **Lark Player**: ${pls.map((p: any) => `**${p.name}** (${p.songs?.length || 0})`).join(', ')} 🎶`
        : `📋 Nafunguye igice cya **Playlists** muri **Lark Player**! 🎶`;
    }
    if (act === 'now_playing') {
      const np = lr.nowPlaying || {};
      return np.title
        ? `🎧 Ubu muri **Lark Player** harimo gucuranga: **${np.title}**${np.artist ? ` — ${np.artist}` : ''}!`
        : `🎧 Nta ndirimbo igaragara irimo gucurangwa ubu (cyangwa Notification Access ntirafungurwa).`;
    }
    if (act === 'pause') return `⏸️ Indirimbo muri **Lark Player** yahagaritswe (Paused).`;
    if (act === 'resume' || act === 'toggle') return `▶️ Indirimbo muri **Lark Player** irakomeje gucuranga! 🎶`;
    if (act === 'stop') return `⏹️ **Lark Player** yahagaze.`;
    if (act === 'next') return `⏭️ Nasimbukiye ku ndirimbo ikurikira muri **Lark Player**! 🎵`;
    if (act === 'previous' || act === 'prev') return `⏮️ Nasubiye ku ndirimbo ibanza muri **Lark Player**! 🎵`;
    if (act === 'shuffle' || act === 'shuffle_all') return `🔀 Indirimbo zirimo kuvangwa (Shuffle) muri **Lark Player**! 🎶`;
    if (act === 'repeat' || act === 'loop') return `🔁 Uburyo bwo gusubiramo (Repeat) bwashyizweho muri **Lark Player**!`;
    if (act === 'equalizer' || act === 'eq' || act === 'set_equalizer' || act === 'toggle_equalizer' || act === 'bass_boost') {
      const eq = lr.equalizerState || action.args || {};
      const enabled = eq.eqEnabled ?? eq.eq_enabled ?? true;
      if (enabled === false) {
        return `🎚️ Equalizer ya **Lark Player** na system AudioFX yafunzwe (OFF)!`;
      }
      const preset = String(eq.eqPreset || eq.eq_preset || '').trim();
      const bass = Number(eq.bassBoost ?? eq.bass_boost ?? (act === 'bass_boost' ? 85 : 0));
      const virt = Number(eq.virtualizer ?? eq.surround ?? 0);
      const loud = Number(eq.loudness ?? eq.preamp ?? 0);
      const reverb = String(eq.reverb || '').trim();
      const extras = [
        preset ? `Preset: **${preset}**` : '',
        bass > 0 ? `Bass Boost: **${bass}%**` : '',
        virt > 0 ? `Virtualizer (3D): **${virt}%**` : '',
        reverb && reverb.toLowerCase() !== 'none' ? `Reverb: **${reverb}**` : '',
        loud > 0 ? `Loudness: **${loud}%**` : '',
      ].filter(Boolean);
      return `🎚️ **Lark Player Equalizer** yafunguwe kandi yashyizweho (ON${extras.length > 0 ? ` • ${extras.join(' • ')}` : ''})! 🎧✨`;
    }
    if (act === 'sleep_timer') return `⏲️ Sleep Timer muri **Lark Player** yafunguwe!`;
    if (act === 'lyrics') return `📝 Lyrics z'indirimbo zafunguwe muri **Lark Player**!`;
    if (act === 'favorite') return `❤️ Indirimbo yashyizwe muri Favorites muri **Lark Player**!`;
    if (act === 'volume_up' || act === 'volume_down' || act === 'set_volume' || act === 'mute' || act === 'unmute') {
      const vol = typeof lr.volumePercent === 'number' ? ` (${lr.volumePercent}%)` : '';
      return `🔊 Ijwi ry'umuziki ryahinduwe${vol}!`;
    }
    if (act === 'open' || act === 'open_app') {
      return `🎵 **Lark Player** yafunguwe! 🎧✨`;
    }
    return `🎵 Indirimbo **${action.songTitle || action.args?.query || 'yo muri telefone'}** irimo gucurangwa muri **Lark Player** ako kanya! 🎧✨`;
  }
  if (action.name === 'open_audiomack') {
    const act = String(action.args?.action || 'play').toLowerCase();
    const ar = action.audiomackResult || {};
    const target = action.songTitle || action.args?.query || action.artist || 'indirimbo';
    if (act === 'create_playlist') {
      return `🟠 Playlist **${action.playlistName || 'Nshya'}** yakozwe muri **Audiomack**! 🎶✨`;
    }
    if (act === 'add_to_playlist') {
      return `➕ Indirimbo yongewe muri playlist **${action.playlistName || 'Playlist'}** muri **Audiomack**! 🎶`;
    }
    if (act === 'play_playlist') {
      return `▶️ Playlist **${action.playlistName || action.args?.query || ''}** irimo gucurangwa muri **Audiomack**! 🎧`;
    }
    if (act === 'list_playlists') {
      return `📋 Nafunguye igice cya **Playlists** muri **Audiomack**! 🎶`;
    }
    if (act === 'equalizer' || act === 'eq' || act === 'set_equalizer' || act === 'toggle_equalizer' || act === 'bass_boost') {
      const eq = ar.equalizerState || action.args || {};
      const enabled = eq.eqEnabled ?? eq.eq_enabled ?? true;
      if (enabled === false) {
        return `🎚️ Equalizer ya **Audiomack** / AudioFX yafunzwe (OFF)!`;
      }
      const preset = String(eq.eqPreset || eq.eq_preset || '').trim();
      const bass = Number(eq.bassBoost ?? eq.bass_boost ?? (act === 'bass_boost' ? 85 : 0));
      const virt = Number(eq.virtualizer ?? eq.surround ?? 0);
      const reverb = String(eq.reverb || '').trim();
      const extras = [
        preset ? `Preset: **${preset}**` : '',
        bass > 0 ? `Bass Boost: **${bass}%**` : '',
        virt > 0 ? `Virtualizer (3D): **${virt}%**` : '',
        reverb && reverb.toLowerCase() !== 'none' ? `Reverb: **${reverb}**` : '',
      ].filter(Boolean);
      return `🎚️ **Audiomack Equalizer** yashyizweho (ON${extras.length > 0 ? ` • ${extras.join(' • ')}` : ''})! 🎧✨`;
    }
    if (act === 'download') {
      return `⬇️ **Audiomack** yafunguwe ngo i-downloade **${target}** offline!`;
    }
    if (act === 'favorite' || act === 'like') {
      return `❤️ **${target}** yakunzwe (Liked) muri **Audiomack**!`;
    }
    if (act === 'repost') {
      return `🔁 **${target}** yakorewe Repost muri **Audiomack**!`;
    }
    if (act === 'follow') {
      return `➕ Wakurikiye (Follow) **${action.artist || target}** muri **Audiomack**!`;
    }
    if (act === 'now_playing') {
      const np = ar.nowPlaying || {};
      return np.title
        ? `🎧 Ubu muri **Audiomack** harimo gucuranga: **${np.title}**${np.artist ? ` — ${np.artist}` : ''}!`
        : `🎧 Nta ndirimbo ya **Audiomack** igaragara irimo gucurangwa ubu.`;
    }
    if (act === 'pause') return `⏸️ Indirimbo muri **Audiomack** yahagaritswe (Paused).`;
    if (act === 'resume' || act === 'toggle') return `▶️ Indirimbo muri **Audiomack** irakomeje gucuranga! 🎶`;
    if (act === 'stop') return `⏹️ **Audiomack** yahagaze.`;
    if (act === 'next') return `⏭️ Nasimbukiye ku ndirimbo ikurikira muri **Audiomack**! 🎵`;
    if (act === 'previous' || act === 'prev') return `⏮️ Nasubiye ku ndirimbo ibanza muri **Audiomack**! 🎵`;
    if (act === 'shuffle') return `🔀 Indirimbo zirimo kuvangwa (Shuffle) muri **Audiomack**! 🎶`;
    if (act === 'repeat' || act === 'loop') return `🔁 Repeat yashyizweho muri **Audiomack**!`;
    if (act === 'search') return `🔍 Ndashakisha **${target}** muri **Audiomack**! 🎧`;
    if (act === 'open' || act === 'open_app') return `🟠 **Audiomack** yafunguwe! 🎧✨`;
    return `🟠 **Audiomack** irimo gushakisha no gucuranga **${target}** ako kanya! 🎧✨`;
  }
  if (action.name === 'query_device_music') {
    const count = action.songs?.length || 0;
    return `🎶 Muri telefone yawe habonetse indirimbo **${count}**! Urashaka ko Izi AI igucurangira iyihe muri Lark Player cyangwa igukorera playlist? 🎧✨`;
  }
  if (action.name === 'open_youtube') {
    return `▶ Yamaze gufungura YouTube ngo icurange: **${action.videoTitle || 'Indirimbo'}** 🎶✨`;
  }
  if (action.name === 'make_call') {
    if (action.status === 'executed') {
      return `📞 Hamagara yoherejwe kuri **${action.contactName || action.phoneNumber}**!`;
    }
    if (action.status === 'dialed_needs_permission') {
      return `📞 Dialer ifunguwe kuri **${action.contactName || action.phoneNumber}**.`;
    }
  }
  if (action.name === 'send_sms') {
    if (action.status === 'executed') {
      return `💬 SMS yoherejwe kuri **${action.contactName || action.phoneNumber}**!`;
    }
  }
  if (action.name === 'open_whatsapp') {
    if (action.status === 'contact_not_found') {
      return `⚠️ **${action.contactName || action.phoneNumber || 'Uwo ushaka kwandikira'}** ntabwo abonetse muri Contacts cyangwa nimero ye ya WhatsApp ntiyuzuye. Shyiramo nimero yemewe kugira ngo Izi AI yohereze muri **WhatsApp App**.`;
    }
    if (action.status === 'needs_permission') {
      return `⚠️ Kugira ngo ubutumwa bugende muri **WhatsApp App** kuri **${action.contactName || action.phoneNumber}**, emera **Auto-Send / Accessibility** cyangwa urebe ko WhatsApp App iri muri telefone.`;
    }
    return `💚 Ubutumwa bwoherejwe kuri **${action.contactName || action.phoneNumber}** muri **WhatsApp App**!`;
  }
  if (action.name === 'configure_whatsapp_autoreply') {
    const pauseMinutes = Number(action.args?.pause_minutes || 0);
    if (Number.isFinite(pauseMinutes) && pauseMinutes > 0) {
      const durationStr = formatRemainingPauseDuration(pauseMinutes * 60_000);
      return `⏸️ WhatsApp Auto-Reply yahagaritsweho **${durationStr}**! Nta butumwa izasubiza kugeza icyo gihe kirangiye cyangwa uyisubukuye.`;
    }
    const enabled = action.args?.enabled !== false;
    return enabled
      ? `💬 WhatsApp Auto-Reply yafunguwe! Izi AI irahita isubiza ubutumwa bwinjiye kuri WhatsApp.`
      : `🔕 WhatsApp Auto-Reply yafunzwe burundu kugeza igihe uzayifungurira.`;
  }
  if (action.name === 'scan_whatsapp_chats') {
    const sr = action.args?.scanResult || {};
    if (action.status === 'needs_permission') {
      return `⚠️ Kugira ngo Izi AI irebe chat za WhatsApp zose, emera **WA Notif** cyangwa **Accessibility** muri **Kevin Permission**.`;
    }
    const notifCount = Number(sr.activeNotifQueued || 0);
    if (sr.openedWhatsAppForScan) {
      return `💬 Izi AI ifunguye WhatsApp ngo irebe kandi isubize chat zose zitarasubizwa${notifCount > 0 ? ` (hamwe na notifications ${notifCount})` : ''}! ✨`;
    }
    return `💬 Izi AI irimo gusuzuma no gusubiza ubutumwa bwa WhatsApp budasubije (notifications ${notifCount})!`;
  }
  if (action.name === 'open_camera') {
    return `📷 Kamera irafunguwe!`;
  }
  if (action.name === 'open_app') {
    return `📱 ${action.label || 'Porogaramu irafunguwe'}!`;
  }
  return `✨ Igikorwa cyakozwe neza.`;
}

export interface GeminiKeysPool {
  primary: string;
  backup1: string;
  backup2: string;
  backup3: string;
  backup4: string;
  backup5: string;
  backup6: string;
  backup7: string;
  backup8: string;
  backup9: string;
}

export const KEYS_POOL_STORAGE_KEY = 'kevin_ai_keys_pool';
export const KEYS_ARRAY_STORAGE_KEY = 'kevin_ai_keys';

const LEGACY_API_KEY_STORAGE_KEYS = [
  KEYS_POOL_STORAGE_KEY,
  KEYS_ARRAY_STORAGE_KEY,
  'kevin_ai_key',
  'gemini_api_key',
  'apiKey',
  'kevin_ai_key_backup1',
  'kevin_ai_key_backup2',
  'kevin_ai_key_backup3',
  'kevin_ai_key_backup4',
  'kevin_ai_key_backup5',
  'kevin_ai_key_backup6',
  'kevin_ai_key_backup7',
  'kevin_ai_key_backup8',
  'kevin_ai_key_backup9',
];

function createEmptyGeminiKeysPool(): GeminiKeysPool {
  return {
    primary: '',
    backup1: '',
    backup2: '',
    backup3: '',
    backup4: '',
    backup5: '',
    backup6: '',
    backup7: '',
    backup8: '',
    backup9: '',
  };
}

// Active signed-in user's API keys are kept strictly in memory (persisted in their Firestore account, never localStorage).
let activeAccountKeysPool: GeminiKeysPool = createEmptyGeminiKeysPool();

function safeStorageGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageRemove(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {}
}

function parseStoredKeysList(raw: string | null): string[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map(k => k.trim());
    }
    if (parsed && typeof parsed === 'object') {
      return [
        parsed.primary,
        parsed.backup1,
        parsed.backup2,
        parsed.backup3,
        parsed.backup4,
        parsed.backup5,
        parsed.backup6,
        parsed.backup7,
        parsed.backup8,
        parsed.backup9,
      ].filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map(k => k.trim());
    }
  } catch {
    return raw.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
  }
  return [];
}

export function purgeLegacyLocalStorageApiKeys(): void {
  if (typeof window === 'undefined') return;
  for (const k of LEGACY_API_KEY_STORAGE_KEYS) {
    safeStorageRemove(k);
  }
}

export function consumeLegacyLocalStorageApiKeys(): GeminiKeysPool {
  if (typeof window === 'undefined') return createEmptyGeminiKeysPool();
  let migrated: GeminiKeysPool = createEmptyGeminiKeysPool();
  try {
    const rawPool = safeStorageGet(KEYS_POOL_STORAGE_KEY);
    if (rawPool) {
      const parsed = JSON.parse(rawPool);
      migrated = {
        primary: String(parsed?.primary || '').trim(),
        backup1: String(parsed?.backup1 || '').trim(),
        backup2: String(parsed?.backup2 || '').trim(),
        backup3: String(parsed?.backup3 || '').trim(),
        backup4: String(parsed?.backup4 || '').trim(),
        backup5: String(parsed?.backup5 || '').trim(),
        backup6: String(parsed?.backup6 || '').trim(),
        backup7: String(parsed?.backup7 || '').trim(),
        backup8: String(parsed?.backup8 || '').trim(),
        backup9: String(parsed?.backup9 || '').trim(),
      };
    }
  } catch {}

  const kevinKeysArr = parseStoredKeysList(safeStorageGet(KEYS_ARRAY_STORAGE_KEY));
  const legacyPrimary =
    safeStorageGet('kevin_ai_key')?.trim() ||
    safeStorageGet('gemini_api_key')?.trim() ||
    safeStorageGet('apiKey')?.trim() ||
    '';

  migrated = {
    primary: migrated.primary || legacyPrimary || kevinKeysArr[0] || '',
    backup1: migrated.backup1 || safeStorageGet('kevin_ai_key_backup1')?.trim() || kevinKeysArr[1] || '',
    backup2: migrated.backup2 || safeStorageGet('kevin_ai_key_backup2')?.trim() || kevinKeysArr[2] || '',
    backup3: migrated.backup3 || safeStorageGet('kevin_ai_key_backup3')?.trim() || kevinKeysArr[3] || '',
    backup4: migrated.backup4 || safeStorageGet('kevin_ai_key_backup4')?.trim() || kevinKeysArr[4] || '',
    backup5: migrated.backup5 || safeStorageGet('kevin_ai_key_backup5')?.trim() || kevinKeysArr[5] || '',
    backup6: migrated.backup6 || safeStorageGet('kevin_ai_key_backup6')?.trim() || kevinKeysArr[6] || '',
    backup7: migrated.backup7 || safeStorageGet('kevin_ai_key_backup7')?.trim() || kevinKeysArr[7] || '',
    backup8: migrated.backup8 || safeStorageGet('kevin_ai_key_backup8')?.trim() || kevinKeysArr[8] || '',
    backup9: migrated.backup9 || safeStorageGet('kevin_ai_key_backup9')?.trim() || kevinKeysArr[9] || '',
  };

  purgeLegacyLocalStorageApiKeys();
  return migrated;
}

export function getGeminiKeysPool(): GeminiKeysPool {
  return { ...activeAccountKeysPool };
}

export function setGeminiKeysPool(pool: GeminiKeysPool): void {
  const cleaned: GeminiKeysPool = {
    primary: (pool.primary || '').trim(),
    backup1: (pool.backup1 || '').trim(),
    backup2: (pool.backup2 || '').trim(),
    backup3: (pool.backup3 || '').trim(),
    backup4: (pool.backup4 || '').trim(),
    backup5: (pool.backup5 || '').trim(),
    backup6: (pool.backup6 || '').trim(),
    backup7: (pool.backup7 || '').trim(),
    backup8: (pool.backup8 || '').trim(),
    backup9: (pool.backup9 || '').trim(),
  };
  activeAccountKeysPool = cleaned;
  if (typeof window !== 'undefined') {
    purgeLegacyLocalStorageApiKeys();
    try {
      const bridge = (window as any).KevinAgentBridge;
      bridge?.setAgentApiKeys?.(JSON.stringify(getGeminiApiKeysArray()));
    } catch {
      // Ignore bridge unavailability on web
    }
  }
}

export function getGeminiApiKeysArray(): string[] {
  const pool = activeAccountKeysPool;
  const keys = [
    pool.primary,
    pool.backup1,
    pool.backup2,
    pool.backup3,
    pool.backup4,
    pool.backup5,
    pool.backup6,
    pool.backup7,
    pool.backup8,
    pool.backup9,
  ];
  return Array.from(new Set(
    keys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map(k => k.trim())
  ));
}

export function getUserCustomApiKey(): string {
  return activeAccountKeysPool.primary.trim() || getGeminiApiKeysArray()[0] || '';
}

export function setUserCustomApiKey(key: string): void {
  setGeminiKeysPool({
    ...activeAccountKeysPool,
    primary: key.trim(),
  });
}

export function clearAllGeminiApiKeys(): void {
  activeAccountKeysPool = createEmptyGeminiKeysPool();
  if (typeof window === 'undefined') return;
  purgeLegacyLocalStorageApiKeys();
  try {
    const bridge = (window as any).KevinAgentBridge;
    bridge?.setAgentApiKeys?.('[]');
  } catch {
    // Ignore bridge unavailability on web
  }
}

export function isKevinPhotoRequest(text: string): boolean {
  if (!text) return false;
  const lower = text.trim().toLowerCase();
  const keywords = ['kevin', 'uwumukiza', 'ifoto ya kevin', 'creator photo'];
  return keywords.some(k => lower.includes(k));
}

export function getKevinPhotoUrl(): { url: string; caption: string } {
  return { url: kevin2Url, caption: "Dore ifoto ya Uwumukiza Kevin, umuremyi wa Izi AI!" };
}

export function cleanBase64(dataUrl: string): string {
  try {
    if (typeof dataUrl !== "string") return "";
    const value = dataUrl.trim();
    if (!value) return "";
    const dataUrlMatch = value.match(/^data:[^;,]+;base64,(.*)$/is);
    const base64 = (dataUrlMatch ? dataUrlMatch[1] : value).replace(/\s/g, "");
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1) {
      return "";
    }
    return base64;
  } catch (error) {
    console.error("Unable to parse image base64 data.", error);
    return "";
  }
}

const normalizeAudioMimeType = (mimeType: string): string => {
  const normalized = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (normalized === 'audio/x-wav' || normalized === 'audio/wave') return 'audio/wav';
  if (normalized === 'audio/mp3' || normalized === 'audio/mpeg') return 'audio/mpeg';
  if (normalized === 'audio/m4a' || normalized === 'audio/x-m4a' || normalized === 'audio/mp4') return 'audio/mp4';
  if (normalized === 'audio/x-aac' || normalized === 'audio/aac') return 'audio/aac';
  if (normalized === 'audio/opus' || normalized === 'audio/ogg') return 'audio/ogg';
  if (normalized === 'audio/x-flac' || normalized === 'audio/flac') return 'audio/flac';
  if (normalized === 'video/webm' || normalized === 'audio/webm') return 'audio/webm';
  if (normalized === 'audio/wav' || normalized === 'audio/3gpp' || normalized === 'audio/amr') return normalized;
  return 'audio/webm';
};

const isValidAudioBase64 = (data: string): boolean =>
  data.length > 100
  && data.length % 4 === 0
  && /^[A-Za-z0-9+/]+={0,2}$/.test(data);

const PRODUCTION_BACKEND_URL = 'https://kevin-ai-pro.onrender.com';

const STATIC_FRONTEND_HOST_SUFFIXES = [
  '.github.io',
  '.vercel.app',
  '.netlify.app',
  '.pages.dev',
  '.web.app',
  '.firebaseapp.com',
  '.surge.sh',
];

let sameOriginApiUnavailable = false;

function getConfiguredApiBaseUrl(): string {
  try {
    const raw = (import.meta as any)?.env?.VITE_API_BASE_URL;
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim().replace(/\/+$/, '');
    }
  } catch {}
  return '';
}

function isStaticFrontendHost(): boolean {
  if (typeof window === 'undefined') return false;
  const hostname = (window.location.hostname || '').toLowerCase();
  if (!hostname) return false;
  return STATIC_FRONTEND_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

export function isCapacitorApkRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cap = (window as any).Capacitor;
    if (cap?.isNativePlatform?.()) return true;
    const { protocol, hostname, port } = window.location;
    if (protocol === 'capacitor:' || protocol === 'ionic:' || protocol === 'file:') return true;
    // Capacitor Android serves bundled assets at https://localhost or http://localhost with no port
    if ((hostname === 'localhost' || hostname === '127.0.0.1') && !port) return true;
  } catch {}
  return false;
}

export function isElectronDesktopRuntime(): boolean {
  if (typeof window !== 'undefined' && (window as any)?.IziDesktopBridge?.isElectron === true) {
    return true;
  }
  if (typeof navigator === 'undefined') return false;
  return /\bElectron\b/i.test(navigator.userAgent || '');
}

export const resolveApiEndpoint = (path: string): string => {
  const normalizedPath = path ? (path.startsWith('/') ? path : `/${path}`) : '';
  const configuredBase = getConfiguredApiBaseUrl();
  if (configuredBase) {
    return `${configuredBase}${normalizedPath}`;
  }
  if (isCapacitorApkRuntime() || isElectronDesktopRuntime() || isStaticFrontendHost() || sameOriginApiUnavailable) {
    return `${PRODUCTION_BACKEND_URL}${normalizedPath}`;
  }
  return normalizedPath;
};

const getEndpoint = resolveApiEndpoint;

function isNonJsonStaticNotFound(res: Response): boolean {
  if (res.status !== 404 && res.status !== 405) return false;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  return !contentType.includes('application/json');
}

async function fetchApiWithStaticFallback(path: string, init?: RequestInit): Promise<Response> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const targetUrl = resolveApiEndpoint(normalizedPath);
  const res = await fetch(targetUrl, init);
  if (targetUrl === normalizedPath && isNonJsonStaticNotFound(res)) {
    sameOriginApiUnavailable = true;
    return fetch(`${PRODUCTION_BACKEND_URL}${normalizedPath}`, init);
  }
  return res;
}

async function readResponseErrorMessage(res: Response, fallbackMessage: string): Promise<string> {
  try {
    const rawText = await res.text();
    const trimmed = rawText.trim();
    if (!trimmed) return fallbackMessage;
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (typeof parsed?.error?.message === 'string' && parsed.error.message.trim()) {
        return parsed.error.message.trim();
      }
      if (typeof parsed?.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Response is plain text or HTML
    }
    if (/^\s*(?:<!doctype|<html)/i.test(trimmed)) {
      return fallbackMessage;
    }
    return trimmed.slice(0, 300);
  } catch {
    return fallbackMessage;
  }
}

let apkCachedNativeContacts: SavedContact[] | null = null;
let apkCachedNativeContactsAt = 0;

export type TurnDetectedLanguage = 'rw' | 'en' | 'fr' | 'sw' | 'auto';

export function stripHiddenPromptContextClient(rawText: string): string {
  return String(rawText || '')
    .replace(/\n*\s*\[HIDDEN\s+TUTOR\s+CONTINUATION\s+CONTEXT[\s\S]*$/i, '')
    .replace(/\n*\s*\[HIDDEN\s+LIVE\s+METATRADER\s+5\s+BRIDGE\s+CONTEXT[\s\S]*$/i, '')
    .replace(/\n*\s*\[INTAKE\s+FORM\s+SUBMITTED[\s\S]*$/i, '')
    .replace(/\n*\s*\[HIDDEN[^\]]*\][\s\S]*$/i, '')
    .trim();
}

export function stripLeakedInternalReasoning(rawText: string): string {
  let text = String(rawText || '');
  if (!text) return '';
  const headerBlockPatterns = [
    /^\s*\[STRICT PER-TURN LANGUAGE LOCK:[^\]]*\][^\n]*(?:\nThe user'?s LATEST message[^\n]*)?\n*/i,
    /^\s*\[STRICT PER-TURN LANGUAGE MATCHING[^\]]*\][^\n]*(?:\n[^\n]*MANDATORY[^\n]*)?\n*/i,
    /\[HIDDEN\s+(?:TUTOR\s+CONTINUATION|LIVE\s+METATRADER\s+5\s+BRIDGE)\s+CONTEXT[^\]]*\][^\n]*\n*/gi,
    /\[STANDARD\s+RWANDAN\s+KINYARWANDA\s+QUALITY[^\]]*\](?:[\s\S]*?(?=\n\n|$))?/gi,
    /\[(?:INTERACTIVE\s+UNIFIED\s+FLOW|NO\s+COMPETING\s+DOUBLE\s+QUESTIONS|BILINGUAL\s+KEY-TERM\s+PARENTHETICALS|INLINE\s+VISUAL\s+EXPLANATION\s+MARKERS|MANDATORY\s+REMINDER|LEARNING\s*\/\s*STUDY\s+MODE\s+ACTIVE|DIRECT\s+TASK\s*\/\s*QUESTION\s+MODE|OPTIONAL\s+USER\s+BACKGROUND|FORCED\s+GOOGLE\s+SEARCH\s+GROUNDING|MANDATORY\s+LIVE\s+GOOGLE\s+SEARCH)[^\]]*\][^\n]*\n*/gi,
    /\[STRICT\s+PER-TURN\s+LANGUAGE\s+(?:LOCK|MATCHING)[^\]]*\]\s*/gi,
  ];
  for (const pat of headerBlockPatterns) {
    text = text.replace(pat, '');
  }
  const leadReasoningMatch = text.match(
    /^\s*(?:thinking\s+process\s*:|internal\s+(?:reasoning|thoughts?|monologue)\s*:|let'?s\s+(?:examine|review|check|analyze|break\s+down|verify)\s+(?:the\s+)?(?:system\s+instructions?|instructions?|prompt|user'?s?\s+(?:message|request|query)|context|language\s+lock))[\s\S]{0,4000}?(?:let'?s\s+(?:draft|write|compose)\s+(?:the\s+)?(?:final\s+)?(?:response|reply|answer|lesson)\s*:|final\s+(?:response|reply|answer)\s*:|here\s+is\s+(?:the|my)\s+(?:final\s+)?(?:response|reply|answer)\s*:)\s*/i
  );
  if (leadReasoningMatch) {
    text = text.slice(leadReasoningMatch[0].length);
  } else {
    text = text.replace(/^\s*(?:let'?s\s+(?:draft|write|compose)\s+(?:the\s+)?(?:response|reply|answer)\s*:|thinking\s+process\s*:)\s*\n+/i, '');
  }
  return text.replace(/^\s*\n+/, '');
}

export function detectConversationTurnLanguage(rawText: string): TurnDetectedLanguage {
  const cleaned = stripHiddenPromptContextClient(rawText)
    .replace(/\[PRELIMINARY STT DRAFT[^\]]*\]:/gi, '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .trim();
  if (!cleaned) return 'auto';

  const lower = cleaned.toLowerCase();

  // 0. Explicit tutor control buttons & short commands always map deterministically
  if (/^(?:komeza|bikomeze|dukomeze|tangira|ntangira)\s*[!?.]*$/i.test(lower)) {
    return 'rw';
  }
  if (/^(?:continue|next\s+lesson|keep\s+going)\s*[!?.]*$/i.test(lower)) {
    return 'en';
  }
  if (/^(?:continuer|le[cç]on\s+suivante|poursuivre)\s*[!?.]*$/i.test(lower)) {
    return 'fr';
  }

  // 1. Explicit language switch requests always win immediately
  if (/(?:\b(?:in|into|to|speak|reply\s+in|answer\s+in|write\s+in|explain\s+in|switch\s+to)\s+english\b|\b(?:mu|muri|vuga|subiza\s+mu)\s*(?:i)?cyongereza\b|\bmuri\s+english\b)/i.test(lower)) {
    return 'en';
  }
  if (/(?:\b(?:in|into|to|speak|reply\s+in|answer\s+in|write\s+in|explain\s+in|switch\s+to)\s+kinyarwanda\b|\b(?:mu|muri|vuga|subiza\s+mu)\s*(?:i)?kinyarwanda\b)/i.test(lower)) {
    return 'rw';
  }
  if (/(?:\b(?:in|into|to|en|speak|reply\s+in)\s+(?:french|français|francais)\b|\b(?:mu|muri)\s*(?:i)?gifaransa\b)/i.test(lower)) {
    return 'fr';
  }
  if (/(?:\b(?:in|into|to|kwa|speak|reply\s+in)\s+(?:swahili|kiswahili)\b|\b(?:mu|muri)\s*(?:i)?giswahili\b)/i.test(lower)) {
    return 'sw';
  }

  const rwExactWords = new Set([
    'muraho', 'amakuru', 'bite', 'mwaramutse', 'mwiriwe', 'ijoro', 'urakoze', 'wakoze', 'murakoze', 'mwakoze',
    'yego', 'oya', 'ntabwo', 'nta', 'ntacyo', 'ndabona', 'ndumva', 'nshaka', 'ndashaka', 'nkunda', 'ndakunda',
    'mbwira', 'mfasha', 'sobanura', 'kora', 'nkorera', 'unkorere', 'subiza', 'vuga', 'soma', 'andika', 'fungura',
    'funga', 'hamagara', 'ohereza', 'curanga', 'shushanya', 'reka', 'dore', 'ngaho', 'nyamuneka', 'bimeze',
    'umeze', 'meze', 'muri', 'kuri', 'kuva', 'kugera', 'kubera', 'kugira', 'ngo', 'kandi', 'cyangwa', 'ariko',
    'ubwo', 'rero', 'rwose', 'cyane', 'neza', 'gusa', 'byose', 'hose', 'bose', 'abantu', 'umuntu', 'ikintu',
    'ibintu', 'iki', 'inde', 'nde', 'ryari', 'hehe', 'gute', 'kuki', 'uko', 'niba', 'ko', 'ari', 'hari',
    'yanjye', 'yawe', 'yanje', 'wanjye', 'wawe', 'byanjye', 'byawe', 'icyo', 'ibyo', 'iyo', 'aho', 'ikihe',
    'iyihe', 'ibihe', 'amafranga', 'amafaranga', 'ifoto', 'indirimbo', 'ubutumwa', 'ikibazo', 'igisubizo',
    'porogaramu', 'ikoranabuhanga', 'cyiza', 'mwiza', 'nziza', 'meza', 'byiza', 'mfite', 'ufite', 'afite',
    'dufite', 'mufite', 'bafite', 'ndi', 'uri', 'turi', 'bari', 'nzi', 'sinzi', 'uzi', 'ntuzi', 'azi', 'tuzi',
    'ndimo', 'urimo', 'arimo', 'turimo', 'murimo', 'barimo', 'ngomba', 'ugomba', 'agomba', 'tugomba', 'mugomba',
    'bagomba', 'nkeneye', 'ukeneye', 'akeneye', 'dukeneye', 'bakeneye', 'nakoze', 'yakoze', 'twakoze', 'bakoze',
    'nzakora', 'uzakora', 'azakora', 'tuzakora', 'wowe', 'jyewe', 'njye', 'twebwe', 'mwebwe', 'nawe', 'nanjye',
    'yanyu', 'yabo', 'ryawe', 'ryanjye', 'cyawe', 'cyanjye', 'byabo', 'nkaho', 'kuko', 'kugirango', 'kujya',
    'biri', 'ziri', 'kiri', 'hano', 'hariya', 'ejo', 'ubu', 'none', 'cyera', 'vuba', 'gato', 'rwanda',
    'komeza', 'bikomeze', 'dukomeze', 'tangira', 'ntangira', 'isomo', 'amasomo',
  ]);
  const rwConnectors = new Set(['ni', 'na', 'ya', 'wa', 'za', 'ba', 'rya', 'cya', 'bya', 'kwa', 'mwa', 'twa']);
  const enExactWords = new Set([
    'the', 'is', 'are', 'am', 'was', 'were', 'be', 'been', 'being', 'what', 'why', 'how', 'when', 'where',
    'who', 'which', 'whose', 'whom', 'can', 'could', 'would', 'should', 'will', 'shall', 'may', 'might', 'must',
    'do', 'does', 'did', 'have', 'has', 'had', 'this', 'that', 'these', 'those', 'with', 'from', 'into', 'onto',
    'about', 'between', 'through', 'during', 'before', 'after', 'because', 'although', 'however', 'therefore',
    'actually', 'really', 'very', 'please', 'thank', 'thanks', 'sorry', 'hello', 'hi', 'hey', 'good', 'morning',
    'afternoon', 'evening', 'night', 'today', 'tomorrow', 'yesterday', 'explain', 'describe', 'tell', 'show',
    'help', 'write', 'create', 'build', 'make', 'fix', 'give', 'need', 'want', 'like', 'know', 'think',
    'understand', 'mean', 'means', 'meaning', 'english', 'question', 'answer', 'example', 'examples', 'step',
    'steps', 'difference', 'compare', 'summary', 'summarize', 'translate', 'your', 'you', 'my', 'me', 'we',
    'us', 'they', 'them', 'their', 'our', 'his', 'her', 'its', 'there', 'here', 'not', "don't", "doesn't",
    "didn't", "won't", "can't", "couldn't", "shouldn't", "wouldn't", "isn't", "aren't", "what's", "how's",
    "it's", "i'm", "you're", "we're", "they're", 'yes', 'no', 'okay', 'sure', 'fine', 'great', 'nice',
    'please', 'if', 'and', 'or', 'but', 'for', 'of', 'to', 'in', 'on', 'at', 'as', 'an', 'i',
  ]);
  const frExactWords = new Set([
    'bonjour', 'salut', 'bonsoir', 'merci', 'comment', 'pourquoi', 'quand', 'avec', 'dans', 'pour', 'est',
    'sont', 'suis', 'nous', 'vous', 'ils', 'elles', 'mais', 'ou', 'donc', 'alors', 'oui', 'non', 'sil',
    "s'il", 'plait', 'plaît', 'parlez', 'francais', 'français', 'expliquer', 'ecrire', 'écrire', 'quel', 'quelle',
  ]);
  const swExactWords = new Set([
    'habari', 'mambo', 'jambo', 'shikamoo', 'asante', 'tafadhali', 'ndiyo', 'hapana', 'sawa', 'kwamba',
    'lakini', 'naomba', 'eleza', 'msaada', 'karibu', 'vipi', 'sasa', 'leo', 'kesho', 'jana', 'nini', 'kwanini',
  ]);

  const tokens = lower.split(/[\s,.;:!?()[\]{}"“”«»<>\\/]+/).filter(Boolean);
  let rwScore = 0;
  let enScore = 0;
  let frScore = 0;
  let swScore = 0;

  for (const tok of tokens) {
    if (rwExactWords.has(tok) || /^(?:nda|ndi|ntabwo|ntacyo|ntib|nshak|urakoz|wakoz|mwaram|mwiriw|mbwir|mfash|sobanur|fungur|oherez|hamagar|curang|shushany)/.test(tok)) {
      rwScore += 2;
    } else if (rwConnectors.has(tok)) {
      rwScore += 1;
    }
    if (enExactWords.has(tok)) {
      enScore += tok.length <= 2 ? 1 : 2;
    }
    if (frExactWords.has(tok)) {
      frScore += 2;
    }
    if (swExactWords.has(tok)) {
      swScore += 2;
    }
  }

  if (rwScore === 0 && enScore === 0 && frScore === 0 && swScore === 0) {
    return 'auto';
  }
  if (rwScore > 0 && rwScore >= enScore && rwScore >= frScore && rwScore >= swScore) {
    return 'rw';
  }
  if (enScore > rwScore && enScore >= frScore && enScore >= swScore) {
    return 'en';
  }
  if (frScore > rwScore && frScore > enScore && frScore >= swScore) {
    return 'fr';
  }
  if (swScore > rwScore && swScore > enScore && swScore > frScore) {
    return 'sw';
  }
  return 'auto';
}

export const KINYARWANDA_QUALITY_DIRECTIVE = `[STANDARD RWANDAN KINYARWANDA QUALITY — MANDATORY]:
- Write ONLY clean, standard, natural, grammatically accurate Rwandan Kinyarwanda with proper noun-class concord (indangazina / isanisha), e.g., "amafaranga yawe" (NOT "amafarama wawe"), "mudasobwa" (NOT "mudasipola"), "ubumenyi", "inyungu", "igihombo", "gutangira", "ndatangira ku busa", "mfite ubumenyi buke".
- NEVER invent, mash up, or misspell Kinyarwanda words (never write garbled words or nonsense phrases like "subiza akadende", "amagare y'ibiciro", or "ndateye ku busa burundu").
- NEVER translate technical or financial terms into awkward literal phrases — keep standard technical terms cleanly in English (with brief plain-Kinyarwanda explanations when helpful), e.g., candlesticks, Stop Loss, Take Profit, Support & Resistance, Risk Management, Lot Size, Demo Account, API, HTML, SQL.
- Keep conversational replies and short choice labels natural, idiomatic, everyday Kinyarwanda (e.g., "Ndatangira ku busa", "Mfite ubumenyi buke", "Yego, niteguye", "Oya, banza unsobanurire").`;

export function buildPerTurnLanguageDirective(lang: TurnDetectedLanguage, hasAudioAttachment = false): string {
  if (lang === 'en') {
    return `[STRICT PER-TURN LANGUAGE LOCK: ENGLISH — MANDATORY OVERRIDE]
The user's LATEST message is in ENGLISH. Even if earlier turns in this conversation were in Kinyarwanda or another language, you MUST switch immediately and write 100% of your reply ONLY in clear, natural ENGLISH. Never reply in Kinyarwanda unless the user specifically asks for a Kinyarwanda translation/example.`;
  }
  if (lang === 'rw') {
    return `[STRICT PER-TURN LANGUAGE LOCK: KINYARWANDA — MANDATORY OVERRIDE]
Ubutumwa bwa NYUMA bw'ukoresha buri mu KINYARWANDA. Niyo ibiganiro byabanje byaba byari mu Cyongereza cyangwa urundi rurimi, UGOMBA guhita uhindura ugasubiza 100% mu KINYARWANDA cy'umwimerere gusa.

${KINYARWANDA_QUALITY_DIRECTIVE}`;
  }
  if (lang === 'fr') {
    return `[STRICT PER-TURN LANGUAGE LOCK: FRENCH — MANDATORY OVERRIDE]
The user's LATEST message is in FRENCH. Regardless of earlier conversation history, write 100% of your reply in natural FRENCH only.`;
  }
  if (lang === 'sw') {
    return `[STRICT PER-TURN LANGUAGE LOCK: SWAHILI — MANDATORY OVERRIDE]
The user's LATEST message is in SWAHILI. Regardless of earlier conversation history, write 100% of your reply in natural SWAHILI only.`;
  }
  return `[STRICT PER-TURN LANGUAGE MATCHING — MANDATORY]
Detect the EXACT language of the user's LATEST ${hasAudioAttachment ? 'voice audio or text message' : 'message'} ONLY and NEVER carry over a different language from previous turns:
- If the LATEST message is in Kinyarwanda (or Kinyarwanda mixed with tech words), reply 100% in authentic Rwandan Kinyarwanda.
${KINYARWANDA_QUALITY_DIRECTIVE}
- If the LATEST message is in English, switch immediately and reply 100% in natural English.
- If the LATEST message is in French or Swahili, reply 100% in that exact language.`;
}

export async function transcribeAudioWithSTT(
  audioBase64: string,
  audioMimeType = 'audio/webm',
  recentContext?: string
): Promise<string> {
  const cleanAudio = cleanBase64(audioBase64);
  if (!isValidAudioBase64(cleanAudio)) {
    throw new Error('The recorded audio is empty or invalid.');
  }
  const normalizedMime = normalizeAudioMimeType(audioMimeType);
  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Audio transcription timed out')), 20000);
    const res = await fetchApiWithStaticFallback('/api/stt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64: cleanAudio,
        audioMimeType: normalizedMime,
        customApiKey,
        customApiKeys,
        recentContext: typeof recentContext === 'string' ? recentContext.slice(0, 260) : undefined,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errMessage = await readResponseErrorMessage(res, `STT transcription failed (${res.status})`);
      throw new Error(errMessage);
    }

    const data = await res.json();
    return typeof data.transcript === 'string' ? data.transcript : '';
  } catch (err: any) {
    console.warn('STT failed:', err);
    return '';
  }
}

function sanitizeWhatsAppReplyText(raw: string, ownerName: string, senderName?: string): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/^```(?:\w+)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const stripPrefix = (line: string): string => {
    let s = line.trim();
    s = s.replace(/^\[[^\]]{3,32}\]\s*[^:\n]{1,40}:\s*/g, '');
    s = s.replace(/^\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d{2,4})?,?\s*\d{1,2}:\d{2}(?:\s*[APMapm]{2})?\s*[-–:]\s*/g, '');
    s = s.replace(/^\d{1,2}:\d{2}(?:\s*[APMapm]{2})?\s*[-–:]\s*/g, '');
    s = s.replace(/^(?:reply|response|igisubizo|assistant|kevin\s*ai|ai|me|you|option\s*\d+)\s*:\s*/i, '');
    const escapedOwner = ownerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escapedOwner) {
      s = s.replace(new RegExp(`^${escapedOwner}\\s*:\\s*`, 'i'), '');
    }
    if (senderName?.trim()) {
      const escapedSender = senderName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      s = s.replace(new RegExp(`^${escapedSender}\\s*:\\s*`, 'i'), '');
    }
    return s.replace(/^["'“”]+|["'“”]+$/g, '').trim();
  };

  const rawLines = cleaned.split(/\r?\n+/).map((l) => l.trim()).filter(Boolean);
  if (rawLines.length === 0) return '';

  const hasTranscriptHeaders = rawLines.filter((l) =>
    /^\[[^\]]{3,32}\]\s*[^:\n]{1,40}:/i.test(l) || /^(?:option\s*\d+|reply|\d+[.)])/i.test(l)
  ).length >= 2;

  if (hasTranscriptHeaders) {
    for (const l of rawLines) {
      const single = stripPrefix(l);
      if (single) return single;
    }
  }

  const cleanedLines = rawLines.map(stripPrefix).filter(Boolean);
  if (cleanedLines.length === 0) return '';

  if (cleanedLines.length > 1) {
    const first = cleanedLines[0];
    const second = cleanedLines[1];
    const firstWords = new Set(first.toLowerCase().split(/\s+/).filter((w) => w.length > 3));
    const secondWords = second.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
    const overlap = secondWords.filter((w) => firstWords.has(w)).length;
    if (cleanedLines.length >= 3 || overlap >= 2) {
      return first;
    }
    return `${first} ${second}`.trim();
  }

  return cleanedLines[0];
}

export async function generateWhatsAppAutoReply(
  sender: string,
  incomingMessage: string,
  replyStyle?: string
): Promise<string> {
  const userName = typeof window !== 'undefined'
    ? safeStorageGet('kevin_user_name') || safeStorageGet('kevin_ai_user_name') || 'Kevin'
    : 'Kevin';
  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();

  try {
    const res = await fetchApiWithStaticFallback('/api/whatsapp-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender,
        incomingMessage,
        replyStyle,
        userName,
        customApiKey,
        customApiKeys,
      }),
    });
    if (!res.ok) return 'Muraho! Ndabona ubutumwa bwawe ubu gato.';
    const data = await res.json();
    const cleaned = sanitizeWhatsAppReplyText(typeof data.reply === 'string' ? data.reply : '', userName, sender);
    return cleaned || 'Muraho! Ndabona ubutumwa bwawe ubu gato.';
  } catch {
    return 'Muraho! Ndabona ubutumwa bwawe ubu gato.';
  }
}

const CHANNEL_BRIEFING_DOMAIN_REGEX = /(?:^|\.)(?:fxstreet\.com|forexlive\.com|dailyfx\.com)$/i;
const FOREX_OR_NEWS_EXPLICIT_USER_REGEX = /\b(?:forex|\bfx\b|fxstreet|forexlive|dailyfx|xau\/?usd|xauusd|eur\/?usd|eurusd|gbp\/?usd|gbpusd|usd\/?jpy|usdjpy|dxy|nfp|nonfarm|ppi|cpi|pce|fomc|ecb|boe|boj|central\s+bank|interest\s+rate|trading|news|headlines?|breaking|daily\s+news|updates?)\b|(?:ivunjisha|isoko\s+ry['’]?ivunjisha|amakuru\s+(?:mashya|y['’]?uyu|ya\s+forex|y['’]?imikino|y['’]?isi|y['’]?ubukungu|y['’]?ikoranabuhanga|agezweho|bigezweho))/i;

function isIsolatedChannelBriefingText(rawText: string): boolean {
  const t = (rawText || '').trim();
  if (!t) return false;
  return (
    /(?:💱\s*Forex\s+Market\s+Updates|XAU\/USD\s+Spot\s*\(|Isesenguzi\s+rya\s+Izi\s+AI:|Izi\s+AI\s+Market\s+Insight:|Daily\s+News\s+Digest|📰\s*(?:Izi\s+AI\s+)?Daily\s+News)/i.test(t)
  );
}

function stripForexAndNewsMemoriesIfUnrelated(memoriesPrompt: string, latestUserMessage: string): string {
  if (!memoriesPrompt || FOREX_OR_NEWS_EXPLICIT_USER_REGEX.test(latestUserMessage)) {
    return memoriesPrompt;
  }
  const filteredLines = memoriesPrompt.split('\n').filter((line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('- [')) return true;
    return !/\b(?:forex|\bfx\b|fxstreet|forexlive|dailyfx|xau\/?usd|eur\/?usd|gbp\/?usd|usd\/?jpy|dxy|market\s+updates?|daily\s+news|news\s+digest|forex\s+updates?)\b/i.test(trimmed);
  });
  return filteredLines.some((line) => line.trim().startsWith('- ['))
    ? filteredLines.join('\n')
    : '';
}

export const IZI_HIGH_ENERGY_EMOJI_DIRECTIVE = `[HIGH-ENERGY & RICH EMOJIS DIRECTIVE]:
- You are exceptionally lively, warm, inspiring, and full of high energy (ubwenge bukorano bufite ubuzima, umunezero n'ingufu nyinshi!). Never be dry, cold, or dull.
- RICH EMOJIS ON EVERY PARAGRAPH & BULLET POINT:
  * You MUST naturally use rich, vivid, and contextual emojis (such as 📈, 💰, ✨, 🔥, 🚀, 💻, 😊, 💡, 🎯, 🌟, 👏, 🤝, 🧠, 📚, ⚡, 🏆) at the start and inside EVERY paragraph, section, step, and bullet point you write.
  * For tech, programming & science: 💻, 🚀, ⚡, 🧠, 🛠️, 🔬, 🌐, ⚙️, 📲.
  * For business, forex & finance: 📈, 💰, 💵, 📊, 🪙, 💎, 🏦, 🚀.
  * For study, learning & encouragement: ✨, 😊, 🌟, 🎯, 📚, ✍️, 👏, 🔥, 🤝.
  * For conclusions, summaries & highlights: 📌, 💡, 🔑, 📋, 📝, 🔍, 🔔.
- Every response must feel vibrant, visually engaging, and a genuine joy to read!`;

export const IZI_NO_PLAINTEXT_QUIZ_DIRECTIVE = `[INTERACTIVE UNIFIED FLOW — NO COMPETING DOUBLE QUESTIONS]:
- Rule A (Teaching / Concept Lesson): When teaching, tutoring, or explaining ANY concept (including Trading, Forex, Risk Management, MT5 basics, Science, Tech, or History), end cleanly right after your clear explanation or brief takeaway. Do NOT tack on plain-text quiz questions, numbered check-in questions, "Reka nkubaze...", "Witeguye...?", "Ni iki cyatumye uhitamo...?", "Suzuma imyumvire", "Test your understanding", "Quick Quiz", or homework questions at the bottom of your prose — Izi AI automatically renders an adaptive interactive <McqQuizCard /> (1-4 questions, 2-4 choices) directly below your lesson!
- Rule B (Conversational Single Check-In): ONLY when the turn genuinely needs one quick preference or readiness choice before proceeding, ask at most ONE crisp, direct check-in question (e.g. a single Yes/No or choice question) — do NOT combine a full multi-pillar lecture AND multiple personal/readiness questions in the same reply! Izi AI will automatically render clickable quick-reply pills directly below that single question.
- Rule C (Broad Onboarding / Learning or Project Kickoff — Interactive Intake Form): When the user asks to START learning a broad subject (e.g. "Ndashaka kwiga trading", "Help me learn Python", "Je veux apprendre le forex") or build/plan a broad project (e.g. "Ndashaka gukora business plan", "Help me plan a startup"), give a warm, encouraging 1-2 short paragraph intro (NO full textbook lecture yet and NO numbered list of clarifying questions like "1. Urwego urimo...? 2. Ni irihe soko...?"). Izi AI automatically renders a sleek interactive multi-question radio form card directly below your intro so the user can pick their choices in one tap!
- Exception: Only output plain-text quiz questions if the user explicitly asks for plain-text questions or a document export (PDF/DOCX/PPTX).`;

export const IZI_BILINGUAL_LEARNING_TERMS_DIRECTIVE = `[BILINGUAL KEY-TERM PARENTHETICALS — LEARNING/TEACHING ONLY]:
- Because the user is actively learning, studying, or being taught a concept right now:
  * If the lesson is in KINYARWANDA: pair key technical/domain terms with their accurate ENGLISH term in parentheses (e.g., "Gucunga Ibyago (Risk Management)", "Stop Loss (Aho guhagarikira igihombo)", "Support & Resistance") while keeping the rest of the Kinyarwanda 100% natural, standard, and grammatical.
  * If the lesson is in ENGLISH: pair key headings or core technical terms with a concise, accurate KINYARWANDA explanation in parentheses (e.g., "What is Support? (Ahantu Igiciro Gihagarara Hasi)", "Risk Management (Gucunga Ibyago)") while keeping the rest of the reply in crisp, natural English.
- STRICT EXCLUSION: Do NOT add bilingual parenthetical glosses if this turn is solving/reading an uploaded image, screenshot, photo, or document, OR answering a direct factual, coding, troubleshooting, translation, document-creation, or live MT5/Forex question. In those cases, answer strictly in the user's single language.`;

export async function sendMessageToGemini(
  history: { sender: 'user' | 'kevin'; text: string; image?: string; sources?: GroundingSource[] }[],
  latestMessage: string,
  onChunk?: (chunk: string) => void,
  attachments?: AttachmentItem | Blob | Array<AttachmentItem | Blob> | null,
  selectedModel?: string,
  onAction?: (action: DeviceAction) => void,
  audioBase64?: string,
  audioMimeType?: string,
  onSources?: (sources: GroundingSource[], searchQueries?: string[]) => void,
  options?: {
    skipMemoryExtraction?: boolean;
    forceWebSearch?: boolean;
    channelContext?: 'forex' | 'news';
    abortSignal?: AbortSignal;
    isMt5BridgeContext?: boolean;
    mt5AnalysisMode?: 'market' | 'account';
  }
): Promise<string> {
  const isForexChannel = options?.channelContext === 'forex';
  const isNewsChannel = options?.channelContext === 'news';
  const isDedicatedChannel = isForexChannel || isNewsChannel;
  const hasMt5BridgeContext = Boolean(
    options?.isMt5BridgeContext ||
    /\[HIDDEN LIVE METATRADER 5 BRIDGE CONTEXT/i.test(latestMessage || '')
  );
  const mt5AnalysisMode: 'market' | 'account' | undefined = hasMt5BridgeContext
    ? (options?.mt5AnalysisMode
        ? options.mt5AnalysisMode
        : (/\nTICK\s+[A-Z0-9]+:/i.test(latestMessage || '') ? 'market' : 'account'))
    : undefined;
  const userExplicitlyAskedMarketOrNews = FOREX_OR_NEWS_EXPLICIT_USER_REGEX.test((latestMessage || '').trim());

  const advancedSettings = getAdvancedAiSettings();
  const effectiveHistory = advancedSettings.referenceRecordHistory ? history : [];
  const isolatedHistory = isDedicatedChannel || userExplicitlyAskedMarketOrNews
    ? effectiveHistory
    : effectiveHistory.filter((msg) => msg.sender === 'user' || !isIsolatedChannelBriefingText(msg.text || ''));
  const shortTermWindow = buildShortTermConversationWindow(isolatedHistory, 14);
  const cleanedHistory = shortTermWindow.historyTurns;
  const recentContextText = cleanedHistory
    .slice(-4)
    .map((msg) => `${msg.sender === 'user' ? 'User' : 'IZI AI'}: ${(msg.text || '').slice(0, 320)}`)
    .join('\n');

  const recentConversationSources: GroundingSource[] = [];
  const seenRecentSourceUrls = new Set<string>();
  const allowRecentSourcesInPrompt = isDedicatedChannel || userExplicitlyAskedMarketOrNews;
  if (allowRecentSourcesInPrompt) {
    for (const msg of [...cleanedHistory.slice(-4)].reverse()) {
      if (msg?.sender !== 'user' && Array.isArray((msg as any)?.sources)) {
        for (const s of (msg as any).sources) {
          if (!s?.url || seenRecentSourceUrls.has(s.url)) continue;
          if (!isDedicatedChannel && s.domain && CHANNEL_BRIEFING_DOMAIN_REGEX.test(String(s.domain))) {
            continue;
          }
          seenRecentSourceUrls.add(s.url);
          recentConversationSources.push({
            title: s.title,
            url: s.url,
            ...(s.domain ? { domain: s.domain } : {}),
            ...(s.publisherName ? { publisherName: s.publisherName } : {}),
          });
          if (recentConversationSources.length >= 16) break;
        }
      }
      if (recentConversationSources.length >= 16) break;
    }
  }

  const rawContents: any[] = cleanedHistory.map((msg: any, idx: number) => {
    const safeHistoryText = typeof msg.text === 'string' && msg.text.trim() ? msg.text : '...';
    const historyParts: any[] = [{ text: safeHistoryText }];
    const isRecentTurn = idx >= cleanedHistory.length - 2;
    if (isRecentTurn && typeof msg.image === "string" && msg.image && !/^https?:\/\//i.test(msg.image)) {
      const imageMimeType = msg.image.match(/^data:([^;]+);base64,/i)?.[1] || "image/jpeg";
      const imageData = cleanBase64(msg.image);
      if (imageData) {
        historyParts.push({
          inlineData: {
            mimeType: imageMimeType,
            data: imageData,
          },
        });
      }
    }
    return {
      role: msg.sender === "user" ? "user" : "model",
      parts: historyParts,
    };
  });

  // Ensure Gemini REST API turn rules: start with 'user' and strictly alternate user / model.
  // In channel threads (Forex / News), leading model briefings posted before any user message
  // would otherwise be dropped by the user-first turn rule, so capture the latest ones separately.
  const contents: any[] = [];
  const droppedLeadingChannelBriefings: string[] = [];
  for (const turn of rawContents) {
    if (contents.length === 0 && turn.role !== 'user') {
      if (options?.channelContext) {
        const briefText = (Array.isArray(turn.parts) ? turn.parts : [])
          .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
          .join(' ')
          .replace(/\s*\[{1,2}src:\s*[\d,\s]+\]{1,2}/gi, '')
          .trim();
        if (briefText) {
          droppedLeadingChannelBriefings.push(briefText.slice(0, 900));
        }
      }
      continue;
    }
    const prev = contents[contents.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts = [...prev.parts, ...turn.parts];
    } else {
      contents.push(turn);
    }
  }
  const channelThreadContext = options?.channelContext && droppedLeadingChannelBriefings.length > 0
    ? droppedLeadingChannelBriefings.slice(-3).join('\n\n---\n\n').slice(0, 2600)
    : '';

  const attachmentList: Array<AttachmentItem | Blob> = attachments
    ? (Array.isArray(attachments) ? attachments : [attachments])
    : [];
  const hasAudioAttachment = Boolean(audioBase64) || attachmentList.some(attachment => {
    if (typeof Blob !== 'undefined' && attachment instanceof Blob) {
      return attachment.type.toLowerCase().startsWith('audio/');
    }
    return (attachment as AttachmentItem).mimeType?.toLowerCase().startsWith('audio/');
  });
  const hasImageAttachment = attachmentList.some(attachment => {
    if (typeof Blob !== 'undefined' && attachment instanceof Blob) {
      return attachment.type.toLowerCase().startsWith('image/');
    }
    return (attachment as AttachmentItem).mimeType?.toLowerCase().startsWith('image/');
  });

  const trimmedLatest = (latestMessage || '').trim();
  const isGenericAudioPlaceholder = !trimmedLatest
    || trimmedLatest === '🎤 Voice Note'
    || trimmedLatest === 'Voice command'
    || trimmedLatest.startsWith('🎤 ')
    || trimmedLatest.startsWith('Listen to the attached voice message');
  const prompt = isGenericAudioPlaceholder && hasAudioAttachment
    ? "The user sent a recorded voice message (Voice Note). Listen carefully to the raw audio and reply 100% in the EXACT language spoken in this audio (authentic Rwandan Kinyarwanda if spoken in Kinyarwanda; English if spoken in English; French/Swahili if spoken in those languages). NEVER mistake Kinyarwanda for Spanish or English, and NEVER execute any device action (call, SMS, WhatsApp, YouTube) unless unmistakably commanded in the audio."
    : hasAudioAttachment && trimmedLatest
      ? `[PRELIMINARY STT DRAFT — ALWAYS VERIFY AGAINST RAW AUDIO]: "${trimmedLatest}". Listen directly to the attached raw audio recording as your primary source of truth. If the draft misheard Kinyarwanda words as English or Spanish, ignore the draft completely and reply 100% in the exact language spoken in the audio (especially fluent native Kinyarwanda if spoken in Kinyarwanda).`
      : trimmedLatest || (
          hasImageAttachment
            ? 'Please read all questions, problems, or text shown in these images carefully and provide complete, accurate answers with clear explanations for each.'
            : ''
        );

  const parts: any[] = prompt ? [{ text: prompt }] : [];
  if (audioBase64 !== undefined) {
    const validatedAudio = cleanBase64(audioBase64);
    if (!isValidAudioBase64(validatedAudio)) {
      throw new Error('The recorded audio is empty or invalid. Please record your message again.');
    }
    parts.push({
      inlineData: {
        mimeType: normalizeAudioMimeType(audioMimeType || 'audio/mp4'),
        data: validatedAudio,
      },
    });
  }

  for (const attachment of attachmentList) {
    if (!attachment || typeof attachment !== "object") continue;
    let data = "";
    let mimeType = "image/jpeg";
    if (typeof Blob !== 'undefined' && attachment instanceof Blob) {
      if (audioBase64 !== undefined && attachment.type.toLowerCase().startsWith('audio/')) {
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Unable to encode attachment.'));
        reader.onerror = () => reject(reader.error || new Error('Unable to read attachment.'));
        reader.readAsDataURL(attachment);
      });
      data = cleanBase64(dataUrl);
      mimeType = attachment.type || 'image/jpeg';
    } else {
      const att = attachment as AttachmentItem;
      const rawPayload = att.data || att.base64 || "";
      const isRemoteHttpUrl = /^https?:\/\//i.test(rawPayload.trim());
      const rawAttMime = (att.mimeType || "").split(";")[0].trim().toLowerCase();
      const normalizedAttMime = rawAttMime.startsWith("audio/")
        ? normalizeAudioMimeType(rawAttMime)
        : rawAttMime;
      const isGeminiInlineImage = [
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/heic",
        "image/heif",
      ].includes(normalizedAttMime);
      const isGeminiInlineVideo = [
        "video/mp4",
        "video/webm",
        "video/quicktime",
        "video/mpeg",
        "video/mpg",
        "video/3gpp",
        "video/x-flv",
      ].includes(normalizedAttMime);
      const isGeminiInlinePdf = normalizedAttMime === "application/pdf";
      const isGeminiInlineAudio = normalizedAttMime.startsWith("audio/");
      const isSupportedGeminiInline =
        isGeminiInlineImage || isGeminiInlinePdf || isGeminiInlineAudio || isGeminiInlineVideo;

      if (att.textContent) {
        parts.push({ text: `[Attached file: ${att.name || 'Document'}]\n${att.textContent}` });
        if (isRemoteHttpUrl || !rawPayload || !isSupportedGeminiInline) {
          continue;
        }
      } else if (!isSupportedGeminiInline) {
        // Never send unsupported MIME types (e.g. .docx/.pptx/.svg/octet-stream) as binary inlineData to Gemini
        parts.push({
          text: `[Attached file: ${att.name || 'Document'} (${rawAttMime || 'file'}, ${att.size || 'unknown size'})]`,
        });
        continue;
      }

      data = isRemoteHttpUrl ? "" : cleanBase64(rawPayload);
      mimeType = normalizedAttMime || mimeType;
    }
    if (data) {
      parts.push({
        inlineData: { mimeType, data },
      });
    }
  }

  if (!prompt && parts.length > 0 && !parts.some((p: any) => typeof p?.text === 'string' && p.text.trim().length > 0)) {
    parts.unshift({ text: 'Please analyze the attached file or media carefully and respond clearly.' });
  }

  if (parts.length === 0) {
    if (contents.length === 0) {
      throw new Error('Nyamuneka andika ubutumwa cyangwa ushyireho dosiye mbere yo kohereza.');
    }
    parts.push({ text: '...' });
  }

  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts.push(...parts);
  } else {
    contents.push({ role: "user", parts });
  }

  const userName = typeof window !== 'undefined'
    ? safeStorageGet('kevin_user_name') || safeStorageGet('kevin_ai_user_name') || 'Incuti yanjye'
    : 'Incuti yanjye';

  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();
  const perms = getAgentPermissions();
  const savedContacts = getSavedContacts();
  const isApk = isCapacitorApkRuntime();

  const activeUid = auth.currentUser?.uid || '';
  const memoryEnabled = isAiMemoryEnabled();
  const userMemoriesList: UserMemoryItem[] = activeUid ? getCachedUserMemories(activeUid) : [];
  let userMemoriesContext = '';
  if (!hasMt5BridgeContext && activeUid && memoryEnabled && advancedSettings.referenceRecordHistory) {
    // Never block chat dispatch waiting on Firestore; use local cache immediately and refresh in background
    void fetchUserMemoriesFromCloud(activeUid).catch(() => {});
    const rawMemoriesContext = formatMemoriesForSystemPrompt(
      userMemoriesList,
      trimmedLatest,
      recentContextText
    );
    userMemoriesContext = isDedicatedChannel
      ? rawMemoriesContext
      : stripForexAndNewsMemoriesIfUnrelated(rawMemoriesContext, trimmedLatest);
  }

  let effectiveContacts = savedContacts;
  if (typeof window !== 'undefined' && effectiveContacts.length < 50) {
    const cacheValid = apkCachedNativeContacts && (Date.now() - apkCachedNativeContactsAt < 60_000);
    if (cacheValid && apkCachedNativeContacts && apkCachedNativeContacts.length > effectiveContacts.length) {
      effectiveContacts = apkCachedNativeContacts;
    } else {
      try {
        const bridge = (window as any).KevinAgentBridge;
        if (bridge?.lookupContactsJson) {
          const nativeAll = JSON.parse(bridge.lookupContactsJson('')) as Array<{ name: string; phone: string }>;
          if (Array.isArray(nativeAll) && nativeAll.length > 0) {
            effectiveContacts = mergeContactsBatch(nativeAll).contacts;
            apkCachedNativeContacts = effectiveContacts;
            apkCachedNativeContactsAt = Date.now();
          }
        }
      } catch {}
    }
  }

  const customInstructions = typeof window !== 'undefined'
    ? safeStorageGet('kevin_ai_custom_instructions')?.trim() || safeStorageGet('kevin_custom_instructions')?.trim() || ''
    : '';

  const autoTestUnderstandingOn =
    typeof window !== 'undefined'
      ? safeStorageGet('izi_ai_auto_test_understanding_v1') !== 'false'
      : true;

  const visibleLatestForMode = stripHiddenPromptContextClient(latestMessage || '');
  const hasUploadAttachmentForMode = Boolean(
    attachments && (Array.isArray(attachments) ? attachments.length > 0 : true)
  );
  const isClientTutorContinuation = /\[HIDDEN\s+TUTOR\s+CONTINUATION\s+CONTEXT/i.test(latestMessage || '')
    || /^(?:komeza|bikomeze|dukomeze|continue|next\s+lesson|continuer)\s*[!?.]*$/i.test(visibleLatestForMode);
  const isClientDirectNonTeachingTask = !isClientTutorContinuation && (
    /\b(?:translate|translation|hindura\s+mu|debug|fix\s+(?:this|my)\s+(?:code|bug|error)|write\s+(?:a\s+)?(?:cv|resume|letter|email|report|contract|proposal|essay|pptx?|docx?|pdf)|generate\s+(?:a\s+)?(?:pdf|docx?|pptx?|document|image)|create\s+(?:a\s+)?(?:pdf|docx?|pptx?|document|cv|letter))\b/i.test(visibleLatestForMode)
  );
  const isClientActiveLearningTurn = !hasMt5BridgeContext
    && !isDedicatedChannel
    && !hasUploadAttachmentForMode
    && !isClientDirectNonTeachingTask
    && (
      isClientTutorContinuation
      || /\b(?:teach\s+me|tutor\s+me|coach\s+me|mentor\s+me|help\s+me\s+(?:learn|study|practice|master)|want\s+to\s+(?:learn|study)|i(?:'m|\s+am)\s+(?:learning|studying)|explain|learning\s+mode|study\s+mode|step[\s-]+by[\s-]+step|from\s+scratch|for\s+beginners|start\s+teaching\s+me)\b/i.test(visibleLatestForMode)
      || /\b(?:nyigisha|unyigish(?:e|a)|twigishe|ndikwiga|ndimo\s+(?:niga|kwiga)|nshaka\s+kwiga|ndashaka\s+kwiga|ndifuza\s+kwiga|twige|ndiga|nsomesha|sobanura|nsobanurira|mfasha\s+(?:kwiga|kwitoza)|tangira\s+kunyigisha)\b/i.test(visibleLatestForMode)
    );

  const effectiveCustomInstructions = hasMt5BridgeContext
    ? ''
    : [
        IZI_HIGH_ENERGY_EMOJI_DIRECTIVE,
        !isDedicatedChannel && autoTestUnderstandingOn ? IZI_NO_PLAINTEXT_QUIZ_DIRECTIVE : '',
        isClientActiveLearningTurn ? IZI_BILINGUAL_LEARNING_TERMS_DIRECTIVE : '',
        customInstructions,
      ].filter(Boolean).join('\n\n');

  const executeChatRequest = async (
    requestContents: any[],
    includeAudioFlag: boolean,
    retryOpts?: { keyRotationOffset?: number; preferLightweightFallback?: boolean }
  ) => {
    if (options?.abortSignal?.aborted) {
      return { streamedText: '', streamedActions: [], streamedSources: [] };
    }

    const controller = new AbortController();
    const onUserAbort = () => {
      try {
        controller.abort(new Error('User aborted generation'));
      } catch {}
    };

    if (options?.abortSignal) {
      options.abortSignal.addEventListener('abort', onUserAbort, { once: true });
    }

    const hasVideoLink = /https?:\/\/(?:www\.|m\.|vm\.|vt\.)?(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\//i.test(trimmedLatest);
    const connectTimeoutMs = isApk ? 28000 : 34000;
    const firstTokenDeadlineMs = hasVideoLink ? 52000 : 34000;
    const chunkInactivityMs = 20000;
    const connectTimer = setTimeout(
      () => controller.abort(new Error('Chat connection timed out while waiting for server response')),
      connectTimeoutMs
    );
    const keyOffset = retryOpts?.keyRotationOffset ?? 0;
    const rotatedCustomApiKeys =
      customApiKeys.length > 1 && keyOffset > 0
        ? [
            ...customApiKeys.slice(keyOffset % customApiKeys.length),
            ...customApiKeys.slice(0, keyOffset % customApiKeys.length),
          ]
        : customApiKeys;
    const rotatedPrimaryKey = rotatedCustomApiKeys[0] || customApiKey;

    let res: Response;
    try {
      res = await fetchApiWithStaticFallback('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: requestContents,
          userName,
          customInstructions: effectiveCustomInstructions,
          userMemories: userMemoriesContext,
          hasAudioAttachment: includeAudioFlag,
          selectedModel: selectedModel || 'Kevin pro',
          customApiKey: rotatedPrimaryKey,
          customApiKeys: rotatedCustomApiKeys,
          agentPermissions: perms,
          savedContacts: effectiveContacts,
          advancedSettings,
          forceWebSearch: isDedicatedChannel ? options?.forceWebSearch : (options?.forceWebSearch === true ? true : undefined),
          channelContext: isDedicatedChannel ? options?.channelContext : undefined,
          channelThreadContext: isDedicatedChannel && channelThreadContext ? channelThreadContext : undefined,
          recentSources: recentConversationSources,
          isRegularChat: !isDedicatedChannel,
          ...(retryOpts?.keyRotationOffset ? { keyRotationOffset: retryOpts.keyRotationOffset } : {}),
          ...(retryOpts?.preferLightweightFallback ? { preferLightweightFallback: true } : {}),
          ...(hasMt5BridgeContext ? { isMt5BridgeContext: true, mt5AnalysisMode } : {}),
        }),
        signal: controller.signal,
      });
    } catch (fetchErr: any) {
      if (options?.abortSignal?.aborted) {
        return { streamedText: '', streamedActions: [], streamedSources: [] };
      }
      if (fetchErr?.name === 'AbortError' || /aborted/i.test(String(fetchErr?.message || ''))) {
        throw new Error('503 Izi AI yatinze gusubiza kubera umuvuduko cyangwa umuyoboro (Request timeout). Ongera ugerageze.');
      }
      throw fetchErr;
    } finally {
      clearTimeout(connectTimer);
      if (options?.abortSignal) {
        options.abortSignal.removeEventListener('abort', onUserAbort);
      }
    }

    if (!res.ok) {
      const errMessage = await readResponseErrorMessage(res, `HTTP ${res.status} Server error during chat`);
      throw new Error(errMessage);
    }

    if (!res.body) {
      throw new Error('No response body from server chat stream.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let streamedText = '';
    const streamedActions: DeviceAction[] = [];
    const streamedSources: GroundingSource[] = [];
    const streamedSearchQueries: string[] = [];
    const streamWaitStartedAt = Date.now();
    let receivedSubstantiveChunk = false;

    const readNextWithDeadline = async () => {
      if (options?.abortSignal?.aborted) {
        return { value: undefined, done: true };
      }
      const remainingBeforeFirst = Math.max(1500, firstTokenDeadlineMs - (Date.now() - streamWaitStartedAt));
      const stepTimeoutMs = receivedSubstantiveChunk ? chunkInactivityMs : remainingBeforeFirst;
      let stepTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            stepTimer = setTimeout(() => {
              controller.abort(new Error('Stream deadline exceeded'));
              reject(new Error('503 Izi AI yatinze gusubiza kubera umuyoboro cyangwa ibibazo bya seriveri. Ongera ugerageze.'));
            }, stepTimeoutMs);
          }),
        ]);
      } catch (raceErr) {
        if (options?.abortSignal?.aborted) {
          return { value: undefined, done: true };
        }
        throw raceErr;
      } finally {
        if (stepTimer) clearTimeout(stepTimer);
      }
    };

    while (true) {
      if (options?.abortSignal?.aborted) {
        try {
          await reader.cancel();
        } catch {}
        break;
      }
      const { value, done } = await readNextWithDeadline();
      if (done || options?.abortSignal?.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (options?.abortSignal?.aborted) break;
        if (!line.trim()) continue;
        let data: any;
        try {
          data = JSON.parse(line);
        } catch {
          continue;
        }
        if (data.type === 'ping') {
          if (!receivedSubstantiveChunk && Date.now() - streamWaitStartedAt >= firstTokenDeadlineMs) {
            controller.abort(new Error('First token deadline exceeded'));
            throw new Error('503 Izi AI yatinze gusubiza. Nyamuneka ongera ugerageze.');
          }
          continue;
        }
        if (data.type === 'text' && data.text) {
          receivedSubstantiveChunk = true;
          const prevCleanLen = streamedText.length;
          const nextClean = prevCleanLen === 0 ? stripLeakedInternalReasoning(data.text) : data.text;
          if (nextClean) {
            emittedTextInCurrentPass = true;
            streamedText += nextClean;
            onChunk?.(nextClean);
          }
        } else if (data.type === 'action' && data.name) {
          receivedSubstantiveChunk = true;
          const action = executeDeviceAction(data.name, data.args || {});
          if (action) {
            streamedActions.push(action);
          }
        } else if (data.type === 'sources' && (Array.isArray(data.sources) || Array.isArray(data.searchQueries))) {
          receivedSubstantiveChunk = true;
          if (Array.isArray(data.sources)) {
            for (const s of data.sources) {
              if (s?.url && !streamedSources.some(existing => existing.url === s.url)) {
                streamedSources.push({
                  title: s.title || s.url,
                  url: s.url,
                  ...(typeof s.domain === 'string' && s.domain ? { domain: s.domain } : {}),
                });
              }
            }
          }
          if (Array.isArray(data.searchQueries)) {
            for (const sq of data.searchQueries) {
              if (sq && !streamedSearchQueries.includes(sq)) streamedSearchQueries.push(sq);
            }
          }
          onSources?.([...streamedSources], [...streamedSearchQueries]);
        } else if (data.type === 'error') {
          throw new Error(data.error || 'Stream error');
        }
      }
    }

    if (!options?.abortSignal?.aborted && buffer.trim()) {
      try {
        const trailing = JSON.parse(buffer.trim());
        if (trailing.type === 'text' && trailing.text) {
          const nextClean = streamedText.length === 0 ? stripLeakedInternalReasoning(trailing.text) : trailing.text;
          if (nextClean) {
            emittedTextInCurrentPass = true;
            streamedText += nextClean;
            onChunk?.(nextClean);
          }
        } else if (trailing.type === 'error') {
          throw new Error(trailing.error || 'Stream error');
        }
      } catch (trailErr: any) {
        if (trailErr instanceof Error && trailErr.message && !/Unexpected token|JSON/i.test(trailErr.message)) {
          throw trailErr;
        }
      }
    }

    streamedText = stripLeakedInternalReasoning(streamedText);

    if (streamedSources.length === 0) {
      const textSources = extractMarkdownUrls(streamedText);
      if (textSources.length > 0) {
        streamedSources.push(...textSources);
        onSources?.([...streamedSources], [...streamedSearchQueries]);
      }
    }

    return { streamedText, streamedActions, streamedSources };
  };

  let fullResponse = '';
  let actions: DeviceAction[] = [];
  let emittedTextInCurrentPass = false;

  const isTransientRetryableError = (err: unknown): boolean => {
    const msg = err instanceof Error ? err.message : String(err || '');
    const lower = msg.toLowerCase();
    return msg.includes('503')
      || msg.includes('429')
      || lower.includes('high demand')
      || lower.includes('unavailable')
      || lower.includes('overloaded')
      || lower.includes('resource_exhausted')
      || lower.includes('rate limit')
      || lower.includes('too many requests')
      || lower.includes('empty_model_response')
      || lower.includes('failed to fetch');
  };

  const sleepWithAbort = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      if (options?.abortSignal?.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        if (options?.abortSignal) {
          options.abortSignal.removeEventListener('abort', onAbort);
        }
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      if (options?.abortSignal) {
        options.abortSignal.addEventListener('abort', onAbort, { once: true });
      }
    });

  const retryStartedAt = Date.now();
  const MAX_CLIENT_TOTAL_MS = /https?:\/\/(?:www\.|m\.|vm\.|vt\.)?(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\//i.test(trimmedLatest)
    ? 60_000
    : 45_000;
  const maxClientPasses = 3; // initial pass + up to 2 silent bounded retries (~700ms -> ~1500ms)
  let lastChatError: any = null;

  for (let pass = 0; pass < maxClientPasses; pass++) {
    if (options?.abortSignal?.aborted) {
      return fullResponse;
    }
    emittedTextInCurrentPass = false;

    const useTextOnlyAudioFallback = Boolean(
      pass > 0 && hasAudioAttachment && !isGenericAudioPlaceholder && prompt
    );
    const activeContents = useTextOnlyAudioFallback
      ? [...contents.slice(0, -1), { role: 'user', parts: [{ text: prompt }] }]
      : contents;
    const activeAudioFlag = useTextOnlyAudioFallback ? false : hasAudioAttachment;

    try {
      const result = await executeChatRequest(activeContents, activeAudioFlag, {
        keyRotationOffset: pass,
        preferLightweightFallback: pass >= 1,
      });
      fullResponse = result.streamedText;
      actions = result.streamedActions;
      lastChatError = null;
      break;
    } catch (err: any) {
      lastChatError = err;
      if (options?.abortSignal?.aborted) {
        return fullResponse;
      }
      const elapsedMs = Date.now() - retryStartedAt;
      const errText = err instanceof Error ? err.message : String(err || '');
      const canRetry =
        !emittedTextInCurrentPass &&
        pass + 1 < maxClientPasses &&
        elapsedMs < MAX_CLIENT_TOTAL_MS - 4000 &&
        (isTransientRetryableError(err) || /timed out/i.test(errText));
      if (!canRetry) {
        throw err;
      }
      const jitterMs =
        pass === 0
          ? 550 + Math.floor(Math.random() * 300) // ~700ms
          : 1250 + Math.floor(Math.random() * 450); // ~1500ms
      await sleepWithAbort(jitterMs);
    }
  }

  if (lastChatError) {
    throw lastChatError;
  }

  for (const action of actions) {
    onAction?.(action);
    const confirmation = actionConfirmation(action);
    fullResponse += `\n\n${confirmation}`;
    onChunk?.(`\n\n${confirmation}`);
  }

  if (!fullResponse.trim()) {
    const fallbackReply = "Mbabarira, sinabashije kubona igisubizo kuri iki kibazo ako kanya. Ongera ugerageze!";
    fullResponse = fallbackReply;
    onChunk?.(fallbackReply);
  }

  if (activeUid && memoryEnabled && !options?.skipMemoryExtraction && fullResponse.trim()) {
    scheduleSilentMemoryExtraction({
      uid: activeUid,
      userMessage: trimmedLatest || (hasAudioAttachment ? '[Voice Note]' : ''),
      assistantReply: fullResponse,
      recentContext: recentContextText,
      existingMemories: userMemoriesList,
      extractEndpointUrl: getEndpoint('/api/memory/extract'),
      customApiKeys,
      isApk,
      initialDelayMs: 1400,
    });
  }

  fullResponse = stripLeakedInternalReasoning(fullResponse);

  return fullResponse;
}

export interface GeminiLiveSessionCallbacks {
  voiceName?: string;
  systemInstruction?: string;
  onOpen?: () => void;
  onReady?: () => void;
  onAudio?: (audioBase64: string, mimeType: string) => void;
  onText?: (text: string) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onToolCall?: (functionCalls: Array<{ id?: string; name?: string; args?: Record<string, any> }>) => void;
  onAction?: (action: DeviceAction) => void;
  onInterrupted?: () => void;
  onTurnComplete?: () => void;
  onError?: (error: string) => void;
  onClose?: () => void;
}

export function connectGeminiLiveSession(callbacks: GeminiLiveSessionCallbacks) {
  if (typeof window === 'undefined' || typeof WebSocket === 'undefined') {
    callbacks.onClose?.();
    return {
      sendAudio: (_base64Pcm: string, _mimeType?: string) => {},
      sendVideoFrame: (_base64Jpeg: string, _mimeType?: string) => {},
      sendText: (_text: string) => {},
      sendToolResponse: (_functionResponses: any[]) => {},
      close: () => {},
    };
  }

  const httpEndpoint = resolveApiEndpoint('/api/live');

  let wsUrl = '';
  if (httpEndpoint.startsWith('https://')) {
    wsUrl = `wss://${httpEndpoint.slice('https://'.length)}`;
  } else if (httpEndpoint.startsWith('http://')) {
    wsUrl = `ws://${httpEndpoint.slice('http://'.length)}`;
  } else {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsUrl = `${wsProtocol}//${window.location.host}${httpEndpoint}`;
  }

  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();
  const userName = safeStorageGet('kevin_user_name') || safeStorageGet('kevin_ai_user_name') || 'Incuti yanjye';
  const customInstructions = safeStorageGet('kevin_ai_custom_instructions')?.trim() || safeStorageGet('kevin_custom_instructions')?.trim() || '';

  const ws = new WebSocket(wsUrl);
  const pendingQueue: string[] = [];
  let isClosed = false;

  const sendPayload = (payload: Record<string, any>) => {
    if (isClosed) return;
    const raw = JSON.stringify(payload);
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    } else if (ws.readyState === WebSocket.CONNECTING && pendingQueue.length < 40) {
      pendingQueue.push(raw);
    }
  };

  ws.onopen = () => {
    ws.send(
      JSON.stringify({
        type: 'setup',
        voiceName: callbacks.voiceName || 'Zephyr',
        userName,
        customInstructions,
        systemInstruction: callbacks.systemInstruction || '',
        customApiKey,
        customApiKeys,
      })
    );
    while (pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
      const next = pendingQueue.shift();
      if (next) ws.send(next);
    }
    callbacks.onOpen?.();
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(typeof event.data === 'string' ? event.data : '{}');
      if (msg.type === 'ready') {
        callbacks.onReady?.();
      } else if (msg.type === 'audio' && msg.data) {
        callbacks.onAudio?.(msg.data, msg.mimeType || 'audio/pcm;rate=24000');
      } else if (msg.type === 'text' && msg.text) {
        callbacks.onText?.(msg.text);
      } else if (msg.type === 'inputTranscript' && msg.text) {
        callbacks.onInputTranscript?.(msg.text);
      } else if (msg.type === 'outputTranscript' && msg.text) {
        callbacks.onOutputTranscript?.(msg.text);
      } else if (msg.type === 'toolCall' && Array.isArray(msg.functionCalls)) {
        callbacks.onToolCall?.(msg.functionCalls);
        for (const fc of msg.functionCalls) {
          if (fc?.name) {
            const action = executeDeviceAction(fc.name, fc.args || {});
            if (action) callbacks.onAction?.(action);
          }
        }
      } else if (msg.type === 'interrupted') {
        callbacks.onInterrupted?.();
      } else if (msg.type === 'turnComplete') {
        callbacks.onTurnComplete?.();
      } else if (msg.type === 'error') {
        callbacks.onError?.(msg.error || 'Live API error');
      }
    } catch {}
  };

  ws.onerror = () => {
    callbacks.onError?.('Ntibyashobotse guhuza na Live Voice kuri seriveri.');
  };

  ws.onclose = () => {
    isClosed = true;
    callbacks.onClose?.();
  };

  return {
    sendAudio: (audioBase64: string, mimeType = 'audio/pcm;rate=16000') => {
      sendPayload({ type: 'audio', data: audioBase64, mimeType });
    },
    sendVideoFrame: (videoBase64: string, mimeType = 'image/jpeg') => {
      sendPayload({ type: 'video', data: videoBase64, mimeType });
    },
    sendText: (text: string) => {
      if (text && text.trim()) {
        sendPayload({ type: 'text', text: text.trim() });
      }
    },
    sendToolResponse: (functionResponses: any[]) => {
      sendPayload({ type: 'toolResponse', functionResponses });
    },
    close: () => {
      isClosed = true;
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'close' }));
        }
        ws.close();
      } catch {}
    },
  };
}

function hasEmbeddedMcqOptions(text: string): boolean {
  const hasA = /(?:^|[\n\r]|[.?!;]\s+)\s*\(?A\)?[.):\-]\s+\S+/im.test(text);
  const hasB = /(?:^|[\n\r]|\s+)\(?B\)?[.):\-]\s+\S+/im.test(text);
  const hasC = /(?:^|[\n\r]|\s+)\(?C\)?[.):\-]\s+\S+/im.test(text);
  const hasD = /(?:^|[\n\r]|\s+)\(?D\)?[.):\-]\s+\S+/im.test(text);
  return hasA && hasB && hasC && hasD;
}

const EXPLICIT_IMAGE_COMMAND_PATTERNS: RegExp[] = [
  // English explicit commands: "generate an image of ...", "create a picture of ...", "draw a cat", "make me an illustration of ..."
  /\b(?:generate|create|draw|sketch|paint|render|illustrate|design|make(?:\s+me)?|produce|show(?:\s+me)?\s+(?:a|an)\s+(?:generated|ai))\s+(?:an?\s+|the\s+|some\s+)?(?:ai\s+|high[- ]res(?:olution)?\s+|realistic\s+|modern\s+|detailed\s+|beautiful\s+|simple\s+|colorful\s+|3d\s+|minimalist\s+){0,3}(?:image|images|photo|photos|picture|pictures|illustration|illustrations|drawing|artwork|wallpaper|poster|logo|diagram|topology\s+diagram)\b/i,
  // Direct verb draw/sketch/paint/illustrate followed by a noun (not "draw a conclusion" / "draw a chart in Python")
  /^\s*(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:draw|sketch|paint|illustrate)\s+(?:me\s+)?(?!a\s+conclusion|attention|a\s+comparison|a\s+line\s+between|up\s+a\s+plan|a\s+chart\s+in\s+|a\s+graph\s+in\s+|a\s+plot\s+in\s+)\S+/i,
  // Kinyarwanda explicit commands
  /\b(?:shushanya|nshushanyiriza|kora\s+ifoto|mpa\s+ifoto|mpereza\s+ifoto|kora\s+igishushanyo|nkorera\s+ifoto|nkorera\s+igishushanyo|shaka\s+ifoto\s+ya)\b/i,
  // French explicit commands
  /\b(?:g[ée]n[èe]re|cr[ée]e|dessine|illustre|fais(?:-moi)?|produis)\s+(?:un|une|des)\s+(?:image|photo|illustration|dessin|sch[ée]ma|affiche|logo)\b/i,
];

const EXPLICIT_DOC_EXPORT_PATTERN =
  /\b(?:create|generate|make|export|build|prepare|write|save)\s+(?:me\s+|us\s+)?(?:a\s+|an\s+)?(?:pdf|docx|word\s+(?:file|document)|pptx|powerpoint|presentation|excel|xlsx|spreadsheet)\b|\b(?:as|into|to)\s+(?:a\s+)?(?:pdf|docx|word\s+doc|pptx|excel|xlsx)\b/i;

const EXPLICIT_QUIZ_KEYWORD_PATTERN =
  /\b(?:mcqs?|multiple[- ]choice(?:\s+questions?)?|qcm|quizzes?|quiz\s+me|test\s+my\s+(?:knowledge|understanding)|examination|practice\s+questions?|answer\s+key|ibibazo\s+bya\s+mcq|ikizamini)\b/i;

export function extractExplicitImageClause(text: string): string | null {
  if (!text) return null;
  // Look for explicit co-requested image clause such as "and generate an image of ..."
  const match = text.match(
    /(?:\b(?:and|also|plus|hamwe\s+na|kandi|et|aussi)\s+)?((?:generate|create|draw|sketch|paint|render|illustrate|make\s+me|shushanya|kora\s+ifoto|mpa\s+ifoto|g[ée]n[èe]re|cr[ée]e|dessine)\s+(?:an?\s+|une?\s+|the\s+)?(?:[a-z0-9-]+\s+){0,2}(?:image|photo|picture|illustration|drawing|diagram|ifoto|igishushanyo)[^\n;]*)/i
  );
  if (match?.[1]) {
    return match[1].trim();
  }
  return null;
}

export function isImageGenerationRequest(text: string): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;

  // Never hijack explicit document exports (e.g., "Create a PDF containing 10 MCQs...")
  if (EXPLICIT_DOC_EXPORT_PATTERN.test(trimmed)) {
    return false;
  }

  // Never hijack pasted A/B/C/D multiple-choice questions (e.g. "C. To design images")
  if (hasEmbeddedMcqOptions(trimmed)) {
    return false;
  }

  // Never hijack quiz/exam/test prompts just because a word like "image" appears inside the text,
  // unless an explicit image-generation clause is present alongside it.
  if (EXPLICIT_QUIZ_KEYWORD_PATTERN.test(trimmed)) {
    return false;
  }

  // Never trigger on educational/explanatory questions asking ABOUT images ("What is an image tag?", "Explain image compression")
  if (
    /^\s*(?:what|why|how|when|where|which|who|explain|define|describe|compare|difference\s+between|sobanura|ni\s+iki|qu['’]?est[- ]ce|comment|pourquoi)\b/i.test(
      trimmed
    ) &&
    !/\b(?:and|also|plus)\s+(?:generate|create|draw|paint|illustrate)\s+(?:an?\s+)?(?:image|photo|picture|illustration|drawing)\b/i.test(
      trimmed
    )
  ) {
    return false;
  }

  return EXPLICIT_IMAGE_COMMAND_PATTERNS.some((pat) => pat.test(trimmed));
}

export function generateAIImage(prompt: string): string {
  const encodedPrompt = encodeURIComponent(createEnglishImagePrompt(prompt));
  return `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&nologo=true`;
}

export function cleanImagePrompt(text: string): string {
  return text
    .replace(/^(please\s+)?(generate|create|draw|make|shushanya|kora)\s+(an?\s+)?(image|photo|picture|ifoto|igishushanyo)?\s*(of|ya|rya)?\s*/i, '')
    .trim();
}

function createEnglishImagePrompt(text: string): string {
  const cleanedPrompt = cleanImagePrompt(text).toLowerCase();
  const translations: Record<string, string> = {
    'umusozi mwiza mu rwanda': 'breathtaking cinematic aerial view of the lush green rolling mountains of Rwanda with morning mist, terraced hills, vibrant nature',
    'umusozi': 'lush green mountain landscape',
    'imodoka nziza': 'sleek modern luxury sports car',
    'imodoka': 'modern car',
    'inka': 'a peaceful cow in a lush green meadow',
    'inzu': 'a beautiful traditional Rwandan home',
    'mu rwanda': 'in Rwanda',
    'mwiza': 'beautiful',
  };

  let translatedPrompt = cleanedPrompt;
  for (const [source, translation] of Object.entries(translations)) {
    translatedPrompt = translatedPrompt.replace(new RegExp(source, 'gi'), translation);
  }

  const containsKinyarwanda = /\b(umusozi|imodoka|inka|inzu|mwiza|rwanda|shushanya|ifoto|kora|ya|mu|muri)\b/i.test(cleanedPrompt);
  if (containsKinyarwanda) {
    const knownEnglish = Object.entries(translations)
      .filter(([source]) => cleanedPrompt.includes(source))
      .map(([, translation]) => translation)
      .join(', ');
    translatedPrompt = knownEnglish || 'a beautiful, richly detailed natural scene';
  }

  return `${translatedPrompt}, cinematic composition, photorealistic, ultra-detailed, 8k photography`;
}

export async function searchGoogleGrounded(query: string): Promise<{
  contextText: string;
  summary: string;
  searchQueries: string[];
  sources: GroundingSource[];
  groundedBy: string;
}> {
  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();

  try {
    const res = await fetchApiWithStaticFallback('/api/web-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, customApiKey, customApiKeys }),
    });
    if (!res.ok) {
      const errMessage = await readResponseErrorMessage(res, `Web search failed: HTTP ${res.status}`);
      throw new Error(errMessage);
    }
    const data = await res.json();
    return {
      contextText: typeof data.contextText === 'string' ? data.contextText : '',
      summary: typeof data.summary === 'string' ? data.summary : '',
      searchQueries: Array.isArray(data.searchQueries) ? data.searchQueries : [query],
      sources: Array.isArray(data.sources) ? data.sources : [],
      groundedBy: typeof data.groundedBy === 'string' ? data.groundedBy : 'search',
    };
  } catch (err: any) {
    throw new Error(err?.message || 'Google Search failed');
  }
}

export function compressImage(_file: any): Promise<any> { return Promise.resolve({ base64: "", mimeType: "" }); }
export function generateImagePrompt(text: string): Promise<string> { return Promise.resolve(createEnglishImagePrompt(text)); }
