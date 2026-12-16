"""Build the portable, self-contained node using an explicit list of release files."""

from pathlib import Path
import tempfile, subprocess, zipfile, hashlib, json
from shutil import copyfile

root = Path(__file__).resolve().parents[1]
modules = root / "node_modules"
release = root / "public/QBX-Node-0.5.0.zip"
packages = [
    "@noble/post-quantum",
    "@noble/hashes",
    "@noble/curves",
    "react",
    "react-dom",
    "scheduler",
    "qrcode.react",
    "lucide-react",
    "@fontsource-variable/manrope",
]
with tempfile.TemporaryDirectory() as tmp:
    p = Path(tmp) / "QBX-Node-0.5.0"
    (p / "web").mkdir(parents=True)
    subprocess.run(
        [
            str(modules / ".bin/esbuild"),
            "node/desktop.jsx",
            "--bundle",
            "--minify",
            "--jsx=automatic",
            "--define:__QBX_NODE__=true",
            "--loader:.woff=dataurl",
            "--loader:.woff2=dataurl",
            "--legal-comments=inline",
            "--outfile=" + str(p / "web/app.js"),
        ],
        check=True,
        cwd=root,
    )
    for name in ["qbx.py", "README.md", "MOBILE.md", "test_qbx.py"]:
        copyfile(root / "node" / name, p / name)
    copyfile(root / "node/index.html", p / "web/index.html")
    for name in ["QBX-Core-Example.jsonl","QBX-Protocol.txt", "QBX-Protocol-zh-CN.txt", "favicon.svg", "qbx-medallion.webp"]:
        copyfile(root / "public" / name, p / "web" / name)
    src = p / "source"
    mobile = src / "node/mobile"
    mobile.mkdir(parents=True)
    for asset in sorted((root / "node/mobile").iterdir()):
        if asset.is_file() and asset.suffix in {".js", ".svg", ".webmanifest", ".png", ".html", ".css"}:
            copyfile(asset, p / "web" / asset.name)
            copyfile(asset, mobile / asset.name)
    subprocess.run(["node", "scripts/build-mobile.mjs", str(p)], check=True, cwd=root)
    for name in [
        "scripts/build-mobile.mjs",
        "app/page.jsx",
        "app/Seal.tsx",
        "app/Instrument.jsx",
        "app/Station.jsx",
        "app/LedgerView.jsx",
        "app/explorer.css",
        "app/pulse.css",
        "app/Pulse.jsx",
        "app/Quantum.jsx",
        "app/quantum.css",
        "app/CoreExplorer.jsx",
        "app/Domains.jsx",
        "app/domains.css",
        "core/domains.mjs",
        "app/core-explorer.css",
        "core/core-view.mjs",
        "core/local-status.mjs",
        "core/core-record.json",
        "app/Downloads.jsx",
        "app/CorePaper.jsx",
        "app/DeveloperGuide.jsx",
        "core/dev-requests.mjs",
        "core/pulse.mjs",
        "core/explorer.mjs",
        "core/station.mjs",
        "core/example.mjs",
        "app/globals.css",
        "app/type/qbx.woff2",
        "app/type/qbx-signal.woff",
        "app/type/dm-mono.woff2",
        "app/type/DM-Mono-OFL.txt",
        "core/selfcheck.mjs",
        "core/network.mjs",
        "core/vault.mjs",
        "core/signed-payment.mjs",
        "core/privacy.mjs",
        "public/qbx-medallion.webp",
        "node/desktop.jsx",
        "node/index.html",
    ]:
        (src / name).parent.mkdir(parents=True, exist_ok=True)
        copyfile(root / name, src / name)
    pkg = {
        name: json.loads((modules / name / "package.json").read_text())["version"]
        for name in packages + ["esbuild"]
    }
    command = "esbuild node/desktop.jsx --bundle --minify --jsx=automatic --define:__QBX_NODE__=true --loader:.woff=dataurl --loader:.woff2=dataurl --legal-comments=inline --outfile=../web/app.js && node scripts/build-mobile.mjs .."
    # Match the hosted project's strict-mode output when rebuilding the ZIP
    # outside this checkout, without depending on its framework configuration.
    (src / "tsconfig.json").write_text(
        json.dumps({"compilerOptions": {"alwaysStrict": True}}, indent=2)
    )
    (src / "package.json").write_text(
        json.dumps(
            {
                "name": "qbx-local-wallet",
                "private": True,
                "version": "0.5.0",
                "type": "module",
                "dependencies": pkg,
                "scripts": {"build": command},
            },
            indent=2,
        )
    )
    with open(p / "THIRD-PARTY.txt", "w") as f:
        f.write((root / "app/type/DM-Mono-OFL.txt").read_text() + "\n\n")
        for name in packages:
            f.write(
                name
                + " "
                + pkg[name]
                + "\n"
                + (modules / name / "LICENSE").read_text()
                + "\n\n"
            )
    with zipfile.ZipFile(release, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for file in sorted(p.rglob("*")):
            if file.is_file():
                info = zipfile.ZipInfo(
                    file.relative_to(tmp).as_posix(), (2026, 12, 13, 0, 0, 0)
                )
                info.external_attr = 0o100644 << 16
                z.writestr(info, file.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
release.with_suffix(".sha256").write_text(
    hashlib.sha256(release.read_bytes()).hexdigest() + "  " + release.name + "\n"
)
print("Packaged", release.name, release.stat().st_size)
