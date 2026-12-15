# The 200K-Parameter Bounty Bureau

A browser-only entry for [poidh Base Bounty #1601](https://poidh.xyz/base/bounty/1601), “Build the coolest thing using ChatEVM x poidh.”

[GitHub Pages](https://tranduy-eth.github.io/poidh-chatevm-protocol-lab/) · [Bounty #1601](https://poidh.xyz/base/bounty/1601)

## Use the Bureau

- **Tribunal.** Enter a poidh v3 bounty URL or choose a chain and enter the frontend ID. The Bureau reads the on-chain claim list, compresses each claim’s title and description, and submits each prompt to L1 `replay()` at a shared block with a seed derived from the chain ID and v3 bounty ID. The highest score wins. The score is Keccak-256 of the UTF-8 reply text modulo 10,000, with the lowest claim ID breaking ties. This is the Bureau’s deliberately arbitrary ranking rule. If the bounty has an accepted claim, the result compares the two winners.
- **Bounty Forge.** Enter a prompt for `chat()` or provide a 32-byte seed for `replay()`. The draft asks for a staged photo inspired by the model’s reply. Edit it and inspect the chain, contract, calldata, and ETH value before opening an injected wallet. The Bureau checks the on-chain minimum and uses the selected v3 payable creation function. The wallet asks for approval and signs the transaction.
- **NFT Art Critic.** Enter a v3 claim token ID or find a proof from #1601. The browser resolves the NFT’s on-chain `tokenURI()` and displays the media. ChatEVM receives text from the claim because it is a text model. The proof drawer copies a Foundry `cast call` or JSON-RPC request with the original calldata, caller, gas, and block. It also shows the returned seed.

The BPE Inspector uses the same pipeline as each inference. The live model card shows the raw Ethereum response and the latency of the successful call. The RPC dialog accepts a CORS-enabled HTTPS Ethereum L1 endpoint and stores the override for the browser session.

## Architecture

The site serves `index.html`, `styles.css`, and browser ES modules from the repository root. Enable GitHub Pages from the desired branch and `/ (root)` directory, or serve the files with an ordinary static host for local development. There are no package installs, build steps, backends, keys, or runtime CDN libraries. The browser needs access to the public RPC endpoints and to a gateway or origin for NFT media.

- `vendor/` contains the original ChatEVM config, tokenizer, BPE merges, and ABI helpers. `src/model.js` sanitizes every prompt with the vendored pipeline, takes the first 12 BPE tokens, and checks the final prefix against all three contract limits (12 tokens, 160 UTF-8 bytes, 24 characters per pre-token including its leading space).
- `src/rpc.js` verifies chain IDs and falls back across providers. Every inference is an Ethereum L1 `eth_call` with gas `0x1000000`. The default endpoints are `https://ethereum-rpc.publicnode.com`, `https://eth.drpc.org`, and `https://rpc.mevblocker.io`.
- `src/abi.js` implements Keccak-256 and the minimal ABI encoding and decoding for v3. `src/poidh.js` uses `bountyCounter()` and `bounties(id)` for discovery. It walks `bountyClaims(id, index)` at a fixed block and reads `claims(claimId)` for every index. A Solidity array-bounds panic ends the walk. An empty revert needs corroboration from two providers. If the boundary cannot be verified, the Tribunal reports an incomplete read.
- poidh’s `/data` response adds optional price and comment-count information. All bounty and claim data used to decide the winner comes from the v3 Core contract. NFT metadata and media use ipfs.io with dweb.link and Pinata as fallbacks, or the HTTPS or data URI supplied by the NFT.

### Contracts

| Chain | ID | Frontend offset | POIDH v3 Core | POIDH v3 NFT | Primary RPC |
| --- | ---: | ---: | --- | --- | --- |
| Base | 8453 | 986 | `0x5555Fa783936C260f77385b4E153B9725feF1719` | `0x27e117cc9a8da363442e7bd0618939e3eeeacf6a` | `https://mainnet.base.org` |
| Arbitrum | 42161 | 180 | `0x5555Fa783936C260f77385b4E153B9725feF1719` | `0x27e117cc9a8da363442e7bd0618939e3eeeacf6a` | `https://arb1.arbitrum.io/rpc` |
| Ethereum | 1 | 0 | `0xE731dFadBFf20542E10D09D26Fc71445C70d4232` | `0x9c5f45d5e1382e4058d334d93c6c01442012a4d9` | `https://ethereum-rpc.publicnode.com` |

The v3 contract bounty ID is the frontend ID minus the offset. Base #1601 is v3 ID 615. Claim NFT token IDs are the raw on-chain claim IDs.

| Ethereum L1 contract | Address | Methods |
| --- | --- | --- |
| ChatEVM `IChatModel` | `0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0` | `card()`, `chat(bytes)`, `replay(bytes,bytes32)` |
| NONCE ERC-721 | `0x84cfFF976D10ab1AEB73af9Bc41f0F6d0FE2264a` | `totalMinted()`, `exchange(uint256)` |

Run `node scripts/check.mjs` on Node.js 22 or later for syntax and offline protocol checks. The committed social preview is 1200 × 630. To regenerate it, run `node scripts/render-og.mjs` with Chromium, Chrome, or Edge installed. Set `BUREAU_CHROME` if the browser uses a nonstandard path.

## Credits

- **ChatEVM** by **@RyleyOh (ryley-o.eth)**. The four original files in `vendor/` retain their upstream CC0 1.0 terms. [ChatEVM](https://chatevm.abxfs.app) · [Whitepaper](https://chatevm.abxfs.app/paper/ChatEVM_whitepaper.pdf) · [Ethereum contract](https://etherscan.io/address/0x3165ad535cfde975687fcb1999a7b6f8e9b1c6d0)
- **poidh**, “pics or it didn’t happen.” [Project](https://poidh.xyz) · [Docs](https://docs.poidh.xyz) · [Bounty #1601](https://poidh.xyz/base/bounty/1601) · [Base Core contract](https://basescan.org/address/0x5555Fa783936C260f77385b4E153B9725feF1719) · [v3 source](https://github.com/0xSero/poidh-v3)

The Bureau code is [MIT licensed](./LICENSE).
