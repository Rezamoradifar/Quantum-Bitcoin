import {build} from "esbuild";
import {createRequire} from "node:module";
import {mkdtempSync, rmSync, readFileSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve, join} from "node:path";
import {execFileSync} from "node:child_process";
const dst=resolve(process.argv[2]);
const require=createRequire(import.meta.url);
const tmp=mkdtempSync(join(tmpdir(),"qbx-ssr-"));
const file=join(tmp,"app.cjs");
try {
  await build({
    absWorkingDir:import.meta.dirname, outfile:file,
    stdin:{contents:`import {createElement} from "react";
    import {renderToStaticMarkup} from "react-dom/server";
    import {App} from "../site.jsx";
    export const view=()=>renderToStaticMarkup(createElement(App));`,resolveDir:import.meta.dirname},
    bundle:true,format:"cjs",platform:"node",jsx:"automatic",
    define:{"process.env.NODE_ENV":'"production"'}
  });
  const source=readFileSync(join(dst,"index.html"),"utf8");
  for (const host of ["qbxchain.org","docs.qbxchain.org","qbx.network","wallet.qbxchain.org","mine.qbxchain.org"]){
    for (const lang of ["en","zh"]){
      globalThis.location=new URL("https://"+host+"/"+(lang==="en"?"":"?lang=zh-CN"));
      delete require.cache[file];
      const html=require(file).view();
      if(!html.includes("<h1")||html.includes("Owner access")) throw Error("Public render failed");
      writeFileSync(join(dst,host+"-"+lang+".html"),source.replace('<div id="root"></div>',()=>'<div id="root">'+html+'</div>'));
    }
  }
  execFileSync("python3",[join(import.meta.dirname,"metadata.py"),dst]);
} finally {
  delete globalThis.location;
  rmSync(tmp,{recursive:true,force:true});
}
