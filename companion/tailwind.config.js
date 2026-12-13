/* Every colour here references a CSS variable from global.css. A literal hex in
 * this file is a colour that cannot follow Paper/Ink or the pop swap. Don't add
 * one. */
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        /* The one chromatic token. Everything else is ink/paper/hairline. */
        pop: { DEFAULT: 'hsl(var(--pop))', foreground: 'hsl(var(--pop-foreground))' },

        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
        popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
        primary: { DEFAULT: 'hsl(var(--primary))', foreground: 'hsl(var(--primary-foreground))' },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        success: 'hsl(var(--success))',
        dim: 'hsl(var(--dim))',
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',

        /* The heatmap's five steps. The current day is heat-4. */
        heat: {
          0: 'hsl(var(--heat-0))',
          1: 'hsl(var(--heat-1))',
          2: 'hsl(var(--heat-2))',
          3: 'hsl(var(--heat-3))',
          4: 'hsl(var(--heat-4))',
        },

        /* The board's outline in components/panel-glyph.tsx. Its screen uses
         * the page's own background/foreground - see global.css. */
        panel: { case: 'hsl(var(--panel-case))' },
      },
      borderRadius: {
        /* Cards are 18px, controls 8px, checkboxes 4px; the registry's named
         * steps map onto those three so a component cannot drift. */
        sm: '4px',
        md: '8px',
        lg: 'var(--radius)',
        xl: 'var(--radius)',
        '2xl': 'var(--radius)',
        '3xl': 'var(--radius)',
        dock: '14px',
      },
      /* RN cannot synthesise a weight, so each weight is its own family name. */
      fontFamily: {
        /* Instrument Sans is the page; Fraunces is the stats and transcript;
         * JetBrains Mono is the masthead, data and panel. */
        sans: ['InstrumentSans_400Regular'],
        'sans-md': ['InstrumentSans_500Medium'],
        'sans-sb': ['InstrumentSans_600SemiBold'],
        'sans-bd': ['InstrumentSans_700Bold'],
        display: ['Fraunces_400Regular'],
        'display-md': ['Fraunces_500Medium'],
        mono: ['JetBrainsMono_400Regular'],
        'mono-md': ['JetBrainsMono_500Medium'],
        'mono-bd': ['JetBrainsMono_700Bold'],
        tech: ['JetBrainsMono_400Regular'],
        'tech-md': ['JetBrainsMono_500Medium'],
        'tech-bd': ['JetBrainsMono_700Bold'],
      },
      /* Six sizes, chosen from the scale rather than eyeballed per screen. */
      fontSize: {
        xs: ['11px', { lineHeight: '16px' }],
        sm: ['13px', { lineHeight: '18px' }],
        base: ['15px', { lineHeight: '22px' }],
        lg: ['19px', { lineHeight: '26px' }],
        xl: ['24px', { lineHeight: '30px' }],
        display: ['34px', { lineHeight: '36px' }],
        hero: ['40px', { lineHeight: '40px' }],
      },
      letterSpacing: {
        /* Data only. Words keep their natural spacing. */
        data: '0.02em',
      },
    },
  },
  plugins: [],
};
