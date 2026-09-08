import * as THREE from 'three';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

// Generate delta quaternion tracks, relative to a relaxed pose. Each layer has
// its own duration and weight, and touches only the bones it needs.
export class IdleLayers {
  constructor(model) {
    this.model = model;
    this.bones = {};
    model.traverse(o => { if (o.isBone) this.bones[o.name] = o; });
    this.rest = Object.fromEntries(Object.entries(this.bones).map(([name, bone]) => [name, bone.quaternion.clone()]));
    for (const [side, sign] of [['l', 1], ['r', -1]]) {
      this.aimBone('upperarm_' + side, 'lowerarm_' + side, new THREE.Vector3(sign * .17, -1, .025));
      this.aimBone('lowerarm_' + side, 'hand_' + side, new THREE.Vector3(sign * .08, -1, .14));
    }
    model.updateMatrixWorld(true);
    this.relaxed = Object.fromEntries(Object.entries(this.bones).map(([name, bone]) => [name, bone.quaternion.clone()]));
    this.mixer = new THREE.AnimationMixer(model);
    this.base = this.mixer.clipAction(new THREE.AnimationClip('relaxed', 1, Object.entries(this.relaxed).map(([name, q]) => new THREE.QuaternionKeyframeTrack(name + '.quaternion', [0, 1], [...q.toArray(), ...q.toArray()]))));
    this.base.play();
    this.restAction = this.mixer.clipAction(new THREE.AnimationClip('rest', 1, Object.entries(this.rest).map(([name, q]) => new THREE.QuaternionKeyframeTrack(name + '.quaternion', [0, 1], [...q.toArray(), ...q.toArray()])))).setEffectiveWeight(0).play();
    this.actions = {
      breath: this.layer('breath', 4.7, [
        ['spine_02', X, t => .012 * Math.sin(t * Math.PI * 2)],
        ['spine_03', X, t => -.018 * Math.sin(t * Math.PI * 2)],
        ['shoulder_l', Z, t => .008 * Math.sin(t * Math.PI * 2)],
        ['shoulder_r', Z, t => -.008 * Math.sin(t * Math.PI * 2)],
      ]),
      gaze: this.layer('gaze', 19, [
        ['head', Y, t => gazeCurve(t) * .30],
        ['neck', Y, t => gazeCurve(t) * .14],
        ['head', X, t => .025 * Math.sin(t * Math.PI * 4)],
      ]),
      posture: this.layer('posture', 11.3, [
        ['spine_01', Z, t => .014 * Math.sin(t * Math.PI * 2)],
        ['spine_02', Y, t => .025 * Math.sin(t * Math.PI * 2)],
        ['spine_03', Z, t => -.01 * Math.sin(t * Math.PI * 2)],
      ]),
    };
    this.restPose = false;
    this.weights = { breath: .65, gaze: .7, posture: .35 };
    this.update(0);
  }

  aimBone(name, childName, direction) {
    const bone = this.bones[name], child = this.bones[childName];
    if (!bone || !child) return;
    this.model.updateMatrixWorld(true);
    const from = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(from, direction.normalize());
    const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.premultiply(parent.clone().invert().multiply(delta).multiply(parent));
    this.model.updateMatrixWorld(true);
  }

  layer(name, duration, definitions) {
    const grouped = new Map();
    for (const [boneName, worldAxis, fn] of definitions) {
      const bone = this.bones[boneName];
      if (!bone) continue;
      const axis = worldAxis.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
      if (!grouped.has(boneName)) grouped.set(boneName, []);
      grouped.get(boneName).push({axis, fn});
    }
    const tracks = [];
    for (const [boneName, changes] of grouped) {
      const times = [], values = [];
      const samples = Math.ceil(duration * 30);
      for (let i = 0; i <= samples; i++) {
        const phase = i / samples;
        const q = new THREE.Quaternion();
        for (const {axis, fn} of changes) q.multiply(new THREE.Quaternion().setFromAxisAngle(axis, fn(phase)));
        times.push(phase * duration);
        values.push(...q.toArray());
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(boneName + '.quaternion', times, values));
    }
    return this.mixer.clipAction(new THREE.AnimationClip(name, duration, tracks, THREE.AdditiveAnimationBlendMode)).play();
  }

  update(dt) {
    this.base.setEffectiveWeight(this.restPose ? 0 : 1);
    this.restAction.setEffectiveWeight(this.restPose ? 1 : 0);
    for (const [name, action] of Object.entries(this.actions)) action.setEffectiveWeight(this.restPose ? 0 : this.weights[name]);
    this.mixer.update(this.restPose ? 0 : dt);
    this.model.updateMatrixWorld(true);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}

function gazeCurve(t) {
  const keys = [[0, 0], [.10, 0], [.18, .8], [.31, .8], [.39, 0], [.48, 0], [.59, -1], [.72, -1], [.82, .15], [.9, .15], [1, 0]];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [a, av] = keys[i - 1], [b, bv] = keys[i];
      const u = THREE.MathUtils.smoothstep(t, a, b);
      return THREE.MathUtils.lerp(av, bv, u);
    }
  }
  return 0;
}
