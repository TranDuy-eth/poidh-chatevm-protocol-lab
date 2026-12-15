export const { model: MODEL, token: NONCE, callGas: MODEL_GAS } = window.NONCE_CONFIG;
export const L1_RPCS = window.NONCE_CONFIG.chain.rpcs;
export const ZERO_ADDRESS = '0x' + '0'.repeat(40);
const sharedCore = '0x5555Fa783936C260f77385b4E153B9725feF1719';
const sharedNft = '0x27e117cc9a8da363442e7bd0618939e3eeeacf6a';

export const CHAINS = {
  base: {
    key: 'base', name: 'Base', id: 8453, offset: 986n, core: sharedCore, nft: sharedNft,
    rpcs: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com', 'https://base.drpc.org'],
    explorer: 'https://basescan.org',
  },
  arbitrum: {
    key: 'arbitrum', name: 'Arbitrum', id: 42161, offset: 180n, core: sharedCore, nft: sharedNft,
    rpcs: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'],
    explorer: 'https://arbiscan.io',
  },
  mainnet: {
    key: 'mainnet', name: 'Ethereum', id: 1, offset: 0n,
    core: '0xE731dFadBFf20542E10D09D26Fc71445C70d4232',
    nft: '0x9c5f45d5e1382e4058d334d93c6c01442012a4d9',
    rpcs: L1_RPCS, explorer: 'https://etherscan.io',
  },
};
