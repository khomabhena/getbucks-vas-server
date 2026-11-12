**To:** Simon  
**Subject:** Add ZIPIT H5 to iBank / Mobile Banking (same pattern as Airtime & Bill Payments)

Hi Simon,

We need to add a third H5 app to Internet Banking and Mobile Banking: **ZIPIT (interbank transfer)**.

**App URL:** https://h5-zimswitch.vercel.app  
**App key for the token API:** `zipit`

It should follow the **same integration pattern** already used for Airtime and Bill Payments.

### What banking needs to do

1. Call our existing token endpoint with `app: "zipit"`:

`POST https://4.222.185.132.nip.io/vas/api/token/request`

```json
{
  "clientId": "<existing-ibank-client-id>",
  "clientSecret": "<existing-ibank-client-secret>",
  "app": "zipit",
  "sessionID": "<session-guid>",
  "userId": "<optional>"
}
```

2. Use the returned `token` and `baseUrl` to build the iframe URL (same as the other apps), appending:

- `token`
- `mode` (`iframe` or `native`)
- `accountNumber` (logged-in debit account)
- `clientNumber` (logged-in client)

Example:

`https://h5-zimswitch.vercel.app/?token=...&mode=iframe&accountNumber=...&clientNumber=...`

3. Embed that URL in an iframe (IB) or WebView (MB), same UX pattern as Airtime / Bills menus.

### What we have done / will do on our side

- Registered `zipit` on the VAS token/iframe config alongside `airtime` and `bill-payments`
- Default H5 URL: `https://h5-zimswitch.vercel.app` (`ZIPIT_APP_URL` on the VAS server)
- Same credentials and token lifetime as the existing apps — no new clientId/secret required

### Ask

Please add a **ZIPIT / Send Money (ZIPIT)** entry on IB and MB that opens this H5 via the token flow above, and let us know when you can schedule UAT with a test session.

Happy to jump on a short call if useful.

Thanks,  
Kholwani
