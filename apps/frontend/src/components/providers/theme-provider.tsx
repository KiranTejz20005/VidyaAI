'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import { MotionConfig } from 'framer-motion';
import { MotionConfig as MotionReactConfig } from 'motion/react';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
      {/* The app uses both packages and each keeps its own context, so both honour the device setting here. */}
      <MotionConfig reducedMotion="user">
        <MotionReactConfig reducedMotion="user">{children}</MotionReactConfig>
      </MotionConfig>
    </NextThemesProvider>
  );
}
