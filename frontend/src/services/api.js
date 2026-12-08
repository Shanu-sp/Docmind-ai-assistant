import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 90000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Single-flight JWT refresh promise to prevent concurrent refresh rotation collisions
let refreshPromise = null;

// Request Interceptor: Inject JWT Access Token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('docmind_access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

const clearSessionStorage = () => {
  localStorage.removeItem('docmind_access_token');
  localStorage.removeItem('docmind_refresh_token');
  localStorage.removeItem('docmind_user');
  window.dispatchEvent(new Event('docmind_unauthorized'));
};

// Response Interceptor: Transparent JWT Refresh & 401 Cleanup
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const reqUrl = originalRequest?.url || '';

    const isAuthRoute =
      reqUrl.includes('/auth/login/') ||
      reqUrl.includes('/auth/register/') ||
      reqUrl.includes('/auth/google/') ||
      reqUrl.includes('/auth/token/refresh/');

    if (status === 401 && !isAuthRoute && originalRequest && !originalRequest._retry) {
      const refreshToken = localStorage.getItem('docmind_refresh_token');
      if (refreshToken) {
        originalRequest._retry = true;
        try {
          if (!refreshPromise) {
            refreshPromise = axios
              .post(`${API_BASE_URL}/auth/token/refresh/`, { refresh: refreshToken })
              .then((res) => {
                const { access, refresh } = res.data;
                if (access) {
                  localStorage.setItem('docmind_access_token', access);
                }
                if (refresh) {
                  localStorage.setItem('docmind_refresh_token', refresh);
                }
                return access;
              })
              .finally(() => {
                refreshPromise = null;
              });
          }

          const newAccessToken = await refreshPromise;
          if (newAccessToken) {
            originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
            return apiClient(originalRequest);
          }
        } catch (refreshErr) {
          clearSessionStorage();
          return Promise.reject(refreshErr);
        }
      }

      if (localStorage.getItem('docmind_access_token')) {
        clearSessionStorage();
      }
    }

    return Promise.reject(error);
  }
);

// Auth Endpoints
export const googleLogin = async (googleIdToken) => {
  const response = await apiClient.post('/auth/google/', { token: googleIdToken });
  return response.data;
};

export const emailLogin = async (email, password) => {
  const response = await apiClient.post('/auth/login/', { email, password });
  return response.data;
};

export const registerUser = async (email, password, name = '') => {
  const response = await apiClient.post('/auth/register/', { email, password, name });
  return response.data;
};

export const fetchCurrentUser = async () => {
  const response = await apiClient.get('/auth/me/');
  return response.data;
};

// Document Endpoints
export const fetchDocuments = async () => {
  const response = await apiClient.get('/documents/');
  return response.data;
};

export const fetchDocumentDetails = async (id) => {
  const response = await apiClient.get(`/documents/${id}/`);
  return response.data;
};

export const uploadDocument = async (file) => {
  const formData = new FormData();
  formData.append('file', file);
  const response = await apiClient.post('/documents/', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });
  return response.data;
};

export const deleteDocument = async (id) => {
  const response = await apiClient.delete(`/documents/${id}/`);
  return response.data;
};

export const reanalyzeDocument = async (id, focus = null) => {
  const payload = focus ? { focus } : {};
  const response = await apiClient.post(`/documents/${id}/reanalyze/`, payload);
  return response.data;
};

export const reindexDocument = async (id) => {
  const response = await apiClient.post(`/documents/${id}/reindex/`);
  return response.data;
};

export const fetchDocumentFileBlob = async (id) => {
  const response = await apiClient.get(`/documents/${id}/file/`, {
    responseType: 'blob',
  });
  return response.data;
};

// Chat Endpoints
export const fetchChatSessions = async () => {
  const response = await apiClient.get('/chat/sessions/');
  return response.data;
};

export const createChatSession = async (documentId, title = '') => {
  const payload = { document: documentId };
  if (title) payload.title = title;
  const response = await apiClient.post('/chat/sessions/', payload);
  return response.data;
};

export const deleteChatSession = async (sessionId) => {
  const response = await apiClient.delete(`/chat/sessions/${sessionId}/`);
  return response.data;
};

export const fetchSessionMessages = async (sessionId) => {
  const response = await apiClient.get(`/chat/sessions/${sessionId}/messages/`);
  return response.data;
};

export const sendChatMessage = async (sessionId, content) => {
  const response = await apiClient.post(`/chat/sessions/${sessionId}/send-message/`, { content });
  return response.data;
};

// AI Provider Config Endpoints
export const fetchAIConfig = async () => {
  const response = await apiClient.get('/ai/config/');
  return response.data;
};

export const updateAIConfig = async (apiKey) => {
  const response = await apiClient.post('/ai/config/', { api_key: apiKey });
  return response.data;
};

export default apiClient;
