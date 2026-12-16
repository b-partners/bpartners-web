import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import istanbul from 'vite-plugin-istanbul';
import viteTsconfigPaths from 'vite-tsconfig-paths';

const DEFAULT_GEOSERVER_ORIGIN = 'http://35.181.83.111';

// The only variables written into the browser bundle. Defining process.env as the unprefixed environment published every
// variable of the build machine on the public site, Amplify's buildspec and the AWS access keys it holds included.
const CLIENT_ENV_PREFIXES = ['REACT_APP_', 'RECAPTCHA_', 'LLM_'];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const clientEnv = loadEnv(mode, process.cwd(), CLIENT_ENV_PREFIXES);
  const geoserverOrigin = env.GEOSERVER_ORIGIN || DEFAULT_GEOSERVER_ORIGIN;

  return {
    define: {
      'process.env': clientEnv,
    },
    plugins: [
      react(),
      viteTsconfigPaths(),
      // Instrumentation is only wanted when a run collects coverage: gating it keeps it out of the
      // production bundle and off the local component run, which pays for it on every spec.
      istanbul({
        cypress: true,
        requireEnv: true,
        include: 'src/*',
        exclude: ['node_modules', 'cypress', 'src/**/*.cy.*'],
      }),
    ],
    server: {
      port: 3000,
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      outDir: 'build',
      sourcemap: 'hidden',
    },
  };
});
