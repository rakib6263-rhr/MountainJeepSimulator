import './style.css';
import * as THREE from 'three';

const $ = (s) => document.querySelector(s);
const screens = [...document.querySelectorAll('.screen')];
const showScreen = (id) => screens.forEach((s) => s.classList.toggle('active', s.id === id));
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const savedText=localStorage.getItem('hillTrailsSave');
let saved={};
if(savedText){
  try{
    const parsed=JSON.parse(savedText);
    if(parsed&&typeof parsed==='object')saved=parsed;
  }catch(error){console.warn('Saved progress is invalid and will be ignored.',error);}
}
const vehicles = [
  { name: 'Ridge Runner', type: 'TRAIL JEEP · 4×4', desc: 'A dependable trail companion built for the steep way up.', power: 88, steering: 72, grip: 84, weight: 1680, color: 0xb7aa72, unlocked: true },
  { name: 'Forest Scout', type: 'COMPACT 4×4', desc: 'Light on its feet, with a sure touch on narrow trails.', power: 73, steering: 88, grip: 79, weight: 1320, color: 0x7eaa77, unlocked: true },
  { name: 'Hill Climber', type: 'RALLY 4×4', desc: 'A punchy, planted machine made for long climbs.', power: 96, steering: 76, grip: 91, weight: 1850, color: 0x9a7566, unlocked: true }
];
let vehicleIndex = Number.isInteger(saved.vehicle)?clamp(saved.vehicle,0,vehicles.length-1):0;
let credits = Number.isFinite(saved.credits)?Math.max(0,saved.credits):0;
let levelUnlocked = saved.levelUnlocked===1?1:0;
let activeLevel = 0;
let quality = ['low','medium','high'].includes(saved.quality)?saved.quality:'medium';
let assist = typeof saved.assist==='boolean'?saved.assist:true;
let muted = false, started = false, paused = false, freeDrive = false, finished = false, cameraMode = 0, faults = 0;
let elapsed = 0, lastGate = -1, toastTimer = 0, lastSteering = 0, audioCtx, engineOsc, engineGain, ambienceGain;
const keys = new Set();
const touch = { left: false, right: false, gas: false, brake: false, reverse: false };
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9daea1);
scene.fog = new THREE.FogExp2(0x9daea1, 0.00155);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 950);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
$('#game').appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xd7e9dd, 0x4c4a36, 1.55));
const sun = new THREE.DirectionalLight(0xffe6bc, 2.45);
sun.position.set(-90, 150, 70);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -110; sun.shadow.camera.right = 110; sun.shadow.camera.top = 110; sun.shadow.camera.bottom = -110;
sun.shadow.bias = -0.0004;
scene.add(sun);

const routePoints = [
  [-28, 0, 170], [-5, 0, 133], [33, 0, 105], [45, 0, 74], [20, 0, 45], [-16, 0, 20], [-38, 0, -8],
  [-22, 0, -40], [16, 0, -61], [47, 0, -86], [29, 0, -117], [-8, 0, -142], [-42, 0, -172], [-20, 0, -204], [21, 0, -230], [48, 0, -258]
].map(([x,,z]) => new THREE.Vector3(x, 0, z));
const roadCurve = new THREE.CatmullRomCurve3(routePoints, false, 'catmullrom', 0.18);
const routeTwoPoints = [
  [88,0,176],[116,0,148],[143,0,119],[126,0,88],[89,0,61],[75,0,30],[106,0,2],[145,0,-25],
  [126,0,-55],[91,0,-78],[76,0,-108],[108,0,-135],[145,0,-164],[123,0,-193],[86,0,-219],[106,0,-250],[142,0,-274]
].map(([x,,z])=>new THREE.Vector3(x,0,z));
const routeCurves = [roadCurve,new THREE.CatmullRomCurve3(routeTwoPoints,false,'catmullrom',0.2)];
const ROAD_WIDTH = 9.2;
const roadSamples = 650;
const roadInfo = [];
const roadInfos = [[],[]];
const roadGeometries = [];
const gatesByLevel = [[],[]];

function hash(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function terrainHeight(x, z) {
  const ridge = Math.sin(x * 0.022 + Math.sin(z * 0.013) * 2.2) * 12 + Math.cos(z * 0.018 + x * 0.009) * 12;
  const folds = Math.sin(x * 0.052 + z * 0.037) * 4 + Math.cos(z * 0.045 - x * 0.021) * 3;
  const basin = -4 * Math.exp(-((x + 15) ** 2 + (z + 70) ** 2) / 3500);
  return Math.max(-1.5, 17 + ridge + folds + basin - Math.abs(x) * 0.018);
}
function getRoadFrame(t) {
  const curve=routeCurves[activeLevel];
  const point = curve.getPointAt(clamp(t, 0, 1));
  const tangent = curve.getTangentAt(clamp(t, 0, 1)).normalize();
  const side = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
  return { point, tangent, side, height: terrainHeight(point.x, point.z) + 1.1 };
}
function nearestRoad(x, z) {
  let best = { distance: Infinity, t: 0, point: null, tangent: null, side: null, height: 0 };
  for (let i = 0; i <= roadSamples; i += 2) {
    const t = i / roadSamples, f = roadInfo[i] || getRoadFrame(t);
    const d = (f.point.x - x) ** 2 + (f.point.z - z) ** 2;
    if (d < best.distance) best = { ...f, distance: Math.sqrt(d), t };
  }
  return best;
}
function nearestAnyRoad(x,z){
  let best={distance:Infinity};
  for(let level=0;level<roadInfos.length;level++){
    const info=roadInfos[level];
    if(!info.length)continue;
    for(let i=0;i<info.length;i+=4){
      const f=info[i],distance=Math.hypot(f.point.x-x,f.point.z-z);
      if(distance<best.distance)best={...f,distance,t:i/roadSamples};
    }
  }
  return best;
}
function makeDirtTexture(){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#b8ad96';ctx.fillRect(0,0,256,256);
  for(let i=0;i<18000;i++){
    const shade=Math.floor(105+Math.random()*125),size=Math.random()*2.2+.25;
    ctx.fillStyle=`rgba(${shade},${shade-5},${shade-18},${Math.random()*.23})`;
    ctx.fillRect(Math.random()*256,Math.random()*256,size,size);
  }
  for(let i=0;i<18;i++){
    ctx.strokeStyle=`rgba(65,57,43,${Math.random()*.12})`;ctx.lineWidth=Math.random()*2+1;
    ctx.beginPath();ctx.moveTo(Math.random()*256,Math.random()*256);ctx.lineTo(Math.random()*256,Math.random()*256);ctx.stroke();
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(2,34);texture.anisotropy=4;
  return texture;
}

function makeTerrain() {
  const segments = 190, size = 550, half = size / 2;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const positions = geo.attributes.position, colors = [];
  const cGrass = new THREE.Color(0x506447), cHigh = new THREE.Color(0x696b58), cLow = new THREE.Color(0x334a36);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    positions.setY(i, terrainHeight(x, z) - 0.55);
    const h = positions.getY(i);
    const variation = (hash(Math.round(x / 4), Math.round(z / 4)) - 0.5) * 0.035
      + Math.sin(x * .11 + Math.cos(z * .08)) * .012 + Math.cos(z * .12 - x * .06) * .012;
    const color = cGrass.clone().lerp(cHigh, clamp((h - 20) / 30, 0, 0.55)).lerp(cLow, clamp((15 - h) / 12, 0, 0.5));
    color.offsetHSL(0, variation, variation);
    colors.push(color.r, color.g, color.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  scene.add(terrain);
  return { geo, positions };
}

function makeRoad() {
  const vertices = [], indices = [], colors = [], uvs=[], half = ROAD_WIDTH / 2;
  const rows = roadSamples;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, f = getRoadFrame(t);
    roadInfo.push(f);
    for (let lane = -1; lane <= 1; lane++) {
      const x = f.point.x + f.side.x * half * lane;
      const z = f.point.z + f.side.z * half * lane;
      const edgeLift = Math.abs(lane) === 1 ? 0.12 : 0;
      vertices.push(x, f.height + edgeLift, z);
      uvs.push((lane+1)*.5,t*34);
      const variation = hash(i, lane + 4) * 0.08;
      const color = new THREE.Color(lane === 0 ? 0x776b56 : 0x695f4e).offsetHSL(0, 0, variation - 0.04);
      colors.push(color.r, color.g, color.b);
    }
    if (i < rows) {
      const a = i * 3, b = a + 3;
      indices.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geo.setIndex(indices); geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map:makeDirtTexture(), roughness: 0.98, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.castShadow = false; scene.add(mesh);
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xb9a777, roughness: 1 });
  for (const sign of [-1, 1]) {
    const points = [];
    for (let i = 0; i <= rows; i += 2) {
      const f = roadInfo[i], x = f.point.x + f.side.x * (half * 0.88 * sign), z = f.point.z + f.side.z * (half * 0.88 * sign);
      points.push(new THREE.Vector3(x, f.height + .18, z));
    }
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 2, .07, 4, false), edgeMat));
  }
  return geo;
}

function seededScenery() {
  const trunkGeo = new THREE.CylinderGeometry(.13, .25, 4.7, 5);
  const canopyGeo = new THREE.SphereGeometry(2.05, 12, 9);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x594a35, roughness: 1 });
  const canopyMats = [0x34523c, 0x486849, 0x66794c, 0x294638].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: .96 }));
  const trunks = canopyMats.map(() => new THREE.InstancedMesh(trunkGeo, trunkMat, 290));
  const canopies = canopyMats.map(m => [0,1,2].map(() => new THREE.InstancedMesh(canopyGeo, m, 290)));
  trunks.forEach(m => { m.castShadow = true; m.receiveShadow = true; scene.add(m); });
  canopies.flat().forEach(m => { m.castShadow = true; m.receiveShadow = true; scene.add(m); });
  const dummy = new THREE.Object3D();
  let counts = new Array(4).fill(0);
  for (let i = 0; i < 1040; i++) {
    let x = (hash(i, 2) - .5) * 490, z = (hash(i, 9) - .5) * 500;
    const near = nearestAnyRoad(x, z);
    if (near.distance < 11) { x += near.side.x * 17 * (hash(i, 31) > .5 ? 1 : -1); z += near.side.z * 17 * (hash(i, 32) > .5 ? 1 : -1); }
    if (Math.abs(x) > 250 || Math.abs(z) > 255) continue;
    const kind = Math.floor(hash(i, 4) * 4), h = terrainHeight(x, z);
    const scale = .55 + hash(i, 8) * .85;
    const trunkScaleY=scale*(.8+hash(i,7)*.5);
    dummy.position.set(x, h + 2.35 * trunkScaleY, z); dummy.rotation.set(0, hash(i, 5) * Math.PI * 2, 0);
    dummy.scale.set(scale, trunkScaleY, scale); dummy.updateMatrix();
    trunks[kind].setMatrixAt(counts[kind], dummy.matrix);
    const canopyPositions=[
      [0,2.85,0,1,1.05,1],
      [-.68,2.55,.18,.72,.78,.74],
      [.63,2.62,-.22,.75,.82,.77]
    ];
    canopyPositions.forEach(([ox,oy,oz,sx,sy,sz],layer)=>{
      dummy.position.set(x+ox*scale,h+oy*scale,z+oz*scale);
      dummy.scale.set(scale*sx,scale*sy,scale*sz);dummy.rotation.set(.08*hash(i,15+layer),hash(i,5)*Math.PI*2,.06*hash(i,18+layer));dummy.updateMatrix();
      canopies[kind][layer].setMatrixAt(counts[kind],dummy.matrix);
    });
    counts[kind]++;
  }
  trunks.forEach((m, i) => { m.count = counts[i]; m.instanceMatrix.needsUpdate = true; });
  canopies.flat().forEach((m, i) => { m.count = counts[Math.floor(i/3)]; m.instanceMatrix.needsUpdate = true; });
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x696b5d, roughness: 1 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 280);
  const rock = new THREE.Object3D(); let n = 0;
  for (let i = 0; i < 280; i++) {
    const x = (hash(i, 64) - .5) * 460, z = (hash(i, 67) - .5) * 460;
    if (nearestAnyRoad(x, z).distance < 7) continue;
    const s = .4 + hash(i, 69) * 2.0;
    rock.position.set(x, terrainHeight(x, z) + s * .35, z);
    rock.rotation.set(hash(i, 70), hash(i, 71) * 5, hash(i, 72));
    rock.scale.set(s, s * (.5 + hash(i, 73)), s * (0.7 + hash(i, 74))); rock.updateMatrix(); rocks.setMatrixAt(n++, rock.matrix);
  }
  rocks.count = n; rocks.castShadow = true; rocks.receiveShadow = true; scene.add(rocks);
  const bushGeo=new THREE.IcosahedronGeometry(.8,1);
  const bushMat=new THREE.MeshStandardMaterial({color:0x557044,roughness:1});
  const bushes=new THREE.InstancedMesh(bushGeo,bushMat,520), shrub=new THREE.Object3D();let shrubCount=0;
  for(let i=0;i<520;i++){
    const x=(hash(i,84)-.5)*460,z=(hash(i,87)-.5)*460;
    if(nearestAnyRoad(x,z).distance<6)continue;
    const s=.45+hash(i,89)*1.1;shrub.position.set(x,terrainHeight(x,z)+s*.45,z);
    shrub.rotation.set(0,hash(i,90)*Math.PI*2,0);shrub.scale.set(s,s*(.6+hash(i,91)*.4),s);shrub.updateMatrix();bushes.setMatrixAt(shrubCount++,shrub.matrix);
  }
  bushes.count=shrubCount;bushes.castShadow=true;scene.add(bushes);
  const cliffX=-154,cliffZ=-21,cliffY=terrainHeight(cliffX,cliffZ)-8;
  const cliff=new THREE.Mesh(new THREE.DodecahedronGeometry(14,1),new THREE.MeshStandardMaterial({color:0x625e50,roughness:1}));
  cliff.position.set(cliffX,cliffY,cliffZ);cliff.scale.set(1.7,1.3,.8);cliff.castShadow=true;scene.add(cliff);
  const water=new THREE.Mesh(new THREE.PlaneGeometry(7,22),new THREE.MeshStandardMaterial({color:0x7bb5ad,transparent:true,opacity:.66,roughness:.22,metalness:.1,emissive:0x152d2d,side:THREE.DoubleSide}));
  water.position.set(cliffX+2,cliffY+10,cliffZ+10);water.rotation.y=.35;scene.add(water);
  makeDistantRidges();
}
function makeDistantRidges() {
  for (let layer = 0; layer < 3; layer++) {
    const points = [], count = 36, radius = 320 + layer * 55;
    for (let i = 0; i <= count; i++) {
      const x = -radius + (2 * radius * i / count);
      const y = 33 + Math.sin(i * .49 + layer) * 13 + Math.cos(i * .17 + layer * 2) * 10 + hash(i, layer + 22) * 8;
      points.push(new THREE.Vector3(x, y, -270 - layer * 40));
    }
    const verts = [], inds = [];
    points.forEach(p => verts.push(p.x, p.y, p.z, p.x, -2, p.z));
    for (let i = 0; i < count; i++) { const a = i * 2; inds.push(a,a+2,a+1,a+2,a+3,a+1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); geo.setIndex(inds); geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: [0x64786b,0x718476,0x839183][layer], transparent: true, opacity: .8 - layer * .13, side: THREE.DoubleSide, roughness: 1 })));
  }
}

function buildJeep(index, isPreview = false) {
  const spec = vehicles[index], group = new THREE.Group();
  const bodyWidth=index===1?1.82:index===2?2.12:2.0;
  const bodyLength=index===1?3.05:index===2?3.62:3.35;
  const wheelX=index===1?.96:index===2?1.1:1.04;
  const wheelZ=index===1?1.0:index===2?1.2:1.12;
  const tireRadius=index===1?.37:index===2?.48:.43;
  const paint = new THREE.MeshStandardMaterial({ color: spec.color, roughness: .52, metalness: .24 });
  if(isPreview){paint.emissive.set(spec.color);paint.emissiveIntensity=.08;}
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b211e, roughness: .84 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x516965, metalness: .27, roughness: .2, transparent: true, opacity: .74 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x93968c, metalness: .7, roughness: .42 });
  const addBox = (w,h,d,x,y,z,mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat); m.position.set(x,y,z); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };
  addBox(bodyWidth,.62,bodyLength,0,.62,0,paint);
  addBox(bodyWidth-.28,.78,1.58,0,1.26,-.34,paint);
  addBox(bodyWidth-.42,.12,1.54,0,1.7,-.34,dark);
  addBox(bodyWidth-.46,.52,1.43,0,1.45,-.35,glass);
  addBox(bodyWidth-.12,.18,.82,0,.91,.92,paint);
  addBox(bodyWidth-.18,.12,.76,0,1.8,-.34,paint);
  addBox(bodyWidth-.16,.22,.1,0,1.37,bodyLength*.5+.025,dark);
  addBox(bodyWidth-.08,.16,.12,0,.54,bodyLength*.5+.04,metal);
  addBox(.16,.28,.12,-bodyWidth*.36,1.03,bodyLength*.5,new THREE.MeshStandardMaterial({color:0xe9d891,emissive:0x887344}));
  addBox(.16,.28,.12,bodyWidth*.36,1.03,bodyLength*.5,new THREE.MeshStandardMaterial({color:0xe9d891,emissive:0x887344}));
  addBox(.12,.34,.12,-bodyWidth*.52,.86,-.4,dark); addBox(.12,.34,.12,bodyWidth*.52,.86,-.4,dark);
  addBox(bodyWidth-.2,.12,.18,0,.36,bodyLength*.5+.12,metal);
  for(let i=-2;i<=2;i++)addBox(.07,.28,.05,i*.18,1.0,1.78,dark);
  addBox(.12,.42,.18,-bodyWidth*.58,1.19,.25,metal);addBox(.12,.42,.18,bodyWidth*.58,1.19,.25,metal);
  addBox(.14,.14,.4,-bodyWidth*.6,1.43,.2,paint);addBox(.14,.14,.4,bodyWidth*.6,1.43,.2,paint);
  for(const x of [-.65,-.2,.2,.65]){
    const rack=new THREE.Mesh(new THREE.BoxGeometry(.045,.1,1.32),metal);rack.position.set(x,1.91,-.34);group.add(rack);
  }
  const wheels = [];
  for (const x of [-wheelX,wheelX]) for (const z of [-wheelZ,wheelZ]) {
    const wheel = new THREE.Group(); wheel.position.set(x,.43,z);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(tireRadius,tireRadius,.28,18),dark); tire.rotation.z = Math.PI/2; tire.castShadow = true; wheel.add(tire);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(tireRadius*.51,tireRadius*.51,.3,12),metal); hub.rotation.z = Math.PI/2; wheel.add(hub);
    for(let i=0;i<12;i++){
      const angle=i*Math.PI/6, tread=new THREE.Mesh(new THREE.BoxGeometry(.31,.1,.09),dark);
      tread.position.set(0,tireRadius*Math.cos(angle),tireRadius*Math.sin(angle));tread.rotation.x=angle;wheel.add(tread);
    }
    group.add(wheel); wheels.push({group:wheel,tire,front:z>0});
  }
  if (!isPreview) {
    group.traverse(o => { if (o.isMesh) o.castShadow = true; });
  }
  group.children.forEach(child => { child.position.y -= .62; });
  group.userData.wheels = wheels;
  return group;
}
const cockpitRig=new THREE.Group();
const cockpitWheel=new THREE.Group();
function createCockpit(){
  const dashMat=new THREE.MeshStandardMaterial({color:0x202723,roughness:.72,metalness:.18});
  const trimMat=new THREE.MeshStandardMaterial({color:0x9aa093,roughness:.45,metalness:.62});
  const faceMat=new THREE.MeshStandardMaterial({color:0x0d1311,roughness:.3,metalness:.15});
  const dash=new THREE.Mesh(new THREE.BoxGeometry(1.7,.3,.2),dashMat);dash.position.set(0,-.48,-1.15);cockpitRig.add(dash);
  const hood=new THREE.Mesh(new THREE.BoxGeometry(1.95,.09,.75),dashMat);hood.position.set(0,-.35,-1.55);cockpitRig.add(hood);
  const wheel=new THREE.Mesh(new THREE.TorusGeometry(.24,.035,8,28),trimMat);wheel.position.set(0,-.3,-.89);cockpitWheel.add(wheel);
  for(let i=0;i<3;i++){
    const spoke=new THREE.Mesh(new THREE.BoxGeometry(.035,.22,.035),trimMat);
    spoke.position.set(0,-.3,-.89);spoke.rotation.z=i*Math.PI*2/3;cockpitWheel.add(spoke);
  }
  const hub=new THREE.Mesh(new THREE.CylinderGeometry(.065,.065,.045,12),dashMat);hub.rotation.x=Math.PI/2;hub.position.set(0,-.3,-.89);cockpitWheel.add(hub);
  cockpitRig.add(cockpitWheel);
  for(const x of [-.49,.49]){
    const gauge=new THREE.Mesh(new THREE.CylinderGeometry(.13,.13,.04,24),faceMat);gauge.rotation.x=Math.PI/2;gauge.position.set(x,-.45,-1.035);cockpitRig.add(gauge);
    const rim=new THREE.Mesh(new THREE.TorusGeometry(.13,.012,6,24),trimMat);rim.position.set(x,-.45,-1.005);cockpitRig.add(rim);
  }
  camera.add(cockpitRig);cockpitRig.visible=false;
}

let RAPIER, world, physicsPromise, physicsSceneData, vehicleBody, vehicleCollider, jeep, previewJeep;
const wheelConnections = [
  new THREE.Vector3(-.92,-.2,1.12), new THREE.Vector3(.92,-.2,1.12),
  new THREE.Vector3(-.92,-.2,-1.12), new THREE.Vector3(.92,-.2,-1.12)
];
let vehicleColliderHandle = null;
function createVehiclePhysics() {
  const initial = getRoadFrame(.015);
  const bodyDesc = RAPIER.RigidBodyDesc.dynamic().setTranslation(initial.point.x, initial.height + .68, initial.point.z)
    .setLinearDamping(.2).setAngularDamping(1.8).setCanSleep(false);
  vehicleBody = world.createRigidBody(bodyDesc);
  vehicleBody.setAdditionalMass(vehicles[vehicleIndex].weight, true);
  const desc = RAPIER.ColliderDesc.cuboid(.99,.48,1.68).setFriction(.95).setRestitution(.03);
  vehicleCollider = world.createCollider(desc, vehicleBody); vehicleColliderHandle = vehicleCollider.handle;
}
function makePhysicsMeshes(terrainData, roadGeos) {
  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const p = terrainData.positions, vertices = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { vertices[i*3]=p.getX(i); vertices[i*3+1]=p.getY(i); vertices[i*3+2]=p.getZ(i); }
  const indices = terrainData.geo.index.array;
  world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices).setFriction(1.1), groundBody);
  for(const roadGeo of roadGeos){
    const rp = roadGeo.attributes.position.array;
    world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(rp), new Uint32Array(roadGeo.index.array)).setFriction(1.35), groundBody);
  }
}
async function ensurePhysics(){
  if(world)return;
  if(!physicsPromise){
    physicsPromise=(async()=>{
      const rapierModule=await import('@dimforge/rapier3d-compat');
      RAPIER=rapierModule.default;
      await RAPIER.init();
      world=new RAPIER.World({x:0,y:-9.81,z:0});
      world.timestep=1/60;
      makePhysicsMeshes(physicsSceneData.terrainData,physicsSceneData.roadGeos);
      createVehiclePhysics();
    })();
  }
  await physicsPromise;
}
function setJeepFromPhysics() {
  const p = vehicleBody.translation(), q = vehicleBody.rotation();
  jeep.position.set(p.x,p.y,p.z); jeep.quaternion.set(q.x,q.y,q.z,q.w);
}
function loadJeep() {
  if (jeep) { scene.remove(jeep); jeep.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  jeep = buildJeep(vehicleIndex); scene.add(jeep);
}

function makeGates() {
  const gates = [];
  const total=activeLevel===0?4:5;
  for (let i = 1; i <= total; i++) {
    const t = .11 + i * (.78/total), f = getRoadFrame(t);
    const group = new THREE.Group(); group.position.set(f.point.x, f.height, f.point.z);
    group.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);
    const mat = new THREE.MeshStandardMaterial({ color: i === 1 ? 0xd8f36a : 0xc9d2bb, emissive: i === 1 ? 0x455b20 : 0x111811, transparent: true, opacity: .82 });
    const poleGeo = new THREE.CylinderGeometry(.09,.09,4,8);
    for (const x of [-5.2,5.2]) { const pole = new THREE.Mesh(poleGeo,mat); pole.position.set(x,2,0); group.add(pole); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(10.5,.16,.18),mat); beam.position.y=4; group.add(beam);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(2.2,.7),new THREE.MeshBasicMaterial({color:0x182118,side:THREE.DoubleSide}));
    label.position.set(0,4,.12); group.add(label);
    group.userData.t=t; scene.add(group); gates.push(group);
  }
  return gates;
}
let gates = gatesByLevel[0];
function drawScenery() {
  const terrainData = makeTerrain();
  activeLevel=0;roadInfo.length=0;
  roadGeometries.push(makeRoad());roadInfos[0].push(...roadInfo);
  activeLevel=1;roadInfo.length=0;
  roadGeometries.push(makeRoad());roadInfos[1].push(...roadInfo);
  activeLevel=0;roadInfo.length=0;roadInfo.push(...roadInfos[0]);
  seededScenery();
  return { terrainData, roadGeos:roadGeometries };
}

const garagePreviewScene = new THREE.Scene();
garagePreviewScene.background = new THREE.Color(0x19231e);
const previewLight = new THREE.HemisphereLight(0xdce9d9,0x3c453a,2); garagePreviewScene.add(previewLight);
garagePreviewScene.add(new THREE.AmbientLight(0xffffff,1.35));
const previewSun = new THREE.DirectionalLight(0xffe0b3,3.8); previewSun.position.set(-4,8,7); garagePreviewScene.add(previewSun);
const previewCamera = new THREE.PerspectiveCamera(39,innerWidth/innerHeight,.1,100); previewCamera.position.set(5,3.3,8);
previewCamera.lookAt(-1.1,.45,0);

function updateGarage() {
  const v=vehicles[vehicleIndex];
  $('#vehicle-name').textContent=v.name; $('#vehicle-desc').textContent=v.desc;
  $('#vehicle-stats').innerHTML=[['POWER',v.power],['STEERING',v.steering],['GRIP',v.grip],['WEIGHT',`${v.weight} KG`]].map(([label,val])=>`<div class="stat"><b>${val}${typeof val==='number'?'%':''}</b><span>${label}</span></div>`).join('');
  $('#credit-count').textContent=String(credits).padStart(3,'0');
  $('#vehicle-selector').innerHTML=vehicles.map((item,i)=>`<button class="vehicle-choice ${i===vehicleIndex?'active':''}" data-vehicle="${i}"><b>${item.name}</b><small>${item.type}</small>${item.unlocked?'':'<span class="choice-lock">⌑</span>'}</button>`).join('');
  previewJeep=buildJeep(vehicleIndex,true); garagePreviewScene.clear(); garagePreviewScene.add(previewLight,previewSun,previewJeep);
  previewJeep.rotation.y=-.45;
}
function save() {
  try { localStorage.setItem('hillTrailsSave',JSON.stringify({vehicle:vehicleIndex,credits,levelUnlocked,quality,assist})); }
  catch(error){console.warn('Hill Trails could not save progress in browser storage.',error);}
}
function showToast(message) {
  const el=$('#toast'); el.textContent=message; el.classList.add('show'); toastTimer=2;
}

function toggleCamera() { cameraMode=(cameraMode+1)%2; showToast(cameraMode?'COCKPIT VIEW':'CHASE VIEW'); }
function resetVehicle() {
  const f=getRoadFrame(Math.max(.01,lastGate<0?.02:gates[lastGate]?.userData.t||.02));
  const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),f.tangent);
  vehicleBody.setTranslation({x:f.point.x,y:f.height+.72,z:f.point.z},true);
  vehicleBody.setRotation({x:q.x,y:q.y,z:q.z,w:q.w},true);
  vehicleBody.setLinvel({x:0,y:0,z:0},true); vehicleBody.setAngvel({x:0,y:0,z:0},true); faults++;
  showToast('VEHICLE RECOVERED · FAULT ADDED');
}
function beginAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext||window.webkitAudioContext)();
    engineOsc=audioCtx.createOscillator(); engineOsc.type='sawtooth';
    engineGain=audioCtx.createGain(); engineGain.gain.value=0.0001;
    const filter=audioCtx.createBiquadFilter();filter.type='lowpass';filter.frequency.value=250;
    engineOsc.connect(filter).connect(engineGain).connect(audioCtx.destination);engineOsc.start();
    const noise=audioCtx.createBufferSource(), buffer=audioCtx.createBuffer(1,audioCtx.sampleRate*2,audioCtx.sampleRate), data=buffer.getChannelData(0);
    for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*.025;
    noise.buffer=buffer;noise.loop=true;ambienceGain=audioCtx.createGain();ambienceGain.gain.value=muted?0:.1;noise.connect(ambienceGain).connect(audioCtx.destination);noise.start();
  } else audioCtx.resume();
}
function updateAudio(speed,throttle) {
  if (!audioCtx) return;
  const now=audioCtx.currentTime, vol=muted?0:(Number($('#sound-range').value)/100)*.035;
  engineGain.gain.setTargetAtTime(vol*(.3+Math.abs(throttle)*.7),now,.08);
  engineOsc.frequency.setTargetAtTime(55+Math.abs(speed)*2.1,now,.07);
  ambienceGain.gain.setTargetAtTime(muted?0:Number($('#sound-range').value)/100*.1,now,.15);
}

function getInput() {
  return {
    gas: keys.has('KeyW')||keys.has('ArrowUp')||touch.gas,
    brake: keys.has('KeyS')||keys.has('ArrowDown')||touch.brake,
    left: keys.has('KeyA')||keys.has('ArrowLeft')||touch.left,
    right: keys.has('KeyD')||keys.has('ArrowRight')||touch.right,
    handbrake: keys.has('Space'),
    reverse: touch.reverse
  };
}
function applyVehicleForces(dt) {
  const input=getInput(), velocity=vehicleBody.linvel(), rotation=vehicleBody.rotation();
  const quat=new THREE.Quaternion(rotation.x,rotation.y,rotation.z,rotation.w);
  const forward=new THREE.Vector3(0,0,1).applyQuaternion(quat);
  const speed=velocity.x*forward.x+velocity.z*forward.z;
  const spec=vehicles[vehicleIndex], throttle=input.gas?1:0, reverse=input.reverse;
  let drive=throttle?1:0;
  if(input.brake) drive=speed>1?-1:speed< -1?1:-.65;
  if(reverse) drive=-.65;
  const near=nearestRoad(vehicleBody.translation().x,vehicleBody.translation().z);
  const offRoad=near.distance>ROAD_WIDTH*.55;
  const traction=offRoad?.45:.9;
  const acceleration=drive*(10.5+spec.power*.105)*traction;
  const dir=new THREE.Vector3(forward.x,0,forward.z).normalize();
  vehicleBody.applyImpulse({x:dir.x*acceleration*dt*spec.weight,y:0,z:dir.z*acceleration*dt*spec.weight},true);
  const brakeFactor=input.brake&&!reverse?Math.min(Math.abs(speed),24)*.16:0;
  if(brakeFactor>0)vehicleBody.applyImpulse({x:-dir.x*Math.sign(speed)*brakeFactor*dt*1.7,y:0,z:-dir.z*Math.sign(speed)*brakeFactor*dt*1.7},true);
  const steering=(input.right?1:0)-(input.left?1:0);
  lastSteering=steering;
  const speedSteer=1-.42*clamp(Math.abs(speed)/22,0,1);
  const maxSteerAngle=(assist ? .48 : .4)*(spec.steering/72)*speedSteer;
  // With +Z as the jeep's forward axis, local +X is its left side.
  const frontWheelAngle=-steering*maxSteerAngle;
  const wheelMass=spec.weight/4;
  const tireGrip=offRoad?.32:.78;
  if(Math.abs(speed)>0.2) vehicleBody.applyImpulse({x:-dir.x*speed*dt*(offRoad?.12:.035),y:0,z:-dir.z*speed*dt*(offRoad?.12:.035)},true);
  for(let i=0;i<4;i++){
    const local=wheelConnections[i].clone().applyQuaternion(quat);
    const origin={x:vehicleBody.translation().x+local.x,y:vehicleBody.translation().y+local.y,z:vehicleBody.translation().z+local.z};
    const ray=new RAPIER.Ray(origin,{x:0,y:-1,z:0});
    const hit=world.castRay(ray,1.25,true,undefined,undefined,undefined,vehicleBody);
    if(hit){
      const distance=hit.timeOfImpact;
      const compression=clamp(1.02-distance,0,.48);
      const spring=Math.max(0,compression*7-velocity.y*1.6);
      const contactPoint={x:origin.x,y:origin.y-distance,z:origin.z};
      vehicleBody.applyImpulseAtPoint({x:0,y:spring*dt*wheelMass,z:0},contactPoint,true);

      const wheelRotation=i<2
        ? quat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),frontWheelAngle))
        : quat;
      const tireRight=new THREE.Vector3(1,0,0).applyQuaternion(wheelRotation);
      const pointVelocity=vehicleBody.velocityAtPoint(contactPoint);
      const lateralSpeed=pointVelocity.x*tireRight.x+pointVelocity.y*tireRight.y+pointVelocity.z*tireRight.z;
      const rearGrip=input.handbrake&&i>=2 ? .2 : 1;
      const lateralImpulse=-lateralSpeed*tireGrip*rearGrip*dt*3.2*wheelMass;
      vehicleBody.applyImpulseAtPoint({
        x:tireRight.x*lateralImpulse,
        y:tireRight.y*lateralImpulse,
        z:tireRight.z*lateralImpulse
      },contactPoint,true);
      if(i<2)jeep.userData.wheels[i].group.rotation.y=frontWheelAngle;
    }
  }
  if(vehicleBody.translation().y < -15 || near.distance > 110) resetVehicle();
  updateAudio(speed,drive);
  return {speed,steering,drive,near};
}

function updateCamera(dt) {
  if(!jeep)return;
  const p=vehicleBody.translation(), q=vehicleBody.rotation();
  const pos=new THREE.Vector3(p.x,p.y,p.z), rotation=new THREE.Quaternion(q.x,q.y,q.z,q.w);
  if(cameraMode===0){
    const offset=new THREE.Vector3(0,4.6,-9.6).applyQuaternion(rotation);
    const target=pos.clone().add(new THREE.Vector3(0,1.2,0));
    const desired=pos.clone().add(offset);
    const sample=nearestRoad(desired.x,desired.z);
    const floor=sample.distance<ROAD_WIDTH?sample.height:terrainHeight(desired.x,desired.z);
    desired.y=Math.max(desired.y,floor+1.6);
    camera.position.lerp(desired,1-Math.exp(-dt*3.4));
    camera.lookAt(target);
    jeep.visible=true;
    cockpitRig.visible=false;
  }else{
    const forward=new THREE.Vector3(0,0,1).applyQuaternion(rotation);
    camera.position.copy(pos).add(new THREE.Vector3(0,1.65,0)).addScaledVector(forward,.55);
    camera.quaternion.copy(rotation);
    camera.rotateY(Math.PI);
    camera.rotateX(-.025);
    jeep.visible=false;
    cockpitRig.visible=true;
    cockpitWheel.rotation.z=-lastSteering*.48;
  }
}
function updateHud(state) {
  const kmh=Math.round(Math.abs(state.speed)*3.6);
  $('#speed').textContent=String(kmh).padStart(2,'0');
  $('#gear').textContent=state.speed<-.6?'R':state.speed>.8?'D':'N';
  if(!freeDrive){
    const gateIndex=Math.min(lastGate+1,gates.length-1);
    const f=gates[gateIndex].position;
    const pos=vehicleBody.translation();
    $('#checkpoint-distance').textContent=`${Math.round(Math.hypot(f.x-pos.x,f.z-pos.z))} m`;
    $('#checkpoint-progress').innerHTML=`${String(Math.max(1,lastGate+2)).padStart(2,'0')} <small>/ ${String(gates.length).padStart(2,'0')}</small>`;
    const fwd=new THREE.Vector3(0,0,1).applyQuaternion(new THREE.Quaternion(vehicleBody.rotation().x,vehicleBody.rotation().y,vehicleBody.rotation().z,vehicleBody.rotation().w));
    if(gateIndex!==lastGate+1)return;
    const toGate=new THREE.Vector2(f.x-pos.x,f.z-pos.z);
    const forward2=new THREE.Vector2(fwd.x,fwd.z);
    if(toGate.length()<5&&toGate.normalize().dot(forward2)>.35){
      lastGate=gateIndex;gates[gateIndex].children.forEach(c=>{if(c.material?.color)c.material.color.set(0xd8f36a);});
      showToast(`CHECKPOINT ${gateIndex+1} · NICE DRIVING`);
      if(lastGate===gates.length-1)completeLevel();
    }
  } else { $('#checkpoint-progress').innerHTML='∞ <small>/ FREE</small>';$('#checkpoint-distance').textContent='NO TIMER';}
  if(freeDrive)$('#timer').textContent='FREE';
  else {
    const minutes=Math.floor(elapsed/60),seconds=(elapsed%60).toFixed(1).padStart(4,'0');
    $('#timer').textContent=`${String(minutes).padStart(2,'0')}:${seconds}`;
  }
}
function completeLevel(){
  if(finished)return;finished=true;paused=true;
  const reward=Math.max(25,(activeLevel===0?100:180)-faults*15);credits+=reward;
  if(activeLevel===0)levelUnlocked=Math.max(levelUnlocked,1);
  save();refreshRouteCards();
  $('#finish-time').textContent=$('#timer').textContent;$('#finish-faults').textContent=String(faults);$('#finish-reward').textContent=`+${reward}`;
  setTimeout(()=>showScreen('finish-screen'),500);
}

async function startDrive(free=false){
  if(!world){
    showToast('PREPARING THE TRAIL');
    try { await ensurePhysics(); }
    catch(error){console.error('Hill Trails physics failed to initialize:',error);showToast('PHYSICS FAILED · RELOAD THE GAME');return;}
  }
  freeDrive=free;started=true;paused=false;finished=false;elapsed=0;faults=0;lastGate=-1;
  gates=gatesByLevel[activeLevel];roadInfo.length=0;roadInfo.push(...roadInfos[activeLevel]);
  gates.forEach((g,i)=>g.children.forEach(c=>{if(c.material?.color)c.material.color.set(i===0?0xd8f36a:0xc9d2bb);}));
  resetVehicleForStart();beginAudio();$('#hud-route-name').textContent=free?'FREE DRIVE':'CLOUDLINE PASS';
  if(!free)$('#hud-route-name').textContent=activeLevel===0?'CLOUDLINE PASS':'RAINFOREST DESCENT';
  $('#touch-controls').style.display=innerWidth<850?'flex':'none';
  showScreen('hud');$('#pause-screen').classList.remove('active');$('#mobile-start').classList.remove('show');
  if(innerWidth<700&&screen.orientation?.lock)screen.orientation.lock('landscape').catch(()=>{});
}
function resetVehicleForStart(){
  const f=getRoadFrame(.015),q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),f.tangent);
  vehicleBody.setAdditionalMass(vehicles[vehicleIndex].weight,true);
  vehicleBody.setTranslation({x:f.point.x,y:f.height+.72,z:f.point.z},true);
  vehicleBody.setRotation({x:q.x,y:q.y,z:q.z,w:q.w},true);vehicleBody.setLinvel({x:0,y:0,z:0},true);vehicleBody.setAngvel({x:0,y:0,z:0},true);
}
function pauseGame(value=true){paused=value;showScreen(value?'pause-screen':'hud');if(!value)beginAudio();}
function openMenu(){started=false;paused=false;finished=false;showScreen('main-menu');$('#mobile-start').classList.remove('show');}

function setupUI(){
  $('#play-btn').onclick=()=>showScreen('routes-screen');
  $('#garage-btn').onclick=()=>{updateGarage();showScreen('garage-screen');};
  $('#garage-drive').onclick=()=>startDrive(false);
  $('#levels-btn').onclick=()=>showScreen('routes-screen');
  $('#route-start').onclick=()=>startDrive(false);
  $('#free-drive').onclick=()=>startDrive(true);
  $('#settings-btn').onclick=()=>showScreen('settings-screen');
  document.querySelectorAll('[data-back]').forEach(b=>b.onclick=openMenu);
  $('#pause-btn').onclick=()=>pauseGame(true);$('#resume-btn').onclick=()=>pauseGame(false);
  $('#pause-restart').onclick=()=>startDrive(freeDrive);$('#pause-menu').onclick=openMenu;
  $('#reset-btn').onclick=resetVehicle;$('#camera-btn').onclick=toggleCamera;
  $('#pause-btn').addEventListener('dblclick',openMenu);
  $('#finish-menu').onclick=openMenu;$('#finish-next').onclick=()=>{
    if(activeLevel===0&&levelUnlocked>0){activeLevel=1;startDrive(false);}
    else showScreen('routes-screen');
  };
  $('#quality-select').value=quality;$('#quality-select').onchange=e=>{quality=e.target.value;applyQuality();save();};
  $('#assist-toggle').checked=assist;$('#assist-toggle').onchange=e=>{assist=e.target.checked;save();};
  $('#sound-range').oninput=()=>{if(audioCtx)updateAudio(0,0);};
  $('.sound-toggle').onclick=()=>{muted=!muted;$('.sound-toggle span').textContent=muted?'SOUND OFF':'SOUND ON';if(audioCtx)updateAudio(0,0);};
  $('#vehicle-selector').onclick=e=>{const btn=e.target.closest('[data-vehicle]');if(!btn)return;vehicleIndex=Number(btn.dataset.vehicle);save();updateGarage();};
  $('#mobile-play').onclick=()=>{document.documentElement.requestFullscreen?.().catch(()=>{});startDrive(false);};
  $('#route-credits').textContent=String(credits).padStart(3,'0');
  document.querySelectorAll('[data-control]').forEach(btn=>{
    const name=btn.dataset.control;
    const down=e=>{e.preventDefault();touch[name]=true;btn.setPointerCapture?.(e.pointerId);};
    const up=e=>{e.preventDefault();touch[name]=false;};
    btn.addEventListener('pointerdown',down);btn.addEventListener('pointerup',up);btn.addEventListener('pointercancel',up);btn.addEventListener('lostpointercapture',up);
  });
  document.querySelectorAll('.route-card').forEach(card=>card.onclick=()=>{
    const level=Number(card.dataset.level);
    if(level>levelUnlocked){showToast('COMPLETE CLOUDLINE PASS TO UNLOCK');return;}
    activeLevel=level;
    refreshRouteCards();
  });
  refreshRouteCards();
}
function refreshRouteCards(){
  document.querySelectorAll('.route-card').forEach(card=>{
    const level=Number(card.dataset.level);
    card.classList.toggle('locked',level>levelUnlocked);
    card.classList.toggle('selected',level===activeLevel);
    const lock=card.querySelector('.route-lock');
    if(lock)lock.textContent=level>levelUnlocked?'⌑':'✓';
    const note=card.querySelector('.route-copy>small');
    if(note)note.textContent=level>levelUnlocked?'COMPLETE CLOUDLINE PASS TO UNLOCK':'UNLOCKED · 5 CHECKPOINTS';
  });
  $('#route-start').querySelector('span').textContent=activeLevel===0?'DRIVE CLOUDLINE PASS':'DRIVE RAINFOREST DESCENT';
  $('#route-credits').textContent=String(credits).padStart(3,'0');
}
function applyQuality(){
  const scale=quality==='low'?.85:quality==='high'?1.7:1.3;
  renderer.setPixelRatio(Math.min(devicePixelRatio,scale));
  sun.shadow.mapSize.set(quality==='high'?2048:quality==='low'?512:1024,quality==='high'?2048:quality==='low'?512:1024);
  sun.shadow.needsUpdate=true;
}

let lastFrame=performance.now();
function animate(now){
  requestAnimationFrame(animate);
  const rawDt=Math.max(0,(now-lastFrame)/1000),dt=Math.min(rawDt,.04);lastFrame=now;
  if(world){
    if(started&&!paused&&!finished){
      if(!freeDrive)elapsed+=rawDt;
      const state=applyVehicleForces(dt);
      world.timestep=dt;
      world.step();
      setJeepFromPhysics();
      jeep.userData.wheels.forEach((w,i)=>{w.tire.rotation.x += state.speed*dt*1.35; if(w.front)w.group.rotation.y=state.steering*(i<2?.21:0);});
      updateHud(state);
    }
    updateCamera(dt);
  }
  if(toastTimer>0){toastTimer-=dt;if(toastTimer<=0)$('#toast').classList.remove('show');}
  renderer.render(scene,camera);
  if($('#garage-screen').classList.contains('active')&&previewJeep){previewJeep.rotation.y+=dt*.15;renderer.clearDepth();renderer.render(garagePreviewScene,previewCamera);}
}

window.addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  keys.add(e.code);
  if(e.code==='KeyC'&&started)toggleCamera();
  if(e.code==='KeyR'&&started)resetVehicle();
  if(e.code==='Escape'&&started)pauseGame(!paused);
});
window.addEventListener('keyup',e=>keys.delete(e.code));
window.addEventListener('blur',()=>{keys.clear();Object.keys(touch).forEach(k=>touch[k]=false);});
window.addEventListener('resize',()=>{
  camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);
  previewCamera.aspect=innerWidth/innerHeight;previewCamera.updateProjectionMatrix();
  if(innerWidth<850&&started)$('#touch-controls').style.display='flex';
  if(innerWidth>=850)$('#touch-controls').style.display='none';
});
renderer.domElement.addEventListener('pointerdown',e=>{if($('#garage-screen').classList.contains('active'))renderer.domElement.dataset.dragX=e.clientX;});
renderer.domElement.addEventListener('pointermove',e=>{if($('#garage-screen').classList.contains('active')&&renderer.domElement.dataset.dragX){const dx=e.clientX-Number(renderer.domElement.dataset.dragX);if(previewJeep)previewJeep.rotation.y+=dx*.012;renderer.domElement.dataset.dragX=e.clientX;}});
renderer.domElement.addEventListener('pointerup',()=>delete renderer.domElement.dataset.dragX);

async function init(){
  physicsSceneData=drawScenery();
  activeLevel=0;gatesByLevel[0].push(...makeGates());
  activeLevel=1;roadInfo.length=0;roadInfo.push(...roadInfos[1]);gatesByLevel[1].push(...makeGates());
  activeLevel=0;roadInfo.length=0;roadInfo.push(...roadInfos[0]);gates=gatesByLevel[0];
  loadJeep();
  createCockpit();
  updateGarage();setupUI();applyQuality();
  camera.position.set(0,10,15);camera.lookAt(0,0,0);
  const mobile=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  showScreen('main-menu');
  if(mobile)$('#mobile-start').classList.add('show');
  requestAnimationFrame(animate);
}
init().catch(error=>{console.error('Hill Trails failed to initialize:',error);showToast('GAME COULD NOT START · CHECK CONSOLE');});
