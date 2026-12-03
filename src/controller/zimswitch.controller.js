import { ZIPIT_ALLOWED_BINS, ZIPIT_ALLOWED_CURRENCIES } from '../config/env.js';
import {
  getZipitHealth,
  isZipitConnectFailure,
  postZipitLookup,
  postZipitTransaction,
} from '../services/zipit.service.js';
import {
  beginTransfer,
  clearTransfer,
  completeTransfer,
  getTransfer,
  markUnknown,
} from '../services/zimswitchLedger.service.js';
import {
  mapLookup,
  mapTransaction,
  parseCurrency,
  pendingResult,
} from '../utils/zimswitch.js';

/**
 * H5 ZIPIT API (Authorization: Bearer <H5 JWT, app=zipit>).
 *
 * The ZIPIT service owns Postilion and debits the customer (fromAccount) onto
 * the suspense account before the credit push. This controller never calls
 * BankWare and never debits anyone.
 */

const UNAVAILABLE_MESSAGE = 'ZIPIT is temporarily unavailable. Please try again shortly.';

const fail = (res, status, errorCode, message, extra = {}) =>
  res.status(status).json({
    success: false,
    status: 'FAILED',
    errorCode,
    code: errorCode,
    message,
    error: message,
    ...extra,
  });

const asString = (value) => (value == null ? '' : String(value).trim());

const isAllowedBin = (bin) =>
  /^\d{4,12}$/.test(bin) && (ZIPIT_ALLOWED_BINS.includes('*') || ZIPIT_ALLOWED_BINS.includes(bin));

const resolveCurrency = (value) => {
  const parsed = parseCurrency(value || ZIPIT_ALLOWED_CURRENCIES[0]);
  if (!parsed) return { error: 'Unsupported currency' };
  if (!ZIPIT_ALLOWED_CURRENCIES.includes(parsed.code)) {
    return {
      error: `ZIPIT transfers in ${parsed.code} are not available yet. Supported: ${ZIPIT_ALLOWED_CURRENCIES.join(', ')}.`,
      unsupported: true,
    };
  }
  return { currency: parsed };
};

export const lookup = async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const account = asString(body.accountNumber ?? body.account);
  const bin = asString(body.institutionCode ?? body.bin);

  if (!/^[0-9A-Za-z-]{4,34}$/.test(account)) {
    return fail(res, 400, 'INVALID_ACCOUNT', 'Enter a valid account number');
  }
  if (!isAllowedBin(bin)) {
    return fail(res, 400, 'BANK_NOT_SUPPORTED', 'That bank is not available for ZIPIT yet');
  }
  const { currency, error } = resolveCurrency(body.currency);
  if (error) return fail(res, 400, 'CURRENCY_NOT_SUPPORTED', error);

  try {
    const result = await postZipitLookup({ account, bin, currency: currency.iso }, { timeoutMs: 45000 });

    if (result.status === 200) {
      return res.status(200).json(mapLookup(result.data));
    }
    if (result.status === 401) {
      console.error('[zimswitch] ZIPIT service rejected our API key');
      return fail(res, 502, 'SERVER_CONFIG', 'ZIPIT is not configured correctly');
    }
    if (result.status === 400) {
      return fail(res, 400, 'INVALID_REQUEST', 'The account details were not accepted');
    }
    if (result.status === 503) {
      return fail(res, 503, 'ZIPIT_UNAVAILABLE', UNAVAILABLE_MESSAGE);
    }
    console.error('[zimswitch] lookup unexpected status', result.status);
    return fail(res, 502, 'ZIPIT_PROXY_ERROR', 'Beneficiary lookup failed');
  } catch (error) {
    console.error('[zimswitch] lookup failed', error?.cause?.code || error?.name, error?.message);
    if (isZipitConnectFailure(error)) {
      return fail(res, 503, 'ZIPIT_UNAVAILABLE', UNAVAILABLE_MESSAGE);
    }
    return fail(res, 502, 'ZIPIT_PROXY_ERROR', 'Beneficiary lookup failed');
  }
};

const validateTransfer = (body) => {
  const account = asString(body.accountNumber ?? body.account);
  const bin = asString(body.institutionCode ?? body.bin);
  const debitAccount = asString(body.debitAccount ?? body.fromAccount);
  const reference = asString(body.externalReference ?? body.reference);
  const nationalId = asString(body.sender?.nationalId ?? body.nationalId);
  const mobileNumber = asString(body.sender?.mobileNumber ?? body.sender?.mobile ?? body.senderMobile);
  const amount = Number(body.amount);

  if (!/^[0-9A-Za-z-]{4,34}$/.test(account)) {
    return { fail: ['INVALID_ACCOUNT', 'Enter a valid account number'] };
  }
  if (!isAllowedBin(bin)) {
    return { fail: ['BANK_NOT_SUPPORTED', 'That bank is not available for ZIPIT yet'] };
  }
  if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) / 100 !== amount) {
    return { fail: ['INVALID_AMOUNT', 'Enter a valid amount (up to 2 decimal places)'] };
  }
  // Never default this: the ZIPIT service falls back to a real account when it is missing.
  if (!/^[0-9A-Za-z]{4,20}$/.test(debitAccount)) {
    return { fail: ['DEBIT_ACCOUNT_REQUIRED', 'Your GetBucks account could not be determined'] };
  }
  if (!/^[A-Za-z0-9-]{8,40}$/.test(reference)) {
    return { fail: ['REFERENCE_REQUIRED', 'A unique payment reference is required'] };
  }
  if (!nationalId) {
    return { fail: ['SENDER_ID_REQUIRED', 'Your national ID is required'] };
  }
  if (!mobileNumber) {
    return { fail: ['SENDER_MOBILE_REQUIRED', 'Your mobile number is required'] };
  }

  const { currency, error, unsupported } = resolveCurrency(body.currency);
  if (error) {
    return { fail: [unsupported ? 'CURRENCY_NOT_SUPPORTED' : 'INVALID_CURRENCY', error] };
  }

  return { account, bin, debitAccount, reference, nationalId, mobileNumber, amount, currency };
};

const upstreamRefusalMessage = (data) => {
  const detail = asString(data?.error || data?.message);
  if (/insufficient/i.test(detail)) return ['INSUFFICIENT_FUNDS', 'Insufficient funds in your account.'];
  if (/clos|block|dormant|frozen/i.test(detail)) {
    return ['ACCOUNT_RESTRICTED', 'Your account cannot be used for this transfer.'];
  }
  return ['TRANSFER_REFUSED', 'The transfer could not be processed. You have not been debited.'];
};

export const transfer = async (req, res) => {
  // Kill switch for money movement: set ZIPIT_TRANSFERS_ENABLED=false and restart.
  if (process.env.ZIPIT_TRANSFERS_ENABLED === 'false') {
    return fail(res, 503, 'TRANSFERS_DISABLED', 'ZIPIT transfers are temporarily unavailable.');
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const valid = validateTransfer(body);
  if (valid.fail) return fail(res, 400, valid.fail[0], valid.fail[1]);

  const { account, bin, debitAccount, reference, nationalId, mobileNumber, amount, currency } = valid;

  // A reference is one payment. Never send it to the ZIPIT service twice.
  const existing = getTransfer(reference);
  if (existing) {
    if (existing.state === 'in_flight') {
      return fail(res, 409, 'TRANSFER_IN_PROGRESS', 'This transfer is already being processed', {
        reference,
      });
    }
    return res.status(200).json({ ...existing.result, duplicate: true });
  }
  // Synchronous with the check above: no await in between.
  beginTransfer(reference, { debitAccount, account, bin, amount, currency: currency.code });

  // Do not send payments while the link is degraded.
  try {
    const health = await getZipitHealth({ timeoutMs: 8000 });
    if (health.status !== 200 || health.data?.status !== 'ok') {
      clearTransfer(reference);
      return fail(res, 503, 'ZIPIT_UNAVAILABLE', UNAVAILABLE_MESSAGE);
    }
  } catch (error) {
    // Health is a GET: nothing was debited, so a retry is always safe here.
    console.error('[zimswitch] health check failed', error?.cause?.code || error?.name);
    clearTransfer(reference);
    return fail(res, 503, 'ZIPIT_UNAVAILABLE', UNAVAILABLE_MESSAGE);
  }

  let result;
  try {
    result = await postZipitTransaction({
      account,
      bin,
      amount,
      currency: currency.iso,
      fromAccount: debitAccount,
      sender: { nationalId, mobileNumber, reference },
    });
  } catch (error) {
    console.error(
      '[zimswitch] transaction request failed',
      reference,
      error?.cause?.code || error?.name,
      error?.message,
    );
    if (isZipitConnectFailure(error)) {
      clearTransfer(reference);
      return fail(res, 503, 'ZIPIT_UNAVAILABLE', UNAVAILABLE_MESSAGE);
    }
    // The request may have reached the service. Do not allow a second attempt.
    const pending = pendingResult(reference);
    markUnknown(reference, pending);
    return res.status(200).json(pending);
  }

  if (result.status === 200) {
    const mapped = mapTransaction(result.data, reference);
    if (mapped.success && mapped.debitStatus !== 'posted') {
      console.warn('[zimswitch] approved but debit not posted', reference, mapped.debitStatus);
    }
    console.log(
      '[zimswitch] transaction',
      reference,
      mapped.status,
      `rrn=${mapped.rrn}`,
      `rc=${mapped.responseCode}`,
      `debit=${mapped.debitStatus}`,
    );
    completeTransfer(reference, mapped);
    return res.status(200).json(mapped);
  }

  if (result.status === 400) {
    clearTransfer(reference);
    const [errorCode, message] = upstreamRefusalMessage(result.data);
    console.warn('[zimswitch] transaction refused', reference, asString(result.data?.error));
    return fail(res, 400, errorCode, message, { reference });
  }
  if (result.status === 401) {
    clearTransfer(reference);
    console.error('[zimswitch] ZIPIT service rejected our API key');
    return fail(res, 502, 'SERVER_CONFIG', 'ZIPIT is not configured correctly');
  }
  if (result.status === 503) {
    clearTransfer(reference);
    return fail(res, 503, 'ZIPIT_UNAVAILABLE', UNAVAILABLE_MESSAGE, { reference });
  }

  // Any other answer: we cannot tell whether money moved.
  console.error('[zimswitch] transaction unexpected status', reference, result.status);
  const pending = pendingResult(reference);
  markUnknown(reference, pending);
  return res.status(200).json(pending);
};
