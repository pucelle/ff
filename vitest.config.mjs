import { defineConfig } from 'vitest/config'


export default defineConfig({
	// Lower field decorators when Vitest imports TypeScript directly under Node.
	oxc: {
		decorator: {legacy: true},
	},

	test: {
		environment: 'happy-dom',
	},
})