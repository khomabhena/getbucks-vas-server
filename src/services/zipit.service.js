import { ZIPIT_API_BASE_URL, ZIPIT_API_KEY } from '../config/env.js';

const zipitBaseUrl = () => ZIPIT_API_BASE_URL.replace(/\/$/, '');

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

export const zipitGet = async (path, query = {}) => {
  const qs = new URLSearchParams(query).toString();
  const url = `${zipitBaseUrl()}${path}${qs ? `?${qs}` : ''}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: zipitHeaders('GET'),
  });
  return parseZipitResponse(response);
};

export const zipitPost = async (path, body) => {
  const response = await fetch(`${zipitBaseUrl()}${path}`, {
    method: 'POST',
    headers: zipitHeaders('POST'),
    body: JSON.stringify(body ?? {}),
  });
  return parseZipitResponse(response);
};

export const getZipitHealth = () => zipitGet('/zipit/health');

export const postZipitLookup = (body) => zipitPost('/zipit/lookup', body);

export const postZipitTransaction = (body) => zipitPost('/zipit/transaction', body);
