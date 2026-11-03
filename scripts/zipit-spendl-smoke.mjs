/**
 * Spendl ZIPIT BFF smoke: health → lookup → optional credit.
 *
 * Env:
 *   ZIPIT_SMOKE_BASE_URL   default http://127.0.0.1:3001  (or https://…/vas)
 *   SPENDL_ZIPIT_API_KEY   required for POST when BFF has the key set
 *   ZIPIT_SMOKE_ACCOUNT    payee account (default sample from guide)
 *   ZIPIT_SMOKE_BIN        receiving bin (default 564439)
 *   ZIPIT_SMOKE_CURRENCY   default 840
 *   ZIPIT_SMOKE_CREDIT=true  also POST /transaction
 *   ZIPIT_SMOKE_AMOUNT     default 1
 *   ZIPIT_SMOKE_NATIONAL_ID / ZIPIT_SMOKE_MOBILE  sender fields for credit
 */

import 'dotenv/config';

const base = (process.env.ZIPIT_SMOKE_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const apiKey = process.env.SPENDL_ZIPIT_API_KEY || process.env.GETBUCKS_ZIPIT_API_KEY || '';
const account = process.env.ZIPIT_SMOKE_ACCOUNT || '263774081481';
const bin = process.env.ZIPIT_SMOKE_BIN || '564439';
const currency = process.env.ZIPIT_SMOKE_CURRENCY || '840';
const doCredit = process.env.ZIPIT_SMOKE_CREDIT === 'true';
const amount = Number(process.env.ZIPIT_SMOKE_AMOUNT || '1');
const nationalId = process.env.ZIPIT_SMOKE_NATIONAL_ID || '08-2110113X39';
const mobile = process.env.ZIPIT_SMOKE_MOBILE || '0774876886';

const headers = (withAuth = false) => {
  const h = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (withAuth && apiKey) h['X-Api-Key'] = apiKey;
  return h;
};

const request = async (method, path, body, withAuth = false) => {
  const url = `${base}${path}`;
  const res = await fetch(url, {
    method,
    headers: headers(withAuth),
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { url, status: res.status, data };
};

const print = (label, result) => {
  console.log(`\n=== ${label} ===`);
  console.log(`${result.status} ${result.url}`);
  console.log(JSON.stringify(result.data, null, 2));
};

const main = async () => {
  console.log(`ZIPIT Spendl smoke against ${base}`);

  const health = await request('GET', '/api/zipit/health');
  print('health', health);

  const endpoint = await request('GET', '/api/zipit/endpoint');
  print('endpoint', endpoint);

  const lookup = await request(
    'POST',
    '/api/zipit/lookup',
    { account, bin, currency },
    true,
  );
  print('lookup', lookup);

  if (doCredit) {
    const credit = await request(
      'POST',
      '/api/zipit/transaction',
      {
        account,
        bin,
        amount,
        currency,
        nationalId,
        mobileNumber: mobile,
        sender: { reference: `SMOKE-${Date.now()}` },
      },
      true,
    );
    print('transaction', credit);
  } else {
    console.log('\n(skip credit — set ZIPIT_SMOKE_CREDIT=true with UAT-approved fields to run)');
  }

  const wireOk =
    health.status === 200 ||
    health.status === 503 ||
    (lookup.status >= 200 && lookup.status < 600);

  if (!wireOk) {
    console.error('\nSmoke failed: unexpected responses');
    process.exit(1);
  }

  console.log('\nSmoke finished (inspect responseCode / postilion fields above).');
};

main().catch((err) => {
  console.error('Smoke error:', err);
  process.exit(1);
});
