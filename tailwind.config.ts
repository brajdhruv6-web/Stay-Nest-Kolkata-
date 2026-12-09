import type {Config} from 'tailwindcss';

export default {
  darkMode: ['class'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      backgroundImage: {
        'wizard-gradient': 'radial-gradient(circle at top, hsl(var(--destructive) / 0.1), transparent 40%)',
      },
      fontFamily: {
        body: ['var(--font-body)', 'sans-serif'],
        headline: ['var(--font-headline)', 'sans-serif'],
        logo: ['var(--font-logo)', 'cursive'],
        tagline: ['var(--font-tagline)', 'cursive'],
        code: ['monospace'],
      },
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
          'gradient-end': 'hsl(var(--primary-gradient-end))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar-background))',
          foreground: 'hsl(var(--sidebar-foreground))',
          primary: 'hsl(var(--sidebar-primary))',
          'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
          accent: 'hsl(var(--sidebar-accent))',
          'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
          border: 'hsl(var(--sidebar-border))',
          ring: 'hsl(var(--sidebar-ring))',
        },
        golden: 'hsl(var(--golden))',
        daily: 'hsl(var(--daily-pass))',
        monthly: 'hsl(var(--golden))',
        yearly: 'hsl(var(--yearly-pass))',
        premium: {
          'gradient-start': 'hsl(var(--premium-gradient-start))',
          'gradient-end': 'hsl(var(--premium-gradient-end))',
        },
        sponsored: {
          'gradient-start': 'hsl(var(--sponsored-gradient-start))',
          'gradient-end': 'hsl(var(--sponsored-gradient-end))',
        },
        property: {
          'title-start': 'hsl(var(--property-title-start))',
          'title-end': 'hsl(var(--property-title-end))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
        'heart-pop': {
          '0%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.4)' },
          '100%': { transform: 'scale(1)' },
        },
        'float': {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-5px)' },
        },
        'text-shimmer': {
          'from': { 'background-position': '200% center' },
          'to': { 'background-position': '-200% center' },
        },
        'gradient-shift': {
          '0%, 100%': { 'background-position': '0% 50%' },
          '50%': { 'background-position': '100% 50%' },
        },
        'scale-in-top-right': {
          '0%': { opacity: '0', transform: 'scale(0.9) translateY(-10px) translateX(10px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0) translateX(0)' },
        },
        'sparkle-spin': {
            '0%': { transform: 'scale(0) rotate(0deg)', opacity: '0' },
            '50%': { transform: 'scale(1.5) rotate(180deg)', opacity: '1' },
            '100%': { transform: 'scale(0) rotate(360deg)', opacity: '0' },
        },
        'icon-shake': {
            '0%, 100%': { transform: 'rotate(0deg)' },
            '25%': { transform: 'rotate(-15deg)' },
            '75%': { transform: 'rotate(15deg)' },
        },
        'fade-in-up': {
            '0%': { opacity: '0', transform: 'translateY(10px)' },
            '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'primary-glow': {
          '0%, 100%': { opacity: '1', filter: 'drop-shadow(0 0 10px rgba(124, 58, 237, 0.5))' },
          '50%': { opacity: '0.8', filter: 'drop-shadow(0 0 20px rgba(124, 58, 237, 0.8))' },
        },
        'pulse-slow': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.5' },
        },
        'spin-slow': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        'destructive-glow': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(239, 68, 68, 0)' },
          '50%': { boxShadow: '0 0 20px 2px rgba(239, 68, 68, 0.5)' },
        },
        'shatter-in': {
          '0%': { transform: 'scale(0.8) rotate(-10deg)', opacity: '0' },
          '100%': { transform: 'scale(1) rotate(0deg)', opacity: '1' },
        },
        'shatter-out': {
          '0%': { transform: 'scale(1) rotate(0deg)', opacity: '1' },
          '100%': { transform: 'scale(1.2) rotate(10deg)', opacity: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
        'heart-pop': 'heart-pop 0.3s ease-out',
        'gradient-shift': 'gradient-shift 3s ease infinite',
        'float': 'float 3s ease-in-out infinite',
        'text-shimmer': 'text-shimmer 4s linear infinite',
        'scale-in-top-right': 'scale-in-top-right 0.2s ease-out forwards',
        'icon-shake': 'icon-shake 0.4s ease-in-out',
        'fade-in-up': 'fade-in-up 0.5s ease-out forwards',
        'sparkle-one': 'sparkle-spin 1.2s ease-in-out forwards',
        'sparkle-two': 'sparkle-spin 1.2s 0.2s ease-in-out forwards',
        'sparkle-three': 'sparkle-spin 1.2s 0.4s ease-in-out forwards',
        'primary-glow': 'primary-glow 3s ease-in-out infinite',
        'pulse-slow': 'pulse-slow 4s ease-in-out infinite',
        'spin-slow': 'spin-slow 12s linear infinite',
        'destructive-glow': 'destructive-glow 2s ease-in-out infinite',
        'shatter-in': 'shatter-in 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards',
        'shatter-out': 'shatter-out 0.3s ease-in forwards',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
} satisfies Config;
