import { CHAINS, ZERO_ADDRESS } from './config.js';
import { createModelClient, inspectPrompt, proofFor, tribunalSeed, validateSeed, verdictScore } from './model.js';
import {
  bountyEnrichment, bountyReceipt, bountyUrl, chainBlock, createTransaction, formatEth, getBounty, getClaim,
  getTokenURI, humanWinner, latestBounties, listClaims, parseBounty, parseId, resolveProof, sendBounty,
} from './poidh.js';
import { customRpc } from './rpc.js';

const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const field = (form, name) => form.elements.namedItem(name);
const text = (id, value) => { $(id).textContent = value; };
const shortAddress = address => address.slice(0, 8) + '…' + address.slice(-4);

function element(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function button(value, action, style = 'secondary') {
  const node = element('button', value, style);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function link(value, href) {
  const node = element('a', value);
  node.href = href;
  return node;
}

function notice(id, message = '', error = false) {
  const node = $(id);
  node.textContent = message;
  node.dataset.error = String(error);
  node.hidden = !message;
}

function busy(form, active) {
  form.querySelector('button[type="submit"]').disabled = active;
  form.setAttribute('aria-busy', String(active));
}

function drawModel() {
  const canvas = $('#model-art');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.strokeStyle = '#87915a22';
  ctx.lineWidth = 1;
  for (let x = 6; x < width; x += 12) {
    for (let y = 8; y < height; y += 12) {
      ctx.fillStyle = '#a5b67438';
      ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.beginPath();
  ctx.moveTo(26, height / 2 + .5);
  ctx.lineTo(width - 26, height / 2 + .5);
  ctx.moveTo(width / 2 + .5, 26);
  ctx.lineTo(width / 2 + .5, height - 26);
  ctx.stroke();
  // Draw four overlapping pixel rings, one for each model layer.
  for (let x = 70; x < width - 64; x += 5) {
    for (let y = 36; y < height - 30; y += 5) {
      const dx = x - width / 2;
      const dy = y - height / 2;
      const angle = Math.atan2(dy, dx);
      const r = Math.hypot(dx * .73, dy);
      const warp = 11 * Math.cos(angle * 3 + r / 22);
      const ring = Math.min(...[31, 49, 68, 86].map(radius => Math.abs(r + warp - radius)));
      const grain = (x * 37 + y * 71 + x * y) % 23;
      if (ring < 6.5 + grain / 8 && grain < 19) {
        const alpha = (1 - ring / 12) * (.55 + grain / 45);
        ctx.fillStyle = `rgba(221, 246, 101, ${alpha})`;
        ctx.fillRect(x, y, grain % 4 === 0 ? 4 : 3, grain % 4 === 0 ? 4 : 3);
      } else if (r < 103 && grain === 21) {
        ctx.fillStyle = '#ffac8380';
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
}

const inspector = $('#inspector-input');
function renderInspector(value = inspector.value) {
  inspector.value = value;
  const result = inspectPrompt(value);
  text('#token-count', `${result.tokens.length} / 12 TOKENS`);
  text('#byte-count', `${result.bytes} / 160 BYTES`);
  text('#sanitized', result.sanitized || '—');
  text('#wire-prompt', result.prompt || '—');
  text('#token-limit', result.sourceLimit
    ? `Trimmed at the ${{ bytes: '160-byte', word: '24-character pre-token', tokens: '12-token' }[result.sourceLimit]} limit. Input used ${result.sourceBytes} bytes.`
    : 'Each pre-token allows up to 24 characters, including a leading space.');
  $('#token-pills').replaceChildren(...result.tokens.map(token => {
    const pill = element('span', token.text.replaceAll(' ', '▁'), 'pill');
    pill.append(element('small', String(token.id)));
    pill.title = `Token ${token.id} · ${JSON.stringify(token.text)}`;
    return pill;
  }));
}
inspector.addEventListener('input', () => renderInspector());

let rpcOverride = '';
try { rpcOverride = customRpc(sessionStorage.getItem('bureau-rpc') ?? ''); } catch { /* Storage is optional. */ }
const rpcForm = $('#rpc-form');
field(rpcForm, 'url').value = rpcOverride;
let model = createModelClient(rpcOverride);
let cardTask;

function setNetwork(value, state) {
  $('#model-status').dataset.state = state;
  text('#model-status span', value);
}

async function refreshCard() {
  cardTask?.abort();
  cardTask = new AbortController();
  const { signal } = cardTask;
  setNetwork('Connecting to Ethereum L1…', 'pending');
  text('#stat-latency', '—');
  text('#card-data', 'Waiting for card()…');
  try {
    const { card, latency, host } = await model.card(signal);
    if (signal.aborted) return;
    const config = { ...card, ...card.architecture, ...card.config, ...card.shape };
    const metrics = [
      ['#stat-params', config.parameters ?? config.params ?? config.parameterCount ?? config.n_params ?? config.nParams ?? config.param_count, '200,000'],
      ['#stat-layers', config.layers ?? config.n_layers ?? config.nLayers ?? config.n_layer, '4'],
      ['#stat-width', config.width ?? config.dim ?? config.d_model ?? config.d ?? config.n_embd, '64'],
      ['#stat-vocab', config.vocab_size ?? config.vocabSize ?? config.vocab ?? config.V, '512'],
      ['#stat-weights', config.quantization ?? config.quant ?? config.weight_format ?? config.weightFormat, 'INT4'],
    ];
    for (const [id, value, fallback] of metrics) {
      const display = typeof value === 'number' ? value.toLocaleString('en-US') : value;
      text(id, typeof display === 'string' && display.length <= 16 ? display : fallback);
    }
    text('#stat-latency', `${latency} ms`);
    text('#card-data', JSON.stringify(card, null, 2));
    setNetwork('Ethereum L1 · Live', 'live');
    $('#model-status').title = host;
  } catch (error) {
    if (signal.aborted) return;
    setNetwork('Ethereum L1 · Offline', 'error');
    $('#model-status').removeAttribute('title');
    text('#card-data', error.message);
  }
}

rpcForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    rpcOverride = customRpc(field(rpcForm, 'url').value);
    try { sessionStorage.setItem('bureau-rpc', rpcOverride); } catch { /* Storage is optional. */ }
    model = createModelClient(rpcOverride);
    notice('#rpc-status');
    $('#rpc-dialog').close();
    refreshCard();
  } catch (error) {
    notice('#rpc-status', error.message, true);
  }
});

all('[data-dialog]').forEach(node => {
  node.addEventListener('click', () => document.getElementById(node.dataset.dialog).showModal());
});
const nonceForm = $('#nonce-form');
async function showNonce(action) {
  for (const node of nonceForm.querySelectorAll('button')) node.disabled = true;
  notice('#nonce-result', 'Reading NONCE on Ethereum L1…');
  try {
    notice('#nonce-result', await action());
  } catch (error) {
    notice('#nonce-result', error.message, true);
  } finally {
    for (const node of nonceForm.querySelectorAll('button')) node.disabled = false;
  }
}
$('#mint-count').addEventListener('click', () => showNonce(async () => `Total minted: ${await model.totalMinted()}`));
nonceForm.addEventListener('submit', event => {
  event.preventDefault();
  showNonce(async () => JSON.stringify(await model.exchange(parseId(field(nonceForm, 'id').value)), null, 2));
});

const tabs = all('[role="tab"]');
function selectTab(tab, focus = false) {
  for (const candidate of tabs) {
    const selected = candidate === tab;
    candidate.tabIndex = selected ? 0 : -1;
    candidate.setAttribute('aria-selected', String(selected));
    document.getElementById(candidate.getAttribute('aria-controls')).hidden = !selected;
  }
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[(next + tabs.length) % tabs.length], true);
  });
});
all('.chain-select').forEach(select => {
  for (const chain of Object.values(CHAINS)) select.add(new Option(chain.name, chain.key));
});

function copyCode(label, value) {
  const feedback = element('span', '', 'hint');
  feedback.setAttribute('role', 'status');
  const code = element('pre', value);
  const row = element('div', '', 'actions');
  row.append(button(label, async () => {
    try {
      await navigator.clipboard.writeText(value);
      feedback.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      feedback.textContent = 'Selected. Copy using your browser.';
    }
  }), feedback);
  const group = element('div');
  group.append(row, code);
  return group;
}

function showAnswer(answer, target) {
  const { cast, json } = proofFor(answer);
  const drawer = element('details', '', 'data-drawer');
  drawer.append(element('summary', 'View Ethereum L1 call proof'),
    element('pre', `${answer.method}() · block ${BigInt(answer.block)} (${answer.block})\nSeed ${answer.seed}\nRead ${JSON.stringify(answer.read)}`),
    copyCode('Copy cast call', cast), copyCode('Copy JSON-RPC', json));
  target.append(element('blockquote', answer.reply, 'quote'), drawer);
  if (!answer.reply) target.insertBefore(element('div', 'ChatEVM returned an empty reply.', 'hint muted'), drawer);
}

const tribunalForm = $('#tribunal-form');
const caseFile = $('#case-file');
let tribunalTask;

function setBounty(frontendId) {
  field(tribunalForm, 'chain').value = 'base';
  field(tribunalForm, 'bounty').value = frontendId;
  updatePresets();
}

function updatePresets() {
  const value = field(tribunalForm, 'bounty').value.trim();
  const isBase = field(tribunalForm, 'chain').value === 'base';
  all('[data-bounty]').forEach(node => node.setAttribute('aria-pressed', String(isBase && node.dataset.bounty === value)));
}

function showComparison(parent, human, winner, cancelled) {
  const grid = element('div', '', 'comparison');
  const column = (label, claim, empty) => {
    const box = element('div');
    box.append(element('span', label, 'eyebrow'), element('strong', claim ? `#${claim.id} · ${claim.name || 'Untitled claim'}` : empty));
    return box;
  };
  grid.append(column('HUMAN ON-CHAIN WINNER', human, cancelled ? 'Bounty cancelled' : 'No accepted winner'),
    column('CHATEVM WINNER', winner, 'Pending verdict'));
  parent.replaceChildren(grid);
  if (winner && human) {
    const coup = winner.id !== human.id;
    const stamp = element('span', coup ? '200K-PARAM COUP' : 'ALIGNED', 'stamp');
    stamp.dataset.coup = String(coup);
    parent.prepend(stamp);
  }
}

async function runTribunal() {
  tribunalTask?.abort();
  tribunalTask = new AbortController();
  const { signal } = tribunalTask;
  const client = model;
  caseFile.replaceChildren();
  busy(tribunalForm, true);
  $('#tribunal-cancel').hidden = false;
  notice('#tribunal-status', 'Reading poidh v3…');
  try {
    const ref = parseBounty(field(tribunalForm, 'bounty').value, field(tribunalForm, 'chain').value);
    const enrichment = bountyEnrichment(ref, signal);
    const block = await chainBlock(ref.chain, signal);
    const bounty = await getBounty(ref, block, signal);
    signal.throwIfAborted();
    const meta = element('div', '', 'case-meta');
    const path = link(`${ref.chain.name} #${ref.frontendId} ↗`, bountyUrl(ref.chain, ref.frontendId));
    meta.append(path, element('span', `v3 ID ${ref.id} · ${formatEth(bounty.amount)} ETH · block ${BigInt(block)}`));
    const comparison = element('div');
    const claimList = element('div', '', 'claim-list');
    caseFile.append(element('h3', bounty.name || 'Untitled bounty'), meta, element('p', bounty.description), comparison, claimList);
    const rows = new Map();
    enrichment.then(data => {
      if (!data || signal.aborted) return;
      const comments = Array.isArray(data.comments) ? data.comments.length : 0;
      if (Number.isFinite(data.priceUsd) || comments > 0) {
        const usd = Number.isFinite(data.priceUsd) ? ` · $${data.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : '';
        meta.append(element('span', `poidh enrichment${usd} · ${comments} public comments`));
      }
    });
    const claims = await listClaims(ref, block, signal, claim => {
      if (signal.aborted) return;
      const row = element('article', '', 'claim');
      const claimMeta = element('p', `Claim #${claim.id} · ${shortAddress(claim.issuer)}${claim.accepted ? ' · accepted' : ''}`, 'hint muted');
      const actions = element('div', '', 'actions');
      actions.append(button('Open proof in Art Critic', () => openCritic(ref.chain, claim.id), 'chip'));
      const verdict = element('div');
      row.append(claimMeta, element('h3', claim.name || 'Untitled claim'), element('p', claim.description), actions, verdict);
      rows.set(claim.id, verdict);
      claimList.append(row);
      notice('#tribunal-status', `Reading the claim index · ${rows.size} found…`);
    });
    signal.throwIfAborted();
    const human = humanWinner(bounty, claims);
    const cancelled = bounty.claimer === bounty.issuer && bounty.claimer !== ZERO_ADDRESS;
    if (!claims.length) {
      notice('#tribunal-status', 'No claims at this on-chain block.');
      return;
    }
    showComparison(comparison, human, null, cancelled);
    const l1Block = await client.block(signal);
    const seed = tribunalSeed(ref.chain.id, ref.id);
    const scored = [];
    let failures = 0;
    for (const claim of claims) {
      signal.throwIfAborted();
      const source = [claim.name, claim.description].filter(Boolean).join('. ');
      const raw = inspectPrompt(source).prompt ? source : `claim ${claim.id}`;
      if (!$('#tribunal').hidden) renderInspector(raw);
      notice('#tribunal-status', `Getting L1 verdict ${scored.length + failures + 1} of ${claims.length}…`);
      const target = rows.get(claim.id);
      try {
        const answer = await client.infer(raw, { seed, block: l1Block, signal });
        signal.throwIfAborted();
        const score = verdictScore(answer.reply);
        scored.push({ ...claim, score });
        target.append(element('p', `L1 verdict · score ${String(score).padStart(4, '0')} / 9999`, 'hint'));
        showAnswer(answer, target);
      } catch (error) {
        signal.throwIfAborted();
        failures++;
        target.append(element('p', error.message, 'hint'));
      }
    }
    if (failures) {
      notice('#tribunal-status', `${failures} of ${claims.length} verdicts failed. Run the tribunal again to complete the comparison.`, true);
    } else {
      scored.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
      showComparison(comparison, human, scored[0], cancelled);
      notice('#tribunal-status', `${claims.length} L1 verdict${claims.length === 1 ? '' : 's'} · block ${BigInt(l1Block)}`);
      comparison.append(element('p', 'The Bureau ranks replies by Keccak-256 of the returned text modulo 10,000. The lowest claim ID breaks ties.', 'hint muted'));
    }
  } catch (error) {
    if (!signal.aborted) notice('#tribunal-status', error.message, true);
  } finally {
    if (tribunalTask.signal === signal) {
      busy(tribunalForm, false);
      $('#tribunal-cancel').hidden = true;
    }
  }
}

tribunalForm.addEventListener('input', updatePresets);
tribunalForm.addEventListener('submit', event => { event.preventDefault(); runTribunal(); });
all('[data-bounty]').forEach(node => node.addEventListener('click', () => { setBounty(node.dataset.bounty); runTribunal(); }));
$('#tribunal-cancel').addEventListener('click', () => {
  tribunalTask?.abort();
  notice('#tribunal-status', 'Tribunal cancelled.');
});

$('#scan').addEventListener('click', async event => {
  const control = event.currentTarget;
  const results = $('#scan-results');
  control.disabled = true;
  results.hidden = true;
  notice('#scan-status', 'Reading Base bountyCounter()…');
  try {
    const bounties = await latestBounties(CHAINS.base);
    results.replaceChildren(...bounties.map(bounty => button(`#${bounty.frontendId} · ${bounty.name || 'Untitled bounty'}`, () => {
      setBounty(String(bounty.frontendId));
      runTribunal();
    })));
    results.hidden = !bounties.length;
    notice('#scan-status', bounties.length ? 'Latest on-chain Base bounties' : 'No v3 bounties on Base.');
  } catch (error) {
    notice('#scan-status', error.message, true);
  } finally {
    control.disabled = false;
  }
});

const forgeForm = $('#forge-form');
const deployForm = $('#deploy-form');
const forgePrompt = field(forgeForm, 'prompt');
const forgeOutput = $('#forge-output');
let preview;
let walletBusy = false;
let receiptTask;

function updateForgePrompt() {
  renderInspector(forgePrompt.value);
  all('[data-prompt]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.prompt === forgePrompt.value)));
}
forgePrompt.addEventListener('input', updateForgePrompt);
all('[data-prompt]').forEach(node => node.addEventListener('click', () => { forgePrompt.value = node.dataset.prompt; updateForgePrompt(); }));

function updateTransaction() {
  try {
    preview = createTransaction({
      chain: CHAINS[field(deployForm, 'chain').value], type: field(deployForm, 'type').value,
      title: field(deployForm, 'title').value, description: field(deployForm, 'description').value,
      amount: field(deployForm, 'amount').value,
    });
    text('#tx-preview', `${preview.functionName}(string,string)\nChain ${preview.chain.name} (${preview.chain.id})\nTo ${preview.request.to}\nValue ${formatEth(preview.wei)} ETH (${preview.request.value})\nCalldata ${preview.request.data}`);
  } catch (error) {
    preview = null;
    text('#tx-preview', error.message);
  }
  $('#send').disabled = walletBusy || !preview;
}
deployForm.addEventListener('input', updateTransaction);

async function draftBounty() {
  busy(forgeForm, true);
  notice('#forge-status', 'Calling ChatEVM on Ethereum L1…');
  try {
    const raw = forgePrompt.value;
    const seed = validateSeed(field(forgeForm, 'seed').value.trim());
    renderInspector(raw);
    const answer = await model.infer(raw, { seed });
    forgeOutput.replaceChildren(element('h3', 'Raw L1 output'));
    showAnswer(answer, forgeOutput);
    forgeOutput.append(button('Use this replay seed', () => { field(forgeForm, 'seed').value = answer.seed; }, 'chip'));
    const theme = answer.reply.trim() || answer.read || answer.prompt;
    const title = Array.from(theme.replace(/\s+/g, ' ')).slice(0, 72).join('');
    field(deployForm, 'title').value = title.charAt(0).toUpperCase() + title.slice(1);
    field(deployForm, 'description').value = `Stage an original photo inspired by this ChatEVM line:\n\n“${theme}”\n\nInclude a handwritten sign with the bounty number in the frame. Describe how your photo interprets the line when you submit it. Pics or it didn't happen.`;
    deployForm.hidden = false;
    updateTransaction();
    notice('#forge-status', `Draft generated at L1 block ${BigInt(answer.block)}.`);
  } catch (error) {
    notice('#forge-status', error.message, true);
  } finally {
    busy(forgeForm, false);
  }
}
forgeForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!walletBusy && !forgeForm.querySelector('[type="submit"]').disabled) draftBounty();
});

async function trackBounty(chain, hash, signal) {
  const txLink = link(shortAddress(hash) + ' ↗', `${chain.explorer}/tx/${hash}`);
  const status = $('#wallet-status');
  const show = (message, error = false) => {
    if (signal.aborted) return;
    notice('#wallet-status', message + ' ', error);
    status.append(txLink);
  };
  show('Transaction submitted.');
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const receipt = await bountyReceipt(chain, hash, signal);
      if (receipt) {
        show(receipt.success ? 'Bounty transaction confirmed.' : 'The transaction reverted.', !receipt.success);
        if (receipt.success && receipt.frontendId !== null && !signal.aborted) {
          status.append(' · ', link(`View bounty #${receipt.frontendId} ↗`, bountyUrl(chain, receipt.frontendId)));
        }
        return;
      }
    } catch {
      if (signal.aborted) return;
    }
    await new Promise(resolve => setTimeout(resolve, 2_500));
    if (signal.aborted) return;
  }
  show('Transaction submitted. Check the explorer for confirmation.');
}

deployForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!preview || walletBusy || forgeForm.querySelector('[type="submit"]').disabled) return;
  const tx = preview;
  receiptTask?.abort();
  walletBusy = true;
  busy(forgeForm, true);
  const controls = [...deployForm.querySelectorAll('input, select, textarea')];
  controls.forEach(node => { node.disabled = true; });
  updateTransaction();
  notice('#wallet-status', 'Checking the on-chain minimum and opening your wallet…');
  let hash;
  try {
    hash = await sendBounty(window.ethereum, tx);
  } catch (error) {
    notice('#wallet-status', error.message, true);
  } finally {
    walletBusy = false;
    busy(forgeForm, false);
    controls.forEach(node => { node.disabled = false; });
    updateTransaction();
  }
  if (hash) {
    receiptTask = new AbortController();
    trackBounty(tx.chain, hash, receiptTask.signal);
  }
});

const nftForm = $('#nft-form');
const criticForm = $('#critic-form');
let nftTask;
let criticTask;

function showMedia(proof, name, target) {
  const frame = element('figure', '', 'media');
  target.append(frame);
  const content = element(proof.type === 'video' ? 'video' : 'img');
  if (content.tagName === 'VIDEO') {
    content.controls = true;
    content.preload = 'metadata';
    content.setAttribute('aria-label', name);
  } else {
    content.alt = name;
    content.referrerPolicy = 'no-referrer';
  }
  let index = 0;
  const loadNext = () => {
    if (index < proof.urls.length) {
      content.src = proof.urls[index++];
    } else {
      frame.replaceChildren(element('p', 'The token URI did not resolve to displayable image or video media.', 'muted hint'));
    }
  };
  content.addEventListener('error', loadNext);
  frame.append(content);
  loadNext();
}

async function loadNft(featured = false) {
  nftTask?.abort();
  criticTask?.abort();
  nftTask = new AbortController();
  const { signal } = nftTask;
  const target = $('#nft-output');
  busy(nftForm, true);
  busy(criticForm, false);
  $('#featured-nft').disabled = true;
  criticForm.hidden = true;
  target.replaceChildren();
  $('#critic-output').replaceChildren();
  notice('#critic-status');
  notice('#nft-status', 'Reading poidh v3 NFT contract…');
  try {
    const chain = featured ? CHAINS.base : CHAINS[field(nftForm, 'chain').value];
    let id = featured ? null : parseId(field(nftForm, 'token').value);
    const block = await chainBlock(chain, signal);
    if (featured) {
      const ref = parseBounty('1601', 'base');
      const bounty = await getBounty(ref, block, signal);
      const claim = bounty.claimId ? await getClaim(chain, bounty.claimId, block, signal) : (await listClaims(ref, block, signal))[0];
      if (!claim) throw new Error('Base #1601 has no on-chain claim proof yet.');
      id = claim.id;
      field(nftForm, 'chain').value = chain.key;
      field(nftForm, 'token').value = String(id);
    }
    const [claim, uri] = await Promise.all([
      getClaim(chain, id, block, signal), getTokenURI(chain, id, block, signal),
    ]);
    signal.throwIfAborted();
    const claimName = claim.name || `Proof #${id}`;
    const tokenMeta = element('div', '', 'case-meta');
    tokenMeta.append(element('span', `${chain.name} NFT #${id} · block ${BigInt(block)}`),
      link(`View bounty #${claim.bountyId + chain.offset} ↗`, bountyUrl(chain, claim.bountyId + chain.offset)));
    const uriDrawer = element('details', '', 'data-drawer');
    uriDrawer.append(element('summary', 'On-chain token URI'), element('pre', uri));
    target.append(element('h3', claimName), tokenMeta, element('p', claim.description), uriDrawer);
    notice('#nft-status', 'Resolving the proof media…');
    try {
      const proof = await resolveProof(uri, signal);
      signal.throwIfAborted();
      showMedia(proof, claimName, target);
      notice('#nft-status', `Loaded ${chain.name} tokenURI(${id}).`);
    } catch (error) {
      signal.throwIfAborted();
      notice('#nft-status', `NFT loaded. Media metadata could not be decoded. ${error.message}`, true);
    }
    const prompt = `art: ${claim.name || claim.description || claimName}`;
    field(criticForm, 'prompt').value = inspectPrompt(prompt).prompt;
    field(criticForm, 'seed').value = '';
    criticForm.hidden = false;
    renderInspector(prompt);
  } catch (error) {
    if (!signal.aborted) notice('#nft-status', error.message, true);
  } finally {
    if (nftTask.signal === signal) {
      busy(nftForm, false);
      $('#featured-nft').disabled = false;
    }
  }
}

function openCritic(chain, id) {
  field(nftForm, 'chain').value = chain.key;
  field(nftForm, 'token').value = String(id);
  selectTab($('#tab-critic'), true);
  loadNft();
}
nftForm.addEventListener('submit', event => { event.preventDefault(); loadNft(); });
$('#featured-nft').addEventListener('click', () => loadNft(true));
field(criticForm, 'prompt').addEventListener('input', event => renderInspector(event.target.value));
criticForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (criticForm.hidden) return;
  criticTask?.abort();
  criticTask = new AbortController();
  const { signal } = criticTask;
  const target = $('#critic-output');
  busy(criticForm, true);
  target.replaceChildren();
  notice('#critic-status', 'Calling ChatEVM on Ethereum L1…');
  try {
    const prompt = field(criticForm, 'prompt').value;
    const seed = validateSeed(field(criticForm, 'seed').value.trim());
    renderInspector(prompt);
    const answer = await model.infer(prompt, { seed, signal });
    signal.throwIfAborted();
    target.append(element('h3', 'Raw L1 critique'));
    showAnswer(answer, target);
    notice('#critic-status', `Critique returned at L1 block ${BigInt(answer.block)}.`);
  } catch (error) {
    if (!signal.aborted) notice('#critic-status', error.message, true);
  } finally {
    if (criticTask.signal === signal) busy(criticForm, false);
  }
});

drawModel();
renderInspector();
refreshCard();
