import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// The circuit has no junctions. Through boards identify the next region.
// Turn guidance and the Kaze tunnel approaches have their own builders.
export function planRouteSigns(track, gallery) {
  const legacy = track.legacyLength || track.length, signs = [];
  function board(id, s, zh, en, icon = 'ahead', targetS = s) {
    const q = track.sample(s), grade = icon === 'up' || icon === 'down';
    // The deck ledge narrows to 67 cm on the wide sea bridge. Use the same
    // footing line as the bridge lighting, at separate stations.
    const mast = track.sectionAt(s)?.elevated ? THREE.MathUtils.lerp(11.15, 16.18, q.widthMix) : q.barrierOffset + .265;
    // Positive lateral is driver's left. Grade signs hang from the right.
    const width = grade ? 8.16 : 10.88 + q.widthMix * 1.92;
    signs.push({id, s, targetS, zh, en, icon, travel: 1, width, height: width * .3125,
      lateral: grade ? -4.8 : 0, posts: grade ? [-mast] : [-mast, mast], bottom: grade ? 5.45 : 5.85});
  }
  board('coast', 162, '太平洋海岸公路', 'PACIFIC COAST HIGHWAY');
  board('climb', 336, '连续上坡', 'LONG CLIMB', 'up');
  board('pass-descent', 2238, '连续下坡', 'LONG DESCENT', 'down');
  board('city', legacy * .48 - 45, '至日之城', 'SOLSTICE CITY', 'ahead', legacy * .48);
  board('port', legacy * .67 - 120, '东部港口', 'EASTERN PORT', 'ahead', legacy * .67);
  board('highland', legacy * .78 - 60, '高地快速路', 'HIGHLAND EXPRESSWAY', 'ahead', legacy * .78);
  const sea = track.section('hzmb'), valley = track.section('sichuan'), duku = track.section('duku');
  if (sea) {
    board('hzmb', sea.startS - 80, '港珠澳大桥', 'HONG KONG–ZHUHAI–MACAO', 'ahead', sea.startS);
    // Locate both noses from the collision profile instead of copying the
    // bridge's fractional stationing. The stripes must stay inside the taper.
    const median = track.samples.filter(q => q.s >= sea.startS && q.s <= sea.endS && q.medianHalfWidth > .75);
    if (median.length) {
      board('median', median[0].s - 135, '前方中央分隔带', 'DIVIDER AHEAD', 'divider', median[0].s);
      for (const travel of [1, -1]) {
        const {s} = travel > 0 ? median[0] : median.at(-1);
        signs.push({id: travel > 0 ? 'median-entry' : 'median-return', s, icon: 'stripes',
          travel, width: 1.04, height: 1.56, lateral: 0, posts: [0], bottom: 1.04});
      }
    }
    board('narrow', sea.endS - 233, '前方路面收窄', 'ROAD NARROWS', 'narrow', sea.endS);
  }
  if (valley) board('sichuan', valley.startS - 25, '川西 · 兴康大桥', 'XINGKANG BRIDGE', 'ahead', valley.startS);
  if (duku) {
    board('duku', duku.startS - 47, '独库公路', 'DUKU HIGHWAY', 'G217', duku.startS);
    // The gallery starts just after a hairpin. Use its short straight lead-in.
    if (gallery) board('gallery', gallery.startS - 30, '防雪廊道', 'SNOW GALLERY  ' + Math.round(gallery.endS - gallery.startS) + ' m', 'gallery', gallery.startS);
    board('coastal-descent', duku.endS + 36, '连续下坡', 'LONG DESCENT', 'down');
  }
  return signs;
}

const W = 512, H = 160, COLS = 2;
const INK = '#152022', WHITE = '#f2f5ec', AMBER = '#ffcc34';
function paintBoard(c, {icon, zh, en}) {
  const warning = !['ahead', 'G217'].includes(icon), ink = warning ? INK : WHITE;
  c.fillStyle = warning ? AMBER : icon === 'G217' ? '#11578c' : '#00624d';
  c.fillRect(0, 0, W, H);
  c.lineWidth = 4;
  c.strokeStyle = c.fillStyle = ink;
  c.lineJoin = 'round';
  if (c.roundRect) {
    c.beginPath(); c.roundRect(8, 8, W - 16, H - 16, 9); c.stroke();
  } else c.strokeRect(8, 8, W - 16, H - 16);
  c.fillRect(128, 25, 3, 110);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'bold 57px "PingFang SC","Microsoft YaHei",sans-serif';
  c.fillText(zh, 316, 58, 338);
  c.font = 'bold 30px Arial,sans-serif';
  c.fillText(en, 316, 116, 338);
  c.translate(68, 80);
  if (icon === 'ahead') {
    c.beginPath();
    c.moveTo(0, -49); c.lineTo(36, -6); c.lineTo(13, -6); c.lineTo(13, 46);
    c.lineTo(-13, 46); c.lineTo(-13, -6); c.lineTo(-36, -6);
    c.fill();
  } else if (icon === 'G217') {
    c.fillRect(-48, -28, 96, 56);
    c.fillStyle = '#a62827';
    c.fillRect(-45, -25, 90, 50);
    c.fillStyle = WHITE;
    c.font = 'bold 32px Arial,sans-serif';
    c.fillText(icon, 0, 2, 86);
  } else if (icon === 'up' || icon === 'down') {
    // A right-facing vehicle following the grade avoids implying a turn.
    if (icon === 'down') c.scale(-1, 1);
    c.beginPath();
    c.moveTo(-47, 35); c.lineTo(45, 35); c.lineTo(45, -14); c.fill();
    c.translate(0, 9);
    c.rotate(-.49);
    if (icon === 'down') c.scale(-1, 1);
    c.beginPath();
    c.moveTo(-35, -11); c.lineTo(-35, -24); c.lineTo(-23, -34);
    c.lineTo(5, -34); c.lineTo(18, -24); c.lineTo(34, -20); c.lineTo(34, -11); c.fill();
    for (const x of [-22, 21]) {
      c.beginPath(); c.arc(x, -10, 7, 0, 2 * Math.PI); c.fill();
    }
  } else if (icon === 'gallery') {
    c.fillRect(-42, -5, 84, 10);
    for (const x of [-38, 28]) c.fillRect(x, 4, 10, 40);
    c.translate(0, -27);
    for (let i = 0; i < 3; i++) { c.fillRect(-18, -3, 36, 6); c.rotate(Math.PI / 3); }
  } else {
    c.lineWidth = 10;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(side * 33, 42);
      c.lineTo(side * 33, 18);
      c.lineTo(side * (icon === 'divider' ? 39 : 16), -18);
      c.lineTo(side * (icon === 'divider' ? 39 : 16), -42);
      c.stroke();
    }
    if (icon === 'divider') {
      c.beginPath(); c.moveTo(0, 23); c.lineTo(-10, -46); c.lineTo(10, -46); c.fill();
    }
  }
}

function createAtlas(signs, rows) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = COLS * W; canvas.height = rows * H;
  const c = canvas.getContext('2d');
  if (!c) return null;
  c.fillStyle = '#768485'; // spare cell supplies unlettered steel backs and posts
  c.fillRect(0, 0, canvas.width, canvas.height);
  signs.forEach((sign, i) => {
    c.save();
    c.translate(i % COLS * W, Math.floor(i / COLS) * H);
    if (sign.icon === 'stripes') {
      c.fillStyle = INK; c.fillRect(0, 0, W, H);
      c.strokeStyle = AMBER; c.lineWidth = 15;
      for (let y = 10; y < 140; y += 37) {
        c.beginPath(); c.moveTo(14, y + 26); c.lineTo(W / 2, y); c.lineTo(W - 14, y + 26); c.stroke();
      }
    } else paintBoard(c, sign);
    c.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** One static, independently culled draw per structure. Only a driver's
 * approaching face samples lettering, never the sides, beams or reverse. */
export function buildRouteSigns(world) {
  const {track, scene} = world, plan = planRouteSigns(track, world.dukuScenery?.features?.gallery);
  const rows = Math.ceil((plan.length + 1) / COLS);
  const texture = createAtlas(plan, rows), meshes = [];
  const material = new THREE.MeshStandardMaterial({map: texture, emissiveMap: texture,
    emissive: 0xffffff, emissiveIntensity: .37, roughness: .71, metalness: .06});
  const stats = {triangles: 0, batches: plan.length, atlasTextures: texture ? 1 : 0, newLights: 0, perFrameUpdates: 0};
  plan.forEach(({id, icon, s, travel, width, height, lateral, posts, bottom}, cell) => {
    const q = track.sample(s), parts = [], cx = -lateral * travel, cy = bottom + height / 2;
    function steel(x, y, w, h, depth, z = -.16, angle = 0) {
      const part = new THREE.BoxGeometry(w, h, depth), uv = part.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, .75, .5 / rows);
      part.rotateZ(angle); part.translate(x, y, z);
      parts.push(part);
    }
    if (icon === 'stripes') {
      steel(0, 1.45, .12, 1.5, .12, -.055);
    } else {
      const left = posts.length === 2 ? -posts[1] : cx - width / 2 + .25, right = -posts[0];
      for (const d of posts) {
        steel(-d, .19, .35, .66, .67);
        steel(-d, (cy + .75) / 2, .31, cy + .75, .32);
      }
      for (const dy of [-.55, .55]) steel((left + right) / 2, cy + dy, right - left, .18, .32);
      const n = Math.ceil((right - left) / 2), pitch = (right - left) / n;
      for (let i = 0; i < n; i++) {
        steel(left + (i + .5) * pitch, cy, Math.hypot(pitch, 1.1), .1, .16, -.16, Math.atan2(i % 2 ? -1.1 : 1.1, pitch));
      }
    }
    // Put the artwork directly on the box. A thin overlay flickers at distance.
    const panel = new THREE.BoxGeometry(width, height, .16), {uv, normal} = panel.attributes;
    for (let i = 0; i < uv.count; i++) {
      if (normal.getZ(i) < .99) uv.setXY(i, .75, .5 / rows);
      else uv.setXY(i, (cell % COLS + (.5 + (W - 1) * uv.getX(i)) / W) / COLS,
        1 - (Math.floor(cell / COLS) + (.5 + (H - 1) * (1 - uv.getY(i))) / H) / rows);
    }
    panel.translate(cx, cy, .08);
    parts.push(panel);
    const geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    geometry.computeBoundingSphere();
    stats.triangles += geometry.index.count / 3;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Route sign ' + id;
    mesh.position.copy(q.p);
    mesh.rotation.y = q.heading + (travel > 0 ? Math.PI : 0);
    scene.add(mesh);
    meshes.push(mesh);
  });
  return {plan, stats, meshes, dispose() {
    for (const mesh of meshes) { scene.remove(mesh); mesh.geometry.dispose(); }
    material.dispose(); texture?.dispose();
  }};
}
