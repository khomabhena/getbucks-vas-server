import {
  ZIPIT_API_BASE_URL,
  ZIPIT_API_KEY,
  ZIPIT_TRANSACTION_TIMEOUT_MS,
} from '../config/env.js';

const zipitBaseUrl = () => ZIPIT_API_BASE_URL.replace(/\/$/, '');

const GET_TIMEOUT_MS = 10000;

const zipitHeaders = (method = 'GET') => {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
  }
  if (ZIPIT_API_KEY) {
    headers['X-Api-Key'] = ZIPIT_API_KEY;
  }
  return headers;
};

const parseZipitResponse = async (response) => {
  const responseText = await response.text().catch(() => '');
  let data = {};
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = { rawResponse: responseText };
    }
  }
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    data,
  };
};

const CONNECT_FAILURE_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

const isConnectCode = (err) =>
  CONNECT_FAILURE_CODES.has(err?.code) || (err?.code === 'ETIMEDOUT' && err?.syscall === 'connect');

/**
 * True only when the TCP connection to the ZIPIT service was never established,
 * so the request cannot have reached it. Anything else (read timeout, reset
 * mid-response) is ambiguous and must not be retried for a payment.
 */
export const isZipitConnectFailure = (error) => {
  const cause = error?.cause || error;
  if (isConnectCode(cause)) return true;
  if (Array.isArray(cause?.errors) && cause.errors.length > 0) {
    return cause.errors.every(isConnectCode);
  }
  return false;
};

/** Connection / DNS failures to the ZIPIT host. */
export const isZipitUnavailableError = (error) => {
  const code = error?.cause?.code || error?.code;
  return (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    /fetch failed|network/i.test(String(error?.message || ''))
  );
};

export const assertZipitConfigured = () => {
  const missing = [];
  if (!ZIPIT_API_BASE_URL) missing.push('ZIPIT_API_BASE_URL');
  return missing;
};

export const zipitGet = async (path, query = {}, { timeoutMs = GET_TIMEOUT_MS } = {}) => {
  const qs = new URLSearchParams(query).toString();
  const url = `${zipitBaseUrl()}${path}${qs ? `?${qs}` : ''}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: zipitHeaders('GET'),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return parseZipitResponse(response);
};

export const zipitPost = async (
  path,
  body,
  { timeoutMs = ZIPIT_TRANSACTION_TIMEOUT_MS } = {},
) => {
  const response = await fetch(`${zipitBaseUrl()}${path}`, {
    method: 'POST',
    headers: zipitHeaders('POST'),
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return parseZipitResponse(response);
};

export const getZipitHealth = (options) => zipitGet('/zipit/health', {}, options);

export const postZipitLookup = (body, options) => zipitPost('/zipit/lookup', body, options);

export const postZipitTransaction = (body, options) =>
  zipitPost('/zipit/transaction', body, options);
