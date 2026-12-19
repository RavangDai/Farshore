// The sea's grid (M4.5): rings round the centre, close together near it and ever
// wider out to the horizon. Plain arithmetic, so the tests can check its winding.

/**
 * Positions, normals, uvs and indices for a disc of `rings` rings of `segments` vertices, the first ring at
 * `first` metres and the last at `radius`, spaced exponentially. Every triangle faces up (+y) by Babylon's
 * convention, (c - a) x (b - a), the normal VertexData.ComputeNormals gives a front face.
 */
export function radialGridData(segments: number, rings: number, radius: number, first: number) {
  // r_j = a (e^{b j} - 1): the first ring at `first`, the last at `radius` (the last grows with b: bisect).
  let lo = 1e-6, hi = 4;
  for (let i = 0; i < 80; i++) {
    const b = (lo + hi) / 2;
    if ((first * (Math.exp(b * rings) - 1)) / (Math.exp(b) - 1) > radius) hi = b;
    else lo = b;
  }
  const b = (lo + hi) / 2;
  const a = first / (Math.exp(b) - 1);
  const positions: number[] = [0, 0, 0], normals: number[] = [0, 1, 0], uvs: number[] = [0.5, 0.5], indices: number[] = [];
  for (let j = 1; j <= rings; j++) {
    const r = a * (Math.exp(b * j) - 1);
    for (let i = 0; i < segments; i++) {
      const th = (i / segments) * Math.PI * 2;
      positions.push(Math.cos(th) * r, 0, Math.sin(th) * r);
      normals.push(0, 1, 0);
      uvs.push(0.5 + (Math.cos(th) * r) / (2 * radius), 0.5 + (Math.sin(th) * r) / (2 * radius));
    }
  }
  // Babylon's front faces wind clockwise seen from the front (AB x AC points away from the viewer):
  // these face up, so the sea survives back-face culling seen from above.
  for (let i = 0; i < segments; i++) indices.push(0, 1 + i, 1 + ((i + 1) % segments));
  for (let j = 1; j < rings; j++) {
    const o = 1 + (j - 1) * segments, p = o + segments;
    for (let i = 0; i < segments; i++) {
      const i1 = (i + 1) % segments;
      indices.push(o + i, p + i, o + i1, o + i1, p + i, p + i1);
    }
  }
  return { positions, normals, uvs, indices };
}
