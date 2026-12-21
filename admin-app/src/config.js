export const API_URL = (
  import.meta.env.VITE_API_URL ??
  (import.meta.env.DEV ? 'http://localhost:3001' : '')
).replace(/\/+$/, '');

export const PORTFOLIO_URL = (
  import.meta.env.VITE_PORTFOLIO_URL ??
  (import.meta.env.DEV ? 'http://localhost:5173' : '/')
).replace(/\/+$/, '') || '/';
