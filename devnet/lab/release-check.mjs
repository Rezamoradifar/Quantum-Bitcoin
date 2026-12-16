#!/usr/bin/env node
// Run from a trusted checkout. Verification never executes files from the inspected kit.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync, readdirSync, lstatSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { setEnvironmentData } from "node:worker_threads";

const context = Buffer.from("QBX-private-release/SHA256SUMS/v1");
const digest = data => createHash("sha256").update(data).digest("hex");
const usage = "node release-check.mjs spec 6|7 | sign KIT SIG | verify KIT PUB SIG | gate 6|7 KIT PUB SIG [EVIDENCE]";
class CheckError extends Error {}
function requireCheck(ok, message) {
  if (!ok) throw new CheckError(message);
}
function read(path, max = 16 * 1024 * 1024) {
  const stat = lstatSync(path);
  requireCheck(stat.isFile() && stat.size > 0 && stat.size <= max, "Invalid file / 文件无效");
  return readFileSync(path);
}
function directory(path) {
  requireCheck(lstatSync(path).isDirectory(), "Expected a directory / 需要目录");
  return realpathSync(path);
}
function external(root, path) {
  const name = join(realpathSync(dirname(path)), basename(path));
  const rel = relative(root, name);
  requireCheck(rel.startsWith(".." + sep) || isAbsolute(rel),
    "Keep keys and signatures outside the kit / 密钥和签名必须保存在软件包之外");
  return name;
}

// Match both ZIP builders' exact UTF-8 bytes, including the final LF.
function inspect(root, bytes) {
  const text = bytes.toString("utf8");
  requireCheck(text.endsWith("\n"), "Incomplete SHA256SUMS / 校验清单不完整");
  const files = new Map(), dirs = new Set([""]);
  for (const line of text.slice(0, -1).split("\n")) {
    const m = /^([a-f0-9]{64})  ([a-zA-Z0-9_@.-]+(?:\/[a-zA-Z0-9_@.-]+)*)$/.exec(line);
    requireCheck(m && m[2].length <= 512 && !files.has(m[2]) && m[2] !== "SHA256SUMS" &&
      m[2].split("/").every(part => part !== "." && part !== ".."),
      "Invalid SHA256SUMS entry / 校验清单条目无效");
    files.set(m[2], m[1]);
    let dir = dirname(m[2]);
    while (dir !== ".") { dirs.add(dir.split(sep).join("/")); dir = dirname(dir); }
  }
  let matched = 0;
  function walk(dir) {
    for (const item of readdirSync(join(root, dir), {withFileTypes:true})) {
      const name = dir ? dir + "/" + item.name : item.name;
      if (name === "SHA256SUMS") continue;
      if (item.isDirectory() && dirs.has(name)) walk(name);
      else {
        requireCheck(item.isFile() && files.has(name), "Unexpected entry / 发现清单外的文件或链接");
        requireCheck(digest(read(join(root, name))) === files.get(name), "Checksum mismatch / 校验和不匹配");
        matched++;
      }
    }
  }
  walk("");
  requireCheck(matched === files.size, "Missing file / 缺少文件");
  return files;
}

function checkRelease(action, kit, pub, sig) {
  const root = directory(kit);
  const target = external(root, sig);
  const manifest = read(join(root, "SHA256SUMS"), 256 * 1024);
  let key, files;
  if (action === "sign") {
    files = inspect(root, manifest);
    requireCheck(!process.stdin.isTTY, "Pipe a test key through stdin / 请通过标准输入传入测试密钥");
    const pem = readFileSync(0);
    let secret;
    try {
      secret = createPrivateKey(pem);
    } finally { pem.fill(0); }
    requireCheck(secret.asymmetricKeyType === "ml-dsa-87", "Expected ML-DSA-87 / 需要 ML-DSA-87");
    key = createPublicKey(secret);
    const signature = sign(null, manifest, {key:secret, context});
    requireCheck(verify(null, manifest, {key, context}, signature), "Signing failed / 签名失败");
    writeFileSync(target, signature, {flag:"wx", mode:0o600});
  } else {
    const pem = read(external(root, pub), 16384).toString("utf8").replaceAll("\r\n", "\n").trim();
    requireCheck(pem.startsWith("-----BEGIN PUBLIC KEY-----"), "Expected SPKI public key / 需要 SPKI 公钥");
    key = createPublicKey(pem);
    requireCheck(key.asymmetricKeyType === "ml-dsa-87" &&
      key.export({type:"spki", format:"pem"}).trim() === pem,
      "Expected ML-DSA-87 SPKI / 需要 ML-DSA-87 SPKI 公钥");
    const signature = read(target, 4627);
    requireCheck(signature.length === 4627 && verify(null, manifest, {key, context}, signature),
      "Signature mismatch / 签名不匹配");
    files = inspect(root, manifest);
  }
  return {files, result:{
    manifestSha256:digest(manifest), publicSpkiSha256:digest(key.export({type:"spki", format:"der"})),
    fileCount:files.size, algorithm:"ML-DSA-87", context:context.toString(),
  }};
}

// Independent policy for the eight supported private genesis configurations.
async function spec(network) {
  requireCheck(network === "6" || network === "7", usage);
  setEnvironmentData("qbx-devnet", Number(network));
  const p = await import("./protocol.mjs");
  const profile = process.env.QBX_PROFILE ?? "standard";
  const large = ["capacity","rapid","velocity"].includes(profile);
  const chain = "QBX-devnet-v" + network + (large ? "-" + profile : "");
  const [spacing, future] = profile === "velocity" ? [10, 2] : profile === "rapid" ? [30, 6] : [600, 120];
  const maxTx = large ? 64 : 32, maxBytes = (large ? 960 : 480) * 1024;
  const unit = 100000000n, cap = 21000000n * unit, period = 210000;
  const parts = [chain, "genesis", 1, Number(cap), period, Number(50n * unit), 16, spacing, future,
    12, 10, 16, maxTx, maxBytes, "ML-DSA-87", "SHA3-512",
    ...(network === "7" ? ["QBX-VM1", "fees-1"] : [])];
  const genesis = createHash("sha3-512").update(JSON.stringify(parts)).digest("hex");
  requireCheck(["standard","capacity","rapid","velocity"].includes(profile) && p.PROFILE === profile &&
    p.CHAIN === chain && p.V7 === (network === "7") && p.VERSION === 1 &&
    p.UNIT === Number(unit) && p.CAP === Number(cap) && p.PERIOD === period &&
    p.WINDOW === 16 && p.SPACING === spacing && p.FUTURE === future && p.MAX_POOL === 256 &&
    p.MAX_TX === maxTx && p.MAX_BLOCK === maxBytes && p.GENESIS.id === genesis &&
    p.GENESIS.height === 0 && p.GENESIS.supply === 0 && p.GENESIS.work === 0 &&
    p.GENESIS.time === 0 && p.GENESIS.windowStart === 0 &&
    p.GENESIS.bits === 12 && p.GENESIS.next === 12, "Consensus mismatch / 共识参数不匹配");
  const eras = [];
  let height = 1, issued = 0n;
  for (let reward = 50n * unit; reward > 0n; reward /= 2n) {
    const last = height + period - 1;
    eras.push({first:height, last, rewardAtoms:String(reward)});
    for (; height <= last; height++)
      requireCheck(p.subsidy(height) === Number(reward), "Reward mismatch / 区块奖励不匹配");
    issued += reward * BigInt(period);
    requireCheck(issued <= cap, "Supply exceeds cap / 发行量超出上限");
  }
  for (const h of [height, height + period, 40 * period + 1, Number.MAX_SAFE_INTEGER])
    requireCheck(p.subsidy(h) === 0, "Unexpected issuance / 发现计划外发行");
  return {
    chain, profile, genesis, version:p.VERSION, maxTx, maxBytes,
    adjustmentWindow:p.WINDOW, spacingSeconds:p.SPACING, futureSeconds:p.FUTURE,
    unitsPerCoin:String(unit), capAtoms:String(cap), scheduledAtoms:String(issued),
    unissuedAtoms:String(cap - issued), firstZeroRewardHeight:height, eras,
  };
}

// A receipt records bytes for review. It can never authorize a public network.
function evidence(folder, genesis, manifest) {
  const reviews = {};
  let base;
  if (folder) {
    const chainDir = directory(join(directory(folder), genesis));
    base = directory(join(chainDir, manifest));
  }
  for (const name of ["independent-audit", "key-custody", "operator-diversity",
    "load-and-recovery", "upgrade-governance"]) {
    const path = base && join(base, name + ".md");
    try {
      reviews[name] = path ? {status:"unreviewed", sha256:digest(read(path))} : {status:"missing"};
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      reviews[name] = {status:"missing"};
    }
  }
  return reviews;
}

async function main([action, ...args]) {
  const result = {action, scope:"private-devnet", mainnetReady:false};
  if (action === "spec" && args.length === 1) return {...result, ...await spec(args[0])};
  if (action === "sign" && args.length === 2)
    return {...result, ...checkRelease(action, args[0], null, args[1]).result};
  if (action === "verify" && args.length === 3)
    return {...result, ...checkRelease(action, ...args).result};
  if (action === "gate" && [4,5].includes(args.length)) {
    const [network, kit, pub, sig, folder] = args;
    const release = checkRelease("verify", kit, pub, sig);
    requireCheck((network === "7") === release.files.has("qbx7.mjs"), "Wrong kit / 软件包版本错误");
    const policy = await spec(network);
    const modules = ["protocol.mjs", "vm.mjs", "ledger.mjs", "peer.mjs", "identity.mjs", "qbx6.mjs"];
    if (network === "7") modules.push("qbx7.mjs");
    for (const file of modules) {
      requireCheck(release.files.has(file) && release.files.get(file) === digest(read(join(import.meta.dirname, file))),
        "Kit differs from trusted code / 软件包与可信代码不一致");
    }
    return {...result, ...release.result, ...policy, privateChecksPassed:true,
      evidence:evidence(folder, policy.genesis, release.result.manifestSha256)};
  }
  throw new CheckError(usage);
}
try {
  console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error instanceof CheckError ? error.message : "Release check failed / 发行检查失败");
  process.exitCode = 1;
}
