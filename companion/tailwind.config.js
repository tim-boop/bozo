/* Every colour here references a CSS variable from global.css. A literal hex in
 * this file is a colour that cannot follow light/dark or the pop swap, which is
 * how palettes rot. Don't add one. */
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
        secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: 'hsl(var(--destructive-foreground))' },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',

        /* The board's outline in components/panel-glyph.tsx. Its screen uses
         * the page's own background/foreground - see global.css. */
        panel: { case: 'hsl(var(--panel-case))' },
      },
      borderRadius: {
        /* Every step collapses to the same 2px so a component that hardcodes
         * `rounded-xl` (Card does) cannot drift away from one using
         * `rounded-md`. `full` is intentionally NOT remapped - avatars and
         * pills legitimately need it. */
        sm: 'var(--radius)',
        md: 'var(--radius)',
        lg: 'var(--radius)',
        xl: 'var(--radius)',
        '2xl': 'var(--radius)',
        '3xl': 'var(--radius)',
      },
      /* JetBrains Mono, everywhere. React Native cannot synthesise a weight from
       * a single family, so each weight is its own family name - `font-bold`
       * alone would silently do nothing. Use font-mono / -med / -bold. */
      fontFamily: {
        /* NOTE the names. `font-bold` and `font-medium` are BUILT-IN Tailwind
         * fontWeight utilities, so a fontFamily key called `bold` or `medium`
         * collides and the family is silently dropped - text falls back to
         * Roboto with no error anywhere. Hence the -md / -bd suffixes. */
        mono: ['JetBrainsMono_400Regular'],
        'mono-md': ['JetBrainsMono_500Medium'],
        'mono-bd': ['JetBrainsMono_700Bold'],
        sans: ['JetBrainsMono_400Regular'],
      },
      /* Five sizes. A sixth is a bug report about this file. */
      fontSize: {
        xs: ['11px', { lineHeight: '16px' }],
        sm: ['13px', { lineHeight: '20px' }],
        base: ['15px', { lineHeight: '22px' }],
        lg: ['19px', { lineHeight: '26px' }],
        display: ['30px', { lineHeight: '34px' }],
      },
      letterSpacing: {
        /* Mono at small sizes reads better opened up; caps labels need it most. */
        label: '1.5px',
      },
    },
  },
  plugins: [],
};
