// ChatEVM site configuration: the one file to edit when the launch chain is chosen.
// Everything else on the site reads from here. CC0-1.0. Written by deploy/abx/write_config.js from the deployed stack.
window.NONCE_CONFIG = {
  // "testnet" shows a banner saying this is a rehearsal; "mainnet" is the launch.
  kind: 'mainnet',
  chain: {
    id: 1,
    name: 'Ethereum',
    currency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcs: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://rpc.mevblocker.io'],
    explorer: 'https://etherscan.io',
  },
  token: '0x84cfFF976D10ab1AEB73af9Bc41f0F6d0FE2264a',
  minter: '0x7fd726f759d6c58c2309cac1cdd2bca22a33b3e7',
  // The only two minters this page will mint through, whatever token.minter() says: the first (v11, which holds back 500) and the one that replaces it (NonceAbxMinterOpen, no reserve; verified on Etherscan). The page
  // reads token.minter() live and uses whichever of the two it names; if the token ever names another contract, minting is switched off here. The owner-only `swap` command switches the token from the first to the last.
  minters: ['0x7fd726f759d6c58c2309cac1cdd2bca22a33b3e7', '0x618659c11e334c5c178c3f6d2053daadbc7e1f34'],
  adapter: '0x0494135e6ff477b196db3e4eeb598c45638f0b56',
  oracle: '0xc5cb14579c360e560d68de0fd4a50f265813be07',
  renderer: '0xf027ff6a23bd229f9c3b452e0224f0990c65f3f6',
  // The model itself: the public front door (contracts/model/ChatEVM.sol, IChatModel). Anyone can call it; the chat page talks to it. Empty = no chat page.
  model: '0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0',
  // Other models the chat page offers to load as examples: [{ name, address }] (the template model, for instance).
  examples: [],
  // Nothing in the model, the front door or the minter looks at gas: a call or a mint with too little just runs out and reverts, and the answer to a (prompt, seed) is always the same.
  // So the front end is where a safe limit lives. Measured: the model costs about 10M gas (worst case about 14.3M); a whole mint at most about 14.6M (the artificial worst message, no end of reply, with an ENS name: 14,546,484). 16,777,216 (2^24, also Ethereum's per-transaction cap) clears all of it.
  typicalGas: 10000000,
  worstGas: 14600000,
  // Gas limit given to eth_call (hex) and to the mint transaction (hex). Wallets estimate this kind of transaction badly, so the page pins it.
  callGas: '0x1000000',
  mintGas: '0x1000000',
  // The model reads the first 12 tokens (about seven words); the page stops typing at this many bytes.
  maxBytes: 160,
  // Tokens per page in the gallery (newest first).
  pageSize: 12,
  // Public repository, once it exists (empty hides the link).
  repo: '',
  // Free text shown in the footer.
  steward: 'ryley-o.eth',
};
