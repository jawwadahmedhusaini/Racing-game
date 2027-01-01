import {Document, NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier} from 'meshoptimizer';
import {statSync} from 'node:fs';
import * as THREE from 'three';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

function extractPrim(prim) {
  const posAcc = prim.getAttribute('POSITION');
  if (!posAcc || posAcc.getCount() < 3) return null;
  const nrmAcc = prim.getAttribute('NORMAL');
  const uvAcc = prim.getAttribute('TEXCOORD_0');
  const idxAcc = prim.getIndices();
  const count = posAcc.getCount();

  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const p = posAcc.getElement(i, [0, 0, 0]);
    positions[i * 3] = p[0]; positions[i * 3 + 1] = p[1]; positions[i * 3 + 2] = p[2];
    if (nrmAcc) {
      const n = nrmAcc.getElement(i, [0, 1, 0]);
      normals[i * 3] = n[0]; normals[i * 3 + 1] = n[1]; normals[i * 3 + 2] = n[2];
    } else {
      normals[i * 3 + 1] = 1;
    }
    if (uvAcc) {
      const t = uvAcc.getElement(i, [0, 0]);
      uvs[i * 2] = t[0]; uvs[i * 2 + 1] = t[1];
    }
  }
  let indices;
  if (idxAcc) {
    const raw = idxAcc.getArray();
    indices = new Uint32Array(raw.length);
    for (let i = 0; i < raw.length; i++) indices[i] = raw[i];
  } else {
    indices = new Uint32Array(count);
    for (let i = 0; i < count; i++) indices[i] = i;
  }
  return {positions, normals, uvs, indices};
}

function mergeBuckets(chunks) {
  let totalVerts = 0, totalIdx = 0;
  for (const ch of chunks) { totalVerts += ch.positions.length / 3; totalIdx += ch.indices.length; }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIdx);
  let vOff = 0, iOff = 0;
  for (const ch of chunks) {
    positions.set(ch.positions, vOff * 3);
    normals.set(ch.normals, vOff * 3);
    uvs.set(ch.uvs, vOff * 2);
    for (let i = 0; i < ch.indices.length; i++) indices[iOff + i] = ch.indices[i] + vOff;
    vOff += ch.positions.length / 3;
    iOff += ch.indices.length;
  }
  return {positions, normals, uvs, indices};
}

function compactSubset(chunk, triIndices) {
  if (!triIndices || triIndices.length < 3) return null;
  const remap = new Int32Array(chunk.positions.length / 3).fill(-1);
  let next = 0;
  const newIndices = new Uint32Array(triIndices.length);
  for (let i = 0; i < triIndices.length; i++) {
    const oldV = triIndices[i];
    let nv = remap[oldV];
    if (nv === -1) { nv = next++; remap[oldV] = nv; }
    newIndices[i] = nv;
  }
  const newPos = new Float32Array(next * 3);
  const newNrm = new Float32Array(next * 3);
  const newUvs = new Float32Array(next * 2);
  for (let oldV = 0; oldV < remap.length; oldV++) {
    const nv = remap[oldV];
    if (nv === -1) continue;
    newPos[nv * 3] = chunk.positions[oldV * 3];
    newPos[nv * 3 + 1] = chunk.positions[oldV * 3 + 1];
    newPos[nv * 3 + 2] = chunk.positions[oldV * 3 + 2];
    newNrm[nv * 3] = chunk.normals[oldV * 3];
    newNrm[nv * 3 + 1] = chunk.normals[oldV * 3 + 1];
    newNrm[nv * 3 + 2] = chunk.normals[oldV * 3 + 2];
    newUvs[nv * 2] = chunk.uvs[oldV * 2];
    newUvs[nv * 2 + 1] = chunk.uvs[oldV * 2 + 1];
  }
  return {positions: newPos, normals: newNrm, uvs: newUvs, indices: newIndices};
}

function weldChunk(chunk, grid) {
  const inv = 1 / grid;
  const p = chunk.positions;
  const vCount = p.length / 3;
  const map = new Map();
  const remap = new Int32Array(vCount);
  const keep = [];
  for (let i = 0; i < vCount; i++) {
    const k = `${Math.round(p[i * 3] * inv)},${Math.round(p[i * 3 + 1] * inv)},${Math.round(p[i * 3 + 2] * inv)}`;
    let nv = map.get(k);
    if (nv === undefined) { nv = keep.length; map.set(k, nv); keep.push(i); }
    remap[i] = nv;
  }
  const newPos = new Float32Array(keep.length * 3);
  const newNrm = new Float32Array(keep.length * 3);
  const newUvs = new Float32Array(keep.length * 2);
  for (let nv = 0; nv < keep.length; nv++) {
    const ov = keep[nv];
    newPos[nv * 3] = p[ov * 3]; newPos[nv * 3 + 1] = p[ov * 3 + 1]; newPos[nv * 3 + 2] = p[ov * 3 + 2];
    newNrm[nv * 3] = chunk.normals[ov * 3]; newNrm[nv * 3 + 1] = chunk.normals[ov * 3 + 1]; newNrm[nv * 3 + 2] = chunk.normals[ov * 3 + 2];
    newUvs[nv * 2] = chunk.uvs[ov * 2]; newUvs[nv * 2 + 1] = chunk.uvs[ov * 2 + 1];
  }
  const idx = new Uint32Array(chunk.indices.length);
  let outLen = 0;
  for (let i = 0; i < chunk.indices.length; i += 3) {
    const a = remap[chunk.indices[i]], b = remap[chunk.indices[i + 1]], c = remap[chunk.indices[i + 2]];
    if (a === b || b === c || a === c) continue;
    idx[outLen++] = a; idx[outLen++] = b; idx[outLen++] = c;
  }
  return {positions: newPos, normals: newNrm, uvs: newUvs, indices: idx.subarray(0, outLen)};
}

function decimateAggressively(chunk, targetTris) {
  let src = weldChunk(chunk, 0.012);
  const targetIdx = Math.max(36, Math.floor(targetTris) * 3);
  if (src.indices.length <= targetIdx) return src;
  // Pass 1: standard meshopt simplify
  let [s1] = MeshoptSimplifier.simplify(src.indices, src.positions, 3, targetIdx, 0.35);
  if (s1 && s1.length >= 12) src = compactSubset(src, s1) ?? src;
  // Pass 2: if still well above budget (disconnected micro-parts / treads), use sloppy simplifier
  if (src.indices.length > targetIdx * 1.4) {
    try {
      const [s2] = MeshoptSimplifier.simplifySloppy(src.indices, src.positions, 3, targetIdx, 0.35);
      if (s2 && s2.length >= 12 && s2.length < src.indices.length) {
        src = compactSubset(src, s2) ?? src;
      }
    } catch { /* keep pass 1 */ }
  }
  // Recompute clean smooth normals so silhouette shading stays crisp.
  const nrm = src.normals;
  nrm.fill(0);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let i = 0; i < src.indices.length; i += 3) {
    const i0 = src.indices[i] * 3, i1 = src.indices[i + 1] * 3, i2 = src.indices[i + 2] * 3;
    a.set(src.positions[i0], src.positions[i0 + 1], src.positions[i0 + 2]);
    b.set(src.positions[i1], src.positions[i1 + 1], src.positions[i1 + 2]);
    c.set(src.positions[i2], src.positions[i2 + 1], src.positions[i2 + 2]);
    ab.subVectors(b, a); ac.subVectors(c, a); fn.crossVectors(ab, ac);
    for (const k of [i0, i1, i2]) { nrm[k] += fn.x; nrm[k + 1] += fn.y; nrm[k + 2] += fn.z; }
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < nrm.length; i += 3) {
    v.set(nrm[i], nrm[i + 1], nrm[i + 2]).normalize();
    if (!Number.isFinite(v.x) || v.lengthSq() < 1e-6) v.set(0, 1, 0);
    nrm[i] = v.x; nrm[i + 1] = v.y; nrm[i + 2] = v.z;
  }
  return src;
}

function classifyLodMaterial(matName, isWheel) {
  if (matName.startsWith('Paint 1')) return 'Paint 1';
  if (matName === 'Glass' || matName === 'Vitres') return 'Glass';
  if (matName === 'Headlight') return 'Headlight';
  if (matName === 'Brakelight') return 'Brakelight';
  if (isWheel) {
    if (/rim|jante|wheel$|bianco|chrome|disc|visse|material\.11|material\.12/i.test(matName) && !/tread|tyre|tire|wheel_001/i.test(matName)) return 'Rim2';
    return 'Tire';
  }
  if (/chrome|metal|alum|allum|silver|grey/i.test(matName)) return 'MetalTrim';
  return 'DarkTrim';
}

async function rescueLod(id, targetBodyTris, targetWheelTris) {
  const path = `public/assets/${id}-lod.glb`;
  const beforeMB = (statSync(path).size / 1024 / 1024).toFixed(2);
  const srcDoc = await io.read(path);
  const outDoc = new Document();
  const buffer = outDoc.createBuffer();
  const scene = outDoc.createScene(id);

  // Create lean canonical PBR LOD materials (zero bloated textures for solid-color hypercars).
  const mats = {
    'Paint 1': outDoc.createMaterial('Paint 1').setBaseColorFactor([0.85, 0.2, 0.15, 1]).setMetallicFactor(0.55).setRoughnessFactor(0.22),
    'Glass': outDoc.createMaterial('Glass').setBaseColorFactor([0.12, 0.18, 0.24, 0.78]).setMetallicFactor(0.25).setRoughnessFactor(0.04).setAlphaMode('BLEND'),
    'Headlight': outDoc.createMaterial('Headlight').setBaseColorFactor([0.95, 0.98, 1, 1]).setEmissiveFactor([0.85, 0.95, 1]),
    'Brakelight': outDoc.createMaterial('Brakelight').setBaseColorFactor([0.9, 0.08, 0.14, 1]).setEmissiveFactor([1, 0.1, 0.18]),
    'DarkTrim': outDoc.createMaterial('DarkTrim').setBaseColorFactor([0.08, 0.09, 0.11, 1]).setMetallicFactor(0.25).setRoughnessFactor(0.42),
    'MetalTrim': outDoc.createMaterial('MetalTrim').setBaseColorFactor([0.55, 0.58, 0.62, 1]).setMetallicFactor(0.75).setRoughnessFactor(0.28),
    'Rim2': outDoc.createMaterial('Rim2').setBaseColorFactor([0.45, 0.48, 0.52, 1]).setMetallicFactor(0.78).setRoughnessFactor(0.24),
    'Tire': outDoc.createMaterial('Tire').setBaseColorFactor([0.07, 0.07, 0.08, 1]).setMetallicFactor(0.04).setRoughnessFactor(0.84),
  };

  // Preserve textured livery on Paint 1 if present (e.g. Mustang GT3).
  for (const sm of srcDoc.getRoot().listMaterials()) {
    if (sm.getName().startsWith('Paint 1') && sm.getBaseColorTexture()) {
      const img = sm.getBaseColorTexture().getImage();
      const mime = sm.getBaseColorTexture().getMimeType() || 'image/jpeg';
      mats['Paint 1'].setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(outDoc.createTexture('livery').setImage(img).setMimeType(mime));
      break;
    }
  }

  let totalTris = 0;
  for (const srcNode of srcDoc.getRoot().listNodes()) {
    const srcMesh = srcNode.getMesh();
    if (!srcMesh) continue;
    const nodeName = srcNode.getName();
    const isWheel = /^Wheel/.test(nodeName);
    const grouped = new Map();
    let nodeRawTris = 0;
    for (const prim of srcMesh.listPrimitives()) {
      const ch = extractPrim(prim);
      if (!ch) continue;
      const cls = classifyLodMaterial(prim.getMaterial()?.getName() ?? '', isWheel);
      if (!grouped.has(cls)) grouped.set(cls, []);
      grouped.get(cls).push(ch);
      nodeRawTris += ch.indices.length / 3;
    }

    const outNode = outDoc.createNode(nodeName).setTranslation(srcNode.getTranslation());
    const outMesh = outDoc.createMesh(nodeName);
    const nodeBudget = isWheel ? targetWheelTris : targetBodyTris;
    for (const [cls, chunks] of grouped) {
      const merged = mergeBuckets(chunks);
      const raw = merged.indices.length / 3;
      const share = Math.max(cls === 'Paint 1' ? 4000 : 250, Math.round(nodeBudget * (raw / Math.max(1, nodeRawTris))));
      const dec = decimateAggressively(merged, share);
      if (!dec || dec.indices.length < 3) continue;
      const prim = outDoc.createPrimitive().setMaterial(mats[cls]);
      prim.setAttribute('POSITION', outDoc.createAccessor().setType('VEC3').setArray(dec.positions).setBuffer(buffer));
      prim.setAttribute('NORMAL', outDoc.createAccessor().setType('VEC3').setArray(dec.normals).setBuffer(buffer));
      prim.setAttribute('TEXCOORD_0', outDoc.createAccessor().setType('VEC2').setArray(dec.uvs).setBuffer(buffer));
      const idxArr = dec.positions.length / 3 < 65535 ? new Uint16Array(dec.indices) : dec.indices;
      prim.setIndices(outDoc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buffer));
      outMesh.addPrimitive(prim);
      totalTris += dec.indices.length / 3;
    }
    outNode.setMesh(outMesh);
    scene.addChild(outNode);
  }

  await io.write(path, outDoc);
  const afterMB = (statSync(path).size / 1024 / 1024).toFixed(2);
  console.log(`Rescued ${path}: ${beforeMB} MB -> ${afterMB} MB | ${Math.round(totalTris).toLocaleString()} tris | ${outDoc.getRoot().listMaterials().length} mats`);
}

await rescueLod('ferrari-laferrari', 14000, 1400);
await rescueLod('lamborghini-revuelto', 14000, 1400);
await rescueLod('ford-mustang-gt3', 14000, 1400);
