const backend = 'http://127.0.0.1:' + (process.env.PORT || 3000);

export default {
  root: 'web',
  esbuild: { jsx: 'automatic' },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: backend,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', request => request.setHeader('Origin', backend));
        },
      },
    },
  },
};
