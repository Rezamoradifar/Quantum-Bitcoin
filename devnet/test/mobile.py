"""Loopback-only PWA integration. Needs Python Playwright and a Chromium executable."""

from contextlib import contextmanager, ExitStack
from pathlib import Path
import hashlib
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

from playwright.sync_api import sync_playwright


@contextmanager
def serve(root, origin, port):
    node = subprocess.Popen(
        [sys.executable, "-B", "qbx.py", "serve", "--web", "--port", str(port),
         "--data", "temporary-ledger.json"],
        cwd=root,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(100):
            if node.poll() is not None:
                raise RuntimeError("The temporary node failed to start")
            try:
                with urllib.request.urlopen(origin + "/", timeout=2) as html:
                    assert html.headers["Cache-Control"] == "no-store"
                    break
            except OSError:
                time.sleep(0.05)
        else:
            raise TimeoutError("The temporary node failed to start")
        yield
    finally:
        node.terminate()
        node.wait(timeout=5)


def verify_cache(page):
    urls = page.evaluate("""async () => {
      const paths = [];
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys()) {
          paths.push(new URL(request.url).pathname + new URL(request.url).search);
        }
      }
      return paths.sort();
    }""")
    assert urls == ["/draft.js", "/offline.html", "/offline.js", "/signer.js"], urls


def no_overflow(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def check_zip(path):
    assert path.with_suffix(".sha256").read_text().split()[0] == hashlib.sha256(path.read_bytes()).hexdigest()
    with tempfile.TemporaryDirectory() as temp, ExitStack() as stack:
        root = Path(temp) / path.stem
        with zipfile.ZipFile(path) as archive:
            assert archive.testzip() is None
            archive.extractall(temp)
        assert (root / "MOBILE.md").read_bytes() == Path("node/MOBILE.md").read_bytes()
        for asset in Path("node/mobile").iterdir():
            if asset.name == "signer.js":
                assert (root / "web" / asset.name).stat().st_size > 20000
            else:
                assert asset.read_bytes() == (root / "web" / asset.name).read_bytes()
            assert asset.read_bytes() == (root / "source" / asset).read_bytes()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        origin = f"http://127.0.0.1:{port}"
        pw = stack.enter_context(sync_playwright())
        browser = pw.chromium.launch(executable_path=os.environ.get("QBX_CHROMIUM"))
        stack.callback(browser.close)
        context = browser.new_context(viewport={"width": 375, "height": 812}, is_mobile=True,
                                      has_touch=True, locale="zh-CN")
        page = context.new_page()
        page.set_default_timeout(10000)
        failures = []
        page.on("pageerror", lambda exc: failures.append(str(exc)))
        cdp = context.new_cdp_session(page)
        with serve(root, origin, port):
            page.goto(origin + "/#wallet")
            page.wait_for_selector(".lang")
            page.wait_for_function("navigator.serviceWorker.controller !== null")
            assert page.locator("html").get_attribute("lang") == "en"
            for zh in [False, True]:
                suffix = "-zh-CN" if zh else ""
                lang = "zh-CN" if zh else "en"
                if zh:
                    page.locator(".lang").click()
                page.wait_for_selector(f'html[lang="{lang}"] link[rel="manifest"][href="/manifest{suffix}.webmanifest"]', state="attached")
                info = cdp.send("Page.getAppManifest")
                assert not info["errors"], info
                issues = cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]
                assert issues == [], issues
                manifest = json.loads(info["data"])
                assert manifest["lang"] == lang and manifest["display"] == "standalone", info
                assert len(manifest["icons"]) == 3
                for icon in manifest["icons"]:
                    size = page.evaluate("""async src => {
                      const icon = new Image(); icon.src = src; await icon.decode();
                      return icon.width + 'x' + icon.height;
                    }""", icon["src"])
                    assert size == icon["sizes"]
                for link, heading in zip(manifest["shortcuts"],
                                         ["测试网钱包", "QBX 区块浏览器"] if zh else ["Testnet wallet", "QBX Explorer"],
                                         strict=True):
                    page.goto(origin + link["url"])
                    page.get_by_role("heading", level=1, name=heading, exact=True).wait_for()
                    no_overflow(page)
                print("PASS", lang, "installability, icon sizes, wallet and explorer shortcuts")
            assert page.evaluate("fetch('/api/chain?view=live').then(r=>r.ok)")
            verify_cache(page)

        # A stopped server exercises a real connection failure, with no request mocks.
        page.reload()
        page.wait_for_selector("#retry")
        assert page.locator("h1").inner_text() == "本地节点离线"
        no_overflow(page)
        page.locator("#language").click()
        assert page.locator("h1").inner_text() == "Local node offline"
        no_overflow(page)
        page.reload()
        page.wait_for_selector("#retry")
        assert page.locator("html").get_attribute("lang") == "en"
        assert not page.locator("form").count()
        assert page.locator('input[type="password"]').count() == 2
        page.locator("#testTitle").click()
        for lang, title, passed in [
            ("en", "Recovery check", "Recovery passed"),
            ("zh-CN", "恢复检查", "恢复检查通过"),
        ]:
            if lang != "en":
                page.locator("#language").click()
            assert page.locator("#testTitle").inner_text() == title
            page.locator("#testRun").click()
            page.locator('#testResult[data-state="pass"]').wait_for()
            assert passed in page.locator("#testResult").inner_text()
            label = page.locator("#testReportLabel")
            assert label.inner_text() == ("本地检查报告" if lang == "zh-CN" else "Local check report")
            label.click()
            assert json.loads(page.locator("#testReport").inner_text()) == {
                "format": "QBX-offline-check-1", "network": "QBX-testnet-v5", "scope": "temporary-wallet",
                "backupRestored": True, "challengeVerified": True, "paymentVerified": True,
                "alteredAmountRejected": True, "paymentSent": False,
            }
            assert page.locator("#unlocked").is_hidden()
            assert page.locator("#signed").is_hidden()
            no_overflow(page)
        page.locator("#language").click()
        page.locator("#testTitle").click()
        page.locator("#draftTitle").click()
        request = "qbx-testnet-v5:" + "a" * 64 + "?amount=1.25"
        page.locator("#to").fill(request)
        page.locator("#prepare").click()
        page.locator("#save").wait_for()
        assert "1.25 QBX" in page.locator("#preview").inner_text()
        with page.expect_download() as downloaded:
            page.locator("#save").click()
        draft = Path(temp) / "QBX-draft.json"
        downloaded.value.save_as(draft)
        assert json.loads(draft.read_text())["amount"] == "1.25"
        page.locator("#language").click()
        assert page.locator("#save").inner_text() == "下载草稿"
        no_overflow(page)
        page.locator("#signTitle").click()
        assert page.locator("#signTitle").inner_text() == "离线签名"
        no_overflow(page)
        page.locator("#language").click()
        assert page.locator("#signTitle").inner_text() == "Sign offline"
        # Create a disposable encrypted test vault on this machine.
        backup = Path(temp) / "QBX-test-backup.json"
        password = os.urandom(16).hex()
        backup.write_bytes(subprocess.check_output([
            "node", "--input-type=module", "-e",
            'import {createVault} from "./core/vault.mjs"; import {readFileSync} from "node:fs";'
            'process.stdout.write(JSON.stringify(await createVault(readFileSync(0,"utf8"))));',
        ], input=password.encode()))
        page.locator("#backup").set_input_files(backup)
        page.locator("#pass").fill(password)
        page.locator("#recover").click()
        page.locator("#sender").wait_for()
        assert json.loads(backup.read_text())["address"] in page.locator("#sender").inner_text()
        assert not page.locator("#pass").input_value()
        page.locator("#nonce").fill("0")
        page.locator("#inspect").click()
        page.locator("#check").wait_for()
        assert "1.25 QBX" in page.locator("#check").inner_text()
        page.locator("#confirm").fill(password)
        page.locator("#sign").click()
        page.locator("#signed").wait_for()
        assert not page.locator("#confirm").input_value()
        with page.expect_download() as downloaded:
            page.locator("#signed").click()
        txfile = Path(temp) / "signed.json"
        downloaded.value.save_as(txfile)
        signed = json.loads(txfile.read_text())
        assert signed["chain"] == "QBX-testnet-v5" and signed["amount"] == 125000000
        assert signed["to"] == "a"*64 and len(signed["sig"]) == 9254
        no_overflow(page)
        page.locator("#forget").click()
        assert page.locator("#signed").is_hidden()
        page.locator("#clear").click()
        assert page.locator("#save").is_hidden()
        assert not page.locator("#to").input_value()
        for method in ["GET", "POST"]:
            assert page.evaluate("""method => fetch('/api/chain?view=live', {method})
                .then(() => false, () => true)""", method)
        verify_cache(page)
        print("PASS offline recovery in English and Simplified Chinese, no cached API or queued writes")
        with serve(root, origin, port):
            page.locator("#retry").click()
            page.wait_for_selector(".lang")
            assert page.locator("html").get_attribute("lang") == "en"
            assert page.url.endswith("#explorer")
            page.goto(origin + "/?lang=en#wallet")
            page.locator(".draft-tools:not(.signed-import) summary").click()
            page.locator('.draft-tools:not(.signed-import) input[type="file"]').set_input_files(draft)
            page.get_by_role("button", name="Download draft", exact=True).wait_for()
            assert "1.25 QBX" in page.locator(".draft-tools:not(.signed-import) [role=status]").inner_text()
            no_overflow(page)
            assert not page.locator('.draft-tools:not(.signed-import) input[type="password"]').count()
            print("PASS offline draft reopened after restart with no active wallet")
            assert page.evaluate("fetch('/api/chain').then(r=>r.json()).then(j=>j.tip.height)") == 0
            verify_cache(page)
            assert not failures, failures
            print("PASS local node restart, explorer recovery, ledger unchanged")


if __name__ == "__main__":
    check_zip(Path(sys.argv[1] if len(sys.argv) > 1 else "public/QBX-Node-0.5.0.zip"))
