import type { StorybookConfig } from '@storybook/react-vite'

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  framework: {
    name: '@storybook/react-vite',
    options: {
      // Keep Storybook on its own minimal Vite config. The app's Cloudflare and
      // TanStack Start plugins must never boot inside the workbench.
      builder: { viteConfigPath: './.storybook/vite.config.ts' },
    },
  },
  core: { disableTelemetry: true },
  typescript: { reactDocgen: false },
}

export default config
