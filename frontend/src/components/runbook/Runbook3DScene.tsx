'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Box, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

export type FaultStage3D = 'NONE' | 'WMS' | 'WCS' | 'UPSTREAM' | 'AP' | 'CLIENT' | 'ENDPOINT';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Projected {
  x: number;
  y: number;
  depth: number;
}

interface RenderFace {
  pts: Array<{ x: number; y: number }>;
  depth: number;
  fill: string;
  stroke?: string;
  lineWidth?: number;
}

interface FloatingTag {
  pos: Vec3;
  text: string;
  bg: string;
  fg: string;
  border?: string;
}

const DEFAULT_YAW = 0.16;
const DEFAULT_PITCH = -0.34;
const DEFAULT_ZOOM = 1.12;

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  const r = Math.min(255, Math.max(0, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((num & 255) * factor)));
  return `rgb(${r},${g},${b})`;
}

export function Runbook3DScene({
  eqKey,
  faultStage,
  playing,
  isTh,
}: {
  eqKey: string;
  faultStage: FaultStage3D;
  playing: boolean;
  isTh: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [yaw, setYaw] = useState(DEFAULT_YAW);
  const [pitch, setPitch] = useState(DEFAULT_PITCH);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);

  const cameraRef = useRef({ yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, zoom: DEFAULT_ZOOM });
  useEffect(() => {
    cameraRef.current = { yaw, pitch, zoom };
  }, [yaw, pitch, zoom]);

  const dragRef = useRef<{ active: boolean; x: number; y: number; yaw: number; pitch: number }>({
    active: false,
    x: 0,
    y: 0,
    yaw: DEFAULT_YAW,
    pitch: DEFAULT_PITCH,
  });

  const stateRef = useRef({ eqKey, faultStage, playing, isTh });
  useEffect(() => {
    stateRef.current = { eqKey, faultStage, playing, isTh };
  }, [eqKey, faultStage, playing, isTh]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let simTime = 0;
    let lastTs = performance.now();

    const project = (p: Vec3, width: number, height: number): Projected => {
      const { yaw: yAngle, pitch: pAngle, zoom: zScale } = cameraRef.current;
      const cosY = Math.cos(yAngle);
      const sinY = Math.sin(yAngle);
      const cosP = Math.cos(pAngle);
      const sinP = Math.sin(pAngle);

      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;
      // Negative pitch tilts camera downward from above (natural 3/4 bird's-eye view)
      const y2 = p.y * cosP - z1 * sinP;
      const z2 = p.y * sinP + z1 * cosP;

      const fov = 780 * zScale;
      const dist = 680;
      const scale = fov / Math.max(140, dist - z2);
      return {
        x: width / 2 + x1 * scale,
        y: height * 0.56 - y2 * scale,
        depth: -z2, // larger = farther away
      };
    };

    const addBox = (
      faces: RenderFace[],
      center: Vec3,
      size: Vec3,
      color: string,
      width: number,
      height: number,
      stroke = 'rgba(255,255,255,0.10)',
    ) => {
      const hx = size.x / 2;
      const hy = size.y / 2;
      const hz = size.z / 2;
      const verts: Vec3[] = [
        { x: center.x - hx, y: center.y - hy, z: center.z - hz }, // 0
        { x: center.x + hx, y: center.y - hy, z: center.z - hz }, // 1
        { x: center.x + hx, y: center.y + hy, z: center.z - hz }, // 2
        { x: center.x - hx, y: center.y + hy, z: center.z - hz }, // 3
        { x: center.x - hx, y: center.y - hy, z: center.z + hz }, // 4
        { x: center.x + hx, y: center.y - hy, z: center.z + hz }, // 5
        { x: center.x + hx, y: center.y + hy, z: center.z + hz }, // 6
        { x: center.x - hx, y: center.y + hy, z: center.z + hz }, // 7
      ];
      const pv = verts.map((v) => project(v, width, height));
      const quads: Array<{ idx: [number, number, number, number]; shade: number }> = [
        { idx: [3, 2, 6, 7], shade: 1.24 }, // Top (brightest specular catch)
        { idx: [0, 1, 5, 4], shade: 0.45 }, // Bottom
        { idx: [4, 5, 6, 7], shade: 1.0 },  // Front (+Z)
        { idx: [1, 0, 3, 2], shade: 0.62 }, // Back (-Z)
        { idx: [5, 1, 2, 6], shade: 0.82 }, // Right (+X)
        { idx: [0, 4, 7, 3], shade: 0.72 }, // Left (-X)
      ];

      for (const q of quads) {
        const p0 = pv[q.idx[0]];
        const p1 = pv[q.idx[1]];
        const p2 = pv[q.idx[2]];
        const p3 = pv[q.idx[3]];
        const depth = (p0.depth + p1.depth + p2.depth + p3.depth) / 4;
        faces.push({
          pts: [p0, p1, p2, p3],
          depth,
          fill: shadeHex(color, q.shade),
          stroke,
          lineWidth: 0.75,
        });
      }
    };

    const addShadow = (
      faces: RenderFace[],
      x: number,
      z: number,
      w: number,
      d: number,
      width: number,
      height: number,
      floorY = -39.5,
    ) => {
      // Soft outer penumbra + crisp inner umbra
      for (const layer of [
        { pad: 8, alpha: 0.22, depthBias: 5 },
        { pad: 1, alpha: 0.44, depthBias: 4 },
      ]) {
        const hw = (w + layer.pad) / 2;
        const hd = (d + layer.pad) / 2;
        const pts = [
          project({ x: x - hw, y: floorY, z: z - hd }, width, height),
          project({ x: x + hw, y: floorY, z: z - hd }, width, height),
          project({ x: x + hw, y: floorY, z: z + hd }, width, height),
          project({ x: x - hw, y: floorY, z: z + hd }, width, height),
        ];
        faces.push({
          pts,
          depth: (pts[0].depth + pts[1].depth + pts[2].depth + pts[3].depth) / 4 + layer.depthBias,
          fill: `rgba(2, 6, 23, ${layer.alpha})`,
        });
      }
    };

    // Industrial Cabinet (PLC / Switch) with HMI screen, LEDs, vents
    const addIndustrialCabinet = (
      faces: RenderFace[],
      cx: number,
      cy: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      isFail: boolean,
      isSwitch: boolean,
      width: number,
      height: number,
    ) => {
      addShadow(faces, cx, cz, w + 10, d + 10, width, height);
      addBox(faces, { x: cx, y: cy, z: cz }, { x: w, y: h, z: d }, isFail ? '#7f1d1d' : '#1e293b', width, height);
      // Top bevel cap
      addBox(faces, { x: cx, y: cy + h / 2 + 2, z: cz }, { x: w + 3, y: 4, z: d + 3 }, '#475569', width, height);
      const frontZ = cz + d / 2 + 1.2;

      if (isSwitch) {
        // 2U Managed Switch Faceplate + RJ45 + SFP ports
        addBox(faces, { x: cx, y: cy + h * 0.2, z: frontZ }, { x: w - 8, y: 15, z: 2.5 }, '#0f172a', width, height);
        for (let i = -2; i <= 2; i++) {
          addBox(
            faces,
            { x: cx + i * 7 - 4, y: cy + h * 0.2, z: frontZ + 1.2 },
            { x: 4.5, y: 5, z: 1.5 },
            isFail ? '#ef4444' : '#10b981',
            width,
            height,
          );
        }
        // SFP Fiber ports
        addBox(faces, { x: cx + w * 0.28, y: cy + h * 0.2, z: frontZ + 1.2 }, { x: 7, y: 6, z: 1.5 }, '#38bdf8', width, height);
        // Second switch / patch panel
        addBox(faces, { x: cx, y: cy - h * 0.05, z: frontZ }, { x: w - 8, y: 12, z: 2.5 }, '#334155', width, height);
      } else {
        // PLC HMI Screen + Status LEDs + Louver Vents
        addBox(faces, { x: cx, y: cy + h * 0.18, z: frontZ }, { x: w - 12, y: h * 0.32, z: 2.5 }, '#020617', width, height);
        addBox(
          faces,
          { x: cx, y: cy + h * 0.18, z: frontZ + 1.2 },
          { x: w - 18, y: h * 0.22, z: 1 },
          isFail ? '#dc2626' : '#0ea5e9',
          width,
          height,
        );
        // POWER / RUN / ERR LEDs
        addBox(faces, { x: cx - 10, y: cy - h * 0.08, z: frontZ + 1 }, { x: 4, y: 4, z: 2 }, '#22c55e', width, height);
        addBox(faces, { x: cx, y: cy - h * 0.08, z: frontZ + 1 }, { x: 4, y: 4, z: 2 }, isFail ? '#475569' : '#22c55e', width, height);
        addBox(faces, { x: cx + 10, y: cy - h * 0.08, z: frontZ + 1 }, { x: 4, y: 4, z: 2 }, isFail ? '#ef4444' : '#475569', width, height);
        // Vent grilles
        addBox(faces, { x: cx, y: cy - h * 0.28, z: frontZ }, { x: w - 14, y: 4, z: 2 }, '#334155', width, height);
        addBox(faces, { x: cx, y: cy - h * 0.36, z: frontZ }, { x: w - 14, y: 4, z: 2 }, '#334155', width, height);
      }
    };

    // Industrial AP / Wireless Bridge with Dual Antennas & LED strip
    const addWirelessUnit = (
      faces: RenderFace[],
      cx: number,
      cy: number,
      cz: number,
      isFail: boolean,
      isBridge: boolean,
      width: number,
      height: number,
    ) => {
      // Main white/blue housing
      addBox(faces, { x: cx, y: cy, z: cz }, { x: 28, y: 20, z: 14 }, isFail ? '#dc2626' : '#e2e8f0', width, height);
      // Blue/Red face accent
      addBox(
        faces,
        { x: cx, y: cy, z: cz + 7.5 },
        { x: 22, y: 12, z: 2 },
        isFail ? '#991b1b' : isBridge ? '#0284c7' : '#0ea5e9',
        width,
        height,
      );
      // Dual Dipole Antennas
      addBox(faces, { x: cx - 9, y: cy + 19, z: cz }, { x: 3.5, y: 18, z: 3.5 }, '#0f172a', width, height);
      addBox(faces, { x: cx + 9, y: cy + 19, z: cz }, { x: 3.5, y: 18, z: 3.5 }, '#0f172a', width, height);
      // Status LED dot
      addBox(faces, { x: cx, y: cy - 5, z: cz + 8.5 }, { x: 5, y: 3, z: 1.5 }, isFail ? '#ef4444' : '#22c55e', width, height);
    };

    // Wooden Pallet + Cargo Carton
    const addPalletCargo = (
      faces: RenderFace[],
      cx: number,
      cy: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      width: number,
      height: number,
    ) => {
      // Wooden pallet base
      addBox(faces, { x: cx, y: cy - h / 2 + 2.5, z: cz }, { x: w, y: 5, z: d }, '#92400e', width, height);
      // Cardboard / tote box
      addBox(faces, { x: cx, y: cy + 2.5, z: cz }, { x: w - 4, y: h - 5, z: d - 4 }, '#d97706', width, height);
      // Packing tape strip on top
      addBox(faces, { x: cx, y: cy + h / 2 + 0.5, z: cz }, { x: w - 4, y: 1, z: 5 }, '#fde68a', width, height);
    };

    const drawNodeStatusBeacon = (
      pos: Vec3,
      isFail: boolean,
      t: number,
      width: number,
      height: number,
    ) => {
      const p = project(pos, width, height);
      const pulse = 0.5 + 0.5 * Math.sin(t * 6);
      if (isFail) {
        ctx.save();
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9 + pulse * 12, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(239, 68, 68, ${0.42 * (1 - pulse)})`;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ef4444';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.save();
        ctx.shadowColor = '#10b981';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.8, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.fill();
        ctx.strokeStyle = '#ecfdf5';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }
    };

    const drawLink3D = (
      from: Vec3,
      to: Vec3,
      ok: boolean,
      wireless: boolean,
      t: number,
      width: number,
      height: number,
    ) => {
      const pFrom = project(from, width, height);
      const pTo = project(to, width, height);

      if (wireless) {
        const dx = pTo.x - pFrom.x;
        const dy = pTo.y - pFrom.y;
        const angle = Math.atan2(dy, dx);
        const distPx = Math.hypot(dx, dy);

        ctx.save();
        // Subtle dashed beam axis
        ctx.beginPath();
        ctx.moveTo(pFrom.x, pFrom.y);
        ctx.lineTo(pTo.x, pTo.y);
        ctx.strokeStyle = ok ? 'rgba(56, 189, 248, 0.28)' : 'rgba(239, 68, 68, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 5]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (ok) {
          ctx.shadowColor = '#38bdf8';
          ctx.shadowBlur = 10;
          // Animated Wi-Fi curved signal arcs traveling along beam from AP -> Device
          const waveCount = 4;
          for (let w = 0; w < waveCount; w++) {
            const phase = ((t * 0.65 + w / waveCount) % 1);
            const cx = pFrom.x + dx * phase;
            const cy = pFrom.y + dy * phase;
            const radius = 9 + phase * 12;
            const alpha = Math.sin(phase * Math.PI) * 0.95;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, angle - 0.68, angle + 0.68);
            ctx.strokeStyle = w % 2 === 0 ? `rgba(56, 189, 248, ${alpha.toFixed(2)})` : `rgba(167, 139, 250, ${alpha.toFixed(2)})`;
            ctx.lineWidth = 2.6;
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          // Extra Wi-Fi fan icon at the AP emitter
          for (let ring = 1; ring <= 3; ring++) {
            ctx.beginPath();
            ctx.arc(pFrom.x, pFrom.y, 5 + ring * 5, angle - 0.58, angle + 0.58);
            ctx.strokeStyle = `rgba(125, 211, 252, ${0.88 - ring * 0.2})`;
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            ctx.stroke();
          }
          ctx.shadowBlur = 0;
        } else {
          // Broken red Wi-Fi arcs + X badge
          for (let ring = 1; ring <= 2; ring++) {
            ctx.beginPath();
            ctx.arc(pFrom.x, pFrom.y, 6 + ring * 6, angle - 0.55, angle + 0.55);
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.7)';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          if (distPx > 20) {
            const mx = (pFrom.x + pTo.x) / 2;
            const my = (pFrom.y + pTo.y) / 2;
            ctx.beginPath();
            ctx.arc(mx, my, 8, 0, Math.PI * 2);
            ctx.fillStyle = '#dc2626';
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 11px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('✕', mx, my + 0.5);
          }
        }
        ctx.restore();
        return;
      }

      const steps = 14;
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const pt = project(
          {
            x: from.x + (to.x - from.x) * u,
            y: from.y + (to.y - from.y) * u,
            z: from.z + (to.z - from.z) * u,
          },
          width,
          height,
        );
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      // Soft outer neon aura under wired cable
      ctx.strokeStyle = ok ? 'rgba(16, 185, 129, 0.22)' : 'rgba(239, 68, 68, 0.20)';
      ctx.lineWidth = 6.5;
      if (!ok) ctx.setLineDash([6, 5]);
      ctx.stroke();

      ctx.shadowColor = ok ? '#10b981' : '#ef4444';
      ctx.shadowBlur = 8;
      ctx.strokeStyle = ok ? '#34d399' : '#ef4444';
      ctx.lineWidth = ok ? 2.6 : 2.2;
      if (!ok) ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;

      if (ok) {
        const u = (t * 0.55) % 1;
        const pkt = project(
          {
            x: from.x + (to.x - from.x) * u,
            y: from.y + (to.y - from.y) * u,
            z: from.z + (to.z - from.z) * u,
          },
          width,
          height,
        );
        ctx.shadowColor = '#6ee7b7';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(pkt.x, pkt.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#6ee7b7';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else {
        const mid = project(
          {
            x: (from.x + to.x) / 2,
            y: (from.y + to.y) / 2,
            z: (from.z + to.z) / 2,
          },
          width,
          height,
        );
        ctx.beginPath();
        ctx.arc(mid.x, mid.y, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#dc2626';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✕', mid.x, mid.y + 0.5);
      }
      ctx.restore();
    };

    const renderFrame = (nowTs: number) => {
      const dt = Math.min(0.05, (nowTs - lastTs) / 1000);
      lastTs = nowTs;
      const { eqKey: curEq, faultStage: curFault, playing: isPlaying } = stateRef.current;
      if (isPlaying) simTime += dt;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(320, Math.round(rect.width));
      const height = Math.max(360, Math.round(rect.height));
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Clean NOC dark-slate backdrop + radial studio spotlight
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#060b16');
      bg.addColorStop(0.55, '#0f172a');
      bg.addColorStop(1, '#172554');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      const spot = ctx.createRadialGradient(width / 2, height * 0.52, 20, width / 2, height * 0.52, width * 0.55);
      spot.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
      spot.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, width, height);

      // 3D Floor Plane & Dual-Tone Isometric Grid
      ctx.save();
      ctx.lineWidth = 1;
      for (let g = -270; g <= 270; g += 45) {
        const a = project({ x: g, y: -40, z: -120 }, width, height);
        const b = project({ x: g, y: -40, z: 120 }, width, height);
        ctx.strokeStyle = g === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(148, 163, 184, 0.11)';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let gz = -120; gz <= 120; gz += 40) {
        const a = project({ x: -270, y: -40, z: gz }, width, height);
        const b = project({ x: 270, y: -40, z: gz }, width, height);
        ctx.strokeStyle = gz === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(148, 163, 184, 0.11)';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      const faces: RenderFace[] = [];
      const tags: FloatingTag[] = [];
      const beacons: Array<{ pos: Vec3; fail: boolean }> = [];
      const links: Array<{ from: Vec3; to: Vec3; ok: boolean; wireless: boolean }> = [];

      const wave = 0.5 + 0.5 * Math.sin(simTime * 1.1);
      const isOk = curFault === 'NONE';
      const wmsFail = curFault === 'WMS';
      const wcsFail = curFault === 'WCS';
      const upstreamFail = curFault === 'UPSTREAM';
      const apFail = curFault === 'AP';
      const clientFail = curFault === 'CLIENT';
      const endpointFail = curFault === 'ENDPOINT';

      const addWmsWcsUpstream = (switchTarget: Vec3) => {
        const wmsPos: Vec3 = { x: -248, y: -12, z: -32 };
        const wcsPos: Vec3 = { x: -196, y: -12, z: -32 };
        // 1. WMS Server Tower
        addShadow(faces, wmsPos.x, wmsPos.z, 36, 32, width, height);
        addBox(faces, wmsPos, { x: 28, y: 56, z: 26 }, wmsFail ? '#7f1d1d' : '#1e293b', width, height);
        addBox(faces, { x: wmsPos.x, y: wmsPos.y + 12, z: wmsPos.z + 14 }, { x: 20, y: 6, z: 2 }, wmsFail ? '#ef4444' : '#38bdf8', width, height);
        addBox(faces, { x: wmsPos.x, y: wmsPos.y, z: wmsPos.z + 14 }, { x: 20, y: 6, z: 2 }, '#334155', width, height);
        beacons.push({ pos: { x: wmsPos.x, y: wmsPos.y + 34, z: wmsPos.z }, fail: wmsFail });
        tags.push({ pos: { x: wmsPos.x, y: wmsPos.y + 52, z: wmsPos.z }, text: '1. WMS', bg: '#0f172a', fg: '#38bdf8' });

        // 2. WCS Server Tower
        addShadow(faces, wcsPos.x, wcsPos.z, 36, 32, width, height);
        addBox(faces, wcsPos, { x: 28, y: 56, z: 26 }, wcsFail ? '#7f1d1d' : '#1e293b', width, height);
        addBox(faces, { x: wcsPos.x, y: wcsPos.y + 12, z: wcsPos.z + 14 }, { x: 20, y: 6, z: 2 }, wcsFail ? '#ef4444' : '#f59e0b', width, height);
        addBox(faces, { x: wcsPos.x, y: wcsPos.y, z: wcsPos.z + 14 }, { x: 20, y: 6, z: 2 }, '#334155', width, height);
        beacons.push({ pos: { x: wcsPos.x, y: wcsPos.y + 34, z: wcsPos.z }, fail: wcsFail });
        tags.push({ pos: { x: wcsPos.x, y: wcsPos.y + 52, z: wcsPos.z }, text: '2. WCS', bg: '#0f172a', fg: '#fbbf24' });

        links.push({ from: { x: wmsPos.x + 14, y: wmsPos.y + 6, z: wmsPos.z }, to: { x: wcsPos.x - 14, y: wcsPos.y + 6, z: wcsPos.z }, ok: !wmsFail && !wcsFail, wireless: false });
        links.push({ from: { x: wcsPos.x + 14, y: wcsPos.y + 6, z: wcsPos.z }, to: switchTarget, ok: !wmsFail && !wcsFail && !upstreamFail, wireless: false });
      };

      const anyUpstreamFail = wmsFail || wcsFail || upstreamFail;

      if (curEq === 'SRM') {
        addWmsWcsUpstream({ x: -158, y: 20, z: 32 });
        // PLC Main Cabinet
        addIndustrialCabinet(faces, -138, 5, 32, 44, 84, 38, upstreamFail, false, width, height);
        // Wall Pole + Bridge AP
        addBox(faces, { x: -65, y: 18, z: -26 }, { x: 7, y: 116, z: 7 }, '#64748b', width, height);
        addWirelessUnit(faces, -65, 74, -18, apFail, true, width, height);

        // High-Bay Rack (Back)
        addShadow(faces, 78, -46, 200, 44, width, height);
        addBox(faces, { x: 78, y: 28, z: -46 }, { x: 196, y: 6, z: 36 }, '#334155', width, height);
        addBox(faces, { x: 78, y: -8, z: -46 }, { x: 196, y: 6, z: 36 }, '#334155', width, height);
        for (const px of [4, 52, 102, 150]) {
          addPalletCargo(faces, px, 43, -46, 30, 22, 26, width, height);
          addPalletCargo(faces, px, 7, -46, 30, 22, 26, width, height);
        }
        for (const rx of [-18, 78, 174]) {
          addBox(faces, { x: rx, y: 24, z: -62 }, { x: 6, y: 128, z: 6 }, '#2563eb', width, height);
          addBox(faces, { x: rx, y: 24, z: -30 }, { x: 6, y: 128, z: 6 }, '#2563eb', width, height);
        }

        // Steel Crane Rail
        addBox(faces, { x: 78, y: -37, z: 30 }, { x: 220, y: 5, z: 14 }, '#94a3b8', width, height);

        // SRM Stacker Crane
        const craneX = isOk ? 10 + wave * 135 : 78;
        addShadow(faces, craneX, 30, 64, 38, width, height);
        addBox(faces, { x: craneX, y: -27, z: 30 }, { x: 58, y: 14, z: 28 }, '#0f172a', width, height);
        addBox(faces, { x: craneX - 20, y: -34, z: 30 }, { x: 10, y: 7, z: 32 }, '#475569', width, height);
        addBox(faces, { x: craneX + 20, y: -34, z: 30 }, { x: 10, y: 7, z: 32 }, '#475569', width, height);
        addBox(faces, { x: craneX - 6, y: 26, z: 30 }, { x: 7, y: 106, z: 10 }, '#eab308', width, height);
        addBox(faces, { x: craneX + 6, y: 26, z: 30 }, { x: 7, y: 106, z: 10 }, '#eab308', width, height);
        addBox(faces, { x: craneX, y: 79, z: 30 }, { x: 26, y: 6, z: 14 }, '#334155', width, height);
        const liftY = 12 + Math.sin(simTime * 1.4) * 14;
        addBox(faces, { x: craneX + 16, y: liftY, z: 22 }, { x: 28, y: 6, z: 24 }, '#38bdf8', width, height);
        addPalletCargo(faces, craneX + 16, liftY + 12, 22, 22, 16, 20, width, height);
        addWirelessUnit(faces, craneX, 92, 30, clientFail, true, width, height);
        addIndustrialCabinet(faces, craneX - 22, -4, 42, 26, 30, 16, endpointFail, false, width, height);

        links.push({ from: { x: -116, y: 20, z: 32 }, to: { x: -65, y: 74, z: -18 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: -51, y: 74, z: -18 }, to: { x: craneX - 14, y: 92, z: 30 }, ok: !anyUpstreamFail && !apFail && !clientFail, wireless: true });
        links.push({ from: { x: craneX, y: 82, z: 30 }, to: { x: craneX - 22, y: 11, z: 42 }, ok: isOk, wireless: false });

        beacons.push({ pos: { x: -138, y: 58, z: 32 }, fail: upstreamFail });
        beacons.push({ pos: { x: -65, y: 104, z: -18 }, fail: apFail });
        beacons.push({ pos: { x: craneX, y: 120, z: 30 }, fail: clientFail });
        beacons.push({ pos: { x: craneX - 22, y: 18, z: 42 }, fail: endpointFail });

        tags.push({ pos: { x: -138, y: 74, z: 32 }, text: '3. Switch / Main PLC', bg: '#0f172a', fg: '#e2e8f0' });
        tags.push({ pos: { x: -65, y: 120, z: -18 }, text: '4. AP', bg: '#0369a1', fg: '#ffffff' });
        tags.push({ pos: { x: craneX, y: 136, z: 30 }, text: '5. Edge AP', bg: '#0284c7', fg: '#ffffff' });
        tags.push({ pos: { x: craneX - 22, y: -30, z: 58 }, text: '6. Edge PLC', bg: '#0f172a', fg: '#fde047' });
      } else if (curEq === 'AMR') {
        addWmsWcsUpstream({ x: -136, y: 8, z: 26 });
        // Core Switch Cabinet
        addIndustrialCabinet(faces, -136, -8, 26, 42, 64, 36, upstreamFail, true, width, height);
        // Three Overhead Wi-Fi Access Points (AP-1, AP-2, AP-3)
        const amrApXs = [-55, 65, 185];
        for (let idx = 0; idx < amrApXs.length; idx++) {
          const ax = amrApXs[idx];
          addBox(faces, { x: ax, y: 24, z: -56 }, { x: 7, y: 126, z: 7 }, '#64748b', width, height);
          addWirelessUnit(faces, ax, 84, -46, apFail, false, width, height);
          beacons.push({ pos: { x: ax, y: 110, z: -46 }, fail: apFail });
          tags.push({ pos: { x: ax, y: 126, z: -46 }, text: `4. AP-${idx + 1}`, bg: '#0369a1', fg: '#ffffff' });
        }

        // Detailed AMR / AGV Robot
        const amrX = isOk ? -65 + wave * 235 : 65;
        const amrZ = 28;
        addShadow(faces, amrX, amrZ, 76, 56, width, height);
        for (const [wx, wz] of [[-22, -22], [22, -22], [-22, 22], [22, 22]]) {
          addBox(faces, { x: amrX + wx, y: -33, z: amrZ + wz }, { x: 14, y: 12, z: 8 }, '#090d16', width, height);
        }
        addBox(faces, { x: amrX, y: -23, z: amrZ }, { x: 68, y: 18, z: 46 }, clientFail || endpointFail ? '#991b1b' : '#2563eb', width, height);
        addBox(faces, { x: amrX, y: -29, z: amrZ }, { x: 71, y: 3, z: 49 }, clientFail || endpointFail ? '#ef4444' : '#f59e0b', width, height);
        addBox(faces, { x: amrX, y: -12, z: amrZ }, { x: 46, y: 4, z: 34 }, '#1e293b', width, height);
        addPalletCargo(faces, amrX - 4, -1, amrZ, 34, 18, 28, width, height);
        addBox(faces, { x: amrX + 27, y: -10, z: amrZ }, { x: 12, y: 10, z: 12 }, '#facc15', width, height);
        addBox(faces, { x: amrX + 27, y: -10, z: amrZ }, { x: 13, y: 4, z: 13 }, '#0f172a', width, height);
        addBox(faces, { x: amrX - 24, y: -4, z: amrZ + 18 }, { x: 4, y: 22, z: 4 }, clientFail ? '#ef4444' : '#38bdf8', width, height);

        const nearestApX = amrApXs.reduce((best, cand) =>
          Math.abs(cand - amrX) < Math.abs(best - amrX) ? cand : best,
        );
        links.push({ from: { x: -115, y: 10, z: 26 }, to: { x: -55, y: 84, z: -46 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: -55, y: 84, z: -46 }, to: { x: 65, y: 84, z: -46 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: 65, y: 84, z: -46 }, to: { x: 185, y: 84, z: -46 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: nearestApX, y: 84, z: -46 }, to: { x: amrX - 24, y: 8, z: amrZ + 18 }, ok: isOk, wireless: true });

        beacons.push({ pos: { x: -136, y: 32, z: 26 }, fail: upstreamFail });
        beacons.push({ pos: { x: amrX, y: 16, z: amrZ }, fail: clientFail || endpointFail });

        tags.push({ pos: { x: -136, y: 50, z: 26 }, text: '3. Switch / Main PLC', bg: '#0f172a', fg: '#e2e8f0' });
        tags.push({ pos: { x: amrX, y: 36, z: amrZ }, text: '5-6. AMR (Edge AP/PLC)', bg: '#1d4ed8', fg: '#ffffff' });
      } else if (curEq === 'SHU') {
        addWmsWcsUpstream({ x: -136, y: 12, z: 30 });
        addIndustrialCabinet(faces, -136, -5, 30, 42, 70, 36, upstreamFail, true, width, height);
        const shuApXs = [-55, 65, 185];
        for (let idx = 0; idx < shuApXs.length; idx++) {
          const ax = shuApXs[idx];
          addBox(faces, { x: ax, y: 20, z: -46 }, { x: 7, y: 118, z: 7 }, '#64748b', width, height);
          addWirelessUnit(faces, ax, 78, -38, apFail, false, width, height);
          beacons.push({ pos: { x: ax, y: 106, z: -38 }, fail: apFail });
          tags.push({ pos: { x: ax, y: 122, z: -38 }, text: `4. AP-${idx + 1}`, bg: '#0369a1', fg: '#ffffff' });
        }

        addShadow(faces, 75, 0, 224, 74, width, height);
        addBox(faces, { x: 75, y: -22, z: -26 }, { x: 220, y: 7, z: 12 }, '#475569', width, height);
        addBox(faces, { x: 75, y: -22, z: 26 }, { x: 220, y: 7, z: 12 }, '#475569', width, height);
        addBox(faces, { x: 75, y: 38, z: 0 }, { x: 220, y: 6, z: 66 }, '#334155', width, height);
        for (const rx of [-25, 75, 175]) {
          addBox(faces, { x: rx, y: 10, z: -32 }, { x: 6, y: 102, z: 6 }, '#2563eb', width, height);
          addBox(faces, { x: rx, y: 10, z: 32 }, { x: 6, y: 102, z: 6 }, '#2563eb', width, height);
        }

        const shuX = isOk ? 5 + wave * 140 : 75;
        addBox(faces, { x: shuX, y: -14, z: 0 }, { x: 58, y: 12, z: 44 }, clientFail || endpointFail ? '#dc2626' : '#f59e0b', width, height);
        addBox(faces, { x: shuX - 24, y: -14, z: 0 }, { x: 10, y: 14, z: 46 }, '#0f172a', width, height);
        addPalletCargo(faces, shuX + 2, 4, 0, 42, 22, 34, width, height);

        const nearestShuAp = shuApXs.reduce((best, cand) =>
          Math.abs(cand - shuX) < Math.abs(best - shuX) ? cand : best,
        );
        links.push({ from: { x: -115, y: 15, z: 30 }, to: { x: -55, y: 78, z: -38 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: -55, y: 78, z: -38 }, to: { x: 65, y: 78, z: -38 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: 65, y: 78, z: -38 }, to: { x: 185, y: 78, z: -38 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: nearestShuAp, y: 78, z: -38 }, to: { x: shuX - 18, y: -2, z: 0 }, ok: isOk, wireless: true });

        beacons.push({ pos: { x: -136, y: 38, z: 30 }, fail: upstreamFail });
        beacons.push({ pos: { x: shuX, y: 24, z: 0 }, fail: clientFail || endpointFail });

        tags.push({ pos: { x: -136, y: 56, z: 30 }, text: '3. Switch (No Main PLC)', bg: '#0f172a', fg: '#e2e8f0' });
        tags.push({ pos: { x: shuX, y: 40, z: 0 }, text: '5-6. SHU (Edge AP/PLC)', bg: '#b45309', fg: '#ffffff' });
      } else if (curEq === 'RGV') {
        addWmsWcsUpstream({ x: -136, y: 8, z: 26 });
        for (let sx = -75; sx <= 195; sx += 30) {
          addBox(faces, { x: sx, y: -38.5, z: 5 }, { x: 6, y: 3, z: 58 }, '#475569', width, height);
        }
        addBox(faces, { x: 60, y: -35, z: -16 }, { x: 290, y: 5, z: 7 }, '#94a3b8', width, height);
        addBox(faces, { x: 60, y: -35, z: 26 }, { x: 290, y: 5, z: 7 }, '#94a3b8', width, height);

        addIndustrialCabinet(faces, -136, -8, 26, 42, 64, 34, upstreamFail, true, width, height);
        const rgvApXs = [-55, 65, 185];
        for (let idx = 0; idx < rgvApXs.length; idx++) {
          const ax = rgvApXs[idx];
          addBox(faces, { x: ax, y: 16, z: -65 }, { x: 7, y: 110, z: 7 }, '#64748b', width, height);
          addWirelessUnit(faces, ax, 70, -56, apFail, false, width, height);
          beacons.push({ pos: { x: ax, y: 98, z: -56 }, fail: apFail });
          tags.push({ pos: { x: ax, y: 114, z: -56 }, text: `4. AP-${idx + 1}`, bg: '#0369a1', fg: '#ffffff' });
        }

        const rgvX = isOk ? -40 + wave * 200 : 65;
        addShadow(faces, rgvX, 5, 92, 62, width, height);
        for (const [wx, wz] of [[-28, -16], [28, -16], [-28, 26], [28, 26]]) {
          addBox(faces, { x: rgvX + wx, y: -29, z: wz }, { x: 12, y: 10, z: 8 }, '#334155', width, height);
        }
        addBox(faces, { x: rgvX, y: -20, z: 5 }, { x: 86, y: 14, z: 54 }, '#0f172a', width, height);
        for (let rx = -30; rx <= 30; rx += 15) {
          addBox(faces, { x: rgvX + rx, y: -10, z: 5 }, { x: 8, y: 6, z: 46 }, '#cbd5e1', width, height);
        }
        addPalletCargo(faces, rgvX, 4, 2, 34, 18, 28, width, height);
        addWirelessUnit(faces, rgvX - 28, 2, 24, clientFail, true, width, height);
        addIndustrialCabinet(faces, rgvX + 24, 2, 24, 24, 28, 16, endpointFail, false, width, height);

        const nearestRgvAp = rgvApXs.reduce((best, cand) =>
          Math.abs(cand - rgvX) < Math.abs(best - rgvX) ? cand : best,
        );
        links.push({ from: { x: -115, y: 10, z: 26 }, to: { x: -55, y: 70, z: -56 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: -55, y: 70, z: -56 }, to: { x: 65, y: 70, z: -56 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: 65, y: 70, z: -56 }, to: { x: 185, y: 70, z: -56 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: nearestRgvAp, y: 70, z: -56 }, to: { x: rgvX - 28, y: 16, z: 24 }, ok: !anyUpstreamFail && !apFail && !clientFail, wireless: true });
        links.push({ from: { x: rgvX - 14, y: 2, z: 24 }, to: { x: rgvX + 12, y: 2, z: 24 }, ok: isOk, wireless: false });

        beacons.push({ pos: { x: -136, y: 30, z: 26 }, fail: upstreamFail });
        beacons.push({ pos: { x: rgvX - 28, y: 28, z: 24 }, fail: clientFail });
        beacons.push({ pos: { x: rgvX + 24, y: 22, z: 24 }, fail: endpointFail });

        tags.push({ pos: { x: -136, y: 50, z: 26 }, text: '3. Switch / Main PLC', bg: '#0f172a', fg: '#e2e8f0' });
        tags.push({ pos: { x: rgvX - 32, y: 46, z: 24 }, text: '5. Edge AP', bg: '#0284c7', fg: '#ffffff' });
        tags.push({ pos: { x: rgvX + 32, y: -24, z: 54 }, text: '6. Edge PLC', bg: '#0f172a', fg: '#fde047' });
      } else if (curEq === 'PLC_MAIN') {
        // Full 6-point CVY / Lift Direct LAN chain cleanly spaced left-to-right
        addWmsWcsUpstream({ x: -125, y: 12, z: 20 });
        addIndustrialCabinet(faces, -125, -4, 20, 52, 74, 42, upstreamFail, true, width, height);
        addIndustrialCabinet(faces, -20, 2, 20, 58, 84, 44, apFail, false, width, height);
        addIndustrialCabinet(faces, 88, -2, 20, 54, 76, 42, clientFail, true, width, height);
        addIndustrialCabinet(faces, 192, -6, 20, 50, 68, 38, endpointFail, false, width, height);

        links.push({ from: { x: -99, y: 12, z: 20 }, to: { x: -49, y: 12, z: 20 }, ok: !anyUpstreamFail && !apFail, wireless: false });
        links.push({ from: { x: 9, y: 12, z: 20 }, to: { x: 61, y: 12, z: 20 }, ok: !anyUpstreamFail && !apFail && !clientFail, wireless: false });
        links.push({ from: { x: 115, y: 12, z: 20 }, to: { x: 167, y: 12, z: 20 }, ok: isOk, wireless: false });

        beacons.push({ pos: { x: -125, y: 40, z: 20 }, fail: upstreamFail });
        beacons.push({ pos: { x: -20, y: 50, z: 20 }, fail: apFail });
        beacons.push({ pos: { x: 88, y: 42, z: 20 }, fail: clientFail });
        beacons.push({ pos: { x: 192, y: 36, z: 20 }, fail: endpointFail });

        tags.push({ pos: { x: -125, y: 58, z: 20 }, text: '3. Core Switch', bg: '#0369a1', fg: '#ffffff' });
        tags.push({ pos: { x: -20, y: 68, z: 20 }, text: '4. Main PLC', bg: '#0f172a', fg: '#34d399' });
        tags.push({ pos: { x: 88, y: 60, z: 20 }, text: '5. CVY / Lift', bg: '#0369a1', fg: '#ffffff' });
        tags.push({ pos: { x: 192, y: 54, z: 20 }, text: '6. Edge PLC', bg: '#0f172a', fg: '#fde047' });
      } else if (curEq === 'ACCESS_POINT') {
        addIndustrialCabinet(faces, -140, -6, 10, 56, 68, 44, upstreamFail, true, width, height);
        addBox(faces, { x: 0, y: 18, z: -20 }, { x: 8, y: 116, z: 8 }, '#64748b', width, height);
        addWirelessUnit(faces, 0, 74, -12, apFail, false, width, height);

        // Client Terminal / Handheld on Stand
        addShadow(faces, 140, 24, 52, 40, width, height);
        addBox(faces, { x: 140, y: -22, z: 24 }, { x: 44, y: 36, z: 32 }, clientFail || endpointFail ? '#991b1b' : '#334155', width, height);
        addBox(faces, { x: 140, y: -18, z: 41 }, { x: 34, y: 22, z: 2 }, clientFail || endpointFail ? '#ef4444' : '#38bdf8', width, height);

        links.push({ from: { x: -112, y: 10, z: 10 }, to: { x: -14, y: 74, z: -12 }, ok: !upstreamFail && !apFail, wireless: false });
        links.push({ from: { x: 14, y: 74, z: -12 }, to: { x: 140, y: -2, z: 24 }, ok: isOk, wireless: true });

        beacons.push({ pos: { x: -140, y: 34, z: 10 }, fail: upstreamFail });
        beacons.push({ pos: { x: 0, y: 104, z: -12 }, fail: apFail });
        beacons.push({ pos: { x: 140, y: 6, z: 24 }, fail: clientFail || endpointFail });

        tags.push({ pos: { x: -140, y: 52, z: 10 }, text: 'PoE Switch', bg: '#0f172a', fg: '#e2e8f0' });
        tags.push({ pos: { x: 0, y: 120, z: -12 }, text: 'Access Point', bg: '#0369a1', fg: '#ffffff' });
        tags.push({ pos: { x: 140, y: 24, z: 24 }, text: 'Wi-Fi Client', bg: '#334155', fg: '#ffffff' });
      } else {
        // AP_CLIENT / Wireless Bridge
        addIndustrialCabinet(faces, -168, -6, 10, 44, 68, 36, upstreamFail, true, width, height);
        addBox(faces, { x: -65, y: 16, z: -16 }, { x: 7, y: 112, z: 7 }, '#64748b', width, height);
        addWirelessUnit(faces, -65, 70, -10, apFail, true, width, height);

        addBox(faces, { x: 75, y: 16, z: -16 }, { x: 7, y: 112, z: 7 }, '#64748b', width, height);
        addWirelessUnit(faces, 75, 70, -10, clientFail, true, width, height);

        addIndustrialCabinet(faces, 168, -6, 10, 46, 70, 38, endpointFail, false, width, height);

        links.push({ from: { x: -146, y: 10, z: 10 }, to: { x: -65, y: 70, z: -10 }, ok: !upstreamFail && !apFail, wireless: false });
        links.push({ from: { x: -51, y: 70, z: -10 }, to: { x: 61, y: 70, z: -10 }, ok: !upstreamFail && !apFail && !clientFail, wireless: true });
        links.push({ from: { x: 75, y: 60, z: -10 }, to: { x: 145, y: 10, z: 10 }, ok: isOk, wireless: false });

        beacons.push({ pos: { x: -168, y: 34, z: 10 }, fail: upstreamFail });
        beacons.push({ pos: { x: -65, y: 100, z: -10 }, fail: apFail });
        beacons.push({ pos: { x: 75, y: 100, z: -10 }, fail: clientFail });
        beacons.push({ pos: { x: 168, y: 36, z: 10 }, fail: endpointFail });

        tags.push({ pos: { x: -168, y: 52, z: 10 }, text: 'Switch', bg: '#0f172a', fg: '#e2e8f0' });
        tags.push({ pos: { x: -65, y: 116, z: -10 }, text: 'Bridge AP', bg: '#0369a1', fg: '#ffffff' });
        tags.push({ pos: { x: 75, y: 116, z: -10 }, text: 'AP Client', bg: '#0284c7', fg: '#ffffff' });
        tags.push({ pos: { x: 168, y: 54, z: 10 }, text: 'End PLC', bg: '#0f172a', fg: '#34d399' });
      }

      // Painter's Algorithm Sort (back to front)
      faces.sort((a, b) => b.depth - a.depth);
      for (const f of faces) {
        ctx.beginPath();
        ctx.moveTo(f.pts[0].x, f.pts[0].y);
        for (let i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y);
        ctx.closePath();
        ctx.fillStyle = f.fill;
        ctx.fill();
        if (f.stroke) {
          ctx.strokeStyle = f.stroke;
          ctx.lineWidth = f.lineWidth ?? 0.75;
          ctx.stroke();
        }
      }

      for (const lk of links) {
        drawLink3D(lk.from, lk.to, lk.ok, lk.wireless, simTime, width, height);
      }

      for (const bc of beacons) {
        drawNodeStatusBeacon(bc.pos, bc.fail, simTime, width, height);
      }

      for (const tg of tags) {
        const pt = project(tg.pos, width, height);
        ctx.save();
        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const textW = ctx.measureText(tg.text).width;
        const padX = 7;
        const boxW = textW + padX * 2;
        const boxH = 20;
        ctx.shadowColor = 'rgba(2, 6, 23, 0.58)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = tg.bg;
        ctx.strokeStyle = tg.border || 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.roundRect(pt.x - boxW / 2, pt.y - boxH / 2, boxW, boxH, 6);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.stroke();
        ctx.fillStyle = tg.fg;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tg.text, pt.x, pt.y + 0.5);
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="relative rounded-xl border border-slate-700/70 bg-slate-950 overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
          dragRef.current = {
            active: true,
            x: e.clientX,
            y: e.clientY,
            yaw,
            pitch,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          setYaw(dragRef.current.yaw - dx * 0.008);
          setPitch(Math.max(-1.05, Math.min(-0.08, dragRef.current.pitch + dy * 0.006)));
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
        }}
        className="w-full h-[400px] sm:h-[460px] block cursor-grab active:cursor-grabbing touch-none"
      />

      <div className="absolute top-2.5 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-700/70 text-[10px] font-medium text-slate-200 pointer-events-none backdrop-blur-sm">
        <Box className="w-3.5 h-3.5 text-sky-400" />
        <span>
          {isTh
            ? 'มุมมอง 3D Interactive — คลิกค้างลากเพื่อหมุนดูรอบทิศ'
            : 'Interactive 3D View — Drag to orbit'}
        </span>
      </div>

      <div className="absolute top-2.5 right-2.5 flex items-center gap-1 print:hidden">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.12).toFixed(2))))}
          title={isTh ? 'ซูมเข้า' : 'Zoom in'}
          className="p-1.5 rounded-lg bg-slate-900/85 border border-slate-700/70 text-slate-200 hover:border-sky-400 cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.12).toFixed(2))))}
          title={isTh ? 'ซูมออก' : 'Zoom out'}
          className="p-1.5 rounded-lg bg-slate-900/85 border border-slate-700/70 text-slate-200 hover:border-sky-400 cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setYaw(DEFAULT_YAW);
            setPitch(DEFAULT_PITCH);
            setZoom(DEFAULT_ZOOM);
          }}
          title={isTh ? 'รีเซ็ตมุมกล้อง 3D' : 'Reset 3D camera'}
          className="p-1.5 rounded-lg bg-slate-900/85 border border-slate-700/70 text-slate-200 hover:border-sky-400 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
