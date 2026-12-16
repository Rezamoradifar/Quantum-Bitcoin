# QBX v0.3 — experimental local testnet
Requires Python 3 and OpenSSL 3.5+. No real funds. Incompatible with v0.2 chain files.

Run `python3 qbx.py` and `python3 -m unittest -v` to test.

Terminal 1: `python3 node.py serve --port 3003 --data testnet-v3.json`

Terminal 2: `python3 node.py wallet wallet1` (copy the printed address without quotes), then `python3 miner.py ADDRESS --blocks 10` and `python3 node.py balance ADDRESS`.

The miner explicitly requests local CPU mining; it is not a GPU miner or pool. Fixed low test difficulty; no 10-minute target enforcement. Initial reward 50 QBX, halving every 210000 blocks, zero premine, 8 decimals, maximum 21 million. Private keys are NOT encrypted. RPC is localhost only and manual peer synchronization uses chain length (equivalent to work only at fixed difficulty). Do not expose RPC publicly. No public mainnet, automated P2P, independent audit, or production readiness. Use only a machine you own or have permission to use.
