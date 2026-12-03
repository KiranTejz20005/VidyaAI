import { api } from '@/lib/api';
import { userScopedKey } from '@/lib/user-storage';
import { useAuthStore } from '@/store/auth.store';

export interface RealNotificationItem {
  id: string;
  userId?: string;
  title?: string;
  message: string;
  type?: string;
  isRead: boolean;
  metadata?: any;
  createdAt: string;
}

const STORAGE_KEY = 'vidya_notifications_v2';

function storageKey(): string {
  return userScopedKey(STORAGE_KEY, useAuthStore.getState().user?.id);
}

function getStoredNotifications(): RealNotificationItem[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function setStoredNotifications(items: RealNotificationItem[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(storageKey(), JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchNotifications(): Promise<RealNotificationItem[]> {
  try {
    const res = await api.get('/notifications');
    const data: unknown = res.data?.data;
    if (Array.isArray(data)) {
      setStoredNotifications(data as RealNotificationItem[]);
      return data as RealNotificationItem[];
    }
  } catch {
    // Offline or server error: fall back to the last list synced for this user.
  }
  return getStoredNotifications() ?? [];
}

export async function markNotificationAsRead(id: string): Promise<void> {
  // Update localStorage immediately for instant persistence on refresh
  const current = getStoredNotifications() ?? [];
  const updated = current.map((item) =>
    item.id === id ? { ...item, isRead: true } : item
  );
  setStoredNotifications(updated);

  // Sync to PostgreSQL backend
  try {
    await api.put(`/notifications/${id}/read`);
  } catch (error) {
    // Backend fallback handled by local persistence
  }
}

export async function markAllNotificationsAsRead(): Promise<void> {
  // Update localStorage immediately for instant persistence on refresh
  const current = getStoredNotifications() ?? [];
  const updated = current.map((item) => ({ ...item, isRead: true }));
  setStoredNotifications(updated);

  // Sync to PostgreSQL backend
  try {
    await api.put('/notifications/read-all');
  } catch (error) {
    // Backend fallback handled by local persistence
  }
}
