import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response, NextFunction } from 'express';
import { asyncHandler } from './asyncHandler';

/** Ruft den Umschlag auf und wartet, bis `next` (oder nichts) passiert ist. */
const rufe = async (handler: Parameters<typeof asyncHandler>[0]): Promise<unknown[]> => {
  const aufrufe: unknown[] = [];
  const next = ((err?: unknown) => { aufrufe.push(err); }) as NextFunction;
  asyncHandler(handler)({} as Request, {} as Response, next);
  // Abgelehnte Promises landen erst im nächsten Mikrotask bei `next`.
  await new Promise(resolve => setImmediate(resolve));
  return aufrufe;
};

test('Ein abgelehnter async-Handler landet bei next statt als unbehandelte Ablehnung', async () => {
  const fehler = new Error('kaputt');
  assert.deepEqual(await rufe(async () => { throw fehler; }), [fehler]);
});

test('Ein Fehler nach einem await landet ebenfalls bei next', async () => {
  const fehler = new TypeError('Cannot destructure null');
  const aufrufe = await rufe(async () => {
    await Promise.resolve();
    throw fehler;
  });
  assert.deepEqual(aufrufe, [fehler]);
});

test('Ein synchron werfender Handler landet bei next', async () => {
  const fehler = new Error('sofort');
  assert.deepEqual(await rufe(() => { throw fehler; }), [fehler]);
});

test('Ein erfolgreicher Handler ruft next nicht auf', async () => {
  assert.deepEqual(await rufe(async () => 'fertig'), []);
});
