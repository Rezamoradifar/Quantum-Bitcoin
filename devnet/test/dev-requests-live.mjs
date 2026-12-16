/** Disposable live check for the exact displayed curl and SDK examples. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setEnvironmentData } from "node:worker_threads";
import { readExamples, developerCommands } from "../core/dev-requests.mjs";

const version=process.argv.includes("--contracts")?7:6;
setEnvironmentData("qbx-devnet",version);
const {cluster}=await import("../lab/test/cluster.mjs");
const {startApi}=await import("../lab/api.mjs");
const {PROFILE}=await import("../lab/protocol.mjs");
const net=await cluster(3);
let api;
const read=async(cmd,args)=>JSON.parse((await promisify(execFile)(cmd,args,{
  cwd:new URL("../lab/",import.meta.url),timeout:20000,encoding:"utf8"
})).stdout);
try {
  await net.start(1);
  await net.mine(1,"a".repeat(64));
  api=await startApi(net.dir(1));
  const port=Number(new URL(api.origin).port);
  let count=0;
  for (const [route] of readExamples) {
    if(route==="portfolio" && version===6) continue;
    const ex=developerCommands(version,PROFILE,route,port);
    assert.equal(ex.curl,"curl --noproxy '*' -fsS "+api.origin+ex.path);
    const http=await read("curl",["--noproxy","*","-fsS",api.origin+ex.path]);
    const sdk=await read(process.execPath,["--input-type=module","-e",ex.program]);
    for (const result of [http,sdk]) {
      assert.equal(result.network,ex.chain);
      for (const field of ex.fields) assert.ok(Object.hasOwn(result,field),route+": "+field);
    }
    if (!["status","overview"].includes(route)) assert.deepEqual(http,sdk);
    if(route==="status") assert.equal((await read(process.execPath,ex.read.split(" ").slice(1))).head.height,1);
    count++;
  }
  assert.equal(count,version===7?7:6);
  console.log(JSON.stringify({version,profile:PROFILE,curl:count,sdk:count,reader:true}));
} finally {
  await api?.close();
  await net.close();
}
