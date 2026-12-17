import { build } from 'esbuild';
// Load the renderer to catch incompatible React versions before bundling.
import 'react-dom/client';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('../web/', import.meta.url));
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const result = await build({
  entryPoints: ['app.tsx'],
  outdir: dist,
  bundle: true,
  format: 'iife',
  write: false,
  jsx: 'automatic',
  tsconfigRaw: {},
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'local-web-files',
    setup(builder) {
      builder.onResolve({ filter: /.*/ }, args => {
        const path = args.kind === 'entry-point' ? resolve(web, args.path)
          : args.path.endsWith('.css') ? resolve(dirname(args.importer), args.path)
          : createRequire(args.importer).resolve(args.path);
        return { path, namespace: 'wallet-files' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'wallet-files' }, async args => {
        const extension = extname(args.path).slice(1);
        return { contents: await readFile(args.path), loader: extension === 'cjs' ? 'js' : extension };
      });
    },
  }],
});
await mkdir(dist, { recursive: true });
await Promise.all(result.outputFiles.map(file => writeFile(resolve(dist, basename(file.path)), file.contents)));
const page = await readFile(resolve(web, 'index.html'), 'utf8');
await writeFile(resolve(dist, 'index.html'), page.replace('type="module" src="./app.tsx"', 'defer src="/app.js"')
  .replace('</head>', '  <link rel="stylesheet" href="/app.css">\n</head>'));
