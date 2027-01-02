import {Document, NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier} from 'meshoptimizer';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as THREE from 'three';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

const tmpDir = mkdtempSync(join(tmpdir(), 'apex-v6-stage2-'));

function resizeImageBuffer(bytes, mimeType, maxSize, preferJpeg) {
  const inExt = mimeType.includes('png') ? '.png' : mimeType.includes('webp') ? '.webp' : '.jpg';
  const inFile = join(tmpDir, `in_${Math.random().toString(36).slice(2)}${inExt}`);
  const outFile = join(tmpDir, `out_${Math.random().toString(36).slice(2)}.bin`);
  writeFileSync(inFile, bytes);
  const py = `
import sys
from PIL import Image
im = Image.open(sys.argv[1])
max_s = int(sys.argv[3])
if max(im.size) > max_s:
    im.thumbnail((max_s, max_s), Image.Resampling.LANCZOS)
has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
if has_alpha:
    rgba = im.convert('RGBA')
    extrema = rgba.getchannel('A').getextrema()
    has_alpha = extrema[0] < 250
if has_alpha or sys.argv[4] == '0':
    im.convert('RGBA' if has_alpha else 'RGB').save(sys.argv[2], format='PNG', optimize=True)
    print('image/png')
else:
    im.convert('RGB').save(sys.argv[2], format='JPEG', quality=85, subsampling=0, optimize=True)
    print('image/jpeg')
`;
  const outMime = execFileSync('python3', ['-c', py, inFile, outFile, String(maxSize), preferJpeg ? '1' : '0'], {encoding: 'utf8'}).trim();
  const outBytes = readFileSync(outFile);
  return {bytes: outBytes, mimeType: outMime};
}

function getWorldMatrix(node) {
  const chain = [];
  let cur = node;
  while (cur) {
    chain.push(cur);
    cur = cur.getParentNode?.() ?? null;
  }
  const m = new THREE.Matrix4();
  for (let i = chain.length - 1; i >= 0; i--) {
    const n = chain[i];
    const lm = new THREE.Matrix4().compose(
      new THREE.Vector3(...n.getTranslation()),
      new THREE.Quaternion(...n.getRotation()),
      new THREE.Vector3(...n.getScale()),
    );
    m.multiply(lm);
  }
  return m;
}

function ancestorChainNames(node) {
  const names = [];
  let cur = node;
  while (cur) {
    names.push(cur.getName());
    cur = cur.getParentNode?.() ?? null;
  }
  return names;
}

function extractBakedPrim(prim, matrix) {
  const posAcc = prim.getAttribute('POSITION');
  if (!posAcc) return null;
  const count = posAcc.getCount();
  if (count < 3) return null;
  const nrmAcc = prim.getAttribute('NORMAL');
  const uvAcc = prim.getAttribute('TEXCOORD_0');
  const idxAcc = prim.getIndices();

  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const normalMat = new THREE.Matrix3().getNormalMatrix(matrix);
  const v = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const p = posAcc.getElement(i, [0, 0, 0]);
    v.set(p[0], p[1], p[2]).applyMatrix4(matrix);
    positions[i * 3] = v.x;
    positions[i * 3 + 1] = v.y;
    positions[i * 3 + 2] = v.z;

    if (nrmAcc) {
      const n = nrmAcc.getElement(i, [0, 1, 0]);
      v.set(n[0], n[1], n[2]).applyMatrix3(normalMat).normalize();
      if (!Number.isFinite(v.x) || v.lengthSq() < 1e-6) v.set(0, 1, 0);
      normals[i * 3] = v.x;
      normals[i * 3 + 1] = v.y;
      normals[i * 3 + 2] = v.z;
    } else {
      normals[i * 3 + 1] = 1;
    }

    if (uvAcc) {
      const t = uvAcc.getElement(i, [0, 0]);
      uvs[i * 2] = t[0];
      uvs[i * 2 + 1] = t[1];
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

  if (matrix.determinant() < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
  }

  if (!nrmAcc) {
    normals.fill(0);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i] * 3, i1 = indices[i + 1] * 3, i2 = indices[i + 2] * 3;
      a.set(positions[i0], positions[i0 + 1], positions[i0 + 2]);
      b.set(positions[i1], positions[i1 + 1], positions[i1 + 2]);
      c.set(positions[i2], positions[i2 + 1], positions[i2 + 2]);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      fn.crossVectors(ab, ac);
      for (const k of [i0, i1, i2]) {
        normals[k] += fn.x;
        normals[k + 1] += fn.y;
        normals[k + 2] += fn.z;
      }
    }
    for (let i = 0; i < count; i++) {
      v.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]).normalize();
      if (!Number.isFinite(v.x) || v.lengthSq() < 1e-6) v.set(0, 1, 0);
      normals[i * 3] = v.x;
      normals[i * 3 + 1] = v.y;
      normals[i * 3 + 2] = v.z;
    }
  }

  return {positions, normals, uvs, indices};
}

function compactSubset(chunk, triIndices) {
  if (triIndices.length < 3) return null;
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

function splitChunkByQuadrant(chunk) {
  const buckets = {WheelFrontL: [], WheelFrontR: [], WheelRearL: [], WheelRearR: []};
  const p = chunk.positions;
  const idx = chunk.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const cx = (p[a * 3] + p[b * 3] + p[c * 3]) / 3;
    const cz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3;
    const key = (cz >= 0 ? 'WheelFront' : 'WheelRear') + (cx < 0 ? 'L' : 'R');
    buckets[key].push(a, b, c);
  }
  const out = {};
  for (const [k, list] of Object.entries(buckets)) {
    const sub = compactSubset(chunk, list);
    if (sub) out[k] = sub;
  }
  return out;
}

function mergeBuckets(chunks) {
  let totalVerts = 0, totalIdx = 0;
  for (const ch of chunks) {
    totalVerts += ch.positions.length / 3;
    totalIdx += ch.indices.length;
  }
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

function weldChunk(chunk, grid = 1e-4) {
  const inv = 1 / grid;
  const p = chunk.positions;
  const vCount = p.length / 3;
  const map = new Map();
  const remap = new Int32Array(vCount);
  const keep = [];
  for (let i = 0; i < vCount; i++) {
    const k = `${Math.round(p[i * 3] * inv)},${Math.round(p[i * 3 + 1] * inv)},${Math.round(p[i * 3 + 2] * inv)}`;
    let nv = map.get(k);
    if (nv === undefined) {
      nv = keep.length;
      map.set(k, nv);
      keep.push(i);
    }
    remap[i] = nv;
  }
  if (keep.length === vCount) return chunk;
  const newPos = new Float32Array(keep.length * 3);
  const newNrm = new Float32Array(keep.length * 3);
  const newUvs = new Float32Array(keep.length * 2);
  for (let nv = 0; nv < keep.length; nv++) {
    const ov = keep[nv];
    newPos[nv * 3] = p[ov * 3];
    newPos[nv * 3 + 1] = p[ov * 3 + 1];
    newPos[nv * 3 + 2] = p[ov * 3 + 2];
    newNrm[nv * 3] = chunk.normals[ov * 3];
    newNrm[nv * 3 + 1] = chunk.normals[ov * 3 + 1];
    newNrm[nv * 3 + 2] = chunk.normals[ov * 3 + 2];
    newUvs[nv * 2] = chunk.uvs[ov * 2];
    newUvs[nv * 2 + 1] = chunk.uvs[ov * 2 + 1];
  }
  const idx = new Uint32Array(chunk.indices.length);
  let outLen = 0;
  for (let i = 0; i < chunk.indices.length; i += 3) {
    const a = remap[chunk.indices[i]];
    const b = remap[chunk.indices[i + 1]];
    const c = remap[chunk.indices[i + 2]];
    if (a === b || b === c || a === c) continue;
    idx[outLen++] = a;
    idx[outLen++] = b;
    idx[outLen++] = c;
  }
  return {positions: newPos, normals: newNrm, uvs: newUvs, indices: idx.subarray(0, outLen)};
}

function simplifyChunk(chunk, ratio, isLod = false, maxErr = null, weldGrid = 0) {
  if (ratio >= 0.99 || chunk.indices.length < 180) return chunk;
  const src = weldGrid > 0 ? weldChunk(chunk, weldGrid) : chunk;
  const targetCount = Math.max(60, Math.floor((src.indices.length * ratio) / 3) * 3);
  if (targetCount >= src.indices.length) return src;
  const err = maxErr ?? (isLod ? 0.12 : 0.018);
  let [simplified] = MeshoptSimplifier.simplify(src.indices, src.positions, 3, targetCount, err);
  if ((!simplified || simplified.length > targetCount * 1.6) && (isLod || src.indices.length > 36000)) {
    try {
      const [sloppy] = MeshoptSimplifier.simplifySloppy(src.indices, src.positions, 3, targetCount, isLod ? 0.18 : 0.025);
      if (sloppy && sloppy.length >= 12 && (!simplified || sloppy.length < simplified.length)) {
        simplified = sloppy;
      }
    } catch { /* Keep regular simplified mesh if sloppy asserts on tiny geometry. */ }
  }
  if (!simplified || simplified.length < 12) return src;
  return compactSubset(src, simplified) ?? src;
}

function copyMaterial(outDoc, srcMat, canonicalName, texCache, maxTexSize, isLod = false) {
  const mat = outDoc.createMaterial(canonicalName);
  const baseFactor = srcMat ? srcMat.getBaseColorFactor() : [0.8, 0.8, 0.8, 1];
  mat.setBaseColorFactor(baseFactor);
  mat.setMetallicFactor(srcMat ? srcMat.getMetallicFactor() : 0.2);
  mat.setRoughnessFactor(srcMat ? srcMat.getRoughnessFactor() : 0.5);
  mat.setEmissiveFactor(srcMat ? srcMat.getEmissiveFactor() : [0, 0, 0]);
  mat.setDoubleSided(srcMat ? srcMat.getDoubleSided() : false);
  if (srcMat && srcMat.getAlphaMode() === 'MASK') {
    mat.setAlphaMode('MASK');
    mat.setAlphaCutoff(srcMat.getAlphaCutoff());
  } else if (srcMat && srcMat.getAlphaMode() === 'BLEND' && canonicalName !== 'Glass') {
    mat.setAlphaMode('BLEND');
  }

  const isInterior = /^int_|alcantara|pelle|cuciture|interior|seat|steer/i.test(srcMat?.getName() ?? '');
  const transferTex = (srcTex, isColor) => {
    if (!srcTex) return null;
    const img = srcTex.getImage();
    if (!img || img.byteLength === 0) return null;
    const texCap = isLod ? Math.min(maxTexSize, 512) : isInterior ? Math.min(maxTexSize, 1024) : maxTexSize;
    const key = `${srcTex.getName()}:${img.byteLength}:${texCap}:${isColor ? 1 : 0}`;
    if (texCache.has(key)) return texCache.get(key);
    const {bytes, mimeType} = resizeImageBuffer(img, srcTex.getMimeType() || 'image/png', texCap, true);
    const tex = outDoc.createTexture(srcTex.getName() || 'tex').setImage(bytes).setMimeType(mimeType);
    texCache.set(key, tex);
    return tex;
  };

  if (srcMat && canonicalName !== 'Glass') {
    const baseTex = transferTex(srcMat.getBaseColorTexture(), true);
    if (baseTex) mat.setBaseColorTexture(baseTex);
    if (!isLod && !isInterior) {
      const mrTex = transferTex(srcMat.getMetallicRoughnessTexture(), false);
      if (mrTex) mat.setMetallicRoughnessTexture(mrTex);
      const nrmTex = transferTex(srcMat.getNormalTexture(), false);
      if (nrmTex) mat.setNormalTexture(nrmTex);
    }
    const emTex = transferTex(srcMat.getEmissiveTexture(), true);
    if (emTex) mat.setEmissiveTexture(emTex);
  }

  if (canonicalName === 'Glass') {
    mat.setBaseColorFactor([0.2, 0.28, 0.34, 0.72]);
    mat.setRoughnessFactor(0.05);
    mat.setMetallicFactor(0.25);
    mat.setAlphaMode('BLEND');
  } else if (canonicalName === 'Headlight') {
    mat.setBaseColorFactor([0.95, 0.98, 1.0, 1]);
    mat.setEmissiveFactor([0.85, 0.95, 1.0]);
  } else if (canonicalName === 'Brakelight') {
    mat.setBaseColorFactor([0.9, 0.08, 0.14, 1]);
    mat.setEmissiveFactor([1.0, 0.1, 0.18]);
  }
  return mat;
}

function addMeshNode(outDoc, buffer, scene, name, translation, matChunks) {
  const node = outDoc.createNode(name).setTranslation(translation);
  const mesh = outDoc.createMesh(name);
  let totalTris = 0;
  for (const {material, chunk} of matChunks) {
    if (!chunk || chunk.indices.length < 3) continue;
    const prim = outDoc.createPrimitive().setMaterial(material);
    prim.setAttribute('POSITION', outDoc.createAccessor().setType('VEC3').setArray(chunk.positions).setBuffer(buffer));
    prim.setAttribute('NORMAL', outDoc.createAccessor().setType('VEC3').setArray(chunk.normals).setBuffer(buffer));
    prim.setAttribute('TEXCOORD_0', outDoc.createAccessor().setType('VEC2').setArray(chunk.uvs).setBuffer(buffer));
    const idxArr = chunk.positions.length / 3 < 65535 ? new Uint16Array(chunk.indices) : chunk.indices;
    prim.setIndices(outDoc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buffer));
    mesh.addPrimitive(prim);
    totalTris += chunk.indices.length / 3;
  }
  node.setMesh(mesh);
  scene.addChild(node);
  return totalTris;
}

async function processCar(cfg) {
  console.log(`\n>>> Processing car: ${cfg.id}`);
  const srcDoc = await io.read(cfg.input);
  const preRot = cfg.preRotateY ? new THREE.Matrix4().makeRotationY(cfg.preRotateY) : null;

  const entries = [];
  for (const node of srcDoc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const chain = ancestorChainNames(node);
    const fullChain = chain.join('/');
    if (cfg.skipNode?.(fullChain, node.getName())) continue;
    let wm = getWorldMatrix(node);
    if (preRot) wm = preRot.clone().multiply(wm);
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const matName = mat?.getName() ?? 'default';
      if (cfg.skipMaterial?.(matName)) continue;
      const chunk = extractBakedPrim(prim, wm);
      if (!chunk) continue;
      const isWheel = cfg.isWheel(fullChain, node.getName(), matName);
      entries.push({chunk, mat, matName, isWheel, fullChain});
    }
  }

  const fullBox = new THREE.Box3();
  const wheelBox = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const e of entries) {
    for (let i = 0; i < e.chunk.positions.length; i += 3) {
      v.set(e.chunk.positions[i], e.chunk.positions[i + 1], e.chunk.positions[i + 2]);
      fullBox.expandByPoint(v);
      if (e.isWheel) wheelBox.expandByPoint(v);
    }
  }
  const refCenter = wheelBox.isEmpty() ? fullBox.getCenter(new THREE.Vector3()) : wheelBox.getCenter(new THREE.Vector3());
  const rawLen = fullBox.max.z - fullBox.min.z;
  const scale = cfg.targetLength / rawLen;
  const minY = fullBox.min.y;

  for (const e of entries) {
    const p = e.chunk.positions;
    for (let i = 0; i < p.length; i += 3) {
      p[i] = (p[i] - refCenter.x) * scale;
      p[i + 1] = (p[i + 1] - minY) * scale;
      p[i + 2] = (p[i + 2] - refCenter.z) * scale;
    }
  }

  const wheelGroups = {WheelFrontL: [], WheelFrontR: [], WheelRearL: [], WheelRearR: []};
  const bodyEntries = [];
  for (const e of entries) {
    if (!e.isWheel) {
      if (cfg.splitLightMaterial && cfg.splitLightMaterial(e.matName)) {
        const frontIdx = [], rearIdx = [];
        const p = e.chunk.positions, idx = e.chunk.indices;
        for (let i = 0; i < idx.length; i += 3) {
          const a = idx[i], b = idx[i + 1], c = idx[i + 2];
          const cz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3;
          if (cz >= 0) frontIdx.push(a, b, c); else rearIdx.push(a, b, c);
        }
        const fChunk = compactSubset(e.chunk, frontIdx);
        const rChunk = compactSubset(e.chunk, rearIdx);
        if (fChunk) bodyEntries.push({...e, matName: '__Headlight__', chunk: fChunk});
        if (rChunk) bodyEntries.push({...e, matName: '__Brakelight__', chunk: rChunk});
      } else {
        bodyEntries.push(e);
      }
      continue;
    }
    const split = splitChunkByQuadrant(e.chunk);
    for (const [wName, subChunk] of Object.entries(split)) {
      wheelGroups[wName].push({...e, chunk: subChunk});
    }
  }

  const wheelCenters = {};
  let avgWheelRadius = 0;
  let wheelCount = 0;
  for (const [wName, list] of Object.entries(wheelGroups)) {
    const wb = new THREE.Box3();
    for (const e of list) {
      for (let i = 0; i < e.chunk.positions.length; i += 3) {
        wb.expandByPoint(v.set(e.chunk.positions[i], e.chunk.positions[i + 1], e.chunk.positions[i + 2]));
      }
    }
    const wc = wb.isEmpty() ? new THREE.Vector3(0, 0.34, 0) : wb.getCenter(new THREE.Vector3());
    const ws = wb.isEmpty() ? new THREE.Vector3(0.3, 0.68, 0.68) : wb.getSize(new THREE.Vector3());
    wheelCenters[wName] = [wc.x, wc.y, wc.z];
    if (!wb.isEmpty()) { avgWheelRadius += ws.y * 0.5; wheelCount++; }
    for (const e of list) {
      const p = e.chunk.positions;
      for (let i = 0; i < p.length; i += 3) {
        p[i] -= wc.x;
        p[i + 1] -= wc.y;
        p[i + 2] -= wc.z;
      }
    }
  }

  const normBox = new THREE.Box3();
  for (const e of bodyEntries) {
    for (let i = 0; i < e.chunk.positions.length; i += 3) {
      normBox.expandByPoint(v.set(e.chunk.positions[i], e.chunk.positions[i + 1], e.chunk.positions[i + 2]));
    }
  }
  const finalSize = normBox.getSize(new THREE.Vector3());
  const rawTris = entries.reduce((sum, e) => sum + e.chunk.indices.length / 3, 0);

  for (const variant of [
    {suffix: '', targetTris: cfg.heroTris, maxTex: 2048, isLod: false},
    {suffix: '-lod', targetTris: cfg.lodTris, maxTex: 512, isLod: true},
  ]) {
    const ratio = Math.min(1, variant.targetTris / Math.max(1, rawTris));
    const outDoc = new Document();
    const buffer = outDoc.createBuffer();
    const scene = outDoc.createScene(cfg.id);
    const texCache = new Map();
    const matMap = new Map();

    const getOutMat = (srcMat, matName) => {
      const canonical = cfg.mapMaterial(matName);
      const key = `${canonical}::${srcMat?.getName() ?? 'none'}`;
      const dedupeKey = ['Glass', 'Headlight', 'Brakelight'].includes(canonical) ? canonical : key;
      if (!matMap.has(dedupeKey)) {
        matMap.set(dedupeKey, copyMaterial(outDoc, srcMat, canonical, texCache, variant.maxTex, variant.isLod));
      }
      return matMap.get(dedupeKey);
    };

    const buildGroupChunks = (list, simplifyScale = 1) => {
      const grouped = new Map();
      for (const e of list) {
        if (variant.isLod && /^int_|alcantara|pelle|cuciture|interior|seat|steer/i.test(e.matName) && !/wind|glass/i.test(e.matName)) continue;
        const m = getOutMat(e.mat, e.matName);
        if (!grouped.has(m)) grouped.set(m, []);
        grouped.get(m).push(e.chunk);
      }
      const result = [];
      for (const [material, chunks] of grouped) {
        const merged = mergeBuckets(chunks);
        const mName = material.getName();
        const isPaint = mName.startsWith('Paint 1');
        const isInt = /^int_|alcantara|sparco|belt|racelogic|sas|dash|seat|steer|mangueira/i.test(mName);
        const effRatio = !variant.isLod && isPaint
          ? Math.min(1, Math.max(0.68, ratio * 5.0))
          : !variant.isLod && isInt
            ? Math.min(1, ratio * 0.25)
            : Math.min(1, ratio * simplifyScale);
        const simplified = simplifyChunk(merged, effRatio, variant.isLod, !variant.isLod && isPaint ? 0.002 : undefined);
        result.push({material, chunk: simplified});
      }
      return result;
    };

    let outTris = 0;
    outTris += addMeshNode(outDoc, buffer, scene, `${cfg.id}_body`, [0, 0, 0], buildGroupChunks(bodyEntries, 1.0));
    for (const wName of ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR']) {
      outTris += addMeshNode(outDoc, buffer, scene, wName, wheelCenters[wName], buildGroupChunks(wheelGroups[wName], 0.85));
    }

    const outPath = `public/assets/${cfg.id}${variant.suffix}.glb`;
    await io.write(outPath, outDoc);
    const mb = (statSync(outPath).size / (1024 * 1024)).toFixed(2);
    console.log(`  Wrote ${outPath} | ${Math.round(outTris).toLocaleString()} tris | ${matMap.size} mats | ${mb} MB`);
  }

  console.log(`  Bounds: W=${finalSize.x.toFixed(2)} H=${finalSize.y.toFixed(2)} L=${finalSize.z.toFixed(2)} | wheelRadius=${(avgWheelRadius / Math.max(1, wheelCount)).toFixed(3)}`);
  console.log(`  Wheel centers:`, Object.fromEntries(Object.entries(wheelCenters).map(([k, arr]) => [k, arr.map(n => +n.toFixed(3))])));
}

async function processDesertCliff() {
  console.log('\n>>> Processing prop: red-mesa-cliff');
  const srcDoc = await io.read('/tmp/v6-stage2-extract/desert_cliff_layered_rock_formation_scan/scene.gltf');
  const chunks = [];
  for (const node of srcDoc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const wm = getWorldMatrix(node);
    for (const prim of mesh.listPrimitives()) {
      const ch = extractBakedPrim(prim, wm);
      if (ch) chunks.push(ch);
    }
  }
  const merged = mergeBuckets(chunks);
  const rawTris = merged.indices.length / 3;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < merged.positions.length; i += 3) {
    box.expandByPoint(v.set(merged.positions[i], merged.positions[i + 1], merged.positions[i + 2]));
  }
  const c = box.getCenter(new THREE.Vector3());
  const sz = box.getSize(new THREE.Vector3());
  const scale = 28 / Math.max(sz.x, sz.z);
  for (let i = 0; i < merged.positions.length; i += 3) {
    merged.positions[i] = (merged.positions[i] - c.x) * scale;
    merged.positions[i + 1] = (merged.positions[i + 1] - box.min.y) * scale;
    merged.positions[i + 2] = (merged.positions[i + 2] - c.z) * scale;
  }

  const targetRatio = 11500 / rawTris;
  const simplified = simplifyChunk(merged, targetRatio, true, 0.15, 0.01);

  // Generate seamless box-projected UVs for Poly Haven sandstone PBR maps.
  const uvScale = 0.14;
  const vCount = simplified.positions.length / 3;
  for (let i = 0; i < vCount; i++) {
    const x = simplified.positions[i * 3], y = simplified.positions[i * 3 + 1], z = simplified.positions[i * 3 + 2];
    const ax = Math.abs(simplified.normals[i * 3]), ay = Math.abs(simplified.normals[i * 3 + 1]), az = Math.abs(simplified.normals[i * 3 + 2]);
    if (ay >= ax && ay >= az) {
      simplified.uvs[i * 2] = x * uvScale;
      simplified.uvs[i * 2 + 1] = z * uvScale;
    } else if (ax >= az) {
      simplified.uvs[i * 2] = z * uvScale;
      simplified.uvs[i * 2 + 1] = y * uvScale;
    } else {
      simplified.uvs[i * 2] = x * uvScale;
      simplified.uvs[i * 2 + 1] = y * uvScale;
    }
  }

  const outDoc = new Document();
  const buffer = outDoc.createBuffer();
  const scene = outDoc.createScene('red-mesa-cliff');
  const mat = outDoc.createMaterial('RedMesaSandstone');
  mat.setBaseColorFactor([0.86, 0.56, 0.42, 1]);
  mat.setMetallicFactor(0.02);
  mat.setRoughnessFactor(0.92);

  const diff = resizeImageBuffer(readFileSync('/tmp/v6-stage2-polyhaven/rock_diff.jpg'), 'image/jpeg', 1024, true);
  const nrm = resizeImageBuffer(readFileSync('/tmp/v6-stage2-polyhaven/rock_nor.jpg'), 'image/jpeg', 1024, true);
  const rgh = resizeImageBuffer(readFileSync('/tmp/v6-stage2-polyhaven/rock_rough.jpg'), 'image/jpeg', 512, true);
  mat.setBaseColorTexture(outDoc.createTexture('rock_diff').setImage(diff.bytes).setMimeType(diff.mimeType));
  mat.setNormalTexture(outDoc.createTexture('rock_nor').setImage(nrm.bytes).setMimeType(nrm.mimeType));
  mat.setMetallicRoughnessTexture(outDoc.createTexture('rock_rough').setImage(rgh.bytes).setMimeType(rgh.mimeType));

  const outTris = addMeshNode(outDoc, buffer, scene, 'red_mesa_cliff_mesh', [0, 0, 0], [{material: mat, chunk: simplified}]);
  const outPath = 'public/assets/red-mesa-cliff.glb';
  await io.write(outPath, outDoc);
  const mb = (statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(`  Wrote ${outPath} | ${Math.round(outTris).toLocaleString()} tris (from ${Math.round(rawTris).toLocaleString()}) | ${mb} MB | size=(${(sz.x*scale).toFixed(1)}, ${(sz.y*scale).toFixed(1)}, ${(sz.z*scale).toFixed(1)})`);
}

// 1. Ford Mustang GT3 2024
await processCar({
  id: 'ford-mustang-gt3',
  input: '/tmp/v6-stage2-extract/ford_mustang_gt3_2024/scene.gltf',
  targetLength: 4.81,
  heroTris: 96000,
  lodTris: 20000,
  skipNode: (chain, name) => /rim_blur/i.test(chain) || /rim_blur/i.test(name),
  skipMaterial: (mat) => /rim_blur/i.test(mat),
  isWheel: (_chain, _name, mat) => /^(EXT_RIM|MI_Tyre_Flex_Dry_L|EXT_Disc)$/i.test(mat),
  mapMaterial: (name) => {
    if (/^EXT_Carpaint_Inst$/i.test(name)) return 'Paint 1';
    if (/^(EXT_GLASS|INT_GLASS|EXT_LIGHTS_GLASS_FRONT|EXT_LIGHTS_GLASS_REAR)$/i.test(name)) return 'Glass';
    if (/^(EXT_Emissive_Light_Front|AUX_LIGHT)$/i.test(name)) return 'Headlight';
    if (/^EXT_Emissive_Light_Rear$/i.test(name)) return 'Brakelight';
    return name;
  },
});

// 2. Ferrari LaFerrari
await processCar({
  id: 'ferrari-laferrari',
  input: '/tmp/v6-stage2-extract/ferrari_laferrari__www.vecarz.com/scene.gltf',
  targetLength: 4.70,
  heroTris: 96000,
  lodTris: 20000,
  weldHero: 0.0005,
  skipNode: () => false,
  skipMaterial: () => false,
  isWheel: (_chain, _name, mat) => /^(tread\.|disc\.|visse\.|rim\.|Material\.11[1-9]|Material\.12[0-2])/i.test(mat),
  mapMaterial: (name) => {
    if (/^Body$/i.test(name)) return 'Paint 1';
    if (/^(Glasses|Engine_glass|head_lights_glasses|break_lights_glasses)/i.test(name)) return 'Glass';
    if (/^(Front_headlights|run_lights)/i.test(name)) return 'Headlight';
    if (/^(Rear_headlights|break_lights\.001|tail_lights|red_light)/i.test(name)) return 'Brakelight';
    return name;
  },
});

// 3. Lamborghini Revuelto (rotate +90deg Y so nose at -X faces +Z)
await processCar({
  id: 'lamborghini-revuelto',
  input: '/tmp/v6-stage2-extract/lamborghini_revuelto/scene.gltf',
  preRotateY: Math.PI / 2,
  targetLength: 4.94,
  heroTris: 96000,
  lodTris: 20000,
  weldHero: 0.0005,
  splitLightMaterial: (name) => /^Light$/i.test(name),
  skipNode: () => false,
  skipMaterial: () => false,
  isWheel: (_chain, _name, mat) => /^(Wheel|Wheel_001|t_rims_|ext_logo_dark|Bianco)$/i.test(mat),
  mapMaterial: (name) => {
    if (name === '__Headlight__') return 'Headlight';
    if (name === '__Brakelight__') return 'Brakelight';
    if (/^MAT_CarpaintMain$/i.test(name)) return 'Paint 1';
    if (/^Vetro$/i.test(name)) return 'Glass';
    return name;
  },
});

// 4. Red Mesa Desert Cliff
if (!process.argv.includes('--cars-only')) {
  await processDesertCliff();
}

rmSync(tmpDir, {recursive: true, force: true});
console.log('\nStage 2 asset preparation complete.');
