/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        canvas: '#0E0F11',
        surface: '#15171A',
        surfaceHover: '#1B1E23',
        well: '#0A0B0D',
        line: 'rgba(255, 255, 255, 0.08)',
        lineStrong: 'rgba(255, 255, 255, 0.14)',
        ink: '#F4F3EF',
        muted: '#9EA3AC',
        subtle: '#6A707A',
        brass: {
          DEFAULT: '#E5A93C',
          hover: '#F0BA52',
          dim: 'rgba(229, 169, 60, 0.12)',
          border: 'rgba(229, 169, 60, 0.32)',
        },
        signal: {
          green: '#22C55E',
          greenDim: 'rgba(34, 197, 94, 0.12)',
          red: '#EF4444',
          redDim: 'rgba(239, 68, 68, 0.12)',
        },
      },
    },
  },
  plugins: [],
};
