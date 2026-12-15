import { keccak256 } from './abi.js';
import { L1_RPCS, MODEL, MODEL_GAS, NONCE, ZERO_ADDRESS } from './config.js';
import { RpcPool } from './rpc.js';

const abi = window.NonceAbi;
const tokenizer = new Tok(window.NONCE_MERGES);
const encoder = new TextEncoder();
const seedPattern = /^0x[0-9a-fA-F]{64}$/;

export function inspectPrompt(raw) {
  const original = tokenizer.window(raw);
  let prompt = original.readText.trimEnd();
  // Re-encode the prefix because BPE merges can change at a new word boundary.
  while (!tokenizer.fit(prompt).ok) prompt = prompt.slice(0, -1).trimEnd();
  const ids = tokenizer.encode(prompt);
  return {
    prompt, sanitized: original.sanitized, sourceBytes: original.bytes, sourceTokens: original.tokens,
    sourceLimit: original.why, bytes: encoder.encode(prompt).length,
    tokens: ids.map(id => ({ id, text: tokenizer.vocab.get(id) })),
  };
}

export const validateSeed = seed => {
  if (seed && !seedPattern.test(seed)) throw new Error('Enter a seed as 0x followed by 64 hex digits.');
  return seed;
};

export const tribunalSeed = (chainId, id) => keccak256(`Bounty Bureau / ${chainId} / ${id}`);
export const verdictScore = reply => Number(BigInt(keccak256(reply)) % 10_000n);

function blockTag(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]+$/i.test(value)) throw new Error('RPC returned an invalid L1 block number.');
  return value;
}

export function createModelClient(override = '') {
  const rpc = new RpcPool(1, override ? [override, ...L1_RPCS] : L1_RPCS);
  const readNonce = (data, signal) => rpc.read('eth_call', [{ to: NONCE, data }, 'latest'], signal);
  return {
    async card(signal) {
      const start = performance.now();
      return (await rpc.tryEach(async (request, url) => {
        const callStarted = performance.now();
        const data = await request('eth_call', [{ to: MODEL, gas: MODEL_GAS, data: abi.SEL.card }, 'latest']);
        const card = JSON.parse(abi.decCard(data));
        if (!card || typeof card !== 'object') throw new Error('RPC returned an invalid model card.');
        return { card, latency: Math.round(performance.now() - callStarted), elapsed: Math.round(performance.now() - start), host: new URL(url).host };
      }, signal)).value;
    },
    async block(signal) {
      return blockTag(await rpc.read('eth_blockNumber', [], signal));
    },
    async infer(raw, { seed = '', block, signal } = {}) {
      const { prompt } = inspectPrompt(raw);
      if (!prompt) throw new Error('Enter a prompt with at least one token.');
      validateSeed(seed);
      const data = seed ? abi.encReplay(prompt, seed) : abi.encChat(prompt);
      const transaction = { to: MODEL, from: ZERO_ADDRESS, gas: MODEL_GAS, data };
      return (await rpc.tryEach(async request => {
        const at = blockTag(block ?? await request('eth_blockNumber', []));
        const result = await request('eth_call', [transaction, at]);
        const answer = abi.decAnswer(result);
        if (!seedPattern.test(answer.seed) || (seed && answer.seed.toLowerCase() !== seed.toLowerCase())) {
          throw new Error('RPC returned an invalid answer seed.');
        }
        return { ...answer, prompt, block: at, transaction, method: seed ? 'replay' : 'chat' };
      }, signal)).value;
    },
    async totalMinted(signal) {
      return abi.uint(await readNonce(abi.SEL.totalMinted, signal));
    },
    async exchange(id, signal) {
      return abi.decExchange(await readNonce(abi.encUint(abi.SEL.exchange, id), signal));
    },
  };
}

export function proofFor(answer) {
  const { to, from, gas, data } = answer.transaction;
  const cast = `cast call ${to} --data ${data} --from ${from} --gas-limit ${BigInt(gas)} --block ${BigInt(answer.block)} --rpc-url ${L1_RPCS[0]}`;
  const json = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [answer.transaction, answer.block] }, null, 2);
  return { cast, json };
}
