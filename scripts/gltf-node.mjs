import fs from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Geometry and animation only: texture decoding is not needed for offline rig work.
export async function readGLB(path) {
  const bytes = await fs.readFile(path);
  const length = bytes.readUInt32LE(12);
  const data = JSON.parse(bytes.subarray(20, 20 + length).toString());
  const binStart = 20 + length + 8;
  if (data.buffers?.length) data.buffers[0].uri = 'data:application/octet-stream;base64,' + bytes.subarray(binStart).toString('base64');
  for (const mesh of data.meshes || []) for (const primitive of mesh.primitives) delete primitive.material;
  delete data.materials; delete data.images; delete data.textures;
  globalThis.ProgressEvent ||= class { constructor(type, info) { this.type = type; Object.assign(this, info); } };
  return new GLTFLoader().parseAsync(JSON.stringify(data), '');
}
