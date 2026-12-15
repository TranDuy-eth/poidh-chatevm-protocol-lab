import { abiReader, encodeStrings, encodeUints, keccak256, quantity, selector, uintWord } from './abi.js';
import { CHAINS, ZERO_ADDRESS } from './config.js';
import { RpcError, RpcPool } from './rpc.js';

const method = Object.fromEntries([
  'bountyCounter()', 'bounties(uint256)', 'bountyClaims(uint256,uint256)', 'claims(uint256)',
  'tokenURI(uint256)', 'createSoloBounty(string,string)', 'createOpenBounty(string,string)', 'MIN_BOUNTY_AMOUNT()',
].map(signature => [signature.split('(')[0], selector(signature)]));
const createdTopic = keccak256('BountyCreated(uint256,address,string,string,uint256,uint256,bool)');
const arrayPanic = '0x4e487b71' + uintWord(0x32);
const pools = Object.fromEntries(Object.values(CHAINS).map(chain => [chain.key, new RpcPool(chain.id, chain.rpcs)]));
const gateways = ['https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/', 'https://gateway.pinata.cloud/ipfs/'];

export function parseId(raw) {
  if (!/^\d{1,78}$/.test(String(raw).trim())) throw new Error('Enter a numeric ID.');
  const id = BigInt(String(raw).trim());
  uintWord(id);
  return id;
}

export const bountyUrl = (chain, id) => `https://poidh.xyz/${chain.key}/bounty/${id}`;

export function parseBounty(raw, chainKey) {
  const value = raw.trim();
  if (!/^#?\d+$/.test(value)) {
    const match = /^(?:https:\/\/)?(?:www\.)?poidh\.xyz\/(base|arbitrum|mainnet)\/bounty\/(\d+)(?:\/data)?\/?(?:[?#].*)?$/i.exec(value);
    if (!match) throw new Error('Enter a poidh v3 bounty URL or choose a chain and enter its frontend ID.');
    [, chainKey, raw] = match;
  } else {
    raw = value.replace(/^#/, '');
  }
  const key = chainKey.toLowerCase();
  if (!Object.hasOwn(CHAINS, key)) throw new Error('Choose a supported poidh chain.');
  const chain = CHAINS[key];
  const frontendId = parseId(raw);
  const id = frontendId - chain.offset;
  if (id < 0n) throw new Error(`That is a historical ID. ${chain.name} v3 starts at frontend #${chain.offset}.`);
  return { chain, frontendId, id };
}

function decodeBounty(result) {
  const read = abiReader(result);
  return {
    id: read.uint(0), issuer: read.address(1), name: read.string(2), description: read.string(3),
    amount: read.uint(4), claimer: read.address(5), createdAt: read.uint(6), claimId: read.uint(7),
  };
}

function decodeClaim(result) {
  const read = abiReader(result);
  return {
    id: read.uint(0), issuer: read.address(1), bountyId: read.uint(2), bountyIssuer: read.address(3),
    name: read.string(4), description: read.string(5), createdAt: read.uint(6), accepted: read.uint(7) === 1n,
  };
}

const readCall = (chain, data, block, signal, to = chain.core) =>
  pools[chain.key].read('eth_call', [{ to, data }, block], signal);

export async function bountyEnrichment({ chain, frontendId, id }, signal) {
  try {
    const response = await fetch(bountyUrl(chain, frontendId) + '/data', {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (String(data.onChainId) !== String(id) || Number(data.chainId) !== chain.id) return null;
    return data;
  } catch {
    return null;
  }
}

export async function getBounty({ chain, id }, block, signal) {
  const bounty = decodeBounty(await readCall(chain, encodeUints(method.bounties, id), block, signal));
  if (bounty.id !== id || bounty.issuer === ZERO_ADDRESS) throw new Error('Bounty was not found in poidh v3.');
  return bounty;
}

export const chainBlock = (chain, signal) => pools[chain.key].read('eth_blockNumber', [], signal);
export const getClaim = async (chain, id, block, signal) => {
  const claim = decodeClaim(await readCall(chain, encodeUints(method.claims, id), block, signal));
  if (claim.id !== id || claim.issuer === ZERO_ADDRESS) throw new Error('Claim was not found in poidh v3.');
  return claim;
};

function emptyRevert(error) {
  return error instanceof RpcError && (error.data === undefined || error.data === null || error.data === '0x') &&
    /^execution reverted[.:]?\s*$/i.test(error.message.trim());
}

async function indexedClaim(chain, id, index, block, signal) {
  try {
    return abiReader(await readCall(chain, encodeUints(method.bountyClaims, id, index), block, signal)).uint();
  } catch (error) {
    const errors = error.errors ?? [];
    if (errors.some(item => item instanceof RpcError && String(item.data).toLowerCase() === arrayPanic) ||
        errors.filter(emptyRevert).length >= 2) return null;
    throw new Error(`Could not verify the claim at index ${index}. ${error.message}`, { cause: error });
  }
}

export async function listClaims({ chain, id }, block, signal, onClaim = () => {}) {
  const claims = [];
  for (let index = 0n; ; index++) {
    const claimId = await indexedClaim(chain, id, index, block, signal);
    if (claimId === null) return claims;
    const claim = await getClaim(chain, claimId, block, signal);
    if (claim.bountyId !== id) throw new Error(`Claim #${claimId} belongs to a different bounty.`);
    claims.push(claim);
    onClaim(claim);
  }
}

export async function latestBounties(chain, signal, count = 6) {
  const block = await chainBlock(chain, signal);
  const total = abiReader(await readCall(chain, method.bountyCounter, block, signal)).uint();
  const length = Number(total < BigInt(count) ? total : BigInt(count));
  return Promise.all(Array.from({ length }, async (_, index) => {
    const id = total - 1n - BigInt(index);
    return { ...await getBounty({ chain, id }, block, signal), frontendId: id + chain.offset };
  }));
}

export function humanWinner(bounty, claims) {
  if ([ZERO_ADDRESS, bounty.issuer].includes(bounty.claimer)) return null;
  const claim = claims.find(item => item.id === bounty.claimId && item.accepted && item.issuer === bounty.claimer);
  if (!claim) throw new Error('The recorded winner could not be verified against the on-chain claim list.');
  return claim;
}

export async function getTokenURI(chain, id, block, signal) {
  return abiReader(await readCall(chain, encodeUints(method.tokenURI, id), block, signal, chain.nft)).string(0);
}

export function mediaUrls(uri) {
  if (typeof uri !== 'string' || !uri.trim()) return [];
  const ipfs = /^ipfs:\/\/(?:ipfs\/)?([a-z\d]+(?:\/[^\s]*)?)$/i.exec(uri.trim());
  if (ipfs) return gateways.map(gateway => gateway + ipfs[1]);
  if (/^data:(?:image|video)\/[a-z\d.+-]+[;,]/i.test(uri)) return [uri];
  try {
    const url = new URL(uri);
    if (url.protocol !== 'https:' || url.username || url.password) return [];
    const path = /^\/ipfs\/[a-z\d]+(?:\/|$)/i.test(url.pathname) ? url.pathname.slice(6) : '';
    if (path) return [...new Set([...gateways.map(gateway => gateway + path + url.search), url.href])];
    return [url.href];
  } catch {
    return [];
  }
}

function mediaType(value) {
  return /^data:video\//i.test(value) || /\.(?:mp4|mov|webm|ogg)(?:[?#]|$)/i.test(value) ? 'video' : 'image';
}

function metadataProof(metadata, base) {
  const image = metadata?.image ?? metadata?.image_url ?? metadata?.animation_url;
  let urls = mediaUrls(image);
  if (!urls.length && base && typeof image === 'string') {
    try { urls = mediaUrls(new URL(image, base).href); } catch { /* Invalid metadata URL. */ }
  }
  return { metadata, urls, type: mediaType(urls[0] ?? '') };
}

export async function resolveProof(uri, signal) {
  if (/^data:application\/json[;,]/i.test(uri)) {
    return metadataProof(window.NonceAbi.decodeDataJson(uri));
  }
  const urls = mediaUrls(uri);
  if (!urls.length) return { urls, type: 'image' };
  if (urls[0].startsWith('data:') || /\.(?:avif|gif|jpe?g|png|svg|webp|mp4|mov|webm|ogg)(?:[?#]|$)/i.test(urls[0])) {
    return { urls, type: mediaType(urls[0]) };
  }
  try {
    return await Promise.any(urls.map(async url => {
      const response = await fetch(url, {
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6_000)]) : AbortSignal.timeout(6_000),
        credentials: 'omit', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('Proof gateway unavailable.');
      const type = response.headers.get('content-type') ?? '';
      if (/^(image|video)\//.test(type)) {
        await response.body?.cancel();
        return { urls, type: type.startsWith('video') ? 'video' : 'image' };
      }
      const proof = metadataProof(await response.json(), url);
      if (!proof.urls.length) throw new Error('Proof metadata has no supported media URL.');
      return proof;
    }));
  } catch {
    signal?.throwIfAborted();
    return { urls, type: mediaType(urls[0]) };
  }
}

export function formatEth(wei) {
  const digits = wei.toString().padStart(19, '0');
  const fraction = digits.slice(-18).replace(/0+$/, '');
  return digits.slice(0, -18) + (fraction ? '.' + fraction : '');
}

export function createTransaction({ chain, type, title, description, amount }) {
  if (!title.trim() || !description.trim() || !['open', 'solo'].includes(type)) {
    throw new Error('Fill in the bounty title, specification, and type.');
  }
  const functionName = type === 'open' ? 'createOpenBounty' : 'createSoloBounty';
  const match = /^(\d{1,78})(?:\.(\d{1,18}))?$/.exec(amount.trim());
  if (!match) throw new Error('Enter an ETH amount with up to 18 decimal places.');
  const wei = BigInt(match[1] + (match[2] ?? '').padEnd(18, '0'));
  uintWord(wei);
  if (!wei) throw new Error('Enter a positive funding amount.');
  return {
    chain, wei, functionName,
    request: { to: chain.core, data: encodeStrings(method[functionName], title.trim(), description.trim()), value: quantity(wei) },
  };
}

export async function sendBounty(wallet, tx) {
  if (!wallet?.request) throw new Error('No injected wallet detected. Open this page in a browser with an Ethereum wallet.');
  const minimum = abiReader(await readCall(tx.chain, method.MIN_BOUNTY_AMOUNT, 'latest')).uint();
  if (tx.wei < minimum) throw new Error(`The on-chain minimum is ${formatEth(minimum)} ETH.`);
  const [from] = await wallet.request({ method: 'eth_requestAccounts' });
  if (!from) throw new Error('The wallet returned no account.');
  const chainId = quantity(tx.chain.id);
  if (BigInt(await wallet.request({ method: 'eth_chainId' })) !== BigInt(chainId)) {
    try {
      await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    } catch (error) {
      if (error.code !== 4902) throw error;
      await wallet.request({ method: 'wallet_addEthereumChain', params: [{
        chainId, chainName: tx.chain.name, rpcUrls: tx.chain.rpcs,
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        blockExplorerUrls: [tx.chain.explorer],
      }] });
      if (BigInt(await wallet.request({ method: 'eth_chainId' })) !== BigInt(chainId)) {
        await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
      }
    }
  }
  const [active] = await wallet.request({ method: 'eth_accounts' });
  if (active?.toLowerCase() !== from.toLowerCase() ||
      BigInt(await wallet.request({ method: 'eth_chainId' })) !== BigInt(chainId)) {
    throw new Error('The wallet account or chain changed. Review the transaction and try again.');
  }
  const request = { from, ...tx.request };
  const gas = await wallet.request({ method: 'eth_estimateGas', params: [request] });
  const [signer] = await wallet.request({ method: 'eth_accounts' });
  if (signer?.toLowerCase() !== from.toLowerCase() ||
      BigInt(await wallet.request({ method: 'eth_chainId' })) !== BigInt(chainId)) {
    throw new Error('The wallet account or chain changed before sending. Review and try again.');
  }
  return wallet.request({ method: 'eth_sendTransaction', params: [{ ...request, gas }] });
}

export async function bountyReceipt(chain, hash, signal) {
  const receipt = await pools[chain.key].read('eth_getTransactionReceipt', [hash], signal);
  if (!receipt) return null;
  const log = receipt.logs.find(entry => entry.address.toLowerCase() === chain.core.toLowerCase() && entry.topics[0] === createdTopic);
  return { success: receipt.status === '0x1', frontendId: log ? BigInt(log.topics[1]) + chain.offset : null };
}
