'use client';

import React, { useEffect, useRef } from 'react';

interface Packet {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  progress: number;
  speed: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vy: number;
  r: number;
  alpha: number;
}

type VehicleKind = 'AMR' | 'RGV' | 'SRM' | 'SHU';

/**
 * Modern animated Smart Network Warehouse background for the Login page.
 * Renders a perspective cyber warehouse floor, glowing ASRS high-bay racks,
 * realistic AMR, RGV, SRM, and Shuttle vehicles with LiDAR cones & status tags,
 * pulsing Wi-Fi APs, and comet-trail data packets streaming to the Core Switch.
 */
export function WarehouseNetworkBg() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let lastFrameTime = 0;
    let isTyping = false;
    let width = 0;
    let height = 0;

    const onFocusIn = (e: FocusEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') isTyping = true;
    };
    const onFocusOut = () => {
      isTyping = false;
    };
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('focusout', onFocusOut);

    const particles: Particle[] = Array.from({ length: 36 }, () => ({
      x: Math.random(),
      y: Math.random(),
      vy: 0.0004 + Math.random() * 0.0008,
      r: 0.9 + Math.random() * 1.4,
      alpha: 0.15 + Math.random() * 0.4,
    }));

    const resize = () => {
      const isMobile = window.innerWidth < 768;
      const dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const packets: Packet[] = [];
    let tick = 0;

    const drawIsoBox = (
      cx: number,
      cy: number,
      w: number,
      d: number,
      h: number,
      topColor: string,
      leftColor: string,
      rightColor: string,
      strokeColor: string,
      _glowColor?: string,
    ) => {
      const hw = w * 0.5;
      const hd = d * 0.28;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 0.9;

      // Top face
      ctx.beginPath();
      ctx.moveTo(cx, cy - h - hd);
      ctx.lineTo(cx + hw, cy - h);
      ctx.lineTo(cx, cy - h + hd);
      ctx.lineTo(cx - hw, cy - h);
      ctx.closePath();
      ctx.fillStyle = topColor;
      ctx.fill();
      ctx.stroke();

      // Left face
      ctx.beginPath();
      ctx.moveTo(cx - hw, cy - h);
      ctx.lineTo(cx, cy - h + hd);
      ctx.lineTo(cx, cy + hd);
      ctx.lineTo(cx - hw, cy);
      ctx.closePath();
      ctx.fillStyle = leftColor;
      ctx.fill();
      ctx.stroke();

      // Right face
      ctx.beginPath();
      ctx.moveTo(cx + hw, cy - h);
      ctx.lineTo(cx, cy - h + hd);
      ctx.lineTo(cx, cy + hd);
      ctx.lineTo(cx + hw, cy);
      ctx.closePath();
      ctx.fillStyle = rightColor;
      ctx.fill();
      ctx.stroke();
    };

    // Realistic AMR / AGV: low chassis + safety yellow bumper + 4 wheels + LiDAR dome + pallet & carton load
    const drawAMR = (vx: number, vy: number, angle: number, accent: string) => {
      ctx.save();
      ctx.translate(vx, vy);

      // Ground shadow
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, 8, 26, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wheels (front/rear)
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      for (const [wx, wy] of [
        [-14, 4],
        [14, 4],
        [-10, -2],
        [10, -2],
      ]) {
        ctx.beginPath();
        ctx.ellipse(wx, wy, 4.2, 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Main AGV chassis
      drawIsoBox(
        0,
        2,
        42,
        28,
        8,
        'rgba(30, 41, 59, 0.96)',
        'rgba(15, 23, 42, 0.96)',
        'rgba(51, 65, 85, 0.92)',
        accent,
        accent,
      );

      // Safety yellow hazard bumper strip around base
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-20, 1);
      ctx.lineTo(0, 8);
      ctx.lineTo(20, 1);
      ctx.stroke();

      // Wooden Pallet + Cargo Box on top
      drawIsoBox(
        0,
        -6,
        28,
        20,
        3,
        '#b45309',
        '#78350f',
        '#92400e',
        'rgba(251, 191, 36, 0.45)',
      );
      drawIsoBox(
        0,
        -9,
        24,
        17,
        13,
        '#d97706',
        '#92400e',
        '#b45309',
        'rgba(253, 224, 71, 0.45)',
      );

      // Front LiDAR sensor dome
      const lx = Math.cos(angle) * 16;
      const ly = Math.sin(angle) * 6 - 3;
      ctx.beginPath();
      ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#22d3ee';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.restore();
    };

    // Realistic RGV: rail bogie + steel flanged wheels + conveyor rollers + cargo + Edge AP mast
    const drawRGV = (vx: number, vy: number, accent: string) => {
      ctx.save();
      ctx.translate(vx, vy);

      // Steel flanged wheels
      for (const [wx, wy] of [
        [-16, 6],
        [16, 6],
        [-11, -1],
        [11, -1],
      ]) {
        ctx.beginPath();
        ctx.arc(wx, wy, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = '#94a3b8';
        ctx.fill();
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // RGV Rail Deck (industrial blue/slate)
      drawIsoBox(
        0,
        3,
        46,
        26,
        7,
        '#1e3a8a',
        '#0f172a',
        '#1d4ed8',
        accent,
        accent,
      );

      // Conveyor rollers on deck
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.3;
      for (let i = -12; i <= 12; i += 6) {
        ctx.beginPath();
        ctx.moveTo(i - 5, -5);
        ctx.lineTo(i + 5, -2);
        ctx.stroke();
      }

      // Palletized load
      drawIsoBox(
        -2,
        -5,
        24,
        16,
        12,
        '#38bdf8',
        '#0369a1',
        '#0284c7',
        'rgba(186, 230, 253, 0.7)',
      );

      // Vertical Edge AP Mast + Antenna
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(15, -4);
      ctx.lineTo(15, -26);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(15, -27, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = '#34d399';
      ctx.fill();

      ctx.restore();
    };

    // Realistic SRM (Stacker Crane): tall mast + lifting carriage + fork + tote + top AP
    const drawSRM = (vx: number, vy: number, accent: string, localTick: number) => {
      ctx.save();
      ctx.translate(vx, vy);

      // Crane base bogie
      drawIsoBox(
        0,
        4,
        38,
        22,
        6,
        '#334155',
        '#0f172a',
        '#1e293b',
        accent,
        accent,
      );

      // Tall Twin-Column Crane Mast
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-4, -2);
      ctx.lineTo(-4, -46);
      ctx.moveTo(4, -2);
      ctx.lineTo(4, -46);
      ctx.stroke();

      // Cross braces on mast
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1;
      for (let y = -10; y >= -40; y -= 10) {
        ctx.beginPath();
        ctx.moveTo(-4, y);
        ctx.lineTo(4, y - 5);
        ctx.stroke();
      }

      // Animated lifting carriage moving slightly up & down the mast
      const liftY = -16 - Math.sin(localTick * 1.8) * 10;
      drawIsoBox(
        -10,
        liftY,
        20,
        14,
        5,
        '#f97316',
        '#9a3412',
        '#c2410c',
        '#fdba74',
      );
      // Tote box on carriage
      drawIsoBox(
        -12,
        liftY - 5,
        14,
        11,
        8,
        '#38bdf8',
        '#0c4a6e',
        '#0284c7',
        '#bae6fd',
      );

      // Top Edge AP module on mast
      ctx.beginPath();
      ctx.arc(0, -48, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#a78bfa';
      ctx.fill();

      ctx.restore();
    };

    // Realistic SHU (Pallet Shuttle): ultra-low sleek shuttle + yellow safety caps + crate
    const drawSHU = (vx: number, vy: number, accent: string) => {
      ctx.save();
      ctx.translate(vx, vy);

      // Low-profile shuttle chassis
      drawIsoBox(
        0,
        3,
        40,
        22,
        5,
        '#0284c7',
        '#0f172a',
        '#0369a1',
        accent,
        accent,
      );

      // Yellow safety end-caps & optical sensors
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-19, -2, 5, 4);
      ctx.fillRect(14, -2, 5, 4);

      // Pallet / Tote riding on shuttle
      drawIsoBox(
        0,
        -2,
        26,
        16,
        10,
        '#e2e8f0',
        '#64748b',
        '#94a3b8',
        'rgba(34, 211, 238, 0.55)',
      );

      // Status LED strip
      ctx.beginPath();
      ctx.arc(0, -13, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#22d3ee';
      ctx.fill();

      ctx.restore();
    };

    const drawFrame = (now: number) => {
      animId = window.requestAnimationFrame(drawFrame);
      if (document.hidden || isTyping) return;
      if (now - lastFrameTime < 40) return;
      lastFrameTime = now;

      tick += 0.04;
      ctx.clearRect(0, 0, width, height);

      // 1. Perspective Cyber Warehouse Floor Grid + Radar Sweep
      const horizonY = height * 0.26;
      const vpX = width * 0.5;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      for (let i = -10; i <= 10; i++) {
        ctx.beginPath();
        ctx.moveTo(vpX + i * 32, horizonY);
        ctx.lineTo(vpX + i * 170, height);
        ctx.stroke();
      }
      for (let r = 0; r < 9; r++) {
        const frac = (r / 9 + ((tick * 0.08) % (1 / 9))) % 1;
        const y = horizonY + Math.pow(frac, 1.7) * (height - horizonY);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.strokeStyle = `rgba(34, 211, 238, ${(0.03 + frac * 0.1).toFixed(3)})`;
        ctx.stroke();
      }
      ctx.restore();

      // 2. Drifting Ambient Telemetry Particles
      for (const pt of particles) {
        pt.y -= pt.vy;
        if (pt.y < 0) {
          pt.y = 1;
          pt.x = Math.random();
        }
        ctx.beginPath();
        ctx.arc(pt.x * width, pt.y * height, pt.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(103, 232, 249, ${pt.alpha})`;
        ctx.fill();
      }

      // 3. Modern Holographic ASRS High-Bay Racks (Left & Right Flanks)
      const leftX = width * 0.11;
      const rightX = width * 0.89;
      const baseMidY = height * 0.58;
      const rackAnchors = [
        { x: leftX - 28, y: baseMidY - 50, seed: 1 },
        { x: leftX + 46, y: baseMidY + 12, seed: 2 },
        { x: rightX - 46, y: baseMidY + 12, seed: 3 },
        { x: rightX + 28, y: baseMidY - 50, seed: 4 },
      ];

      for (const r of rackAnchors) {
        for (let lv = 0; lv < 4; lv++) {
          const ly = r.y - lv * 26;
          const pulse = Math.sin(tick * 2.2 + r.seed + lv * 0.9) > 0.65;
          drawIsoBox(
            r.x,
            ly,
            58,
            38,
            20,
            pulse ? 'rgba(34, 211, 238, 0.24)' : 'rgba(14, 116, 144, 0.13)',
            'rgba(10, 20, 40, 0.55)',
            'rgba(15, 42, 84, 0.35)',
            pulse ? 'rgba(103, 232, 249, 0.55)' : 'rgba(56, 189, 248, 0.22)',
          );
          ctx.beginPath();
          ctx.arc(r.x - 12, ly - 10, 1.6, 0, Math.PI * 2);
          ctx.fillStyle = pulse ? '#34d399' : '#38bdf8';
          ctx.fill();
        }
      }

      // 4. Core Switch / NIMS NOC Hub (Top Center)
      const core = { x: width * 0.5, y: height * 0.11 };
      ctx.save();
      ctx.translate(core.x, core.y);
      ctx.rotate(tick * 0.4);
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.4)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();

      drawIsoBox(
        core.x,
        core.y + 14,
        44,
        30,
        20,
        'rgba(34, 211, 238, 0.34)',
        'rgba(15, 23, 42, 0.85)',
        'rgba(14, 165, 233, 0.4)',
        'rgba(103, 232, 249, 0.8)',
        'rgba(34, 211, 238, 0.45)',
      );

      // 5. Zone Wi-Fi 6 Access Points
      const aps = [
        { x: width * 0.22, y: height * 0.21, phase: 0 },
        { x: width * 0.78, y: height * 0.21, phase: 1.7 },
        { x: width * 0.23, y: height * 0.78, phase: 0.9 },
        { x: width * 0.77, y: height * 0.78, phase: 2.6 },
      ];

      // Animated fiber backbone links: Core -> APs
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -tick * 34;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
      ctx.lineWidth = 1.3;
      for (const ap of aps) {
        ctx.beginPath();
        ctx.moveTo(core.x, core.y + 6);
        ctx.lineTo(ap.x, ap.y);
        ctx.stroke();
      }
      ctx.restore();

      for (const ap of aps) {
        for (let ring = 0; ring < 3; ring++) {
          const t = (tick * 0.65 + ap.phase + ring * 0.33) % 1;
          const radius = 8 + t * 48;
          const alpha = (1 - t) * 0.38;
          ctx.beginPath();
          ctx.arc(ap.x, ap.y, radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(ap.x, ap.y, 9, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ap.x, ap.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#67e8f9';
        ctx.fill();
      }

      // 6. Realistic Autonomous Warehouse Vehicles (AMR, RGV, SRM, SHU)
      const lanes: Array<{
        kind: VehicleKind;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
        speed: number;
        offset: number;
        color: string;
        apIdx: number;
        tag: string;
      }> = [
        {
          kind: 'AMR',
          x1: width * 0.08,
          y1: height * 0.72,
          x2: width * 0.35,
          y2: height * 0.87,
          speed: 0.3,
          offset: 0.1,
          color: '#38bdf8',
          apIdx: 2,
          tag: 'AMR-01 • ONLINE',
        },
        {
          kind: 'RGV',
          x1: width * 0.65,
          y1: height * 0.87,
          x2: width * 0.92,
          y2: height * 0.72,
          speed: 0.27,
          offset: 0.6,
          color: '#34d399',
          apIdx: 3,
          tag: 'RGV-02 • SYNC',
        },
        {
          kind: 'SRM',
          x1: width * 0.09,
          y1: height * 0.34,
          x2: width * 0.34,
          y2: height * 0.21,
          speed: 0.24,
          offset: 0.35,
          color: '#a78bfa',
          apIdx: 0,
          tag: 'SRM-01 • 2ms',
        },
        {
          kind: 'SHU',
          x1: width * 0.66,
          y1: height * 0.21,
          x2: width * 0.91,
          y2: height * 0.34,
          speed: 0.3,
          offset: 0.8,
          color: '#22d3ee',
          apIdx: 1,
          tag: 'SHU-04 • Wi-Fi',
        },
      ];

      for (const lane of lanes) {
        // Track: Dual steel rails for RGV/SRM/SHU, Barcode floor line for AMR
        if (lane.kind === 'AMR') {
          ctx.beginPath();
          ctx.moveTo(lane.x1, lane.y1 + 4);
          ctx.lineTo(lane.x2, lane.y2 + 4);
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.22)';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Barcode markers along AMR floor path
          for (let m = 1; m <= 6; m++) {
            const mt = m / 7;
            const mx = lane.x1 + (lane.x2 - lane.x1) * mt;
            const my = lane.y1 + (lane.y2 - lane.y1) * mt + 4;
            ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
            ctx.fillRect(mx - 3, my - 1.5, 6, 3);
          }
        } else {
          // Dual rail tracks
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(lane.x1, lane.y1 + 2);
          ctx.lineTo(lane.x2, lane.y2 + 2);
          ctx.moveTo(lane.x1, lane.y1 + 8);
          ctx.lineTo(lane.x2, lane.y2 + 8);
          ctx.stroke();
        }

        const raw = (tick * lane.speed + lane.offset) % 2;
        const forward = raw <= 1;
        const t = forward ? raw : 2 - raw;
        const vx = lane.x1 + (lane.x2 - lane.x1) * t;
        const vy = lane.y1 + (lane.y2 - lane.y1) * t;

        const dx = (lane.x2 - lane.x1) * (forward ? 1 : -1);
        const dy = (lane.y2 - lane.y1) * (forward ? 1 : -1);
        const angle = Math.atan2(dy, dx);

        // Sweeping LiDAR / Laser scanner cone ahead of vehicle (zero-allocation flat fill)
        ctx.save();
        ctx.translate(vx, vy);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 48, -0.28, 0.28);
        ctx.closePath();
        ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
        ctx.fill();
        ctx.restore();

        // Wireless link to AP
        const targetAp = aps[lane.apIdx];
        const antOffsetY = lane.kind === 'SRM' ? -46 : lane.kind === 'RGV' ? -27 : -14;
        ctx.save();
        ctx.setLineDash([3, 5]);
        ctx.lineDashOffset = -tick * 18;
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.34)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(vx, vy + antOffsetY);
        ctx.lineTo(targetAp.x, targetAp.y);
        ctx.stroke();
        ctx.restore();

        // Draw realistic vehicle
        if (lane.kind === 'AMR') drawAMR(vx, vy, angle, lane.color);
        else if (lane.kind === 'RGV') drawRGV(vx, vy, lane.color);
        else if (lane.kind === 'SRM') drawSRM(vx, vy, lane.color, tick);
        else drawSHU(vx, vy, lane.color);

        // Floating HUD tag above vehicle
        const tagOffsetY = lane.kind === 'SRM' ? -68 : lane.kind === 'RGV' ? -48 : -40;
        ctx.save();
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(lane.tag).width + 12;
        const tx = vx - tw / 2;
        const ty = vy + tagOffsetY;
        ctx.fillStyle = 'rgba(7, 17, 36, 0.82)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(tx, ty, tw, 16, 4);
        } else {
          ctx.rect(tx, ty, tw, 16);
        }
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = lane.color;
        ctx.fillText(lane.tag, tx + 6, ty + 11.5);
        ctx.restore();

        // Spawn comet data packets
        if (Math.random() < 0.045 && packets.length < 24) {
          packets.push({
            fromX: vx,
            fromY: vy + antOffsetY,
            toX: targetAp.x,
            toY: targetAp.y,
            progress: 0,
            speed: 0.032 + Math.random() * 0.02,
            color: lane.color,
          });
          packets.push({
            fromX: targetAp.x,
            fromY: targetAp.y,
            toX: core.x,
            toY: core.y + 6,
            progress: 0,
            speed: 0.028 + Math.random() * 0.02,
            color: '#67e8f9',
          });
        }
      }

      // 7. Comet-Trail Data Packets
      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i];
        p.progress += p.speed;
        if (p.progress >= 1) {
          packets.splice(i, 1);
          continue;
        }
        const tailProg = Math.max(0, p.progress - 0.14);
        const x1 = p.fromX + (p.toX - p.fromX) * tailProg;
        const y1 = p.fromY + (p.toY - p.fromY) * tailProg;
        const x2 = p.fromX + (p.toX - p.fromX) * p.progress;
        const y2 = p.fromY + (p.toY - p.fromY) * p.progress;

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.globalAlpha = 1;

        ctx.beginPath();
        ctx.arc(x2, y2, 5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(103, 232, 249, 0.28)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x2, y2, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    };

    animId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('focusout', onFocusOut);
      if (animId) window.cancelAnimationFrame(animId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 opacity-95"
    />
  );
}
