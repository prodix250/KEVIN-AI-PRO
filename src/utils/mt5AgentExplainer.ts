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

function readNum(data: Record<string, unknown> | undefined, key: string): number | null {
  if (!data) return null;
  const val = data[key];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function readStr(data: Record<string, unknown> | undefined, key: string): string | null {
  if (!data) return null;
  const val = data[key];
  if (typeof val === 'string' && val.trim() !== '') return val.trim();
  return null;
}

function inferPriceDecimals(symbol: string, refPrice: number | null): number {
  const sym = symbol.toUpperCase();
  if (sym.includes('XAU') || sym.includes('GOLD') || sym.includes('XAG')) return 2;
  if (sym.includes('JPY')) return 3;
  if (sym.includes('BTC') || sym.includes('ETH') || sym.includes('US30') || sym.includes('NAS100') || sym.includes('USTEC') || sym.includes('US500')) return 2;
  if (refPrice !== null) {
    const abs = Math.abs(refPrice);
    if (abs >= 100) return 2;
    if (abs >= 10) return 3;
  }
  return 5;
}

function formatPrice(val: number | null, digits: number): string | null {
  if (val === null || !Number.isFinite(val)) return null;
  return val.toFixed(digits);
}

function formatConfidence(raw: number | null): string | null {
  if (raw === null || !Number.isFinite(raw)) return null;
  const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
  return `${Math.round(pct)}%`;
}

function sanitizeIziBrandText(text: string): string {
  return text.replace(/\bGemini\b/gi, 'Izi AI').trim();
}

export function buildProTraderAnalysis(
  entry: Mt5AutoAgentLogEntry,
  language: 'rw' | 'en' = 'rw'
): string {
  const event = (entry.event || 'SCAN').toUpperCase();
  const symbol = (entry.symbol || readStr(entry.data, 'symbol') || 'MARKET').toUpperCase();
  const cleanDetail = sanitizeIziBrandText(entry.detail || '');
  const timeStr = formatMt5AgentTimestamp(entry.time);
  const data = entry.data;

  const timeframe = readStr(data, 'timeframe') || 'H1 + M15';
  const bid = readNum(data, 'bid');
  const ask = readNum(data, 'ask');
  const spread = readNum(data, 'spread');
  const h1Bias = readStr(data, 'h1_bias');
  const h1Ema20 = readNum(data, 'h1_ema20');
  const h1Ema50 = readNum(data, 'h1_ema50');
  const h1Rsi14 = readNum(data, 'h1_rsi14');
  const ema20 = readNum(data, 'ema20');
  const ema50 = readNum(data, 'ema50');
  const rsi14 = readNum(data, 'rsi14');
  const atr14 = readNum(data, 'atr14');
  const swingHigh = readNum(data, 'swing_high');
  const swingLow = readNum(data, 'swing_low');
  const confidence = formatConfidence(readNum(data, 'confidence'));
  const side = readStr(data, 'side')?.toUpperCase() || null;
  const lot = readNum(data, 'lot');
  const entryPrice = readNum(data, 'entry');
  const sl = readNum(data, 'sl');
  const tp = readNum(data, 'tp');
  const rr = readNum(data, 'rr');
  const ticket = readNum(data, 'ticket');
  const newSl = readNum(data, 'new_sl');
  const profitPips = readNum(data, 'profit_pips');

  const refPrice = entryPrice ?? bid ?? ask ?? ema20 ?? ema50 ?? h1Ema20 ?? swingHigh ?? swingLow;
  const digits = inferPriceDecimals(symbol, refPrice);
  const fmtP = (n: number | null) => formatPrice(n, digits);

  const isOpenTrade = event.includes('OPEN_TRADE') || event.includes('EXECUTE');
  const isBreakEven = event.includes('BREAK_EVEN');
  const isTrailing = event.includes('TRAILING_STOP') || event.includes('TRAILING');
  const isKillSwitch = event.includes('KILL_SWITCH');
  const isHold = event.includes('HOLD');
  const isSkipSpread = event.includes('SKIP_SPREAD');
  const isRejectLevels = event.includes('REJECT_LEVELS');
  const isRejectRr = event.includes('REJECT_RR');
  const isRateLimit = event.includes('RATE_LIMIT') || event.includes('429');
  const isAiError = event.includes('IZI_AI_ERR') || event.includes('GEMINI_ERR') || event.includes('11001') || event.includes('GETADDRINFO');

  const actionLabelEn = isOpenTrade
    ? side || 'OPEN_TRADE'
    : isHold
      ? 'HOLD'
      : isBreakEven
        ? 'BREAK_EVEN'
        : isTrailing
          ? 'TRAILING_STOP'
          : isKillSwitch
            ? 'KILL_SWITCH'
            : isSkipSpread
              ? 'SKIP_SPREAD'
              : isRejectLevels
                ? 'REJECT_LEVELS'
                : isRejectRr
                  ? 'REJECT_RR'
                  : isRateLimit
                    ? 'RATE_LIMIT'
                    : isAiError
                      ? 'IZI_AI_ERR'
                      : event;

  const actionLabelRw = isOpenTrade
    ? side
      ? `${side} (Fungura Trade)`
      : 'OPEN_TRADE (Fungura Trade)'
    : isHold
      ? 'HOLD (Tegereza)'
      : isBreakEven
        ? 'BREAK_EVEN (Zero Risk Lock)'
        : isTrailing
          ? 'TRAILING_STOP (Gukurikira Inyungu)'
          : isKillSwitch
            ? 'KILL_SWITCH (Guhagarika Byihuse)'
            : isSkipSpread
              ? 'SKIP_SPREAD (Spread Nini)'
              : isRejectLevels
                ? 'REJECT_LEVELS (Levels Zidasobanutse)'
                : isRejectRr
                  ? 'REJECT_RR (Risk:Reward Nto)'
                  : isRateLimit
                    ? 'RATE_LIMIT (Guhindura Key)'
                    : isAiError
                      ? 'IZI_AI_ERR (Ikibazo cya Connection)'
                      : event;

  const describeRsi = (val: number | null, lang: 'rw' | 'en'): string | null => {
    if (val === null) return null;
    if (lang === 'en') {
      if (val >= 70) return `${val.toFixed(1)} (overbought — exhaustion risk)`;
      if (val <= 30) return `${val.toFixed(1)} (oversold — rebound risk)`;
      if (val >= 55) return `${val.toFixed(1)} (bullish momentum)`;
      if (val <= 45) return `${val.toFixed(1)} (bearish momentum)`;
      return `${val.toFixed(1)} (neutral / balanced)`;
    }
    if (val >= 70) return `${val.toFixed(1)} (overbought — isoko ryazamutse cyane, rishobora gusubira inyuma)`;
    if (val <= 30) return `${val.toFixed(1)} (oversold — isoko ryamanutse cyane, rishobora kongera kuzamuka)`;
    if (val >= 55) return `${val.toFixed(1)} (imbaraga zo kuzamuka / bullish momentum)`;
    if (val <= 45) return `${val.toFixed(1)} (imbaraga zo kumanuka / bearish momentum)`;
    return `${val.toFixed(1)} (neutral / riringaniye)`;
  };

  const describePriceVsEma = (lang: 'rw' | 'en'): string | null => {
    const px = bid ?? entryPrice ?? ask;
    if (px === null || (ema20 === null && ema50 === null)) return null;
    const parts: string[] = [];
    if (ema20 !== null) {
      parts.push(
        lang === 'en'
          ? `Price ${fmtP(px)} is ${px >= ema20 ? 'above' : 'below'} EMA20 (${fmtP(ema20)})`
          : `Igiciro ${fmtP(px)} kiri ${px >= ema20 ? 'hejuru ya' : 'munsi ya'} EMA20 (${fmtP(ema20)})`
      );
    }
    if (ema50 !== null) {
      parts.push(
        lang === 'en'
          ? `${px >= ema50 ? 'above' : 'below'} EMA50 (${fmtP(ema50)})`
          : `${px >= ema50 ? 'hejuru ya' : 'munsi ya'} EMA50 (${fmtP(ema50)})`
      );
    }
    if (ema20 !== null && ema50 !== null) {
      const crossText =
        ema20 > ema50
          ? lang === 'en'
            ? 'bullish EMA20 > EMA50 alignment'
            : 'icyerekezo cya bullish (EMA20 > EMA50)'
          : ema20 < ema50
            ? lang === 'en'
              ? 'bearish EMA20 < EMA50 alignment'
              : 'icyerekezo cya bearish (EMA20 < EMA50)'
            : lang === 'en'
              ? 'flat EMA crossover'
              : 'EMA zirahura (sideways)';
      parts.push(crossText);
    }
    return parts.join(', ');
  };

  if (language === 'en') {
    const structureBullets: string[] = [];
    if (h1Bias || h1Ema20 !== null || h1Ema50 !== null || h1Rsi14 !== null) {
      const h1Bits: string[] = [];
      if (h1Bias) h1Bits.push(`Bias: **${h1Bias.toUpperCase()}**`);
      if (h1Ema20 !== null) h1Bits.push(`EMA20: \`${fmtP(h1Ema20)}\``);
      if (h1Ema50 !== null) h1Bits.push(`EMA50: \`${fmtP(h1Ema50)}\``);
      if (h1Rsi14 !== null) h1Bits.push(`RSI14: ${describeRsi(h1Rsi14, 'en')}`);
      structureBullets.push(`- **H1 Higher-Timeframe:** ${h1Bits.join(' | ')}`);
    }

    const m15Bits: string[] = [];
    const emaRel = describePriceVsEma('en');
    if (emaRel) m15Bits.push(emaRel);
    if (rsi14 !== null) m15Bits.push(`RSI14: ${describeRsi(rsi14, 'en')}`);
    if (m15Bits.length > 0) {
      structureBullets.push(`- **Execution Structure (${timeframe}):** ${m15Bits.join(' • ')}`);
    }

    const quoteBits: string[] = [];
    if (bid !== null) quoteBits.push(`Bid: \`${fmtP(bid)}\``);
    if (ask !== null) quoteBits.push(`Ask: \`${fmtP(ask)}\``);
    if (spread !== null) quoteBits.push(`Spread: \`${spread}\` pts`);
    if (atr14 !== null) quoteBits.push(`ATR14: \`${fmtP(atr14)}\``);
    if (quoteBits.length > 0) {
      structureBullets.push(`- **Volatility & Liquidity:** ${quoteBits.join(' | ')}`);
    }

    if (cleanDetail) {
      structureBullets.push(`- **Why Izi AI acted this way:** ${cleanDetail}`);
    } else if (structureBullets.length === 0) {
      structureBullets.push(`- **Scan Note:** Evaluated ${symbol} on ${timeframe} for multi-timeframe trend alignment, momentum, and spread quality.`);
    }

    const levelBullets: string[] = [];
    if (isOpenTrade && (entryPrice !== null || sl !== null || tp !== null)) {
      const tradeParts: string[] = [];
      if (lot !== null) tradeParts.push(`Lot: \`${lot}\``);
      if (entryPrice !== null) tradeParts.push(`Entry: \`${fmtP(entryPrice)}\``);
      if (sl !== null) tradeParts.push(`SL: \`${fmtP(sl)}\``);
      if (tp !== null) tradeParts.push(`TP: \`${fmtP(tp)}\``);
      if (rr !== null) tradeParts.push(`R:R: \`1:${rr.toFixed(2)}\``);
      if (ticket !== null) tradeParts.push(`Ticket: \`#${ticket}\``);
      levelBullets.push(`- **Active Trade Levels:** ${tradeParts.join(' | ')}`);
    }
    if ((isBreakEven || isTrailing) && (newSl !== null || profitPips !== null || ticket !== null)) {
      const modParts: string[] = [];
      if (ticket !== null) modParts.push(`Ticket: \`#${ticket}\``);
      if (newSl !== null) modParts.push(`New SL: \`${fmtP(newSl)}\``);
      if (profitPips !== null) modParts.push(`Locked/Profit: \`${profitPips.toFixed(1)} pips\``);
      levelBullets.push(`- **Stop Adjustment:** ${modParts.join(' | ')}`);
    }
    if (swingHigh !== null || swingLow !== null) {
      if (swingHigh !== null) {
        levelBullets.push(`- **Key Resistance (Swing High):** \`${fmtP(swingHigh)}\` — clean close above signals bullish continuation.`);
      }
      if (swingLow !== null) {
        levelBullets.push(`- **Key Support (Swing Low):** \`${fmtP(swingLow)}\` — break below opens bearish downside.`);
      }
    }
    if (levelBullets.length === 0) {
      levelBullets.push(`- **Watch Zones:** Monitor the latest ${symbol} swing high/low boundaries and clean momentum breakouts on ${timeframe} before committing capital.`);
    }

    const riskText = isOpenTrade
      ? `Position opened with disciplined SL/TP sizing${rr !== null ? ` (R:R \`1:${rr.toFixed(2)}\`)` : ''}${lot !== null ? ` and \`${lot}\` lot` : ''}. Break-Even and Trailing Stop rules will automatically protect capital as profit expands.`
      : isBreakEven
        ? `Stop-Loss moved to Entry price${newSl !== null ? ` (\`${fmtP(newSl)}\`)` : ''}${profitPips !== null ? ` after reaching \`+${profitPips.toFixed(1)} pips\`` : ''} — downside risk on this trade is now neutralized.`
        : isTrailing
          ? `Trailing Stop stepped closer to market${newSl !== null ? ` (\`${fmtP(newSl)}\`)` : ''}${profitPips !== null ? ` guarding \`+${profitPips.toFixed(1)} pips\`` : ''} to lock in realized gains while staying in trend.`
          : isKillSwitch
            ? `Daily loss cap hit — Izi AI halted all new trade executions to safeguard account equity until the next session reset.`
            : isSkipSpread
              ? `Trade skipped because live spread${spread !== null ? ` (\`${spread}\` pts)` : ''} exceeded the safe execution threshold. Avoiding wide spreads prevents instant slippage losses.`
              : isRejectRr
                ? `Setup rejected because Risk-to-Reward${rr !== null ? ` (\`1:${rr.toFixed(2)}\`)` : ''} fell below minimum profitability standards. Protecting capital beats forcing weak setups.`
                : isRejectLevels
                  ? `Order blocked because Entry/SL/TP geometry failed broker stop-level validation. Capital remains 100% protected.`
                  : isRateLimit
                    ? `Temporary API quota cap reached (429); Izi AI rotates keys automatically so live market monitoring stays intact.`
                    : isAiError
                      ? `Network or Izi AI connectivity hiccup occurred during this scan — no blind order was placed. Safety first.`
                      : `Holding flat protects capital against choppy, low-confluence conditions. Izi AI waits strictly for aligned H1 + M15 setups with solid Risk-to-Reward.`;

    return `### MT5 Agent Analysis • **${symbol}**
> **Time:** ${timeStr} • **Timeframe:** \`${timeframe}\`

**Decision & Confidence:**
- **Action:** \`${actionLabelEn}\` on **${symbol}** (\`${timeframe}\`)${confidence ? ` • **Confidence:** \`${confidence}\`` : ''}${ticket !== null && !isOpenTrade ? ` • **Ticket:** \`#${ticket}\`` : ''}

**Market Structure & Momentum:**
${structureBullets.join('\n')}

**Key Levels & Trigger:**
${levelBullets.join('\n')}

**Risk Management:**
- ${riskText}`;
  }

  // Kinyarwanda (Default)
  const structureBulletsRw: string[] = [];
  if (h1Bias || h1Ema20 !== null || h1Ema50 !== null || h1Rsi14 !== null) {
    const h1Bits: string[] = [];
    if (h1Bias) h1Bits.push(`Icyerekezo: **${h1Bias.toUpperCase()}**`);
    if (h1Ema20 !== null) h1Bits.push(`EMA20: \`${fmtP(h1Ema20)}\``);
    if (h1Ema50 !== null) h1Bits.push(`EMA50: \`${fmtP(h1Ema50)}\``);
    if (h1Rsi14 !== null) h1Bits.push(`RSI14: ${describeRsi(h1Rsi14, 'rw')}`);
    structureBulletsRw.push(`- **H1 Trend Bias:** ${h1Bits.join(' | ')}`);
  }

  const m15BitsRw: string[] = [];
  const emaRelRw = describePriceVsEma('rw');
  if (emaRelRw) m15BitsRw.push(emaRelRw);
  if (rsi14 !== null) m15BitsRw.push(`RSI14: ${describeRsi(rsi14, 'rw')}`);
  if (m15BitsRw.length > 0) {
    structureBulletsRw.push(`- **Imiterere ya ${timeframe}:** ${m15BitsRw.join(' • ')}`);
  }

  const quoteBitsRw: string[] = [];
  if (bid !== null) quoteBitsRw.push(`Bid: \`${fmtP(bid)}\``);
  if (ask !== null) quoteBitsRw.push(`Ask: \`${fmtP(ask)}\``);
  if (spread !== null) quoteBitsRw.push(`Spread: \`${spread}\` pts`);
  if (atr14 !== null) quoteBitsRw.push(`ATR14: \`${fmtP(atr14)}\``);
  if (quoteBitsRw.length > 0) {
    structureBulletsRw.push(`- **Volatility & Spread:** ${quoteBitsRw.join(' | ')}`);
  }

  if (cleanDetail) {
    structureBulletsRw.push(`- **Impamvu y'uyu mwanzuro wa Izi AI:** ${cleanDetail}`);
  } else if (structureBulletsRw.length === 0) {
    structureBulletsRw.push(`- **Igenzura:** Izi AI yasesenguye ${symbol} kuri ${timeframe} ihuza trend, momentum, na volatility mbere yo gufata icyemezo.`);
  }

  const levelBulletsRw: string[] = [];
  if (isOpenTrade && (entryPrice !== null || sl !== null || tp !== null)) {
    const tradeParts: string[] = [];
    if (lot !== null) tradeParts.push(`Lot: \`${lot}\``);
    if (entryPrice !== null) tradeParts.push(`Entry: \`${fmtP(entryPrice)}\``);
    if (sl !== null) tradeParts.push(`SL: \`${fmtP(sl)}\``);
    if (tp !== null) tradeParts.push(`TP: \`${fmtP(tp)}\``);
    if (rr !== null) tradeParts.push(`R:R: \`1:${rr.toFixed(2)}\``);
    if (ticket !== null) tradeParts.push(`Ticket: \`#${ticket}\``);
    levelBulletsRw.push(`- **Levels za Trade Yafunguwe:** ${tradeParts.join(' | ')}`);
  }
  if ((isBreakEven || isTrailing) && (newSl !== null || profitPips !== null || ticket !== null)) {
    const modParts: string[] = [];
    if (ticket !== null) modParts.push(`Ticket: \`#${ticket}\``);
    if (newSl !== null) modParts.push(`SL Nshya: \`${fmtP(newSl)}\``);
    if (profitPips !== null) modParts.push(`Inyungu: \`${profitPips.toFixed(1)} pips\``);
    levelBulletsRw.push(`- **Impinduka ya Stop Loss:** ${modParts.join(' | ')}`);
  }
  if (swingHigh !== null || swingLow !== null) {
    if (swingHigh !== null) {
      levelBulletsRw.push(`- **Resistance (Swing High):** \`${fmtP(swingHigh)}\` — igiciro nikiyirenga kikahagarara hejuru, ni ikimenyetso cyo gukomeza kuzamuka (Bullish).`);
    }
    if (swingLow !== null) {
      levelBulletsRw.push(`- **Support (Swing Low):** \`${fmtP(swingLow)}\` — igiciro nikiyica munsi, bishobora gufungura inzira yo kumanuka (Bearish).`);
    }
  }
  if (levelBulletsRw.length === 0) {
    levelBulletsRw.push(`- **Zones zo Gukurikira:** Kurikirana Swing High na Swing Low z'ingenzi za ${symbol} kuri ${timeframe} utegereje breakout isobanutse mbere yo kwinjira.`);
  }

  const riskTextRw = isOpenTrade
    ? `Trade yafunguwe ifite Stop Loss na Take Profit zigenwe neza${rr !== null ? ` (R:R \`1:${rr.toFixed(2)}\`)` : ''}${lot !== null ? ` na lot \`${lot}\`` : ''}. Break-Even na Trailing Stop bikomeza kurinda igishoro n'inyungu.`
    : isBreakEven
      ? `Stop-Loss yimuwe ikagera kuri Entry${newSl !== null ? ` (\`${fmtP(newSl)}\`)` : ''}${profitPips !== null ? ` nyuma yo kubona \`+${profitPips.toFixed(1)} pips\`` : ''} — iyi trade nta gihombo ishobora kongera kugira (0 risk lock).`
      : isTrailing
        ? `Trailing Stop yigijwe hafi y'igiciro${newSl !== null ? ` (\`${fmtP(newSl)}\`)` : ''}${profitPips !== null ? ` ikingira \`+${profitPips.toFixed(1)} pips\`` : ''} kugira ngo ibike inyungu uko trend ikomeza.`
        : isKillSwitch
          ? `Umupaka w'igihombo cy'umunsi wagezweho — Izi AI yahagaritse gufungura trades nshya zose kugira ngo irinde konti yawe.`
          : isSkipSpread
            ? `Trade yasibwe kuko spread${spread !== null ? ` (\`${spread}\` pts)` : ''} iri hejuru y'umupaka wemewe. Kureka trade ifite spread nini birinda igihombo cy'ako kanya.`
            : isRejectRr
              ? `Setup yanze kuko Risk-to-Reward${rr !== null ? ` (\`1:${rr.toFixed(2)}\`)` : ''} iri hasi y'igipimo fatizo. Kurinda igishoro biruta guhatiriza trade idafite inyungu ihagije.`
              : isRejectLevels
                ? `Trade yanzwe kuko Entry/SL/TP zitujuje amabwiriza y'uburebure bwa broker. Amafaranga yawe ararinzwe 100%.`
                : isRateLimit
                  ? `API quota yabaye yuzuye (429); Izi AI irahindura key mu buryo bwikora kugira ngo igenzura rikomeze nta nkomyi.`
                  : isAiError
                    ? `Habaye ikibazo cy'interineti cyangwa guhuza na Izi AI muri iri genzura — nta trade yafunguwe buhumyi.`
                    : `Gutegereza (HOLD) birinda igishoro mu gihe isoko rifite akajagari cyangwa icyizere kiri hasi. Izi AI yinjira gusa iyo H1 na M15 bihuye na R:R nziza.`;

  return `### MT5 Agent Analysis • **${symbol}**
> **Isaha:** ${timeStr} • **Timeframe:** \`${timeframe}\`

**Umwanzuro & Igipimo:**
- **Igikorwa:** \`${actionLabelRw}\` kuri **${symbol}** (\`${timeframe}\`)${confidence ? ` • **Icyizere (Confidence):** \`${confidence}\`` : ''}${ticket !== null && !isOpenTrade ? ` • **Ticket:** \`#${ticket}\`` : ''}

**Ubusesenguzi bw'Imiterere y'Isoko (Market Structure & Momentum):**
${structureBulletsRw.join('\n')}

**Ibyo Gukurikira / Levels z'Ingenzi (Key Levels & Trigger):**
${levelBulletsRw.join('\n')}

**Imicungire y'Ibyago (Risk Management):**
- ${riskTextRw}`;
}

export function generateProTraderAnalysisPost(
  entry: Mt5AutoAgentLogEntry,
  language: 'rw' | 'en' = 'rw'
): string {
  return buildProTraderAnalysis(entry, language);
}
