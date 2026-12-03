import { api } from '@/lib/api';

export const adminService = {
  getOverviewMetrics: async () => {
    // Super-admin platform overview (api/admin gateway); there is no /admin/overview route.
    const response = await api.get('/admin/dashboard');
    return response.data.data;
  },

  getSystemHealth: async () => {
    const response = await api.get('/admin/health');
    return response.data.data;
  },

  getProviders: async () => {
    const response = await api.get('/admin/providers');
    return response.data.data;
  },
  
  getKnowledgeStats: async () => {
    const response = await api.get('/admin/knowledge/stats');
    return response.data.data;
  }
};
