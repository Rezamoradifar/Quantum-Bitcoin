import qbx as q
import unittest, tempfile, secrets
from pathlib import Path


class Network(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root = Path(d.name)

    def test_address_check(self):
        raw = "b" * 64
        tagged = "qbx5:" + raw + ":d10f17ca"
        self.assertEqual(q.checked_address(raw), tagged)
        self.assertEqual(q.read_address(tagged.upper()), raw)
        self.assertEqual(q.read_address(raw), raw)
        for value in (tagged[:-1], tagged + "0", "qbx6:" + raw + ":d6cb297e",
                      tagged.replace(raw, "3" * 64), tagged[:-1] + "9"):
            with self.assertRaises(ValueError):
                q.read_address(value)

    def test_supply(self):
        self.assertEqual(q.reward(q.PERIOD), 50 * q.UNIT)
        self.assertEqual(q.reward(q.PERIOD + 1), 25 * q.UNIT)
        self.assertLessEqual(
            sum(q.PERIOD * q.reward(i * q.PERIOD + 1) for i in range(64)), q.CAP
        )
        self.assertEqual(q.units("1.00000001"), q.UNIT + 1)
        with self.assertRaises(ValueError):
            q.units("0.000000001")

    def test_wallet_and_ledger(self):
        path = self.root / "wallet"
        pw = secrets.token_urlsafe(24)
        a = q.wallet(path, pw)
        b = "b" * 64
        self.assertTrue(
            (path / "private.pem")
            .read_text()
            .startswith("-----BEGIN ENCRYPTED PRIVATE KEY-----")
        )
        with self.assertRaises(ValueError):
            q.sign(path, pw + "x", b, 10, 0)
        t = q.sign(path, pw, b, q.UNIT, 0)
        self.assertEqual(q.verify(t), a)
        with self.assertRaises(ValueError):
            q.verify(dict(t, amount=1))
        node = q.Node(self.root / "chain.json")
        node.append(q.mine(node.tip, a))
        node.append(q.mine(node.tip, a, t))
        self.assertEqual(node.accounts[a]["balance"], 99 * q.UNIT)
        self.assertEqual(q.Node(node.path).accounts[b]["balance"], q.UNIT)
        with self.assertRaises(ValueError):
            node.append(q.mine(node.tip, a, t))
        with self.assertRaises(ValueError):
            node.append(q.mine(node.tip, a, q.sign(path, pw, b, 200 * q.UNIT, 1)))

    def test_live_snapshot(self):
        node = q.Node(self.root / "live.json")
        initial = q.web_read(node, "view=live")
        self.assertEqual(initial["rows"], [])
        query = "view=live&known=" + initial["tip"]["hash"]
        self.assertTrue(q.web_read(node, query)["unchanged"])
        node.append(q.mine(node.tip, "b" * 64))
        snapshot = q.web_read(node, query)
        self.assertEqual(snapshot["rows"][0]["hash"], node.tip["hash"])
        self.assertEqual(snapshot["overview"]["blocksDay"], 1)
        self.assertEqual(snapshot["overview"]["latest"], [])
        self.assertNotIn("account", snapshot)
        cached = q.web_read(node, "view=live&known=" + node.tip["hash"])
        self.assertEqual(set(cached), {"tip", "network", "unchanged"})

    def test_explorer_pagination(self):
        node = q.Node(self.root / "explorer.json")
        miner = "a" * 64
        for _ in range(12):
            node.append(q.mine(node.tip, miner))
        query = f"kind=address&q={miner}&summary=1"
        first = q.web_read(node, query)
        self.assertTrue(first["more"])
        self.assertEqual([r["height"] for r in first["rows"]], list(range(12, 2, -1)))
        second = q.web_read(node, query + "&before=3")
        self.assertFalse(second["more"])
        self.assertEqual([r["height"] for r in second["rows"]], [2, 1])
        self.assertEqual(first["lookup"], second["lookup"])
        self.assertEqual(first["lookup"]["stats"]["mined"], 12)
        self.assertEqual(q.web_read(node, "view=overview&before=3")["overview"]["blocksDay"], 12)
        self.assertEqual(q.web_read(node, "view=transfers")["rows"], [])

    def test_branch_validation(self):
        a, b = q.Node(self.root / "a"), q.Node(self.root / "b")
        for _ in range(4):
            a.append(q.mine(a.tip, "a" * 64))
        self.assertTrue(b.adopt(a.blocks))
        self.assertFalse(b.adopt(a.blocks))
        with self.assertRaises(ValueError):
            b.adopt(a.blocks + [a.blocks[-1]])
        self.assertEqual(b.tip, a.tip)
        with self.assertRaises(ValueError):
            q.validate([dict(a.blocks[0], height=True)])
        with self.assertRaises(ValueError):
            q.validate([dict(a.blocks[0], bits=10)])


if __name__ == "__main__":
    unittest.main()
