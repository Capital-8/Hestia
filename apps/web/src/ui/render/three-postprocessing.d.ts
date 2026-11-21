/**
 * Tipos mínimos dos addons de pós-processamento do three que o projeto usa no render ao vivo. O pacote `three` publica
 * os `.js` em `examples/jsm` sem declarações no caminho que o `moduleResolution: bundler` resolve; estes contratos
 * cobrem só o que o render usa.
 */
declare module 'three/examples/jsm/postprocessing/EffectComposer.js' {
  import type { WebGLRenderer, WebGLRenderTarget } from 'three';
  export class EffectComposer {
    constructor(renderer: WebGLRenderer, renderTarget?: WebGLRenderTarget);
    addPass(pass: unknown): void;
    render(deltaTime?: number): void;
    setSize(width: number, height: number): void;
    dispose(): void;
  }
}

declare module 'three/examples/jsm/postprocessing/RenderPass.js' {
  import type { Camera, Scene } from 'three';
  export class RenderPass {
    constructor(scene: Scene, camera: Camera);
  }
}

declare module 'three/examples/jsm/postprocessing/UnrealBloomPass.js' {
  import type { Vector2 } from 'three';
  export class UnrealBloomPass {
    constructor(resolution: Vector2, strength?: number, radius?: number, threshold?: number);
  }
}

declare module 'three/examples/jsm/postprocessing/OutputPass.js' {
  export class OutputPass {
    constructor();
  }
}
