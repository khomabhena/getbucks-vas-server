# GetBucks VAS Server

BFF for H5 apps, VAS (airtime/bills), and BankWare.

## Project layout

```
src/
  app.js
  index.js
  routes/
    index.js                 # route map + mounts (routerStatus, routerH5Token, …)
    status.route.js          # export routerStatus
    h5.token.route.js        # export routerH5Token
    vas.catalog.route.js     # export routerVasCatalog
    vas.payment.route.js     # export routerVasPayment
    vas.legacy.route.js      # export routerVasLegacy (deprecated alias)
    bankware.route.js        # export routerBankware
  controller/
    status.controller.js
    h5.token.controller.js
    vas.catalog.controller.js
    vas.payment.controller.js
    bankware.controller.js
  services/
    h5.token.service.js
    vas.service.js
    bankware.service.js
  config/
  middleware/
  schemas/
  utils/
```

**Pattern:** `*.route.js` wires URLs → `*.controller.js` handles HTTP → `services/` calls upstream APIs.

Full endpoint list: see comment block in `src/routes/index.js`.

**Catalog guide** (products, categories, `parentProduct`, currency — airtime + bills): [`postman/CATALOG.md`](postman/CATALOG.md).

## Run

```bash
npm run dev
```

## Env

See `.env` — `JWT_SECRET`, `IBANK_*`, `VAS_*` (or legacy `HOT_RECHARGE_*`), `BANKWARE_*`.

## ZIPIT H5 (`/api/zimswitch/*`)

Used by the ZIPIT H5 (`h5-zimswitch`). Send the H5 session token as `Authorization: Bearer <token>` (issued with `app: "zipit"`).

| Route | Purpose |
|-------|---------|
| `POST /api/zimswitch/lookup` | Name enquiry. Body: `institutionCode` (BIN), `accountNumber`, `currency` |
| `POST /api/zimswitch/transfer` | Send money. Body: `institutionCode`, `accountNumber`, `amount`, `currency`, `debitAccount`, `externalReference`, `sender.nationalId`, `sender.mobileNumber` |

Notes:

- The ZIPIT service owns Postilion and debits the customer (`debitAccount`) itself. This BFF never calls BankWare account-transfers for ZIPIT.
- `externalReference` is the idempotency key. A reference is sent to the ZIPIT service at most once; repeats return the stored result (`duplicate: true`). Results are kept in `data/zipit-transfers.jsonl`.
- Results: `SUCCESSFUL`, `FAILED` (customer refunded or never debited) or `PENDING` (outcome unknown, customer may be debited: do not retry with a new reference).
- Payments are blocked while `GET /zipit/health` on the ZIPIT service is not `ok`.
- `ZIPIT_API_BASE_URL` must be the ZIPIT host (`http://10.10.10.7:44090`), reachable from this server. See `.env.example`.
- Tests: `node scripts/test-zimswitch.mjs` (fake ZIPIT service, no network).
