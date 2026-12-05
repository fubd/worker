import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';

import { BRAND } from './src/shared/brand';

export default defineConfig(({ command }) => ({
  plugins: [
    pluginReact({
      reactCompiler: true,
    }),
  ],

  environments: {
    web: {
      source: {
        entry: {
          index: './src/client/main.tsx',
        },
        // 别名 @/* 由 tsconfig.json 的 compilerOptions.paths 提供。
      },

      html: {
        template: './src/client/index.html',
        favicon: './public/favicon.svg',
        meta: {
          description: BRAND.description,
          viewport: 'width=device-width, initial-scale=1',
          'theme-color': BRAND.themeColor,
        },
      },

      output: {
        target: 'web',
        distPath: {
          root: './dist',
        },
        cleanDistPath: true,
        assetPrefix: '/',
        sourceMap: command === 'dev' ? { js: 'source-map' } : false,
        legalComments: 'none',
        module: true,
        filename: {
          js: '[name].[contenthash:8].mjs',
        },
        inlineStyles: {
          enable: 'auto',
          test: ({ name, size }: { name: string; size: number }) =>
            name.includes('/css/') && size <= 50_000,
        },
      },

      splitChunks: {
        preset: 'default',
        cacheGroups: {
          'lib-antd': {
            name: 'lib-antd',
            test: /node_modules[\\/](?:antd|@ant-design|rc-[^\\/]+|@rc-component)[\\/]/,
            chunks: 'initial',
            priority: 10,
          },
          'share-dompurify': {
            name: 'share-dompurify',
            test: /node_modules[\\/]dompurify[\\/]/,
            chunks: 'async',
            priority: 20,
          },
          'command-palette-vendor': {
            name: 'command-palette-vendor',
            test: /node_modules[\\/](?:cmdk|@radix-ui|@floating-ui)[\\/]/,
            chunks: 'async',
            priority: 20,
          },
          'avatar-crop-vendor': {
            name: 'avatar-crop-vendor',
            test: /node_modules[\\/](?:react-easy-crop|normalize-wheel)[\\/]/,
            chunks: 'async',
            priority: 20,
          },
          'document-editor-vendor': {
            name: 'document-editor-vendor',
            test: /node_modules[\\/](?:@tiptap|prosemirror-[^\\/]+)[\\/]/,
            chunks: 'async',
            priority: 20,
          },
          'collaboration-vendor': {
            name: 'collaboration-vendor',
            test: /node_modules[\\/](?:yjs|y-partyserver|y-protocols|lib0)[\\/]/,
            chunks: 'async',
            priority: 25,
          },
        },
      },

      performance: {
        buildCache: true,
      },
    },

    node: {
      source: {
        entry: {
          server: './src/client/server-entry.tsx',
        },
      },

      output: {
        target: 'node',
        distPath: {
          root: './dist/server',
        },
        cleanDistPath: false,
        sourceMap: false,
        legalComments: 'none',
        module: true,
        autoExternal: true,
        filename: {
          js: '[name].mjs',
        },
        inlineStyles: false,
      },

      splitChunks: false,

      performance: {
        buildCache: true,
      },
    },
  },

  server: {
    port: 3000,
    host: 'localhost',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/_home': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/home': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
}));
