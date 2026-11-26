/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Couleurs orientées "Aéronautique"
        airline: {
          navy: '#183a50',
          blue: '#1d5678',
          sky: '#e2eef4',
          alert: '#dc2626'
        }
      }
    },
  },
  plugins: [],
}
