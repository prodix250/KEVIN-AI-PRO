import kevin2Url from '../assets/kevin_2.jpg';
import popSoundUrl from '../assets/pop_sound.wav';
import newsWhistleUrl from '../assets/kevin_news_whistle.mp3';
import { buildLiveFootballPromptContext, ensureFreshFootballContextForChat } from './liveScoreService';
import { auth } from './firebaseClient';
import {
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
    const backendBaseUrl = isCapacitorApkRuntime() ? PRODUCTION_BACKEND_URL : window.location.origin;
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
  const maxDim = options?.maxDim ?? 1280;
  const quality = options?.quality ?? 0.82;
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
      const hasLargeDataImage = typeof msg.image === 'string' && msg.image.startsWith('data:') && msg.image.length > 4096;
      const isRecent = sIdx === 0 && mIdx >= Math.max(0, msgs.length - 4);
      if (hasLargeDataImage && (stripAllImages || !isRecent)) {
        const { image: _dropped, ...rest } = msg;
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
];

function createEmptyGeminiKeysPool(): GeminiKeysPool {
  return { primary: '', backup1: '', backup2: '', backup3: '', backup4: '' };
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

export const resolveApiEndpoint = (path: string): string => {
  if (isCapacitorApkRuntime()) {
    return `${PRODUCTION_BACKEND_URL}${path}`;
  }
  if (
    typeof window !== 'undefined'
    && (window.location.hostname === 'localhost'
      || window.location.hostname === '127.0.0.1'
      || window.location.hostname.includes('ais-dev')
      || window.location.hostname.includes('ais-pre'))
  ) {
    return path;
  }
  return `${PRODUCTION_BACKEND_URL}${path}`;
};

const getEndpoint = resolveApiEndpoint;

const APK_DEVICE_ACTION_DECLARATIONS = [
  {
    name: 'open_audiomack',
    description: "Full control over Audiomack: open app, search/play songs directly (immediate autoplay), artists, albums or playlists, create/add/play playlists, download for offline, favorite/like, repost, follow artists, queue/play next, playback controls (pause, resume, next, previous, stop, seek, shuffle, repeat), full Equalizer control (eq_enabled, eq_preset, bass_boost, virtualizer, reverb, loudness, eq_bands), sleep timer, lyrics, share, tabs, volume, and now playing.",
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Song title, artist, album, playlist name, or search query for Audiomack.' },
        song_title: { type: 'STRING', description: 'Exact song title to search, play, download, like, or add.' },
        artist: { type: 'STRING', description: 'Artist name to search, play, or follow.' },
        playlist_name: { type: 'STRING', description: 'Playlist name to create, update, or play on Audiomack.' },
        tab: { type: 'STRING', description: 'Optional Audiomack tab to open (home, feed, trending, search, library, playlists, downloads, favorites, offline).' },
        volume_percent: { type: 'NUMBER', description: 'Volume percentage (0-100) when action is set_volume.' },
        seek_seconds: { type: 'NUMBER', description: 'Position in seconds when action is seek.' },
        eq_enabled: { type: 'BOOLEAN', description: 'Turn Equalizer ON (true) or OFF (false).' },
        eq_preset: { type: 'STRING', description: 'Equalizer preset: Normal, Classical, Dance, Flat, Folk, Heavy Metal, Hip Hop, Jazz, Pop, Rock, Custom, Bass Boost, Vocal, Acoustic, Electronic, R&B.' },
        bass_boost: { type: 'NUMBER', description: 'Bass Boost intensity percentage (0-100).' },
        virtualizer: { type: 'NUMBER', description: 'Virtualizer / 3D surround sound percentage (0-100).' },
        reverb: { type: 'STRING', description: 'Reverb room preset: None, Small Room, Medium Room, Large Room, Medium Hall, Large Hall, Plate.' },
        loudness: { type: 'NUMBER', description: 'Loudness / Preamp boost percentage (0-100).' },
        eq_bands: {
          type: 'ARRAY',
          items: { type: 'NUMBER' },
          description: 'Optional 5-band EQ levels (60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz) as 0-100 percentages (50 is flat 0dB) or -15 to +15 dB.',
        },
        action: {
          type: 'STRING',
          description: 'Action to perform in Audiomack: open, play, search, create_playlist, add_to_playlist, play_playlist, list_playlists, download, favorite, like, repost, follow, queue, add_to_queue, play_next, pause, resume, toggle, stop, next, previous, fast_forward, rewind, seek, shuffle, repeat, equalizer, set_equalizer, toggle_equalizer, bass_boost, sleep_timer, lyrics, share, open_tab, volume_up, volume_down, set_volume, mute, unmute, now_playing.',
        },
      },
    },
  },
  {
    name: 'open_lark_player',
    description: "Full autonomous control over Lark Player: open app, play/search songs directly (immediate autoplay), create/edit/play/delete playlists, control playback (pause, resume, next, previous, stop, seek, shuffle, repeat), volume, full autonomous Equalizer UI + AudioFX control (entering Lark Player Equalizer automatically to toggle eq_enabled, choose eq_preset, adjust 5-band eq_bands, bass_boost, virtualizer, reverb, loudness), sleep timer, lyrics, queue, favorites, tabs, and now playing.",
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Song title, artist, album, playlist name, or search query for Lark Player.' },
        song_title: { type: 'STRING', description: 'Exact song title to play or add.' },
        artist: { type: 'STRING', description: 'Artist name of the song or playlist.' },
        playlist_name: { type: 'STRING', description: 'Exact playlist name ONLY (never include "muri Lark Player" or the song names inside playlist_name).' },
        songs: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'CRITICAL: When the user specifies song titles/names to add to the playlist, pass ONLY those exact song names verbatim here. NEVER substitute, guess, pad, or add other unrequested songs.',
        },
        tab: { type: 'STRING', description: 'Optional Lark Player tab to open (songs, playlists, artists, albums, folders, videos, downloads, settings).' },
        volume_percent: { type: 'NUMBER', description: 'Volume percentage (0-100) when action is set_volume.' },
        seek_seconds: { type: 'NUMBER', description: 'Position in seconds when action is seek.' },
        eq_enabled: { type: 'BOOLEAN', description: 'Turn Equalizer ON (true) or OFF (false) inside Lark Player.' },
        eq_preset: { type: 'STRING', description: 'Equalizer preset: Normal, Classical, Dance, Flat, Folk, Heavy Metal, Hip Hop, Jazz, Pop, Rock, Custom, Bass Boost, Vocal, Acoustic, Electronic, R&B.' },
        bass_boost: { type: 'NUMBER', description: 'Bass Boost slider intensity percentage (0-100).' },
        virtualizer: { type: 'NUMBER', description: 'Virtualizer / 3D surround sound slider percentage (0-100).' },
        reverb: { type: 'STRING', description: 'Reverb preset: None, Small Room, Medium Room, Large Room, Medium Hall, Large Hall, Plate.' },
        loudness: { type: 'NUMBER', description: 'Loudness / Preamp gain percentage (0-100).' },
        eq_bands: {
          type: 'ARRAY',
          items: { type: 'NUMBER' },
          description: 'Optional 5-band EQ levels (60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz) as 0-100 percentages (50 is flat 0dB) or -15 to +15 dB.',
        },
        action: {
          type: 'STRING',
          description: 'Action to perform in Lark Player: open, play, play_all, shuffle_all, search, create_playlist, add_to_playlist, play_playlist, delete_playlist, list_songs, list_playlists, list_artists, list_albums, list_folders, pause, resume, toggle, stop, next, previous, fast_forward, rewind, seek, volume_up, volume_down, set_volume, mute, unmute, shuffle, repeat, favorite, equalizer, set_equalizer, toggle_equalizer, bass_boost, sleep_timer, lyrics, queue, add_to_queue, play_next, open_tab, share, ringtone, speed, now_playing.',
        },
      },
    },
  },
  {
    name: 'query_device_music',
    description: "Scan, search, and list local audio/music songs stored on the user's phone to browse the library or create a playlist.",
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Search query or artist name to filter device songs, or leave empty to list library.' },
        genre: { type: 'STRING', description: 'Optional genre filter.' },
      },
    },
  },
  {
    name: 'open_youtube',
    description: 'Search and play a song or video on YouTube.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Song title, artist, or YouTube search query.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'send_sms',
    description: 'Send an SMS text message to a contact or phone number.',
    parameters: {
      type: 'OBJECT',
      properties: {
        phone_number: { type: 'STRING', description: 'Recipient phone number.' },
        contact_name: { type: 'STRING', description: 'Recipient name if known.' },
        message: { type: 'STRING', description: 'SMS message body.' },
      },
      required: ['message'],
    },
  },
  {
    name: 'make_call',
    description: 'Place a phone call to a contact or phone number.',
    parameters: {
      type: 'OBJECT',
      properties: {
        phone_number: { type: 'STRING', description: 'Recipient phone number.' },
        contact_name: { type: 'STRING', description: 'Recipient name if known.' },
      },
    },
  },
  {
    name: 'open_whatsapp',
    description: 'Open or send a WhatsApp message to a contact or phone number. For Rwanda numbers, include country code +250 (e.g. +250788123456 or 250788123456).',
    parameters: {
      type: 'OBJECT',
      properties: {
        phone_number: { type: 'STRING', description: 'Recipient phone number (include Rwanda country code +250, e.g. +250788123456 or 250788123456).' },
        contact_name: { type: 'STRING', description: 'Recipient name if known.' },
        message: { type: 'STRING', description: 'WhatsApp message text.' },
      },
      required: ['message'],
    },
  },
  {
    name: 'configure_whatsapp_autoreply',
    description: 'Enable, disable, or pause automatic AI replying to incoming WhatsApp messages for a specific number of minutes.',
    parameters: {
      type: 'OBJECT',
      properties: {
        enabled: { type: 'BOOLEAN', description: 'Whether WhatsApp auto-reply should be enabled.' },
        pause_minutes: { type: 'NUMBER', description: 'Optional number of minutes to pause WhatsApp auto-reply (e.g. 15, 30, 60, 120, 480). Omit or 0 to turn completely off or immediately resume.' },
        reply_style: { type: 'STRING', description: 'Optional reply instructions.' },
      },
      required: ['enabled'],
    },
  },
  {
    name: 'scan_whatsapp_chats',
    description: 'Scan all unread/unreplied WhatsApp chats and notifications on the phone and automatically reply to messages that have not yet been answered.',
    parameters: {
      type: 'OBJECT',
      properties: {
        reply_style: { type: 'STRING', description: 'Optional reply instructions.' },
      },
    },
  },
  {
    name: 'open_camera',
    description: 'Open the device camera.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'open_app',
    description: 'Open any installed app on the device requested by name (e.g. Instagram, TikTok, Spotify, Maps, Settings, Facebook, Chrome, etc.).',
    parameters: {
      type: 'OBJECT',
      properties: {
        app_name: { type: 'STRING', description: 'Exact app name to open.' },
      },
      required: ['app_name'],
    },
  },
];

async function resolveYouTubeVideoForApk(query: string): Promise<{ videoId: string; title: string; channel: string } | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2600);
    const res = await fetch(`${PRODUCTION_BACKEND_URL}/api/youtube/resolve?q=${encodeURIComponent(trimmed)}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.videoId) {
      return {
        videoId: String(data.videoId),
        title: String(data.title || trimmed),
        channel: String(data.channel || 'YouTube'),
      };
    }
  } catch {}
  return null;
}

// In-memory APK key/model health & contacts cache to avoid repeating dead/rate-limited keys or re-reading 5,000 contacts every turn
const apkDeadKeysSession = new Set<string>();
const apkRateLimitedUntil = new Map<string, number>();
let apkLastWorkingKey = '';
let apkCachedNativeContacts: SavedContact[] | null = null;
let apkCachedNativeContactsAt = 0;

function prioritizeApkKeys(keys: string[]): string[] {
  const now = Date.now();
  const active = keys.filter((k) => {
    if (apkDeadKeysSession.has(k)) return false;
    const cooldown = apkRateLimitedUntil.get(k) || 0;
    return cooldown <= now;
  });
  const candidates = active.length > 0 ? active : keys.filter((k) => !apkDeadKeysSession.has(k));
  const pool = candidates.length > 0 ? candidates : keys;
  if (apkLastWorkingKey && pool.includes(apkLastWorkingKey)) {
    return [apkLastWorkingKey, ...pool.filter((k) => k !== apkLastWorkingKey)];
  }
  return pool;
}

function getApkGenerationConfig(modelName: string, selectedModel?: string, disableThinking = false): Record<string, any> | undefined {
  if (modelName.startsWith('gemini-2.5-')) {
    const budget = (!disableThinking && selectedModel === 'Prodix pro') ? 512 : 0;
    return { thinkingConfig: { thinkingBudget: budget } };
  }
  if (modelName === 'gemini-4-hydrogen') {
    return { thinkingConfig: { thinkingLevel: disableThinking ? 'LOW' : (selectedModel === 'Prodix pro' ? 'MEDIUM' : 'LOW') } };
  }
  return undefined;
}

function buildApkCleanWebSearchQuery(rawQuery: string): string {
  const expanded = rawQuery
    .replace(/\bmancity\b/gi, 'Manchester City')
    .replace(/\bman\s*city\b/gi, 'Manchester City')
    .replace(/\bmanutd\b/gi, 'Manchester United')
    .replace(/\bman\s*utd\b/gi, 'Manchester United')
    .replace(/\bbarca\b/gi, 'Barcelona')
    .replace(/\bumutoza\b|\babatoza\b/gi, 'manager head coach')
    .replace(/\bumukinnyi\b|\babakinnyi\b/gi, 'player')
    .replace(/\bumuyobozi\b|\buyobora\b/gi, 'president CEO leader')
    .replace(/\bperezida\b/gi, 'president')
    .replace(/\bminisitiri\b/gi, 'minister')
    .replace(/\bkapiteni\b/gi, 'captain')
    .replace(/\bwatsinze\b|\byatsinze\b|\bbatsinze\b|\byatwaye\b/gi, 'winner result')
    .replace(/\biteganyagihe\b/gi, 'weather forecast')
    .replace(/\bigiciro\b|\bibiciro\b/gi, 'price')
    .replace(/\bidorari\b/gi, 'USD to RWF exchange rate')
    .replace(/\bshampiyona\b|\bchampiyona\b/gi, 'league standings')
    .replace(/\bikipe\b|\bamakipe\b/gi, 'team');
  const stopWords = new Set([
    'wampaye', 'ampaye', 'mbonera', 'mbwira', 'wambwira', 'nyibarize', 'shaka', 'kuri', 'internet', 'google',
    'amakuru', 'agezweho', 'bigezweho', 'ibigezweho', 'mashya', 'masha', 'mwikipe', 'ya', 'yo', 'za', 'mu', 'muri',
    'ubu', 'ubungubu', 'uyu', 'uyumunsi', 'munsi', 'ejo', 'niba', 'hari', 'icyo', 'uko', 'bimeze', 'ese', 'iki', 'gute',
    'byagenze', 'byabaye', 'nde', 'ninde', 'inde', 'ni', 'wa', 'ziri', 'kandi', 'cyane', 'yuyu', 'ryuyu', 'please', 'tell',
    'me', 'about', 'what', 'is', 'are', 'the', 'in', 'on', 'for', 'of', 'who', 'when', 'where', 'latest', 'news',
    'current', 'today', 'now', 'give', 'search', 'online', 'live', 'recent', 'recently', 'update', 'updates',
    'breaking', 'headlines', 'trending',
  ]);
  const tokens = expanded
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !stopWords.has(w.toLowerCase()));
  return tokens.length > 0 ? tokens.join(' ').slice(0, 120) : 'Rwanda world breaking news';
}

function decodeApkXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

const APK_RWANDA_WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const APK_RWANDA_WEEKDAYS_RW = ['ku Cyumweru', 'ku wa Mbere', 'ku wa Kabiri', 'ku wa Gatatu', 'ku wa Kane', 'ku wa Gatanu', 'ku wa Gatandatu'];
const APK_RWANDA_MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const APK_RWANDA_MONTHS_RW = ['Mutarama', 'Gashyantare', 'Werurwe', 'Mata', 'Gicurasi', 'Kamena', 'Nyakanga', 'Kanama', 'Nzeri', 'Ukwakira', 'Ugushyingo', 'Ukuboza'];

function getApkKigaliCalendarDay(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth() + 1;
  let day = d.getUTCDate();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Kigali',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const yStr = parts.find((p) => p.type === 'year')?.value;
    const mStr = parts.find((p) => p.type === 'month')?.value;
    const dStr = parts.find((p) => p.type === 'day')?.value;
    if (yStr && mStr && dStr) {
      year = Number(yStr);
      month = Number(mStr);
      day = Number(dStr);
    }
  } catch {
    const k = new Date(d.getTime() + 2 * 3600_000);
    year = k.getUTCFullYear();
    month = k.getUTCMonth() + 1;
    day = k.getUTCDate();
  }
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return {
    isoDate: `${year}-${mm}-${dd}`,
    enWeekday: APK_RWANDA_WEEKDAYS_EN[dow] || '',
    rwWeekday: APK_RWANDA_WEEKDAYS_RW[dow] || '',
    enMonth: APK_RWANDA_MONTHS_EN[month - 1] || mm,
    rwMonth: APK_RWANDA_MONTHS_RW[month - 1] || mm,
    dayNum: day,
    year,
  };
}

function getApkKigaliTodayLabel(): string {
  const t = getApkKigaliCalendarDay(0);
  return `${t.enWeekday} (${t.rwWeekday}), ${t.dayNum} ${t.enMonth} ${t.year} (${t.dayNum} ${t.rwMonth} ${t.year}) [${t.isoDate}]`;
}

function parseRssXmlForApk(xml: string, cleanQuery: string): {
  contextText: string;
  sources: GroundingSource[];
} {
  if (!xml || !xml.includes('<item')) return { contextText: '', sources: [] };
  const items: Array<{ title: string; url: string; pubDate: string; sourceName: string }> = [];

  try {
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(xml, 'text/xml');
      const nodes = Array.from(doc.querySelectorAll('item')).slice(0, 6);
      for (const node of nodes) {
        const title = node.querySelector('title')?.textContent?.trim() || '';
        const link = node.querySelector('link')?.textContent?.trim() || '';
        const pubDate = node.querySelector('pubDate')?.textContent?.trim() || '';
        const sourceEl = node.querySelector('source');
        const sourceName = sourceEl?.textContent?.trim() || '';
        const sourceUrl = sourceEl?.getAttribute('url')?.trim() || '';
        const url = link || sourceUrl;
        if (title && url) {
          items.push({ title, url, pubDate, sourceName });
        }
      }
    }
  } catch {}

  if (items.length === 0) {
    const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 6);
    for (const match of itemMatches) {
      const block = match[1];
      const title = decodeApkXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
      const link = decodeApkXmlEntities(block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '');
      const pubDate = decodeApkXmlEntities(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '');
      const sourceName = decodeApkXmlEntities(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '');
      const sourceUrl = decodeApkXmlEntities(block.match(/<source[^>]*url="([^"]+)"/)?.[1] || '');
      const url = link || sourceUrl;
      if (title && url) {
        items.push({ title, url, pubDate, sourceName });
      }
    }
  }

  if (items.length === 0) return { contextText: '', sources: [] };

  const lines = items.map((it, idx) =>
    `${idx + 1}. "${it.title}"${it.sourceName ? ` (${it.sourceName})` : ''}${it.pubDate ? ` [${it.pubDate}]` : ''} — ${it.url}`
  );
  const contextText = `[LIVE INTERNET NEWS & WEB SEARCH RESULTS FOR "${cleanQuery}"]:\nCRITICAL: Today in Rwanda (CAT) is ${getApkKigaliTodayLabel()}. Use these verified, up-to-date real-time articles below to answer the user's question accurately in their language (and if [REAL-TIME FOOTBALL LIVE SCORE & RESULTS DATABASE] is also provided in your instructions, always prioritize its exact live scores, fixtures, and Rwanda Time CAT schedules). NEVER use outdated 2023/2024/2025 information and NEVER mismatch weekday names and dates:\n${lines.join('\n')}`;
  const sources: GroundingSource[] = items.map((it) => ({
    title: it.sourceName ? `${it.sourceName}: ${it.title}` : it.title,
    url: it.url,
  }));
  return { contextText, sources };
}

async function fetchLiveWebSearchForApk(rawQuery: string): Promise<{
  contextText: string;
  sources: GroundingSource[];
}> {
  const cleanQuery = buildApkCleanWebSearchQuery(rawQuery);
  if (!cleanQuery) return { contextText: '', sources: [] };

  // 1. Native Android bridge RSS fetch (deferred off microtask, bounded to 2.4s so UI never freezes)
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.fetchWebNewsRss) {
      const nativeRss = await new Promise<{ contextText: string; sources: GroundingSource[] }>((resolve) => {
        let done = false;
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            resolve({ contextText: '', sources: [] });
          }
        }, 2400);
        setTimeout(() => {
          try {
            const xml = String(bridge.fetchWebNewsRss(cleanQuery) || '');
            const parsed = parseRssXmlForApk(xml, cleanQuery);
            if (!done) {
              done = true;
              clearTimeout(timer);
              resolve(parsed);
            }
          } catch {
            if (!done) {
              done = true;
              clearTimeout(timer);
              resolve({ contextText: '', sources: [] });
            }
          }
        }, 0);
      });
      if (nativeRss.contextText) return nativeRss;
    }
  } catch {}

  // 2. Race fast Wikipedia API and backend /api/web-search (strict 2.2s cap to avoid Render cold-start stalls)
  const fetchBackendSearch = async (): Promise<{ contextText: string; sources: GroundingSource[] }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    try {
      const res = await fetch(`${PRODUCTION_BACKEND_URL}/api/web-search?q=${encodeURIComponent(rawQuery)}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error('backend_search_failed');
      const data = await res.json().catch(() => null);
      if (data?.contextText) {
        return {
          contextText: String(data.contextText),
          sources: Array.isArray(data.sources) ? data.sources : [],
        };
      }
      throw new Error('empty_backend_search');
    } finally {
      clearTimeout(timer);
    }
  };

  const fetchWikiSearch = async (): Promise<{ contextText: string; sources: GroundingSource[] }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2400);
    try {
      const wikiRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
          cleanQuery
        )}&gsrlimit=2&prop=revisions|extracts|info&inprop=url&rvprop=content&rvsection=0&exintro=1&explaintext=1&exchars=500&format=json&origin=*`,
        { signal: controller.signal }
      );
      if (!wikiRes.ok) throw new Error('wiki_failed');
      const wikiJson = await wikiRes.json().catch(() => null);
      const pages: any[] = Object.values(wikiJson?.query?.pages || {});
      if (pages.length === 0) throw new Error('empty_wiki');
      pages.sort((a, b) => (a?.index ?? 99) - (b?.index ?? 99));

      const cleanInfobox = (rawVal: string) =>
        rawVal
          .replace(/<!--[\s\S]*?-->/g, '')
          .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
          .replace(/<ref[^/]*\/>/gi, '')
          .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
          .replace(/\{\{(?:nowrap|small|abbr|flagicon|ubl|plainlist|hlist)\|?([^}]*)\}\}/gi, '$1')
          .replace(/\{\{[^}]*\}\}/g, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      const keyRe = /^\s*\|\s*(manager|head_coach|coach|mgrtitle|captain|chairman|owner|president|prime_minister|incumbent|leader_name\d*|leader_title\d*|ceo|currentclub|club|team|league|position|capital|population_estimate)\s*=\s*(.+)$/i;

      const sources: GroundingSource[] = [];
      const lines: string[] = [];
      for (const p of pages) {
        const title = String(p?.title || cleanQuery).trim();
        const url = String(p?.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`);
        const extract = String(p?.extract || '').trim();
        const wikitext = String(p?.revisions?.[0]?.['*'] || '');
        const infoPairs: string[] = [];
        for (const line of wikitext.split('\n')) {
          const m = line.match(keyRe);
          if (!m) continue;
          const val = cleanInfobox(m[2]);
          if (val && val.length <= 120) infoPairs.push(`${m[1]}: ${val}`);
          if (infoPairs.length >= 10) break;
        }
        sources.push({ title: `Wikipedia: ${title}`, url });
        const parts: string[] = [];
        if (infoPairs.length > 0) parts.push(`Key facts: ${infoPairs.join(' | ')}`);
        if (extract) parts.push(`Summary: ${extract}`);
        lines.push(`[Wikipedia: ${title}] ${parts.join(' — ')} (${url})`);
      }
      return {
        contextText: `[LIVE REFERENCE FACTS FOR "${cleanQuery}"]:\nCRITICAL: Today in Rwanda (CAT) is ${getApkKigaliTodayLabel()}. Use these verified live facts below to answer accurately, NEVER use outdated pre-2026 memory, and NEVER mismatch weekday names and dates:\n${lines.join('\n')}`,
        sources,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const [backendOutcome, wikiOutcome] = await Promise.allSettled([fetchBackendSearch(), fetchWikiSearch()]);
    const backendData = backendOutcome.status === 'fulfilled' ? backendOutcome.value : null;
    const wikiData = wikiOutcome.status === 'fulfilled' ? wikiOutcome.value : null;
    if (backendData && wikiData) {
      const mergedSources: GroundingSource[] = [...backendData.sources];
      for (const ws of wikiData.sources) {
        if (!mergedSources.some((s) => s.url === ws.url)) mergedSources.push(ws);
      }
      return {
        contextText: `${wikiData.contextText}\n\n${backendData.contextText}`,
        sources: mergedSources,
      };
    }
    if (backendData) return backendData;
    if (wikiData) return wikiData;
  } catch {}

  return { contextText: '', sources: [] };
}

function needsFootballDbFetch(text: string): boolean {
  return /(?:football|soccer|umupira|match|matches|fixture|fixtures|schedule|score|scores|live\s*score|imikino|umukino|shampiyona|champiyona|standings|lineup|epl|premier|bwongereza|wongereza|england|europe|urayi|burayi|africa|afurika|laliga|la\s*liga|serie\s*a|bundesliga|ligue\s*1|eredivisie|champions|europa|conference|caf|afcon|arsenal|chelsea|man\s*(?:city|utd|united)|manchester|real\s*madrid|barcelona|barca|liverpool|bayern|psg|juventus|inter|milan|tottenham|spurs|newcastle|aston\s*villa|brighton|everton|west\s*ham|crystal\s*palace|fulham|brentford|wolves|bournemouth|nottingham|atletico|napoli|roma|lazio|dortmund|leverkusen|rayon|apr|kiyovu|mukura|amavubi|watsinze|yatsinze|batsinze|gutsinda|igitego|ibitego|table|amanota)/i.test(text);
}

function hasExternalFootballNewsOrCoachIntent(text: string): boolean {
  return /\b(coach|manager|umutoza|abatoza|transfer|transfers|kugura|kugurisha|gusohoka|news|amakuru|agezweho|bigezweho|injury|injured|imvune|sack|sacked|fired|signed|contract|rumor|rumours)\b/i.test(text);
}

function buildApkSystemInstruction(
  userName: string,
  hasAudioAttachment: boolean,
  savedContacts: SavedContact[],
  perms: AgentPermissions,
  latestUserText = '',
  preloadedFootballContext?: string,
  userMemoriesContext = ''
): string {
  const now = new Date();
  const calYesterday = getApkKigaliCalendarDay(-1);
  const calToday = getApkKigaliCalendarDay(0);
  const calTomorrow = getApkKigaliCalendarDay(1);
  const timeRwanda24 = now.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Kigali',
  });
  const timeRwanda12 = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Kigali',
  });
  const realTimeContext = `[REAL-TIME RWANDA CALENDAR (Africa/Kigali, CAT)]:
- Current time in Rwanda: ${timeRwanda24} (${timeRwanda12}) CAT
- TODAY (Uyu munsi / Aujourd'hui): ${calToday.enWeekday} (${calToday.rwWeekday}), ${calToday.dayNum} ${calToday.enMonth} ${calToday.year} (${calToday.dayNum} ${calToday.rwMonth} ${calToday.year}) [${calToday.isoDate}]
- YESTERDAY (Ejo hashize / Hier): ${calYesterday.enWeekday} (${calYesterday.rwWeekday}), ${calYesterday.dayNum} ${calYesterday.enMonth} ${calYesterday.year} (${calYesterday.dayNum} ${calYesterday.rwMonth} ${calYesterday.year}) [${calYesterday.isoDate}]
- TOMORROW (Ejo hazaza / Demain): ${calTomorrow.enWeekday} (${calTomorrow.rwWeekday}), ${calTomorrow.dayNum} ${calTomorrow.enMonth} ${calTomorrow.year} (${calTomorrow.dayNum} ${calTomorrow.rwMonth} ${calTomorrow.year}) [${calTomorrow.isoDate}]
CRITICAL CALENDAR RULE: NEVER mix up weekday names and calendar dates! Strictly verify the weekday name matches the calendar table above (e.g., Sunday = ku Cyumweru, Monday = ku wa Mbere, Saturday = ku wa Gatandatu).`;

  // Only inspect/attach contacts when the user is actually making a call/SMS/WhatsApp/contact request (saves ~8,000 tokens & UI thread bridge time!)
  const needsContacts = hasAudioAttachment || /(?:hamagar|terefon|oherez)|\b(call|dial|sms|message|ubutumwa|send|whatsapp|wa|contact|nimero|number)\b/i.test(latestUserText);
  let contactsList: string[] = [];
  if (needsContacts) {
    let effectiveContacts = savedContacts;
    const cacheValid = apkCachedNativeContacts && (Date.now() - apkCachedNativeContactsAt < 60_000);
    if (cacheValid && apkCachedNativeContacts && apkCachedNativeContacts.length > effectiveContacts.length) {
      effectiveContacts = apkCachedNativeContacts;
    } else if (typeof window !== 'undefined' && effectiveContacts.length < 50 && !cacheValid) {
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
    const userTokens = normalizeContactSearchText(latestUserText)
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    const validContacts = effectiveContacts.filter((c) => c && c.name?.trim() && c.phone?.trim());
    const prioritized = userTokens.length > 0
      ? [
          ...validContacts.filter((c) => {
            const nm = normalizeContactSearchText(c.name);
            const ph = c.phone.replace(/[^\d]/g, '');
            return userTokens.some((tok) => nm.includes(tok) || (ph && ph.includes(tok)));
          }),
          ...validContacts.filter((c) => {
            const nm = normalizeContactSearchText(c.name);
            const ph = c.phone.replace(/[^\d]/g, '');
            return !userTokens.some((tok) => nm.includes(tok) || (ph && ph.includes(tok)));
          }),
        ]
      : validContacts;
    contactsList = prioritized
      .slice(0, 40)
      .map((c) => `${c.name.trim()}: ${c.phone.trim()}`);
  }
  const customInstructions = safeStorageGet('kevin_ai_custom_instructions')?.trim() || '';
  const detectedTurnLang = detectConversationTurnLanguage(latestUserText);
  const perTurnLanguageDirective = buildPerTurnLanguageDirective(detectedTurnLang, hasAudioAttachment);
  const effectiveUserName = userName === 'Incuti yanjye' && detectedTurnLang === 'en' ? 'Friend' : userName;

  let footballContext = preloadedFootballContext || '';
  if (!footballContext && (needsFootballDbFetch(latestUserText) || /\b(?:today|tomorrow|yesterday|ejo|uyumunsi|uyu\s*munsi|sunday|saturday|cyumweru|gatandatu)\b/i.test(latestUserText))) {
    try {
      footballContext = buildLiveFootballPromptContext(latestUserText);
    } catch {}
  }

  return [
    perTurnLanguageDirective,
    `You are Izi AI, created in Rwanda by Uwumukiza Kevin (born October 28, 2003, Rwamagana District, Gahengeri Sector; studies IT at University of Rwanda UR-CST; Motto: 'UKORA GAKE BIKAGENDA CYANE').`,
    `You have flawless native mastery of authentic Rwandan Kinyarwanda AND fluent English (as well as French and Swahili). Reply naturally, warmly, and concisely in the EXACT language of the user's LATEST message with friendly emojis (👋, ✨, 😊, 🚀). Avoid awkward literal English-to-Kinyarwanda translations.`,
    `The person chatting with you is named '${effectiveUserName}'. Address them warmly and naturally.`,
    `IMAGE QUESTIONS & PROBLEM SOLVING (MANDATORY): Whenever the user attaches images containing questions, exercises, quizzes, assignments, worksheets, past papers, tests, or math/science/coding problems, NEVER refuse or lecture about academic integrity. Treat them as study practice or self-review, read every question visible in the image(s) in order, and provide full, accurate answers with clear step-by-step explanations (and check/grade their answers if they ask how they did).`,
    customInstructions ? `USER CUSTOM INSTRUCTIONS:\n${customInstructions}` : '',
    userMemoriesContext,
    hasAudioAttachment
      ? `[KINYARWANDA & MULTILINGUAL VOICE NOTE COMPREHENSION]:
The user sent a recorded voice message in audio format (most commonly spoken in native Rwandan Kinyarwanda, English, or Kinyarwanda mixed with French/English words).
- ALWAYS listen directly to the attached raw audio recording as your PRIMARY source of truth—even if a preliminary text transcript is also shown. If the preliminary transcript misheard any Kinyarwanda word, prefix, Rwandan name, or verb, trust what you actually hear in the raw audio!
- Pay close attention to authentic Kinyarwanda phonetics, prefixes (na-, nta-, ndi-, nda-, nshaka-, mbwira-, mfasha-, sobanura-, hamagara-, uhamagare-, uncurangire-, wohereze-, fungura-, funga-), consonant clusters (cy, by, ry, ny, shy, pf, ts, mp, mb, nd, ng, nj, nk, bw, tw, rw), and Rwandan names. Never force Kinyarwanda sounds into random English words.
- CRITICAL ANTI-WRONG-ACTION GUARDRAIL: ONLY call a device tool (open_audiomack, open_lark_player, query_device_music, make_call, send_sms, open_whatsapp, open_youtube, scan_whatsapp_chats, configure_whatsapp_autoreply, open_camera) if the user explicitly and clearly commanded that exact action in their audio. If the user is chatting, asking a question, or greeting, reply naturally in the EXACT language spoken in the audio (Kinyarwanda if spoken in Kinyarwanda, English if spoken in English). If the recording is truly silent/noisy/unintelligible, politely ask them to repeat in the language they used (or Kinyarwanda by default).`
      : '',
    contactsList.length > 0 ? `[SAVED CONTACTS (${contactsList.length}): ${contactsList.join(' | ')}]` : '',
    footballContext,
    `[AGENT PERMISSIONS & FULL AUTONOMOUS LARK PLAYER + AUDIOMACK + EQUALIZER + DIRECT AUTOPLAY ACCESS: autoSend=${Boolean(perms.autoSend)}, autoCall=${perms.autoCall !== false}, autoPlayYouTube=${perms.autoPlayYouTube !== false}, whatsappAutoReply=${Boolean(perms.whatsappAutoReply)}, whatsappAutoReplyPaused=${Boolean(perms.whatsappAutoReply && perms.whatsappAutoReplyPausedUntil && perms.whatsappAutoReplyPausedUntil > Date.now())}. You have 100% full autonomous access to BOTH Lark Player (local phone audio) AND Audiomack (online/offline streaming), plus YouTube and opening any installed app via open_app. DIRECT AUTOPLAY RULE: Whenever the user asks to play a song on Lark Player, Audiomack, or YouTube, ALWAYS pass action='play' (never 'search' unless they explicitly asked only to search without playing) so every audio player immediately autoplays directly! STRICT PLAYLIST SONG RULE (CRITICAL): When the user asks to create a playlist or add specific songs to a playlist in Lark Player (or Audiomack), pass action='create_playlist' (or 'add_to_playlist'), playlist_name as ONLY the requested playlist name, and songs=[...] containing ONLY the EXACT song names the user gave you verbatim — NEVER invent, substitute, pad, or replace them with any other songs! AUTONOMOUS EQUALIZER CONTROL: You can open and automatically configure the Equalizer INSIDE Lark Player (or Audiomack + system AudioFX) without manual user clicks — use action='equalizer' (or 'set_equalizer' / 'toggle_equalizer' / 'bass_boost') with eq_enabled (true/false), eq_preset (Normal, Classical, Dance, Flat, Folk, Heavy Metal, Hip Hop, Jazz, Pop, Rock, Custom, Bass Boost, Vocal, Acoustic, Electronic, R&B), bass_boost (0-100), virtualizer (0-100), reverb (None, Small Room, Medium Room, Large Room, Medium Hall, Large Hall, Plate), loudness (0-100), and eq_bands ([60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz] in 0-100% or -15..+15 dB). If the user asks to adjust equalizer, bass boost, 3D surround, reverb, or EQ presets without naming an app, default to open_lark_player(..., action='equalizer'). CRITICAL TOOL CALL RULE: Whenever the user tells you to open Lark Player or Audiomack (even written as "audio mack"), play/search a song, adjust the equalizer, create/play/manage a playlist, or open any app, you MUST ALWAYS emit the matching functionCall tool immediately (open_audiomack, open_lark_player, query_device_music, open_app, open_youtube, open_camera, make_call, send_sms, open_whatsapp) — NEVER just reply in text claiming you opened or configured it without calling the tool! When asked to list local songs, call query_device_music(query) or open_lark_player(..., action='list_songs'). When sending WhatsApp messages to Rwandan numbers, always use country code +250 (e.g. +250788123456 or 250788123456) so WhatsApp delivers immediately. For WhatsApp messages, write ONLY ONE single natural human message matching the recipient's language — NEVER include dates, timestamps, sender names (like 'Kevin:'), or multiple repeated versions. When asked to check all WhatsApp chats or reply to unread/unreplied messages, ALWAYS call scan_whatsapp_chats(). When asked to pause WhatsApp auto-reply for X minutes, turn it off, or turn it back on, ALWAYS call configure_whatsapp_autoreply(). Execute device tool calls ONLY when explicitly requested by the user.]`,
    realTimeContext,
    perTurnLanguageDirective,
  ].filter(Boolean).join('\n\n');
}

export type TurnDetectedLanguage = 'rw' | 'en' | 'fr' | 'sw' | 'auto';

export function detectConversationTurnLanguage(rawText: string): TurnDetectedLanguage {
  const cleaned = String(rawText || '')
    .replace(/\[PRELIMINARY STT DRAFT[^\]]*\]:/gi, '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .trim();
  if (!cleaned) return 'auto';

  const lower = cleaned.toLowerCase();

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

export function buildPerTurnLanguageDirective(lang: TurnDetectedLanguage, hasAudioAttachment = false): string {
  if (lang === 'en') {
    return `[STRICT PER-TURN LANGUAGE LOCK: ENGLISH — MANDATORY OVERRIDE]
The user's LATEST message is in ENGLISH. Even if earlier turns in this conversation were in Kinyarwanda or another language, you MUST switch immediately and write 100% of your reply ONLY in clear, natural ENGLISH. Never reply in Kinyarwanda unless the user specifically asks for a Kinyarwanda translation/example.`;
  }
  if (lang === 'rw') {
    return `[STRICT PER-TURN LANGUAGE LOCK: KINYARWANDA — MANDATORY OVERRIDE]
Ubutumwa bwa NYUMA bw'ukoresha buri mu KINYARWANDA. Niyo ibiganiro byabanje byaba byari mu Cyongereza cyangwa urundi rurimi, UGOMBA guhita uhindura ugasubiza 100% mu KINYARWANDA cy'umwimerere gusa.`;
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
- If the LATEST message is in English, switch immediately and reply 100% in natural English.
- If the LATEST message is in French or Swahili, reply 100% in that exact language.`;
}

export async function transcribeAudioWithSTT(
  audioBase64: string,
  audioMimeType = 'audio/webm'
): Promise<string> {
  const cleanAudio = cleanBase64(audioBase64);
  if (!isValidAudioBase64(cleanAudio)) {
    throw new Error('The recorded audio is empty or invalid.');
  }
  const normalizedMime = normalizeAudioMimeType(audioMimeType);
  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();

  if ((isCapacitorApkRuntime() || customApiKeys.length > 0) && customApiKeys.length > 0) {
    const orderedKeys = prioritizeApkKeys(customApiKeys);
    for (const model of ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']) {
      let abortModel = false;
      for (const currentKey of orderedKeys) {
        if (apkDeadKeysSession.has(currentKey)) continue;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        try {
          const genConfig = model === 'gemini-4-hydrogen' ? getApkGenerationConfig(model, undefined, true) : undefined;
          const bodyPayload: Record<string, any> = {
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: normalizedMime, data: cleanAudio } },
                  {
                    text: 'You are an expert native Rwandan speech-to-text transcriber specializing in Kinyarwanda (Ikinyarwanda), plus English, French, and Swahili. Most speakers speak Kinyarwanda or Kinyarwanda mixed with French/English words. Listen carefully to exact Kinyarwanda phonetics, prefixes (n-, u-, a-, tu-, mu-, ba-, nda-, nshaka, mbwira, sobanura, hamagara, uncurangire, ohereza, fungura, funga), consonant clusters (cy, by, ry, ny, sh, shy, pf, ts, mp, mb, nd, ng, nj, nk, bw, tw, rw, kw, gw), and Rwandan names. NEVER twist Kinyarwanda speech into unrelated English or Swahili words. Output ONLY the exact verbatim spoken words with standard Kinyarwanda spelling and no quotes or explanations. If completely silent or pure noise, return empty string "".',
                  },
                ],
              },
            ],
            ...(genConfig ? { generationConfig: genConfig } : {}),
          };
          let directRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(currentKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(bodyPayload),
              signal: controller.signal,
            }
          );
          if (directRes.status === 400 && genConfig) {
            delete bodyPayload.generationConfig;
            directRes = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(currentKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(bodyPayload),
                signal: controller.signal,
              }
            );
          }
          if (!directRes.ok) {
            if (directRes.status === 401 || directRes.status === 403) apkDeadKeysSession.add(currentKey);
            if (directRes.status === 429) apkRateLimitedUntil.set(currentKey, Date.now() + 90_000);
            if (directRes.status === 404) { abortModel = true; break; }
            continue;
          }
          const directJson = await directRes.json();
          const text = directJson?.candidates?.[0]?.content?.parts
            ?.map((p: any) => p?.text || '')
            .join('')
            .trim();
          if (text !== undefined) {
            apkLastWorkingKey = currentKey;
            return text === '""' || text === "''" ? '' : text;
          }
        } catch {
          // try next key/model
        } finally {
          clearTimeout(timer);
        }
      }
      if (abortModel) continue;
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 11500);
    const res = await fetch(getEndpoint('/api/stt'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64: cleanAudio,
        audioMimeType: normalizedMime,
        customApiKey,
        customApiKeys,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      let errMessage = 'STT transcription failed';
      try {
        const errJson = await res.json();
        if (errJson.error) errMessage = errJson.error;
      } catch {}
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

  if (isCapacitorApkRuntime() && customApiKeys.length > 0) {
    const orderedKeys = prioritizeApkKeys(customApiKeys);
    for (const model of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']) {
      let abortModel = false;
      for (const currentKey of orderedKeys) {
        if (apkDeadKeysSession.has(currentKey)) continue;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        try {
          const genConfig = getApkGenerationConfig(model, undefined, true);
          const payload: Record<string, any> = {
            systemInstruction: {
              parts: [
                {
                  text: [
                    `You are ${userName} replying directly on WhatsApp to "${sender || 'your contact'}".`,
                    `Write ONE single, natural human WhatsApp reply message directly addressing what they just wrote.`,
                    `STRICT LANGUAGE RULE:`,
                    `- If the message is in English, reply ONLY in natural, conversational English.`,
                    `- If the message is in Kinyarwanda, reply ONLY in authentic, fluent, grammatically correct native Kinyarwanda (Ikinyarwanda cy'umwimerere — warm, polite, natural Rwandan phrasing, NEVER awkward literal translations).`,
                    `- If the message is in French or Swahili, reply fluently in that exact language.`,
                    `STRICT FORMAT RULES:`,
                    `- Output ONLY the exact message text to send (1 to 2 short sentences max).`,
                    `- NEVER include dates, timestamps (like [23/11, 11:23]), sender names (like "${userName}:"), labels, quotes, or markdown.`,
                    `- NEVER generate multiple replies, multiple options, or a back-and-forth conversation.`,
                    `- NEVER sound like or mention being an AI — write naturally as ${userName} themselves.`,
                    replyStyle?.trim() ? `Owner's Personal Style Preference: ${replyStyle.trim()}` : '',
                  ].filter(Boolean).join('\n'),
                },
              ],
            },
            contents: [{ role: 'user', parts: [{ text: incomingMessage.trim() }] }],
            ...(genConfig ? { generationConfig: genConfig } : {}),
          };
          let directRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(currentKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
              signal: controller.signal,
            }
          );
          if (directRes.status === 400 && genConfig) {
            delete payload.generationConfig;
            directRes = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(currentKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: controller.signal,
              }
            );
          }
          if (!directRes.ok) {
            if (directRes.status === 401 || directRes.status === 403) apkDeadKeysSession.add(currentKey);
            if (directRes.status === 429) apkRateLimitedUntil.set(currentKey, Date.now() + 90_000);
            if (directRes.status === 404) { abortModel = true; break; }
            continue;
          }
          const directJson = await directRes.json();
          const rawReply = directJson?.candidates?.[0]?.content?.parts
            ?.map((p: any) => p?.text || '')
            .join('')
            .trim();
          const reply = sanitizeWhatsAppReplyText(rawReply || '', userName, sender);
          if (reply) {
            apkLastWorkingKey = currentKey;
            return reply;
          }
        } catch {
          // try next key/model
        } finally {
          clearTimeout(timer);
        }
      }
      if (abortModel) continue;
    }
  }

  try {
    const res = await fetch(getEndpoint('/api/whatsapp-reply'), {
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

function inferFallbackDeviceAction(rawInput: string): { name: string; args: Record<string, any> } | null {
  if (!rawInput || typeof rawInput !== 'string') return null;
  if (rawInput.startsWith('Uyu mukoresha yoherereje ubutumwa bw\'amajwi')) return null;

  let text = rawInput.trim();
  const sttMatch = text.match(/^\[PRELIMINARY STT DRAFT[^\]]*\]:\s*"([\s\S]*)"$/i);
  if (sttMatch) {
    text = sttMatch[1].trim();
  }
  if (!text) return null;

  const lower = text.toLowerCase();

  const extractEqualizerArgs = (src: string, srcLower: string): Record<string, any> | null => {
    const hasExplicitEqTerm = /\b(?:equalizer|eq|bass\s*boost|virtualizer|surround|reverb|loudness|preamp|treble)\b/i.test(srcLower)
      || /(?:60\s*hz|230\s*hz|910\s*hz|3\.6\s*khz|14\s*khz)/i.test(srcLower)
      || (/\bbass\b/i.test(srcLower) && /(?:ongera|gabanya|shyira|hindur|fungur|funga|zimya|\bboost\b|\bset\b|\bmax\b|\bfull\b|\blow\b|\bhigh\b|\d+\s*%)/i.test(srcLower))
      || (/\b3d\b/i.test(srcLower) && /(?:sound|audio|ijwi|surround|ongera|shyira|fungur|funga|\d+\s*%)/i.test(srcLower));

    const presetRules: Array<[RegExp, string]> = [
      [/\b(?:hip[\s-]*hop|rap)\b/i, 'Hip Hop'],
      [/\b(?:heavy\s*metal|metal)\b/i, 'Heavy Metal'],
      [/\bbass\s*boost\b/i, 'Bass Boost'],
      [/\bclassical\b/i, 'Classical'],
      [/\belectronic\b|\bedm\b/i, 'Electronic'],
      [/\bacoustic\b/i, 'Acoustic'],
      [/\bvocal\b/i, 'Vocal'],
      [/\br\s*&\s*b\b|\brnb\b/i, 'R&B'],
      [/\bdance\b/i, 'Dance'],
      [/\brock\b/i, 'Rock'],
      [/\bpop\b/i, 'Pop'],
      [/\bjazz\b/i, 'Jazz'],
      [/\bfolk\b/i, 'Folk'],
      [/\bflat\b/i, 'Flat'],
      [/\bnormal\b/i, 'Normal'],
      [/\bcustom\b/i, 'Custom'],
    ];
    let matchedPreset = '';
    for (const [rx, label] of presetRules) {
      if (rx.test(srcLower)) {
        matchedPreset = label;
        break;
      }
    }

    const hasPresetCommand = Boolean(matchedPreset) && (
      hasExplicitEqTerm
      || /(?:preset|sound|audio|lark|audiomack|shyira|koresha|hindur|set|mode)/i.test(srcLower)
    );
    if (!hasExplicitEqTerm && !hasPresetCommand) return null;

    const eqArgs: Record<string, any> = {};
    const wantsOff = /(?:funga|zimya|hagarika|\bturn\s*off\b|\bdisable\b|\boff\b)/i.test(srcLower)
      && !/(?:fungur|\bon\b|\benable\b|ongera|shyira)/i.test(srcLower);
    eqArgs.eq_enabled = !wantsOff;

    if (matchedPreset) {
      eqArgs.eq_preset = matchedPreset;
    }

    const bassNumMatch = src.match(/\bbass(?:\s*boost)?\s*(?:kuri|at|to|=|:)?\s*(\d{1,3})\s*%?/i);
    if (bassNumMatch?.[1]) {
      eqArgs.bass_boost = Math.max(0, Math.min(100, Number(bassNumMatch[1])));
    } else if (/\bbass\b/i.test(srcLower)) {
      if (/(?:max|full|cyane|hejuru)/i.test(srcLower)) eqArgs.bass_boost = 95;
      else if (/(?:gabanya|gake|low)/i.test(srcLower)) eqArgs.bass_boost = 25;
      else if (/(?:zero|none|funga|zimya|0%)/i.test(srcLower)) eqArgs.bass_boost = 0;
      else if (!wantsOff) eqArgs.bass_boost = 85;
    }

    const virtMatch = src.match(/(?:virtualizer|surround|3d(?:\s*(?:sound|audio|ijwi))?)\s*(?:kuri|at|to|=|:)?\s*(\d{1,3})\s*%?/i);
    if (virtMatch?.[1]) {
      eqArgs.virtualizer = Math.max(0, Math.min(100, Number(virtMatch[1])));
    } else if (/\b(?:virtualizer|surround)\b/i.test(srcLower) || (/\b3d\b/i.test(srcLower) && /(?:sound|audio|ijwi|surround)/i.test(srcLower))) {
      eqArgs.virtualizer = wantsOff ? 0 : 75;
    }

    const loudMatch = src.match(/(?:loudness|preamp)\s*(?:kuri|at|to|=|:)?\s*(\d{1,3})\s*%?/i);
    if (loudMatch?.[1]) {
      eqArgs.loudness = Math.max(0, Math.min(100, Number(loudMatch[1])));
    } else if (/\b(?:loudness|preamp)\b/i.test(srcLower)) {
      eqArgs.loudness = wantsOff ? 0 : 65;
    }

    if (/\breverb\b/i.test(srcLower)) {
      if (/plate/i.test(srcLower)) eqArgs.reverb = 'Plate';
      else if (/large\s*hall/i.test(srcLower)) eqArgs.reverb = 'Large Hall';
      else if (/medium\s*hall|\bhall\b/i.test(srcLower)) eqArgs.reverb = 'Medium Hall';
      else if (/large\s*room/i.test(srcLower)) eqArgs.reverb = 'Large Room';
      else if (/medium\s*room/i.test(srcLower)) eqArgs.reverb = 'Medium Room';
      else if (/small\s*room|\broom\b/i.test(srcLower)) eqArgs.reverb = 'Small Room';
      else if (/none|off|funga/i.test(srcLower)) eqArgs.reverb = 'None';
      else eqArgs.reverb = 'Medium Hall';
    }

    const bandsMatch = src.match(/(?:[+-]?\d{1,3})\s*(?:,\s*[+-]?\d{1,3}\s*){4}/);
    if (bandsMatch?.[0]) {
      const nums = bandsMatch[0].split(',').map((n) => Number(n.trim())).filter((n) => Number.isFinite(n));
      if (nums.length === 5) eqArgs.eq_bands = nums;
    } else if (/\btreble\b|amajwi\s+yo\s+hejuru/i.test(srcLower)) {
      eqArgs.eq_bands = [55, 52, 54, 72, 82];
    }

    return eqArgs;
  };

  const eqParsed = extractEqualizerArgs(text, lower);
  const hasAppVerb = Boolean(eqParsed) || /(?:fungur|fungir|curang|shakish|nshakir|kora|ongera|shyira|hindur|zimya|hagarik|komeza|subiramo|vanga|umvir|erekan|reb|siba)|\b(open|launch|start|play|search|find|create|make|add|download|like|favorite|repost|follow|pause|resume|stop|next|prev|previous|shuffle|repeat|loop|equalizer|eq|bass\s*boost|virtualizer|surround|reverb|loudness|preamp|sleep|lyrics|queue|list|show|delete|now\s*playing|set|adjust|tune)\b/i.test(lower);
  if (!hasAppVerb) return null;

  const cleanMusicQuery = (src: string, extraStripPattern?: RegExp): string => {
    let cleaned = src
      .replace(/\[PRELIMINARY STT DRAFT[^\]]*\]:/gi, ' ')
      .replace(/(?:audio\s*mack|audiomack|lark\s*player|larkplayer|\blark\b)/gi, ' ')
      .replace(/\b(?:please|nyamuneka|ubu|nonaha|kevin|hey|hi|mfasha|unshakire|nshakira|shakisha|nshaka|mfungurira|fungurira|fungura|open|launch|start|play|curanga|uncurangire|ndumva|umva|kuri|muri|on|in|from|indirimbo|yitwa|song|music|track|playlist|yitwa|named|called|kora|create|make|add|ongera|download|like|favorite|repost|follow|search|for|the|ya|za|rya|wa)\b/gi, ' ');
    if (extraStripPattern) {
      cleaned = cleaned.replace(extraStripPattern, ' ');
    }
    return cleaned.replace(/["'“”?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  };

  const trimTrailingPlaylistClauses = (rawName: string): string =>
    rawName
      .replace(/\b(?:kuri|muri|on|in|audiomack|audio\s*mack|lark\s*player|larkplayer|lark|ushyiremo|ushyireho|shyiramo|shyiremo|ongeramo|irimo|harimo|ufitemo|ikubiyemo|zishyiremo|with\s+songs?|with\s+tracks?|containing|including|songs?\s*:|indirimbo\s*:|tracks?\s*:)\b[\s\S]*$/i, '')
      .replace(/["'“”:.!?]+$/g, '')
      .trim();

  const extractPlaylistName = (src: string): string => {
    const named = src.match(/(?:playlist\b[^\n]{0,30}?\b)?(?:yitwa|named|called|name\s*is)\s+["']?([^"'\n,.!?]{2,60})["']?/i);
    if (named?.[1]) {
      const cleaned = trimTrailingPlaylistClauses(named[1]);
      if (cleaned.length >= 2) return cleaned;
    }
    const afterPlaylist = src.match(/playlist\s+(?:ya|za|of|for|is)?\s*["']?([^"'.!?\n:]{2,50})["']?/i);
    if (afterPlaylist?.[1]) {
      const cleaned = trimTrailingPlaylistClauses(afterPlaylist[1]);
      if (cleaned.length >= 2 && !/^(?:yitwa|named|called|nshya|new)$/i.test(cleaned)) return cleaned;
    }
    const quoted = src.match(/["']([^"']{2,40})["']/);
    if (quoted?.[1]) return trimTrailingPlaylistClauses(quoted[1]) || quoted[1].trim();
    return 'Kevin Mix';
  };

  const splitSongListSegment = (rawSegment: string): string[] => {
    const cleanedSeg = rawSegment
      .replace(/\b(?:muri|kuri|on|in)\s+(?:lark\s*player|larkplayer|lark|audiomack|audio\s*mack)\b/gi, ' ')
      .replace(/\b(?:please|nyamuneka|mu\s+izina\s+rya|izina\s+rya)\b/gi, ' ')
      .trim();
    if (!cleanedSeg) return [];

    // Split primary separators first (newlines, semicolons, commas, bullet numbers)
    const normalizedBullets = cleanedSeg
      .replace(/(?:^|\s)(?:\d+[\.\)]\s+|[-•*]\s+)/g, '\n')
      .trim();
    const rawParts = normalizedBullets.split(/[\n,;]+/);
    const songsOut: string[] = [];
    const seen = new Set<string>();

    const pushSong = (candidate: string) => {
      const clean = candidate
        .replace(/^\s*(?:indirimbo\s*(?:zitwa|zose|ya|za)?|songs?\s*(?:called|named|like|such\s+as)?|tracks?|izi\s+ndirimbo|nka|nk')\s*:?\s*/i, '')
        .replace(/^["'“”`]+|["'“”`.!?]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean || clean.length < 2) return;
      if (/^(?:playlist|lark\s*player|audiomack|indirimbo|songs?|tracks?)$/i.test(clean)) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        songsOut.push(clean);
      }
    };

    for (const part of rawParts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      // Split final conjunction like "Uwiteka na Ndaje" or "Agape and Grace"
      const subParts = trimmed.split(/\s+(?:and|na|cyangwa|hamwe\s+na|plus)\s+|(?:\s*&\s*)/i);
      for (const sp of subParts) {
        pushSong(sp);
      }
    }
    return songsOut;
  };

  const extractPlaylistSongs = (src: string): string[] => {
    // Pattern 1: "ushyiremo / shyiramo / irimo / harimo / with songs / containing ... <song list>"
    const clauseMatch = src.match(/(?:ushyiremo|ushyireho|shyiramo|shyiremo|ongeramo|zishyiremo|irimo|harimo|ufitemo|ikubiyemo|with\s+(?:the\s+)?songs?|with\s+tracks?|containing|including|songs?\s*(?:are|called|named|:)|tracks?\s*(?:are|called|named|:)|indirimbo\s*(?:zitwa|zose|nk'|za|:))\s*:?\s*([\s\S]+)$/i);
    if (clauseMatch?.[1]) {
      const extracted = splitSongListSegment(clauseMatch[1]);
      if (extracted.length > 0) return extracted;
    }
    // Pattern 2: "add/ongera/shyira <songs> to/muri/kuri playlist <name>"
    const addToMatch = src.match(/\b(?:add|ongera|shyira)\s+(?:songs?|indirimbo\s+)?([\s\S]+?)\s+(?:to|into|muri|kuri)\s+(?:the\s+)?playlist\b/i);
    if (addToMatch?.[1]) {
      const extracted = splitSongListSegment(addToMatch[1]);
      if (extracted.length > 0) return extracted;
    }
    // Pattern 3: colon followed by song list after playlist mention
    const colonMatch = src.match(/playlist[\s\S]*?:\s*([\s\S]+)$/i);
    if (colonMatch?.[1]) {
      const extracted = splitSongListSegment(colonMatch[1]);
      if (extracted.length > 0) return extracted;
    }
    return [];
  };

  const detectMusicSubAction = (srcLower: string, hasQuery: boolean): string => {
    if (eqParsed) return 'equalizer';
    if (/\b(?:delete|siba|remove)\b.*playlist/i.test(srcLower)) return 'delete_playlist';
    if (/(?:kora|tangira|\bcreate\b|\bmake\b|\bnew\b).*playlist/i.test(srcLower)) return 'create_playlist';
    if (/(?:ongera|shyira|\badd\b).*playlist/i.test(srcLower)) return 'add_to_playlist';
    if (/(?:curanga|\bplay\b|fungur).*playlist/i.test(srcLower)) return 'play_playlist';
    if (/(?:urutonde|reb|erekan|\blist\b|\bshow\b).*playlist/i.test(srcLower)) return 'list_playlists';
    if (/\bdownload\b|manura/i.test(srcLower)) return 'download';
    if (/\b(?:favorite|favourite|like|kunda)\b/i.test(srcLower)) return 'favorite';
    if (/\brepost\b/i.test(srcLower)) return 'repost';
    if (/\bfollow\b|kurikira/i.test(srcLower)) return 'follow';
    if (/\b(?:pause|hagarika)\b/i.test(srcLower)) return 'pause';
    if (/\b(?:resume|komeza|subukura)\b/i.test(srcLower)) return 'resume';
    if (/\bstop\b/i.test(srcLower)) return 'stop';
    if (/\b(?:next|ikurikira|simbuka)\b/i.test(srcLower)) return 'next';
    if (/\b(?:previous|prev|ibanza)\b/i.test(srcLower)) return 'previous';
    if (/\b(?:shuffle\s*all)\b/i.test(srcLower)) return 'shuffle_all';
    if (/\bshuffle\b|vanga/i.test(srcLower)) return 'shuffle';
    if (/\b(?:repeat|loop)\b|subiramo/i.test(srcLower)) return 'repeat';
    if (/\b(?:equalizer|eq)\b/i.test(srcLower)) return 'equalizer';
    if (/\b(?:sleep\s*timer)\b/i.test(srcLower)) return 'sleep_timer';
    if (/\blyrics\b/i.test(srcLower)) return 'lyrics';
    if (/\b(?:queue|up\s*next)\b/i.test(srcLower)) return 'queue';
    if (/\bnow\s*playing\b/i.test(srcLower)) return 'now_playing';
    if (/(?:shakish|nshakir|\bsearch\b|\bfind\b)/i.test(srcLower) && !/(?:curang|\bplay\b)/i.test(srcLower)) return hasQuery ? 'search' : 'open';
    if (/(?:curang|\bplay\b|umvir)/i.test(srcLower)) return hasQuery ? 'play' : 'play_all';
    return hasQuery ? 'play' : 'open';
  };

  if (/audiomack|audio\s+mack/i.test(lower)) {
    const q = eqParsed ? '' : cleanMusicQuery(text);
    let act = detectMusicSubAction(lower, q.length > 0);
    if (act === 'play_all') act = 'play';
    const args: Record<string, any> = { action: act, ...(eqParsed || {}) };
    if (act === 'create_playlist' || act === 'add_to_playlist' || act === 'play_playlist') {
      args.playlist_name = extractPlaylistName(text);
      const parsedSongs = extractPlaylistSongs(text);
      if (parsedSongs.length > 0) {
        args.songs = parsedSongs;
      } else if (q && act === 'play_playlist') {
        args.query = q;
      }
    } else {
      if (q) args.query = q;
      if (q && (act === 'play' || act === 'search' || act === 'download' || act === 'favorite')) {
        args.song_title = q;
      }
    }
    return { name: 'open_audiomack', args };
  }

  if (/lark\s*player|larkplayer|\blark\b/i.test(lower)) {
    const q = eqParsed ? '' : cleanMusicQuery(text);
    const act = detectMusicSubAction(lower, q.length > 0);
    const args: Record<string, any> = { action: act, ...(eqParsed || {}) };
    if (act === 'create_playlist' || act === 'add_to_playlist' || act === 'play_playlist' || act === 'delete_playlist') {
      args.playlist_name = extractPlaylistName(text);
      const parsedSongs = (act === 'create_playlist' || act === 'add_to_playlist') ? extractPlaylistSongs(text) : [];
      if (parsedSongs.length > 0) {
        args.songs = parsedSongs;
      } else if (q && act === 'play_playlist') {
        args.query = q;
      }
    } else {
      if (q) args.query = q;
      if (q && (act === 'play' || act === 'search')) {
        args.song_title = q;
      }
    }
    return { name: 'open_lark_player', args };
  }

  if (eqParsed) {
    return {
      name: 'open_lark_player',
      args: {
        action: 'equalizer',
        ...eqParsed,
      },
    };
  }

  if (/(?:kora|tangira|\bcreate\b|\bmake\b)\s+(?:a\s+|new\s+)?playlist\b/i.test(lower) && !/\b(?:youtube|spotify)\b/i.test(lower)) {
    const parsedSongs = extractPlaylistSongs(text);
    const pName = extractPlaylistName(text);
    return {
      name: 'open_lark_player',
      args: {
        action: 'create_playlist',
        playlist_name: pName,
        ...(parsedSongs.length > 0 ? { songs: parsedSongs } : {}),
      },
    };
  }

  if (/(?:curanga|play)\s+(?:indirimbo\s+(?:zo\s+)?muri\s+telefone|local\s+music|my\s+songs|all\s+songs)/i.test(lower)) {
    return { name: 'open_lark_player', args: { action: 'play_all' } };
  }

  const openMatch = text.match(/^(?:(?:hey|hi|ok|please|nyamuneka|kevin)[,\s]+)*(?:mfungurira|fungurira|fungura|open|launch|start)\s+(?:app\s+(?:ya\s+)?|porogaramu\s+(?:ya\s+)?)?([A-Za-z0-9\s._-]{2,32})/i);
  if (openMatch?.[1]) {
    const rawTarget = openMatch[1]
      .replace(/\b(?:please|nyamuneka|ubu|nonaha|na|kandi|ugacuranga|ucurange|ngo|play)\b[\s\S]*$/i, '')
      .trim();
    const targetLower = rawTarget.toLowerCase();
    if (targetLower && !targetLower.includes('auto') && !targetLower.includes('google search')) {
      if (targetLower.includes('camera') || targetLower.includes('kamera')) {
        return { name: 'open_camera', args: {} };
      }
      if (!targetLower.includes('whatsapp') && !targetLower.includes('youtube')) {
        return { name: 'open_app', args: { app_name: rawTarget } };
      }
    }
  }

  return null;
}

export async function sendMessageToGemini(
  history: { sender: 'user' | 'kevin'; text: string; image?: string }[],
  latestMessage: string,
  onChunk?: (chunk: string) => void,
  attachments?: AttachmentItem | Blob | Array<AttachmentItem | Blob> | null,
  selectedModel?: string,
  onAction?: (action: DeviceAction) => void,
  audioBase64?: string,
  audioMimeType?: string,
  onSources?: (sources: GroundingSource[]) => void,
  options?: { skipMemoryExtraction?: boolean }
): Promise<string> {
  const cleanedHistory = history
    .filter((msg) => {
      const t = (msg?.text || '').trim();
      if (!t && !msg?.image) return false;
      if (msg.sender === 'kevin' && (
        t.startsWith('⚠️')
        || t.startsWith('🔑 Nta Gemini API Key')
        || t.startsWith('Mbabarira, habaye ikibazo')
      )) {
        return false;
      }
      return true;
    })
    .slice(-20);

  const rawContents: any[] = cleanedHistory.map((msg: any, idx: number) => {
    const historyParts: any[] = [{ text: msg.text || "..." }];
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

  // Ensure Gemini REST API turn rules: start with 'user' and strictly alternate user / model
  const contents: any[] = [];
  for (const turn of rawContents) {
    if (contents.length === 0 && turn.role !== 'user') {
      continue;
    }
    const prev = contents[contents.length - 1];
    if (prev && prev.role === turn.role) {
      prev.parts = [...prev.parts, ...turn.parts];
    } else {
      contents.push(turn);
    }
  }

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
    ? "The user sent a recorded voice message (Voice Note). Listen carefully to the spoken audio and reply 100% in the EXACT language the speaker used in this audio (authentic Kinyarwanda if spoken in Kinyarwanda; English if spoken in English; French/Swahili if spoken in those languages). NEVER execute any device action (call, SMS, WhatsApp, YouTube) unless unmistakably commanded in the audio — if unclear or silent, politely ask them to repeat in their language."
    : hasAudioAttachment && trimmedLatest
      ? `[PRELIMINARY STT DRAFT (always listen directly to the attached raw audio as your primary source and reply in the exact language spoken by the user)]: "${trimmedLatest}"`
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
      if (att.textContent) {
        parts.push({ text: `[Attached file: ${att.name || 'Document'}]\n${att.textContent}` });
        continue;
      }
      data = cleanBase64(att.data || att.base64 || "");
      mimeType = att.mimeType || mimeType;
    }
    if (data) {
      parts.push({
        inlineData: { mimeType, data },
      });
    }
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
  let userMemoriesList: UserMemoryItem[] = [];
  let userMemoriesContext = '';
  if (activeUid && memoryEnabled) {
    try {
      userMemoriesList = await fetchUserMemoriesFromCloud(activeUid);
    } catch (memErr) {
      console.warn('Firestore AI memory fetch fallback to cache:', memErr);
      userMemoriesList = getCachedUserMemories(activeUid);
    }
    userMemoriesContext = formatMemoriesForSystemPrompt(userMemoriesList);
  }

  const executeDirectGemini = async (requestContents: any[], includeAudioFlag: boolean) => {
    const latestUserText = Array.isArray(requestContents) && requestContents.length > 0
      ? ((requestContents[requestContents.length - 1] as any)?.parts || [])
          .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
          .join(' ')
          .trim()
      : '';
    const recentHistoryText = Array.isArray(requestContents)
      ? requestContents
          .slice(-4, -1)
          .map((turn: any) => ((turn?.parts || []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join(' ')))
          .join(' ')
      : '';
    const isFootballIntent = needsFootballDbFetch(latestUserText)
      || (needsFootballDbFetch(recentHistoryText) && /\b(?:today|tomorrow|yesterday|ejo|uyumunsi|uyu\s*munsi|sunday|saturday|cyumweru|gatandatu|next|more|other|here|send|izihe|ibiki|angahe|ryari)\b/i.test(latestUserText));

    let preloadedFootballContext = '';
    if (isFootballIntent && !includeAudioFlag) {
      preloadedFootballContext = await ensureFreshFootballContextForChat(`${latestUserText} ${recentHistoryText}`);
    }

    const apkSystemInstruction = buildApkSystemInstruction(
      userName,
      includeAudioFlag,
      savedContacts,
      perms,
      latestUserText,
      preloadedFootballContext,
      userMemoriesContext
    );
    const rawDeviceMatch = /(?:hamagar|terefon|oherez|curang|subiriz|budasubij|indirimbo|muzika|umuzik|miziki|ijwi|komeza|subiramo|ongeraho|fungur|fungir|shakish|nshakir|mpamagar|umvir|urutonde|auto[\s_-]*reply)|\b(call|dial|sms|send|whatsapp|youtube|play|song|music|audio\s*mack|audiomack|lark\s*player|larkplayer|lark|playlist|shuffle|repeat|loop|equalizer|eq|bass\s*boost|virtualizer|surround|reverb|loudness|preamp|treble|sleep\s*timer|lyrics|queue|next|previous|prev|volume|mute|unmute|favorite|repost|follow|download|offline|trending|library|ringtone|artists|albums|folders|now\s*playing|kamera|camera|funga|hagarika|pause|stop|resume|subukura|open|instagram|tiktok|spotify|maps|facebook|chrome|settings|subiza|unread)\b/i.test(latestUserText) || /(?:60\s*hz|230\s*hz|910\s*hz|3\.6\s*khz|14\s*khz)/i.test(latestUserText) || (/\bbass\b/i.test(latestUserText) && /(?:ongera|gabanya|shyira|hindur|fungur|funga|zimya|\bboost\b|\bset\b|\d+\s*%)/i.test(latestUserText));
    const isSendHereInChat = /\b(?:send\s+(?:it\s+)?(?:to\s+)?here|ohereza\s+hano)\b/i.test(latestUserText) && !/\b(?:whatsapp|sms|email)\b/i.test(latestUserText);
    const isExplicitDeviceCommand = rawDeviceMatch && !isSendHereInChat;
    const isAmakuruGreeting = /^(?:amakuru\s*(?:ki|yawe|yanyu|meza|ni\s*meza|gute)?|bite\s*(?:se)?|muraho|mwaramutse|mwiriwe)[\s?!.,]*$/i.test(latestUserText);
    const needsNewsOrCoachSearch = hasExternalFootballNewsOrCoachIntent(latestUserText);
    const hasAuthoritativeFootballFixtures = Boolean(preloadedFootballContext && !needsNewsOrCoachSearch);
    const shouldTryWebSearch = Boolean(
      latestUserText
      && !includeAudioFlag
      && !isExplicitDeviceCommand
      && !isAmakuruGreeting
      && !hasAuthoritativeFootballFixtures
      && /\b(news|amakuru|agezweho|bigezweho|ibigezweho|mashya|masha|weather|iteganyagihe|forecast|meteo|météo|score|scores|match|matches|fixture|fixtures|schedule|lineup|epl|premier|bwongereza|wongereza|england|europe|urayi|africa|afurika|laliga|serie|bundesliga|ligue|europa|conference|eredivisie|umukino|imikino|results|standings|table|ranking|amanota|shampiyona|champiyona|premier league|champions league|la liga|afcon|world cup|price|igiciro|ibiciro|dollar|idorari|rwf|exchange|rate|bitcoin|crypto|latest|recent|recently|update|updates|breaking|headlines|trending|tonight|last night|internet|google|search|shaka|online|live|president|perezida|minister|minisiteri|minisitiri|ceo|umuyobozi|uyobora|papa|pope|king|queen|winner|who is|who won|yatwaye|watsinze|yatsinze|batsinze|ninde|inde|mancity|man city|manutd|man utd|arsenal|chelsea|liverpool|real madrid|barcelona|bayern|psg|tottenham|spurs|newcastle|juventus|inter|milan|rayon|apr|kiyovu|mukura|amavubi|actualites|actualités|nouvelles|igihe|kigalitoday|rba|bbc|coach|manager|umutoza|abatoza|player|umukinnyi|abakinnyi|captain|kapiteni|transfer|transfers|gusohoka|kugura|kugurisha|ikipe|amakipe|current|today|uyumunsi|uyu\s*munsi|ubu|ubungubu|uyu mwaka|2025|2026|2027|how much|angahe|when is|ryari)\b/i.test(latestUserText)
    );

    // Kick off fast RSS/wiki lookup in parallel ONLY if search intent is detected (zero delay before starting Gemini!)
    const rssPromise: Promise<{ contextText: string; sources: GroundingSource[] }> | null = shouldTryWebSearch
      ? fetchLiveWebSearchForApk(latestUserText).catch(() => ({ contextText: '', sources: [] }))
      : null;
    let rssCache: { contextText: string; sources: GroundingSource[] } | null = null;
    let ungroundedSearchFallbackText = '';

    const phases: Array<'search' | 'rss_text' | 'device' | 'chat'> = shouldTryWebSearch
      ? ['search', 'rss_text']
      : (hasAuthoritativeFootballFixtures && !isExplicitDeviceCommand)
        ? ['chat']
        : ['device'];
    const orderedKeys = prioritizeApkKeys(customApiKeys);
    let lastDirectErr: unknown = null;

    for (const phase of phases) {
      let phaseContents = requestContents;
      let phaseSources: GroundingSource[] = [];

      if (phase === 'rss_text') {
        if (!rssCache && rssPromise) {
          rssCache = await rssPromise;
        }
        if (rssCache?.contextText) {
          phaseSources = rssCache.sources;
          phaseContents = [
            ...requestContents.slice(0, -1),
            {
              role: 'user',
              parts: [
                ...((requestContents[requestContents.length - 1] as any)?.parts || []),
                { text: `\n\n${rssCache.contextText}` },
              ],
            },
          ];
        } else if (ungroundedSearchFallbackText) {
          onChunk?.(ungroundedSearchFallbackText);
          return {
            streamedText: ungroundedSearchFallbackText,
            streamedActions: [],
            streamedSources: [],
          };
        }
      }

      const apkModels = includeAudioFlag
        ? ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']
        : phase === 'search'
          ? ['gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-3.5-flash-lite']
          : selectedModel === 'Kevin 1.3 Lite'
            ? ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-2.5-flash']
            : selectedModel === 'Prodix pro'
              ? ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash']
              : ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];

      let jumpToNextPhase = false;
      for (const modelName of apkModels) {
        if (jumpToNextPhase) break;
        const isLastApkModel = modelName === apkModels[apkModels.length - 1];
        let abortModelLoop = false;
        for (const currentKey of orderedKeys) {
          if (apkDeadKeysSession.has(currentKey)) continue;
          const maxDirectAttempts = isLastApkModel ? 2 : 1;
          for (let attempt = 0; attempt < maxDirectAttempts; attempt++) {
            const callStreamOrGenerate = async (
              useTools: boolean,
              useThinkingConfig: boolean,
              useStreaming: boolean
            ): Promise<{ res: Response; controller: AbortController; clearHeaderTimer: () => void }> => {
              const effectiveApkSystemInstruction = phase === 'search'
                ? `${apkSystemInstruction}\n\n[MANDATORY LIVE GOOGLE SEARCH]: Today in Rwanda (CAT) is ${getApkKigaliTodayLabel()}. You MUST execute Google Search (google_search) right now to retrieve the CURRENT, LIVE real-time facts from the internet before answering. NEVER rely on outdated pre-2026 training memory (such as former managers, former leaders, or old rosters) and NEVER mismatch weekday names with dates.`
                : apkSystemInstruction;
              const payloadBody: Record<string, any> = {
                systemInstruction: { parts: [{ text: effectiveApkSystemInstruction }] },
                contents: phaseContents,
              };
              const genConfig = useThinkingConfig ? getApkGenerationConfig(modelName, selectedModel) : undefined;
              if (genConfig) {
                payloadBody.generationConfig = genConfig;
              }
              if (useTools) {
                if (phase === 'search') {
                  payloadBody.tools = [{ google_search: {} }];
                } else if (phase === 'device') {
                  payloadBody.tools = [{ functionDeclarations: APK_DEVICE_ACTION_DECLARATIONS }];
                }
              }
              const controller = new AbortController();
              const headerTimeoutMs = includeAudioFlag ? 10500 : (phase === 'search' ? 10500 : (isLastApkModel ? 12000 : 7500));
              const timer = setTimeout(() => controller.abort(), headerTimeoutMs);
              const endpointUrl = useStreaming
                ? `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:streamGenerateContent?alt=sse&key=${encodeURIComponent(currentKey)}`
                : `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(currentKey)}`;
              const res = await fetch(endpointUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payloadBody),
                signal: controller.signal,
              });
              const clearHeaderTimer = () => {
                clearTimeout(timer);
              };
              return { res, controller, clearHeaderTimer };
            };

            let activeController: AbortController | null = null;
            let clearTimer: (() => void) | null = null;
            try {
              const canStream = typeof ReadableStream !== 'undefined' && typeof TextDecoder !== 'undefined';
              const wantsTools = phase === 'search' || phase === 'device';
              let useTools = wantsTools;
              let useThinking = true;

              let callResult = await callStreamOrGenerate(useTools, useThinking, canStream);
              activeController = callResult.controller;
              clearTimer = callResult.clearHeaderTimer;
              let directRes = callResult.res;

              if (directRes.status === 400 && (useTools || useThinking)) {
                clearTimer();
                // Retry cleanly without tools/thinkingConfig if rejected by model tier
                if (useThinking) {
                  useThinking = false;
                  callResult = await callStreamOrGenerate(useTools, false, canStream);
                  activeController = callResult.controller;
                  clearTimer = callResult.clearHeaderTimer;
                  directRes = callResult.res;
                }
                if (directRes.status === 400 && useTools) {
                  clearTimer();
                  if (phase === 'search') {
                    // Try next search model first; jump to rss_text only if all search models failed
                    if (isLastApkModel) {
                      jumpToNextPhase = true;
                    }
                    abortModelLoop = true;
                    break;
                  }
                  useTools = false;
                  callResult = await callStreamOrGenerate(false, useThinking, canStream);
                  activeController = callResult.controller;
                  clearTimer = callResult.clearHeaderTimer;
                  directRes = callResult.res;
                }
              }

              if (!directRes.ok) {
                clearTimer();
                const json = await directRes.json().catch(() => null);
                const apiErrMsg = json?.error?.message || `HTTP ${directRes.status}`;
                const lowerErr = apiErrMsg.toLowerCase();
                if (directRes.status === 401 || directRes.status === 403 || lowerErr.includes('api key not valid') || lowerErr.includes('api_key_invalid')) {
                  apkDeadKeysSession.add(currentKey);
                  lastDirectErr = new Error(apiErrMsg);
                  break;
                }
                if (directRes.status === 429 || lowerErr.includes('quota') || lowerErr.includes('rate limit') || lowerErr.includes('resource_exhausted')) {
                  apkRateLimitedUntil.set(currentKey, Date.now() + 90_000);
                  lastDirectErr = new Error(apiErrMsg);
                  break;
                }
                const isNotFound = directRes.status === 404
                  || lowerErr.includes('not found')
                  || lowerErr.includes('no longer available')
                  || lowerErr.includes('deprecated')
                  || lowerErr.includes('not supported');
                if (!isNotFound || !lastDirectErr) {
                  lastDirectErr = new Error(apiErrMsg);
                }
                if (isNotFound) {
                  abortModelLoop = true;
                  break;
                }
                const isTransientBusy = directRes.status === 503
                  || lowerErr.includes('high demand')
                  || lowerErr.includes('unavailable')
                  || lowerErr.includes('overloaded');
                if (isTransientBusy && attempt + 1 < maxDirectAttempts) {
                  await new Promise((r) => setTimeout(r, 300));
                  continue;
                }
                break;
              }

              clearTimer();
              let streamedText = '';
              let bufferedSearchText = '';
              const pendingFunctionCalls: Array<{ name: string; args: Record<string, any> }> = [];
              const directSources: GroundingSource[] = [...phaseSources];
              let googleSearchGroundingCount = 0;

              let midStreamErrorMsg = '';
              const processCandidatePayload = (payload: any) => {
                if (payload?.error?.message) {
                  midStreamErrorMsg = String(payload.error.message);
                  return;
                }
                const candidate = payload?.candidates?.[0];
                const gChunks = candidate?.groundingMetadata?.groundingChunks || [];
                for (const gc of gChunks) {
                  const uri = gc?.web?.uri || gc?.maps?.uri;
                  const title = gc?.web?.title || gc?.maps?.title || uri;
                  if (uri) {
                    googleSearchGroundingCount += 1;
                    if (!directSources.some((s) => s.url === uri)) {
                      directSources.push({ title, url: uri });
                    }
                  }
                }
                const responseParts: any[] = candidate?.content?.parts || [];
                for (const part of responseParts) {
                  if (part?.text) {
                    streamedText += part.text;
                    if (phase === 'search' && googleSearchGroundingCount === 0) {
                      bufferedSearchText += part.text;
                    } else {
                      if (bufferedSearchText) {
                        onChunk?.(bufferedSearchText);
                        bufferedSearchText = '';
                      }
                      onChunk?.(part.text);
                    }
                  } else if (part?.functionCall?.name) {
                    pendingFunctionCalls.push({
                      name: String(part.functionCall.name),
                      args: { ...(part.functionCall.args || {}) },
                    });
                  }
                }
              };

              if (canStream && directRes.body) {
                const reader = directRes.body.getReader();
                const decoder = new TextDecoder();
                let sseBuffer = '';
                let stallTimer = setTimeout(() => activeController?.abort(), 16000);
                try {
                  while (true) {
                    const { value, done } = await reader.read();
                    clearTimeout(stallTimer);
                    if (done) break;
                    stallTimer = setTimeout(() => activeController?.abort(), 16000);
                    sseBuffer += decoder.decode(value, { stream: true });
                    const lines = sseBuffer.split(/\r?\n/);
                    sseBuffer = lines.pop() || '';
                    for (const line of lines) {
                      const trimmedLine = line.trim();
                      if (!trimmedLine.startsWith('data:')) continue;
                      const jsonStr = trimmedLine.slice(5).trim();
                      if (!jsonStr || jsonStr === '[DONE]') continue;
                      try {
                        processCandidatePayload(JSON.parse(jsonStr));
                      } catch {
                        // skip malformed partial chunk
                      }
                    }
                  }
                  if (sseBuffer.trim().startsWith('data:')) {
                    const jsonStr = sseBuffer.trim().slice(5).trim();
                    if (jsonStr && jsonStr !== '[DONE]') {
                      try {
                        processCandidatePayload(JSON.parse(jsonStr));
                      } catch {}
                    }
                  }
                } catch (readErr: any) {
                  if (!streamedText) {
                    throw readErr;
                  }
                  midStreamErrorMsg = readErr?.message || 'Stream interrupted';
                } finally {
                  clearTimeout(stallTimer);
                }
              } else {
                const json = await directRes.json().catch(() => null);
                processCandidatePayload(json);
              }

              // If stream failed mid-sentence after outputting partial text, finish cleanly via non-streaming generateContent
              if (midStreamErrorMsg && streamedText.trim()) {
                try {
                  const lastTurnParts = Array.isArray((phaseContents[phaseContents.length - 1] as any)?.parts)
                    ? (phaseContents[phaseContents.length - 1] as any).parts
                    : [{ text: latestUserText }];
                  const rescueBody: Record<string, any> = {
                    systemInstruction: { parts: [{ text: apkSystemInstruction }] },
                    contents: [
                      ...phaseContents.slice(0, -1),
                      {
                        role: 'user',
                        parts: [
                          ...lastTurnParts,
                          {
                            text: `\n\nContinue seamlessly from the EXACT character where your previous response stopped without repeating already sent text:\n\n[ALREADY SENT]:\n${streamedText}`,
                          },
                        ],
                      },
                    ],
                  };
                  const rescueRes = await fetch(
                    `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(currentKey)}`,
                    {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(rescueBody),
                    }
                  );
                  if (rescueRes.ok) {
                    const rescueJson = await rescueRes.json().catch(() => null);
                    const contText = rescueJson?.candidates?.[0]?.content?.parts
                      ?.map((p: any) => p?.text || '')
                      .join('') || '';
                    if (contText) {
                      const tail = streamedText.slice(-30);
                      const overlapIdx = tail.length >= 6 ? contText.indexOf(tail) : -1;
                      const cleanCont = overlapIdx >= 0 ? contText.slice(overlapIdx + tail.length) : contText;
                      if (cleanCont) {
                        streamedText += cleanCont;
                        if (phase === 'search' && googleSearchGroundingCount === 0) {
                          bufferedSearchText += cleanCont;
                        } else {
                          onChunk?.(cleanCont);
                        }
                      }
                      midStreamErrorMsg = '';
                    }
                  }
                } catch {}
              } else if (midStreamErrorMsg && !streamedText.trim()) {
                throw new Error(midStreamErrorMsg);
              }

              const streamedActions: DeviceAction[] = [];
              if (phase === 'device' && pendingFunctionCalls.length === 0) {
                const fallbackCall = inferFallbackDeviceAction(latestUserText);
                if (fallbackCall) {
                  pendingFunctionCalls.push(fallbackCall);
                }
              }
              for (const fc of pendingFunctionCalls) {
                const fcName = fc.name;
                const fcArgs = fc.args;
                if (fcName === 'open_app' && String(fcArgs.app_name || '').toLowerCase().includes('google search')) {
                  continue;
                }
                if (fcName === 'make_call' || fcName === 'send_sms' || fcName === 'open_whatsapp') {
                  const p = String(fcArgs.phone_number || '').trim();
                  const n = String(fcArgs.contact_name || '').trim();
                  if ((!p && !n) || /^(unknown|someone|anybody|none)$/i.test(n)) {
                    continue;
                  }
                }
                if (fcName === 'open_youtube' && typeof fcArgs.query === 'string' && fcArgs.query.trim()) {
                  const resolved = await resolveYouTubeVideoForApk(fcArgs.query);
                  if (resolved) {
                    fcArgs.videoId = resolved.videoId;
                    fcArgs.videoTitle = resolved.title;
                    fcArgs.channel = resolved.channel;
                  }
                }
                const action = executeDeviceAction(fcName, fcArgs);
                if (action) streamedActions.push(action);
              }

              if (directSources.length === 0 && streamedText) {
                const mdSources = extractMarkdownUrls(streamedText);
                directSources.push(...mdSources);
              }

              // Require real Google Search grounding chunks during search phase; try next search model before falling back to rss_text
              if (phase === 'search' && googleSearchGroundingCount === 0) {
                if (streamedText.trim()) {
                  ungroundedSearchFallbackText = streamedText;
                  apkLastWorkingKey = currentKey;
                }
                if (isLastApkModel) {
                  jumpToNextPhase = true;
                }
                abortModelLoop = true;
                break;
              }

              if (bufferedSearchText) {
                onChunk?.(bufferedSearchText);
                bufferedSearchText = '';
              }

              if (directSources.length > 0) {
                onSources?.(directSources);
              }

              if (streamedText || streamedActions.length > 0) {
                apkLastWorkingKey = currentKey;
                return { streamedText, streamedActions, streamedSources: directSources };
              }
              break;
            } catch (directErr: any) {
              clearTimer?.();
              lastDirectErr = directErr;
              if (directErr?.name === 'AbortError' && !isLastApkModel) {
                abortModelLoop = true;
                break;
              }
              if (attempt + 1 < maxDirectAttempts) {
                await new Promise((r) => setTimeout(r, 300));
                continue;
              }
            }
          }
          if (abortModelLoop) break;
        }
      }
    }

    throw lastDirectErr instanceof Error
      ? lastDirectErr
      : new Error('Direct Gemini request failed.');
  };

  const executeChatRequest = async (requestContents: any[], includeAudioFlag: boolean) => {
    const controller = new AbortController();
    const connectTimeoutMs = isApk ? 14000 : 30000;
    const connectTimer = setTimeout(() => controller.abort(), connectTimeoutMs);
    let res: Response;
    try {
      res = await fetch(getEndpoint('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: requestContents,
          userName,
          userMemories: userMemoriesContext,
          hasAudioAttachment: includeAudioFlag,
          selectedModel: selectedModel || 'Kevin 1.3 Pro',
          customApiKey,
          customApiKeys,
          agentPermissions: perms,
          savedContacts,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(connectTimer);
    }

    if (!res.ok) {
      let errMessage = `HTTP ${res.status} Server error during chat`;
      try {
        const errJson = await res.json();
        if (errJson.error) errMessage = errJson.error;
      } catch {
        const textErr = await res.text();
        if (textErr) errMessage = textErr;
      }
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

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.trim()) continue;
        let data: any;
        try {
          data = JSON.parse(line);
        } catch {
          continue;
        }
        if (data.type === 'text' && data.text) {
          streamedText += data.text;
          onChunk?.(data.text);
        } else if (data.type === 'action' && data.name) {
          const action = executeDeviceAction(data.name, data.args || {});
          if (action) {
            streamedActions.push(action);
          }
        } else if (data.type === 'sources' && Array.isArray(data.sources)) {
          for (const s of data.sources) {
            if (s?.url && !streamedSources.some(existing => existing.url === s.url)) {
              streamedSources.push({ title: s.title || s.url, url: s.url });
            }
          }
          onSources?.(streamedSources);
        } else if (data.type === 'error') {
          throw new Error(data.error || 'Stream error');
        }
      }
    }

    if (streamedSources.length === 0) {
      const textSources = extractMarkdownUrls(streamedText);
      if (textSources.length > 0) {
        streamedSources.push(...textSources);
        onSources?.(streamedSources);
      }
    }

    return { streamedText, streamedActions, streamedSources };
  };

  let fullResponse = '';
  let actions: DeviceAction[] = [];

  const isTransientHighDemandError = (err: unknown): boolean => {
    const msg = err instanceof Error ? err.message : String(err || '');
    const lower = msg.toLowerCase();
    return msg.includes('503')
      || lower.includes('high demand')
      || lower.includes('unavailable')
      || lower.includes('overloaded');
  };

  if (isApk) {
    if (customApiKeys.length > 0) {
      try {
        const directResult = await executeDirectGemini(contents, hasAudioAttachment);
        fullResponse = directResult.streamedText;
        actions = directResult.streamedActions;
      } catch (directErr: any) {
        if (isTransientHighDemandError(directErr)) {
          await new Promise((r) => setTimeout(r, 450));
          const retryResult = await executeDirectGemini(contents, hasAudioAttachment);
          fullResponse = retryResult.streamedText;
          actions = retryResult.streamedActions;
        } else {
          try {
            const backendResult = await executeChatRequest(contents, hasAudioAttachment);
            fullResponse = backendResult.streamedText;
            actions = backendResult.streamedActions;
          } catch {
            throw directErr;
          }
        }
      }
    } else {
      try {
        const backendResult = await executeChatRequest(contents, hasAudioAttachment);
        fullResponse = backendResult.streamedText;
        actions = backendResult.streamedActions;
      } catch (backendErr: any) {
        if (isTransientHighDemandError(backendErr)) {
          try {
            await new Promise((r) => setTimeout(r, 450));
            const retryBackend = await executeChatRequest(contents, hasAudioAttachment);
            fullResponse = retryBackend.streamedText;
            actions = retryBackend.streamedActions;
          } catch (retryErr: any) {
            throw retryErr;
          }
        } else {
          throw new Error('APK_NO_API_KEY: Nta IZI API Key irabikwa muri porogaramu. Nyamuneka jya muri Settings > IZI API Key ushyiremo API Key yawe.');
        }
      }
    }
  } else {
    try {
      const result = await executeChatRequest(contents, hasAudioAttachment);
      fullResponse = result.streamedText;
      actions = result.streamedActions;
    } catch (err: any) {
      const isHighDemand = isTransientHighDemandError(err);

      // If user has custom API key(s) saved on Web (Vercel/GitHub Pages) and backend failed/500, call Gemini directly
      if (customApiKeys.length > 0) {
        try {
          const directFallback = await executeDirectGemini(contents, hasAudioAttachment);
          fullResponse = directFallback.streamedText;
          actions = directFallback.streamedActions;
        } catch (directWebErr: any) {
          if (isHighDemand && hasAudioAttachment && !isGenericAudioPlaceholder && prompt) {
            const textOnlyContents = [
              ...contents.slice(0, -1),
              { role: 'user', parts: [{ text: prompt }] },
            ];
            const fallbackResult = await executeChatRequest(textOnlyContents, false);
            fullResponse = fallbackResult.streamedText;
            actions = fallbackResult.streamedActions;
          } else {
            throw directWebErr;
          }
        }
      } else if (isHighDemand && hasAudioAttachment && !isGenericAudioPlaceholder && prompt) {
        const textOnlyContents = [
          ...contents.slice(0, -1),
          { role: 'user', parts: [{ text: prompt }] },
        ];
        const fallbackResult = await executeChatRequest(textOnlyContents, false);
        fullResponse = fallbackResult.streamedText;
        actions = fallbackResult.streamedActions;
      } else if (isHighDemand) {
        await new Promise((r) => setTimeout(r, 850));
        const retryResult = await executeChatRequest(contents, hasAudioAttachment);
        fullResponse = retryResult.streamedText;
        actions = retryResult.streamedActions;
      } else {
        throw err;
      }
    }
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
      existingMemories: userMemoriesList,
      extractEndpointUrl: getEndpoint('/api/memory/extract'),
      customApiKeys,
      isApk,
    });
  }

  return fullResponse;
}

export function connectGeminiLiveSession(callbacks: any) {
  console.warn("Live voice session requires WebRTC/Live API credentials.");
  callbacks.onClose?.();
  return {
    sendAudio: () => {},
    sendText: () => {},
    close: () => {},
  };
}

export function isImageGenerationRequest(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  const imageKeywords = ['ifoto', 'shushanya', 'photo', 'image', 'picture', 'draw'];
  return imageKeywords.some(keyword => lower.includes(keyword));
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

export function compressImage(_file: any): Promise<any> { return Promise.resolve({ base64: "", mimeType: "" }); }
export function generateImagePrompt(text: string): Promise<string> { return Promise.resolve(createEnglishImagePrompt(text)); }
