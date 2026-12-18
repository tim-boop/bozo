import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://tim-boop.github.io',
  base: '/bozo/manual/',
  integrations: [
    starlight({
      title: 'bozo manual',
      description: 'Setup and usage guides for the bozo e-paper calendar.',
      favicon: '/favicon.svg',
      customCss: ['./src/styles/custom.css'],
      components: {
        ThemeSelect: './src/components/ThemeSelect.astro',
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/tim-boop/bozo',
        },
      ],
      sidebar: [
        { label: 'Overview', link: '/' },
        { label: 'Getting started', link: '/getting-started/' },
        {
          label: 'Calendars',
          items: [
            { label: 'Overview', link: '/calendars/' },
            { label: 'Google Calendar', link: '/calendars/google/' },
            { label: 'Microsoft Calendar', link: '/calendars/microsoft/' },
          ],
        },
        {
          label: 'Integrations',
          items: [{ label: 'Todoist', link: '/integrations/todoist/' }],
        },
        {
          label: 'Using bozo',
          items: [
            { label: 'The board', link: '/using/board/' },
            { label: 'Voice notes', link: '/using/voice-notes/' },
          ],
        },
      ],
    }),
  ],
});
