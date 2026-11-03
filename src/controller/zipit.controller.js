import { SPENDL_ZIPIT_API_KEY } from '../config/env.js';
import {
  getZipitHealth,
  isZipitUnavailableError,
  postZipitLookup,
  postZipitTransaction,
} from '../services/zipit.service.js';
import { sendError } from '../utils/http.js';

const extractApiKey = (req) => {
  const headerKey = req.get('x-api-key');
  if (headerKey) return String(headerKey).trim();
  const auth = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  return match ? String(match[1]).trim() : '';
};

/** Require Spendl API key on POSTs when SPENDL_ZIPIT_API_KEY is configured. */
export const requireSpendlZipitKey = (req, res, next) => {
  if (!SPENDL_ZIPIT_API_KEY) {
    return next();
  }
  const provided = extractApiKey(req);
  if (!provided || provided !== SPENDL_ZIPIT_API_KEY) {
    return res.status(401).json({
      status: 'error',
      error: 'unauthorized: missing or invalid API key',
    });
  }
  return next();
};

const forwardUpstream = (res, result) => res.status(result.status).json(result.data);

const handleUnavailable = (res, error) => {
  console.error('[zipit] upstream unavailable', error?.message || error);
  return res.status(503).json({
    status: 'error',
    error: 'ZIPIT upstream unavailable',
    code: 'ZIPIT_UNAVAILABLE',
  });
};

export const health = async (req, res) => {
  try {
    const result = await getZipitHealth();
    return forwardUpstream(res, result);
  } catch (error) {
    if (isZipitUnavailableError(error)) {
      return handleUnavailable(res, error);
    }
    console.error('[zipit] health failed', error);
    return sendError(res, 502, 'ZIPIT health request failed', 'ZIPIT_PROXY_ERROR');
  }
};

/** Spendl-facing endpoint list (BFF paths, not upstream). */
export const endpoint = async (req, res) => {
  res.status(200).json({
    service: 'getbucks-vas-zipit-bff',
    basePath: '/api/zipit',
    endpoints: [
      { method: 'GET', path: '/api/zipit/health', auth: false, description: 'Upstream link status' },
      {
        method: 'GET',
        path: '/api/zipit/endpoint',
        auth: false,
        description: 'This list',
      },
      {
        method: 'POST',
        path: '/api/zipit/lookup',
        auth: 'X-Api-Key or Bearer (SPENDL_ZIPIT_API_KEY)',
        description: 'Name enquiry',
      },
      {
        method: 'POST',
        path: '/api/zipit/transaction',
        auth: 'X-Api-Key or Bearer (SPENDL_ZIPIT_API_KEY)',
        description: 'Credit push',
      },
      {
        method: 'POST',
        path: '/api/zipit/credit',
        auth: 'X-Api-Key or Bearer (SPENDL_ZIPIT_API_KEY)',
        description: 'Alias for /api/zipit/transaction',
      },
    ],
  });
};

const requireAccountAndBin = (body) => {
  const account = body?.account != null ? String(body.account).trim() : '';
  const bin = body?.bin != null ? String(body.bin).trim() : '';
  const missing = [];
  if (!account) missing.push('account');
  if (!bin) missing.push('bin');
  return { account, bin, missing };
};

const senderNationalId = (body) =>
  body?.sender?.nationalId ?? body?.nationalId ?? '';

const senderMobile = (body) =>
  body?.sender?.mobileNumber ?? body?.mobileNumber ?? body?.mobile ?? '';

export const lookup = async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { missing } = requireAccountAndBin(body);
  if (missing.length) {
    return res.status(400).json({
      status: 'error',
      error: `missing required field(s): ${missing.join(', ')}`,
    });
  }

  try {
    const result = await postZipitLookup(body);
    return forwardUpstream(res, result);
  } catch (error) {
    if (isZipitUnavailableError(error)) {
      return handleUnavailable(res, error);
    }
    console.error('[zipit] lookup failed', error);
    return sendError(res, 502, 'ZIPIT lookup failed', 'ZIPIT_PROXY_ERROR');
  }
};

export const transaction = async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { missing } = requireAccountAndBin(body);
  if (body.amount == null || body.amount === '' || Number.isNaN(Number(body.amount))) {
    missing.push('amount');
  }
  const nationalId = String(senderNationalId(body)).trim();
  const mobileNumber = String(senderMobile(body)).trim();
  if (!nationalId) missing.push('sender.nationalId');
  if (!mobileNumber) missing.push('sender.mobileNumber');

  if (missing.length) {
    return res.status(400).json({
      status: 'error',
      error: `missing required field(s): ${missing.join(', ')}`,
    });
  }

  try {
    const result = await postZipitTransaction(body);
    return forwardUpstream(res, result);
  } catch (error) {
    if (isZipitUnavailableError(error)) {
      return handleUnavailable(res, error);
    }
    console.error('[zipit] transaction failed', error);
    return sendError(res, 502, 'ZIPIT transaction failed', 'ZIPIT_PROXY_ERROR');
  }
};
