/** Offline provisioning drill. Use --package for ZIPs and --contracts for v7.
 * No listeners or outbound connections. The IPs exist only in temp files.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createSecureContext } from "node:tls";
import { setEnvironmentData } from "node:worker_threads";

const version = process.argv.includes("--contracts") ? 7 : 6;
const packaged = process.argv.includes("--package");
if (version === 7) setEnvironmentData("qbx-devnet", 7);
const work = mkdtempSync(join(tmpdir(), "qbx-offline-"));
const root = join(import.meta.dirname, "..");
try {
  let dir = join(root, "lab");
  if (packaged) {
    const stem = "QBX-Core-0." + version + ".0";
    const path = join(root, "public", stem);
    assert.equal(
      createHash("sha256")
        .update(readFileSync(path + ".zip"))
        .digest("hex"),
      readFileSync(path + ".sha256", "utf8").split(" ")[0],
    );
    execFileSync("python3", ["-m", "zipfile", "-e", path + ".zip", work]);
    dir = join(work, stem);
  }
  const { loadConfig } = await import(
    pathToFileURL(join(dir, "identity.mjs")).href
  );
  const cli = (...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [join(dir, "qbx" + version + ".mjs"), ...args],
        {
          cwd: work,
          env: { ...process.env, TMPDIR: work },
          timeout: 60000,
          encoding: "utf8",
        },
      ),
    );
  const status = cli("doctor");
  assert.equal(status.network, "QBX-devnet-v" + version);
  assert.equal(status.signVerify, "ML-DSA-87 OK");
  const count = 16,
    port = version === 7 ? 47100 : 46100;
  const hosts = Array.from({ length: count }, (_, i) => "10.40.0." + (11 + i));
  writeFileSync(join(work, "hosts.json"), JSON.stringify(hosts), {
    flag: "wx",
  });
  const roster = join(work, "roster");
  cli("init", roster, String(count), String(port), "discovery", "hosts.json");
  assert.ok(!readdirSync(work).some((n) => n.startsWith("qbx-ca-")));
  const pins = new Set();
  let first;
  for (let i = 0; i < count; i++) {
    const name = "node" + (i + 1),
      stage = join(work, "host-" + i);
    mkdirSync(stage, { mode: 0o700 });
    renameSync(join(roster, name), join(stage, "peer"));
  }
  assert.deepEqual(readdirSync(roster), []);
  for (let i = 0; i < count; i++) {
    const name = "node" + (i + 1),
      path = join(work, "host-" + i, "peer");
    assert.deepEqual(readdirSync(path).sort(), [
      "ca.pem",
      "config.json",
      "transport.key",
      "transport.pem",
    ]);
    for (const entry of [
      path,
      join(path, "transport.key"),
      join(path, "config.json"),
    ])
      assert.equal(statSync(entry).mode & 0o077, 0);
    const c = loadConfig(path);
    assert.equal(c.id, name);
    assert.equal(c.network, status.network);
    assert.equal(c.genesis, status.genesis);
    assert.equal(c.discover, true);
    assert.deepEqual(c.seeds, i ? ["node" + i] : []);
    assert.equal(c.peers[name].host, hosts[i]);
    assert.equal(c.peers[name].port, port + i);
    assert.equal(Object.keys(c.peers).length, count);
    first ??= c;
    assert.deepEqual(c.peers, first.peers);
    assert.ok(c.tls.ca.equals(first.tls.ca));
    const cert = new X509Certificate(c.tls.cert);
    assert.ok(cert.verify(new X509Certificate(c.tls.ca).publicKey));
    assert.equal(cert.subject, "CN=" + name);
    pins.add(cert.fingerprint256);
    createSecureContext(c.tls);
  }
  assert.equal(pins.size, count);
  console.log(
    JSON.stringify({
      version,
      packaged,
      count,
      distinctPins: pins.size,
      isolated: true,
      listeners: 0,
    }),
  );
} finally {
  rmSync(work, { force: true, recursive: true });
}
