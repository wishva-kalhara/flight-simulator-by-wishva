import type { NextConfig } from 'next';

// The game is a static site with no backend (PRD §6.1), so `next build` exports plain files to out/.
const nextConfig: NextConfig = {
  output: 'export',
  reactStrictMode: true,
  // The dev-mode badge sits on top of the speed readout in the bottom-left corner.
  devIndicators: false,
};

export default nextConfig;
