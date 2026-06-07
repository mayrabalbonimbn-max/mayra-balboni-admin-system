import axios from 'axios';

export const BASE_URL = '/api';
const API_URL = BASE_URL;

const api = axios.create({
  baseURL: API_URL,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const getOptimizedImageUrl = (path: string, width: number = 800) => {
  if (!path) return '';

  if (/^(https?:|blob:|data:)/.test(path)) return path;
  if (path.startsWith(`${API_URL}/images/thumbnail`)) return path;

  const imagePath = normalizeUploadPath(path);
  const encodedPath = encodeURIComponent(imagePath);
  return `${API_URL}/images/thumbnail?path=${encodedPath}&width=${width}`;
};

export const getImageSrcSet = (path: string) => {
  if (!path || /^(https?:|blob:|data:)/.test(path) || path.startsWith(`${API_URL}/images/thumbnail`)) return undefined;
  
  const widths = [400, 600, 800, 1200, 1920];
  return widths
    .map(w => `${getOptimizedImageUrl(path, w)} ${w}w`)
    .join(', ');
};

export const getApiUrl = (path: string) => {
  if (!path) return '';
  if (/^(https?:|blob:|data:)/.test(path)) return path;

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (normalizedPath.startsWith(`${API_URL}/`)) return normalizedPath;
  return `${API_URL}${normalizedPath}`;
};

export const getDirectImageUrl = (path: string) => {
  if (!path) return '';
  if (/^(https?:|blob:|data:)/.test(path)) return path;

  return normalizeUploadPath(path);
};

const normalizeUploadPath = (path: string) => {
  if (path.startsWith(`${API_URL}/uploads/`)) return path.slice(API_URL.length);
  if (path.startsWith('/uploads/')) return path;
  if (path.startsWith('uploads/')) return `/${path}`;
  return path.startsWith('/') ? path : `/${path}`;
};

export default api;
