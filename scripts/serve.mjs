import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url));
const port=Number(process.argv[2]||4173);
const host=process.argv.find(arg=>arg.startsWith("--host="))?.slice(7)??"127.0.0.1";
const lan=host!=="127.0.0.1";
const gameDirectories=new Set(["src","assets","vendor"]);
const types={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".glb":"model/gltf-binary",".json":"application/json",".webmanifest":"application/manifest+json",".png":"image/png",".webp":"image/webp",".mp3":"audio/mpeg",".wav":"audio/wav",".md":"text/plain; charset=utf-8"};
const server=createServer(async (request,response)=>{
  if(!["GET","HEAD"].includes(request.method)){response.writeHead(405,{Allow:"GET, HEAD"}).end();return;}
  try{
    const pathname=decodeURIComponent(new URL(request.url,"http://127.0.0.1").pathname);
    if(lan&&pathname==="/health"){
      response.writeHead(200,{"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store"});
      response.end(request.method==="HEAD"?undefined:"巡航者局域网连接正常\n");
      console.log("局域网连接检查",request.socket.remoteAddress);
      return;
    }
    const file=path.resolve(root,"."+ (pathname==="/"?"/index.html":pathname));
    const relative=path.relative(root,file);
    if(relative===".."||relative.startsWith(".."+path.sep)||path.isAbsolute(relative)){response.writeHead(403).end();return;}
    const type=types[path.extname(file)];
    if(lan&&relative!=="index.html"&&(!gameDirectories.has(relative.split(path.sep)[0])||!type)){
      response.writeHead(404).end();return;
    }
    const info=await stat(file);
    if(!info.isFile()){response.writeHead(404).end();return;}
    response.writeHead(200,{"Content-Type":type||"application/octet-stream","Content-Length":info.size,"Cache-Control":"no-cache"});
    if(request.method==="HEAD"){response.end();return;}
    const stream=createReadStream(file);
    stream.on("error",()=>response.destroy());
    stream.pipe(response);
  }catch{if(!response.headersSent)response.writeHead(404);response.end();}
});
server.listen(port,host,()=>{
  const url="http://"+host+":"+server.address().port+"/"+(process.argv.includes("--uproot")?"?mode=uproot":"");
  console.log("巡航者已启动  "+url);
  if(process.platform==="win32"&&process.argv.includes("--open")){
    const browser=spawn("explorer.exe",[url],{windowsHide:true,stdio:"ignore",detached:true});
    browser.on("error",()=>console.log("请在浏览器中打开上方地址。"));
    browser.unref();
  }
});
