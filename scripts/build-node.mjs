import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: false,
  logLevel: 'info',
};

await build({ ...common, entryPoints: ['src/server/main.ts'], outfile: 'dist/server.cjs' });
await build({ ...common, entryPoints: ['src/mcp/main.ts'], outfile: 'dist/mcp.cjs' });
