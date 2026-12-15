'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  Box,
  Film,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { FlowNode } from './RunbookVisualDiagram';
import { Runbook3DScene } from './Runbook3DScene';

interface EquipmentCaseConfig {
  titleTh: string;
  titleEn: string;
}

const CASE_TITLES: Record<string, EquipmentCaseConfig> = {
  SRM: {
    titleTh: 'เครน Miniload (SRM) & Wireless Bridge',
    titleEn: 'SRM Miniload Crane & Wireless Bridge',
  },
  AMR: {
    titleTh: 'รถ AMR / AGV & Wi-Fi Roaming',
    titleEn: 'AMR / AGV & Wi-Fi Roaming',
  },
  SHU: {
    titleTh: 'รถ Pallet Shuttle (SHU) ในซอย Rack',
    titleEn: 'Deep-Lane Pallet Shuttle (SHU)',
  },
  RGV: {
    titleTh: 'รถลำเลียงบนรางคู่ (RGV) & AP Client',
    titleEn: 'Rail Guided Vehicle (RGV) & AP Client',
  },
  PLC_MAIN: {
    titleTh: 'ตู้ควบคุม PLC Main & Core Managed Switch',
    titleEn: 'PLC Main Cabinet & Core Managed Switch',
  },
  ACCESS_POINT: {
    titleTh: 'ตัวกระจายสัญญาณ Access Point (AP) & PoE Switch',
    titleEn: 'Industrial Access Point (AP) & PoE Switch',
  },
  AP_CLIENT: {
    titleTh: 'AP Client / Wireless Bridge & PLC ปลายทาง',
    titleEn: 'AP Client / Wireless Bridge & End PLC',
  },
};

function getNormalizedEquipmentKey(guideId: string, iconType: string): string {
  const upper = (guideId || '').toUpperCase();
  if (upper in CASE_TITLES) return upper;
  if (upper.includes('SRM') || iconType === 'CRANE') return 'SRM';
  if (upper.includes('AMR') || upper.includes('AGV') || iconType === 'AMR') return 'AMR';
  if (upper.includes('SHU') || upper.includes('SHUTTLE') || iconType === 'SHUTTLE') return 'SHU';
  if (upper.includes('RGV')) return 'RGV';
  if (upper.includes('PLC') || iconType === 'PLC') return 'PLC_MAIN';
  if (upper.includes('CLIENT') || iconType === 'CLIENT') return 'AP_CLIENT';
  if (upper.includes('AP') || iconType === 'AP') return 'ACCESS_POINT';
  return 'PLC_MAIN';
}

type VisualFaultStage = 'NONE' | 'WMS' | 'WCS' | 'UPSTREAM' | 'AP' | 'CLIENT' | 'ENDPOINT';

function resolveFaultStage(
  failedNode: FlowNode | null,
  failedIdx: number | null,
  totalNodes: number,
): VisualFaultStage {
  if (!failedNode || failedIdx === null) return 'NONE';
  const lower = (failedNode.label || '').toLowerCase();
  if (lower.includes('wms')) return 'WMS';
  if (lower.includes('wcs')) return 'WCS';
  if (lower.includes('main plc') && lower.includes('cvy') === false && failedIdx === 3) return 'AP';
  if (lower.includes('cvy') || lower.includes('lift')) return 'CLIENT';
  if (failedNode.roleKind === 'CORE' || failedNode.roleKind === 'SWITCH') return 'UPSTREAM';
  if (failedNode.roleKind === 'AP') return 'AP';
  if (failedNode.roleKind === 'CLIENT') return 'CLIENT';
  if (failedIdx === 0 && totalNodes > 2) return 'UPSTREAM';
  return 'ENDPOINT';
}

function RealisticEquipmentSvg({
  eqKey,
  faultStage,
  playing,
}: {
  eqKey: string;
  faultStage: VisualFaultStage;
  playing: boolean;
}) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setTick((t) => (t + 1) % 120);
    }, 55);
    return () => window.clearInterval(timer);
  }, [playing]);

  const phase = tick / 120;
  const wave = (Math.sin(phase * Math.PI * 2) + 1) * 0.5;
  const packetT = playing ? (tick % 36) / 36 : 0.5;
  const isNormal = faultStage === 'NONE';

  // Common SVG gradients & realistic materials
  const defs = (
    <defs>
      <linearGradient id={`${uid}-metal`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#334155" />
        <stop offset="50%" stopColor="#1e293b" />
        <stop offset="100%" stopColor="#0f172a" />
      </linearGradient>
      <linearGradient id={`${uid}-amber`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#fcd34d" />
        <stop offset="100%" stopColor="#d97706" />
      </linearGradient>
      <linearGradient id={`${uid}-wood`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#d97706" />
        <stop offset="100%" stopColor="#78350f" />
      </linearGradient>
      <linearGradient id={`${uid}-ap-white`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="100%" stopColor="#bae6fd" />
      </linearGradient>
      <filter id={`${uid}-shadow`} x="-12%" y="-12%" width="130%" height="135%">
        <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#020617" floodOpacity="0.32" />
      </filter>
      <filter id={`${uid}-glow`} x="-35%" y="-35%" width="170%" height="170%">
        <feGaussianBlur stdDeviation="2.5" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  );

  const wmsFault = faultStage === 'WMS';
  const wcsFault = faultStage === 'WCS';
  const anyServerFault = wmsFault || wcsFault;

  const renderWmsWcsMiniBar = () => (
    <g transform="translate(18, 18)">
      <rect
        x="0"
        y="0"
        width="96"
        height="24"
        rx="6"
        fill="#0f172a"
        stroke={wmsFault ? '#ef4444' : '#38bdf8'}
        strokeWidth="1.5"
      />
      <circle cx="12" cy="12" r="3" fill={wmsFault ? '#ef4444' : '#10b981'} />
      <text x="54" y="15.5" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#e2e8f0" className="font-mono">
        1. WMS
      </text>
      <line
        x1="48"
        y1="24"
        x2="48"
        y2="34"
        stroke={wmsFault || wcsFault ? '#ef4444' : '#10b981'}
        strokeWidth="2"
      />
      <rect
        x="0"
        y="34"
        width="96"
        height="24"
        rx="6"
        fill="#0f172a"
        stroke={wcsFault ? '#ef4444' : '#f59e0b'}
        strokeWidth="1.5"
      />
      <circle cx="12" cy="46" r="3" fill={wmsFault || wcsFault ? '#ef4444' : '#10b981'} />
      <text x="54" y="49.5" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#fde68a" className="font-mono">
        2. WCS
      </text>
      <line
        x1="48"
        y1="58"
        x2="48"
        y2="74"
        stroke={anyServerFault || faultStage === 'UPSTREAM' ? '#ef4444' : '#10b981'}
        strokeWidth="2"
      />
    </g>
  );

  const renderUpstreamSwitchBox = (label: string, isFail: boolean) => (
    <g transform="translate(18, 92)" filter={`url(#${uid}-shadow)`}>
      <rect
        x="0"
        y="0"
        width="96"
        height="112"
        rx="8"
        fill={`url(#${uid}-metal)`}
        stroke={isFail ? '#ef4444' : '#475569'}
        strokeWidth="1.8"
      />
      <text x="48" y="17" textAnchor="middle" fontSize="8" fontWeight="800" fill="#7dd3fc" className="font-mono">
        {label}
      </text>
      <rect x="10" y="26" width="76" height="24" rx="4" fill="#1e293b" stroke="#334155" />
      {[16, 28, 40, 52, 64, 76].map((px, i) => (
        <rect key={px} x={px} y="32" width="6" height="10" rx="1" fill={isFail ? '#ef4444' : i < 4 ? '#10b981' : '#334155'} />
      ))}
      <rect x="10" y="56" width="76" height="44" rx="4" fill="#1e293b" stroke="#334155" />
      <circle cx="22" cy="70" r="3.5" fill={isFail ? '#ef4444' : '#10b981'} />
      <text x="32" y="73" fontSize="7.5" fill="#e2e8f0" className="font-mono">LINK OK</text>
      <circle cx="22" cy="86" r="3.5" fill={isFail ? '#ef4444' : '#10b981'} />
      <text x="32" y="89" fontSize="7.5" fill="#94a3b8" className="font-mono">POE ON</text>
    </g>
  );

  // 1. SRM (Miniload Stacker Crane + High-Bay Rack + Bridge AP & Bridge CL + PLC Main)
  if (eqKey === 'SRM') {
    const craneX = isNormal ? 245 + wave * 185 : 310;
    const forkY = isNormal ? 142 - wave * 54 : 124;
    const mainFault = faultStage === 'UPSTREAM' || anyServerFault;
    const apFault = faultStage === 'AP';
    const clientFault = faultStage === 'CLIENT';
    const plcFault = faultStage === 'ENDPOINT';
    const rfOk = !mainFault && !apFault && !clientFault;

    return (
      <svg viewBox="0 0 720 230" className="w-full h-48 sm:h-56 select-none">
        {defs}
        <rect x="8" y="8" width="704" height="214" rx="14" fill="#f8fafc" className="dark:fill-slate-950/80" stroke="#cbd5e1" strokeOpacity="0.6" />

        {/* Left: 1. WMS -> 2. WCS -> 3. Switch / PLC Main */}
        {renderWmsWcsMiniBar()}
        {renderUpstreamSwitchBox('3. SWITCH/PLC', mainFault)}

        {/* Cat6 PoE Cable from Switch -> Bridge AP */}
        <path
          d="M 114 125 L 132 125 L 132 44 L 146 44"
          fill="none"
          stroke={mainFault || apFault ? '#ef4444' : '#2563eb'}
          strokeWidth="2.8"
          strokeDasharray={mainFault ? '5 4' : undefined}
        />
        {!mainFault && !apFault && playing && (
          <circle cx={114 + 32 * packetT} cy={44 + 81 * (1 - packetT)} r="3.8" fill="#38bdf8" />
        )}

        {/* Wall-Mounted Directional Bridge AP Panel */}
        <g transform="translate(142, 22)" filter={`url(#${uid}-shadow)`}>
          {/* Wall mount bracket */}
          <rect x="-8" y="14" width="10" height="16" rx="2" fill="#475569" />
          {/* Panel antenna housing */}
          <rect x="0" y="0" width="54" height="44" rx="8" fill={`url(#${uid}-ap-white)`} stroke={apFault ? '#ef4444' : '#2563eb'} strokeWidth="2" />
          <rect x="10" y="8" width="34" height="22" rx="4" fill="#eff6ff" stroke="#93c5fd" />
          <circle cx="16" cy="36" r="3" fill={apFault || mainFault ? '#ef4444' : '#10b981'} />
          <text x="32" y="39" textAnchor="middle" fontSize="7" fontWeight="800" fill="#1e3a8a" className="font-mono">
            Bridge AP
          </text>
        </g>

        {/* High-Bay Steel Pallet Racks */}
        <g>
          {/* Steel Uprights */}
          {[200, 265, 330, 395, 460, 525].map((ux) => (
            <rect key={ux} x={ux} y="56" width="4" height="142" fill="#475569" fillOpacity="0.45" />
          ))}
          {/* Horizontal Shelf Beams & Real Wooden Pallets + Cartons */}
          {[88, 128, 168].map((ry) => (
            <g key={ry}>
              <rect x="200" y={ry + 16} width="329" height="4" rx="1" fill="#ea580c" fillOpacity="0.7" />
              {[210, 275, 340, 405, 470].map((px) => (
                <g key={px}>
                  {/* Wooden Pallet */}
                  <rect x={px} y={ry + 11} width="48" height="5" rx="1" fill={`url(#${uid}-wood)`} />
                  {/* Cardboard Cartons */}
                  <rect x={px + 2} y={ry - 3} width="20" height="14" rx="2" fill="#d97706" fillOpacity="0.35" stroke="#b45309" strokeOpacity="0.55" />
                  <rect x={px + 25} y={ry - 5} width="20" height="16" rx="2" fill="#3b82f6" fillOpacity="0.28" stroke="#2563eb" strokeOpacity="0.5" />
                </g>
              ))}
            </g>
          ))}
        </g>

        {/* Top Guide Rail & Floor Crane Rail */}
        <rect x="192" y="48" width="350" height="5" rx="2" fill="#1e293b" />
        <rect x="192" y="196" width="350" height="7" rx="2" fill="#0f172a" />

        {/* Realistic SRM Miniload Stacker Crane */}
        <g transform={`translate(${craneX}, 0)`} filter={`url(#${uid}-shadow)`}>
          {/* Lattice Twin Mast */}
          <rect x="-10" y="53" width="6" height="134" fill={`url(#${uid}-amber)`} />
          <rect x="4" y="53" width="6" height="134" fill={`url(#${uid}-amber)`} />
          {[68, 92, 116, 140, 164].map((my) => (
            <line key={my} x1="-6" y1={my} x2="6" y2={my + 10} stroke="#78350f" strokeWidth="1.5" />
          ))}

          {/* Top Mast Wireless Bridge CL Panel */}
          <rect x="-24" y="24" width="48" height="28" rx="6" fill={`url(#${uid}-ap-white)`} stroke={clientFault ? '#ef4444' : '#0284c7'} strokeWidth="2" />
          <circle cx="-13" cy="38" r="3.2" fill={clientFault || apFault || mainFault ? '#ef4444' : '#10b981'} />
          <text x="6" y="41" textAnchor="middle" fontSize="7" fontWeight="800" fill="#0f172a" className="font-mono">
            Bridge CL
          </text>

          {/* Elevating Telescopic Fork Carriage + Tote Box */}
          <rect x="-22" y={forkY} width="44" height="12" rx="3" fill="#1e293b" stroke="#f59e0b" strokeWidth="1.2" />
          <rect x="-16" y={forkY - 13} width="32" height="13" rx="2.5" fill="#2563eb" stroke="#93c5fd" strokeWidth="1" />

          {/* Crane Base Bogie + Steel Wheels + Onboard PLC */}
          <rect x="-30" y="178" width="60" height="18" rx="4" fill="#0f172a" stroke={plcFault ? '#ef4444' : '#f59e0b'} strokeWidth="1.6" />
          <circle cx="-18" cy="197" r="5" fill="#475569" stroke="#fbbf24" strokeWidth="1.5" />
          <circle cx="18" cy="197" r="5" fill="#475569" stroke="#fbbf24" strokeWidth="1.5" />
          <circle cx="20" cy="187" r="3.5" fill={plcFault ? '#ef4444' : '#10b981'} />
          <text x="-4" y="190" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#fde68a" className="font-mono">
            SRM PLC
          </text>
        </g>

        {/* Wireless Bridge RF Beam (Bridge AP <-> Bridge CL) */}
        <line
          x1="176"
          y1="38"
          x2={craneX - 24}
          y2="38"
          stroke={rfOk ? '#10b981' : '#ef4444'}
          strokeWidth="2.6"
          strokeDasharray="6 5"
          className={rfOk && playing ? 'nims-runbook-dash' : ''}
        />
        {rfOk && playing && (
          <circle cx={176 + (craneX - 24 - 176) * packetT} cy="38" r="4.2" fill="#10b981" />
        )}
        {(apFault || clientFault) && (
          <g transform={`translate(${(176 + craneX - 24) / 2}, 38)`}>
            <circle r="10" fill="#ef4444" />
            <path d="M-4 -4 L4 4 M4 -4 L-4 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}

        {/* Right Side: Real-Time Crane PLC Cabinet Status */}
        <g transform="translate(566, 62)" filter={`url(#${uid}-shadow)`}>
          <rect x="0" y="0" width="128" height="132" rx="10" fill={`url(#${uid}-metal)`} stroke={plcFault ? '#ef4444' : '#334155'} strokeWidth="1.8" />
          <text x="64" y="18" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#94a3b8" className="font-mono">
            PLC บนเครน
          </text>
          <rect x="12" y="28" width="104" height="90" rx="6" fill="#1e293b" />
          <circle cx="26" cy="48" r="4.5" fill={rfOk && !plcFault ? '#10b981' : '#64748b'} />
          <text x="38" y="51" fontSize="8" fill="#e2e8f0" className="font-mono">POWER 24V</text>
          <circle cx="26" cy="70" r="4.5" fill={plcFault ? '#f59e0b' : rfOk ? '#10b981' : '#64748b'} />
          <text x="38" y="73" fontSize="8" fill="#e2e8f0" className="font-mono">LAN LINK</text>
          <circle cx="26" cy="92" r="4.5" fill={plcFault ? '#ef4444' : '#334155'} />
          <text x="38" y="95" fontSize="8" fill={plcFault ? '#fca5a5' : '#64748b'} className="font-mono">SF / E-STOP</text>
        </g>
      </svg>
    );
  }

  const renderWifiWaveLink = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    broken: boolean,
    color = '#0ea5e9',
  ) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const waveSteps = [0.22, 0.48, 0.74];
    return (
      <g>
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={broken ? '#ef4444' : color}
          strokeOpacity={broken ? 0.45 : 0.3}
          strokeWidth="1.8"
          strokeDasharray="4 5"
        />
        {!broken ? (
          <>
            {/* Fixed Wi-Fi emitter arcs at AP */}
            {[8, 14, 20].map((r, i) => (
              <g key={`emit-${i}`} transform={`translate(${x1}, ${y1}) rotate(${angleDeg})`}>
                <path
                  d={`M ${r * 0.6} ${-r * 0.55} A ${r} ${r} 0 0 1 ${r * 0.6} ${r * 0.55}`}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeOpacity={0.85 - i * 0.2}
                />
              </g>
            ))}
            {/* Traveling Wi-Fi wave pulses */}
            {playing &&
              waveSteps.map((offset, i) => {
                const phase = (packetT + offset) % 1;
                const wx = x1 + dx * phase;
                const wy = y1 + dy * phase;
                const r = 8 + phase * 8;
                const opacity = Math.sin(phase * Math.PI) * 0.95;
                return (
                  <g
                    key={`pulse-${i}`}
                    transform={`translate(${wx}, ${wy}) rotate(${angleDeg})`}
                    filter={`url(#${uid}-glow)`}
                  >
                    <path
                      d={`M 0 ${-r * 0.58} A ${r} ${r} 0 0 1 0 ${r * 0.58}`}
                      fill="none"
                      stroke={i % 2 === 0 ? color : '#a78bfa'}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeOpacity={opacity}
                    />
                  </g>
                );
              })}
          </>
        ) : (
          <>
            {[9, 15].map((r, i) => (
              <g key={`err-${i}`} transform={`translate(${x1}, ${y1}) rotate(${angleDeg})`}>
                <path
                  d={`M ${r * 0.6} ${-r * 0.55} A ${r} ${r} 0 0 1 ${r * 0.6} ${r * 0.55}`}
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeOpacity="0.7"
                />
              </g>
            ))}
            <g transform={`translate(${(x1 + x2) / 2}, ${(y1 + y2) / 2})`}>
              <circle r="10" fill="#ef4444" />
              <path d="M-4 -4 L4 4 M4 -4 L-4 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
            </g>
          </>
        )}
      </g>
    );
  };

  // 2. AMR (Autonomous Mobile Robot with LiDAR Scanner Dome, Lifting Deck, Safety Bumper & 3 Ceiling APs)
  if (eqKey === 'AMR') {
    const amrX = isNormal ? 210 + wave * 420 : 425;
    const swFault = faultStage === 'UPSTREAM' || anyServerFault;
    const apFault = faultStage === 'AP' || swFault;
    const unitFault = faultStage === 'ENDPOINT' || faultStage === 'CLIENT';
    const apList = [
      { x: 225, label: '4. AP-01', off: swFault },
      { x: 425, label: '4. AP-02', off: apFault },
      { x: 625, label: '4. AP-03', off: swFault },
    ];
    const nearestAp = apList.reduce((best, cand) =>
      Math.abs(cand.x - amrX) < Math.abs(best.x - amrX) ? cand : best,
    );
    const linkBroken = nearestAp.off;

    return (
      <svg viewBox="0 0 720 230" className="w-full h-48 sm:h-56 select-none">
        {defs}
        <rect x="8" y="8" width="704" height="214" rx="14" fill="#f8fafc" className="dark:fill-slate-950/80" stroke="#cbd5e1" strokeOpacity="0.6" />

        {/* Left Control Column: 1. WMS -> 2. WCS -> 3. Switch */}
        {renderWmsWcsMiniBar()}
        {renderUpstreamSwitchBox('3. SWITCH/PLC', swFault)}
        <path d="M 114 120 L 146 120 L 146 24 L 165 24" fill="none" stroke={swFault ? '#ef4444' : '#2563eb'} strokeWidth="2.5" />

        {/* Ceiling Truss & 3 Enterprise Wi-Fi 6 APs */}
        <rect x="165" y="20" width="525" height="8" rx="3" fill="#1e293b" />
        {apList.map((ap) => (
          <g key={ap.label} transform={`translate(${ap.x}, 32)`} filter={`url(#${uid}-shadow)`}>
            <rect x="-44" y="0" width="88" height="28" rx="8" fill={`url(#${uid}-ap-white)`} stroke={ap.off ? '#ef4444' : '#0284c7'} strokeWidth="2" />
            <line x1="-28" y1="0" x2="-32" y2="-12" stroke="#475569" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="28" y1="0" x2="32" y2="-12" stroke="#475569" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="-24" cy="14" r="3.5" fill={ap.off ? '#ef4444' : '#10b981'} />
            <text x="6" y="17.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#0f172a" className="font-mono">
              {ap.label}
            </text>
          </g>
        ))}

        {/* Warehouse Floor Guide Tape & QR Floor Markers */}
        <rect x="165" y="166" width="525" height="12" rx="6" fill="#10b981" fillOpacity="0.16" />
        <line x1="173" y1="172" x2="682" y2="172" stroke="#10b981" strokeWidth="2" strokeDasharray="8 6" />
        {[220, 350, 480, 610].map((qx) => (
          <rect key={qx} x={qx} y="168" width="8" height="8" rx="1.5" fill="#0f172a" fillOpacity="0.35" />
        ))}

        {/* Dynamic Wi-Fi Wave Link */}
        {renderWifiWaveLink(nearestAp.x, 60, amrX, 132, linkBroken, '#0ea5e9')}

        {/* Obstacle Carton for Endpoint/Bumper Case */}
        {unitFault && (
          <g transform="translate(455, 134)">
            <rect x="-18" y="-12" width="36" height="34" rx="4" fill={`url(#${uid}-wood)`} stroke="#f59e0b" strokeWidth="1.8" />
            <text x="0" y="9" textAnchor="middle" fontSize="8" fontWeight="800" fill="#ffffff" className="font-mono">
              OBST
            </text>
          </g>
        )}

        {/* Realistic Low-Profile AMR Robot */}
        <g transform={`translate(${amrX}, 148)`} filter={`url(#${uid}-shadow)`}>
          {/* 2D LiDAR Laser Scan Fan */}
          <path d="M 38 4 L 92 -18 A 56 56 0 0 1 92 22 Z" fill={unitFault ? '#ef4444' : '#10b981'} fillOpacity="0.2" />
          {/* Carried Tote/Payload on Lift Table */}
          <rect x="-26" y="-30" width="52" height="18" rx="4" fill="#2563eb" stroke="#93c5fd" strokeWidth="1.2" />
          <rect x="-32" y="-12" width="64" height="5" rx="2" fill="#475569" />
          {/* AMR Main Industrial Body */}
          <rect x="-42" y="-7" width="84" height="28" rx="8" fill={`url(#${uid}-metal)`} stroke={linkBroken ? '#ef4444' : unitFault ? '#f59e0b' : '#10b981'} strokeWidth="2" />
          {/* Yellow/Black Hazard Bumper Strip */}
          <rect x="36" y="-2" width="7" height="18" rx="2" fill="#facc15" />
          {/* Recessed LiDAR Dome */}
          <rect x="28" y="-1" width="8" height="10" rx="2" fill="#38bdf8" />
          {/* Drive Wheels */}
          <circle cx="-22" cy="22" r="6" fill="#1e293b" stroke="#64748b" strokeWidth="2" />
          <circle cx="22" cy="22" r="6" fill="#1e293b" stroke="#64748b" strokeWidth="2" />
          {/* Status LED Strip */}
          <rect x="-24" y="4" width="38" height="4" rx="2" fill={linkBroken ? '#ef4444' : unitFault ? '#f59e0b' : '#10b981'} />
          <text x="-4" y="-18" textAnchor="middle" fontSize="8" fontWeight="800" fill="#ffffff" className="font-mono">
            AMR
          </text>
        </g>
      </svg>
    );
  }

  // 3. SHU (Deep-Lane Radio Pallet Shuttle inside Steel C-Channel Rack + 3 Zone APs)
  if (eqKey === 'SHU') {
    const shuX = isNormal ? 220 + wave * 390 : 425;
    const swFault = faultStage === 'UPSTREAM' || anyServerFault;
    const apFault = faultStage === 'AP' || swFault;
    const rfFault = faultStage === 'CLIENT';
    const unitFault = faultStage === 'ENDPOINT';
    const shuAps = [
      { x: 225, label: '4. AP-01', off: swFault },
      { x: 425, label: '4. AP-02', off: apFault },
      { x: 625, label: '4. AP-03', off: swFault },
    ];
    const nearestShuAp = shuAps.reduce((best, cand) =>
      Math.abs(cand.x - shuX) < Math.abs(best.x - shuX) ? cand : best,
    );
    const linkBroken = nearestShuAp.off || rfFault;

    return (
      <svg viewBox="0 0 720 230" className="w-full h-48 sm:h-56 select-none">
        {defs}
        <rect x="8" y="8" width="704" height="214" rx="14" fill="#f8fafc" className="dark:fill-slate-950/80" stroke="#cbd5e1" strokeOpacity="0.6" />

        {/* Left Control Column: 1. WMS -> 2. WCS -> 3. Switch (No Main PLC) */}
        {renderWmsWcsMiniBar()}
        {renderUpstreamSwitchBox('3. SW (NO PLC)', swFault)}
        <path d="M 114 120 L 146 120 L 146 21 L 165 21" fill="none" stroke={swFault ? '#ef4444' : '#2563eb'} strokeWidth="2.5" />

        {/* Overhead Truss & 3 Zone APs */}
        <rect x="165" y="18" width="525" height="7" rx="3" fill="#1e293b" />
        {shuAps.map((ap) => (
          <g key={ap.label} transform={`translate(${ap.x}, 28)`} filter={`url(#${uid}-shadow)`}>
            <rect x="-42" y="0" width="84" height="26" rx="7" fill={`url(#${uid}-ap-white)`} stroke={ap.off ? '#ef4444' : '#0284c7'} strokeWidth="2" />
            <line x1="-24" y1="0" x2="-28" y2="-10" stroke="#475569" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="24" y1="0" x2="28" y2="-10" stroke="#475569" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="-22" cy="13" r="3.2" fill={ap.off ? '#ef4444' : '#10b981'} />
            <text x="8" y="16.5" textAnchor="middle" fontSize="8.8" fontWeight="800" fill="#0f172a" className="font-mono">
              {ap.label}
            </text>
          </g>
        ))}

        {/* Deep-Lane Steel C-Channel Rack */}
        <g>
          {[96, 156].map((ry) => (
            <g key={ry}>
              <rect x="165" y={ry + 18} width="525" height="10" rx="2" fill="#334155" fillOpacity="0.25" stroke="#475569" strokeOpacity="0.4" />
              {/* Stored Wooden Pallets at Rack Ends */}
              {[178, 632].map((px) => (
                <g key={px}>
                  <rect x={px} y={ry + 12} width="46" height="5" rx="1" fill={`url(#${uid}-wood)`} />
                  <rect x={px + 3} y={ry - 6} width="40" height="18" rx="2" fill="#0ea5e9" fillOpacity="0.22" stroke="#0284c7" strokeOpacity="0.45" />
                </g>
              ))}
            </g>
          ))}
        </g>

        {/* Wi-Fi Wave Signal inside deep lane */}
        {renderWifiWaveLink(nearestShuAp.x, 54, shuX - 24, 130, linkBroken, '#06b6d4')}

        {/* Realistic Low-Profile Radio Pallet Shuttle */}
        <g transform={`translate(${shuX}, 152)`} filter={`url(#${uid}-shadow)`}>
          {/* Pallet Carried Above Shuttle */}
          <rect x="-28" y="-28" width="56" height="6" rx="1" fill={`url(#${uid}-wood)`} />
          <rect x="-24" y="-46" width="48" height="18" rx="3" fill="#38bdf8" fillOpacity="0.85" stroke="#0284c7" />
          {/* Shuttle Steel Body */}
          <rect x="-38" y="-12" width="76" height="22" rx="5" fill={`url(#${uid}-metal)`} stroke={rfFault || apFault ? '#ef4444' : unitFault ? '#f59e0b' : '#06b6d4'} strokeWidth="2" />
          {/* Flanged Steel Rail Rollers */}
          {[-26, -10, 10, 26].map((wx) => (
            <circle key={wx} cx={wx} cy="12" r="4" fill="#64748b" stroke="#cbd5e1" strokeWidth="1" />
          ))}
          {/* Stub Wi-Fi Antenna */}
          <line x1="-28" y1="-12" x2="-28" y2="-22" stroke="#ec4899" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="-28" cy="-22" r="2.5" fill="#ec4899" />
          {/* Optical Pallet Sensor + Battery LED */}
          <circle cx="24" cy="-1" r="3.5" fill={unitFault ? '#f59e0b' : '#10b981'} />
          <text x="-2" y="2" textAnchor="middle" fontSize="8" fontWeight="800" fill="#ffffff" className="font-mono">
            SHU-01
          </text>
        </g>
      </svg>
    );
  }

  // 4. RGV (Twin-Rail Transfer Car with Roller Conveyor & 3 Overhead APs)
  if (eqKey === 'RGV') {
    const rgvX = isNormal ? 215 + wave * 395 : 425;
    const swFault = faultStage === 'UPSTREAM' || anyServerFault;
    const apFault = faultStage === 'AP' || swFault;
    const clientFault = faultStage === 'CLIENT';
    const plcFault = faultStage === 'ENDPOINT';
    const rgvAps = [
      { x: 225, label: '4. AP-01', off: swFault },
      { x: 425, label: '4. AP-02', off: apFault },
      { x: 625, label: '4. AP-03', off: swFault },
    ];
    const nearestRgvAp = rgvAps.reduce((best, cand) =>
      Math.abs(cand.x - rgvX) < Math.abs(best.x - rgvX) ? cand : best,
    );
    const linkBroken = nearestRgvAp.off || clientFault;

    return (
      <svg viewBox="0 0 720 230" className="w-full h-48 sm:h-56 select-none">
        {defs}
        <rect x="8" y="8" width="704" height="214" rx="14" fill="#f8fafc" className="dark:fill-slate-950/80" stroke="#cbd5e1" strokeOpacity="0.6" />

        {/* Left Control Column: 1. WMS -> 2. WCS -> 3. Switch */}
        {renderWmsWcsMiniBar()}
        {renderUpstreamSwitchBox('3. SWITCH/PLC', swFault)}
        <path d="M 114 120 L 146 120 L 146 21 L 165 21" fill="none" stroke={swFault ? '#ef4444' : '#2563eb'} strokeWidth="2.5" />

        {/* Overhead Truss & 3 Trackside APs */}
        <rect x="165" y="18" width="525" height="7" rx="3" fill="#1e293b" />
        {rgvAps.map((ap) => (
          <g key={ap.label} transform={`translate(${ap.x}, 28)`} filter={`url(#${uid}-shadow)`}>
            <rect x="-44" y="0" width="88" height="28" rx="8" fill={`url(#${uid}-ap-white)`} stroke={ap.off ? '#ef4444' : '#0284c7'} strokeWidth="2" />
            <line x1="-28" y1="0" x2="-32" y2="-10" stroke="#475569" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="28" y1="0" x2="32" y2="-10" stroke="#475569" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="-24" cy="14" r="3.5" fill={ap.off ? '#ef4444' : '#10b981'} />
            <text x="6" y="17.5" textAnchor="middle" fontSize="9" fontWeight="800" fill="#0f172a" className="font-mono">
              {ap.label}
            </text>
          </g>
        ))}

        {/* Heavy-Duty Twin I-Beam Steel Rails + Sleepers */}
        <rect x="165" y="156" width="525" height="5" rx="1.5" fill="#475569" />
        <rect x="165" y="182" width="525" height="5" rx="1.5" fill="#475569" />
        {Array.from({ length: 15 }).map((_, i) => (
          <rect key={i} x={175 + i * 35} y="156" width="4" height="31" fill="#94a3b8" fillOpacity="0.45" />
        ))}

        {/* Wi-Fi Wave Link AP <-> RGV Onboard Client */}
        {renderWifiWaveLink(nearestRgvAp.x, 56, rgvX + 26, 108, linkBroken, '#8b5cf6')}

        {/* Realistic RGV Transfer Car */}
        <g transform={`translate(${rgvX}, 152)`} filter={`url(#${uid}-shadow)`}>
          {/* Steel Chassis + Safety Bumpers */}
          <rect x="-58" y="0" width="116" height="28" rx="6" fill="#5b21b6" stroke={plcFault ? '#ef4444' : '#ddd6fe'} strokeWidth="1.6" />
          <rect x="-62" y="6" width="6" height="16" rx="2" fill="#facc15" />
          <rect x="56" y="6" width="6" height="16" rx="2" fill="#facc15" />
          {/* Powered Roller Conveyor Deck + Pallet */}
          <rect x="-46" y="-8" width="66" height="8" rx="2" fill="#1e293b" />
          {[-38, -26, -14, -2, 10].map((rx) => (
            <circle key={rx} cx={rx} cy="-4" r="2.5" fill="#94a3b8" />
          ))}
          <rect x="-40" y="-14" width="52" height="5" rx="1" fill={`url(#${uid}-wood)`} />
          <rect x="-36" y="-32" width="44" height="18" rx="2.5" fill="#c4b5fd" stroke="#7c3aed" />

          {/* Flanged Rail Wheels */}
          <circle cx="-36" cy="30" r="6" fill="#334155" stroke="#cbd5e1" strokeWidth="1.5" />
          <circle cx="36" cy="30" r="6" fill="#334155" stroke="#cbd5e1" strokeWidth="1.5" />

          {/* Onboard Industrial AP Client (Twin SMA Antennas) */}
          <rect x="20" y="-44" width="34" height="22" rx="4" fill="#0f172a" stroke={clientFault ? '#ef4444' : '#10b981'} strokeWidth="1.6" />
          <line x1="26" y1="-44" x2="24" y2="-56" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="48" y1="-44" x2="50" y2="-56" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="27" cy="-33" r="3" fill={clientFault ? '#ef4444' : '#10b981'} />
          <text x="39" y="-30" textAnchor="middle" fontSize="6.5" fontWeight="800" fill="#e2e8f0" className="font-mono">
            CLI
          </text>
          <text x="-12" y="17" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#ffffff" className="font-mono">
            RGV-01
          </text>
        </g>
      </svg>
    );
  }

  // 5. ACCESS_POINT (PoE Managed Switch -> Cat6 UTP -> Enterprise Wi-Fi 6 AP -> Clients)
  if (eqKey === 'ACCESS_POINT') {
    const swFault = faultStage === 'UPSTREAM';
    const apFault = faultStage === 'AP';
    const wlcFault = faultStage === 'CLIENT' || faultStage === 'ENDPOINT';
    const poeOk = !swFault && !apFault;

    return (
      <svg viewBox="0 0 720 230" className="w-full h-48 sm:h-56 select-none">
        {defs}
        <rect x="8" y="8" width="704" height="214" rx="14" fill="#f8fafc" className="dark:fill-slate-950/80" stroke="#cbd5e1" strokeOpacity="0.6" />

        {/* Realistic 1U Managed PoE Switch */}
        <g transform="translate(30, 74)" filter={`url(#${uid}-shadow)`}>
          <rect x="0" y="0" width="168" height="82" rx="8" fill={`url(#${uid}-metal)`} stroke={swFault ? '#ef4444' : '#475569'} strokeWidth="1.8" />
          <text x="84" y="18" textAnchor="middle" fontSize="9" fontWeight="800" fill="#7dd3fc" className="font-mono">
            POE ACCESS SWITCH
          </text>
          {/* 8 RJ45 Ports + PoE LEDs */}
          <rect x="14" y="28" width="140" height="38" rx="4" fill="#1e293b" stroke="#334155" />
          {Array.from({ length: 6 }).map((_, i) => (
            <g key={i} transform={`translate(${22 + i * 21}, 36)`}>
              <rect x="0" y="6" width="14" height="12" rx="1.5" fill="#0f172a" stroke="#475569" />
              <circle cx="7" cy="2" r="2.5" fill={i === 0 ? (poeOk ? '#10b981' : '#ef4444') : i < 4 ? '#10b981' : '#334155'} />
            </g>
          ))}
          <text x="84" y="76" textAnchor="middle" fontSize="7.5" fill="#94a3b8" className="font-mono">
            Port 1 PoE: {poeOk ? '30W ACTIVE' : 'NO POE'}
          </text>
        </g>

        {/* Cat6 UTP Cable */}
        <line
          x1="198"
          y1="115"
          x2="316"
          y2="115"
          stroke={poeOk ? '#2563eb' : '#ef4444'}
          strokeWidth="3.2"
          strokeDasharray={!poeOk ? '5 4' : undefined}
        />
        {poeOk && playing && <circle cx={198 + 118 * packetT} cy="115" r="4.2" fill="#38bdf8" />}
        {!poeOk && (
          <g transform="translate(257, 115)">
            <circle r="10" fill="#ef4444" />
            <path d="M-4 -4 L4 4 M4 -4 L-4 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}

        {/* Realistic Enterprise / Industrial Ceiling AP */}
        <g transform="translate(316, 68)" filter={`url(#${uid}-shadow)`}>
          <rect x="0" y="0" width="112" height="94" rx="18" fill={`url(#${uid}-ap-white)`} stroke={apFault ? '#ef4444' : wlcFault ? '#f59e0b' : '#0284c7'} strokeWidth="2.2" />
          <line x1="24" y1="0" x2="18" y2="-18" stroke="#334155" strokeWidth="3" strokeLinecap="round" />
          <line x1="88" y1="0" x2="94" y2="-18" stroke="#334155" strokeWidth="3" strokeLinecap="round" />
          <circle cx="56" cy="40" r="14" fill="#eff6ff" stroke="#93c5fd" strokeWidth="1.5" />
          <circle cx="56" cy="40" r="6" fill={apFault || swFault ? '#334155' : wlcFault ? '#f59e0b' : '#10b981'} />
          <text x="56" y="70" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#0f172a" className="font-mono">
            Wi-Fi 6 AP
          </text>
          <text x="56" y="83" textAnchor="middle" fontSize="7.5" fill="#475569" className="font-mono">
            {apFault || swFault ? 'LED DARK' : wlcFault ? 'AMBER (NO WLC)' : 'GREEN OK'}
          </text>
        </g>

        {/* RF Waves to Clients */}
        {poeOk && !wlcFault && (
          <g>
            <line x1="428" y1="98" x2="554" y2="66" stroke="#10b981" strokeWidth="2.2" strokeDasharray="5 5" className={playing ? 'nims-runbook-dash' : ''} />
            <line x1="428" y1="130" x2="554" y2="162" stroke="#10b981" strokeWidth="2.2" strokeDasharray="5 5" className={playing ? 'nims-runbook-dash' : ''} />
            {playing && (
              <>
                <circle cx={428 + 126 * packetT} cy={98 - 32 * packetT} r="3.8" fill="#10b981" />
                <circle cx={428 + 126 * packetT} cy={130 + 32 * packetT} r="3.8" fill="#10b981" />
              </>
            )}
          </g>
        )}

        {[
          { y: 44, label: 'AMR / Handheld' },
          { y: 138, label: 'Bridge Client' },
        ].map((cl) => (
          <g key={cl.label} transform={`translate(554, ${cl.y})`} filter={`url(#${uid}-shadow)`}>
            <rect x="0" y="0" width="124" height="44" rx="10" fill={`url(#${uid}-metal)`} />
            <circle cx="16" cy="22" r="4" fill={poeOk && !wlcFault ? '#10b981' : '#ef4444'} />
            <text x="70" y="25" textAnchor="middle" fontSize="9" fontWeight="700" fill="#e2e8f0" className="font-mono">
              {cl.label}
            </text>
          </g>
        ))}
      </svg>
    );
  }

  // 6. AP_CLIENT (Fixed AP <-> Ruggedized AP Client w/ Twin Antennas -> Short Cat6 -> End PLC)
  if (eqKey === 'AP_CLIENT') {
    const apFault = faultStage === 'AP' || faultStage === 'UPSTREAM';
    const clientFault = faultStage === 'CLIENT';
    const lanFault = faultStage === 'ENDPOINT';
    const rfOk = !apFault && !clientFault;

    return (
      <svg viewBox="0 0 720 230" className="w-full h-48 sm:h-56 select-none">
        {defs}
        <rect x="8" y="8" width="704" height="214" rx="14" fill="#f8fafc" className="dark:fill-slate-950/80" stroke="#cbd5e1" strokeOpacity="0.6" />

        {/* Fixed AP */}
        <g transform="translate(36, 70)" filter={`url(#${uid}-shadow)`}>
          <rect x="0" y="0" width="112" height="88" rx="16" fill={`url(#${uid}-ap-white)`} stroke={apFault ? '#ef4444' : '#0284c7'} strokeWidth="2" />
          <circle cx="56" cy="34" r="7" fill={apFault ? '#ef4444' : '#10b981'} />
          <text x="56" y="60" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#0f172a" className="font-mono">
            Fixed AP
          </text>
          <text x="56" y="74" textAnchor="middle" fontSize="7.5" fill="#475569" className="font-mono">
            {apFault ? 'AP OFFLINE' : 'Ping OK'}
          </text>
        </g>

        {/* RF Link */}
        <line
          x1="148"
          y1="114"
          x2="278"
          y2="114"
          stroke={rfOk ? '#10b981' : '#ef4444'}
          strokeWidth="2.6"
          strokeDasharray="6 5"
          className={rfOk && playing ? 'nims-runbook-dash' : ''}
        />
        {rfOk && playing && <circle cx={148 + 130 * packetT} cy="114" r="4.2" fill="#10b981" />}
        {!rfOk && (
          <g transform="translate(213, 114)">
            <circle r="10" fill="#ef4444" />
            <path d="M-4 -4 L4 4 M4 -4 L-4 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}

        {/* Ruggedized AP Client (hAP ax2 / RUTX10 / Phoenix) */}
        <g transform="translate(278, 66)" filter={`url(#${uid}-shadow)`}>
          <line x1="26" y1="0" x2="20" y2="-22" stroke="#334155" strokeWidth="3.2" strokeLinecap="round" />
          <line x1="116" y1="0" x2="122" y2="-22" stroke="#334155" strokeWidth="3.2" strokeLinecap="round" />
          <rect x="0" y="0" width="142" height="96" rx="10" fill={`url(#${uid}-metal)`} stroke={clientFault ? '#ef4444' : '#10b981'} strokeWidth="2" />
          <text x="71" y="22" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#ffffff" className="font-mono">
            AP CLIENT / BRIDGE
          </text>
          <text x="71" y="36" textAnchor="middle" fontSize="7.5" fill="#94a3b8" className="font-mono">
            RUTX10 / hAP ax2 / Phoenix
          </text>
          {/* 24VDC + WLAN + ETH LEDs */}
          <rect x="14" y="48" width="114" height="34" rx="5" fill="#1e293b" />
          <circle cx="30" cy="65" r="4" fill={clientFault ? '#ef4444' : '#10b981'} />
          <text x="48" y="68" fontSize="7.5" fill="#cbd5e1" className="font-mono">24V</text>
          <circle cx="76" cy="65" r="4" fill={rfOk ? '#10b981' : '#ef4444'} />
          <text x="98" y="68" fontSize="7.5" fill="#cbd5e1" className="font-mono">RF</text>
        </g>

        {/* Short LAN Patch Cord */}
        <line
          x1="420"
          y1="114"
          x2="532"
          y2="114"
          stroke={!rfOk ? '#94a3b8' : lanFault ? '#ef4444' : '#2563eb'}
          strokeWidth="3.2"
          strokeDasharray={lanFault ? '5 4' : undefined}
        />
        {rfOk && !lanFault && playing && <circle cx={420 + 112 * packetT} cy="114" r="4.2" fill="#38bdf8" />}
        {lanFault && (
          <g transform="translate(476, 114)">
            <circle r="10" fill="#ef4444" />
            <path d="M-4 -4 L4 4 M4 -4 L-4 4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          </g>
        )}

        {/* End PLC */}
        <g transform="translate(532, 70)" filter={`url(#${uid}-shadow)`}>
          <rect x="0" y="0" width="146" height="88" rx="10" fill="#1e293b" stroke={lanFault ? '#ef4444' : '#3b82f6'} strokeWidth="2" />
          <text x="73" y="24" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#ffffff" className="font-mono">
            END PLC / DEVICE
          </text>
          <circle cx="28" cy="54" r="4.5" fill={lanFault || !rfOk ? '#ef4444' : '#10b981'} />
          <text x="40" y="57" fontSize="8" fill="#e2e8f0" className="font-mono">
            {lanFault ? 'ETH LINK DOWN' : !rfOk ? 'NO UPSTREAM' : 'ETH + RUN OK'}
          </text>
        </g>
      </svg>
    );
  }

  // 7. PLC_MAIN (6-Point CVY / Lift Direct LAN: WMS -> WCS -> Core Switch -> Main PLC -> CVY/Lift -> Edge PLC)
  const swFault = faultStage === 'UPSTREAM' || anyServerFault;
  const mainPlcFault = faultStage === 'AP';
  const cvyFault = faultStage === 'CLIENT';
  const edgePlcFault = faultStage === 'ENDPOINT';

  return (
    <svg viewBox="0 0 720 230" className="w-full h-48 sm:h-56 select-none">
      {defs}
      <rect x="8" y="8" width="704" height="214" rx="14" fill="#f8fafc" className="dark:fill-slate-950/80" stroke="#cbd5e1" strokeOpacity="0.6" />

      {renderWmsWcsMiniBar()}

      {/* 3. Core Managed Switch (Aligned below 1. WMS -> 2. WCS) */}
      <g transform="translate(18, 92)" filter={`url(#${uid}-shadow)`}>
        <rect x="0" y="0" width="132" height="112" rx="10" fill={`url(#${uid}-metal)`} stroke={swFault ? '#ef4444' : '#475569'} strokeWidth="1.8" />
        <text x="66" y="18" textAnchor="middle" fontSize="8" fontWeight="800" fill="#7dd3fc" className="font-mono">
          3. CORE SWITCH
        </text>
        <rect x="10" y="28" width="112" height="44" rx="4" fill="#1e293b" stroke="#334155" />
        {Array.from({ length: 5 }).map((_, i) => (
          <g key={i} transform={`translate(${16 + i * 20}, 36)`}>
            <rect x="0" y="7" width="14" height="12" rx="1.5" fill="#0f172a" stroke="#475569" />
            <circle cx="7" cy="2" r="2.5" fill={i === 0 ? (swFault ? '#ef4444' : '#10b981') : '#10b981'} />
          </g>
        ))}
        <text x="66" y="92" textAnchor="middle" fontSize="7.5" fill="#94a3b8" className="font-mono">
          {swFault ? 'PORT DARK' : '1Gbps FULL'}
        </text>
      </g>

      {/* LAN 3 -> 4 */}
      <line x1="150" y1="148" x2="192" y2="148" stroke={swFault || mainPlcFault ? '#ef4444' : '#2563eb'} strokeWidth="3" />
      {!swFault && !mainPlcFault && playing && <circle cx={150 + 42 * packetT} cy="148" r="4" fill="#38bdf8" />}

      {/* 4. Main PLC */}
      <g transform="translate(192, 76)" filter={`url(#${uid}-shadow)`}>
        <rect x="0" y="0" width="144" height="128" rx="10" fill={`url(#${uid}-metal)`} stroke={mainPlcFault ? '#ef4444' : '#334155'} strokeWidth="2" />
        <text x="72" y="18" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#34d399" className="font-mono">
          4. MAIN PLC
        </text>
        <rect x="14" y="28" width="116" height="84" rx="5" fill="#1e293b" stroke="#475569" />
        <circle cx="30" cy="50" r="4" fill={mainPlcFault ? '#f59e0b' : '#10b981'} />
        <text x="42" y="53" fontSize="8" fill="#e2e8f0" className="font-mono">RUN</text>
        <circle cx="30" cy="70" r="4" fill={mainPlcFault ? '#ef4444' : '#334155'} />
        <text x="42" y="73" fontSize="8" fill={mainPlcFault ? '#fca5a5' : '#64748b'} className="font-mono">SF / ERR</text>
        <circle cx="30" cy="90" r="4" fill={swFault ? '#ef4444' : '#10b981'} />
        <text x="42" y="93" fontSize="8" fill="#e2e8f0" className="font-mono">ETH LINK</text>
      </g>

      {/* LAN 4 -> 5 */}
      <line x1="336" y1="148" x2="380" y2="148" stroke={swFault || mainPlcFault || cvyFault ? '#ef4444' : '#2563eb'} strokeWidth="3" />
      {!swFault && !mainPlcFault && !cvyFault && playing && <circle cx={336 + 44 * packetT} cy="148" r="4" fill="#38bdf8" />}

      {/* 5. CVY / Lift Direct LAN Cabinet */}
      <g transform="translate(380, 92)" filter={`url(#${uid}-shadow)`}>
        <rect x="0" y="0" width="138" height="112" rx="10" fill={`url(#${uid}-metal)`} stroke={cvyFault ? '#ef4444' : '#0284c7'} strokeWidth="1.8" />
        <text x="69" y="20" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#7dd3fc" className="font-mono">
          5. CVY / LIFT
        </text>
        <rect x="14" y="34" width="110" height="54" rx="5" fill="#1e293b" stroke="#334155" />
        <circle cx="32" cy="61" r="4" fill={cvyFault ? '#ef4444' : '#10b981'} />
        <text x="44" y="64" fontSize="7.5" fill="#e2e8f0" className="font-mono">DIRECT LAN</text>
      </g>

      {/* LAN 5 -> 6 */}
      <line x1="518" y1="148" x2="560" y2="148" stroke={swFault || mainPlcFault || cvyFault || edgePlcFault ? '#ef4444' : '#2563eb'} strokeWidth="3" />
      {!swFault && !mainPlcFault && !cvyFault && !edgePlcFault && playing && <circle cx={518 + 42 * packetT} cy="148" r="4" fill="#38bdf8" />}

      {/* 6. Edge PLC */}
      <g transform="translate(560, 92)" filter={`url(#${uid}-shadow)`}>
        <rect x="0" y="0" width="134" height="112" rx="10" fill={`url(#${uid}-metal)`} stroke={edgePlcFault ? '#ef4444' : '#10b981'} strokeWidth="1.8" />
        <text x="67" y="20" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#fde047" className="font-mono">
          6. EDGE PLC
        </text>
        <circle cx="34" cy="61" r="4.5" fill={edgePlcFault ? '#ef4444' : '#10b981'} />
        <text x="46" y="64" fontSize="8" fill="#e2e8f0" className="font-mono">
          {edgePlcFault ? 'FAULT' : 'RUN OK'}
        </text>
      </g>
    </svg>
  );
}

export function RunbookCaseAnimation({
  guideId,
  iconType,
  isTh,
  diagramNodes = [],
  failedIdx = null,
  failedNode = null,
  onSyncFailedIdx,
}: {
  guideId: string;
  iconType: string;
  isTh: boolean;
  diagramNodes?: FlowNode[];
  failedIdx?: number | null;
  failedNode?: FlowNode | null;
  onSyncFailedIdx?: (idx: number | null) => void;
}) {
  const eqKey = getNormalizedEquipmentKey(guideId, iconType);
  const titleCfg = CASE_TITLES[eqKey] || CASE_TITLES.PLC_MAIN;
  const [playing, setPlaying] = useState(true);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');

  const faultStage = useMemo(
    () => resolveFaultStage(failedNode, failedIdx, diagramNodes.length),
    [failedNode, failedIdx, diagramNodes.length],
  );

  return (
    <div className="rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-4 space-y-3 break-inside-avoid">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
          <span className="h-7 w-7 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Film className="h-4 w-4" />
          </span>
          <span>
            {isTh
              ? `รูปประกอบการแก้ไขเคส: ${titleCfg.titleTh}`
              : `Animated Case Illustration: ${titleCfg.titleEn}`}
          </span>
          {failedNode && failedIdx !== null && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/10 border border-red-500/25 text-red-600 dark:text-red-400 text-[10px] font-mono font-semibold">
              {isTh
                ? `ด่าน ${failedIdx + 1}: ${failedNode.label}`
                : `Stage ${failedIdx + 1}: ${failedNode.label}`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 print:hidden">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                viewMode === '3d'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Box className="h-3 w-3" />
              <span>3D</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                viewMode === '2d'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>2D</span>
            </button>
          </div>
          {failedIdx !== null && onSyncFailedIdx && (
            <button
              type="button"
              onClick={() => onSyncFailedIdx(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-blue-400 transition cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{isTh ? 'กลับสู่ปกติ' : 'Reset'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-400 transition cursor-pointer"
          >
            {playing ? <Pause className="h-3 w-3 text-blue-600" /> : <Play className="h-3 w-3 text-emerald-600" />}
            <span>{playing ? (isTh ? 'หยุดภาพ' : 'Pause') : isTh ? 'เล่นภาพ' : 'Play'}</span>
          </button>
        </div>
      </div>

      {/* 1-to-1 Buttons Matching the Exact Stages of This Guide */}
      <div className="flex flex-wrap gap-1.5 print:hidden">
        <button
          type="button"
          onClick={() => onSyncFailedIdx?.(null)}
          className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
            failedIdx === null
              ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
              : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {isTh ? '0. ปกติ (ทุกจุดผ่าน)' : '0. Normal (All OK)'}
        </button>
        {diagramNodes.map((node, idx) => {
          const active = failedIdx === idx;
          return (
            <button
              key={`${node.label}-${idx}`}
              type="button"
              onClick={() => onSyncFailedIdx?.(active ? null : idx)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                active
                  ? 'bg-red-600 border-red-600 text-white shadow-xs'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {`${idx + 1}. ${node.label} ${isTh ? 'ไม่เจอ' : 'Fail'}`}
            </button>
          );
        })}
      </div>

      {/* 3D Interactive or 2D Hardware Simulation */}
      {viewMode === '3d' ? (
        <Runbook3DScene eqKey={eqKey} faultStage={faultStage} playing={playing} isTh={isTh} />
      ) : (
        <RealisticEquipmentSvg eqKey={eqKey} faultStage={faultStage} playing={playing} />
      )}
    </div>
  );
}
