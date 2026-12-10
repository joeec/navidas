import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { JsonStore } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const storePath = process.env.STORE_PATH || path.join(__dirname, 'data', 'store.json');
const distDir = path.resolve(__dirname, '..', 'dist');
const port = Number(process.env.PORT || 3001);

const serveStatic =
  process.env.NODE_ENV === 'production' || process.argv.includes('--serve');

const store = new JsonStore(storePath);
const app = createApp(store, serveStatic ? distDir : undefined);

app.listen(port, '0.0.0.0', () => {
  console.log(`[Angelito Secreto] Servidor escuchando en http://localhost:${port}`);
});
