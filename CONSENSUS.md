# QBX v0.4 consensus design (draft)

NOT MAINNET. No real funds. This branch is a development proposal.

- Separate network identifier and fixed genesis commitment; reject testnet blocks.
- 50 QBX initial subsidy, halving every 210000 blocks, integer atomic units.
- Target spacing 600 seconds; retarget every 2016 blocks, bounded to 4x change.
- SHA3-512 proof of work; select valid chain by cumulative work, not height.
- Coinbase maturity 100 blocks; enforce conservation and replay protection.
- ML-DSA-87 signatures with canonical transaction encoding and network domain separation.
- Validate timestamps, target bounds, block size, signatures and all state transitions.
- Public launch requires reproducible builds, adversarial multi-node tests, encrypted wallets, peer discovery, resource limits and independent audit.
- No premine, founder allocation or administrative minting.
- Genesis parameters and initial difficulty must be finalized publicly before launch.

The accompanying difficulty module is standalone research code, not integrated into the v0.3 node. Do not use it as a production consensus engine.
