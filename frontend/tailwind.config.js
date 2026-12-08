/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Archivo"', 'system-ui', 'sans-serif'],
        sans: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        paper: '#F4F0E6',
        putty: '#EAE4D3',
        ink: '#0F0F0F',
        signal: '#FFD43B',
        highlighter: '#FFF3B0',
        mint: '#2EE59D',
        coral: '#FF6B6B',
        lilac: '#C4B5FD',
        process: '#38BDF8',
        terminal: '#121212',
      },
      boxShadow: {
        'brutal-xs': '2px 2px 0px 0px #0F0F0F',
        'brutal-sm': '3px 3px 0px 0px #0F0F0F',
        brutal: '4px 4px 0px 0px #0F0F0F',
        'brutal-lg': '8px 8px 0px 0px #0F0F0F',
      },
    },
  },
  plugins: [],
};
