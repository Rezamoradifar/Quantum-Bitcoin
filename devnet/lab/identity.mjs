import { execFileSync } from "node:child_process";
import {
  generateKeyPairSync,
  createPrivateKey,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  X509Certificate,
} from "node:crypto";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createSecureContext } from "node:tls";
import { isIP } from "node:net";
import {
  CHAIN,
  GENESIS,
  check,
  hex,
  nat,
  addr,
  pubkey,
  encode,
} from "./protocol.mjs";

const data = (file) => JSON.parse(readFileSync(file, "utf8"));
const put = (file, obj) =>
  writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
const certPin = (cert) => new X509Certificate(cert).fingerprint256;
export const folder = (base, i) => join(base, "node" + i);
function kdf(password, salt) {
  check(
    typeof password === "string" &&
      password.trim().length >= 12 &&
      password.length <= 256,
    "passphrase length 12–256",
  );
  return scryptSync(password.normalize("NFC"), salt, 32, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}
export function newWallet(file, password) {
  const { privateKey, publicKey } = generateKeyPairSync("ml-dsa-87");
  const address = addr(pubkey(publicKey)),
    salt = randomBytes(16),
    iv = randomBytes(12);
  const key = kdf(password, salt),
    raw = privateKey.export({ type: "pkcs8", format: "der" });
  try {
    const c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(encode([CHAIN, 1, address]));
    const box = Buffer.concat([c.update(raw), c.final()]);
    put(file, {
      v: 1,
      network: CHAIN,
      address,
      salt: salt.toString("hex"),
      iv: iv.toString("hex"),
      box: box.toString("hex"),
      tag: c.getAuthTag().toString("hex"),
    });
    return address;
  } finally {
    key.fill(0);
    raw.fill(0);
  }
}
export function walletAddress(file) {
  const v = data(file);
  check(
    v.network === CHAIN && v.v === 1 && hex(v.address, 64),
    "wallet format",
  );
  return v.address;
}
export function unlock(file, password) {
  const v = data(file);
  check(
    v.network === CHAIN &&
      v.v === 1 &&
      hex(v.address, 64) &&
      hex(v.salt, 32) &&
      hex(v.iv, 24) &&
      hex(v.tag, 32) &&
      typeof v.box === "string" &&
      v.box.length <= 20000 &&
      hex(v.box, v.box.length) &&
      v.box.length % 2 === 0,
    "wallet format",
  );
  const key = kdf(password, Buffer.from(v.salt, "hex"));
  let raw;
  try {
    const c = createDecipheriv("aes-256-gcm", key, Buffer.from(v.iv, "hex"));
    c.setAAD(encode([CHAIN, 1, v.address]));
    c.setAuthTag(Buffer.from(v.tag, "hex"));
    raw = c.update(Buffer.from(v.box, "hex"));
    c.final();
    const priv = createPrivateKey({ key: raw, format: "der", type: "pkcs8" });
    check(addr(pubkey(priv)) === v.address, "address mismatch");
    return priv;
  } catch {
    throw Error("passphrase or wallet mismatch");
  } finally {
    key.fill(0);
    raw?.fill(0);
  }
}
// A closed roster contains only identities issued for this test. Never export the CA key.
const privateIP = (host) =>
  typeof host === "string" &&
  isIP(host) === 4 &&
  /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(host);
export const HYBRID_GROUP = "X25519MLKEM768";
function transportMode(mode) {
  check(["standard", "hybrid"].includes(mode), "QBX_TRANSPORT must be standard or hybrid / 传输模式无效");
  return mode;
}
// A single TLS group on both ends. Never retry a failed setup with a different suite.
export function transportOK(socket, cfg, outbound) {
  return socket.authorized && socket.getProtocol() === "TLSv1.3" &&
    (cfg.transport !== "hybrid" ||
      (socket.getPeerX509Certificate()?.publicKey.asymmetricKeyType === "ml-dsa-87" &&
       (!outbound || socket.getEphemeralKeyInfo()?.name === HYBRID_GROUP)));
}
export function init(
  base,
  count = 3,
  first = 46100,
  topology = "discovery",
  hosts,
) {
  check(
    nat(count) &&
      count >= 2 &&
      count <= 16 &&
      nat(first) &&
      first >= 1024 &&
      first + count - 1 <= 65535,
    "cluster size/port",
  );
  check(["line", "discovery", "isolated"].includes(topology), "topology");
  if (hosts === undefined) hosts = Array(count).fill("127.0.0.1");
  check(
    Array.isArray(hosts) && hosts.length === count && hosts.every(privateIP),
    "one private IPv4 address per node",
  );
  const transport = transportMode(process.env.QBX_TRANSPORT ?? "standard");
  const hybrid = transport === "hybrid";
  if (hybrid) createSecureContext({ minVersion: "TLSv1.3", ecdhCurve: HYBRID_GROUP });
  const algorithm = hybrid ? ["ML-DSA-87"] : ["ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"];
  mkdirSync(base, { mode: 0o700 });
  const ca = mkdtempSync(join(tmpdir(), "qbx-ca-"));
  function ossl(...args) {
    execFileSync("openssl", args, { cwd: ca, stdio: "pipe", timeout: 15000 });
  }
  try {
    ossl(
      "req",
      "-new",
      "-x509",
      "-newkey",
      ...algorithm,
      "-nodes",
      "-days",
      "30",
      "-keyout",
      "ca.key",
      "-out",
      "ca.pem",
      "-subj",
      "/CN=QBX-Devnet-Lab",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
    );
    const peers = {};
    writeFileSync(
      join(ca, "usage"),
      "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth,serverAuth\n",
    );
    for (let i = 1; i <= count; i++) {
      const name = "node" + i,
        dir = resolve(base, name),
        key = join(dir, "transport.key"),
        cert = join(dir, "transport.pem");
      mkdirSync(dir, { mode: 0o700 });
      ossl(
        "req",
        "-new",
        "-newkey",
        ...algorithm,
        "-nodes",
        "-keyout",
        key,
        "-out",
        "req.csr",
        "-subj",
        "/CN=" + name,
      );
      ossl(
        "x509",
        "-req",
        "-in",
        "req.csr",
        "-CA",
        "ca.pem",
        "-CAkey",
        "ca.key",
        "-set_serial",
        String(i),
        "-days",
        "30",
        "-out",
        cert,
        "-extfile",
        "usage",
      );
      writeFileSync(join(dir, "ca.pem"), readFileSync(join(ca, "ca.pem")));
      peers[name] = {
        host: hosts[i - 1],
        port: first + i - 1,
        pin: certPin(readFileSync(cert)),
      };
    }
    for (let i = 1; i <= count; i++) {
      const id = "node" + i;
      const seeds =
        topology === "isolated" ? [] : [...(i > 1 ? ["node" + (i - 1)] : [])];
      put(join(base, id, "config.json"), {
        network: CHAIN,
        genesis: GENESIS.id,
        ...(hybrid ? { transport } : {}),
        id,
        peers,
        seeds,
        discover: topology === "discovery",
      });
    }
  } finally {
    rmSync(ca, { recursive: true, force: true });
  }
  return { network: CHAIN, count, first, topology, ...(hybrid ? { transport } : {}) };
}
export function loadConfig(dir) {
  const config = data(join(dir, "config.json"));
  const { network, genesis, id, peers, seeds, discover } = config;
  check(
    network === CHAIN &&
      genesis === GENESIS.id &&
      typeof discover === "boolean",
    "config network",
  );
  const names = Object.keys(peers);
  check(
    names.length >= 2 &&
      names.length <= 16 &&
      names.includes(id) &&
      Array.isArray(seeds) &&
      seeds.every((n) => n !== id && names.includes(n)),
    "roster",
  );
  const pins = new Set();
  for (const n of names) {
    const { host, port, pin } = peers[n];
    check(
      /^node[1-9][0-9]?$/.test(n) &&
        privateIP(host) &&
        nat(port) &&
        port >= 1024 &&
        port <= 65535,
      "private endpoint",
    );
    check(
      !pins.has(pin) && /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(pin),
      "roster certificate",
    );
    pins.add(pin);
  }
  const transport = transportMode(config.transport === undefined ? "standard" : config.transport);
  if (process.env.QBX_TRANSPORT !== undefined)
    check(transportMode(process.env.QBX_TRANSPORT) === transport, "transport profile mismatch / 传输模式不匹配");
  const tls = {
    key: readFileSync(join(dir, "transport.key")),
    cert: readFileSync(join(dir, "transport.pem")),
    ca: readFileSync(join(dir, "ca.pem")),
    minVersion: "TLSv1.3",
    rejectUnauthorized: true,
  };
  check(certPin(tls.cert) === peers[id].pin, "node identity");
  const hybrid = transport === "hybrid";
  const expected = hybrid ? "ml-dsa-87" : "ec";
  for (const pem of [tls.ca, tls.cert])
    check(new X509Certificate(pem).publicKey.asymmetricKeyType === expected,
      "certificate profile mismatch / 证书模式不匹配");
  if (hybrid) tls.ecdhCurve = HYBRID_GROUP;
  return { ...config, transport, tls };
}
