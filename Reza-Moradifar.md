# Reza Moradifar — Founder of QBX Chain

[GitHub profile](https://github.com/Rezamoradifar) · [QBX Chain](https://qbxchain.org/) · [Testnet explorer](https://explorer.qbxchain.org/)

Reza Moradifar founded QBX Chain to explore a practical question about post-quantum signatures. How much of a signed payment can you check without trusting the operator who recorded it?

QBX uses ML-DSA-87 signatures on an experimental blockchain. A single payment in block 2 illustrates the difference between tracing a transaction and verifying its signature.

## Follow one payment

1. Open [block 2](https://explorer.qbxchain.org/block/2) in the read-only explorer.
2. Select the block’s only payment to open the transaction record.
3. Compare the transaction ID, block hash and timestamp on both pages.

The three values match. That shows that the two records agree. The same operator supplies both records, so the comparison alone cannot establish that the signature is valid.

## What would an independent reader need?

To check an ML-DSA-87 signature, a reader needs the exact message that was signed, the signature and the corresponding public key. The public pages omit the signed message and the signature. A reader can follow the payment but cannot repeat the signature check from those pages alone.

QBX is independent of Bitcoin. One operator runs the three test nodes on a single host. Test units have no monetary value.

[Read the testnet report](https://qbxchain.org/news/progress) · [Inspect the ledger rules](devnet/lab/NETWORK-RULES.md)
