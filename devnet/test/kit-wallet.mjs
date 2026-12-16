/** Run via QBX-Lab.zip --verify, cwd = freshly verified Node 0.5 kit.
 * No browser runtime, development dependencies, network or wallet files.
 * All test material is generated here and never read from a user's wallet. */
import assert from "node:assert/strict";
import { createCipheriv, createHash, createPrivateKey, createPublicKey, pbkdf2Sync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const load = name => import(pathToFileURL(resolve("web",name)).href);
const { rehearseRecovery, recoverBackup, reviewOffline, signOffline } = await load("signer.js");
const { makeDraft } = await load("draft.js");
assert.equal(await rehearseRecovery(),true);
const network="QBX-testnet-v5", version="QBX-v5-AES256GCM-PBKDF2SHA256-600000";
const file = obj => new Blob([JSON.stringify(obj)]);
const password = randomBytes(32).toString("hex");
function temporaryBackup() {
  // Native ML-DSA-87 public key and encrypted fixture independent of the JS vault.
  const salt=randomBytes(16), iv=randomBytes(12);
  const der=Buffer.concat([Buffer.from("3034020100300b060960864801650304031304228020","hex"),randomBytes(32)]);
  const aes=pbkdf2Sync(password,salt,600000,32,"sha256");
  try {
    const key=createPrivateKey({key:der,format:"der",type:"pkcs8"});
    const pub=createPublicKey(key).export({format:"der",type:"spki"}).subarray(-2592);
    const address=createHash("sha3-256").update(pub).digest("hex");
    const cipher=createCipheriv("aes-256-gcm",aes,iv);
    cipher.setAAD(Buffer.from([version,network,address].join(":")));
    const ciphertext=Buffer.concat([cipher.update(der.subarray(-32)),cipher.final(),cipher.getAuthTag()]);
    return {version,address,salt:salt.toString("hex"),iv:iv.toString("hex"),ciphertext:ciphertext.toString("hex")};
  } finally { der.fill(0); aes.fill(0); }
}
const fixture=temporaryBackup();
await assert.rejects(recoverBackup(file(fixture),password+"!"), /Incorrect password/);
const backup=await recoverBackup(file(fixture),password);
const to=randomBytes(32).toString("hex");
const draft=await makeDraft(network.toLowerCase()+":"+to,"1.25");
const review=await reviewOffline(backup,file(draft),"7");
const tx=await signOffline(backup,password,review);
assert.equal(tx.to,to);
assert.equal(tx.nonce,7);
assert.equal(tx.amount,125000000);
const check=spawnSync("python3",["-B","-c",`
import json,sys,qbx
tx,source=json.load(sys.stdin)
def confirm():
    if qbx.verify(tx)!=source:
        raise ValueError("Unexpected sender")
confirm()
for edit in [dict(amount=tx["amount"]+1),dict(nonce=tx["nonce"]+1),
             dict(to="f"*64),dict(sig=("0" if tx["sig"][0]!="0" else "1")+tx["sig"][1:])]:
    try:
        qbx.verify({**tx,**edit})
    except ValueError as exc:
        if not str(exc).startswith("OpenSSL failed"):
            raise
    else:
        raise ValueError("Altered transfer accepted")
confirm()
print("ok")
`],{input:JSON.stringify([tx,fixture.address]),encoding:"utf8",timeout:30000});
assert.equal(check.status,0,check.stderr);
assert.equal(check.stdout.trim(),"ok");
console.log("PASS / 通过 · Web 0.5 · ML-DSA-87 · OpenSSL · 4 rejected edits / 拒绝四种篡改");
