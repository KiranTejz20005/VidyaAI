import type { Socket } from 'socket.io-client';
import { disconnectSocket, getSocket as getSharedSocket } from '@/sockets/socket.client';

/**
 * Legacy entry point kept for compatibility. All realtime traffic goes through
 * the single shared client in `@/sockets/socket.client`, which connects to the
 * bare server origin (a URL path would be treated as a socket.io namespace) and
 * sends the current access token in the handshake `auth.token`.
 */
export const initSocket = (): Socket => getSharedSocket();

export const getSocket = (): Socket => getSharedSocket();

export { disconnectSocket };
