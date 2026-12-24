import { type Mt5AutoAgentLogEntry, formatMt5AgentTimestamp } from '../services/mt5BridgeService';

export function explainMt5AgentLog(
  entry: Mt5AutoAgentLogEntry,
  language: 'rw' | 'en' | 'fr' | 'sw' = 'rw'
): { title: string; explanation: string; badgeVariant: 'success' | 'warning' | 'danger' | 'info' | 'neutral' } {
  const event = (entry.event || '').toUpperCase();
  const symbol = entry.symbol ? `[${entry.symbol}]` : '';
  const detail = entry.detail || '';
  const timeStr = formatMt5AgentTimestamp(entry.time);

  if (language === 'en') {
    if (event.includes('AGENT_STARTED') || event === 'START') {
      return {
        title: `MT5 Agent Started ${symbol}`,
        explanation: `Autonomous agent successfully started monitoring markets and executing strategy rules. (${detail || 'Scanning active'}) — ${timeStr}`,
        badgeVariant: 'success',
      };
    }
    if (event.includes('AGENT_STOPPED') || event === 'STOP') {
      return {
        title: `MT5 Agent Stopped ${symbol}`,
        explanation: `Autonomous agent was stopped. (${detail || 'Stopped by user'}) — ${timeStr}`,
        badgeVariant: 'warning',
      };
    }
    if (event.includes('KILL_SWITCH')) {
      return {
        title: `🚨 KILL SWITCH TRIGGERED ${symbol}`,
        explanation: `Daily drawdown limit reached! Agent has automatically halted all new trades to protect your account. (${detail}) — ${timeStr}`,
        badgeVariant: 'danger',
      };
    }
    if (event.includes('OPEN_TRADE') || event.includes('EXECUTE')) {
      return {
        title: `🟢 New Trade Opened ${symbol}`,
        explanation: `Agent executed a new position based on high-probability technical analysis and risk parameters. (${detail}) — ${timeStr}`,
        badgeVariant: 'success',
      };
    }
    if (event.includes('BREAK_EVEN')) {
      return {
        title: `🛡️ Break-Even Secured ${symbol}`,
        explanation: `Stop-loss has been moved to entry price to lock in zero risk on this trade. (${detail}) — ${timeStr}`,
        badgeVariant: 'info',
      };
    }
    if (event.includes('TRAILING_STOP') || event.includes('TRAILING')) {
      return {
        title: `📈 Trailing Stop Adjusted ${symbol}`,
        explanation: `Stop-loss updated dynamically to lock in trailing profits as the market moves in our favor. (${detail}) — ${timeStr}`,
        badgeVariant: 'info',
      };
    }
    if (event.includes('HOLD')) {
      return {
        title: `⏳ Market Hold / No Trade ${symbol}`,
        explanation: `No trade executed. Market conditions or confidence score did not meet entry thresholds. (${detail || 'Scanning trend and key levels'}) — ${timeStr}`,
        badgeVariant: 'neutral',
      };
    }
    if (event.includes('SKIP_SPREAD')) {
      return {
        title: `⚠️ Spread Too High (${symbol})`,
        explanation: `Skipped trading because current spread exceeds the max allowed points threshold. (${detail}) — ${timeStr}`,
        badgeVariant: 'warning',
      };
    }
    if (event.includes('RATE_LIMIT') || event.includes('429')) {
      return {
        title: `🔄 Gemini Rate Limit (429)`,
        explanation: `Primary API key reached quota limit; automatically rotated to next available key in pool. (${detail}) — ${timeStr}`,
        badgeVariant: 'warning',
      };
    }
    if (event.includes('GEMINI_ERR') || event.includes('11001') || event.includes('GETADDRINFO')) {
      return {
        title: `🌐 Connection / Gemini Error`,
        explanation: `Network or DNS lookup failure when communicating with Gemini AI. (${detail}) — ${timeStr}`,
        badgeVariant: 'danger',
      };
    }
    return {
      title: `${entry.event} ${symbol}`,
      explanation: `${detail || 'MT5 Agent diagnostic log event recorded.'} — ${timeStr}`,
      badgeVariant: 'neutral',
    };
  }

  // Kinyarwanda (Default)
  if (event.includes('AGENT_STARTED') || event === 'START') {
    return {
      title: `🤖 MT5 Agent Yatangiye ${symbol}`,
      explanation: `Agatsinda k'ubwenge bw'ubukorikori (Agent) katangiye gukurikirana isoko no gusesengura ibipimo bya trading. (${detail || 'Gukurikirana biratangiye'}) — ${timeStr}`,
      badgeVariant: 'success',
    };
  }
  if (event.includes('AGENT_STOPPED') || event === 'STOP') {
    return {
      title: `🛑 MT5 Agent Yahagaritswe ${symbol}`,
      explanation: `Agent yahagaritse gukurikirana isoko. (${detail || 'Yahagaritswe n\'umukoresha'}) — ${timeStr}`,
      badgeVariant: 'warning',
    };
  }
  if (event.includes('KILL_SWITCH')) {
    return {
      title: `🚨 IGITABAZO: KILL SWITCH YASMISE ${symbol}`,
      explanation: `Igihombo cy'uyu munsi cyageze ku rugero rwa nyuma rwemewe! Agent yahise ihagarika burundu gufungura izindi trades nshya kugira ngo irinde konti yawe. (${detail}) — ${timeStr}`,
      badgeVariant: 'danger',
    };
  }
  if (event.includes('OPEN_TRADE') || event.includes('EXECUTE')) {
    return {
      title: `🟢 Trade Nshya Yafunguwe ${symbol}`,
      explanation: `Agent yasanze amahirwe y'isoko ari hejuru ihita ifungura trade (BUY/SELL) ikoresheje lot yagenwe hamwe na Stop Loss na Take Profit nziza. (${detail}) — ${timeStr}`,
      badgeVariant: 'success',
    };
  }
  if (event.includes('BREAK_EVEN')) {
    return {
      title: `🛡️ Break-Even Yashyizweho ${symbol}`,
      explanation: `Stop-Loss yimuwe ikagera ku giciro cyatangiriyeho (Entry). Ibi bivuze ko iyi trade yamaze kuba nta gihombo ishobora kongera kugira (0 risk). (${detail}) — ${timeStr}`,
      badgeVariant: 'info',
    };
  }
  if (event.includes('TRAILING_STOP') || event.includes('TRAILING')) {
    return {
      title: `📈 Trailing Stop Yihindurije ${symbol}`,
      explanation: `Stop-Loss yimuwe mu buryo bwa kizana kugira ngo irinde inyungu (profits) zamaze kuboneka uko isoko rikomeza kwerekeza aho twifuza. (${detail}) — ${timeStr}`,
      badgeVariant: 'info',
    };
  }
  if (event.includes('HOLD')) {
    return {
      title: `⏳ Isoko Riragenzurwa (Nta Trade) ${symbol}`,
      explanation: `Nta trade yafunguwe kuko ubwinshi bw'icyizere (confidence score) buri hasi cyangwa isoko ritarasobanuka neza. (${detail || 'Gusesengura imiterere y\'isoko n\'ibiciro'}) — ${timeStr}`,
      badgeVariant: 'neutral',
    };
  }
  if (event.includes('SKIP_SPREAD')) {
    return {
      title: `⚠️ Spread Nini Cyane ${symbol}`,
      explanation: `Agent yirengagije gufungura trade kuko ikinyuranyo cy'ibiciro (spread) kiri hejuru cyane ugereranyije n'ibipimo byemewe. (${detail}) — ${timeStr}`,
      badgeVariant: 'warning',
    };
  }
  if (event.includes('RATE_LIMIT') || event.includes('429')) {
    return {
      title: `🔄 API Quota Yageze Ku iherezo (429)`,
      explanation: `Gemini API key yari ikoreshejwe yageze ku mpera y'uburenganzira bw'umunsi; Agent yahise yimukira kuri key ikurikira mu buryo bwihuta. (${detail}) — ${timeStr}`,
      badgeVariant: 'warning',
    };
  }
  if (event.includes('GEMINI_ERR') || event.includes('11001') || event.includes('GETADDRINFO')) {
    return {
      title: `🌐 Ikibazo cy'Interineti cyangwa Gemini`,
      explanation: `Interineti yavuyeho cyangwa urushimwe rwa DNS ntirwashobora guhuza na seriveri ya Gemini. (${detail}) — ${timeStr}`,
      badgeVariant: 'danger',
    };
  }
  return {
    title: `${entry.event} ${symbol}`,
    explanation: `${detail || 'Amakuru y\'igenzura rya MT5 Agent.'} — ${timeStr}`,
    badgeVariant: 'neutral',
  };
}
