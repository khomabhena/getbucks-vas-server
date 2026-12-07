/** Pure helpers for the H5 ZIPIT routes (/api/zimswitch/*). */

const CURRENCY_TO_ISO = {
  USD: '840',
  ZWG: '924',
  ZIG: '924',
  ZWL: '924',
  '840': '840',
  '924': '924',
};
const ISO_TO_CURRENCY = { '840': 'USD', '924': 'ZWG' };

/** Returns { code: 'USD', iso: '840' } or null. */
export const parseCurrency = (value) => {
  const key = String(value ?? '').trim().toUpperCase();
  const iso = CURRENCY_TO_ISO[key];
  return iso ? { code: ISO_TO_CURRENCY[iso], iso } : null;
};

const RESPONSE_MESSAGES = {
  '00': 'Approved.',
  '05': 'The other bank refused it.',
  '13': 'The amount is outside the allowed limits.',
  '14': 'That account does not exist at the other bank.',
  '40': 'That bank does not support this ZIPIT payment.',
  '68': 'The response arrived too late.',
  '91': 'The other bank or the switch is unavailable.',
  '96': 'System error at the bank or the switch.',
};

export const messageForResponseCode = (code, fallback) =>
  RESPONSE_MESSAGES[String(code)] || fallback || 'The other bank could not complete the request.';

const text = (value) => (value == null ? '' : String(value).trim());

export const beneficiaryNameFrom = (receiverName) => {
  if (!receiverName) return '';
  if (typeof receiverName === 'string') return receiverName.trim();
  const first = text(receiverName.FirstName ?? receiverName.firstName);
  const last = text(receiverName.LastName ?? receiverName.lastName);
  return [first, last].filter(Boolean).join(' ');
};

/** Maps an upstream /zipit/lookup HTTP 200 body to the H5 contract. */
export const mapLookup = (data) => {
  const responseCode = text(data?.responseCode);
  const name = beneficiaryNameFrom(data?.receiverName);

  if (responseCode === '00' && name) {
    return {
      success: true,
      beneficiaryName: name,
      responseCode,
      rrn: data.rrn ?? null,
      stan: data.stan ?? null,
    };
  }

  const errorCode = responseCode || 'LOOKUP_FAILED';
  return {
    success: false,
    errorCode,
    message:
      responseCode === '00'
        ? 'The other bank did not return a name for this account.'
        : messageForResponseCode(responseCode, text(data?.meaning || data?.responseDescription)),
    responseCode: responseCode || null,
  };
};

const PENDING_MESSAGE =
  'Your transfer is pending. We are confirming the outcome with the other bank. ' +
  'Please do not send it again.';

/**
 * Maps an upstream /zipit/transaction HTTP 200 body to the H5 contract.
 * FAILED is only returned when the customer debit is known to be reversed (or
 * never happened). Anything else is PENDING so the user is never told to retry
 * a payment that may still have gone through.
 */
export const mapTransaction = (data, reference) => {
  const responseCode = text(data?.responseCode);
  const debitStatus = text(data?.debit?.status);
  const common = {
    reference,
    transactionId: data?.rrn ?? null,
    rrn: data?.rrn ?? null,
    stan: data?.stan ?? null,
    responseCode: responseCode || null,
    debitStatus: debitStatus || null,
  };

  if (text(data?.status) === 'approved' && responseCode === '00') {
    return { ...common, success: true, status: 'SUCCESSFUL', message: 'Payment sent.' };
  }

  if (debitStatus === 'reversed' || (!debitStatus && responseCode && responseCode !== '00')) {
    const reason = responseCode
      ? text(data?.meaning) || messageForResponseCode(responseCode)
      : 'The other bank did not respond.';
    return {
      ...common,
      success: false,
      status: 'FAILED',
      errorCode: responseCode || 'TIMEOUT',
      refunded: debitStatus === 'reversed',
      message: debitStatus === 'reversed' ? `${reason} You have been refunded.` : reason,
    };
  }

  return {
    ...common,
    success: false,
    status: 'PENDING',
    errorCode: responseCode || 'PENDING',
    message: PENDING_MESSAGE,
  };
};

/** Pending result for a request whose outcome we cannot know (no HTTP answer). */
export const pendingResult = (reference) => ({
  success: false,
  status: 'PENDING',
  errorCode: 'PENDING',
  reference,
  transactionId: null,
  rrn: null,
  stan: null,
  responseCode: null,
  debitStatus: null,
  message: PENDING_MESSAGE,
});
