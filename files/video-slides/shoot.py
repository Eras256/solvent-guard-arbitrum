import os, sys
sys.path.insert(0, "/home/hatch/workspace/camoufox-test")
from camoufox.sync_api import Camoufox
from urllib.parse import urlparse
p = urlparse(os.environ["https_proxy"])
proxy = {"server": f"http://{p.hostname}:{p.port}"}
base = "/home/hatch/workspace/goals/arbitrum-dubai-solvent-guard-port/files/video-slides"
with Camoufox(headless="virtual", geoip=True, proxy=proxy) as b:
    ctx = b.new_context(ignore_https_errors=True, viewport={"width":1920,"height":1080})
    page = ctx.new_page()
    for i in range(1, 6):
        page.goto(f"file://{base}/s{i}.html", wait_until="load", timeout=30000)
        page.wait_for_timeout(700)
        page.screenshot(path=f"{base}/s{i}.png")
        print("shot", i)
    ctx.close()
