import {themes as prismThemes} from 'prism-react-renderer';
import type {Config} from '@docusaurus/types';
import type * as Preset from '@docusaurus/preset-classic';

const config: Config = {
  title: 'Pana',
  tagline: 'API reference',
  favicon: 'img/favicon.svg',

  future: {
    v4: true,
  },

  url: 'https://docs.events.pana.space',
  baseUrl: '/',

  organizationName: 'gridapps',
  projectName: 'event-management',

  onBrokenLinks: 'throw',

  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: 'events',
          sidebarPath: './sidebars.ts',
          editUrl:
            'https://github.com/gridapps/event-management/tree/main/helpdocs/',
        },
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    image: 'img/docusaurus-social-card.jpg',
    colorMode: {
      defaultMode: 'light',
      disableSwitch: false,
      respectPrefersColorScheme: true,
    },
    navbar: {
      logo: {
        alt: 'Pana',
        src: 'img/pana-space-white.svg',
        href: '/events/api/intro',
      },
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'guidesSidebar',
          position: 'left',
          label: 'Guides',
        },
        {
          type: 'docSidebar',
          sidebarId: 'apiSidebar',
          position: 'left',
          label: 'API',
        },
        {
          href: 'https://pana.space',
          label: 'Book a Demo',
          position: 'right',
        },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Guides',
          items: [
            {
              label: 'Integrations',
              to: '/events/guides/integrations/overview',
            },
          ],
        },
        {
          title: 'API',
          items: [
            {
              label: 'Overview',
              to: '/events/api/intro',
            },
            {
              label: 'Authentication',
              to: '/events/api/authentication',
            },
            {
              label: 'Developers',
              to: '/events/api/developers/access-tokens',
            },
            {
              label: 'Webhooks',
              to: '/events/api/developers/webhooks',
            },
          ],
        },
        {
          title: 'Product',
          items: [
            {
              label: 'Open app',
              href: 'https://events.pana.space',
            },
            {
              label: 'Book a demo',
              href: 'https://pana.space',
            },
          ],
        },
      ],
      copyright: 'Pana Outbound',
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
