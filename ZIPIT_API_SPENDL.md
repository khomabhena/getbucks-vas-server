# GetBucks ZIPIT Payout API

## Base URL

`https://4.222.185.132.nip.io/vas`

## Authentication

Required on all `POST` requests:

```http
X-Api-Key: <api-key>
```

or

```http
Authorization: Bearer <api-key>
```

## Endpoints

| Method | Path | Auth |
|--------|------|------|
| `GET` | `/api/zipit/health` | No |
| `POST` | `/api/zipit/lookup` | Yes |
| `POST` | `/api/zipit/transaction` | Yes |
| `POST` | `/api/zipit/credit` | Yes (same as `/transaction`) |

## Success rule

- HTTP ≠ 200 → request failed (do not treat as paid)
- HTTP 200 → read `responseCode`; **`00` = approved**
- Declines are HTTP 200 with a non-`00` `responseCode`

## Lookup

```http
POST /api/zipit/lookup
Content-Type: application/json
X-Api-Key: <api-key>
```

| Field | Required | Description |
|-------|----------|-------------|
| `account` | Yes | Payee account / wallet |
| `bin` | Yes | Receiving institution BIN |
| `currency` | No | `840` (USD) or `924` (ZWG) |
| `amount` | No | Optional amount |

```json
{
  "account": "<payee-account>",
  "bin": "<receiving-bin>",
  "currency": "840"
}
```

Approved (HTTP 200):

```json
{
  "kind": "lookup",
  "status": "approved",
  "responseCode": "00",
  "responseDescription": "Approved",
  "account": "<payee-account>",
  "bin": "<receiving-bin>",
  "stan": "<stan>",
  "rrn": "<rrn>",
  "receiverName": { "FirstName": "<first-name>", "LastName": "<last-name>" },
  "receiver": { "Bank": "<bank-code>" }
}
```

## Transaction

```http
POST /api/zipit/transaction
Content-Type: application/json
X-Api-Key: <api-key>
```

| Field | Required | Description |
|-------|----------|-------------|
| `account` | Yes | Payee account / wallet |
| `bin` | Yes | Receiving institution BIN |
| `amount` | Yes | Major units (40 = 40.00) |
| `currency` | No | `840` or `924` |
| `fromAccount` | No | Debit account |
| `sender.nationalId` | Yes | Also `nationalId` at top level |
| `sender.mobileNumber` | Yes | Also `mobileNumber` / `mobile` at top level |
| `sender.firstName` | No | |
| `sender.lastName` | No | |
| `sender.reference` | No | Payment reference |

```json
{
  "account": "<payee-account>",
  "bin": "<receiving-bin>",
  "amount": 40,
  "currency": "840",
  "sender": {
    "nationalId": "<national-id>",
    "mobileNumber": "<mobile-number>",
    "reference": "SPENDL-12345"
  }
}
```

Success: HTTP 200 and `responseCode` `00`.

## HTTP status codes

| HTTP | Meaning |
|------|---------|
| 200 | Completed; check `responseCode` |
| 400 | Invalid body |
| 401 | Invalid or missing API key |
| 404 | Unknown path |
| 503 | Unavailable |
