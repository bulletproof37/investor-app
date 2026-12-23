export type Status = 'OK' | 'WARN' | 'FAIL';
export type Setup = 'pullback' | 'breakout' | 'sector_etf';

/** Kurse splitbereinigt; adjClose zusätzlich dividendenbereinigt. */
export interface Bar { date: string; open: number; high: number; low: number; close: number; adjClose: number; volume: number }

export interface Value {
  name: string; isin: string | null; type: 'stock' | 'etf'; sector: string; cluster: string;
  data_symbol: string | null; currency: string | null; leverage: number;
  tradingview_symbol: string | null; tr_confirmed: boolean; group?: string; us?: boolean;
}

export interface Rules {
  schema: number;
  risk: { per_trade: number; per_trade_min: number; per_trade_max: number; total_max: number; cash_reserve: number; position_max: number };
  fees: { per_order: number; warn_round_trip: number; warn_partial_sale: number };
  trend: { min_history: number; slope_days: number; swing_days: number; higher_low_max_age: number; breakout_days: number; breakout_volume: number };
  cluster: { warn: number; high: number; shock: number; correlation_days: number; correlation_warn: number };
  take_profit: { days_without_high: number; rejection_days: number; rejections: number; rejection_near: number; rejection_close: number; ema_flat_days: number; ema_flat: number };
  ideas: { expire_days: number; watch_days: number; near: number; min_sample: number };
  journal: { min_sample: number };
  fundamentals: { revision_drop: number; debt_max: number; debt_max_heavy: number; margin_min: number; roe_min: number; max_age_days: number };
  data: { max_stale_weekdays: number; earnings_warn_days: number };
  explain: Record<string, string>;
}

export interface Check { id: string; status: Status; title: string; result: string; why: string; blocking: boolean }

/** Offene Position, aus dem Ledger berechnet. */
export interface Position {
  id: string; name: string; cluster: string; setup: Setup; qty: number; entry: number;
  initialStop: number; initialQty: number; stop: number; stopSince: string; stopConfirmed: boolean;
  openedAt: string; fees: number; realized: number;
}
/** Langfristiger Bestand: zählt zu Depotwert und Verteilung, hat bewusst keinen Stopp und kein Stopp-Risiko. */
export interface Holding { id: string; name: string; cluster: string; qty: number; entry: number }
export interface Planned { id: string; name: string; cluster: string; setup: Setup; qty: number; limit: number; stop: number; date: string }
