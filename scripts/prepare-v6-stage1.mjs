import {Document, NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier} from 'meshoptimizer';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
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

const tmpDir = mkdtempSync(join(tmpdir(), 'apex-v6-stage1-'));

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

  // Flip winding if matrix has negative determinant.
  if (matrix.determinant() < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
  }

  // Compute vertex normals if missing.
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

function simplifyChunk(chunk, ratio, isLod = false, customError = null) {
  if (ratio >= 0.99 || chunk.indices.length < 180) return chunk;
  const targetCount = Math.max(60, Math.floor((chunk.indices.length * ratio) / 3) * 3);
  const err = customError ?? (isLod ? 0.06 : 0.012);
  const [simplified] = isLod
    ? MeshoptSimplifier.simplify(chunk.indices, chunk.positions, 3, targetCount, err)
    : MeshoptSimplifier.simplify(chunk.indices, chunk.positions, 3, targetCount, err, ['LockBorder']);
  if (!simplified || simplified.length < 12) return chunk;
  // Compact used vertices.
  const remap = new Int32Array(chunk.positions.length / 3).fill(-1);
  let next = 0;
  const newIndices = new Uint32Array(simplified.length);
  for (let i = 0; i < simplified.length; i++) {
    const oldV = simplified[i];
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

  const isInterior = /^int_/i.test(srcMat?.getName() ?? '');
  const transferTex = (srcTex, isColor) => {
    if (!srcTex) return null;
    const img = srcTex.getImage();
    if (!img || img.byteLength === 0) return null;
    const texCap = isLod ? Math.min(maxTexSize, 512) : isInterior ? Math.min(maxTexSize, 512) : isColor ? maxTexSize : Math.min(maxTexSize, 1024);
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

  // Canonical tuning for car.ts material hooks.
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
  } else if (canonicalName === 'AccentGlow') {
    mat.setBaseColorFactor([1.0, 0.45, 0.1, 1]);
    mat.setEmissiveFactor([1.0, 0.38, 0.08]);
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

  // Collect all valid mesh primitives classified as body or wheel.
  const entries = [];
  for (const node of srcDoc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const chain = ancestorChainNames(node);
    const fullChain = chain.join('/');
    if (cfg.skipNode(fullChain, node.getName())) continue;
    const wm = getWorldMatrix(node);
    const isWheel = cfg.isWheel(fullChain, node.getName());
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const matName = mat?.getName() ?? 'default';
      if (cfg.skipMaterial?.(matName)) continue;
      const chunk = extractBakedPrim(prim, wm);
      if (!chunk) continue;
      entries.push({chunk, mat, matName, isWheel, fullChain});
    }
  }

  // Compute bounding box from wheels (for dead-center X/Z) + full car (for length & minY).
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

  // Apply centering, grounding (minY -> 0), and scaling to all chunks.
  for (const e of entries) {
    const p = e.chunk.positions;
    for (let i = 0; i < p.length; i += 3) {
      p[i] = (p[i] - refCenter.x) * scale;
      p[i + 1] = (p[i + 1] - minY) * scale;
      p[i + 2] = (p[i + 2] - refCenter.z) * scale;
    }
  }

  // Assign each wheel chunk to WheelFrontL/R or WheelRearL/R by its centroid quadrant.
  const wheelGroups = {
    WheelFrontL: [],
    WheelFrontR: [],
    WheelRearL: [],
    WheelRearR: [],
  };
  const bodyEntries = [];
  for (const e of entries) {
    if (!e.isWheel) {
      bodyEntries.push(e);
      continue;
    }
    const cb = new THREE.Box3();
    for (let i = 0; i < e.chunk.positions.length; i += 3) {
      cb.expandByPoint(v.set(e.chunk.positions[i], e.chunk.positions[i + 1], e.chunk.positions[i + 2]));
    }
    const c = cb.getCenter(new THREE.Vector3());
    const front = c.z >= 0;
    const left = c.x < 0;
    const name = front ? (left ? 'WheelFrontL' : 'WheelFrontR') : (left ? 'WheelRearL' : 'WheelRearR');
    wheelGroups[name].push(e);
  }

  // Compute exact wheel centers and recenter wheel vertices locally around 0,0,0.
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

  // Compute final normalized car dimensions for content.ts metadata.
  const normBox = new THREE.Box3();
  for (const e of bodyEntries) {
    for (let i = 0; i < e.chunk.positions.length; i += 3) {
      normBox.expandByPoint(v.set(e.chunk.positions[i], e.chunk.positions[i + 1], e.chunk.positions[i + 2]));
    }
  }
  const finalSize = normBox.getSize(new THREE.Vector3());

  // Compute total raw triangles for simplification ratio calculation.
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
      // Merge identical canonical special materials (Glass, Headlight, Brakelight) into one.
      const dedupeKey = ['Glass', 'Headlight', 'Brakelight', 'AccentGlow'].includes(canonical) ? canonical : key;
      if (!matMap.has(dedupeKey)) {
        matMap.set(dedupeKey, copyMaterial(outDoc, srcMat, canonical, texCache, variant.maxTex, variant.isLod));
      }
      return matMap.get(dedupeKey);
    };

    const buildGroupChunks = (list, simplifyScale = 1) => {
      const grouped = new Map();
      for (const e of list) {
        if (variant.isLod && /^int_/i.test(e.matName) && !/wind|glass/i.test(e.matName)) continue;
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
        const simplified = simplifyChunk(merged, effRatio, variant.isLod, !variant.isLod && isPaint ? 0.002 : null);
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

async function processProp(cfg) {
  console.log(`\n>>> Processing prop: ${cfg.id}`);
  const srcDoc = await io.read(cfg.input);
  const entries = [];
  for (const node of srcDoc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const wm = getWorldMatrix(node);
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      const chunk = extractBakedPrim(prim, wm);
      if (!chunk) continue;
      entries.push({chunk, mat, matName: mat?.getName() ?? 'default'});
    }
  }
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const e of entries) {
    for (let i = 0; i < e.chunk.positions.length; i += 3) {
      box.expandByPoint(v.set(e.chunk.positions[i], e.chunk.positions[i + 1], e.chunk.positions[i + 2]));
    }
  }
  const center = box.getCenter(new THREE.Vector3());
  const rawH = box.max.y - box.min.y;
  const scale = cfg.targetHeight / rawH;
  const minY = box.min.y;

  for (const e of entries) {
    const p = e.chunk.positions;
    for (let i = 0; i < p.length; i += 3) {
      p[i] = (p[i] - center.x) * scale;
      p[i + 1] = (p[i + 1] - minY) * scale;
      p[i + 2] = (p[i + 2] - center.z) * scale;
    }
  }

  const outDoc = new Document();
  const buffer = outDoc.createBuffer();
  const scene = outDoc.createScene(cfg.id);
  const texCache = new Map();
  const grouped = new Map();

  for (const e of entries) {
    const canonical = cfg.mapMaterial ? cfg.mapMaterial(e.matName) : e.matName;
    if (!grouped.has(canonical)) {
      const m = copyMaterial(outDoc, e.mat, canonical, texCache, cfg.maxTex ?? 1024);
      cfg.tuneMaterial?.(m, canonical);
      grouped.set(canonical, {material: m, chunks: []});
    }
    grouped.get(canonical).chunks.push(e.chunk);
  }

  const matChunks = [];
  for (const {material, chunks} of grouped.values()) {
    matChunks.push({material, chunk: mergeBuckets(chunks)});
  }
  const tris = addMeshNode(outDoc, buffer, scene, cfg.id, [0, 0, 0], matChunks);
  const outPath = `public/assets/${cfg.id}.glb`;
  await io.write(outPath, outDoc);
  const mb = (statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(`  Wrote ${outPath} | ${Math.round(tris).toLocaleString()} tris | ${grouped.size} mats | ${mb} MB`);
}

mkdirSync('public/assets', {recursive: true});

await processCar({
  id: 'porsche-992-gt3',
  input: '/tmp/v6-stage1-extract/2024_porsche_992_gt3_r/scene.gltf',
  targetLength: 4.64,
  heroTris: 62000,
  lodTris: 18000,
  skipNode: full => /rim_blur|blur/i.test(full),
  skipMaterial: name => /rim_blur/i.test(name),
  isWheel: full => /wheel_(lf|lr|rf|rr)|geo_tire|geo_rim|rim_(lf|lr|rf|rr)/i.test(full),
  mapMaterial: name => {
    if (/carpaint/i.test(name)) return 'Paint 1 Porsche992';
    if (/windows|windshield|int_glass/i.test(name)) return 'Glass';
    if (/emissive_light_front|aux_light/i.test(name)) return 'Headlight';
    if (/emissive_light_rear/i.test(name)) return 'Brakelight';
    return name;
  },
});

await processCar({
  id: 'ferrari-296-gt3',
  input: '/tmp/v6-stage1-extract/ferrari_296_gt3_verstappen.com_racing/scene.gltf',
  targetLength: 4.60,
  heroTris: 62000,
  lodTris: 18000,
  skipNode: full => /rim_blur|blur/i.test(full),
  skipMaterial: name => /rim_blur/i.test(name),
  isWheel: full => /wheel_(lf|lr|rf|rr)|geo_tire|geo_rim|rim_(lf|lr|rf|rr)/i.test(full),
  mapMaterial: name => {
    if (/carpaint/i.test(name)) return 'Paint 1 Ferrari296';
    if (/windows|windshield/i.test(name)) return 'Glass';
    if (/emissive_light_front|aux_light/i.test(name)) return 'Headlight';
    if (/emissive_light_rear/i.test(name)) return 'Brakelight';
    return name;
  },
});

await processCar({
  id: 'terzo-millennio',
  input: '/tmp/v6-stage1-extract/terzo.glb',
  targetLength: 4.74,
  heroTris: 62000,
  lodTris: 18000,
  skipNode: (full, name) => /wheel.*motion/i.test(full) || name === 'Object_20' || name === 'Object_4',
  isWheel: full => /bone_wheel|wheel(fr|fl|rr|rl)/i.test(full),
  mapMaterial: name => {
    if (/^carosserie$/i.test(name)) return 'Paint 1 Terzo';
    if (/^lumire_blanche$/i.test(name)) return 'Headlight';
    if (/^lumire_rouge$/i.test(name)) return 'Brakelight';
    if (/^lumire_orange$/i.test(name)) return 'AccentGlow';
    return name;
  },
});

if (!process.argv.includes('--cars-only')) {
  await processProp({
    id: 'harbor-gantry-crane',
    input: '/tmp/v6-stage1-extract/gantry_portica/scene.gltf',
    targetHeight: 22.0,
    maxTex: 1024,
    tuneMaterial: mat => {
      mat.setRoughnessFactor(0.55);
      mat.setMetallicFactor(0.55);
    },
  });

  await processProp({
    id: 'harbor-madison-tower',
    input: '/tmp/v6-stage1-extract/383_madison_avenue/scene.gltf',
    targetHeight: 112.0,
    maxTex: 1024,
    mapMaterial: name => {
      if (name === 'color_2063007') return 'Madison_Glass';
      if (name === 'color_4693649') return 'Madison_Steel';
      return 'Madison_Stone';
    },
    tuneMaterial: (mat, name) => {
      if (name === 'Madison_Glass') {
        mat.setBaseColorFactor([0.14, 0.24, 0.34, 1]);
        mat.setRoughnessFactor(0.18);
        mat.setMetallicFactor(0.62);
        mat.setEmissiveFactor([0.55, 0.72, 0.85]);
      } else if (name === 'Madison_Steel') {
        mat.setBaseColorFactor([0.16, 0.20, 0.24, 1]);
        mat.setRoughnessFactor(0.38);
        mat.setMetallicFactor(0.68);
      } else {
        mat.setBaseColorFactor([0.36, 0.38, 0.40, 1]);
        mat.setRoughnessFactor(0.76);
        mat.setMetallicFactor(0.12);
      }
    },
  });
}

rmSync(tmpDir, {recursive: true, force: true});
console.log('\nALL STAGE 1 ASSETS BUILT SUCCESSFULLY!');
