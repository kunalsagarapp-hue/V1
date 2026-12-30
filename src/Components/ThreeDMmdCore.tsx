import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface ThreeDMmdCoreProps {
  activeModuleIndex?: number;
  className?: string;
}

const _vec2 = new THREE.Vector2();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const ThreeDMmdCore: React.FC<ThreeDMmdCoreProps> = ({
  activeModuleIndex = 0,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const activeIdxRef = useRef(activeModuleIndex);

  useEffect(() => {
    activeIdxRef.current = activeModuleIndex;
  }, [activeModuleIndex]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const width = container.clientWidth || 360;
    const height = container.clientHeight || 360;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0, 0.25, 6.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Studio 3-point lighting rig
    const hemiLight = new THREE.HemisphereLight(0xd4d4d8, 0x18181b, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 5, 5);
    keyLight.castShadow = !isSoftwareGl;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe4e4e7, 1.3);
    rimLight.position.set(-4, -2, -4);
    scene.add(rimLight);

    // Composite Varkyro MMD Core 3D Assembly (Original Geometric Monolith + Orbital Rings)
    const coreGroup = new THREE.Group();
    scene.add(coreGroup);

    const obsidianMat = new THREE.MeshPhysicalMaterial({
      color: 0x121215,
      metalness: 0.85,
      roughness: 0.22,
      clearcoat: 0.9,
      clearcoatRoughness: 0.15,
    });

    const brushedTitaniumMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4d4d8,
      metalness: 0.94,
      roughness: 0.18,
      anisotropy: 0.7,
    });

    const slateTrimMat = new THREE.MeshStandardMaterial({
      color: 0x3f3f46,
      metalness: 0.75,
      roughness: 0.42,
    });

    // 1. Primary Silhouette: Extruded beveled V-Monolith wing (left bold stroke)
    const leftShape = new THREE.Shape();
    leftShape.moveTo(-0.85, 0.95);
    leftShape.lineTo(-0.28, 0.95);
    leftShape.lineTo(0.28, -0.75);
    leftShape.lineTo(-0.22, -0.95);
    leftShape.closePath();

    const extrudeSettings: THREE.ExtrudeGeometryOptions = {
      depth: 0.34,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: 0.045,
      bevelThickness: 0.045,
    };

    const leftWingGeo = new THREE.ExtrudeGeometry(leftShape, extrudeSettings);
    leftWingGeo.center();
    const leftWing = new THREE.Mesh(leftWingGeo, obsidianMat);
    leftWing.position.set(-0.24, 0, 0);
    coreGroup.add(leftWing);

    // 2. Secondary Read: Half-V rising titanium bevel blade
    const rightShape = new THREE.Shape();
    rightShape.moveTo(-0.08, -0.82);
    rightShape.lineTo(0.45, 0.45);
    rightShape.lineTo(0.75, 0.45);
    rightShape.lineTo(0.18, -0.92);
    rightShape.closePath();

    const rightWingGeo = new THREE.ExtrudeGeometry(rightShape, {
      ...extrudeSettings,
      depth: 0.26,
    });
    rightWingGeo.center();
    const rightWing = new THREE.Mesh(rightWingGeo, brushedTitaniumMat);
    rightWing.position.set(0.32, -0.18, 0.06);
    coreGroup.add(rightWing);

    // 3. Central Engine Core: Precision octahedral nucleus
    const nucleusGeo = new THREE.OctahedronGeometry(0.28, 0);
    const nucleus = new THREE.Mesh(nucleusGeo, brushedTitaniumMat);
    nucleus.position.set(0.06, -0.35, 0.28);
    coreGroup.add(nucleus);

    // 4. Outer Orchestration Ring (Primary orbital track)
    const outerRingGeo = new THREE.TorusGeometry(1.52, 0.022, 16, 96);
    const outerRing = new THREE.Mesh(outerRingGeo, slateTrimMat);
    outerRing.rotation.x = Math.PI * 0.36;
    outerRing.rotation.y = -Math.PI * 0.14;
    coreGroup.add(outerRing);

    // 5. Inner Telemetry Ring (Counter-tilted)
    const innerRingGeo = new THREE.TorusGeometry(1.24, 0.014, 14, 84);
    const innerRing = new THREE.Mesh(innerRingGeo, brushedTitaniumMat);
    innerRing.rotation.x = -Math.PI * 0.28;
    innerRing.rotation.y = Math.PI * 0.22;
    coreGroup.add(innerRing);

    // 6. 7 Service Nodes around the orbital plane (Email, OTP, Domain, API, Analytics, SaaS, Automation)
    const nodeGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const nodeGroup = new THREE.Group();
    const nodeMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 7; i++) {
      const mat = i === 0 ? brushedTitaniumMat : slateTrimMat.clone();
      const node = new THREE.Mesh(nodeGeo, mat);
      const angle = (i / 7) * Math.PI * 2;
      node.position.set(Math.cos(angle) * 1.52, Math.sin(angle) * 1.52, 0);
      node.rotation.set(angle, angle * 0.5, 0);
      nodeGroup.add(node);
      nodeMeshes.push(node);
    }
    outerRing.add(nodeGroup);

    // Mouse parallax target
    _vec2.set(0, 0);
    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1);
      _vec2.set(THREE.MathUtils.clamp(nx, -1, 1), THREE.MathUtils.clamp(ny, -1, 1));
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 360;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (sync && state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      if (!prefersReducedMotion) {
        const targetRotY = _vec2.x * 0.42 + Math.sin(elapsed * 0.45) * 0.14;
        const targetRotX = -_vec2.y * 0.28 + Math.cos(elapsed * 0.35) * 0.08;
        coreGroup.rotation.y = THREE.MathUtils.damp(coreGroup.rotation.y, targetRotY, 4.5, delta);
        coreGroup.rotation.x = THREE.MathUtils.damp(coreGroup.rotation.x, targetRotX, 4.5, delta);

        outerRing.rotation.z += delta * 0.24;
        innerRing.rotation.z -= delta * 0.32;
        nucleus.rotation.y += delta * 0.7;
        nucleus.rotation.x = Math.sin(elapsed * 0.8) * 0.25;
        coreGroup.position.y = Math.sin(elapsed * 1.1) * 0.06;
      }

      const activeIdx = activeIdxRef.current % 7;
      nodeMeshes.forEach((mesh, idx) => {
        const targetScale = idx === activeIdx ? 1.45 : 1.0;
        mesh.scale.x = THREE.MathUtils.damp(mesh.scale.x, targetScale, 8, delta);
        mesh.scale.y = mesh.scale.x;
        mesh.scale.z = mesh.scale.x;
      });

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      envTexture.dispose();
      leftWingGeo.dispose();
      rightWingGeo.dispose();
      nucleusGeo.dispose();
      outerRingGeo.dispose();
      innerRingGeo.dispose();
      nodeGeo.dispose();
      obsidianMat.dispose();
      brushedTitaniumMat.dispose();
      slateTrimMat.dispose();
      nodeMeshes.forEach((m) => {
        if (m.material instanceof THREE.Material) m.material.dispose();
      });
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className={`w-full h-full relative select-none ${className}`}
      aria-label="Interactive 3D Varkyro MMD Core geometry"
    />
  );
};
