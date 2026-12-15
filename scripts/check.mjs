import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { abiReader, encodeStrings, keccak256, selector, uintWord } from '../src/abi.js';

const at = location => new URL('../' + location, import.meta.url);
globalThis.window = {};
for (const dir of ['src', 'vendor']) {
  const modules = readdirSync(at(dir)).filter(name => name.endsWith('.js'));
  for (const filename of modules) {
    const path = fileURLToPath(at(dir + '/' + filename));
    execFileSync(process.execPath, ['--check', path], { stdio: 'inherit' });
    if (dir === 'vendor') new Script(readFileSync(path, 'utf8'), { filename }).runInThisContext();
  }
}

function assertPng() {
  const png = readFileSync(at('og-bounty-1601.png'));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
}

assertPng();
const model = await import('../src/model.js');
const poidh = await import('../src/poidh.js');
const { CHAINS, MODEL, MODEL_GAS } = await import('../src/config.js');
const { customRpc } = await import('../src/rpc.js');
const vendor = window.NonceAbi;
const tok = new Tok(window.NONCE_MERGES);
assert.equal(keccak256(''), '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
assert.equal(keccak256('abc'), '0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
for (const signature of ['card()', 'chat(bytes)', 'replay(bytes,bytes32)', 'tokenURI(uint256)', 'totalMinted()', 'exchange(uint256)']) {
  assert.equal(selector(signature), vendor.SEL[signature.split('(')[0]]);
}
assert.equal(tok.V, 512);
assert.equal(model.inspectPrompt('HI 🐈\n THERE').sanitized, 'hi ? there');
const samples = ['a'.repeat(150), ' hi' + 'm'.repeat(25), '猫😎'.repeat(150), 'the quick brown fox '.repeat(15), '+'.repeat(99), 'hi ' + '-'.repeat(26)];
let rng = 9171;
for (let i = 0; i < 500; i++) {
  let sample = '';
  for (let j = 0; j < i % 220; j++) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    sample += String.fromCharCode(rng % 381);
  }
  samples.push(sample);
}
for (const raw of samples) {
  const result = model.inspectPrompt(raw);
  assert.ok(tok.fit(result.prompt).ok, JSON.stringify({ raw, result }));
  assert.deepEqual(result.tokens.map(token => token.id), tok.encode(result.prompt));
  assert.equal(result.tokens.map(token => token.text).join(''), result.prompt);
}
assert.equal(poidh.parseBounty('https://poidh.xyz/base/bounty/1601/data', 'mainnet').id, 615n);
assert.equal(poidh.parseBounty('#986', 'base').id, 0n);
assert.equal(poidh.parseBounty('181', 'arbitrum').id, 1n);
assert.equal(poidh.parseBounty('0', 'mainnet').id, 0n);
assert.throws(() => poidh.parseBounty('985', 'base'), /historical/);
assert.throws(() => poidh.parseBounty('https://other.example/base/bounty/1601', 'base'));
assert.throws(() => customRpc('https://x:y@rpc.example'));
assert.throws(() => poidh.createTransaction({ chain: CHAINS.base, type: 'open', title: 'x', description: 'y', amount: '0' }));
const tx = poidh.createTransaction({ chain: CHAINS.base, type: 'open', title: '📷 Test', description: 'long'.repeat(37), amount: '0.001000000000000001' });
const txArgs = abiReader('0x' + tx.request.data.slice(10));
assert.equal(txArgs.string(0), '📷 Test');
assert.equal(txArgs.string(1), 'long'.repeat(37));
assert.equal(tx.wei, 1000000000000001n);
assert.equal(tx.request.to, CHAINS.base.core);
assert.equal(poidh.formatEth(tx.wei), '0.001000000000000001');
assert.equal(tx.request.data, encodeStrings(selector('createOpenBounty(string,string)'), '📷 Test', 'long'.repeat(37)));
assert.equal(poidh.mediaUrls('ipfs://ipfs/QmMock/photo.png')[0], 'https://ipfs.io/ipfs/QmMock/photo.png');
assert.equal(poidh.mediaUrls('ipfs://QmMock/photo.png').length, 3);
assert.deepEqual(poidh.mediaUrls('javascript:alert(1)'), []);
assert.equal((await poidh.resolveProof('data:application/json,' + encodeURIComponent('{"image":"ipfs://QmMock/photo.png"}'))).urls.length, 3);

const id = 615n;
const claim = 42n;
const issuer = '1'.repeat(40);
const winner = '2'.repeat(40);
const seed = model.tribunalSeed(8453, id);
const scalar = value => '0x' + uintWord(value);
const tail = value => {
  const bytes = Buffer.from(value);
  const encoded = bytes.toString('hex');
  return uintWord(bytes.length) + encoded.padEnd(Math.ceil(encoded.length / 64) * 64, '0');
};
const address = value => value.padStart(64, '0');
function tuple(fields) {
  let dynamic = '';
  const head = fields.map(value => {
    if (typeof value !== 'string') return value.word;
    const offset = uintWord(fields.length * 32 + dynamic.length / 2);
    dynamic += tail(value);
    return offset;
  });
  return head.join('') + dynamic;
}
const words = (...values) => values.map(value => ({ word: uintWord(value) }));
const block = '0x123';
const logs = [];
let failedIndex = false;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (url.startsWith('https://poidh.xyz')) throw new Error('REST offline');
  const { method, params } = JSON.parse(options.body);
  const l1 = /ethereum-rpc|eth\.drpc|mevblocker|wrong/.test(url);
  const respond = result => Response.json({ result });
  const error = data => Response.json({ error: { code: 3, message: 'execution reverted', data } });
  logs.push({ url, method, params });
  if (method === 'eth_chainId') return respond(url.includes('wrong') ? '0x2' : l1 ? '0x1' : '0x2105');
  if (method === 'eth_blockNumber') return respond(block);
  const [call, atBlock] = params;
  const sig = call.data.slice(0, 10);
  if (sig === vendor.SEL.card) {
    if (url.includes('publicnode')) throw new Error('First model RPC offline');
    assert.equal(call.gas, MODEL_GAS);
    return respond('0x' + tuple(['{"layers":4,"width":64}']));
  }
  if ([vendor.SEL.replay, vendor.SEL.chat].includes(sig)) {
    assert.equal(atBlock, block);
    assert.equal(call.to, MODEL);
    assert.equal(call.gas, MODEL_GAS);
    const data = '0x' + call.data.slice(10);
    const read = abiReader(data).string(0);
    assert.ok(tok.fit(read).ok);
    const answerSeed = sig === vendor.SEL.replay ? data.slice(66, 130) : seed.slice(2);
    return respond('0x' + uintWord(32) + tuple([read, 'on-chain reply', { word: answerSeed }]));
  }
  if (sig === selector('bountyCounter()')) return respond(scalar(id + 1n));
  if (sig === selector('bounties(uint256)')) {
    const bountyId = abiReader('0x' + call.data.slice(10)).uint();
    return respond('0x' + tuple([...words(bountyId), { word: address(issuer) }, 'Bounty', 'Description', ...words(tx.wei),
      { word: address(winner) }, ...words(100, claim)]));
  }
  if (sig === selector('bountyClaims(uint256,uint256)')) {
    const index = abiReader('0x' + call.data.slice(10)).uint(1);
    if (index === 0n) return respond(scalar(claim));
    if (failedIndex) throw new Error('Rate limited');
    return error('0x');
  }
  if (sig === selector('claims(uint256)')) {
    return respond('0x' + tuple([...words(claim), { word: address(winner) }, ...words(id),
      { word: address(issuer) }, 'Claim', 'NFT proof', ...words(100, 1)]));
  }
  if (sig === vendor.SEL.tokenURI) {
    assert.equal(call.to, CHAINS.base.nft);
    return respond('0x' + tuple(['ipfs://QmMock/photo.png']));
  }
  if (sig === selector('MIN_BOUNTY_AMOUNT()')) return respond(scalar(1_000_000_000_000_000n));
  throw new Error('Unexpected fixture call ' + sig);
};

try {
  const client = model.createModelClient('https://wrong.example');
  assert.equal((await client.card()).host, 'eth.drpc.org');
  const reply = await client.infer('cat'.repeat(1000), { seed, block });
  assert.equal(reply.reply, 'on-chain reply');
  assert.equal((await client.infer('say hello')).method, 'chat');
  assert.equal(model.verdictScore(reply.reply), model.verdictScore('on-chain reply'));
  const proof = model.proofFor(reply);
  assert.deepEqual(JSON.parse(proof.json).params, [reply.transaction, block]);
  assert.match(proof.cast, /--gas-limit 16777216 --block 291/);
  assert.ok(!logs.some(entry => entry.url.includes('wrong') && entry.method === 'eth_call'));

  const ref = poidh.parseBounty('1601', 'base');
  assert.equal(await poidh.bountyEnrichment(ref), null);
  const bounty = await poidh.getBounty(ref, block);
  const claims = await poidh.listClaims(ref, block);
  assert.deepEqual(claims.map(item => item.id), [claim]);
  assert.equal(poidh.humanWinner(bounty, claims).name, 'Claim');
  assert.equal(await poidh.getTokenURI(ref.chain, claim, block), 'ipfs://QmMock/photo.png');
  assert.equal((await poidh.latestBounties(ref.chain))[0].frontendId, 1601n);
  failedIndex = true;
  await assert.rejects(poidh.listClaims(ref, block), /Could not verify the claim at index 1/);

  const from = '0x' + '3'.repeat(40);
  let walletChain = '0x1';
  const wallet = {
    async request({ method, params }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [from];
      if (method === 'eth_chainId') return walletChain;
      if (method === 'wallet_switchEthereumChain') { walletChain = params[0].chainId; return null; }
      assert.equal(walletChain, '0x2105');
      if (method === 'eth_estimateGas') return '0x20000';
      if (method === 'eth_sendTransaction') {
        assert.deepEqual(params[0], { from, ...tx.request, gas: '0x20000' });
        return '0xmock-transaction';
      }
      throw new Error('Unexpected wallet call ' + method);
    },
  };
  assert.equal(await poidh.sendBounty(wallet, tx), '0xmock-transaction');
} finally {
  globalThis.fetch = originalFetch;
}

console.log('Syntax, tokenizer, ABI, L1 proofs, v3 enumeration, wallet preview, and OG image checks passed.');
