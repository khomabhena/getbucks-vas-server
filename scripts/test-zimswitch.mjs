/**
 * H5 ZIPIT routes (/api/zimswitch/*) against a fake ZIPIT service.
 * No network, no Postilion, no BankWare. Run: node scripts/test-zimswitch.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';

// ---- fake ZIPIT service --------------------------------------------------

const upstream = { health: { status: 200, body: { status: 'ok' } }, transactions: [], lookups: [] };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const approved = (body) => ({
  kind: 'credit',
  status: 'approved',
  responseCode: '00',
  rrn: '630112345678',
  stan: '123456',
  meaning: 'Approved',
  debit: {
    status: 'posted',
    debitAccount: body.fromAccount,
    creditAccount: '99900515',
    currency: 'USD',
    amount: body.amount,
    reference: 'BW1',
    externalReference: 'ZIPIT-OUT-630112345678-123456',
  },
});

const respond = async (req, res, body) => {
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };

  if (req.method === 'GET' && req.url === '/zipit/health') {
    return send(upstream.health.status, upstream.health.body);
  }

  if (req.headers['x-api-key'] !== 'test-key') {
    return send(401, { status: 'error', error: 'unauthorized' });
  }

  if (req.url === '/zipit/lookup') {
    upstream.lookups.push(body);
    if (body.account === '111111') {
      return send(200, { kind: 'lookup', status: 'declined', responseCode: '14' });
    }
    return send(200, {
      kind: 'lookup',
      status: 'approved',
      responseCode: '00',
      rrn: '630100000001',
      stan: '000001',
      receiverName: { FirstName: 'KHOLWANI', LastName: 'MABHENA' },
    });
  }

  if (req.url === '/zipit/transaction') {
    upstream.transactions.push(body);
    switch (body.account) {
      case '200000002':
        return send(200, {
          status: 'declined',
          responseCode: '14',
          rrn: '630100000002',
          stan: '000002',
          meaning: 'That account does not exist at the other bank.',
          debit: { status: 'reversed' },
        });
      case '200000003':
        return send(200, {
          status: 'timeout',
          responseCode: null,
          rrn: '630100000003',
          stan: '000003',
          debit: { status: 'manual_check' },
        });
      case '200000004':
        return send(200, {
          status: 'timeout',
          responseCode: null,
          rrn: '630100000004',
          stan: '000004',
          debit: { status: 'reversed' },
        });
      case '200000005':
        await sleep(2000);
        return send(200, approved(body));
      case '200000006':
        return send(400, { status: 'error', error: 'debit refused: insufficient funds' });
      case '200000007':
        return send(503, { status: 'error', error: 'Postilion down' });
      case '200000008':
        await sleep(300);
        return send(200, approved(body));
      default:
        return send(200, approved(body));
    }
  }

  return send(404, { error: 'not found' });
};

const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = {};
    }
    respond(req, res, body).catch((error) => {
      res.writeHead(500);
      res.end(String(error));
    });
  });
});
await new Promise((resolve) => fake.listen(0, '127.0.0.1', resolve));

// ---- BFF under test ------------------------------------------------------

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zimswitch-test-'));
process.env.JWT_SECRET = 'test-secret';
process.env.ZIPIT_API_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
process.env.ZIPIT_API_KEY = 'test-key';
process.env.ZIPIT_ALLOWED_BINS = '564439';
process.env.ZIPIT_ALLOWED_CURRENCIES = 'USD,ZWG';
process.env.ZIPIT_TRANSACTION_TIMEOUT_MS = '600';
process.env.ZIPIT_TRANSFERS_FILE = path.join(tmpDir, 'transfers.jsonl');

const { default: app } = await import('../src/app.js');
const ledger = await import('../src/services/zimswitchLedger.service.js');
const { isZipitConnectFailure } = await import('../src/services/zipit.service.js');
const { mapTransaction } = await import('../src/utils/zimswitch.js');

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}/api/zimswitch`;

const token = (app = 'zipit') => jwt.sign({ app, sessionID: 's1' }, 'test-secret', { expiresIn: '5m' });

const call = async (route, body, { auth = `Bearer ${token()}` } = {}) => {
  const res = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
};

let counter = 0;
const transferBody = (overrides = {}) => ({
  institutionCode: '564439',
  accountNumber: '263774081481',
  amount: 40,
  currency: 'USD',
  debitAccount: '00001203',
  externalReference: `ZIPTEST${Date.now()}${counter++}`,
  sender: { nationalId: '08-2110113X39', mobileNumber: '0774876886' },
  ...overrides,
});

const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push([name, true]);
    console.log(`ok   ${name}`);
  } catch (error) {
    results.push([name, false]);
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
};

const txCount = () => upstream.transactions.length;

// ---- tests ---------------------------------------------------------------

await test('rejects requests without a token', async () => {
  const r = await call('/lookup', {}, { auth: '' });
  assert.equal(r.status, 401);
});

await test('rejects a token issued for another app', async () => {
  const r = await call('/lookup', {}, { auth: `Bearer ${token('airtime')}` });
  assert.equal(r.status, 403);
});

await test('rejects tester (sample) tokens on money routes', async () => {
  const sample = jwt.sign({ app: 'zipit', sample: true }, 'test-secret', { expiresIn: '5m' });
  const before = txCount();
  const t = await call('/transfer', transferBody(), { auth: `Bearer ${sample}` });
  const l = await call('/lookup', { institutionCode: '564439', accountNumber: '263774081481' }, { auth: `Bearer ${sample}` });
  assert.equal(t.status, 403);
  assert.equal(t.data.code, 'SAMPLE_TOKEN_NOT_ALLOWED');
  assert.equal(l.status, 403);
  assert.equal(txCount(), before);
});

await test('tester endpoints that expose secrets / mint tokens are off by default', async () => {
  const root = base.replace('/api/zimswitch', '');
  const config = await fetch(`${root}/api/tester-config`);
  const sample = await fetch(`${root}/api/sample-iframe-data?app=zipit`);
  assert.equal(config.status, 404);
  assert.equal(sample.status, 404);
});

await test('kill switch blocks transfers without touching the service', async () => {
  process.env.ZIPIT_TRANSFERS_ENABLED = 'false';
  try {
    const before = txCount();
    const r = await call('/transfer', transferBody());
    assert.equal(r.status, 503);
    assert.equal(r.data.errorCode, 'TRANSFERS_DISABLED');
    assert.equal(txCount(), before);
  } finally {
    delete process.env.ZIPIT_TRANSFERS_ENABLED;
  }
});

await test('lookup approved returns the beneficiary name', async () => {
  const r = await call('/lookup', { institutionCode: '564439', accountNumber: '263774081481', currency: 'USD' });
  assert.equal(r.status, 200);
  assert.equal(r.data.success, true);
  assert.equal(r.data.beneficiaryName, 'KHOLWANI MABHENA');
  assert.deepEqual(upstream.lookups.at(-1), { account: '263774081481', bin: '564439', currency: '840' });
});

await test('lookup decline maps the response code to a message', async () => {
  const r = await call('/lookup', { institutionCode: '564439', accountNumber: '111111' });
  assert.equal(r.status, 200);
  assert.equal(r.data.success, false);
  assert.equal(r.data.errorCode, '14');
  assert.match(r.data.message, /does not exist/);
});

await test('lookup rejects BINs that are not allowed', async () => {
  const before = upstream.lookups.length;
  const r = await call('/lookup', { institutionCode: '502195', accountNumber: '1042414437' });
  assert.equal(r.status, 400);
  assert.equal(upstream.lookups.length, before);
});

await test('lookup accepts ZWG and sends ISO 924 upstream', async () => {
  const r = await call('/lookup', {
    institutionCode: '564439',
    accountNumber: '263774081481',
    currency: 'ZWG',
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.success, true);
  assert.deepEqual(upstream.lookups.at(-1), {
    account: '263774081481',
    bin: '564439',
    currency: '924',
  });
});

await test('lookup accepts ZIG as a ZWG alias', async () => {
  const r = await call('/lookup', {
    institutionCode: '564439',
    accountNumber: '263774081481',
    currency: 'ZIG',
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.success, true);
  assert.equal(upstream.lookups.at(-1).currency, '924');
});

await test('lookup rejects unsupported currencies', async () => {
  const r = await call('/lookup', {
    institutionCode: '564439',
    accountNumber: '263774081481',
    currency: 'EUR',
  });
  assert.equal(r.status, 400);
  assert.equal(r.data.errorCode, 'CURRENCY_NOT_SUPPORTED');
});

await test('transfer without a debit account is refused and never reaches the service', async () => {
  const before = txCount();
  const r = await call('/transfer', transferBody({ debitAccount: '' }));
  assert.equal(r.status, 400);
  assert.equal(r.data.errorCode, 'DEBIT_ACCOUNT_REQUIRED');
  assert.equal(txCount(), before);
});

await test('transfer without sender national ID is refused', async () => {
  const before = txCount();
  const r = await call('/transfer', transferBody({ sender: { mobileNumber: '0774876886' } }));
  assert.equal(r.status, 400);
  assert.equal(txCount(), before);
});

await test('transfer in ZWG sends ISO 924 upstream', async () => {
  const body = transferBody({ currency: 'ZWG', externalReference: `ZWG-${Date.now()}` });
  const r = await call('/transfer', body);
  assert.equal(r.status, 200);
  assert.equal(r.data.success, true);
  assert.equal(upstream.transactions.at(-1).currency, '924');
  assert.equal(upstream.transactions.at(-1).amount, 40);
});

await test('approved transfer sends fromAccount + sender and returns SUCCESSFUL', async () => {
  const body = transferBody();
  const r = await call('/transfer', body);
  assert.equal(r.status, 200);
  assert.equal(r.data.success, true);
  assert.equal(r.data.status, 'SUCCESSFUL');
  assert.equal(r.data.rrn, '630112345678');
  assert.deepEqual(upstream.transactions.at(-1), {
    account: '263774081481',
    bin: '564439',
    amount: 40,
    currency: '840',
    fromAccount: '00001203',
    sender: { nationalId: '08-2110113X39', mobileNumber: '0774876886', reference: body.externalReference },
  });
});

await test('repeating a reference never reaches the service twice', async () => {
  const body = transferBody();
  const first = await call('/transfer', body);
  const before = txCount();
  const second = await call('/transfer', body);
  assert.equal(first.data.status, 'SUCCESSFUL');
  assert.equal(second.data.status, 'SUCCESSFUL');
  assert.equal(second.data.duplicate, true);
  assert.equal(txCount(), before);
});

await test('declined + reversed is FAILED and says the customer was refunded', async () => {
  const r = await call('/transfer', transferBody({ accountNumber: '200000002' }));
  assert.equal(r.status, 200);
  assert.equal(r.data.success, false);
  assert.equal(r.data.status, 'FAILED');
  assert.equal(r.data.errorCode, '14');
  assert.equal(r.data.refunded, true);
  assert.match(r.data.message, /refunded/i);
});

await test('timeout + manual_check is PENDING and is not retried', async () => {
  const body = transferBody({ accountNumber: '200000003' });
  const first = await call('/transfer', body);
  assert.equal(first.data.status, 'PENDING');
  assert.equal(first.data.rrn, '630100000003');
  const before = txCount();
  const second = await call('/transfer', body);
  assert.equal(second.data.status, 'PENDING');
  assert.equal(txCount(), before);
});

await test('timeout + reversed is FAILED with a refund', async () => {
  const r = await call('/transfer', transferBody({ accountNumber: '200000004' }));
  assert.equal(r.data.status, 'FAILED');
  assert.equal(r.data.errorCode, 'TIMEOUT');
  assert.equal(r.data.refunded, true);
});

await test('service refusal (400) is retryable and says nobody was debited', async () => {
  const body = transferBody({ accountNumber: '200000006' });
  const first = await call('/transfer', body);
  assert.equal(first.status, 400);
  assert.equal(first.data.errorCode, 'INSUFFICIENT_FUNDS');
  const before = txCount();
  await call('/transfer', body);
  assert.equal(txCount(), before + 1, 'a refused request may be retried');
});

await test('service 503 is retryable', async () => {
  const body = transferBody({ accountNumber: '200000007' });
  const first = await call('/transfer', body);
  assert.equal(first.status, 503);
  const before = txCount();
  await call('/transfer', body);
  assert.equal(txCount(), before + 1);
});

await test('degraded health blocks the payment and a later retry works', async () => {
  upstream.health = { status: 503, body: { status: 'degraded' } };
  const body = transferBody();
  const before = txCount();
  const blocked = await call('/transfer', body);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.data.errorCode, 'ZIPIT_UNAVAILABLE');
  assert.equal(txCount(), before);

  upstream.health = { status: 200, body: { status: 'ok' } };
  const retry = await call('/transfer', body);
  assert.equal(retry.data.status, 'SUCCESSFUL');
});

await test('no answer before our timeout becomes PENDING and is not retried', async () => {
  const body = transferBody({ accountNumber: '200000005' });
  const first = await call('/transfer', body);
  assert.equal(first.status, 200);
  assert.equal(first.data.status, 'PENDING');
  const before = txCount();
  const second = await call('/transfer', body);
  assert.equal(second.data.status, 'PENDING');
  assert.equal(txCount(), before);
});

await test('two concurrent requests with one reference send one payment', async () => {
  const body = transferBody({ accountNumber: '200000008' });
  const before = txCount();
  const [a, b] = await Promise.all([call('/transfer', body), call('/transfer', body)]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(txCount(), before + 1);
});

await test('a finished transfer survives a restart; an in-flight one becomes unknown', async () => {
  const done = transferBody();
  await call('/transfer', done);
  assert.equal(ledger.beginTransfer('CRASHED-REF-001', {}), true);

  ledger.resetTransferLedgerForTests();

  assert.equal(ledger.getTransfer(done.externalReference).state, 'done');
  assert.equal(ledger.getTransfer('CRASHED-REF-001').state, 'unknown');

  const before = txCount();
  const again = await call('/transfer', done);
  assert.equal(again.data.duplicate, true);
  assert.equal(txCount(), before);
});

await test('only connection failures are treated as safe to retry', () => {
  assert.equal(isZipitConnectFailure(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })), true);
  assert.equal(isZipitConnectFailure({ cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }), true);
  assert.equal(isZipitConnectFailure({ cause: { code: 'ETIMEDOUT', syscall: 'connect' } }), true);
  assert.equal(isZipitConnectFailure({ cause: { errors: [{ code: 'ECONNREFUSED' }, { code: 'ECONNREFUSED' }] } }), true);
  assert.equal(isZipitConnectFailure({ name: 'TimeoutError' }), false);
  assert.equal(isZipitConnectFailure({ cause: { code: 'ECONNRESET' } }), false);
  assert.equal(isZipitConnectFailure({ cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }), false);
});

await test('declined with an unknown debit state is PENDING, never FAILED', () => {
  const r = mapTransaction({ status: 'declined', responseCode: '05', debit: { status: 'posted' } }, 'REF');
  assert.equal(r.status, 'PENDING');
});

// ---- done ----------------------------------------------------------------

await new Promise((resolve) => server.close(resolve));
fake.closeAllConnections?.();
await new Promise((resolve) => fake.close(resolve));
fs.rmSync(tmpDir, { recursive: true, force: true });

const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
