// Runs the built runtime against a throwaway config + workspace in .sandbox/ (for testing).
const path = require('node:path');
process.env.VA_CONFIG_DIR = path.join(__dirname, '..', '.sandbox', 'config');
process.env.VA_PORT = process.env.VA_PORT || process.env.PORT || '4788';
require('../dist/server.cjs').startServer().then((s) => console.log('sandbox runtime on ' + s.url));
