/** Verify real kit contents using only a temporary signer. No key is persisted. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = join(import.meta.dirname,"..");
const run = (args,profile="standard",input) => JSON.parse(execFileSync(process.execPath,
  [join(root,"lab/release-check.mjs"),...args],{env:{...process.env,QBX_PROFILE:profile},
    input,timeout:30000,encoding:"utf8"}));
for (const v of ["6","7"]) {
  const temp=mkdtempSync(join(tmpdir(),"qbx-verify-kit-"));
  try {
    const stem = "QBX-Core-0."+v+".0";
    const path = join(root,"public",stem);
    const kit = join(temp,stem);
    assert.equal(createHash("sha256").update(readFileSync(path+".zip")).digest("hex"),
      readFileSync(path+".sha256","utf8").split(" ")[0]);
    execFileSync("python3",["-m","zipfile","-e",path+".zip",temp]);
    const pub=join(temp,"signer.pub"), sig=join(temp,"detached.sig");
    const {publicKey, privateKey}=generateKeyPairSync("ml-dsa-87");
    writeFileSync(pub,publicKey.export({format:"pem",type:"spki"}),{mode:0o600,flag:"wx"});
    const key=Buffer.from(privateKey.export({format:"pem",type:"pkcs8"}));
    let signed;
    try {
      signed=run(["sign",kit,sig],"standard",key);
    } finally { key.fill(0); }
    const verified=run(["verify",kit,pub,sig]);
    assert.equal(signed.manifestSha256,verified.manifestSha256);
    for(const profile of ["standard","capacity","rapid","velocity"]){
      const report=run(["gate",v,kit,pub,sig],profile);
      assert.equal(report.privateChecksPassed,true);
      assert.equal(report.mainnetReady,false);
      assert.equal(report.publicSpkiSha256,signed.publicSpkiSha256);
      assert.equal(report.manifestSha256,verified.manifestSha256);
      assert(Object.values(report.evidence).every(e=>e.status==="missing"));
      const {chain,genesis,algorithm,maxTx,fileCount,manifestSha256,mainnetReady}=report;
      console.log(JSON.stringify({chain,genesis,algorithm,maxTx,fileCount,manifestSha256,
        signer:"disposable",mainnetReady}));
    }
  } finally { rmSync(temp,{recursive:true,force:true}); }
}
