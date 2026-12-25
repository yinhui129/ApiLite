import path from 'node:path';

export default {
  resolve: {
    alias: {
      '@': path.resolve(process.cwd(), 'src/renderer/src'),
    },
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    pool: 'threads',
  },
};
