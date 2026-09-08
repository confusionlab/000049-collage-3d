import * as THREE from 'three';

export async function createCourtyard(scene, floor) {
  const group = new THREE.Group();
  group.name = 'Courtyard environment';
  const wallMap = await new THREE.TextureLoader().loadAsync('/environment/courtyard.png');
  wallMap.colorSpace = THREE.SRGBColorSpace;
  wallMap.repeat.set(1, .775);
  wallMap.offset.set(0, .225);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 4.4), new THREE.MeshBasicMaterial({map:wallMap}));
  wall.position.set(.6, 2.19, -2.05);
  group.add(wall);
  const wallShadow = new THREE.Mesh(wall.geometry, new THREE.ShadowMaterial({opacity:.23}));
  wallShadow.position.copy(wall.position);wallShadow.position.z+=.008;
  wallShadow.receiveShadow=true;group.add(wallShadow);

  const pavement = pavementTexture();
  pavement.wrapS=pavement.wrapT=THREE.RepeatWrapping;
  pavement.repeat.set(12,12);pavement.colorSpace=THREE.SRGBColorSpace;
  floor.geometry.dispose();floor.geometry=new THREE.PlaneGeometry(35,35);
  floor.material.dispose();
  floor.material=new THREE.MeshStandardMaterial({map:pavement,color:'#9b998e',roughness:1,bumpMap:pavement,bumpScale:.017});
  const stone=new THREE.MeshStandardMaterial({color:'#777467',roughness:1});
  for(let i=0;i<8;i++) {
    const curb=new THREE.Mesh(new THREE.BoxGeometry(1.01,.12,.24),stone);
    curb.position.set(-3.5+i,.05,-1.92);curb.castShadow=curb.receiveShadow=true;group.add(curb);
  }
  const pipeMat=new THREE.MeshStandardMaterial({color:'#504f41',roughness:.87,metalness:.2});
  const pipe=new THREE.Mesh(new THREE.CylinderGeometry(.038,.038,4.4,12),pipeMat);
  pipe.position.set(3.5,2.2,-1.95);pipe.castShadow=true;group.add(pipe);
  const pot=new THREE.Mesh(new THREE.CylinderGeometry(.18,.13,.28,18),new THREE.MeshStandardMaterial({color:'#79513e',roughness:1}));
  pot.position.set(-1.6,.14,-1.58);pot.castShadow=true;group.add(pot);
  const leafMat=new THREE.MeshStandardMaterial({color:'#46573b',roughness:1,side:THREE.DoubleSide});
  for(let i=0;i<35;i++) {
    const leaf=new THREE.Mesh(new THREE.SphereGeometry(.09,5,3),leafMat);
    const a=i*2.399;
    leaf.position.set(-1.6+Math.cos(a)*(.06+(i%5)*.035),.33+(i%8)*.07,-1.58+Math.sin(a)*.17);
    leaf.scale.set(.6,1.7,.18);leaf.rotation.set(Math.sin(a),a,Math.cos(a));leaf.castShadow=true;group.add(leaf);
  }
  scene.add(group);
  return group;
}

function pavementTexture() {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d');const image=ctx.createImageData(512,512);
  let seed=761;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let y=0;y<512;y++)for(let x=0;x<512;x++) {
    const index=(y*512+x)*4;
    const fine=(random()-.5)*37;
    const mottling=Math.sin(x*.043+Math.sin(y*.036))*5+Math.sin(y*.08+x*.03)*3;
    const grout=(x%256<2||y%256<2)?-19:0;
    const c=174+fine+mottling+grout;
    image.data.set([c,c-3,c-8,255],index);
  }
  ctx.putImageData(image,0,0);
  ctx.strokeStyle='#4f4c3d55';ctx.lineWidth=.7;
  for(let i=0;i<10;i++) {
    let x=random()*512,y=random()*512;ctx.beginPath();ctx.moveTo(x,y);
    for(let j=0;j<8;j++){x+=(random()-.5)*25;y+=random()*12;ctx.lineTo(x,y);}ctx.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}
