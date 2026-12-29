import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('dist-electron');
fs.mkdirSync(outDir, { recursive: true });

const external = [
  'electron',
  'electron-updater',
  'sharp',
  '@img/*',
  'exif-reader',
  'onnxruntime-node',
];

const commonOptions = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  external,
  logLevel: 'info',
  alias: {
    '@shared': path.resolve('src/shared'),
  },
};

await Promise.all([
  esbuild.build({
    ...commonOptions,
    entryPoints: ['src/main/index.ts'],
    outfile: path.join(outDir, 'main.cjs'),
  }),
  esbuild.build({
    ...commonOptions,
    entryPoints: ['src/preload/index.ts'],
    outfile: path.join(outDir, 'preload.cjs'),
  }),
  esbuild.build({
    ...commonOptions,
    entryPoints: ['src/workers/scanWorker.ts'],
    outfile: path.join(outDir, 'scanWorker.cjs'),
  }),
  esbuild.build({
    ...commonOptions,
    entryPoints: ['src/workers/analysisWorker.ts'],
    outfile: path.join(outDir, 'analysisWorker.cjs'),
  }),
  esbuild.build({
    ...commonOptions,
    entryPoints: ['src/workers/exportWorker.ts'],
    outfile: path.join(outDir, 'exportWorker.cjs'),
  }),
]);

console.log('Electron build complete.');
