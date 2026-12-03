import { verifyToken } from '../services/h5.token.service.js';
import { sendError } from '../utils/http.js';

/** Requires a valid H5 session JWT (Authorization: Bearer) issued for the given app. */
export const requireH5Token = (app) => (req, res, next) => {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (!token) return sendError(res, 401, 'Token required', 'TOKEN_REQUIRED');
  if (!process.env.JWT_SECRET) {
    return sendError(res, 500, 'Server misconfigured: JWT_SECRET missing', 'SERVER_CONFIG');
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch (error) {
    if (error?.name === 'TokenExpiredError') {
      return sendError(res, 401, 'Token expired', 'TOKEN_EXPIRED');
    }
    return sendError(res, 401, 'Invalid token', 'TOKEN_INVALID');
  }

  if (payload?.app !== app) {
    return sendError(res, 403, 'Token not valid for this app', 'WRONG_APP');
  }

  // Tester tokens are never accepted on money-moving routes unless explicitly allowed (QA only).
  if (payload?.sample === true && process.env.ZIPIT_ALLOW_SAMPLE_TOKENS !== 'true') {
    return sendError(res, 403, 'Sample tokens are not accepted', 'SAMPLE_TOKEN_NOT_ALLOWED');
  }

  req.h5Token = payload;
  return next();
};
