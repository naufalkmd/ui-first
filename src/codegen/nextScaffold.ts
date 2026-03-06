import * as vscode from 'vscode';
import type { CodegenResult } from '../types';
import { ensureDirectory, isDirectoryEmpty, pathExists, writeTextFile } from '../utils/fsUtils';
import type { OutputLogger } from '../utils/logger';

function appPackageJson(): string {
  return `${JSON.stringify(
    {
      name: 'ui-first-generated-app',
      private: true,
      version: '0.1.0',
      scripts: {
        dev: 'next dev',
        build: 'next build',
        start: 'next start',
        lint: 'next lint',
      },
      dependencies: {
        next: '^16.0.0',
        react: '^19.0.0',
        'react-dom': '^19.0.0',
      },
      devDependencies: {
        '@types/node': '^22.13.1',
        '@types/react': '^19.0.8',
        '@types/react-dom': '^19.0.3',
        autoprefixer: '^10.4.20',
        postcss: '^8.5.2',
        tailwindcss: '^3.4.17',
        typescript: '^5.8.2',
      },
    },
    null,
    2,
  )}\n`;
}

const APP_LAYOUT = `import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'UI First Penpot App',
  description: 'Generated from Penpot selection by UI First.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`;

const APP_GLOBALS = `@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  color-scheme: dark;
}

body {
  min-height: 100vh;
  background: #020617;
  color: #e2e8f0;
}
`;

const TAILWIND_CONFIG = `import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {},
  },
  plugins: [],
};

export default config;
`;

const POSTCSS_CONFIG = `export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`;

const NEXT_CONFIG = `/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
};

export default nextConfig;
`;

const APP_TSCONFIG = `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": false,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx"],
  "exclude": ["node_modules"]
}
`;

const NEXT_ENV = `/// <reference types="next" />
/// <reference types="next/image-types/global" />

// NOTE: This file should not be edited
`;

function safeRoute(value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');

  return normalized || 'design-page';
}

function routeFileContent(bodyHtml: string): string {
  return `export default function GeneratedPage() {
  const html = ${JSON.stringify(bodyHtml)};

  return (
    <main className="min-h-screen" dangerouslySetInnerHTML={{ __html: html }} />
  );
}
`;
}

function homeFileContent(routeSlug: string, pageTitle: string): string {
  return `export default function HomePage() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="text-3xl font-black text-slate-100">UI First Penpot App</h1>
      <p className="mt-3 text-slate-300">Generated page:</p>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        <li>
          <a className="rounded-lg border border-slate-700 px-4 py-3 text-slate-100 hover:bg-slate-800" href="/${routeSlug}">
            ${pageTitle}
          </a>
        </li>
      </ul>
    </main>
  );
}
`;
}

export async function generateNextAppFromPenpot(options: {
  outputUri: vscode.Uri;
  overwrite: boolean;
  routeSlug: string;
  pageTitle: string;
  bodyHtml: string;
  logger: OutputLogger;
}): Promise<CodegenResult> {
  const routeSlug = safeRoute(options.routeSlug);
  const outputExists = await pathExists(options.outputUri);

  if (outputExists && !options.overwrite) {
    const empty = await isDirectoryEmpty(options.outputUri);
    if (!empty) {
      throw new Error('Target folder is not empty. Enable overwrite to continue.');
    }
  }

  await ensureDirectory(options.outputUri);
  await writeTextFile(vscode.Uri.joinPath(options.outputUri, 'package.json'), appPackageJson());
  await writeTextFile(vscode.Uri.joinPath(options.outputUri, 'next.config.mjs'), NEXT_CONFIG);
  await writeTextFile(vscode.Uri.joinPath(options.outputUri, 'postcss.config.mjs'), POSTCSS_CONFIG);
  await writeTextFile(vscode.Uri.joinPath(options.outputUri, 'tailwind.config.ts'), TAILWIND_CONFIG);
  await writeTextFile(vscode.Uri.joinPath(options.outputUri, 'tsconfig.json'), APP_TSCONFIG);
  await writeTextFile(vscode.Uri.joinPath(options.outputUri, 'next-env.d.ts'), NEXT_ENV);

  const appDir = vscode.Uri.joinPath(options.outputUri, 'app');
  await ensureDirectory(appDir);
  await writeTextFile(vscode.Uri.joinPath(appDir, 'layout.tsx'), APP_LAYOUT);
  await writeTextFile(vscode.Uri.joinPath(appDir, 'globals.css'), APP_GLOBALS);
  await writeTextFile(vscode.Uri.joinPath(appDir, 'page.tsx'), homeFileContent(routeSlug, options.pageTitle));

  const routeDir = vscode.Uri.joinPath(appDir, routeSlug);
  await ensureDirectory(routeDir);
  await writeTextFile(vscode.Uri.joinPath(routeDir, 'page.tsx'), routeFileContent(options.bodyHtml));

  options.logger.info(`Generated Next.js app from Penpot frame at ${options.outputUri.fsPath}`);
  return {
    outputPath: options.outputUri.fsPath,
    routes: [routeSlug],
  };
}
