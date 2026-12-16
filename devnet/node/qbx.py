"""QBX 0.5.0 | independent Python/OpenSSL implementation for test units only."""

import argparse, getpass, hashlib, json, os, re, subprocess, tempfile, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen

CHAIN = "QBX-testnet-v5"
UNIT, PERIOD, WINDOW, CAP = 100_000_000, 210_000, 16, 2_100_000_000_000_000
MAX = 16 * 1024 * 1024
SPKI = bytes.fromhex("30820a32300b060960864801650304031303820a2100")


def check(valid, error):
    if not valid:
        raise ValueError(error)


def encode(x):
    return json.dumps(
        x, separators=(",", ":"), ensure_ascii=True, allow_nan=False
    ).encode()


def number(x):
    return type(x) is int and 0 <= x <= 2**53 - 1


def hexstr(x, n):
    return (
        isinstance(x, str) and len(x) == n and re.fullmatch("[0-9a-f]+", x) is not None
    )


def address(public):
    check(len(public) == 2592, "public key")
    return hashlib.sha3_256(public).hexdigest()


def checked_address(raw):
    check(hexstr(raw, 64), "Invalid address")
    digest = hashlib.sha3_256(encode([CHAIN, "address-check", raw])).hexdigest()
    return f"qbx5:{raw}:{digest[:8]}"


def read_address(value):
    value = value.strip().lower()
    if hexstr(value, 64):
        return value
    parts = value.split(":")
    check(len(parts) == 3 and parts[0] == "qbx5", "Invalid address or network")
    check(value == checked_address(parts[1]), "Address checksum mismatch")
    return parts[1]


def openssl(*args, data=b""):
    result = subprocess.run(
        ["openssl", *args], input=data, capture_output=True, timeout=15
    )
    check(
        result.returncode == 0,
        "OpenSSL failed. Check your password, files and OpenSSL version.",
    )
    return result.stdout


def secret(p):
    check(
        12 <= len(p.strip()) <= 256 and not any(x in p for x in "\r\n\0"),
        "password length or format",
    )
    return (p + "\n").encode()


def wallet(folder, password):
    p = Path(folder)
    pin = secret(password)
    p.mkdir(mode=0o700, parents=True, exist_ok=False)
    # Pass unencrypted PKCS#8 through memory only, never as a cli argument or plaintext file.
    raw = openssl("genpkey", "-algorithm", "ML-DSA-87", "-outform", "DER")
    der = openssl("pkey", "-inform", "DER", "-pubout", "-outform", "DER", data=raw)
    check(der.startswith(SPKI), "unexpected algorithm")
    read_fd, write_fd = os.pipe()
    with os.fdopen(read_fd, "rb") as f:
        with os.fdopen(write_fd, "wb") as w:
            w.write(pin)
        enc = subprocess.run(
            [
                "openssl",
                "pkcs8",
                "-inform",
                "DER",
                "-topk8",
                "-v2",
                "aes-256-cbc",
                "-iter",
                "600000",
                "-passout",
                f"fd:{f.fileno()}",
            ],
            pass_fds=(f.fileno(),),
            input=raw,
            capture_output=True,
            check=True,
            timeout=15,
        ).stdout
    check(enc.startswith(b"-----BEGIN ENCRYPTED PRIVATE KEY-----"), "encryption")
    with os.fdopen(
        os.open(p / "private.pem", os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "wb"
    ) as file:
        file.write(enc)
    (p / "public.der").write_bytes(der)
    return address(der[len(SPKI) :])


def public(folder):
    der = (Path(folder) / "public.der").read_bytes()
    check(der.startswith(SPKI) and len(der) == len(SPKI) + 2592, "public key")
    return der[len(SPKI) :]


def payload(t, tag):
    return [CHAIN, tag, t["pub"], t["to"], t["amount"], t["nonce"]]


def txid(t):
    return hashlib.sha3_256(encode(payload(t, "tx") + [t["sig"]])).hexdigest()


def sign(folder, password, to, amount, nonce):
    t = dict(chain=CHAIN, pub=public(folder).hex(), to=to, amount=amount, nonce=nonce)
    with tempfile.TemporaryDirectory() as d:
        msg = Path(d) / "msg"
        msg.write_bytes(encode(payload(t, "transfer")))
        t["sig"] = openssl(
            "pkeyutl",
            "-sign",
            "-rawin",
            "-inkey",
            str(Path(folder) / "private.pem"),
            "-passin",
            "stdin",
            "-in",
            str(msg),
            data=secret(password),
        ).hex()
    return t


def verify(t):
    check(
        type(t) is dict
        and set(t) == {"chain", "pub", "to", "amount", "nonce", "sig"}
        and t["chain"] == CHAIN,
        "transaction schema",
    )
    check(
        hexstr(t["to"], 64) and hexstr(t["pub"], 5184) and hexstr(t["sig"], 9254),
        "transaction format",
    )
    check(
        number(t["amount"]) and 0 < t["amount"] <= CAP and number(t["nonce"]),
        "amount or nonce",
    )
    pub = bytes.fromhex(t["pub"])
    sender = address(pub)
    check(sender != t["to"], "self transfer")
    with tempfile.TemporaryDirectory() as d:
        p = Path(d)
        (p / "msg").write_bytes(encode(payload(t, "transfer")))
        (p / "sig").write_bytes(bytes.fromhex(t["sig"]))
        (p / "pub").write_bytes(SPKI + pub)
        openssl(
            "pkeyutl",
            "-verify",
            "-rawin",
            "-pubin",
            "-keyform",
            "DER",
            "-inkey",
            str(p / "pub"),
            "-in",
            str(p / "msg"),
            "-sigfile",
            str(p / "sig"),
        )
    return sender


def reward(h):
    check(number(h) and h > 0, "height")
    return 50 * UNIT >> min(40, (h - 1) // PERIOD)


def genesis():
    return dict(height=0, hash="0" * 128, bits=12, next=12, time=0, supply=0, work=0)


def prefix(b):
    meta = [
        CHAIN,
        "header",
        b["height"],
        b["prev"],
        b["time"],
        b["bits"],
        b["miner"],
        txid(b["tx"]) if b["tx"] is not None else None,
    ]
    return encode(meta)[:-1] + b","


def digest(base, nonce):
    return hashlib.sha3_512(base + str(nonce).encode() + b"]").digest()


def valid(d, bits):
    return int.from_bytes(d[:2], "big") < (1 << (16 - bits))


def validate(blocks):
    check(isinstance(blocks, list), "chain type")
    tip = genesis()
    accounts = {}

    def account(a):
        return accounts.setdefault(a, dict(balance=0, nonce=0))

    for h, b in enumerate(blocks, 1):
        check(
            isinstance(b, dict)
            and set(b)
            == {"chain", "height", "prev", "time", "bits", "miner", "tx", "nonce"},
            "schema",
        )
        check(
            b["chain"] == CHAIN
            and number(b["height"])
            and b["height"] == h
            and b["prev"] == tip["hash"],
            "link",
        )
        check(
            hexstr(b["miner"], 64)
            and number(b["bits"])
            and b["bits"] == tip["next"]
            and number(b["nonce"]),
            "header",
        )
        check(
            number(b["time"]) and tip["time"] < b["time"] <= int(time.time()) + 120,
            "clock",
        )
        t = b["tx"]
        if t is not None:
            sender = account(verify(t))
            check(
                sender["nonce"] == t["nonce"] and sender["balance"] >= t["amount"],
                "replay or balance",
            )
            sender["nonce"] += 1
            sender["balance"] -= t["amount"]
            account(t["to"])["balance"] += t["amount"]
        proof = digest(prefix(b), b["nonce"])
        check(valid(proof, b["bits"]), "proof")
        subsidy = reward(h)
        account(b["miner"])["balance"] += subsidy
        bits = b["bits"]
        if h % WINDOW == 0:
            dt = b["time"] - blocks[h - WINDOW]["time"]
            bits = max(
                10, min(16, bits + (1 if dt < 4500 else -1 if dt > 18000 else 0))
            )
        tip = dict(
            height=h,
            hash=proof.hex(),
            time=b["time"],
            bits=b["bits"],
            next=bits,
            work=tip["work"] + (1 << b["bits"]),
            supply=tip["supply"] + subsidy,
        )
        check(tip["supply"] <= CAP and number(tip["work"]), "bounds")
    return tip, accounts


def mine(tip, miner, tx=None):
    check(hexstr(miner, 64), "address")
    b = dict(
        chain=CHAIN,
        height=tip["height"] + 1,
        prev=tip["hash"],
        miner=miner,
        tx=tx,
        time=max(int(time.time()), tip["time"] + 1),
        bits=tip["next"],
        nonce=0,
    )
    check(b["time"] <= int(time.time()) + 120, "wait for clock")
    base = prefix(b)
    while not valid(digest(base, b["nonce"]), b["bits"]):
        b["nonce"] += 1
    return b


def load(path):
    check(Path(path).stat().st_size <= MAX, "snapshot limit")
    return json.loads(Path(path).read_bytes())


class Node:
    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.RLock()
        self.blocks = load(path) if self.path.exists() else []
        self.tip, self.accounts = validate(self.blocks)

    def adopt(self, blocks):
        tip, accounts = validate(blocks)
        with self.lock:
            if tip["work"] <= self.tip["work"]:
                return False
            raw = encode(blocks)
            check(len(raw) <= MAX, "snapshot limit")
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(
                dir=self.path.parent, delete=False
            ) as file:
                file.write(raw)
                file.flush()
                os.fsync(file.fileno())
            os.replace(file.name, self.path)
            self.blocks, self.tip, self.accounts = blocks, tip, accounts
            return True

    def append(self, b):
        with self.lock:
            check(self.adopt(self.blocks + [b]), "stale")
            return self.tip


def request(url, body=None):
    req = Request(
        url,
        data=encode(body) if body is not None else None,
        headers={"Content-Type": "application/json", "X-QBX-Network": CHAIN},
    )
    with urlopen(req, timeout=12) as res:
        data = res.read(MAX + 1)
        check(len(data) <= MAX, "snapshot limit")
        return json.loads(data)


def sync(node, peer):
    state = request(peer + "/status")
    if state["work"] > node.tip["work"]:
        return node.adopt(request(peer + "/chain"))
    return False


def web_read(node, query):
    """Match the hosted explorer contract. Caller holds the node lock."""
    from urllib.parse import parse_qs
    from collections import deque

    params = parse_qs(query, max_num_fields=8)

    def param(key, fallback=""):
        return params.get(key, [fallback])[0]

    def account(a):
        check(hexstr(a, 64), "Invalid address")
        return {"address": a, **node.accounts.get(a, {"balance": 0, "nonce": 0})}

    result = {"network": CHAIN, "tip": node.tip}
    live = param("view") == "live"
    if live and param("known") == node.tip["hash"]:
        return {**result, "unchanged": True}
    if "after" in params:
        n = int(param("after"))
        check(number(n), "Invalid height")
        return {**result, "blocks": node.blocks[n : n + 24]}
    if param("view")=="metrics":
        return {**result, "samples":[{"height":b["height"], "time":b["time"], "bits":b["bits"],
            "amount":b["tx"]["amount"] if b["tx"] else None} for b in reversed(node.blocks[-65:])]}
    if param("view") == "leaders":
        miners = {}
        for block in node.blocks:
            miner = block["miner"]
            row = miners.setdefault(miner, {"address": miner, "blocks": 0})
            row["blocks"] += 1
            row["latest"] = block["height"]
        addresses = sorted(node.accounts, key=lambda a: (-node.accounts[a]["balance"], a))
        return {
            **result,
            "miners": sorted(miners.values(), key=lambda x: (-x["blocks"], x["address"]))[:20],
            "accounts": [account(a) for a in addresses[:20]],
        }
    if "account" in params:
        result["account"] = account(param("account"))
    q = param("q").strip().lower()
    before = int(param("before", str(len(node.blocks) + 1)))
    check(number(before), "Invalid height")
    check(
        not q or hexstr(q, 64) or hexstr(q, 128) or re.fullmatch(r"[0-9]{1,14}", q),
        "Invalid search",
    )
    addresses = hexstr(q, 64)
    overview = live or param("view") == "overview"
    cutoff = int(time.time()) - 86400
    totals = dict(transfers=0, blocksDay=0, transfersDay=0, dayVolume=0,
                  addresses=len(node.accounts), latest=[])
    summary = addresses and param("summary") == "1" and param("kind") != "tx"
    stats = dict(events=0, earliest=None, latest=None, mined=0, incoming=0,
                 outgoing=0, sent=0, received=0)
    # Keep one page and one look-ahead row. Address and volume totals always
    # cover the same complete chain regardless of the visible page.
    rows = deque(maxlen=65 if live else 11)
    supply = work = 0
    for b in node.blocks:
        if b["height"] >= before and not (overview or summary):
            break
        supply += reward(b["height"])
        work += 1 << b["bits"]
        tx = b["tx"]
        sender = address(bytes.fromhex(tx["pub"])) if tx else None
        row = dict(
            height=b["height"],
            time=b["time"],
            miner=b["miner"],
            bits=b["bits"],
            work=work,
            supply=supply,
            hash=digest(prefix(b), b["nonce"]).hex(),
            txid=txid(tx) if tx else None,
            sender=sender,
            recipient=tx["to"] if tx else None,
            amount=tx["amount"] if tx else None,
        )
        if overview:
            totals["blocksDay"] += int(b["time"] > cutoff)
            if tx:
                totals["transfers"] += 1
                totals["latest"] = [row] + totals["latest"][:5]
                if b["time"] > cutoff:
                    totals["transfersDay"] += 1
                    totals["dayVolume"] += tx["amount"]
        if summary:
            sent = sender == q
            incoming = row["recipient"] == q
            mined = b["miner"] == q
            if sent or incoming or mined:
                stats["events"] += 1
                stats["earliest"] = stats["earliest"] or b["height"]
                stats["latest"] = b["height"]
                stats["mined"] += int(mined)
                stats["incoming"] += int(incoming)
                stats["outgoing"] += int(sent)
                if sent:
                    stats["sent"] += tx["amount"]
                if incoming:
                    stats["received"] += tx["amount"]
        if b["height"] >= before:
            continue
        if q:
            if q == row["txid"] and param("kind") != "address":
                rows.clear()
                rows.append(row)
                addresses = False
                break
            if addresses and param("kind") == "tx":
                continue
            if addresses:
                match = {"mined": (row["miner"],), "received": (row["recipient"],), "sent": (sender,)}
                if q not in match.get(param("role"), (sender, row["recipient"], row["miner"])):
                    continue
            elif q != row["hash"] and (len(q) > 14 or int(q) != row["height"]):
                continue
        elif param("view") == "transfers" and not tx:
            continue
        rows.append(row)
    if overview:
        totals["dayVolume"] = str(totals["dayVolume"])
        result["overview"] = totals
        if live:
            return {**result, "rows": list(reversed(rows))}
    if addresses and param("kind") != "tx":
        result["lookup"] = account(q)
        if summary:
            for field in ("sent", "received"):
                stats[field] = str(stats[field])
            result["lookup"]["stats"] = stats
    elif q and len(rows) == 1:
        result["block"] = node.blocks[rows[0]["height"] - 1]
    result.update(rows=list(reversed(rows))[:10], more=len(rows) > 10)
    return result


def serve(node, port, peers, web=False):
    from urllib.parse import urlsplit

    root = Path(__file__).resolve().parent
    assets = {
        "/": ("index.html", "text/html; charset=utf-8"),
        "/QBX-Core-Example.jsonl": ("QBX-Core-Example.jsonl", "application/x-ndjson"),
        "/app.js": ("app.js", "application/javascript; charset=utf-8"),
        "/sw.js": ("sw.js", "application/javascript; charset=utf-8"),
        "/offline.html": ("offline.html", "text/html; charset=utf-8"),
        "/offline.js": ("offline.js", "application/javascript; charset=utf-8"),
        "/draft.js": ("draft.js", "application/javascript; charset=utf-8"),
        "/signer.js": ("signer.js", "application/javascript; charset=utf-8"),
        "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json"),
        "/manifest-zh-CN.webmanifest": ("manifest-zh-CN.webmanifest", "application/manifest+json"),
        "/apple-touch-icon.png": ("apple-touch-icon.png", "image/png"),
        "/icon-192.png": ("icon-192.png", "image/png"),
        "/icon-512.png": ("icon-512.png", "image/png"),
        "/maskable-512.png": ("maskable-512.png", "image/png"),
        "/app.css": ("app.css", "text/css; charset=utf-8"),
        "/qbx-medallion.webp": ("qbx-medallion.webp", "image/webp"),
        "/favicon.svg": ("favicon.svg", "image/svg+xml"),
        "/QBX-Protocol-zh-CN.txt": (
            "QBX-Protocol-zh-CN.txt",
            "text/plain; charset=utf-8",
        ),
        "/QBX-Protocol.txt": ("QBX-Protocol.txt", "text/plain; charset=utf-8"),
    }
    if web:
        check((root / "web/index.html").is_file(), "Use the packaged node for --web")

    class Handler(BaseHTTPRequestHandler):
        def reply(self, obj, code=200, mime="application/json"):
            raw = encode(obj) if mime == "application/json" else obj
            self.send_response(code)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "same-origin")
            self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()")
            self.send_header(
                "Content-Security-Policy",
                "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; script-src-attr 'none'",
            )
            self.end_headers()
            self.wfile.write(raw)

        def allowed(self):
            host = self.headers.get("Host")
            origin = self.headers.get("Origin")
            return (
                host in (f"127.0.0.1:{port}", f"localhost:{port}")
                and (
                    not origin
                    or (
                        web
                        and origin == "http://" + host
                        and urlsplit(self.path).path == "/api/chain"
                    )
                )
                and self.headers.get("Sec-Fetch-Site")
                not in ("cross-site", "same-site")
            )

        def do_GET(self):
            if not self.allowed():
                return self.reply({"error": "local only"}, 403)
            url = urlsplit(self.path)
            if web and url.path in ("/api/peer-status", "/api/core-view"):
                # A fixed, read-only snapshot path. The standalone v5 package has none.
                snapshot = root / "web" / "peer-status.json"
                try:
                    if snapshot.is_symlink() or snapshot.stat().st_size > 131072:
                        raise ValueError()
                    view = json.loads(snapshot.read_text(encoding="utf-8"))
                    if not isinstance(view, dict):
                        raise ValueError()
                    report = view.get("report", view)
                    if (not isinstance(report, dict) or report.get("format") != "QBX-status-1" or
                            report.get("network") != "QBX-devnet-v6" or
                            not 0 <= time.time() - report["at"] <= 45):
                        raise ValueError()
                except (KeyError, TypeError, OSError, ValueError):
                    report = None
                if url.path == "/api/core-view":
                    current = report is not None and view.get("format") == "QBX-explorer-1"
                    return self.reply({"view": view if current else None})
                return self.reply({"report":report})
            if web and url.path in assets:
                filename, mime = assets[url.path]
                return self.reply((root / "web" / filename).read_bytes(), mime=mime)
            with node.lock:
                if web and url.path == "/api/chain":
                    try:
                        return self.reply(web_read(node, url.query))
                    except (ValueError, TypeError):
                        return self.reply({"error": "Invalid search"}, 400)
                if self.path == "/chain":
                    return self.reply(node.blocks)
                if self.path == "/status":
                    return self.reply(node.tip)
                if self.path.startswith("/balance/") and hexstr(self.path[9:], 64):
                    return self.reply(
                        node.accounts.get(self.path[9:], {"balance": 0, "nonce": 0})
                    )
                return self.reply({"error": "not found"}, 404)

        def do_POST(self):
            ui = web and urlsplit(self.path).path == "/api/chain"
            if (
                not self.allowed()
                or (not ui and self.path != "/block")
                or self.headers.get("X-QBX-Network") != CHAIN
                or self.headers.get_content_type() != "application/json"
            ):
                return self.reply({"error": "local only"}, 403)
            try:
                self.connection.settimeout(10)
                size = int(self.headers.get("Content-Length", "0"))
                check(0 < size <= 20000, "size")
                data = json.loads(self.rfile.read(size))
                tip = node.append(data)
                if ui:
                    self.reply(
                        {
                            "height": tip["height"],
                            "hash": tip["hash"],
                            "txid": txid(data["tx"]) if data["tx"] else None,
                        },
                        201,
                    )
                else:
                    self.reply(tip, 201)
            except (ValueError, TypeError, KeyError, RecursionError, TimeoutError):
                self.reply({"error": "Invalid block"}, 400)

    def background():
        while True:
            for peer in peers:
                try:
                    sync(node, peer.rstrip("/"))
                except (ValueError, TypeError, KeyError, OSError, RecursionError) as e:
                    print("Peer unavailable:", str(e)[:100], flush=True)
            time.sleep(10)

    http = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    if peers:
        threading.Thread(target=background, daemon=True).start()
    print(f"QBX testnet v5 on http://127.0.0.1:{port}", flush=True)
    http.serve_forever()


def units(value):
    check(re.fullmatch(r"(0|[1-9][0-9]{0,7})(\.[0-9]{1,8})?", value), "amount")
    whole, _, digits = value.partition(".")
    n = int(whole) * UNIT + int(digits.ljust(8, "0"))
    check(0 < n <= CAP, "amount")
    return n


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:3005")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("serve")
    p.add_argument("--port", type=int, default=3005)
    p.add_argument("--data", default="chain-v5.json")
    p.add_argument("--peer", action="append", default=[])
    p.add_argument(
        "--web",
        action="store_true",
        help="Serve the bundled wallet and explorer on loopback",
    )
    for cmd in ["wallet", "address", "check-address", "verify", "balance", "mine", "send", "export"]:
        p = sub.add_parser(cmd)
        p.add_argument("value")
        if cmd == "send":
            p.add_argument("to")
            p.add_argument("amount")
    p = sub.add_parser("extend")
    p.add_argument("snapshot")
    p.add_argument("miner")
    p.add_argument("output")
    sub.add_parser("status")
    x = parser.parse_args()
    u = x.url.rstrip("/")
    if x.cmd == "serve":
        return serve(Node(x.data), x.port, x.peer, x.web)
    if x.cmd == "wallet":
        password = getpass.getpass("New test wallet passphrase: ")
        check(password == getpass.getpass("Repeat: "), "passwords differ")
        print(wallet(x.value, password))
        return
    if x.cmd == "address":
        print(address(public(x.value)))
        return
    if x.cmd == "check-address":
        raw = read_address(x.value)
        result = dict(network=CHAIN, address=raw, checked=checked_address(raw),
                      checksumVerified=":" in x.value)
    elif x.cmd == "extend":
        blocks = load(x.snapshot)
        blocks.append(mine(validate(blocks)[0], read_address(x.miner)))
        result = validate(blocks)[0]
        raw = encode(blocks)
        check(len(raw) <= MAX, "snapshot limit")
        with open(x.output, "xb") as file:
            file.write(raw)
    elif x.cmd == "verify":
        result = validate(load(x.value))[0]
    elif x.cmd == "status":
        result = request(u + "/status")
    elif x.cmd == "balance":
        result = request(u + "/balance/" + read_address(x.value))
    elif x.cmd == "export":
        blocks = request(u + "/chain")
        result = validate(blocks)[0]
        with open(x.value, "xb") as file:
            file.write(encode(blocks))
    elif x.cmd == "mine":
        miner = read_address(x.value)
        result = request(u + "/block", mine(request(u + "/status"), miner))
    elif x.cmd == "send":
        x.to = read_address(x.to)
        a = address(public(x.value))
        check(hexstr(x.to, 64) and a != x.to, "recipient")
        amount = units(x.amount)
        state = request(u + "/balance/" + a)
        check(state["balance"] >= amount, "balance")
        t = sign(
            x.value,
            getpass.getpass("Test wallet passphrase: "),
            x.to,
            amount,
            state["nonce"],
        )
        verify(t)
        result = request(u + "/block", mine(request(u + "/status"), a, t))
        result["txid"] = txid(t)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (
        ValueError,
        OSError,
        KeyError,
        TypeError,
        subprocess.SubprocessError,
    ) as exc:
        raise SystemExit(str(exc))
