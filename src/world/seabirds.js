import * as THREE from 'three';

export class CoastalSeabirds {
  constructor(count = 12) {
    this.group = new THREE.Group();
    this.group.name = 'CoastalSeabirds';
    this.birds = [];

    const bodyGeo = new THREE.ConeGeometry(0.065, 0.36, 5);
    bodyGeo.rotateX(Math.PI / 2);

    // Sculpted single wing blade (pivoted at shoulder x=0)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0.06);
    wingShape.lineTo(0.46, 0.02);
    wingShape.lineTo(0.42, -0.05);
    wingShape.lineTo(0, -0.06);
    wingShape.closePath();
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    wingGeo.rotateX(-Math.PI / 2);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xfbfaf6, roughness: 0.7 });
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0xf4f4f2,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });

    for (let i = 0; i < count; i++) {
      const bird = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      bird.add(body);

      const leftWing = new THREE.Mesh(wingGeo, wingMat);
      leftWing.scale.x = -1;
      bird.add(leftWing);

      const rightWing = new THREE.Mesh(wingGeo, wingMat);
      bird.add(rightWing);

      const sc = 0.78 + (i % 4) * 0.14;
      bird.scale.setScalar(sc);
      this.group.add(bird);

      this.birds.push({
        group: bird,
        leftWing,
        rightWing,
        radiusX: 5.5 + (i % 5) * 2.1,
        radiusZ: 5.0 + ((i * 3) % 5) * 2.0,
        altitude: 7.2 + (i % 4) * 1.45,
        speed: (0.18 + (i % 3) * 0.045) * (i % 2 === 0 ? 1 : -1),
        phase: (i / count) * Math.PI * 2,
        flapSpeed: 4.4 + (i % 4) * 0.55,
        centerX: Math.sin(i * 1.7) * 2.5,
        centerZ: Math.cos(i * 1.3) * 2.5,
      });
    }
  }

  update(elapsed) {
    for (const b of this.birds) {
      const a = elapsed * b.speed + b.phase;
      const x = b.centerX + Math.cos(a) * b.radiusX;
      const z = b.centerZ + Math.sin(a) * b.radiusZ;
      const y = b.altitude + Math.sin(a * 2.0 + b.phase) * 0.55;

      // Tangent direction for smooth heading
      const vx = -Math.sin(a) * b.radiusX * b.speed;
      const vz = Math.cos(a) * b.radiusZ * b.speed;

      b.group.position.set(x, y, z);
      b.group.rotation.y = Math.atan2(vx, vz);
      b.group.rotation.z = b.speed > 0 ? -0.22 : 0.22; // gentle banking into turn

      // Natural intermittent flapping & soaring glides
      const glideCycle = Math.sin(elapsed * 0.55 + b.phase * 2.0);
      const flapAmp = glideCycle > -0.25 ? 0.55 : 0.08;
      const flap = Math.sin(elapsed * b.flapSpeed + b.phase * 3.0) * flapAmp + 0.12;
      b.leftWing.rotation.z = -flap;
      b.rightWing.rotation.z = flap;
    }
  }
}
