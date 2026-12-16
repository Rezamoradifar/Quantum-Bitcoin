import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readExamples, developerCommands } from "../core/dev-requests.mjs";

test("Developer guide matches the downloaded contract in eight Core environments", () => {
  const paths=JSON.parse(readFileSync("public/QBX-OpenAPI.json","utf8")).paths;
  assert.equal(Object.keys(paths).length,7);
  assert.deepEqual(readFileSync("public/QBX-OpenAPI.json"),readFileSync("lab/openapi.json"));
  assert.equal(readFileSync("public/QBX-Network-Rules.txt","utf8"),"\ufeff"+readFileSync("review/LAUNCH-CANDIDATE.md","utf8")+"\n---\n\n"+readFileSync("lab/NETWORK-RULES.md","utf8"));
  for (const version of [6,7]) for(const profile of ["standard","capacity","rapid","velocity"]) {
    for(const [route,method] of readExamples) {
      if(version===6 && route==="portfolio"){
        assert.throws(()=>developerCommands(version,profile,route));
        continue;
      }
      const ex=developerCommands(version,profile,route);
      const key=Object.keys(paths).find(x=>x.split("/")[2]===route);
      assert.equal(paths[key].get.operationId, method);
      assert.match(ex.start, /\/node1 48100$/);
      assert.ok(ex.curl.endsWith("http://127.0.0.1:48100"+ex.path));
      assert.ok(ex.sdk.includes('api.'+method+'('));
      assert.ok(ex.sdk.includes('"'+ex.chain+'"'));
      assert.equal(ex.rules,"QBX_PROFILE="+profile+" node network-rules.mjs "+version+" 210001");
    }
  }
  for(const args of [[7,"mainnet","tip"], [5,"standard","tip"],[7,"rapid","mine"],[7,"velocity","tip",0]])
    assert.throws(()=>developerCommands(...args));
});
