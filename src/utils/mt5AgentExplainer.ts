import { type Mt5AutoAgentLogEntry, formatMt5AgentTimestamp } from '../services/mt5BridgeService';

export function explainMt5AgentLog(
  entry: Mt5AutoAgentLogEntry,
  language: 'rw' | 'en' | 'fr' | 'sw' = 'rw'
): { title: string; explanation: string; badgeVariant: 'success' | 'warning' | 'danger' | 'info' | 'neutral' } {
  const event = (entry.event || '').toUpperCase();
  const symbol = entry.symbol ? `[${entry.symbol}]` : '';
  const detail = entry.detail || '';

  if (language === 'en') {
    if (event.includes('AGENT_STARTED') || event === 'START') {
      return {
        title: `MT5 Agent Started ${symbol}`,
        explanation: `Autonomous agent successfully started monitoring markets and executing strategy rules. (${detail || 'Scanning active'})`,
        badgeVariant: 'success',
      };
    }
    if (event.includes('AGENT_STOPPED') || event === 'STOP') {
      return {
        title: `MT5 Agent Stopped ${symbol}`,
        explanation: `Autonomous agent was stopped. (${detail || 'Stopped by user'})`,
        badgeVariant: 'warning',
      };
    }
    if (event.includes('KILL_SWITCH')) {
      return {
        title: `🚨 KILL SWITCH TRIGGERED ${symbol}`,
        explanation: `Daily drawdown limit reached! Agent has automatically halted all new trades to protect your account. (${detail})`,
        badgeVariant: 'danger',
      };
    }
    if (event.includes('OPEN_TRADE') || event.includes('EXECUTE')) {
      return {
        title: `🟢 New Trade Opened ${symbol}`,
        explanation: `Agent executed a new position based on high-probability technical analysis and risk parameters. (${detail})`,
        badgeVariant: 'success',
      };
    }
    if (event.includes('BREAK_EVEN')) {
      return {
        title: `🛡️ Break-Even Secured ${symbol}`,
        explanation: `Stop-loss has been moved to entry price to lock in zero risk on this trade. (${detail})`,
        badgeVariant: 'info',
      };
    }
    if (event.includes('TRAILING_STOP') || event.includes('TRAILING')) {
      return {
        title: `📈 Trailing Stop Adjusted ${symbol}`,
        explanation: `Stop-loss updated dynamically to lock in trailing profits as the market moves in our favor. (${detail})`,
        badgeVariant: 'info',
      };
    }
    if (event.includes('HOLD')) {
      return {
        title: `⏳ Market Hold / No Trade ${symbol}`,
        explanation: `No trade executed. Market conditions or confidence score did not meet entry thresholds. (${detail || 'Scanning trend and key levels'})`,
        badgeVariant: 'neutral',
      };
    }
    if (event.includes('SKIP_SPREAD')) {
      return {
        title: `⚠️ Spread Too High (${symbol})`,
        explanation: `Skipped trading because current spread exceeds the max allowed points threshold. (${detail})`,
        badgeVariant: 'warning',
      };
    }
    if (event.includes('RATE_LIMIT') || event.includes('429')) {
      return {
        title: `🔄 Izi AI Rate Limit (429)`,
        explanation: `Primary API key reached quota limit; automatically rotated to next available key in pool. (${detail})`,
        badgeVariant: 'warning',
      };
    }
    if (event.includes('GEMINI_ERR') || event.includes('IZI_AI_ERR') || event.includes('11001') || event.includes('GETADDRINFO')) {
      return {
        title: `🌐 Connection / Izi AI Error`,
        explanation: `Network or DNS lookup failure when communicating with Izi AI server. (${detail})`,
        badgeVariant: 'danger',
      };
    }
    return {
      title: `${entry.event} ${symbol}`,
      explanation: `${detail || 'MT5 Agent diagnostic log event recorded.'}`,
      badgeVariant: 'neutral',
    };
  }

  // Kinyarwanda (Default)
  if (event.includes('AGENT_STARTED') || event === 'START') {
    return {
      title: `🤖 MT5 Agent Yatangiye ${symbol}`,
      explanation: `Agatsinda k'ubwenge bw'ubukorikori (Agent) katangiye gukurikirana isoko no gusesengura ibipimo bya trading. (${detail || 'Gukurikirana biratangiye'})`,
      badgeVariant: 'success',
    };
  }
  if (event.includes('AGENT_STOPPED') || event === 'STOP') {
    return {
      title: `🛑 MT5 Agent Yahagaritswe ${symbol}`,
      explanation: `Agent yahagaritse gukurikirana isoko. (${detail || 'Yahagaritswe n\'umukoresha'})`,
      badgeVariant: 'warning',
    };
  }
  if (event.includes('KILL_SWITCH')) {
    return {
      title: `🚨 IGITABAZO: KILL SWITCH YASMISE ${symbol}`,
      explanation: `Igihombo cy'uyu munsi cyageze ku rugero rwa nyuma rwemewe! Agent yahise ihagarika burundu gufungura izindi trades nshya kugira ngo irinde konti yawe. (${detail})`,
      badgeVariant: 'danger',
    };
  }
  if (event.includes('OPEN_TRADE') || event.includes('EXECUTE')) {
    return {
      title: `🟢 Trade Nshya Yafunguwe ${symbol}`,
      explanation: `Agent yasanze amahirwe y'isoko ari hejuru ihita ifungura trade (BUY/SELL) ikoresheje lot yagenwe hamwe na Stop Loss na Take Profit nziza. (${detail})`,
      badgeVariant: 'success',
    };
  }
  if (event.includes('BREAK_EVEN')) {
    return {
      title: `🛡️ Break-Even Yashyizweho ${symbol}`,
      explanation: `Stop-Loss yimuwe ikagera ku giciro cyatangiriyeho (Entry). Ibi bivuze ko iyi trade yamaze kuba nta gihombo ishobora kongera kugira (0 risk). (${detail})`,
      badgeVariant: 'info',
    };
  }
  if (event.includes('TRAILING_STOP') || event.includes('TRAILING')) {
    return {
      title: `📈 Trailing Stop Yihindurije ${symbol}`,
      explanation: `Stop-Loss yimuwe mu buryo bwa kizana kugira ngo irinde inyungu (profits) zamaze kuboneka uko isoko rikomeza kwerekeza aho twifuza. (${detail})`,
      badgeVariant: 'info',
    };
  }
  if (event.includes('HOLD')) {
    return {
      title: `⏳ Isoko Riragenzurwa (Nta Trade) ${symbol}`,
      explanation: `Nta trade yafunguwe kuko ubwinshi bw'icyizere (confidence score) buri hasi cyangwa isoko ritarasobanuka neza. (${detail || 'Gusesengura imiterere y\'isoko n\'ibiciro'})`,
      badgeVariant: 'neutral',
    };
  }
  if (event.includes('SKIP_SPREAD')) {
    return {
      title: `⚠️ Spread Nini Cyane ${symbol}`,
      explanation: `Agent yirengagije gufungura trade kuko ikinyuranyo cy'ibiciro (spread) kiri hejuru cyane ugereranyije n'ibipimo byemewe. (${detail})`,
      badgeVariant: 'warning',
    };
  }
  if (event.includes('RATE_LIMIT') || event.includes('429')) {
    return {
      title: `🔄 API Quota Yageze Ku iherezo (429)`,
      explanation: `Izi AI API key yari ikoreshejwe yageze ku mpera y'uburenganzira bw'umunsi; Agent yahise yimukira kuri key ikurikira mu buryo bwihuta. (${detail})`,
      badgeVariant: 'warning',
    };
  }
  if (event.includes('GEMINI_ERR') || event.includes('IZI_AI_ERR') || event.includes('11001') || event.includes('GETADDRINFO')) {
    return {
      title: `🌐 Ikibazo cy'Interineti cyangwa Izi AI`,
      explanation: `Interineti yavuyeho cyangwa urushimwe rwa DNS ntirwashobora guhuza na seriveri ya Izi AI. (${detail})`,
      badgeVariant: 'danger',
    };
  }
  return {
    title: `${entry.event} ${symbol}`,
    explanation: `${detail || 'Amakuru y\'igenzura rya MT5 Agent.'}`,
    badgeVariant: 'neutral',
  };
}

export function generateProTraderAnalysisPost(
  entry: Mt5AutoAgentLogEntry,
  language: 'rw' | 'en' = 'rw'
): string {
  const event = (entry.event || '').toUpperCase();
  const symbol = entry.symbol || 'MARKET';
  const detail = entry.detail || '';
  const timeStr = formatMt5AgentTimestamp(entry.time);

  if (language === 'en') {
    return `### 📊 MT5 Agent Pro-Trader Analysis [${symbol}]
> **Event:** \`${entry.event}\` | **Time:** ${timeStr}

1. **Market Action & Decision:**
   - **Summary:** ${detail || 'Automated agent scan completed.'}
   - **Context:** Evaluated order flow, volatility, and risk boundaries for ${symbol}.

2. **Structure & Momentum Analysis:**
   - **Trend / Volatility:** Checked moving average slope and ATR-14 volatility.
   - **Rationale:** The decision to ${event.includes('OPEN') ? 'execute position' : event.includes('HOLD') ? 'stay flat / hold' : 'manage active risk'} aligns with strict algorithmic criteria to avoid chop and capture high-probability momentum.

3. **Key Levels & Next Triggers:**
   - **Breakout / Reversal Triggers:** Watch recent swing high/low boundaries for continuation or pullback confirmation.
   - **Invalidation:** Price breaking past the technical swing boundary will trigger risk-off protocol.

4. **Risk Management Discipline:**
   - **Protection:** Strict Stop-Loss, take-profit, and automatic break-even / trailing stop protocols remain fully active. Never risk more than the maximum daily drawdown limit.`;
  }

  // Kinyarwanda Pro-Trader Breakdown
  return `### 📊 Isesengura ry'Abahanga (Pro-Trader Analysis) - [${symbol}]
> **Igikorwa:** \`${entry.event}\` | **Isaha:** ${timeStr}

1. **Ibyabaye n'Umwanzuro (Action & Decision):**
   - **Ubutumwa:** ${detail || 'Igenzura ry\'isoko ryarangiye neza.'}
   - **Gusesengura:** Isoko rya ${symbol} ryagenzuwe hashingiwe ku ngingo z'ubwenge bw'ubukorikori n'amabwiriza ya risk management.

2. **Imiterere y'Isoko n'Umuvuduko (Structure & Momentum):**
   - **Uko isoko rihagaze:** Hasesenguwe icyerekezo cy'isoko (trend), EMA, hamwe na ATR-14 (volatility).
   - **Impamvu y'umwanzuro:** Gufata umwanzuro wo ${event.includes('OPEN') ? 'gufungura trade' : event.includes('HOLD') ? 'gutegereza (HOLD)' : 'guhindura imicungire y\'ibyago'} bikorerwa mu buryo bwa algorithmic kugira ngo hirindwe guhomba ku isoko rifite akajagari.

3. **Icyo Umucuruzi Akwiye Gukurikira (Next Trigger & Key Levels):**
   - **Aho wita:** Reba ibyemezo by'ingenzi (Support na Resistance / Swing High & Low) kugira ngo umenye niba isoko riri bukomeze icyerekezo cyangwa risubire inyuma.
   - **Igihe cyo guhagarika:** Igiciro nikirenga imbibi z'ubwirinzi, gahunda yo kurinda konti ihita yikora.

4. **Imicungire y'Ibyago (Risk Management Note):**
   - **Uburinzi:** Gahunda ya Stop-Loss, Take-Profit, Break-Even na Trailing Stop ikomeza kurinda inyungu zawe. Ntukigera urenza umubare w'igihombo wemerewe ku munsi.`;
}
