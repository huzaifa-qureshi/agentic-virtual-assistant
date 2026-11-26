import { startServer } from './app';

export { startServer };

// Run directly (node dist/server.cjs / tsx src/server/main.ts); Electron imports startServer instead.
const isMain = typeof require !== 'undefined' ? require.main === module : !process.versions.electron;
if (isMain && !process.env.VA_NO_AUTOSTART) {
  startServer()
    .then(({ url }) => {
      console.log(`Personal VA runtime listening on ${url}`);
    })
    .catch((err) => {
      if (err?.code === 'EADDRINUSE') console.error('Port is in use: Personal VA is probably already running.');
      else console.error(err);
      process.exit(1);
    });
}
