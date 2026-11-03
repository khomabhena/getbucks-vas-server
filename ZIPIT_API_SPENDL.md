# ZIPIT payouts — Spendl connect guide (via VAS BFF)

Spendl sends **name enquiry (lookup)** and **credit push (transaction)** over HTTPS to the GetBucks VAS BFF. The BFF forwards to GetBucks’ ZIPIT HTTP API on the bank network; that process owns the Postilion TCP link. Spendl does **not** talk to Postilion or the Zimswitch host directly.

Ledger / suspense posting, idempotency keys, and payout webhooks are **out of scope for this phase** (discuss later).

## Architecture

```
Spendl  --HTTPS-->  VAS BFF (/api/zipit)  --HTTP LAN-->  ZIPIT API (:44090)  --TCP-->  Postilion
                                                                    |
                                                                    +-- ZimSwitch / other banks
```

- **Public base (Spendl):** `https://4.222.185.132.nip.io/vas`  
  Paths below are relative to that base (nginx already proxies `/vas/` to the BFF).
- **Upstream ZIPIT** is GetBucks-operated on the bank network (`25-zimswitch`). Spendl never configures Postilion hosts or BankWare.

## Auth

When GetBucks configures `SPENDL_ZIPIT_API_KEY` on the BFF, every **POST** must send one of:

```http
X-Api-Key: <SPENDL_ZIPIT_API_KEY>
Authorization: Bearer <SPENDL_ZIPIT_API_KEY>
```

`GET /api/zipit/health` and `GET /api/zipit/endpoint` stay open for discovery.

Ask GetBucks ops for the key and the exact public base URL for your environment (UAT / prod).

## Env Spendl needs

| Variable (Spendl side) | Example | Notes |
|------------------------|---------|--------|
| `GETBUCKS_VAS_BASE_URL` | `https://4.222.185.132.nip.io/vas` | No trailing slash |
| `GETBUCKS_ZIPIT_API_KEY` | *(from ops)* | Sent as `X-Api-Key` on POSTs |

You do **not** need `ZIPIT_API_BASE_URL`, Postilion, or Zimswitch credentials — those stay on GetBucks.

## URL path to follow

| Step | Call |
|------|------|
| 1. Health | `GET /api/zipit/health` |
| 2. Optional discovery | `GET /api/zipit/endpoint` |
| 3a. Name enquiry | `POST /api/zipit/lookup` |
| 3b. Move money | `POST /api/zipit/transaction` |

Alias: `POST /api/zipit/credit` — same body as `/transaction`.

## Health check

```bash
curl -s https://4.222.185.132.nip.io/vas/api/zipit/health
```

Expect **HTTP 200** and `"status":"ok"` with upstream `postilion.connected` / `signedOn` when the link is up.  
If ZIPIT is down or unreachable from the BFF: **HTTP 503** (BFF may return `"status":"error"` / `ZIPIT_UNAVAILABLE`, or forward upstream degraded health).

## Lookup (name enquiry)

```http
POST /api/zipit/lookup
Content-Type: application/json
X-Api-Key: <SPENDL_ZIPIT_API_KEY>
```

```json
{
  "account": "263774081481",
  "bin": "564439",
  "currency": "840"
}
```

| Field | Required | Notes |
|-------|----------|--------|
| `account` | yes | Payee account / wallet |
| `bin` | yes | Receiving institution (e.g. TN `502195`, O’Mari `564439`) |
| `currency` | no | `840` USD / `924` ZWG (default from GetBucks config) |
| `amount` | no | Optional amount on the lookup |
| `fromAccount` | no | Overrides debit account on the wire |

**Example (curl)**

```bash
curl -s https://4.222.185.132.nip.io/vas/api/zipit/lookup \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $GETBUCKS_ZIPIT_API_KEY" \
  -d '{"account":"263774081481","bin":"564439","currency":"840"}'
```

**HTTP 200 — approved** (`responseCode` `00`)

```json
{
  "kind": "lookup",
  "status": "approved",
  "responseCode": "00",
  "responseDescription": "Approved",
  "meaning": "The account exists at the receiving bank.",
  "stan": "...",
  "rrn": "...",
  "account": "263774081481",
  "bin": "564439",
  "receiverName": { "FirstName": "Sharon", "LastName": "Muchirawehondo" },
  "receiver": { "Bank": "OMARI" }
}
```

**HTTP 200 — declined on the wire** (still OK at HTTP layer; read `responseCode`):

```json
{
  "kind": "lookup",
  "status": "declined",
  "responseCode": "91",
  "responseDescription": "Issuer unavailable",
  "meaning": "The receiving bank or the switch is unavailable or did not answer in time.",
  "stan": "...",
  "rrn": "...",
  "account": "263774081481",
  "bin": "564439"
}
```

## Transaction (credit push)

```http
POST /api/zipit/transaction
Content-Type: application/json
X-Api-Key: <SPENDL_ZIPIT_API_KEY>
```

```json
{
  "account": "263774081481",
  "bin": "564439",
  "amount": 40,
  "currency": "840",
  "fromAccount": "00000603",
  "sender": {
    "nationalId": "08-2110113X39",
    "mobileNumber": "0774876886",
    "reference": "SPENDL-12345"
  }
}
```

| Field | Required | Notes |
|-------|----------|--------|
| `account` | yes | Payee |
| `bin` | yes | Receiving institution |
| `amount` | yes | Major units (40 = 40.00) |
| `currency` | no | `840` / `924` |
| `fromAccount` | no | Debit account; GetBucks default if omitted |
| `sender.nationalId` | yes* | Also accepted at top level as `nationalId` |
| `sender.mobileNumber` | yes* | Also `mobile` / `mobileNumber` |
| `sender.firstName` / `lastName` | no | May be filled from BankWare for `fromAccount` |
| `sender.reference` | no | Payment reference |

\*Required by the BFF validation until BankWare always supplies ID and mobile.

If there is no approved lookup for the same `account`+`bin`, upstream may send a lookup first, then the credit.

**Example (curl)**

```bash
curl -s https://4.222.185.132.nip.io/vas/api/zipit/transaction \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $GETBUCKS_ZIPIT_API_KEY" \
  -d '{"account":"263774081481","bin":"564439","amount":1,"currency":"840","nationalId":"08-2110113X39","mobileNumber":"0774876886","sender":{"reference":"SPENDL-SMOKE"}}'
```

Only run credits on UAT when ops confirms the payee account and small amounts are allowed.

## HTTP vs `responseCode` (important)

The BFF **does not** rewrite successful Postilion declines into HTTP errors. Spendl must treat the body as the source of truth.

| HTTP | When | Body |
|------|------|------|
| **200 OK** | Lookup / transaction finished on Postilion | Result JSON (`status`: `approved` \| `declined` \| `timeout` \| `error`). **Always check `responseCode`** — `00` = approved. A decline is still HTTP 200. |
| **400 Bad Request** | Missing `account` / `bin` / `amount` / sender id or mobile | `{ "status": "error", "error": "…" }` |
| **401 Unauthorized** | Spendl API key missing or wrong | `{ "status": "error", "error": "unauthorized: …" }` |
| **404 Not Found** | Unknown path | BFF `{ "error": "Not found", "code": "NOT_FOUND" }` |
| **503 Service Unavailable** | ZIPIT unreachable from BFF, or Postilion not connected / not signed on | Error JSON and/or health with `"status":"degraded"` |

**Caller rule of thumb**

1. If HTTP ≠ 200 → transport / validation / link problem; retry or fix the request.  
2. If HTTP = 200 → inspect `status` and `responseCode` (`00` = approved).

## What GetBucks operates (appendix)

Upstream is GetBucks ZIPIT on the bank network (`ZIPIT_API_BASE_URL`, typically `http://127.0.0.1:44090` when co-located with the VAS VM). Inbound ZIPIT from other banks, BankWare settlement, and Postilion sign-on are GetBucks concerns — not part of the Spendl integration surface.

## Ledgers later

This phase is **lookup + credit proxy only**. Suspense / merchant ledger posting, idempotency keys, and payout status webhooks will be designed separately.
