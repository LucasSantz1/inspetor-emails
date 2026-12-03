/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { devMailApi } from './server/dev-api-plugin.ts';

export default defineConfig(({ mode }) => {
  // Disponibiliza o .env.local para as funções de e-mail no `npm run dev` (na Vercel vêm do painel).
  for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[key] ??= value;
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  return {
    plugins: [react(), tailwindcss(), devMailApi()],
    // Versão do app nos relatórios de erro (PLT-04).
    define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || pkg.version) },
    resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
    // Web Worker de análise (PLT-10) como módulo: carrega o jsQR sob demanda, como a página.
    worker: { format: 'es' },
    build: {
      target: 'es2022',
      // Gera os mapas sem apontá-los no código; o servidor próprio não os serve ao público.
      // Na Vercel tudo em dist/ fica público, então lá os mapas nem são gerados.
      sourcemap: process.env.VERCEL ? false : 'hidden',
      // Vite 8 empacota com o Rolldown: os grupos substituem o antigo manualChunks do Rollup.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'charts', test: /node_modules[\\/](recharts|d3-)/ },
              { name: 'react', test: /node_modules[\\/](react|scheduler)/ },
              { name: 'ui', test: /node_modules[\\/](@radix-ui|radix-ui)/ },
            ],
          },
        },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts', 'scripts/**/*.test.ts'],
    },
  };
});
