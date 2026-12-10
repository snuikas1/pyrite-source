const isoProject = ([x, y, z]) => [x - y, (x + y) / 2 - z];

const CUBE_FACES = [
  {
    axis: 2,
    a: 0,
    b: 1,
    facet: 'top',
  },
  {
    axis: 0,
    a: 1,
    b: 2,
    facet: 'right',
  },
  {
    axis: 1,
    a: 0,
    b: 2,
    facet: 'left',
  },
];

function facePoint(plane, a, b) {
  const point = [0, 0, 0];
  point[plane.axis] = plane.at;
  point[plane.a] = a;
  point[plane.b] = b;
  return point;
}

const round2 = (n) => String(Math.round(n * 100) / 100);

const pathData = (points) => `M${points.map(([x, y]) => `${round2(x)} ${round2(y)}`).join('L')}Z`;

// 0.3.6 (item 15): the logo is the cube buddy (STYLE.mark) and nothing else; the cube with its grain lines, the cluster
// and the pyritohedron variants, which no caller asked for, were removed with the code only they used (cutting a box by
// another, the grain lines, the pyritohedron's faces). The buddy's shape is byte for byte as before.
function boxFaces(box) {
  return CUBE_FACES.map((face) => {
    const plane = {
      axis: face.axis,
      at: box.hi[face.axis],
      a: face.a,
      b: face.b,
    };
    return {
      kind: 'face',
      facet: face.facet,
      shade: false,
      d: pathData(
        [
          facePoint(plane, box.lo[face.a], box.lo[face.b]),
          facePoint(plane, box.hi[face.a], box.lo[face.b]),
          facePoint(plane, box.hi[face.a], box.hi[face.b]),
          facePoint(plane, box.lo[face.a], box.hi[face.b]),
        ].map(isoProject),
      ),
    };
  });
}

const CUBE = {
  lo: [0, 0, 0],
  hi: [10, 10, 10],
};

const BUDDY_EYES = [3.3, 6.7].map((x) => ({
  kind: 'eye',
  d: pathData(
    Array.from(
      {
        length: 24,
      },
      (_, i) => {
        const angle = (i / 24) * 2 * Math.PI;
        return isoProject([x + 0.95 * Math.cos(angle), 10, 5.6 + 1.7 * Math.sin(angle)]);
      },
    ),
  ),
}));

const boxCorners = (box) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [
    i & 1 ? box.hi[0] : box.lo[0],
    i & 2 ? box.hi[1] : box.lo[1],
    i & 4 ? box.hi[2] : box.lo[2],
  ]);

// the buddy at any size: its viewBox and parts (the size no longer changes the shape: only the removed cube variants
// drew grain lines by size)
export function markShape() {
  const points = boxCorners(CUBE).map(isoProject);
  const [minX, maxX] = [Math.min(...points.map((point) => point[0])), Math.max(...points.map((point) => point[0]))];
  const [minY, maxY] = [Math.min(...points.map((point) => point[1])), Math.max(...points.map((point) => point[1]))];
  const span = (Math.max(maxX - minX, maxY - minY) * 16) / 14;
  const x0 = (minX + maxX) / 2 - span / 2;
  const y0 = (minY + maxY) / 2 - span / 2;
  return {
    viewBox: `${round2(x0)} ${round2(y0)} ${round2(span)} ${round2(span)}`,
    parts: [...boxFaces(CUBE), ...BUDDY_EYES],
  };
}
