import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { USDZLoader } from "three/addons/loaders/USDZLoader.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";

const $ = selector => document.querySelector(selector);
const host = $("#viewport");
const scene = new THREE.Scene();
scene.background = new THREE.Color("#151622");

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
camera.position.set(6, 5, 8);

const renderer = new THREE.WebGLRenderer({ antialias:true, alpha:false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
host.appendChild(renderer.domElement);

const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.target.set(0, 0.5, 0);

scene.add(new THREE.HemisphereLight(0xe0e2ff, 0x404057, 2.1));
const keyLight = new THREE.DirectionalLight(0xffe7d0, 3.2);
keyLight.position.set(5, 9, 5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
scene.add(keyLight);
const fillLight = new THREE.PointLight(0x8e7aff, 35, 30);
fillLight.position.set(-5, 4, -3);
scene.add(fillLight);

const grid = new THREE.GridHelper(30, 30, 0x746a9a, 0x35364a);
scene.add(grid);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 300),
  new THREE.ShadowMaterial({ opacity:0.22 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.015;
ground.receiveShadow = true;
scene.add(ground);

const gizmo = new TransformControls(camera, renderer.domElement);
gizmo.addEventListener("dragging-changed", e => orbit.enabled = !e.value);
gizmo.addEventListener("objectChange", () => { syncProperties(); renderList(); });
scene.add(gizmo.getHelper());

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let selected = null;
let drawing = false;
let activeStroke = null;
let strokePoints = [];
const drawPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const undoStack = [];
const status = text => { $("#status").textContent = text; };

function editableRoots() {
  return scene.children.filter(o => o.userData.editorObject);
}
function allMaterials(root) {
  const result = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    result.push(...mats.filter(Boolean));
  });
  return result;
}
function mainMaterial(root) {
  return allMaterials(root).find(m => m.color) || null;
}
function pushUndo() {
  if (!selected) return;
  undoStack.push({
    object:selected,
    position:selected.position.clone(),
    rotation:selected.rotation.clone(),
    scale:selected.scale.clone()
  });
  if (undoStack.length > 40) undoStack.shift();
}
function addObject(obj, name) {
  obj.name = name || obj.name || "Object";
  obj.userData.editorObject = true;
  obj.traverse(o => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
  if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; }
  scene.add(obj);
  selectObject(obj);
  renderList();
  status(`Added ${obj.name}`);
}
function addPrimitive(type) {
  let geometry;
  if (type === "Cube") geometry = new THREE.BoxGeometry(1, 1, 1);
  if (type === "Sphere") geometry = new THREE.SphereGeometry(0.65, 32, 24);
  if (type === "Plane") geometry = new THREE.PlaneGeometry(2, 2);

  const colors = { Cube:"#8b7cff", Sphere:"#ff729f", Plane:"#54d6c8" };
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color:colors[type], roughness:0.42, metalness:0.08
  }));
  if (type === "Plane") mesh.rotation.x = -Math.PI / 2;
  addObject(mesh, type);
}
function selectObject(obj) {
  selected = obj;
  gizmo.attach(obj);
  renderList();
  renderProperties();
}
function renderList() {
  const list = $("#objectList");
  list.replaceChildren();
  const roots = editableRoots();
  $("#emptyHint").hidden = roots.length > 0;

  for (const obj of roots) {
    const row = document.createElement("button");
    row.className = "object-row" + (obj === selected ? " selected" : "");
    const icon = document.createElement("span");
    icon.className = "object-icon";
    icon.textContent = obj.isLine ? "〰" : obj.isMesh ? "◈" : "▣";
    const label = document.createElement("span");
    label.textContent = obj.name || obj.type;
    row.append(icon, label);
    row.onclick = () => selectObject(obj);
    list.appendChild(row);
  }
}
function numberInput(label, key) {
  return `<label class="field"><span>${label}</span><input data-key="${key}" type="number" step="0.1"></label>`;
}
function renderProperties() {
  const panel = $("#properties");
  if (!selected) {
    panel.innerHTML = '<p class="hint">Select an object to edit its transform and material.</p>';
    return;
  }

  const mat = mainMaterial(selected);
  panel.innerHTML = `
    <label class="field"><span>Name</span><input id="objectName" type="text"></label>
    <div class="section">Position</div>
    <div class="triple">${numberInput("X","x")}${numberInput("Y","y")}${numberInput("Z","z")}</div>
    <div class="section">Rotation · degrees</div>
    <div class="triple">${numberInput("X","rx")}${numberInput("Y","ry")}${numberInput("Z","rz")}</div>
    <div class="section">Scale</div>
    <div class="triple">${numberInput("X","sx")}${numberInput("Y","sy")}${numberInput("Z","sz")}</div>
    <div class="section">Material</div>
    <label class="field"><span>Base color</span><input id="matColor" type="color" value="#ffffff"></label>
    <label class="field"><span>Roughness</span><input id="roughness" type="range" min="0" max="1" step="0.01"></label>
    <label class="field"><span>Metalness</span><input id="metalness" type="range" min="0" max="1" step="0.01"></label>
    <label class="field"><span>Opacity</span><input id="opacity" type="range" min="0" max="1" step="0.01"></label>
    <label class="field"><span>Texture map</span><input id="textureFile" type="file" accept="image/*"></label>
    <div class="section">Object</div>
    <div class="tool-grid">
      <button id="duplicate">Duplicate</button>
      <button id="delete" class="danger">Delete</button>
    </div>
  `;
  $("#objectName").value = selected.name || "";
  $("#objectName").oninput = e => { selected.name = e.target.value || "Object"; renderList(); };

  const defaults = { color:"#ffffff", roughness:0.6, metalness:0, opacity:1 };
  if (mat) {
    defaults.color = "#" + mat.color.getHexString();
    defaults.roughness = mat.roughness ?? 0.6;
    defaults.metalness = mat.metalness ?? 0;
    defaults.opacity = mat.opacity ?? 1;
  }
  $("#matColor").value = defaults.color;
  $("#roughness").value = defaults.roughness;
  $("#metalness").value = defaults.metalness;
  $("#opacity").value = defaults.opacity;

  panel.querySelectorAll("[data-key]").forEach(input => {
    input.onchange = () => { pushUndo(); applyTransformFields(); };
  });
  $("#matColor").oninput = applyMaterial;
  $("#roughness").oninput = applyMaterial;
  $("#metalness").oninput = applyMaterial;
  $("#opacity").oninput = applyMaterial;
  $("#textureFile").onchange = loadTexture;
  $("#duplicate").onclick = duplicateSelected;
  $("#delete").onclick = deleteSelected;
  syncProperties();
}
function syncProperties() {
  if (!selected) return;
  const vals = {
    x:selected.position.x, y:selected.position.y, z:selected.position.z,
    rx:THREE.MathUtils.radToDeg(selected.rotation.x),
    ry:THREE.MathUtils.radToDeg(selected.rotation.y),
    rz:THREE.MathUtils.radToDeg(selected.rotation.z),
    sx:selected.scale.x, sy:selected.scale.y, sz:selected.scale.z
  };
  for (const [key, value] of Object.entries(vals)) {
    const input = $(`#properties [data-key="${key}"]`);
    if (input && document.activeElement !== input) input.value = Number(value.toFixed(3));
  }
}
function applyTransformFields() {
  if (!selected) return;
  const v = key => Number($(`#properties [data-key="${key}"]`).value) || 0;
  selected.position.set(v("x"), v("y"), v("z"));
  selected.rotation.set(
    THREE.MathUtils.degToRad(v("rx")),
    THREE.MathUtils.degToRad(v("ry")),
    THREE.MathUtils.degToRad(v("rz"))
  );
  selected.scale.set(v("sx"), v("sy"), v("sz"));
  renderList();
}
function applyMaterial() {
  if (!selected) return;
  const color = $("#matColor").value;
  const rough = Number($("#roughness").value);
  const metal = Number($("#metalness").value);
  const opacity = Number($("#opacity").value);
  allMaterials(selected).forEach(mat => {
    if (!mat.color) return;
    mat.color.set(color);
    mat.roughness = rough;
    mat.metalness = metal;
    mat.opacity = opacity;
    mat.transparent = opacity < 1;
    mat.needsUpdate = true;
  });
}
function loadTexture(event) {
  const file = event.target.files?.[0];
  if (!file || !selected) return;
  const url = URL.createObjectURL(file);
  new THREE.TextureLoader().load(url, texture => {
    texture.colorSpace = THREE.SRGBColorSpace;
    let changed = false;
    allMaterials(selected).forEach(mat => {
      if ("map" in mat) { mat.map = texture; mat.needsUpdate = true; changed = true; }
    });
    status(changed ? "Texture applied" : "Selected material cannot use a color map");
    URL.revokeObjectURL(url);
  }, undefined, error => {
    alert("Texture load failed: " + error.message);
    URL.revokeObjectURL(url);
  });
}
function deleteSelected() {
  if (!selected) return;
  const old = selected;
  gizmo.detach();
  scene.remove(old);
  old.traverse(o => {
    o.geometry?.dispose();
    if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
    else o.material?.dispose();
  });
  selected = null;
  renderList();
  renderProperties();
  status("Object deleted");
}
function duplicateSelected() {
  if (!selected) return;
  const copy = selected.clone(true);
  copy.name = `${selected.name || "Object"} copy`;
  copy.position.x += 0.5;
  copy.position.z += 0.5;
  copy.userData.editorObject = true;
  addObject(copy, copy.name);
}
function setDrawMode(enabled) {
  drawing = enabled;
  $("#drawMode").classList.toggle("active", drawing);
  $("#viewportBadge").classList.toggle("draw", drawing);
  $("#viewportBadge").textContent = drawing
    ? "Draw mode · drag on the ground to sketch · Esc to exit"
    : "Drag to orbit · Scroll to zoom · Right-drag to pan";
  orbit.enabled = !drawing;
  gizmo.enabled = !drawing;
}
function groundPoint(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(pointer, camera);
  const result = new THREE.Vector3();
  return raycaster.ray.intersectPlane(drawPlane, result) ? result : null;
}

renderer.domElement.addEventListener("pointerdown", event => {
  if (!drawing || event.button !== 0) return;
  const point = groundPoint(event);
  if (!point) return;
  renderer.domElement.setPointerCapture(event.pointerId);
  strokePoints = [point];
  activeStroke = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(strokePoints),
    new THREE.LineBasicMaterial({ color:$("#drawColor").value })
  );
  activeStroke.name = "Drawing";
  activeStroke.userData.editorObject = true;
  scene.add(activeStroke);
  renderList();
});
renderer.domElement.addEventListener("pointermove", event => {
  if (!drawing || !activeStroke) return;
  const point = groundPoint(event);
  if (!point || point.distanceTo(strokePoints.at(-1)) < 0.035) return;
  strokePoints.push(point);
  activeStroke.geometry.setFromPoints(strokePoints);
});
renderer.domElement.addEventListener("pointerup", () => {
  if (!activeStroke) return;
  activeStroke.geometry.dispose();
  activeStroke.geometry = new THREE.BufferGeometry().setFromPoints(strokePoints);
  activeStroke = null;
  strokePoints = [];
  status("Drawing added");
  renderList();
});

$("#drawMode").onclick = () => setDrawMode(!drawing);
$("#addCube").onclick = () => addPrimitive("Cube");
$("#addSphere").onclick = () => addPrimitive("Sphere");
$("#addPlane").onclick = () => addPrimitive("Plane");
$("#clearScene").onclick = () => {
  for (const obj of [...editableRoots()]) {
    scene.remove(obj);
    obj.traverse(o => {
      o.geometry?.dispose();
      if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
      else o.material?.dispose();
    });
  }
  gizmo.detach();
  selected = null;
  renderList();
  renderProperties();
  status("Scene cleared");
};

document.querySelectorAll("[data-mode]").forEach(button => {
  button.onclick = () => {
    document.querySelectorAll("[data-mode]").forEach(b => b.classList.remove("active"));
    button.classList.add("active");
    gizmo.setMode(button.dataset.mode);
  };
});

$("#importFile").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  status(`Importing ${file.name}…`);
  try {
    const ext = file.name.split(".").pop().toLowerCase();
    let object;
    if (ext === "glb" || ext === "gltf") object = (await new GLTFLoader().loadAsync(url)).scene;
    else if (ext === "obj") object = await new OBJLoader().loadAsync(url);
    else if (ext === "usdz") object = await new USDZLoader().loadAsync(url);
    else throw new Error("Supported formats: USDZ, GLB, GLTF, OBJ");
    addObject(object, file.name);
    status(`Imported ${file.name}`);
  } catch (error) {
    console.error(error);
    alert("Import failed: " + error.message);
    status("Import failed");
  } finally {
    URL.revokeObjectURL(url);
    event.target.value = "";
  }
});

$("#exportUSDZ").onclick = async () => {
  const button = $("#exportUSDZ");
  button.disabled = true;
  status("Preparing USDZ…");
  try {
    const exportScene = new THREE.Scene();
    for (const obj of editableRoots()) exportScene.add(obj.clone(true));

    // No { ar: true } option: USDZExporter expects an AR options object,
    // not a boolean. Export without AR anchoring options for broad compatibility.
    const bytes = await new USDZExporter().parseAsync(exportScene);
    const blob = new Blob([bytes], { type:"model/vnd.usdz+zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "orbit-scene.usdz";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status("USDZ exported");
  } catch (error) {
    console.error("USDZ export error:", error);
    alert("USDZ export failed: " + error.message);
    status("Export failed");
  } finally {
    button.disabled = false;
  }
};

window.addEventListener("keydown", event => {
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;
  if (event.key === "Escape" && drawing) setDrawMode(false);
  if (event.key.toLowerCase() === "w") gizmo.setMode("translate");
  if (event.key.toLowerCase() === "e") gizmo.setMode("rotate");
  if (event.key.toLowerCase() === "r") gizmo.setMode("scale");
  if ((event.key === "Delete" || event.key === "Backspace") && selected) deleteSelected();
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
    event.preventDefault(); duplicateSelected();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    const state = undoStack.pop();
    if (state) {
      state.object.position.copy(state.position);
      state.object.rotation.copy(state.rotation);
      state.object.scale.copy(state.scale);
      selectObject(state.object);
      status("Transform undone");
    }
  }
});

renderer.domElement.addEventListener("pointerdown", event => {
  if (drawing || gizmo.dragging || event.button !== 0) return;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(pointer, camera);
  const meshes = [];
  for (const root of editableRoots()) {
    root.traverse(o => { if (o.isMesh) meshes.push(o); });
  }
  const hit = raycaster.intersectObjects(meshes, false)[0]?.object;
  if (hit) {
    let root = hit;
    while (root.parent && root.parent !== scene) root = root.parent;
    selectObject(root.userData.editorObject ? root : hit);
  }
});

new ResizeObserver(() => {
  const width = host.clientWidth;
  const height = host.clientHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}).observe(host);

function animate() {
  requestAnimationFrame(animate);
  orbit.update();
  renderer.render(scene, camera);
}
animate();
renderList();
