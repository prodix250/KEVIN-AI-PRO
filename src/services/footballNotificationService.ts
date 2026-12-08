/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  LiveMatchItem,
  fetchRealFootballScores,
  getCachedFootballScores,
} from './liveScoreService';
import { playNewsNotificationSound, isCapacitorApkRuntime } from './geminiService';

export interface FavoritesState {
  matches: string[];
  teams: string[];
  leagues: string[];
}

export const FOOTBALL_NOTIFICATION_EVENT = 'kevinFootballNotificationReceived';

export interface FootballNotification {
  id: string;
  type: 'goal' | 'penalty' | 'red_card' | 'kickoff' | 'fulltime' | 'halftime';
  title: string;
  message: string;
  timestamp: number;
  matchId: string;
  leagueName?: string;
  homeLogo?: string;
  awayLogo?: string;
}

const FAVORITES_STORAGE_KEY = 'izi_ai_football_favorites_v2';
const NOTIFICATION_HISTORY_KEY = 'izi_ai_football_notifs_history_v1';

export function getFavorites(): FavoritesState {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return { matches: [], teams: [], leagues: [] };
    const parsed = JSON.parse(raw);
    return {
      matches: Array.isArray(parsed?.matches) ? parsed.matches : [],
      teams: Array.isArray(parsed?.teams) ? parsed.teams : [],
      leagues: Array.isArray(parsed?.leagues) ? parsed.leagues : [],
    };
  } catch {
    return { matches: [], teams: [], leagues: [] };
  }
}

export function saveFavorites(favs: FavoritesState, options?: { silent?: boolean }): void {
  try {
    const normalized: FavoritesState = {
      matches: Array.isArray(favs?.matches) ? favs.matches : [],
      teams: Array.isArray(favs?.teams) ? favs.teams : [],
      leagues: Array.isArray(favs?.leagues) ? favs.leagues : [],
    };
    if (normalized.matches.length === 0 && normalized.teams.length === 0 && normalized.leagues.length === 0) {
      localStorage.removeItem(FAVORITES_STORAGE_KEY);
      firedNotificationKeys.clear();
    } else {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('iziFootballFavoritesApplied', { detail: normalized }));
      if (!options?.silent) {
        window.dispatchEvent(new CustomEvent('iziFootballFavoritesUpdated', { detail: normalized }));
      }
    }
  } catch {
    // ignore
  }
}

export function toggleFavoriteMatch(matchId: string): FavoritesState {
  const current = getFavorites();
  const exists = current.matches.includes(matchId);
  const next: FavoritesState = {
    ...current,
    matches: exists
      ? current.matches.filter((id) => id !== matchId)
      : [...current.matches, matchId],
  };
  saveFavorites(next);
  requestNotificationPermission();
  return next;
}

export function toggleFavoriteTeam(teamId: string): FavoritesState {
  if (!teamId) return getFavorites();
  const current = getFavorites();
  const exists = current.teams.includes(teamId);
  const next: FavoritesState = {
    ...current,
    teams: exists
      ? current.teams.filter((id) => id !== teamId)
      : [...current.teams, teamId],
  };
  saveFavorites(next);
  requestNotificationPermission();
  return next;
}

export function toggleFavoriteLeague(leagueSlug: string): FavoritesState {
  if (!leagueSlug) return getFavorites();
  const current = getFavorites();
  const exists = current.leagues.includes(leagueSlug);
  const next: FavoritesState = {
    ...current,
    leagues: exists
      ? current.leagues.filter((slug) => slug !== leagueSlug)
      : [...current.leagues, leagueSlug],
  };
  saveFavorites(next);
  requestNotificationPermission();
  return next;
}

export function requestNotificationPermission(): void {
  if (typeof window === 'undefined') return;
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (isCapacitorApkRuntime() && bridge?.requestNotificationPermission) {
      bridge.requestNotificationPermission();
    }
  } catch {
    // ignore native permission errors
  }
  if ('Notification' in window) {
    if (Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }
}

interface MatchSnapshot {
  statusState: 'in' | 'pre' | 'post';
  homeScore: number | null;
  awayScore: number | null;
  clock?: string;
  eventKeys: Set<string>;
}

const matchSnapshots = new Map<string, MatchSnapshot>();
const firedNotificationKeys = new Set<string>();

export function checkFootballFavoriteNotifications(
  matches: LiveMatchItem[],
  onNotification: (notif: FootballNotification) => void
): void {
  const favs = getFavorites();
  if (favs.matches.length === 0 && favs.teams.length === 0 && favs.leagues.length === 0) return;

  for (const match of matches) {
    const isFavMatch = favs.matches.includes(match.id);
    const isHomeFav = favs.teams.includes(match.homeTeam.id);
    const isAwayFav = favs.teams.includes(match.awayTeam.id);
    const isLeagueFav = favs.leagues.includes(match.leagueSlug);

    if (!isFavMatch && !isHomeFav && !isAwayFav && !isLeagueFav) continue;

    const prev = matchSnapshots.get(match.id);
    const currentEventKeys = new Set<string>(
      match.events.map((e) => `${e.type}:${e.minute}:${e.playerName}:${e.teamId}`)
    );

    if (!prev) {
      // Seed first snapshot
      matchSnapshots.set(match.id, {
        statusState: match.statusState,
        homeScore: match.homeTeam.score,
        awayScore: match.awayTeam.score,
        clock: match.clock,
        eventKeys: currentEventKeys,
      });
      continue;
    }

    const fire = (
      type: FootballNotification['type'],
      title: string,
      message: string,
      dedupKey: string
    ) => {
      if (firedNotificationKeys.has(dedupKey)) return;
      firedNotificationKeys.add(dedupKey);

      const notif: FootballNotification = {
        id: `${match.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        title,
        message,
        timestamp: Date.now(),
        matchId: match.id,
        leagueName: match.leagueName,
        homeLogo: match.homeTeam.logo,
        awayLogo: match.awayTeam.logo,
      };

      // Persist brief notification history
      try {
        const rawHist = localStorage.getItem(NOTIFICATION_HISTORY_KEY);
        const hist = rawHist ? (JSON.parse(rawHist) as FootballNotification[]) : [];
        const nextHist = [notif, ...(Array.isArray(hist) ? hist : [])].slice(0, 30);
        localStorage.setItem(NOTIFICATION_HISTORY_KEY, JSON.stringify(nextHist));
      } catch {}

      // 1. Android Native Heads-Up Pop-up Notification (top of phone screen) -> auto-collapses into Notification Panel
      let nativePlayedSound = false;
      if (typeof window !== 'undefined') {
        try {
          const bridge = (window as any).KevinAgentBridge;
          if (bridge?.showFootballNotification) {
            nativePlayedSound = Boolean(
              bridge.showFootballNotification(title, message, notif.id, match.id)
            );
          } else if (bridge?.showNotification) {
            nativePlayedSound = Boolean(bridge.showNotification(title, message));
          }
        } catch {}
      }

      // 2. Fallback sound when on Web/PWA or if native channel sound was muted
      if (!nativePlayedSound) {
        try {
          playNewsNotificationSound();
        } catch {}
      }

      // 3. Desktop Electron Native Notification OR Web Notification API (Browser / PWA)
      if (typeof window !== 'undefined') {
        const desktopBridge = (window as any).IziDesktopBridge;
        if (desktopBridge?.isElectron && desktopBridge?.showNotification) {
          try {
            desktopBridge.showNotification({
              title,
              body: message,
              tag: `football:${match.id}`,
            });
          } catch {}
        } else if ('Notification' in window) {
          const postWebNotif = () => {
            try {
              const webNotif = new Notification(title, {
                body: message,
                icon: match.homeTeam.logo || match.awayTeam.logo || '/assets/aistudio/image_020a0787.png',
                tag: dedupKey,
              });
              webNotif.onclick = () => {
                try {
                  window.focus();
                  window.dispatchEvent(
                    new CustomEvent('kevinLiveScoreNotificationTapped', {
                      detail: { matchId: match.id },
                    })
                  );
                  webNotif.close();
                } catch {}
              };
            } catch {}
          };
          if (Notification.permission === 'granted') {
            postWebNotif();
          } else if (Notification.permission === 'default') {
            Notification.requestPermission()
              .then((perm) => {
                if (perm === 'granted') postWebNotif();
              })
              .catch(() => {});
          }
        }
      }

      // 4. In-App Top-of-Screen Heads-Up Pop-up Card event
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(
            new CustomEvent(FOOTBALL_NOTIFICATION_EVENT, {
              detail: notif,
            })
          );
        } catch {}
      }

      onNotification(notif);
    };

    // 1. Kickoff notification
    if (prev.statusState === 'pre' && match.statusState === 'in') {
      fire(
        'kickoff',
        `⚽ Umukino watangiye: ${match.homeTeam.name} vs ${match.awayTeam.name}`,
        `Umukino wa ${match.leagueName} uratangiye ubu ku kibuga!`,
        `kickoff:${match.id}`
      );
    }

    // 2. Goal / Penalty notifications
    const homeScorePrev = prev.homeScore ?? 0;
    const homeScoreCurr = match.homeTeam.score ?? 0;
    const awayScorePrev = prev.awayScore ?? 0;
    const awayScoreCurr = match.awayTeam.score ?? 0;

    if (match.statusState === 'in') {
      if (homeScoreCurr > homeScorePrev) {
        const goalEv = match.events.find(
          (e) => (e.type === 'goal' || e.type === 'penalty' || e.type === 'own_goal') && !prev.eventKeys.has(`${e.type}:${e.minute}:${e.playerName}:${e.teamId}`)
        );
        const scorer = goalEv?.playerName || match.homeTeam.name;
        const isPen = goalEv?.type === 'penalty';
        fire(
          isPen ? 'penalty' : 'goal',
          `⚽ GOAL! ${scorer} (${match.homeTeam.name})`,
          `${match.homeTeam.name} ${homeScoreCurr} - ${awayScoreCurr} ${match.awayTeam.name} (${match.clock || goalEv?.minute || ''})`,
          `goal:${match.id}:home:${homeScoreCurr}`
        );
      }

      if (awayScoreCurr > awayScorePrev) {
        const goalEv = match.events.find(
          (e) => (e.type === 'goal' || e.type === 'penalty' || e.type === 'own_goal') && !prev.eventKeys.has(`${e.type}:${e.minute}:${e.playerName}:${e.teamId}`)
        );
        const scorer = goalEv?.playerName || match.awayTeam.name;
        const isPen = goalEv?.type === 'penalty';
        fire(
          isPen ? 'penalty' : 'goal',
          `⚽ GOAL! ${scorer} (${match.awayTeam.name})`,
          `${match.homeTeam.name} ${homeScoreCurr} - ${awayScoreCurr} ${match.awayTeam.name} (${match.clock || goalEv?.minute || ''})`,
          `goal:${match.id}:away:${awayScoreCurr}`
        );
      }

      // 3. Red card notifications
      for (const ev of match.events) {
        if (ev.type === 'red_card') {
          const evKey = `red_card:${ev.minute}:${ev.playerName}:${ev.teamId}`;
          if (!prev.eventKeys.has(evKey)) {
            fire(
              'red_card',
              `🟥 Red Card: ${ev.playerName}`,
              `${ev.playerName} (${ev.teamName || 'Team'}) yahawe ikarita itukura (${ev.minute}) muri ${match.homeTeam.name} vs ${match.awayTeam.name}!`,
              `red:${match.id}:${ev.playerName}:${ev.minute}`
            );
          }
        }
      }

      // Half Time check
      const isHtNow = /half[ -]?time|\bht\b/i.test(match.statusDetail || '');
      const wasHtPrev = /half[ -]?time|\bht\b/i.test(prev.clock || prev.statusState || '');
      if (isHtNow && !wasHtPrev) {
        fire(
          'halftime',
          `⏱️ Half Time (Igihe cy'ikiruhuko): ${match.homeTeam.name} ${homeScoreCurr} - ${awayScoreCurr} ${match.awayTeam.name}`,
          `Igice cya mbere cy'umukino wa ${match.leagueName} cyarangiye.`,
          `halftime:${match.id}`
        );
      }
    }

    // 4. Endgame / Full time notification
    if (prev.statusState === 'in' && match.statusState === 'post') {
      fire(
        'fulltime',
        `🏁 Umukino urarangiye: ${match.homeTeam.name} ${homeScoreCurr} - ${awayScoreCurr} ${match.awayTeam.name}`,
        `Umukino wa ${match.leagueName} urarangiye! Reba ibitego n'imibare yose muri Live Score.`,
        `fulltime:${match.id}`
      );
    }

    // Update snapshot
    matchSnapshots.set(match.id, {
      statusState: match.statusState,
      homeScore: match.homeTeam.score,
      awayScore: match.awayTeam.score,
      clock: match.clock,
      eventKeys: currentEventKeys,
    });
  }
}

const activeFootballListeners = new Set<(notif: FootballNotification) => void>();

export function notifyFootballScoresSnapshot(matches: LiveMatchItem[]): void {
  if (!Array.isArray(matches) || matches.length === 0) return;
  const emit = (notif: FootballNotification) => {
    for (const listener of activeFootballListeners) {
      try {
        listener(notif);
      } catch {}
    }
  };
  checkFootballFavoriteNotifications(matches, emit);
}

export function startFootballNotificationWatcher(
  onNotification: (notif: FootballNotification) => void
): () => void {
  let active = true;
  activeFootballListeners.add(onNotification);

  const poll = async () => {
    if (!active) return;
    try {
      const res = await fetchRealFootballScores(false);
      if (res && Array.isArray(res.matches)) {
        checkFootballFavoriteNotifications(res.matches, onNotification);
      }
    } catch {
      // ignore
    }
  };

  // Immediate check with cache if available, then immediately fetch fresh scores
  const cached = getCachedFootballScores();
  if (cached?.matches) {
    checkFootballFavoriteNotifications(cached.matches, onNotification);
  }
  void poll();

  const intervalId = window.setInterval(poll, 25_000);
  return () => {
    active = false;
    activeFootballListeners.delete(onNotification);
    window.clearInterval(intervalId);
  };
}
