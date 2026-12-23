import { io, type Socket } from 'socket.io-client';
import { getApiToken } from '@/lib/api';
import { resolveSocketUrl } from '@/utils/url';

const isSocketDebugEnabled = process.env.NODE_ENV === 'development';

let socket: Socket | null = null;
let reconnectCount = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const subscriptions = new Set<string>();

export function getSocket(): Socket {
  if (!socket) {
    const socketURL = resolveSocketUrl();

    if (isSocketDebugEnabled) {
      console.log('[SOCKET CONNECT]', { socketURL });
    }

    socket = io(socketURL, {
      // Evaluated on every (re)connect so the handshake always carries the current access token.
      auth: (cb) => cb({ token: getApiToken() }),
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
      randomizationFactor: 0.5,
      timeout: 20000,
      autoConnect: false,
      withCredentials: true,
    });

    socket.on('connect', () => {
      reconnectCount = 0;
      for (const id of subscriptions) {
        socket?.emit('subscribe:assignment', { assignmentId: id });
      }
    });

    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') {
        socket?.connect();
      }
    });

    socket.io.on('reconnect_attempt', () => {
      reconnectCount++;
    });

    socket.on('connect_error', () => {
      const s = socket;
      // When the server refuses the handshake (an expired token), socket.io stops retrying by itself.
      if (s && !s.active && !retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          socket?.connect();
        }, 15000);
      }
      if (s && reconnectCount >= 3 && s.io.opts.transports?.[0] !== 'polling') {
        s.io.opts.transports = ['polling', 'websocket'];
      }
    });

    socket.connect();
  }
  return socket;
}

export function subscribeToAssignment(assignmentId: string): void {
  subscriptions.add(assignmentId);
  const s = getSocket();
  if (s.connected) {
    s.emit('subscribe:assignment', { assignmentId });
  }
}

export function unsubscribeFromAssignment(assignmentId: string): void {
  subscriptions.delete(assignmentId);
  const s = getSocket();
  if (s.connected) {
    s.emit('unsubscribe:assignment', { assignmentId });
  }
}

export function disconnectSocket(): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket.close();
    socket = null;
    reconnectCount = 0;
    subscriptions.clear();
  }
}
