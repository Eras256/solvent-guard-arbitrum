# Solvent Guard (Arbitrum) — demo video script (60–90 seconds)

Prepared 2026-12-05 ~12:30 CST by Sol (research stage). Adapted from the NEAR
`DEMO-SCRIPT.md` (`~/workspace/near-hackathon/solvent-guard/DEMO-SCRIPT.md`),
re-based on the verified Arbitrum Sepolia deployment of 2026-12-05 02:16 UTC.
All addresses / tx hashes below were verified against
`deployments.json`, `demo-ledger.jsonl` and `dashboard/data.json` in
`~/workspace/goals/arbitrum-dubai-solvent-guard-port/` — do not re-derive them.

One take, two windows: a terminal and a browser tab on the dashboard.
Total spoken lines ≈ 200 words ≈ 80 seconds at a calm pace.

## Verified facts to show on screen

- Network: Arbitrum Sepolia (chain 421614)
- Vault: `0x7292DC3eddB1ba644935803c6a48319BB1324D0E` (float 5.00 mUSDC)
- Token (MockUSDC): `0xe68457e6f3aa988B16196841cF3D1a54f4c13367`
- Agent wallet: `0x051F26bA3346c1494ED047555588b72Dc450d8B0`
- Dashboard: https://solvent-guard-arb-demo.pages.dev
- Scenario A tx (0.50 allow): https://sepolia.arbiscan.io/tx/0x20c0480815573023ca720eedf927c1bd251cb52797d8436b48e700d4868bc6f8
- Policy: per-tx cap 1.00 USDC, daily cap 5.00, human-approval threshold 0.75
- Tests: 40/40 pass

## Prep (before recording)

```bash
cd ~/workspace/goals/arbitrum-dubai-solvent-guard-port
npm run dashboard   # rebuilds dashboard/ from demo-ledger.jsonl — do OFF camera
```

Open https://solvent-guard-arb-demo.pages.dev in the browser before recording.

## ⚠️ Do NOT re-run `npm run demo:arb` live on camera without checking first

The live demo already ran twice (ledger seq 1 and seq 3 are both executed 0.50
releases, txs `0x20c048…` and `0x5d1566…`). A third live run would execute
another real 0.50 mUSDC release against the vault float and the 5.00 daily cap.
Preferred recording path: narrate from the existing dashboard + ledger
(`demo-ledger.jsonl` / `dashboard/data.json`, generated 2026-12-05 02:16 UTC)
and cut to the Arbiscan page for the Scenario A tx. Only re-run live if the
vault balance and remaining daily cap have been checked first.

## Script

### 0:00–0:12 — The problem (browser: dashboard top)

> "AI agents are starting to hold wallets and pay for things. The usual setup hands the
> agent a full-access key and hopes the prompt behaves — one injection, one hallucinated
> address, and the wallet is empty. Solvent Guard is the missing middle layer."

### 0:12–0:25 — The policy (browser: scroll to the policy card)

> "A human writes the rules in a plain policy file: at most 1 USDC per payment, 5 a day,
> a human-approval threshold at 0.75 — and a kill switch. Every payment intent is judged
> against this before anything is signed, and the decision, with its reasons, goes into a
> hash-chained audit ledger."

### 0:25–0:45 — Scenario A: allowed, on-chain (browser: dashboard ledger, click the tx link)

> "Here the agent pays half a USDC for a research summary. The Guard allows it — and it
> really executes on Arbitrum Sepolia. That's the transaction on Arbiscan; the vault drops
> by exactly 0.50, and the tx hash is written into the ledger as its newest entry."

(Show the Arbiscan page for tx `0x20c048…bc6f8` for ~2 seconds.)

### 0:45–0:55 — Scenario B: denied by policy (browser: ledger row seq 2)

> "Now the agent tries to pay 2.50 — over the per-transaction cap. Denied by the policy
> engine. Nothing is signed, nothing reaches the chain. The denial itself is audited."

### 0:55–1:10 — Scenario C: rejected by the vault itself (terminal or dashboard: scenario C note)

> "But what if the agent bypasses the Guard entirely and calls the vault directly?
> The vault enforces its own hard 1-USDC cap on-chain, and reverts with
> AmountExceedsCap. The sandbox holds even when the software layer is gone."

### 1:10–1:25 — Ledger + dashboard close (browser: scroll the dashboard ledger table)

> "Every run appends to one persistent ledger — decisions, reasons, totals against the
> caps, explorer links — and this dashboard renders it: policy, live decisions, and the
> three enforcement layers. Forty tests green. An agent that can spend — without ever
> holding the keys to everything."

## Submission checklist status (2026-12-05 midday)

- [x] Deployed on Arbitrum Sepolia + live demo + dashboard live
- [ ] This video (this script) — record, then link it in SUBMISSION-DRAFT.md
- [ ] Sourcify source verification — resend needs the user's nod (attempt timed out
      on a network action needing approval; see main chat 2026-12-05 10:28 CST)
- [ ] HackQuest formal submission — needs the user's confirmation first
- Internal deadline: 2026-12-05 20:00 CST; official close Dec 6, 2026
