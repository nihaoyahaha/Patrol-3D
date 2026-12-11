import {writeFile,mkdir} from "node:fs/promises";
import {GLTFExporter} from "../vendor/three/addons/exporters/GLTFExporter.js";
import {buildLibrary,fighterParts,kaijuParts,assembleKaiju} from "../src/models.js";
import {createSimulation} from "../src/simulation.js";

if(!globalThis.FileReader){
  globalThis.FileReader=class {
    readAsArrayBuffer(blob){
      blob.arrayBuffer().then(result=>{this.result=result;this.onloadend?.();}).catch(error=>this.onerror?.(error));
    }
  };
}
const folder=new URL("../assets/",import.meta.url);
await mkdir(folder,{recursive:true});
const fighter=fighterParts(),kaiju=kaijuParts();
const sim=createSimulation(()=>0);
sim.titan.base=[0,0,0];sim.titan.yaw=0;sim.resetTitanGait();sim.poseTitan();
const kaijuLayout=sim.titan.rig.list;
await writeFile(new URL("../blender/blueprints.json",import.meta.url),JSON.stringify({fighter,kaiju,kaijuLayout}));
for(const [file,name,parts] of [["fighter","Fighter",fighter],["kaiju","KaijuLibrary",kaiju]]){
  const scene=file==="kaiju"?assembleKaiju(parts,kaijuLayout):buildLibrary(name,parts);
  scene.userData.pipeline="Three.js procedural asset";
  const data=await new GLTFExporter().parseAsync(scene,{binary:true});
  await writeFile(new URL(file+".glb",folder),new Uint8Array(data));
  console.log("已导出 "+file+".glb");
}
