import path from 'node:path';
import { reactRouter } from '@react-router/dev/vite';
import { reactRouterHonoServer } from 'react-router-hono-server/dev';
import { defineConfig } from 'vite';
import babel from 'vite-plugin-babel';
import tsconfigPaths from 'vite-tsconfig-paths';
import { addRenderIds } from './plugins/addRenderIds';
import { aliases } from './plugins/aliases';
import consoleToParent from './plugins/console-to-parent';
import { layoutWrapperPlugin } from './plugins/layouts';
import { loadFontsFromTailwindSource } from './plugins/loadFontsFromTailwindSource';
import { nextPublicProcessEnv } from './plugins/nextPublicProcessEnv';
import { restart } from './plugins/restart';
import { restartEnvFileChange } from './plugins/restartEnvFileChange';

function isBenignSourcemapResolutionWarning(warning: unknown) {
  const text = [
    typeof warning === 'string' ? warning : '',
    warning && typeof warning === 'object' && 'message' in warning ? String(warning.message) : '',
    warning && typeof warning === 'object' && 'frame' in warning ? String(warning.frame) : '',
  ]
    .join('\n')
    .toLowerCase();

  return (
    text.includes('error when using sourcemap for reporting an error') &&
    text.includes("can't resolve original location of error")
  );
}

export default defineConfig(({ isSsrBuild, mode }) => ({
  // Keep them available via import.meta.env.NEXT_PUBLIC_*
  envPrefix: 'NEXT_PUBLIC_',
  // Expose only public release metadata; the deployment pin must not decide
  // which version the client believes it was built from.
  define: {
    'import.meta.env.VITE_GIT_COMMIT_SHA': JSON.stringify(
      process.env.VERCEL_GIT_COMMIT_SHA || process.env.VITE_GIT_COMMIT_SHA || '',
    ),
    // Vercel sets VERCEL=1 in its builds; used to skip Vercel-only client scripts.
    'import.meta.env.VITE_ON_VERCEL': JSON.stringify(process.env.VERCEL ? '1' : ''),
  },
  optimizeDeps: {
    // Explicitly include fast-glob, since it gets dynamically imported and we
    // don't want that to cause a re-bundle.
    include: ['fast-glob', 'lucide-react'],
    exclude: [
      '@hono/auth-js/react',
      '@hono/auth-js',
      '@auth/core',
      '@hono/auth-js',
      'hono/context-storage',
      '@auth/core/errors',
      'fsevents',
      'lightningcss',
    ],
  },
  logLevel: 'info',
  plugins: [
    nextPublicProcessEnv(),
    restartEnvFileChange(),
    reactRouterHonoServer({
      serverEntryPoint: './__create/index.ts',
      runtime: 'node',
    }),
    babel({
      include: ['src/**/*.{js,jsx,ts,tsx}'], // or RegExp: /src\/.*\.[tj]sx?$/
      exclude: /node_modules/, // skip everything else
      babelConfig: {
        babelrc: false, // don’t merge other Babel files
        configFile: false,
        plugins: ['styled-jsx/babel'],
      },
    }),
    restart({
      restart: [
        'src/**/page.jsx',
        'src/**/page.tsx',
        'src/**/layout.jsx',
        'src/**/layout.tsx',
        'src/**/route.js',
        'src/**/route.ts',
      ],
    }),
    consoleToParent(),
    loadFontsFromTailwindSource(),
    mode === 'development' ? addRenderIds() : null,
    reactRouter(),
    tsconfigPaths({ projects: ['./tsconfig.json'] }),
    aliases(),
    layoutWrapperPlugin(),
  ],
  resolve: {
    alias: {
      lodash: 'lodash-es',
      'npm:stripe': 'stripe',
      stripe: path.resolve(__dirname, './src/__create/stripe'),
      '@auth/create/react': '@hono/auth-js/react',
      '@auth/create': path.resolve(__dirname, './src/__create/@auth/create'),
      '@': path.resolve(__dirname, 'src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  clearScreen: false,
  build: {
    target: 'esnext',
    rollupOptions: isSsrBuild
      ? {
          // Ensure the SSR build (Vercel and the Node server in server.mjs)
          // uses the custom Hono server entrypoint.
          input: './__create/index.ts',
          onwarn(warning, warn) {
            if (isBenignSourcemapResolutionWarning(warning)) {
              return;
            }
            warn(warning);
          },
        }
      : undefined,
  },
  server: {
    allowedHosts: true,
    host: '0.0.0.0',
    port: 4000,
    hmr: {
      overlay: false,
    },
    warmup: {
      clientFiles: ['./src/app/**/*', './src/app/root.tsx', './src/app/routes.ts'],
    },
  },
}));
