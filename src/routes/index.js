/**
 * Route map
 *
 * Status
 *   GET  /  /health  /tester  /iframe-tester  /debug → redirects to H5 app /debug
 *
 * H5 / iBank / MB (unchanged paths)
 *   POST /api/token/request   app: airtime | bill-payments | zipit
 *   GET  /api/validate-token
 *   GET  /api/tester-config
 *   GET  /api/iframe-config   → airtimeUrl, billPaymentsUrl, zipitUrl
 *   GET  /api/sample-iframe-data
 *
 * VAS catalog → VAS /V2/*
 *   GET  /api/vas/catalog/connect
 *   GET  /api/vas/catalog/services
 *   GET  /api/vas/catalog/countries?service=
 *   GET  /api/vas/catalog/service-providers?countryCode=&service=
 *   GET  /api/vas/catalog/products?countryCode=&service=&serviceProvider=&parentProduct=&currency=
 *   GET  /api/vas/catalog/products/:id?currency=
 *     See postman/CATALOG.md — flat list vs parentProduct category drill-down (airtime + bills).
 *
 * Payment callback
 *   ALL  /api/payment/callback
 *
 * VAS payment (BFF enriches CreditPartyIdentifiers from product catalog)
 *   POST /api/vas/payment/validate → VAS /V2/ValidatePayment
 *   POST /api/vas/payment          → VAS /V2/PostPayment
 *   GET  /api/vas/payment/receipt?id= → VAS /V2/DownloadReceipt (ZB PDF; Id = RequestId GUID)
 *   Optional: Recipient { msisdn, accountNumber, ... } — field names resolved from catalog
 *   BFF normalizes digital-channel payloads to POS shape (CASH, Quantity 0, till POS ids)
 *
 * VAS legacy (deprecated)
 *   POST /api/hot-recharge/post-payment
 *
 * Account
 *   GET  /api/accounts/:accountNumber/currency
 *
 * Payment config (server-side BankWare settlement accounts)
 *   GET  /api/payment-config/merchant-account?app=bill-payments&currency=USD
 *
 * BankWare
 *   POST /api/getbucks/token
 *   ALL  /api/getbucks/*
 *
 * ZIPIT payouts (Spendl → BFF → Zimswitch ZIPIT)
 *   GET  /api/zipit/health
 *   GET  /api/zipit/endpoint
 *   POST /api/zipit/lookup
 *   POST /api/zipit/transaction
 *   POST /api/zipit/credit (alias)
 *
 * ZIPIT H5 (Bearer H5 JWT, app=zipit; the ZIPIT service debits the customer)
 *   POST /api/zimswitch/lookup
 *   POST /api/zimswitch/transfer
 */

import { sendError } from '../utils/http.js';
import routerStatus from './status.route.js';
import routerH5Token from './h5.token.route.js';
import routerVasCatalog from './vas.catalog.route.js';
import routerVasPayment from './vas.payment.route.js';
import routerPaymentCallback from './payment.callback.route.js';
import routerVasLegacy from './vas.legacy.route.js';
import routerAccount from './account.route.js';
import routerPaymentConfig from './payment.config.route.js';
import routerBankware from './bankware.route.js';
import routerZipit from './zipit.route.js';
import routerZimswitch from './zimswitch.route.js';

export function registerRoutes(app) {
  app.use('/', routerStatus);
  app.use('/api', routerH5Token);
  app.use('/api/vas/catalog', routerVasCatalog);
  app.use('/api/vas/payment', routerVasPayment);
  app.use('/api/payment/callback', routerPaymentCallback);
  app.use('/api/hot-recharge', routerVasLegacy);
  app.use('/api/accounts', routerAccount);
  app.use('/api/payment-config', routerPaymentConfig);
  app.use('/api/getbucks', routerBankware);
  app.use('/api/zipit', routerZipit);
  app.use('/api/zimswitch', routerZimswitch);
  app.use('/api', (req, res) => sendError(res, 404, 'Not found', 'NOT_FOUND'));
}
