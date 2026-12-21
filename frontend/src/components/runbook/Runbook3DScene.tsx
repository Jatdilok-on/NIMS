'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Box, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

export type FaultStage3D = 'NONE' | 'WMS' | 'WCS' | 'UPSTREAM' | 'AP' | 'CLIENT' | 'ENDPOINT';

const STAGE_ORDER: FaultStage3D[] = ['WMS', 'WCS', 'UPSTREAM', 'AP', 'CLIENT', 'ENDPOINT'];

function isStageFaulty(stage: FaultStage3D, curFault: FaultStage3D): boolean {
  return curFault !== 'NONE' && stage === curFault;
}

function isStageDownstream(stage: FaultStage3D, curFault: FaultStage3D): boolean {
  if (curFault === 'NONE') return false;
  const fIdx = STAGE_ORDER.indexOf(curFault);
  const sIdx = STAGE_ORDER.indexOf(stage);
  return fIdx >= 0 && sIdx > fIdx;
}

interface LabelDef {
  id: FaultStage3D;
  text: string;
  anchor: THREE.Object3D;
  offset: THREE.Vector3;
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
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const labelElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const [webglError, setWebglError] = useState<string | null>(null);

  const stateRef = useRef({ eqKey, faultStage, playing, isTh });
  useEffect(() => {
    stateRef.current = { eqKey, faultStage, playing, isTh };
  }, [eqKey, faultStage, playing, isTh]);

  const isWiredOnly = eqKey === 'PLC_MAIN';
  const hasRoamingAps = eqKey === 'AMR' || eqKey === 'RGV' || eqKey === 'SHU';

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 460;

    // Rich high-contrast warehouse scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1524');
    scene.fog = new THREE.FogExp2('#0c1524', 0.009);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 150);
    camera.position.set(0.8, 6.8, 16.5);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, failIfMajorPerformanceCaveat: false });
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL is unavailable in this browser');
      return;
    }
    setWebglError(null);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.setSize(width, height, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.45;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(0.4, 1.65, 0);
    controls.minDistance = 7;
    controls.maxDistance = 30;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minPolarAngle = 0.15;
    controls.update();
    controlsRef.current = controls;

    // Balanced lighting for crisp contrast & rich saturated colors
    const ambient = new THREE.AmbientLight('#cbd5e1', 0.45);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight('#bae6fd', '#0f172a', 0.78);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.9);
    keyLight.position.set(8, 16, 11);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 45;
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.75);
    rimLight.position.set(-10, 7, -9);
    scene.add(rimLight);

    // Rich dark-slate epoxy floor so colors & LEDs pop
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 40),
      new THREE.MeshStandardMaterial({
        color: '#0f1b2e',
        roughness: 0.52,
        metalness: 0.18,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(48, 48, '#1e4068', '#152742');
    grid.position.y = 0.005;
    scene.add(grid);

    const aisleYellow = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#d97706',
      emissiveIntensity: 0.25,
      roughness: 0.45,
    });
    const frontStrip = new THREE.Mesh(new THREE.BoxGeometry(22, 0.015, 0.07), aisleYellow);
    frontStrip.position.set(0, 0.01, 2.75);
    scene.add(frontStrip);
    const backStrip = new THREE.Mesh(new THREE.BoxGeometry(22, 0.015, 0.07), aisleYellow);
    backStrip.position.set(0, 0.01, -2.75);
    scene.add(backStrip);

    // Vivid, crisp PBR Materials (no washed-out whites)
    const cabinetMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.42, roughness: 0.4 });
    const panelMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.35, roughness: 0.42 });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.6, roughness: 0.32 });
    const whiteMatte = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.1, roughness: 0.45 });
    const rackBlue = new THREE.MeshStandardMaterial({ color: '#1d4ed8', metalness: 0.32, roughness: 0.4 });
    const safetyYellow = new THREE.MeshStandardMaterial({ color: '#eab308', metalness: 0.25, roughness: 0.36 });
    const safetyOrange = new THREE.MeshStandardMaterial({ color: '#ea580c', metalness: 0.2, roughness: 0.4 });
    const crateOrange = new THREE.MeshStandardMaterial({ color: '#ea580c', metalness: 0.1, roughness: 0.52 });
    const crateAmber = new THREE.MeshStandardMaterial({ color: '#d97706', metalness: 0.1, roughness: 0.52 });
    const palletWood = new THREE.MeshStandardMaterial({ color: '#92400e', metalness: 0.04, roughness: 0.82 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0f172a',
      metalness: 0.1,
      roughness: 0.12,
      transparent: true,
      opacity: 0.55,
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.05, roughness: 0.88 });

    const makeLedMat = (hex: string, intensity = 1.8) =>
      new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.2 });

    const greenLed = makeLedMat('#10b981', 1.9);
    const skyLed = makeLedMat('#0ea5e9', 1.9);
    const amberLed = makeLedMat('#f59e0b', 1.8);
    const redLed = makeLedMat('#f43f5e', 2.4);
    const warmCeilingLed = makeLedMat('#fef08a', 2.0);

    // === INDUSTRIAL WAREHOUSE ENVIRONMENT ===
    const whGroup = new THREE.Group();
    scene.add(whGroup);

    // Back Warehouse Wall (Corrugated Steel Cladding + Safety Stripe)
    const wallMat = new THREE.MeshStandardMaterial({ color: '#1b283b', metalness: 0.3, roughness: 0.6 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(30, 8.2, 0.25), wallMat);
    backWall.position.set(0, 4.1, -6.2);
    backWall.receiveShadow = true;
    whGroup.add(backWall);

    // Corrugated wall ribs
    for (let wx = -14; wx <= 14; wx += 1.4) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.14, 8.0, 0.08), panelMat);
      rib.position.set(wx, 4.0, -6.04);
      whGroup.add(rib);
    }
    const wallStripe = new THREE.Mesh(new THREE.BoxGeometry(30, 0.22, 0.06), safetyYellow);
    wallStripe.position.set(0, 1.15, -6.05);
    whGroup.add(wallStripe);

    // Roll-up Warehouse Loading Dock Door on far right
    const dockFrame = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.4, 0.14), cabinetMat);
    dockFrame.position.set(11.2, 2.2, -6.02);
    whGroup.add(dockFrame);
    for (let sy = 0.5; sy <= 3.9; sy += 0.42) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.32, 0.06), steelMat);
      slat.position.set(11.2, sy, -5.96);
      whGroup.add(slat);
    }

    // Steel H-Beam Structural Columns + Overhead Roof Trusses + High-Bay LEDs
    for (const cx of [-11.5, -5.8, 0, 5.8, 11.5]) {
      const colBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 7.8, 0.32), panelMat);
      colBack.position.set(cx, 3.9, -5.7);
      colBack.castShadow = true;
      whGroup.add(colBack);

      const colBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.35, 0.46), safetyYellow);
      colBase.position.set(cx, 0.175, -5.7);
      whGroup.add(colBase);

      // Overhead steel truss beam (open above camera so OrbitControls never clips)
      const truss = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 11.2), panelMat);
      truss.position.set(cx, 7.65, -0.3);
      whGroup.add(truss);
    }

    // High-Bay Ceiling LED Fixtures
    for (const lx of [-8.5, -2.8, 2.9, 8.6]) {
      for (const lz of [-3.2, 1.2]) {
        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.14, 0.42), cabinetMat);
        housing.position.set(lx, 7.45, lz);
        whGroup.add(housing);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.05, 0.32), warmCeilingLed);
        lamp.position.set(lx, 7.36, lz);
        whGroup.add(lamp);
      }
    }

    // IT / Server Control Room Raised Pad & Glass Partition (around WMS/WCS/Switch)
    const ctrlPad = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.08, 3.6),
      new THREE.MeshStandardMaterial({ color: '#16243a', metalness: 0.25, roughness: 0.45 }),
    );
    ctrlPad.position.set(-6.1, 0.04, 0.1);
    ctrlPad.receiveShadow = true;
    whGroup.add(ctrlPad);

    const glassWall = new THREE.Mesh(new THREE.BoxGeometry(7.0, 2.8, 0.06), glassMat);
    glassWall.position.set(-6.1, 1.44, -1.62);
    whGroup.add(glassWall);
    for (const gx of [-9.55, -6.1, -2.65]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.9, 0.12), steelMat);
      mullion.position.set(gx, 1.45, -1.62);
      whGroup.add(mullion);
    }

    // Helper: Server Rack (WMS / WCS)
    const buildServerRack = (accentMat: THREE.Material) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.4, 1.05), cabinetMat);
      body.position.y = 1.2;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(1.22, 2.42, 0.06), panelMat);
      trim.position.set(0, 1.2, 0.5);
      g.add(trim);

      const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.12, 0.05), glassMat);
      door.position.set(0, 1.2, 0.54);
      g.add(door);

      for (let i = 0; i < 6; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.04), panelMat);
        blade.position.set(0, 0.44 + i * 0.28, 0.52);
        g.add(blade);
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.03), i === 4 ? accentMat : greenLed);
        led.position.set(-0.28, 0.44 + i * 0.28, 0.55);
        g.add(led);
      }

      const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.08, 0.96), accentMat);
      topBar.position.set(0, 2.44, 0);
      g.add(topBar);
      return g;
    };

    // 1. WMS Server
    const wmsGroup = buildServerRack(skyLed);
    wmsGroup.position.set(-8.4, 0, 0.2);
    scene.add(wmsGroup);

    // 2. WCS Server
    const wcsGroup = buildServerRack(amberLed);
    wcsGroup.position.set(-6.2, 0, 0.2);
    scene.add(wcsGroup);

    // 3. Core Switch / Main PLC Cabinet
    const plcMainGroup = new THREE.Group();
    plcMainGroup.position.set(-3.8, 0, 0.15);
    const cabBody = new THREE.Mesh(new THREE.BoxGeometry(1.65, 2.85, 1.15), cabinetMat);
    cabBody.position.y = 1.425;
    cabBody.castShadow = true;
    cabBody.receiveShadow = true;
    plcMainGroup.add(cabBody);

    const cabFace = new THREE.Mesh(new THREE.BoxGeometry(1.48, 2.6, 0.04), panelMat);
    cabFace.position.set(0, 1.42, 0.57);
    plcMainGroup.add(cabFace);

    const hmiScreen = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.52, 0.05), skyLed);
    hmiScreen.position.set(0, 2.12, 0.6);
    plcMainGroup.add(hmiScreen);

    const switchUnit = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.28, 0.08), steelMat);
    switchUnit.position.set(0, 1.45, 0.59);
    plcMainGroup.add(switchUnit);
    for (let p = 0; p < 6; p++) {
      const portLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.03), greenLed);
      portLed.position.set(-0.45 + p * 0.18, 1.47, 0.64);
      plcMainGroup.add(portLed);
    }

    const eStop = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 14), redLed);
    eStop.rotation.x = Math.PI / 2;
    eStop.position.set(0.42, 1.0, 0.61);
    plcMainGroup.add(eStop);

    const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.1, 16), steelMat);
    beaconBase.position.set(0.55, 2.9, 0.25);
    plcMainGroup.add(beaconBase);
    const mainBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.24, 16), greenLed);
    mainBeacon.position.set(0.55, 3.07, 0.25);
    plcMainGroup.add(mainBeacon);
    scene.add(plcMainGroup);

    const buildApUnit = () => {
      const u = new THREE.Group();
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.52, 0.22), whiteMatte);
      chassis.castShadow = true;
      u.add(chassis);
      const ledMat = makeLedMat('#0ea5e9', 1.5);
      const faceLed = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.03), ledMat);
      faceLed.position.set(0, 0.04, 0.115);
      u.add(faceLed);
      const antL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.52, 10), cabinetMat);
      antL.position.set(-0.24, 0.48, 0);
      u.add(antL);
      const antR = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.52, 10), cabinetMat);
      antR.position.set(0.24, 0.48, 0);
      u.add(antR);
      return { group: u, ledMat };
    };

    const buildPoleAp = (x: number, z: number, poleH = 3.6) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const poleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.12, 16), panelMat);
      poleBase.position.y = 0.06;
      poleBase.castShadow = true;
      g.add(poleBase);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, poleH, 14), steelMat);
      pole.position.y = poleH / 2 + 0.05;
      pole.castShadow = true;
      g.add(pole);
      const ap = buildApUnit();
      ap.group.position.set(0, poleH + 0.05, 0.06);
      g.add(ap.group);
      return { group: g, ledMat: ap.ledMat, worldPos: new THREE.Vector3(x, poleH + 0.05, z + 0.06) };
    };

    // Infrastructure APs (1 AP for SRM/AP_CLIENT, 3 Roaming APs for AMR/RGV/SHU, 0 APs for PLC_MAIN)
    const roamingAps: Array<{ group: THREE.Group; ledMat: THREE.MeshStandardMaterial; worldPos: THREE.Vector3 }> = [];
    const primaryApAnchor = new THREE.Group();
    scene.add(primaryApAnchor);

    if (!isWiredOnly) {
      if (hasRoamingAps) {
        const apPositions = [
          { x: -1.3, z: -1.85 },
          { x: 3.1, z: -2.25 },
          { x: 7.4, z: -2.25 },
        ];
        apPositions.forEach((p, idx) => {
          const apObj = buildPoleAp(p.x, p.z, 3.6);
          scene.add(apObj.group);
          roamingAps.push(apObj);
          if (idx === 0) {
            primaryApAnchor.position.set(p.x, 0, p.z);
          }
        });
      } else {
        const apObj = buildPoleAp(-1.4, -0.35, 3.6);
        scene.add(apObj.group);
        roamingAps.push(apObj);
        primaryApAnchor.position.set(-1.4, 0, -0.35);
      }
    }

    // 5 & 6. Dynamic Equipment Group
    const dynamicRoot = new THREE.Group();
    scene.add(dynamicRoot);

    const stage5Anchor = new THREE.Group();
    const edgePlcAnchor = new THREE.Group();
    let mobileGroup: THREE.Group | null = null;
    let mobileBaseX = 4.6;
    let mobileRange = 1.15;

    const buildRackBay = (x: number, z: number, bays = 3, shuttleLaneLevel = false) => {
      const rGroup = new THREE.Group();
      rGroup.position.set(x, 0, z);
      const bayW = 2.3;
      for (let i = 0; i <= bays; i++) {
        const px = -((bays * bayW) / 2) + i * bayW;
        for (const pz of [-0.75, 0.75]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.4, 0.14), rackBlue);
          post.position.set(px, 2.2, pz);
          post.castShadow = true;
          rGroup.add(post);
        }
      }
      for (const ly of [1.25, 2.8, 4.1]) {
        const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(bays * bayW + 0.1, 0.11, 0.08), safetyOrange);
        frontBeam.position.set(0, ly, 0.75);
        rGroup.add(frontBeam);
        const backBeam = new THREE.Mesh(new THREE.BoxGeometry(bays * bayW + 0.1, 0.11, 0.08), safetyOrange);
        backBeam.position.set(0, ly, -0.75);
        rGroup.add(backBeam);

        if (shuttleLaneLevel && ly < 1.5) {
          // Inner shuttle guide rails along the entire open middle lane (NO boxes on this level so Shuttle never collides!)
          for (const sz of [-0.46, 0.46]) {
            const sRail = new THREE.Mesh(new THREE.BoxGeometry(bays * bayW, 0.08, 0.08), steelMat);
            sRail.position.set(0, ly + 0.06, sz);
            rGroup.add(sRail);
          }
          continue;
        }

        if (ly < 3.5) {
          for (let b = 0; b < bays; b++) {
            const bx = -((bays * bayW) / 2) + bayW * 0.5 + b * bayW;
            const pallet = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 1.2), palletWood);
            pallet.position.set(bx, ly + 0.12, 0);
            pallet.castShadow = true;
            rGroup.add(pallet);
            const crate = new THREE.Mesh(
              new THREE.BoxGeometry(1.2, 0.76, 0.98),
              (b + Math.round(ly)) % 2 === 0 ? crateOrange : crateAmber,
            );
            crate.position.set(bx, ly + 0.56, 0);
            crate.castShadow = true;
            rGroup.add(crate);
          }
        }
      }
      return rGroup;
    };

    const buildEdgePlcBox = () => {
      const box = new THREE.Group();
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.15, 0.62), cabinetMat);
      cab.position.y = 0.575;
      cab.castShadow = true;
      box.add(cab);
      const scr = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.04), skyLed);
      scr.position.set(0, 0.78, 0.32);
      box.add(scr);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.04), greenLed);
      lamp.position.set(0, 0.4, 0.32);
      box.add(lamp);
      return box;
    };

    const buildPalletCargo = () => {
      const g = new THREE.Group();
      const pal = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.12, 1.08), palletWood);
      pal.position.y = 0.06;
      pal.castShadow = true;
      g.add(pal);
      const box1 = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.62, 0.9), crateOrange);
      box1.position.y = 0.43;
      box1.castShadow = true;
      g.add(box1);
      const box2 = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.4, 0.7), crateAmber);
      box2.position.y = 0.94;
      box2.castShadow = true;
      g.add(box2);
      return g;
    };

    const buildSafetyFence = (x1: number, x2: number, z: number) => {
      const fg = new THREE.Group();
      const len = Math.abs(x2 - x1);
      const midX = (x1 + x2) / 2;
      for (const px of [x1, midX, x2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.08), safetyYellow);
        post.position.set(px, 0.475, z);
        post.castShadow = true;
        fg.add(post);
      }
      for (const ry of [0.42, 0.85]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.05), safetyYellow);
        rail.position.set(midX, ry, z);
        fg.add(rail);
      }
      return fg;
    };

    if (eqKey === 'SRM') {
      // ASRS High-Bay Warehouse: Twin Racks + Crane Rail + Safety Fence
      dynamicRoot.add(buildRackBay(4.6, -1.75, 3));
      dynamicRoot.add(buildRackBay(4.6, -3.75, 3));
      dynamicRoot.add(buildSafetyFence(0.8, 8.4, 1.55));
      const rail = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.12, 0.38), steelMat);
      rail.position.set(4.6, 0.06, 0.45);
      rail.receiveShadow = true;
      dynamicRoot.add(rail);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.14, 0.25), steelMat);
      topRail.position.set(4.6, 4.95, 0.45);
      dynamicRoot.add(topRail);

      const crane = new THREE.Group();
      crane.position.set(4.6, 0.12, 0.45);
      const bogie = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.36, 0.95), cabinetMat);
      bogie.position.y = 0.18;
      bogie.castShadow = true;
      crane.add(bogie);
      for (const mx of [-0.26, 0.26]) {
        const mast = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.55, 0.36), safetyYellow);
        mast.position.set(mx, 2.52, 0);
        mast.castShadow = true;
        crane.add(mast);
      }
      const topCross = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.5), safetyYellow);
      topCross.position.set(0, 4.78, 0);
      crane.add(topCross);

      const carriage = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.28, 0.9), steelMat);
      carriage.position.set(0, 2.15, -0.22);
      crane.add(carriage);
      const cargo = buildPalletCargo();
      cargo.position.set(0, 2.28, -0.35);
      cargo.scale.setScalar(0.75);
      crane.add(cargo);

      const eAp = buildApUnit();
      eAp.group.position.set(0, 5.2, 0.12);
      crane.add(eAp.group);
      stage5Anchor.position.set(0, 5.2, 0.12);
      crane.add(stage5Anchor);

      const ePlc = buildEdgePlcBox();
      ePlc.position.set(-1.15, 0.2, 0.45);
      ePlc.scale.setScalar(0.8);
      crane.add(ePlc);
      edgePlcAnchor.position.set(-1.15, 0.85, 0.45);
      crane.add(edgePlcAnchor);

      dynamicRoot.add(crane);
      mobileGroup = crane;
      mobileBaseX = 4.6;
      mobileRange = 1.6;
    } else if (eqKey === 'AMR') {
      // AMR / AGV Warehouse Zone: Racks + Barcode Floor + Charging Station + Pallet Staging
      dynamicRoot.add(buildRackBay(5.1, -1.45, 3));

      // AGV Charging Station at x = 0.0, z = 0.95
      const charger = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.15, 0.65), cabinetMat);
      charger.position.set(-0.1, 0.575, 0.95);
      charger.castShadow = true;
      dynamicRoot.add(charger);
      const chargerPad = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.25, 0.45), greenLed);
      chargerPad.position.set(0.22, 0.28, 0.95);
      dynamicRoot.add(chargerPad);

      // Staging Pallets on right side (x = 9.4)
      const stg1 = buildPalletCargo();
      stg1.position.set(9.4, 0, 0.95);
      stg1.scale.setScalar(0.95);
      dynamicRoot.add(stg1);
      const stg2 = buildPalletCargo();
      stg2.position.set(9.4, 0, -0.65);
      stg2.scale.setScalar(0.95);
      dynamicRoot.add(stg2);

      // Row of Floor Barcode / QR Tiles along AGV path (x = 0.8 .. 8.2)
      for (let bx = 0.8; bx <= 8.2; bx += 0.92) {
        const tile = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.015, 0.46), whiteMatte);
        tile.position.set(bx, 0.01, 0.95);
        dynamicRoot.add(tile);
        // Dark barcode stripes on each tile
        for (const barOffset of [-0.12, 0, 0.12]) {
          const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.018, 0.34), rubberMat);
          stripe.position.set(bx + barOffset, 0.012, 0.95);
          dynamicRoot.add(stripe);
        }
      }

      const agv = new THREE.Group();
      agv.position.set(4.5, 0, 0.95);

      const skirt = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 1.45), cabinetMat);
      skirt.position.y = 0.2;
      skirt.castShadow = true;
      agv.add(skirt);

      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.06, 1.48), skyLed);
      ledStrip.position.y = 0.22;
      agv.add(ledStrip);

      // Under-chassis barcode scanner beam glow
      const scannerGlow = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.02, 0.35), greenLed);
      scannerGlow.position.set(0, 0.05, 0);
      agv.add(scannerGlow);

      const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.24, 1.36), whiteMatte);
      body.position.y = 0.43;
      body.castShadow = true;
      agv.add(body);

      const bumperF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 1.4), safetyYellow);
      bumperF.position.set(1.0, 0.34, 0);
      agv.add(bumperF);
      const bumperB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 1.4), safetyYellow);
      bumperB.position.set(-1.0, 0.34, 0);
      agv.add(bumperB);

      for (const lx of [-0.92, 0.92]) {
        const lidar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.14, 16), skyLed);
        lidar.position.set(lx, 0.6, 0.46);
        agv.add(lidar);
      }

      for (const wx of [-0.66, 0.66]) {
        for (const wz of [-0.64, 0.64]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 16), rubberMat);
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(wx, 0.16, wz);
          agv.add(wheel);
        }
      }

      const liftDeck = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 1.15), steelMat);
      liftDeck.position.y = 0.6;
      agv.add(liftDeck);
      const cargo = buildPalletCargo();
      cargo.position.set(0, 0.65, 0);
      cargo.scale.setScalar(0.9);
      agv.add(cargo);

      const apBracket = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.85, 10), steelMat);
      apBracket.position.set(-0.78, 1.0, -0.45);
      agv.add(apBracket);
      const eAp = buildApUnit();
      eAp.group.position.set(-0.78, 1.55, -0.45);
      eAp.group.scale.setScalar(0.78);
      agv.add(eAp.group);
      stage5Anchor.position.set(-0.78, 1.55, -0.45);
      agv.add(stage5Anchor);

      const ePlc = buildEdgePlcBox();
      ePlc.position.set(0.25, 0.28, 0.72);
      ePlc.scale.setScalar(0.48);
      agv.add(ePlc);
      edgePlcAnchor.position.set(0.25, 0.68, 0.75);
      agv.add(edgePlcAnchor);

      dynamicRoot.add(agv);
      mobileGroup = agv;
      mobileBaseX = 4.5;
      mobileRange = 2.6;
    } else if (eqKey === 'SHU') {
      // Pallet Shuttle Warehouse Zone: Deep-Lane Rack + Staging Pallets + Safety Bollards
      dynamicRoot.add(buildRackBay(4.6, 0.1, 3, true));
      const stg = buildPalletCargo();
      stg.position.set(9.3, 0, 0.1);
      stg.scale.setScalar(0.95);
      dynamicRoot.add(stg);
      dynamicRoot.add(buildSafetyFence(1.2, 8.0, 1.85));

      const shuttle = new THREE.Group();
      shuttle.position.set(4.6, 1.32, 0.1);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.2, 1.1), safetyYellow);
      frame.position.y = 0.12;
      frame.castShadow = true;
      shuttle.add(frame);

      const topPlate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.98), steelMat);
      topPlate.position.y = 0.25;
      shuttle.add(topPlate);

      for (const rx of [-0.62, 0.62]) {
        for (const rz of [-0.46, 0.46]) {
          const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 12), rubberMat);
          roller.rotation.x = Math.PI / 2;
          roller.position.set(rx, 0.06, rz);
          shuttle.add(roller);
        }
      }

      const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.28), skyLed);
      sensor.position.set(0.84, 0.14, 0);
      shuttle.add(sensor);

      // Single pallet carried cleanly by shuttle in open lane
      const cargo = buildPalletCargo();
      cargo.position.set(0, 0.28, 0);
      cargo.scale.setScalar(0.85);
      shuttle.add(cargo);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.85, 10), steelMat);
      mast.position.set(-0.68, 0.6, 0.56);
      shuttle.add(mast);
      const eAp = buildApUnit();
      eAp.group.position.set(-0.68, 1.1, 0.56);
      eAp.group.scale.setScalar(0.7);
      shuttle.add(eAp.group);
      stage5Anchor.position.set(-0.68, 1.1, 0.56);
      shuttle.add(stage5Anchor);

      const ePlc = buildEdgePlcBox();
      ePlc.position.set(0.45, 0.05, 0.6);
      ePlc.scale.setScalar(0.45);
      shuttle.add(ePlc);
      edgePlcAnchor.position.set(0.45, 0.45, 0.63);
      shuttle.add(edgePlcAnchor);

      dynamicRoot.add(shuttle);
      mobileGroup = shuttle;
      mobileBaseX = 4.6;
      mobileRange = 2.4;
    } else if (eqKey === 'RGV') {
      // Dual-Rail RGV Transfer Bay connecting Left & Right Conveyor Docks + Safety Fence
      for (const dx of [-0.35, 9.55]) {
        const dock = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.65, 1.35), panelMat);
        dock.position.set(dx, 0.325, 0.25);
        dock.castShadow = true;
        dynamicRoot.add(dock);
        const dockCargo = buildPalletCargo();
        dockCargo.position.set(dx, 0.65, 0.25);
        dockCargo.scale.setScalar(0.8);
        dynamicRoot.add(dockCargo);
      }
      dynamicRoot.add(buildSafetyFence(0.6, 8.6, 1.65));

      const railGroup = new THREE.Group();
      railGroup.position.set(4.6, 0, 0.25);
      for (let s = -4; s <= 4; s++) {
        const sleeper = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 1.9), panelMat);
        sleeper.position.set(s * 1.0, 0.04, 0);
        sleeper.receiveShadow = true;
        railGroup.add(sleeper);
      }
      for (const rz of [-0.62, 0.62]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.12, 0.12), steelMat);
        rail.position.set(0, 0.13, rz);
        rail.castShadow = true;
        railGroup.add(rail);
      }
      dynamicRoot.add(railGroup);

      const rgv = new THREE.Group();
      rgv.position.set(4.6, 0.2, 0.25);

      for (const wx of [-0.72, 0.72]) {
        for (const wz of [-0.62, 0.62]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 16), steelMat);
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(wx, 0.14, wz);
          rgv.add(wheel);
        }
      }

      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.28, 1.55), safetyYellow);
      deck.position.y = 0.36;
      deck.castShadow = true;
      rgv.add(deck);

      const rollerFrame = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.14, 1.32), cabinetMat);
      rollerFrame.position.y = 0.56;
      rgv.add(rollerFrame);

      for (let r = -3; r <= 3; r++) {
        const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.18, 10), steelMat);
        roller.rotation.x = Math.PI / 2;
        roller.position.set(r * 0.24, 0.64, 0);
        rgv.add(roller);
      }

      const cargo = buildPalletCargo();
      cargo.position.set(0, 0.68, 0);
      cargo.scale.setScalar(0.95);
      rgv.add(cargo);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.65, 12), steelMat);
      mast.position.set(-0.85, 1.25, 0.62);
      rgv.add(mast);
      const eAp = buildApUnit();
      eAp.group.position.set(-0.85, 2.15, 0.62);
      eAp.group.scale.setScalar(0.78);
      rgv.add(eAp.group);
      stage5Anchor.position.set(-0.85, 2.15, 0.62);
      rgv.add(stage5Anchor);

      const ePlc = buildEdgePlcBox();
      ePlc.position.set(0.62, 0.48, 0.62);
      ePlc.scale.setScalar(0.65);
      rgv.add(ePlc);
      edgePlcAnchor.position.set(0.62, 0.95, 0.65);
      rgv.add(edgePlcAnchor);

      dynamicRoot.add(rgv);
      mobileGroup = rgv;
      mobileBaseX = 4.6;
      mobileRange = 2.6;
    } else if (isWiredOnly) {
      // PLC_MAIN: Warehouse Conveyor Line + Safety Fence + Staging Pallets (Direct UTP)
      dynamicRoot.add(buildRackBay(4.5, -2.55, 3));
      dynamicRoot.add(buildSafetyFence(1.4, 7.6, 1.85));
      const convBase = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.24, 1.35), panelMat);
      convBase.position.set(4.5, 0.68, -0.5);
      convBase.castShadow = true;
      dynamicRoot.add(convBase);
      for (const lx of [1.8, 4.5, 7.2]) {
        for (const lz of [-1.05, 0.05]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.12), steelMat);
          leg.position.set(lx, 0.31, lz);
          dynamicRoot.add(leg);
        }
      }
      for (let r = -10; r <= 10; r++) {
        const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.2, 10), steelMat);
        roller.rotation.x = Math.PI / 2;
        roller.position.set(4.5 + r * 0.28, 0.83, -0.5);
        dynamicRoot.add(roller);
      }

      const cargo = buildPalletCargo();
      cargo.position.set(3.4, 0.88, -0.5);
      cargo.scale.setScalar(0.85);
      dynamicRoot.add(cargo);

      // Field Junction / CVY Control Cabinet (Stage 5)
      const fieldCab = buildEdgePlcBox();
      fieldCab.position.set(2.2, 0, 0.65);
      fieldCab.scale.setScalar(1.15);
      dynamicRoot.add(fieldCab);
      stage5Anchor.position.set(2.2, 0.9, 0.65);
      dynamicRoot.add(stage5Anchor);

      // Endpoint Edge PLC (Stage 6)
      const ePlc = buildEdgePlcBox();
      ePlc.position.set(5.8, 0, 0.65);
      dynamicRoot.add(ePlc);
      edgePlcAnchor.position.set(5.8, 0.8, 0.65);
      dynamicRoot.add(edgePlcAnchor);
    } else {
      // ACCESS_POINT / AP_CLIENT
      const conv = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.78, 1.3), panelMat);
      conv.position.set(4.6, 0.39, -0.5);
      conv.castShadow = true;
      dynamicRoot.add(conv);

      const cargo = buildPalletCargo();
      cargo.position.set(3.2, 0.78, -0.5);
      cargo.scale.setScalar(0.85);
      dynamicRoot.add(cargo);

      const edgePole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.3, 14), steelMat);
      edgePole.position.set(3.9, 1.65, 0.6);
      edgePole.castShadow = true;
      dynamicRoot.add(edgePole);
      const eAp = buildApUnit();
      eAp.group.position.set(3.9, 3.35, 0.6);
      dynamicRoot.add(eAp.group);
      stage5Anchor.position.set(3.9, 3.35, 0.6);
      dynamicRoot.add(stage5Anchor);

      const ePlc = buildEdgePlcBox();
      ePlc.position.set(5.8, 0, 0.72);
      dynamicRoot.add(ePlc);
      edgePlcAnchor.position.set(5.8, 0.8, 0.72);
      dynamicRoot.add(edgePlcAnchor);
    }

    // 3D Curved Cables
    const makeCable = (p1: THREE.Vector3, p2: THREE.Vector3, colorHex: string, droop = -0.15) => {
      const mid = new THREE.Vector3((p1.x + p2.x) / 2, Math.min(p1.y, p2.y) + droop, (p1.z + p2.z) / 2 + 0.3);
      const curve = new THREE.CatmullRomCurve3([p1, mid, p2]);
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.9,
        roughness: 0.3,
      });
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.048, 8, false), mat);
      scene.add(mesh);
      return { curve, mat, mesh };
    };

    const cable1 = makeCable(new THREE.Vector3(-7.8, 1.2, 0.2), new THREE.Vector3(-6.8, 1.2, 0.2), '#10b981');
    const cable2 = makeCable(new THREE.Vector3(-5.6, 1.2, 0.2), new THREE.Vector3(-4.65, 1.4, 0.15), '#10b981');

    // Cable 3: Switch/Main PLC -> AP1 (or directly to Field Cab if isWiredOnly!)
    const cable3Target = isWiredOnly
      ? new THREE.Vector3(2.2, 0.6, 0.65)
      : roamingAps[0].worldPos;
    const cable3 = makeCable(new THREE.Vector3(-3.0, 1.45, 0.15), cable3Target, '#10b981', isWiredOnly ? -0.35 : -0.15);

    // Extra backhaul UTP cables linking AP1 -> AP2 -> AP3 when Roaming is active
    const roamingBackhaulCables: Array<ReturnType<typeof makeCable>> = [];
    if (hasRoamingAps && roamingAps.length > 1) {
      for (let i = 0; i < roamingAps.length - 1; i++) {
        roamingBackhaulCables.push(makeCable(roamingAps[i].worldPos, roamingAps[i + 1].worldPos, '#0ea5e9', 0.25));
      }
    }

    const edgeCableMat = new THREE.MeshStandardMaterial({
      color: '#10b981',
      emissive: '#10b981',
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const edgeCableMesh = new THREE.Mesh(new THREE.BufferGeometry(), edgeCableMat);
    scene.add(edgeCableMesh);

    const pktGeo = new THREE.SphereGeometry(0.11, 14, 14);
    const pktMat = new THREE.MeshStandardMaterial({
      color: '#67e8f9',
      emissive: '#22d3ee',
      emissiveIntensity: 2.2,
    });
    const pkts = [new THREE.Mesh(pktGeo, pktMat), new THREE.Mesh(pktGeo, pktMat), new THREE.Mesh(pktGeo, pktMat)];
    pkts.forEach((p) => scene.add(p));
    const edgePkt = new THREE.Mesh(pktGeo, pktMat);
    scene.add(edgePkt);

    // Animated 3D Wi-Fi Wave Rings (hidden in PLC_MAIN wired-only mode)
    const wifiRings: THREE.Mesh[] = [];
    const wifiMats: THREE.MeshStandardMaterial[] = [];
    if (!isWiredOnly) {
      for (let i = 0; i < 4; i++) {
        const m = new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0ea5e9',
          emissiveIntensity: 2.2,
          transparent: true,
          opacity: 0.85,
        });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.036, 10, 28, Math.PI * 0.7), m);
        ring.rotation.z = -Math.PI * 0.35;
        scene.add(ring);
        wifiRings.push(ring);
        wifiMats.push(m);
      }
    }

    const faultHaloMat = new THREE.MeshStandardMaterial({
      color: '#f43f5e',
      emissive: '#f43f5e',
      emissiveIntensity: 2.8,
      transparent: true,
      opacity: 0.9,
    });
    const faultHalo = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.06, 12, 32), faultHaloMat);
    faultHalo.rotation.x = Math.PI / 2;
    faultHalo.visible = false;
    scene.add(faultHalo);

    const labelDefs: LabelDef[] = isWiredOnly
      ? [
          { id: 'WMS', text: '1. WMS', anchor: wmsGroup, offset: new THREE.Vector3(0, 2.75, 0) },
          { id: 'WCS', text: '2. WCS', anchor: wcsGroup, offset: new THREE.Vector3(0, 2.75, 0) },
          { id: 'UPSTREAM', text: '3. Core Switch / Main PLC', anchor: plcMainGroup, offset: new THREE.Vector3(0, 3.4, 0) },
          { id: 'CLIENT', text: '5. Field Cabinet (UTP)', anchor: stage5Anchor, offset: new THREE.Vector3(0, 0.85, 0) },
          { id: 'ENDPOINT', text: '6. Edge PLC', anchor: edgePlcAnchor, offset: new THREE.Vector3(0, 0.85, 0) },
        ]
      : [
          { id: 'WMS', text: '1. WMS', anchor: wmsGroup, offset: new THREE.Vector3(0, 2.75, 0) },
          { id: 'WCS', text: '2. WCS', anchor: wcsGroup, offset: new THREE.Vector3(0, 2.75, 0) },
          { id: 'UPSTREAM', text: '3. Switch / Main PLC', anchor: plcMainGroup, offset: new THREE.Vector3(0, 3.4, 0) },
          { id: 'AP', text: hasRoamingAps ? '4. AP1–AP3 (Roaming)' : '4. AP', anchor: primaryApAnchor, offset: new THREE.Vector3(0, 4.45, 0) },
          { id: 'CLIENT', text: '5. Edge AP', anchor: stage5Anchor, offset: new THREE.Vector3(0, 0.9, 0) },
          { id: 'ENDPOINT', text: '6. Edge PLC', anchor: edgePlcAnchor, offset: new THREE.Vector3(0, 0.85, 0) },
        ];

    const tmpVec = new THREE.Vector3();
    const stage5World = new THREE.Vector3();
    const edgePlcWorld = new THREE.Vector3();

    let rafId = 0;
    let simTime = 0;
    let lastTs = performance.now();

    const animate = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - lastTs) / 1000));
      lastTs = now;
      const { faultStage: curFault, playing: isPlaying } = stateRef.current;

      if (isPlaying) simTime += dt;

      const canMove = curFault === 'NONE';
      if (mobileGroup) {
        mobileGroup.position.x = mobileBaseX + (canMove ? Math.sin(simTime * 0.65) * mobileRange : 0);
      }

      stage5Anchor.updateMatrixWorld(true);
      edgePlcAnchor.updateMatrixWorld(true);
      stage5Anchor.getWorldPosition(stage5World);
      edgePlcAnchor.getWorldPosition(edgePlcWorld);

      // Update Stage 5 -> EdgePLC cable
      const eMid = new THREE.Vector3(
        (stage5World.x + edgePlcWorld.x) / 2 - 0.12,
        Math.min(stage5World.y, edgePlcWorld.y) - 0.15,
        (stage5World.z + edgePlcWorld.z) / 2 + 0.25,
      );
      const edgeCurve = new THREE.CatmullRomCurve3([stage5World, eMid, edgePlcWorld]);
      edgeCableMesh.geometry.dispose();
      edgeCableMesh.geometry = new THREE.TubeGeometry(edgeCurve, 16, 0.04, 8, false);

      const c1Bad = isStageFaulty('WMS', curFault) || isStageDownstream('WCS', curFault);
      const c2Bad = isStageFaulty('WCS', curFault) || isStageDownstream('UPSTREAM', curFault);
      const c3Bad = isStageFaulty('UPSTREAM', curFault) || isStageDownstream('AP', curFault);
      const wifiBad = isStageFaulty('AP', curFault) || isStageDownstream('CLIENT', curFault);
      const edgeBad = isStageFaulty('CLIENT', curFault) || isStageFaulty('ENDPOINT', curFault);

      const setLineColor = (mat: THREE.MeshStandardMaterial, bad: boolean, okHex = '#10b981') => {
        const col = bad ? '#f43f5e' : okHex;
        mat.color.set(col);
        mat.emissive.set(col);
      };
      setLineColor(cable1.mat, c1Bad);
      setLineColor(cable2.mat, c2Bad);
      setLineColor(cable3.mat, isWiredOnly ? (isStageFaulty('UPSTREAM', curFault) || isStageDownstream('CLIENT', curFault)) : c3Bad);
      setLineColor(edgeCableMat, edgeBad);
      roamingBackhaulCables.forEach((rc) => setLineColor(rc.mat, c3Bad, '#0ea5e9'));

      const t = Math.max(0, Math.min(0.9999, ((simTime * 0.55) % 1 + 1) % 1));
      pkts[0].visible = !c1Bad;
      if (!c1Bad) pkts[0].position.copy(cable1.curve.getPointAt(t));
      pkts[1].visible = !c2Bad;
      if (!c2Bad) pkts[1].position.copy(cable2.curve.getPointAt(t));
      pkts[2].visible = !c3Bad;
      if (!c3Bad) pkts[2].position.copy(cable3.curve.getPointAt(t));
      edgePkt.visible = !edgeBad;
      if (!edgeBad) edgePkt.position.copy(edgeCurve.getPointAt(t));

      // Roaming: find nearest AP to mobile Edge AP and aim Wi-Fi waves from THAT AP!
      if (!isWiredOnly && roamingAps.length > 0) {
        let activeApIdx = 0;
        let minDist = Infinity;
        roamingAps.forEach((apObj, idx) => {
          const d = apObj.worldPos.distanceTo(stage5World);
          if (d < minDist) {
            minDist = d;
            activeApIdx = idx;
          }
        });

        roamingAps.forEach((apObj, idx) => {
          if (wifiBad && idx === activeApIdx) {
            apObj.ledMat.color.set('#f43f5e');
            apObj.ledMat.emissive.set('#f43f5e');
          } else if (idx === activeApIdx) {
            apObj.ledMat.color.set('#10b981');
            apObj.ledMat.emissive.set('#10b981');
          } else {
            apObj.ledMat.color.set('#38bdf8');
            apObj.ledMat.emissive.set('#0284c7');
          }
        });

        const activeApPos = roamingAps[activeApIdx].worldPos;
        primaryApAnchor.position.set(activeApPos.x, 0, activeApPos.z - 0.06);

        for (let i = 0; i < wifiRings.length; i++) {
          const prog = (simTime * 0.6 + i / wifiRings.length) % 1;
          wifiRings[i].position.lerpVectors(activeApPos, stage5World, prog);
          wifiRings[i].lookAt(stage5World);
          const s = 0.65 + prog * 1.1;
          wifiRings[i].scale.setScalar(s);
          wifiMats[i].color.set(wifiBad ? '#f43f5e' : '#38bdf8');
          wifiMats[i].emissive.set(wifiBad ? '#f43f5e' : '#0ea5e9');
          wifiMats[i].opacity = wifiBad ? (i === 0 ? 0.65 : 0) : (1 - prog) * 0.9;
        }
      }

      const mainPlcBad = curFault === 'UPSTREAM';
      mainBeacon.material = mainPlcBad ? redLed : greenLed;

      const faultDef = labelDefs.find((l) => l.id === curFault);
      if (faultDef) {
        faultDef.anchor.getWorldPosition(tmpVec);
        faultHalo.visible = true;
        faultHalo.position.set(tmpVec.x, 0.08, tmpVec.z);
        const pulse = 1 + Math.sin(simTime * 6) * 0.18;
        faultHalo.scale.setScalar(pulse);
      } else {
        faultHalo.visible = false;
      }

      controls.update();
      renderer.render(scene, camera);

      const cw = container.clientWidth || width;
      const ch = container.clientHeight || height;
      for (const def of labelDefs) {
        const el = labelElsRef.current[def.id];
        if (!el) continue;
        def.anchor.getWorldPosition(tmpVec);
        tmpVec.add(def.offset);
        tmpVec.project(camera);
        if (tmpVec.z > 1) {
          el.style.opacity = '0';
          continue;
        }
        const sx = (tmpVec.x * 0.5 + 0.5) * cw;
        const sy = (-tmpVec.y * 0.5 + 0.5) * ch;
        el.style.opacity = '1';
        el.style.transform = `translate(-50%, -100%) translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);

    const onResize = () => {
      const nw = container.clientWidth || 960;
      const nh = container.clientHeight || 460;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh, false);
    };
    window.addEventListener('resize', onResize);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      controls.dispose();
      envTex.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [eqKey, isWiredOnly, hasRoamingAps]);

  const handleZoom = (factor: number) => {
    const cam = cameraRef.current;
    const ctrls = controlsRef.current;
    if (!cam || !ctrls) return;
    const dir = new THREE.Vector3().subVectors(cam.position, ctrls.target);
    const nextLen = Math.max(7, Math.min(30, dir.length() * factor));
    dir.setLength(nextLen);
    cam.position.copy(ctrls.target).add(dir);
    ctrls.update();
  };

  const handleResetCamera = () => {
    const cam = cameraRef.current;
    const ctrls = controlsRef.current;
    if (!cam || !ctrls) return;
    cam.position.set(0.8, 6.8, 16.5);
    ctrls.target.set(0.4, 1.65, 0);
    ctrls.update();
  };

  const tagSpecs: Array<{ id: FaultStage3D; text: string }> = isWiredOnly
    ? [
        { id: 'WMS', text: '1. WMS' },
        { id: 'WCS', text: '2. WCS' },
        { id: 'UPSTREAM', text: '3. Core Switch / Main PLC' },
        { id: 'CLIENT', text: '5. Field Cabinet (UTP)' },
        { id: 'ENDPOINT', text: '6. Edge PLC' },
      ]
    : [
        { id: 'WMS', text: '1. WMS' },
        { id: 'WCS', text: '2. WCS' },
        { id: 'UPSTREAM', text: '3. Switch / Main PLC' },
        { id: 'AP', text: hasRoamingAps ? '4. AP1–AP3 (Roaming)' : '4. AP' },
        { id: 'CLIENT', text: '5. Edge AP' },
        { id: 'ENDPOINT', text: '6. Edge PLC' },
      ];

  return (
    <div className="relative rounded-xl border border-slate-700/70 bg-[#09111e] overflow-hidden select-none">
      <div
        ref={mountRef}
        className="w-full h-[400px] sm:h-[460px] cursor-grab active:cursor-grabbing touch-none"
      />

      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 p-6 text-center text-xs text-rose-300">
          <div className="font-semibold text-sm">
            {isTh ? 'เบราว์เซอร์เครื่องนี้ไม่รองรับ WebGL 3D' : 'WebGL 3D is unavailable in this browser'}
          </div>
          <div className="text-slate-400 font-mono max-w-md">{webglError}</div>
          <div className="text-slate-300">
            {isTh ? 'กดสลับเป็นโหมด "2D" มุมขวาบนได้ทันที' : 'Switch to "2D" mode at the top-right.'}
          </div>
        </div>
      )}

      {/* Projected 3D Labels */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {tagSpecs.map((t) => {
          const isFault = isStageFaulty(t.id, faultStage);
          const isDown = isStageDownstream(t.id, faultStage);
          return (
            <div
              key={t.id}
              ref={(el) => {
                labelElsRef.current[t.id] = el;
              }}
              style={{ left: 0, top: 0, opacity: 0 }}
              className={`absolute flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-lg border backdrop-blur-md whitespace-nowrap transition-colors ${
                isFault
                  ? 'bg-rose-600/90 border-rose-300/70 text-white'
                  : isDown
                    ? 'bg-slate-800/90 border-rose-500/50 text-rose-200'
                    : 'bg-slate-900/90 border-sky-400/50 text-sky-100'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isFault
                    ? 'bg-white animate-ping'
                    : isDown
                      ? 'bg-rose-400'
                      : 'bg-emerald-400 shadow-[0_0_6px_#10b981]'
                }`}
              />
              <span>{t.text}</span>
            </div>
          );
        })}
      </div>

      <div className="absolute top-2.5 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/85 border border-slate-700/70 text-[10px] font-medium text-slate-200 pointer-events-none backdrop-blur-sm">
        <Box className="w-3.5 h-3.5 text-sky-400" />
        <span>
          {isTh
            ? 'มุมมอง 3D WebGL — คลิกค้างลากเพื่อหมุน / สกรอลล์ซูม'
            : 'Interactive 3D WebGL — Drag to orbit / Scroll to zoom'}
        </span>
      </div>

      <div className="absolute top-2.5 right-2.5 flex items-center gap-1 print:hidden">
        <button
          type="button"
          onClick={() => handleZoom(0.84)}
          title={isTh ? 'ซูมเข้า' : 'Zoom in'}
          className="p-1.5 rounded-lg bg-slate-900/85 border border-slate-700/70 text-slate-200 hover:border-sky-400 cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleZoom(1.18)}
          title={isTh ? 'ซูมออก' : 'Zoom out'}
          className="p-1.5 rounded-lg bg-slate-900/85 border border-slate-700/70 text-slate-200 hover:border-sky-400 cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleResetCamera}
          title={isTh ? 'รีเซ็ตมุมกล้อง 3D' : 'Reset 3D camera'}
          className="p-1.5 rounded-lg bg-slate-900/85 border border-slate-700/70 text-slate-200 hover:border-sky-400 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
