// The code of a failure as the Anthropic SDK gives it to the app, in `error.errorCode`: the SDK reads it from
// `error.details.error_code`, of an HTTP error and of a stream's error event alike.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { WalletRequestError } from '../walletProvider.ts';
import { webSession } from '../webAccounts/openAiCompatibleSession.ts';
import { scriptedWallet } from './scriptedWallet.testing.ts';
import { createWalletFetch } from './walletFetch.ts';
import type { WalletFetch } from './walletFetch.ts';

const QUESTION: Anthropic.MessageCreateParamsNonStreaming = {
  model: 'x', max_tokens: 100, messages: [{ role: 'user', content: 'Hi' }],
};

const anthropic = (fetch: WalletFetch) => new Anthropic({ apiKey: 'aiwallet', fetch, maxRetries: 0 });

// A site whose visitor uses an account signed in on the page, which refuses every question with this code.
function refusedBy(status: number, code: string): WalletFetch {
  const session = webSession({
    providerId: 'tensorpass', providerName: 'TensorPass', model: 'quick', endpoint: 'https://gateway.test/chat',
    credential: async () => null, renew: async () => null, onRefused: () => undefined,
    fetch: async () => Response.json({ error: { code, message: 'Refused.' } }, { status }),
  });
  return createWalletFetch(async () => ({ status: 'connected', providerName: 'TensorPass', session }));
}

test('the Anthropic SDK tells apart the refusals that share a status by their code', async () => {
  const refusals: [number, string, string][] = [
    [429, 'plan_free_week_used', 'free_week_used'],
    [429, 'plan_budget_spent', 'plan_budget_spent'],
    [429, 'insufficient_quota', 'account_no_credit'],
    [429, 'plan_rate_limited', 'account_limit'],
    [503, 'plan_unavailable', 'provider_down'],
  ];
  for (const [status, code, errorCode] of refusals) {
    await assert.rejects(anthropic(refusedBy(status, code)).messages.create(QUESTION), { status, errorCode });
  }
});

test('the Anthropic SDK reads the code of an answer cut after its first text', async () => {
  const failure = new WalletRequestError('The answer was cut', 502, undefined, 'answer_interrupted');
  const wallet = scriptedWallet({ texts: ['Hel'], failure });
  const stream = anthropic(wallet.fetch).messages.stream(QUESTION);
  await assert.rejects(stream.finalMessage(), { errorCode: 'answer_interrupted' });
});

test('a request the wallet does not take names no code', async () => {
  const thread = { type: 'fork' } as unknown as Anthropic.MessageCreateParams['thread'];
  await assert.rejects(anthropic(scriptedWallet().fetch).messages.create({ ...QUESTION, thread }), {
    status: 400, errorCode: null,
  });
});
