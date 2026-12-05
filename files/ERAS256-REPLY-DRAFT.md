# Draft reply to Eras256 on solvent-guard-arbitrum#1 — prepared 2026-12-05 13:30 CST

Post to: https://github.com/leschk48-ux/solvent-guard-arbitrum/issues/1
(after the HackQuest submission is in; do NOT post before the Dec 6 deadline work is done —
the draft PR itself is only expected after Dec 6, per Eras256's own note.)

## Draft comment

Thanks, that's clear — and the sketch is a good fit for what we froze for submission:

- **Who signs:** agreed, the vault owner, never the guard. The guard keeps appending to `ledger.jsonl` exactly as today.
- **Anchor, separate from the vault:** agreed — a small standalone `LedgerAnchor` contract (`anchor(bytes32 head, uint64 seq, string cid)`) keeps the vault exactly as submitted. No vault changes.
- **What the CID points to:** one preference from our side — default to **hash-only mode** (pin just the segment's sha-256) unless there's a reason to publish entries. The ledger holds policy decisions including DENYs; keeping the entries private by default avoids leaking them through IPFS, and the hash still proves the head.
- **verify():** agreed, the extra check is head-at-anchored-`seq` equals the last on-chain anchor; rewrite-from-GENESIS then fails verify.

One thing I'll check when the draft lands: the Nirium pinning step is the only part that depends on a third-party service (free during beta, per your note) — the on-chain anchor itself doesn't depend on it, so the design stays sound even if the pinning backend changes. Happy to review the draft PR after the 6th, with the ganache tests you listed (anchor, rewrite-then-verify fails, untouched passes, hash-only mode).

## Why this wording

- Eras256's 2026-12-05 comment (issuecomment-7432395757) sketched exactly this design and said he'll open the draft PR after Dec 6.
- Nirium Audit Trail verified real this run via public sources (PyPI `nirium`, nirium.xyz/verify, no account needed; anchors a SHA-256 to IPFS, optionally signed). It is a Stellar/Soroban project; the CID pinning is chain-agnostic, the on-chain anchor would live on Arbitrum. No affiliation between Eras256 and Nirium established — not claimed here.
- Nothing in this reply commits to merging the PR; review stays after submission.
