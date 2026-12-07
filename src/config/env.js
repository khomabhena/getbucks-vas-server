import 'dotenv/config';

export const PORT = process.env.PORT || 3001;
export const TOKEN_EXPIRES_IN = process.env.TOKEN_EXPIRES_IN || '1h';
export const EXPIRES_IN_SECONDS = Number(process.env.TOKEN_EXPIRES_IN_SECONDS) || 3600;

export const VALID_APPS = {
  airtime: process.env.AIRTIME_APP_URL || 'https://h5-getbucks-airtime.vercel.app',
  'bill-payments':
    process.env.BILL_PAYMENTS_APP_URL || 'https://h5-getbucks-bill-payments.vercel.app',
  zipit: process.env.ZIPIT_APP_URL || 'https://h5-zimswitch.vercel.app',
};

export const BANKWARE_API_BASE_URL =
  process.env.BANKWARE_API_BASE_URL || 'http://s-bwopenapi.getbucks.co.zw';

export const VAS_API_BASE_URL =
  process.env.VAS_API_BASE_URL ||
  process.env.HOT_RECHARGE_API_BASE_URL ||
  'https://vas-live.azurewebsites.net';

/** @deprecated Use VAS_API_BASE_URL + /V2/PostPayment */
export const HOT_RECHARGE_POST_PAYMENT_URL =
  process.env.HOT_RECHARGE_POST_PAYMENT_URL ||
  `${VAS_API_BASE_URL.replace(/\/$/, '')}/V2/PostPayment`;

export const getVasCredentials = () => ({
  subscriptionKey:
    process.env.VAS_SUBSCRIPTION_KEY || process.env.HOT_RECHARGE_SUBSCRIPTION_KEY || '',
  merchantId: process.env.VAS_MERCHANT_ID || process.env.HOT_RECHARGE_MERCHANT_ID || '',
  signature: process.env.VAS_SIGNATURE || process.env.HOT_RECHARGE_SIGNATURE || '',
});

/** Sp3ndl (South Africa) via the Appleseed SuperAppGateway. */
export const SPENDL_API_BASE_URL =
  process.env.SPENDL_API_BASE_URL || 'https://appleseed-uat2.azurewebsites.net';

export const getSpendlCredentials = () => ({
  subscriptionKey: process.env.SPENDL_SUBSCRIPTION_KEY || '',
  merchantId: process.env.SPENDL_MERCHANT_ID || '',
  signature: process.env.SPENDL_SIGNATURE || '',
});

/** Hide Sp3ndl test products (provider MOCK), e.g. in production. */
export const SPENDL_HIDE_MOCK_PRODUCTS = process.env.SPENDL_HIDE_MOCK_PRODUCTS === 'true';

export const SPENDL_TERMINAL_ID = process.env.SPENDL_TERMINAL_ID || 'SUPERAPP';

/** Forward South Africa purchases to Sp3ndl (UAT testing); otherwise they are rejected. */
export const SPENDL_PAYMENTS_ENABLED = process.env.SPENDL_PAYMENTS_ENABLED === 'true';

/** Appleseed wallet used for every Sp3ndl request until per-customer accounts are available (UAT only). */
export const SPENDL_TEST_APPLESEED_ACCOUNT_ID = process.env.SPENDL_TEST_APPLESEED_ACCOUNT_ID || '';

/**
 * ZIPIT payouts (Spendl → VAS BFF → Zimswitch ZIPIT HTTP API on the bank network).
 * Default assumes ZIPIT runs on the same host as this BFF.
 */
export const ZIPIT_API_BASE_URL =
  process.env.ZIPIT_API_BASE_URL || 'http://127.0.0.1:44090';

/** Upstream ZIPIT API key (forwarded as X-Api-Key on POSTs when set). */
export const ZIPIT_API_KEY = process.env.ZIPIT_API_KEY || '';

/** Spendl → BFF API key required on POST /api/zipit/* when set. */
export const SPENDL_ZIPIT_API_KEY = process.env.SPENDL_ZIPIT_API_KEY || '';

const csv = (value, fallback) =>
  String(value ?? fallback)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/**
 * H5 ZIPIT (/api/zimswitch/*): currencies the ZIPIT service can debit.
 * Default includes USD and ZWG (Zig). Override with ZIPIT_ALLOWED_CURRENCIES if needed.
 */
export const ZIPIT_ALLOWED_CURRENCIES = csv(process.env.ZIPIT_ALLOWED_CURRENCIES, 'USD,ZWG').map((c) =>
  c.toUpperCase(),
);

/** H5 ZIPIT: destination BINs the BFF will accept. Use * to allow any BIN. */
export const ZIPIT_ALLOWED_BINS = csv(process.env.ZIPIT_ALLOWED_BINS, '564439');

/** How long to wait for /zipit/transaction (the service itself waits ~30s + repeat + reversal). */
export const ZIPIT_TRANSACTION_TIMEOUT_MS = Number(process.env.ZIPIT_TRANSACTION_TIMEOUT_MS) || 130000;

/** Append-only record of H5 transfers by reference; guards against double payments. */
export const ZIPIT_TRANSFERS_FILE =
  process.env.ZIPIT_TRANSFERS_FILE || 'data/zipit-transfers.jsonl';

/** POS defaults for upstream PostPayment (matches live Postman / till configuration). */
export const getVasPosDefaults = () => ({
  paymentChannel: process.env.VAS_PAYMENT_CHANNEL || 'CASH',
  storeId: process.env.VAS_POS_STORE_ID || 'KWAMEH',
  terminalId: process.env.VAS_POS_TERMINAL_ID || 'Terminal 23',
  cashierId: process.env.VAS_POS_CASHIER_ID || 'Monzeni S',
  customerId: process.env.VAS_CUSTOMER_ID || 'WALKINCUSTOMER',
});
