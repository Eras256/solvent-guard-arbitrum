# HackQuest Submission Draft — Solvent Guard (Arbitrum)
## Arbitrum Open House Dubai: Online Buildathon

**Status: DEPLOYED + LIVE DEMO DONE 2026-12-05 — ready to submit (main agent confirms with user first).**

## Project

- **Name:** Solvent Guard (Arbitrum)
- **Tagline:** A policy engine + vault contract that lets an AI agent spend USDC without ever holding the keys to everything.
- **Repo:** https://github.com/leschk48-ux/solvent-guard-arbitrum
- **Demo dashboard:** https://solvent-guard-arb-demo.pages.dev
- **Demo video:** files/solvent-guard-arb-demo-video.mp4 (75 s walkthrough, built 2026-12-05)
- **Deployed on:** Arbitrum Sepolia (chain 421614), deployed 2026-12-05
  - Vault: 0x7292DC3eddB1ba644935803c6a48319BB1324D0E
  - Token (MockUSDC): 0xe68457e6f3aa988B16196841cF3D1a54f4c13367
  - Agent wallet: 0x051F26bA3346c1494ED047555588b72Dc450d8B0
  - Live demo tx (Scenario A, 0.50 mUSDC release): https://sepolia.arbiscan.io/tx/0x20c0480815573023ca720eedf927c1bd251cb52797d8436b48e700d4868bc6f8
  - Explorer links: sepolia.arbiscan.io
  - Source verification: Sourcify exact_match for both contracts (matchIds 60952595 / 60952596), 2026-12-05

## Description (for the HackQuest form)

AI agents are starting to hold wallets and pay for things — API calls, data, services, other agents. The usual setup hands the agent a full-access key and hopes the prompt behaves. One prompt injection, one hallucinated address, one runaway loop, and the wallet is empty.

Solvent Guard is the missing money layer:

1. A human writes the rules in a plain policy file (per-tx cap, daily cap, allowlists, denylist, approval threshold, kill switch) that the agent can read but not change.
2. Every payment intent is judged before anything is signed — allow / deny / needs_human, always with a written reason, always recorded in an append-only, hash-chained audit ledger.
3. Even if the engine is bypassed, the money can't move: funds live in a Solidity vault that enforces its own hard 1.00 USDC per-transaction cap on-chain, and the agent wallet holds no token itself.

Ported from the NEAR original (submitted to the NEAR Hackathon Nov 13, 2026, live on NEAR testnet): the zero-dependency policy engine, ledger and 39 tests carry over unchanged; new work is the Solidity vault contract and the ethers v6 executor, deployed and verified on Arbitrum Sepolia. 40/40 tests pass, including live-contract tests on an in-process chain.

## Tracks / categories

- Open House template has no fixed named tracks for Dubai (prize split unpublished as of Nov 28, 2026 — "Announcing Soon"); the buildathon is judged on smart contract quality, product-market fit, innovation/creativity, and whether the project solves a real problem. Best fit: **AI Agentic** category if offered (as in London/Singapore editions), otherwise **Overall / Open**.
- Deployment qualifies on Arbitrum Sepolia (baseline requirement); Arbitrum One preferred where possible — mainnet deployment is out of scope for this entry (testnet only, no real funds).

## Judging evidence checklist

- [x] Public repo with README, tests, reproducible setup
- [x] Policy engine + ledger + executor, 40/40 tests
- [x] Offline demo (`npm run demo`) — scenarios A/A2/B/C/D
- [ ] Sepolia deployment + verification (BLOCKED: faucet ETH — see agent_notes/STATUS-2026-11-28.md)
- [ ] Live demo (`npm run demo:arb`) — on-chain scenario A + vault-revert scenario C
- [ ] Dashboard deployed (Cloudflare Pages)
- [ ] Walkthrough video (60–90 s)
- [ ] This form submitted on HackQuest before Dec 6, 2026 (internal deadline Dec 5, 12:00 UTC)

## Prize terms (verified Nov 28, 2026)

- $30,000 pool; prizes paid in USDG on Arbitrum One; all winners must sign a grant agreement with the Arbitrum Foundation; 50% on winning + grant execution, remainder on development milestones (except Agentic categories); at least 1 of 3 prizes per three-prize track reserved for Robinhood Chain, at least 1 for Arbitrum. Compliance/AML decision is the user's, only if it wins.
