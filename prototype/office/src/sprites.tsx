// Đồ họa pixel: nhân vật, đồ đạc, sàn, tường.
import { memo } from 'react';
import { T, type Decor, type Look, type Room } from './data';

// ---------- Nhân vật 12×15 ----------
const BASE = [
  '....hhhh....',
  '...hhhhhh...',
  '..hhhhhhhh..',
  '..hssssssh..',
  '..sesssses..',
  '..ssssssss..',
  '...ssmmss...',
  '..cccccccc..',
  '.sccccccccs.',
  '.sccccccccs.',
  '..cccccccc..',
  '..pppppppp..',
  '..ppp..ppp..',
  '..ppp..ppp..',
  '..bbb..bbb..',
];
const LEGS: Record<0 | 1 | 2, string[]> = {
  0: ['..ppp..ppp..', '..ppp..ppp..', '..bbb..bbb..'],
  1: ['..ppp..ppp..', '..ppp..bbb..', '..bbb.......'],
  2: ['..ppp..ppp..', '..bbb..ppp..', '.......bbb..'],
};

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  const r = ch(n >> 16), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

const cache = new Map<string, { color: string; d: string }[]>();
function spritePaths(look: Look, frame: 0 | 1 | 2) {
  const key = JSON.stringify(look) + frame;
  const hit = cache.get(key);
  if (hit) return hit;
  const g = BASE.map(r => r.split(''));
  LEGS[frame].forEach((row, i) => { g[12 + i] = row.split(''); });
  const set = (x: number, y: number, c: string) => { if (g[y]) g[y][x] = c; };
  if (look.longHair) for (let y = 2; y <= 6; y++) { set(1, y, 'h'); set(10, y, 'h'); }
  if (look.glasses) { [2, 4, 5, 6, 7, 9].forEach(x => set(x, 4, 'g')); }
  if (look.tie) { set(4, 7, 'w'); set(7, 7, 'w'); [7, 8, 9].forEach(y => { set(5, y, 't'); set(6, y, 't'); }); }
  if (look.hat === 'hardhat') {
    for (let y = 0; y <= 1; y++) for (let x = 0; x < 12; x++) if (g[y][x] === 'h') g[y][x] = 'y';
    for (let x = 1; x <= 10; x++) set(x, 2, 'Y');
  }
  if (look.hat === 'cap') {
    for (let y = 0; y <= 1; y++) for (let x = 0; x < 12; x++) if (g[y][x] === 'h') g[y][x] = 'k';
    for (let x = 2; x <= 11; x++) set(x, 2, 'K');
  }
  if (look.headset) { [4, 5, 6, 7].forEach(x => set(x, 0, 'n')); [2, 3, 4].forEach(y => { set(1, y, 'n'); set(10, y, 'n'); }); set(2, 5, 'n'); set(3, 6, 'n'); }
  const pal: Record<string, string> = {
    h: look.hair, s: look.skin, m: shade(look.skin, 0.78), e: '#1a1a22', c: look.shirt, p: look.pants, b: '#26262e',
    g: '#14141c', t: look.tie ?? look.shirt, w: '#f4f4f4', y: '#f6c90e', Y: '#c99a06',
    k: look.capColor ?? '#c0392b', K: shade(look.capColor ?? '#c0392b', 0.7), n: '#22252c',
  };
  // tay áo đậm hơn một chút cho có khối
  const byColor = new Map<string, string>();
  g.forEach((row, y) => row.forEach((ch, x) => {
    if (ch === '.') return;
    let color = pal[ch];
    if (ch === 'c' && (x === 2 || x === 9) && y >= 8) color = shade(look.shirt, 0.82);
    byColor.set(color, (byColor.get(color) ?? '') + `M${x} ${y}h1v1h-1z`);
  }));
  const out = [...byColor.entries()].map(([color, d]) => ({ color, d }));
  cache.set(key, out);
  return out;
}

export const Sprite = memo(function Sprite({ look, frame = 0, flip }: { look: Look; frame?: 0 | 1 | 2; flip?: boolean }) {
  return (
    <g transform={flip ? 'translate(12 0) scale(-1 1)' : undefined}>
      {spritePaths(look, frame).map(p => <path key={p.color} d={p.d} fill={p.color} />)}
    </g>
  );
});

/** Avatar pixel dùng trong bảng, thẻ */
export function Avatar({ look, size = 28 }: { look: Look; size?: number }) {
  return (
    <svg className="avatar" width={size} height={size} viewBox="-1 -1 14 11" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="-1" y="-1" width="14" height="11" fill="#2b2f45" />
      <Sprite look={look} />
    </svg>
  );
}

// ---------- Sàn ----------
export function FloorDefs() {
  return (
    <defs>
      <pattern id="fl-wood" width="16" height="8" patternUnits="userSpaceOnUse">
        <rect width="16" height="8" fill="#c99d68" /><rect y="7" width="16" height="1" fill="#b3864f" /><rect x="10" width="1" height="7" fill="#b3864f" />
      </pattern>
      <pattern id="fl-carpet" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#3c5d8f" /><rect x="1" y="1" width="1" height="1" fill="#46699d" /><rect x="5" y="5" width="1" height="1" fill="#34517e" />
      </pattern>
      <pattern id="fl-tile" width="16" height="16" patternUnits="userSpaceOnUse">
        <rect width="16" height="16" fill="#e9e2cf" /><rect width="8" height="8" fill="#ddd4bd" /><rect x="8" y="8" width="8" height="8" fill="#ddd4bd" />
      </pattern>
      <pattern id="fl-grass" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#7fb27a" /><rect x="2" y="3" width="1" height="1" fill="#8fc189" /><rect x="6" y="6" width="1" height="1" fill="#6fa16b" />
      </pattern>
      <pattern id="fl-concrete" width="16" height="16" patternUnits="userSpaceOnUse">
        <rect width="16" height="16" fill="#a19f96" /><rect x="3" y="4" width="1" height="1" fill="#8f8d85" /><rect x="11" y="10" width="1" height="1" fill="#b2b0a7" /><rect y="15" width="16" height="1" fill="#96948b" />
      </pattern>
      <pattern id="fl-asphalt" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#4b4f59" /><rect x="2" y="2" width="1" height="1" fill="#555a65" /><rect x="6" y="5" width="1" height="1" fill="#42464f" />
      </pattern>
      <pattern id="fl-checker" width="16" height="16" patternUnits="userSpaceOnUse">
        <rect width="16" height="16" fill="#f3e6c7" /><rect width="8" height="8" fill="#e0c995" /><rect x="8" y="8" width="8" height="8" fill="#e0c995" />
      </pattern>
      <pattern id="fl-navy" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill="#2f3d5c" /><rect x="3" y="3" width="1" height="1" fill="#38486b" />
      </pattern>
      <pattern id="fl-hall" width="16" height="16" patternUnits="userSpaceOnUse">
        <rect width="16" height="16" fill="#d8d2c2" /><rect width="16" height="1" fill="#cbc4b2" /><rect width="1" height="16" fill="#cbc4b2" />
      </pattern>
    </defs>
  );
}

export function RoomFloor({ r }: { r: Room }) {
  return <rect x={(r.x0 + 1) * T} y={(r.y0 + 1) * T} width={(r.x1 - r.x0 - 1) * T} height={(r.y1 - r.y0 - 1) * T} fill={`url(#fl-${r.floor})`} />;
}

// ---------- Đồ đạc ----------
export function DecorItem({ d }: { d: Decor }) {
  const x = d.x * T, y = d.y * T, w = d.w * T, h = d.h * T;
  switch (d.kind) {
    case 'plant':
      return <g transform={`translate(${x} ${y})`}>
        <rect x="4" y="10" width="8" height="6" fill="#9c5a33" /><rect x="4" y="10" width="8" height="1" fill="#b86d42" />
        <rect x="3" y="3" width="10" height="7" fill="#3f8f4a" /><rect x="5" y="0" width="6" height="4" fill="#4fa95a" /><rect x="2" y="6" width="3" height="3" fill="#2f7a3a" /><rect x="11" y="5" width="3" height="3" fill="#2f7a3a" />
      </g>;
    case 'shelf':
      return <g transform={`translate(${x} ${y})`}>
        <rect width={w} height={h} fill="#6b4226" /><rect x="1" y="1" width={w - 2} height="6" fill="#4a2c18" /><rect x="1" y="9" width={w - 2} height="6" fill="#4a2c18" />
        {Array.from({ length: d.w * 3 }, (_, i) => <rect key={i} x={2 + i * 5} y={i % 2 ? 2 : 10} width="3" height="5" fill={['#e76f51', '#2a9d8f', '#e9c46a', '#8ab17d', '#264653'][i % 5]} />)}
      </g>;
    case 'sofa':
      return <g transform={`translate(${x} ${y})`}><rect y="2" width={w} height="12" fill="#9b5de5" /><rect y="2" width={w} height="4" fill="#b07ef0" /><rect x="0" y="6" width="3" height="8" fill="#7d43c9" /><rect x={w - 3} y="6" width="3" height="8" fill="#7d43c9" /></g>;
    case 'meeting': case 'table':
      return <g transform={`translate(${x} ${y})`}>
        <rect x="1" y="2" width={w - 2} height={h - 4} fill={d.kind === 'meeting' ? '#7a4a2a' : '#c08552'} /><rect x="1" y="2" width={w - 2} height="2" fill={d.kind === 'meeting' ? '#93603a' : '#d49a68'} />
        <rect x={w / 2 - 3} y={h / 2 - 2} width="6" height="4" fill="#f4f1de" /><rect x="5" y={h - 4} width="2" height="3" fill="#5a341c" /><rect x={w - 7} y={h - 4} width="2" height="3" fill="#5a341c" />
      </g>;
    case 'cooler':
      return <g transform={`translate(${x} ${y})`}><rect x="3" y="0" width="10" height="7" fill="#9fd3f2" /><rect x="2" y="7" width="12" height="9" fill="#e8e8e8" /><rect x="5" y="10" width="2" height="2" fill="#e63946" /><rect x="9" y="10" width="2" height="2" fill="#457b9d" /></g>;
    case 'printer':
      return <g transform={`translate(${x} ${y})`}><rect x="2" y="3" width={w - 4} height="11" fill="#d9d9d9" /><rect x="2" y="3" width={w - 4} height="3" fill="#bdbdbd" /><rect x="8" y="0" width={w - 16} height="4" fill="#ffffff" /><rect x={w - 8} y="8" width="3" height="2" fill="#2ecc71" /></g>;
    case 'cabinet':
      return <g transform={`translate(${x} ${y})`}><rect width={w} height={h} fill="#8d99ae" />{Array.from({ length: d.w * 2 }, (_, i) => <g key={i}><rect x={1 + i * 8} y="2" width="6" height="12" fill="#a8b2c4" /><rect x={3 + i * 8} y="7" width="2" height="1" fill="#2b2d42" /></g>)}</g>;
    case 'safe':
      return <g transform={`translate(${x} ${y})`}><rect x="1" y="1" width="14" height="15" fill="#495057" /><rect x="3" y="3" width="10" height="10" fill="#6c757d" /><rect x="7" y="6" width="3" height="3" fill="#ffd166" /></g>;
    case 'coffee':
      return <g transform={`translate(${x} ${y})`}><rect x="2" y="1" width="12" height="15" fill="#3d405b" /><rect x="4" y="3" width="8" height="4" fill="#e07a5f" /><rect x="6" y="10" width="4" height="4" fill="#f4f1de" /><rect x="7" y="8" width="2" height="2" fill="#81b29a" /></g>;
    case 'fridge':
      return <g transform={`translate(${x} ${y})`}><rect x="2" y="0" width="12" height="16" fill="#edf2f4" /><rect x="2" y="6" width="12" height="1" fill="#adb5bd" /><rect x="11" y="2" width="1" height="3" fill="#6c757d" /><rect x="11" y="9" width="1" height="4" fill="#6c757d" /></g>;
    case 'tank':
      return <g transform={`translate(${x} ${y})`}>
        <rect x="2" y="4" width={w - 4} height={h - 6} fill="#dfe3e8" /><rect x="2" y="2" width={w - 4} height="4" fill="#f1f3f5" /><rect x="2" y={h - 4} width={w - 4} height="2" fill="#adb5bd" />
        <rect x="2" y="12" width={w - 4} height="5" fill={d.color} />
        <text x={w / 2} y="24" fontSize="5" textAnchor="middle" fill="#343a40" fontFamily="Tiny5">{d.label}</text>
      </g>;
    case 'truck':
      return <g transform={`translate(${x} ${y})`}>
        <rect x="0" y="6" width="34" height="16" rx="6" fill="#f1f3f5" /><rect x="0" y="12" width="34" height="4" fill="#e63946" />
        <rect x="34" y="8" width="13" height="16" fill="#1d3557" /><rect x="37" y="10" width="8" height="6" fill="#a8dadc" />
        <rect x="0" y="22" width="47" height="4" fill="#343a40" />
        <rect x="5" y="24" width="7" height="7" fill="#212529" /><rect x="7" y="26" width="3" height="3" fill="#adb5bd" />
        <rect x="22" y="24" width="7" height="7" fill="#212529" /><rect x="24" y="26" width="3" height="3" fill="#adb5bd" />
        <rect x="37" y="24" width="7" height="7" fill="#212529" /><rect x="39" y="26" width="3" height="3" fill="#adb5bd" />
        <text x="17" y="11" fontSize="5" textAnchor="middle" fill="#1d3557" fontFamily="Tiny5">{d.label}</text>
      </g>;
    case 'pallet':
      return <g transform={`translate(${x} ${y})`}><rect x="1" y="11" width="14" height="4" fill="#b08968" /><rect x="2" y="3" width="12" height="8" fill="#c1121f" /><rect x="2" y="3" width="12" height="2" fill="#e5383b" /></g>;
    case 'rack':
      return <g transform={`translate(${x} ${y})`}><rect x="1" width="14" height={h} fill="#2b2d42" />{Array.from({ length: d.h * 3 }, (_, i) => <rect key={i} x="3" y={3 + i * 5} width="10" height="2" fill={i % 2 ? '#06d6a0' : '#118ab2'} />)}</g>;
    case 'board':
      return <g transform={`translate(${x} ${y})`}><rect x="2" y="2" width={w - 4} height="12" fill="#f8f9fa" /><rect x="2" y="2" width={w - 4} height="12" fill="none" stroke="#adb5bd" />
        <text x={w / 2} y="9" fontSize="5" textAnchor="middle" fill="#2a9d8f" fontFamily="Tiny5">{d.label}</text><rect x="8" y="10" width="20" height="1" fill="#e76f51" /><rect x="34" y="10" width="14" height="1" fill="#457b9d" /></g>;
    case 'screen':
      return <g transform={`translate(${x} ${y})`}><rect x="1" y="2" width={w - 2} height="12" fill="#0b1320" /><rect x="3" y="4" width={w - 6} height="8" fill="#123a55" />
        <rect x="6" y="6" width="3" height="3" fill="#06d6a0" className="blink" /><rect x="14" y="8" width="3" height="2" fill="#ffd166" /><rect x="26" y="5" width="3" height="3" fill="#ef476f" />
        <text x={w - 6} y="11" fontSize="4" textAnchor="end" fill="#8ecae6" fontFamily="Tiny5">{d.label}</text></g>;
    case 'lane':
      return <g>{Array.from({ length: d.w }, (_, i) => <rect key={i} x={x + i * T + 3} y={y + 7} width="9" height="2" fill="#f4d35e" />)}</g>;
  }
}

/** Bàn làm việc (vẽ đè lên nửa dưới nhân vật ngồi sau bàn) */
export function Desk({ x, y, on }: { x: number; y: number; on: boolean }) {
  const px = x * T - 3, py = (y + 1) * T - 5;
  return (
    <g transform={`translate(${px} ${py})`}>
      <rect x="16" y="-9" width="10" height="9" fill="#2b2d42" /><rect x="17" y="-8" width="8" height="6" fill={on ? '#64dfdf' : '#3a3f5c'} className={on ? 'blink' : undefined} />
      <rect width="27" height="9" fill="#b07d4f" /><rect width="27" height="2" fill="#c99566" /><rect y="9" width="27" height="4" fill="#8a5d36" />
      <rect x="4" y="2" width="8" height="2" fill="#e9ecef" /><rect x="20" y="3" width="3" height="3" fill="#f4f1de" />
    </g>
  );
}
