/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#e8edf4',
        paper: '#ffffff',
        ink: '#0f172a',
        mute: '#64748b',
        line: '#e2e8f0',
        navy: '#0b1220',
        navyMid: '#141b2d',
        orange: '#f97316',
        orangeDark: '#ea580c',
        pine: '#0f766e',
        pineDark: '#115e59',
        danger: '#b42318',
      },
      fontFamily: {
        sans: ['Outfit', 'Segoe UI', 'sans-serif'],
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px rgba(15, 23, 42, 0.04)',
        lift: '0 10px 30px rgba(15, 23, 42, 0.08)',
      },
      borderRadius: {
        surface: '14px',
      },
      keyframes: {
        rise: {
          from: { opacity: '0', transform: 'translateY(6px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        rise: 'rise 280ms cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
