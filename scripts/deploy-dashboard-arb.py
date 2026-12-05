#!/usr/bin/env python3
"""Deploy the Night Market Rush prototype v0 (static 2-file site) as a
throwaway Cloudflare Pages preview so the user can playtest it on their
Mac mini. Modelled on ~/workspace/near-hackathon/deploy-dashboard.py:
mint an ephemeral Pages token via the Cloudflare connector surrogate,
deploy with wrangler, then revoke the token. The token value is passed
to wrangler via child env only — never printed.

Project: solvent-guard-arb-demo (new; NOT the OpenGame jam deploy —
the jam's own sign-in/deploy/submit still needs the user's approval
and the user confirms final publish himself).
Dir: ~/workspace/goals/arbitrum-dubai-solvent-guard-port/dashboard (index.html + game.js; Three.js comes
from the jsdelivr CDN import map in index.html, no build step).
Expected URL: https://solvent-guard-arb-demo.pages.dev

Verify after deploy: curl -I the URL (expect 200), open it in a browser
and confirm the game canvas loads (WASD drives, HUD shows 90s timer).
Then send the user the link with: play 5 min, one-word verdict
fun / average / boring — the input for the 2026-12-08 kill-line check.
"""
import os
import subprocess
import sys

sys.path.insert(0, os.path.expanduser("~/workspace/custom-connectors/custom.cloudflare/bin"))
from cf_pages import api

ACCT = "29ab4b0349f027b625bd94580cd0b370"
PAGES_WRITE = "8d28297797f24fb8a0c332fe0866ec89"
PAGES_READ = "e247aedd66bd41cc9193af0213416666"
GAME_DIR = os.path.expanduser("~/workspace/goals/arbitrum-dubai-solvent-guard-port/dashboard")
PROJECT = "solvent-guard-arb-demo"

code, data = api("POST", "/user/tokens", body={
    "name": "ephemeral-pages-deploy-guard-arb",
    "policies": [{
        "effect": "allow",
        "resources": {f"com.cloudflare.api.account.{ACCT}": "*"},
        "permission_groups": [{"id": PAGES_WRITE}, {"id": PAGES_READ}],
    }],
})
result = data.get("result") or {}
token_id, token_value = result.get("id"), result.get("value")
if code not in (200, 201) or not token_value:
    print("MINT FAILED", code, data.get("errors"))
    sys.exit(1)
print("minted ephemeral token id:", token_id)

try:
    env = dict(os.environ)
    env["CLOUDFLARE_API_TOKEN"] = token_value
    env["CLOUDFLARE_ACCOUNT_ID"] = ACCT
    mk = subprocess.run(
        ["npx", "-y", "wrangler@latest", "pages", "project", "create", PROJECT,
         "--production-branch", "main"],
        cwd=GAME_DIR, env=env, capture_output=True, text=True, timeout=300)
    print("project create:", (mk.stdout or "")[-300:], (mk.stderr or "")[-300:])
    proc = subprocess.run(
        ["npx", "-y", "wrangler@latest", "pages", "deploy", ".",
         "--project-name", PROJECT, "--branch", "main"],
        cwd=GAME_DIR, env=env, capture_output=True, text=True, timeout=600)
    print(proc.stdout[-3000:])
    if proc.returncode != 0:
        print("WRANGLER STDERR:", proc.stderr[-2000:])
        print("DEPLOY FAILED rc=", proc.returncode)
        sys.exit(2)
finally:
    code, data = api("DELETE", f"/user/tokens/{token_id}")
    print("revoke:", code, data.get("success"))

print("DEPLOY OK — https://solvent-guard-arb-demo.pages.dev")
