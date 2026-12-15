// Minimal ABI helpers for the ChatEVM site: just the few calls it needs, no libraries. CC0-1.0.
// Selectors are verified against keccak256 in site/test/test_abi.js.
(function () {
  const SEL = {
    mint: '0x7ba0e2e7', ownerMint: '0x033b3458', available: '0x48a0d754', canMint: '0xbeb9716d', totalMinted: '0xa2309ff8', ownerMinted: '0x0bf7a627', publicMinted: '0xa4f4f8af',
    OPENING: '0x51c276c4', OWNER_TOTAL: '0xc54081f6', PUBLIC_SUPPLY: '0x8342083a', SUPPLY: '0xc50497ae', owner: '0x8da5cb5b', mintedBy: '0x3cef28d2', exchange: '0x53556559', fromOf: '0xb49ceef3', banned: '0xc86352f3', setBanned: '0x15c700d8', lockBans: '0x4ef8d866',
    tokenURI: '0xc87b56dd', ownerOf: '0x6352211e',
    // asked of the token and of the minters to find the one that mints now (token.minter()), to check it, and to follow a replaced minter to the one before it (legacy())
    minter: '0x07546172', token: '0xfc0c546a', legacy: '0xa7f3f0d2', bansLocked: '0x417af70b',
    // the token's own owner-only wiring, used by the swap command: which minter and which hooks it has, and the two calls that replace them
    paramHooks: '0x3c59f1bb', setParamHooks: '0xaa0de18d', setMinter: '0xfca3b5aa',
    // IChatModel (contracts/model/IChatModel.sol): the open interface of the model itself
    chat: '0x5277e753', replay: '0xdc39e370', card: '0x9ec8f8aa', supportsInterface: '0x01ffc9a7',
  };
  const CHAT_ID = '0x1086fc89', ERC165_ID = '0x01ffc9a7';   // interface ids: IChatModel = chat ^ replay ^ card; ERC-165
  const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';   // Transfer(address indexed from, address indexed to, uint256 indexed id): the token's own mint event, the same whichever minter ran
  const MINTED_TOPIC = '0xeeb9cd1169a94e11b40eeb796087da7a67de6b2303b0d685d17830039051dde6'; // Minted(uint256 indexed id, address indexed to, bool reserved)
  const hex = (n) => BigInt(n).toString(16).padStart(64, '0');
  const addr = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const bytesToHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const hexToBytes = (h) => Uint8Array.from((h.replace(/^0x/, '').match(/../g) || []).map((x) => parseInt(x, 16)));

  // calldata for mint(bytes message): the message is the raw UTF-8 of the text box
  function encodeMint(text) {
    const b = new TextEncoder().encode(text), pad = (32 - (b.length % 32)) % 32;
    return SEL.mint + hex(32) + hex(b.length) + bytesToHex(b) + '00'.repeat(pad);
  }
  // calldata for ownerMint(address to, bytes message): the artist's own mint, to any address
  function encodeOwnerMint(to, text) {
    const b = new TextEncoder().encode(text), pad = (32 - (b.length % 32)) % 32;
    return SEL.ownerMint + addr(to) + hex(64) + hex(b.length) + bytesToHex(b) + '00'.repeat(pad);
  }
  // calldata for setBanned(uint256[] ids, bool on): the owner withholds (on) or shows again (off) tokens
  // calldata for token.setMinter(address) and token.setParamHooks(configure, augment, transfer)
  const encSetMinter = (m) => SEL.setMinter + addr(m);
  const encSetParamHooks = (c, a, t) => SEL.setParamHooks + addr(c) + addr(a) + addr(t);
  const encBan = (ids, on) => SEL.setBanned + hex(64) + hex(on ? 1 : 0) + hex(ids.length) + ids.map(hex).join('');
  const encUint = (sel, n) => sel + hex(n);
  const encAddr = (sel, a) => sel + addr(a);

  const word = (h, i) => h.slice(2 + i * 64, 2 + (i + 1) * 64);
  const uint = (h, i = 0) => BigInt('0x' + (word(h, i) || '0'));
  function decString(h, off) { // dynamic string whose length word sits at byte offset `off`
    const s = 2 + off * 2, len = Number(BigInt('0x' + h.slice(s, s + 64))), body = h.slice(s + 64, s + 64 + len * 2);
    return new TextDecoder().decode(hexToBytes(body));
  }
  // tokenURI(uint256) -> string
  const decTokenURI = (h) => decString(h, Number(uint(h, 0)));
  // exchange(uint256) -> (string read, string reply, bytes32 seed)
  function decExchange(h) {
    return { read: decString(h, Number(uint(h, 0))), reply: decString(h, Number(uint(h, 1))), seed: '0x' + word(h, 2) };
  }
  // ---------- IChatModel ----------
  const toBytes = (x) => (typeof x === 'string' ? new TextEncoder().encode(x) : Uint8Array.from(x));
  const padHex = (b) => bytesToHex(b) + '00'.repeat((32 - (b.length % 32)) % 32);
  // chat(bytes prompt)
  function encChat(prompt) { const b = toBytes(prompt); return SEL.chat + hex(32) + hex(b.length) + padHex(b); }
  // replay(bytes prompt, bytes32 seed)
  function encReplay(prompt, seed) {
    const b = toBytes(prompt), s = String(seed).replace(/^0x/, '').padStart(64, '0');
    return SEL.replay + hex(64) + s + hex(b.length) + padHex(b);
  }
  // supportsInterface(bytes4)
  const encSupports = (id) => SEL.supportsInterface + id.replace(/^0x/, '').padEnd(64, '0');
  // raw bytes whose length word sits at byte offset `off` of the return data -> Uint8Array
  function decBytes(h, off) { const s = 2 + off * 2, len = Number(BigInt('0x' + h.slice(s, s + 64))); return hexToBytes(h.slice(s + 64, s + 64 + len * 2)); }
  // chat / replay return one dynamic struct Answer { bytes read; bytes reply; bytes32 seed }: [0x20][struct]
  function decAnswer(h) {
    const base = Number(uint(h, 0)), at = (i) => Number(BigInt('0x' + h.slice(2 + (base + 32 * i) * 2, 2 + (base + 32 * i + 32) * 2)));
    const td = new TextDecoder('utf-8', { fatal: false });
    return { read: td.decode(decBytes(h, base + at(0))), reply: td.decode(decBytes(h, base + at(1))), seed: '0x' + h.slice(2 + (base + 64) * 2, 2 + (base + 96) * 2) };
  }
  // card() -> string (JSON); the caller parses it
  const decCard = (h) => decString(h, Number(uint(h, 0)));
  const decBool = (h) => uint(h, 0) === 1n;

  // tokenURI JSON (data: URI) -> { name, description, image, attributes, ... }
  function decodeDataJson(uri) {
    const m = /^data:application\/json(;base64)?,(.*)$/s.exec(uri);
    if (!m) throw new Error('unexpected tokenURI');
    const txt = m[1] ? new TextDecoder().decode(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))) : decodeURIComponent(m[2]);
    return JSON.parse(txt);
  }

  const api = { SEL, CHAT_ID, ERC165_ID, encChat, encReplay, encSupports, decAnswer, decCard, decBool, decBytes, MINTED_TOPIC, TRANSFER_TOPIC, encodeMint, encodeOwnerMint, encBan, encSetMinter, encSetParamHooks, encUint, encAddr, uint, decString, decTokenURI, decExchange, decodeDataJson, hexToBytes, bytesToHex };
  if (typeof module !== 'undefined') module.exports = api; else window.NonceAbi = api;
})();
