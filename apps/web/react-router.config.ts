import { vercelPreset } from '@vercel/react-router/vite';
import type { Config } from '@react-router/dev/config';

export default {
	appDirectory: './src/app',
	ssr: true,
	// Vercel sets VERCEL=1 during its builds. Elsewhere (Docker, local) the
	// build emits a plain Node server in build/server that server.mjs starts.
	presets: process.env.VERCEL ? [vercelPreset()] : [],
} satisfies Config;
