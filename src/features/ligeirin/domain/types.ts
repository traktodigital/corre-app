export type LigeirinRequest =
  | { kind: 'chat'; message: string }
  | { kind: 'summary' };

export type LigeirinResult =
  | { status: 'ok'; reply: string; turnId: string }
  | {
      status:
        | 'invalid'
        | 'unauthenticated'
        | 'no_consent'
        | 'limit'
        | 'offline';
    };

export type PhotoKind = 'dashboard' | 'receipt' | 'earnings';

export type LigeirinFailure = Exclude<LigeirinResult['status'], 'ok'>;

export type PhotoFailure = LigeirinFailure | 'unreadable';

export type DashboardSuggestion = {
  kind: 'dashboard';
  odometer: number | null;
  tankLevel: number | null;
};

export type ReceiptSuggestion = {
  kind: 'receipt';
  liters: number | null;
  totalPrice: number | null;
  pricePerLiter: number | null;
  station: string | null;
  cnpj: string | null;
  date: string | null;
};

export type EarningSuggestion = { appId: string; amount: number };

export type EarningsSuggestion = {
  kind: 'earnings';
  earnings: EarningSuggestion[];
};

export type PhotoSuggestion =
  | DashboardSuggestion
  | ReceiptSuggestion
  | EarningsSuggestion;

export type PhotoReadResult =
  | { status: 'ok'; suggestion: PhotoSuggestion }
  | { status: PhotoFailure };

export type RawDashboardReading = { odometer: unknown; tankLevel: unknown };

export type RawReceiptReading = {
  liters: unknown;
  totalPrice: unknown;
  pricePerLiter: unknown;
  station: unknown;
  cnpj: unknown;
  date: unknown;
};

export type RawEarningReading = { appId: unknown; amount: unknown };

export type RawEarningsReading = { earnings: RawEarningReading[] | null };
