// Fixed examples. The website never connects to a visitor's local node.
const sample = "0".repeat(64);
export const readExamples = [
  ["status","status",null,["network","head","peers","pending","resources"]],
  ["tip","tip",null,["network","height","id","work","supply"]],
  ["overview","overview",null,["head","blocks","ids"]],
  ["blocks","block",1,["hash","height","prev","root","ids"]],
  ["balances","balance",sample,["checked","balance","spendable","nonce","next"]],
  ["receipts","receipt",sample,["id","state"]],
  ["portfolio","portfolio",sample,["checked","hash","entries","next"]],
];
export function developerCommands(version, profile, route, port=48100) {
  const example = readExamples.find(row=>row[0]===route);
  if (![6,7].includes(version) || !["standard","capacity","rapid","velocity"].includes(profile)
      || !Number.isInteger(port) || port < 1 || port > 65535 ||
      !example || (route==="portfolio" && version!==7)) throw Error("invalid_example");
  const [,method,value,fields] = example;
  const path = "/v1/" + route + (value == null ? "" : "/" + value);
  const origin = "http://127.0.0.1:" + port;
  const chain = "QBX-devnet-v" + version + (profile==="standard" ? "" : "-"+profile);
  const dir = version===7 ? "demo" : profile==="standard" ? "cluster" : profile+"6";
  const prefix = "QBX_PROFILE="+profile+" ";
  const program = [
    'import {createClient} from "./client.mjs"',
    'const api = createClient("'+origin+'")',
    'const data = await api.' + method + '(' + (value==null?"":JSON.stringify(value)) + ')',
    'if (data.network !== "' + chain + '") throw Error("network_mismatch")',
    'console.log(JSON.stringify(data))'
  ].join("\n");
  return {chain, path, fields, program,
    start:prefix+"node api.mjs "+version+" "+dir+"/node1 "+port,
    read:"node examples/read-core.mjs "+port+" "+version+" "+profile,
    rules:prefix+"node network-rules.mjs "+version+" 210001",
    curl:"curl --noproxy '*' -fsS "+origin+path,
    sdk:"node --input-type=module <<'JS'\n"+program+"\nJS",
  };
}
