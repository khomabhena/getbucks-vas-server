import fs from 'node:fs';
import path from 'node:path';
import { ZIPIT_TRANSFERS_FILE } from '../config/env.js';

/**
 * Append-only record of H5 ZIPIT transfers, keyed by the client reference.
 *
 * States:
 *   in_flight - request sent to the ZIPIT service, no answer yet
 *   done      - the ZIPIT service answered HTTP 200 (result stored)
 *   unknown   - no answer, or the process died mid-request (result is PENDING)
 *
 * The ZIPIT service does not dedupe, so this is what stops a retry or a double
 * tap from debiting the customer twice. Entries in_flight at start-up become
 * unknown because we cannot tell whether the service processed them.
 */

const filePath = () => path.resolve(ZIPIT_TRANSFERS_FILE);

const entries = new Map();
let loaded = false;

const load = () => {
  if (loaded) return;
  loaded = true;
  let raw = '';
  try {
    raw = fs.readFileSync(filePath(), 'utf8');
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (!entry.reference) continue;
      if (entry.state === 'cleared') {
        entries.delete(entry.reference);
      } else {
        entries.set(entry.reference, entry);
      }
    } catch {
      // ignore a torn last line
    }
  }
  for (const entry of entries.values()) {
    if (entry.state === 'in_flight') entry.state = 'unknown';
  }
};

const persist = (entry) => {
  try {
    fs.mkdirSync(path.dirname(filePath()), { recursive: true });
    fs.appendFileSync(filePath(), `${JSON.stringify(entry)}\n`);
  } catch (error) {
    console.error('[zimswitch] could not persist transfer record', error?.message || error);
  }
};

const write = (reference, patch) => {
  const entry = { ...(entries.get(reference) || {}), reference, ...patch, at: new Date().toISOString() };
  entries.set(reference, entry);
  persist(entry);
  return entry;
};

export const getTransfer = (reference) => {
  load();
  return entries.get(reference) || null;
};

/** Synchronous check-and-set so two concurrent requests cannot both pass. */
export const beginTransfer = (reference, meta = {}) => {
  load();
  if (entries.has(reference)) return false;
  write(reference, { state: 'in_flight', ...meta });
  return true;
};

export const completeTransfer = (reference, result) =>
  write(reference, { state: 'done', result, rrn: result.rrn ?? null, stan: result.stan ?? null });

export const markUnknown = (reference, result) => write(reference, { state: 'unknown', result });

/** Nothing reached the ZIPIT service or nobody was debited: allow a retry. */
export const clearTransfer = (reference) => {
  load();
  entries.delete(reference);
  persist({ reference, state: 'cleared', at: new Date().toISOString() });
};

/** Test helper. */
export const resetTransferLedgerForTests = () => {
  entries.clear();
  loaded = false;
};
