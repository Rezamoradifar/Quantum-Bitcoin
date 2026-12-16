"""Regression tests for the portable verification command. No active node needed."""
from pathlib import Path
import contextlib
import io
import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts/lab"))
import verify_lab as lab


class Verification(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)

    def kit(self, name, files):
        path = self.root / (name + ".zip")
        with zipfile.ZipFile(path, "w") as archive:
            for n, data in files.items():
                entry = zipfile.ZipInfo(name + "/" + n)
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data)
        path.with_suffix(".sha256").write_text(f"{lab.sha(path.read_bytes())}  {path.name}\n")
        return path

    def test_exact_copies(self):
        target = self.root / "kits"
        lab.unpack_kits(ROOT / "public", target)
        for version in (6, 7):
            self.assertTrue((target / lab.CORE[version] / f"qbx{version}.mjs").is_file())
        self.assertTrue((target / lab.WEB / "test_qbx.py").is_file())

    def test_bad_digest_and_path(self):
        path = self.kit(lab.WEB, {"qbx.py": "ok"})
        path.with_suffix(".sha256").write_text("0" * 64 + "  " + path.name + "\n")
        with self.assertRaises(RuntimeError):
            lab.read_kit(self.root, lab.WEB)
        for name in ("../outside", "/absolute", "a//b", "a\\b"):
            self.kit(lab.WEB, {name: "test"})
            with self.assertRaises(RuntimeError):
                lab.read_kit(self.root, lab.WEB)

    def test_inner_manifest(self):
        for manifest in ("", "0" * 64 + "  check.mjs\n"):
            self.kit(lab.CORE[6], {"check.mjs": "test", "SHA256SUMS": manifest})
            with self.assertRaises(RuntimeError):
                lab.read_kit(self.root, lab.CORE[6])

    def test_incomplete_or_skipped_suite(self):
        report = "ℹ tests 2\nℹ pass 2\nℹ fail 0\nℹ skipped 0\nℹ todo 0\nℹ cancelled 0\n"
        self.assertEqual(lab.node_count(report * 4, 4, 8), 8)
        for log in ("", report, report.replace("pass 2", "pass 1") * 4,
                    report.replace("skipped 0", "skipped 1") * 4):
            with self.assertRaises(RuntimeError):
                lab.node_count(log, 4, 8)
        with self.assertRaises(RuntimeError):
            lab.verify(self.root, [])

    def test_temporary_environment(self):
        with patch.dict(os.environ, QBX_PROFILE="velocity", NODE_OPTIONS="invalid"):
            env = lab.environment(self.root)
        self.assertNotIn("QBX_PROFILE", env)
        self.assertNotIn("NODE_OPTIONS", env)
        self.assertEqual(Path(env["HOME"]).parent, self.root)
        self.assertEqual(env["HOME"], env["TMPDIR"])

    def test_deadline_and_failure(self):
        env = lab.environment(self.root)
        with contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(subprocess.TimeoutExpired):
                lab.run(self.root, env, sys.executable, "-c", "import time; time.sleep(8)", timeout=.1)
            with self.assertRaises(RuntimeError):
                lab.run(self.root, env, sys.executable, "-c", "raise SystemExit(4)")


if __name__ == "__main__":
    unittest.main()
