import type { Server as SocketIOServer } from 'socket.io';
import { db } from './index.ts';
import { auditLogs, notifications } from './schema.ts';
import type { UserRole } from '../middleware/auth.ts';

let ioInstance: SocketIOServer | null = null;

export function setSocketServer(io: SocketIOServer): void {
  ioInstance = io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export async function logAudit(params: {
  actorUserId?: number | null;
  actorName: string;
  actorRole: string;
  actionType: string;
  entityType: string;
  entityId?: string | number | null;
  previousValue?: unknown;
  newValue?: unknown;
  summary: string;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId ?? null,
      actorName: params.actorName,
      actorRole: params.actorRole,
      actionType: params.actionType,
      entityType: params.entityType,
      entityId: params.entityId != null ? String(params.entityId) : null,
      previousValue: params.previousValue ?? null,
      newValue: params.newValue ?? null,
      summary: params.summary,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export async function createNotification(params: {
  userId?: number | null;
  roleTarget?: UserRole | null;
  title: string;
  message: string;
  category?: string;
}): Promise<void> {
  try {
    const [inserted] = await db
      .insert(notifications)
      .values({
        userId: params.userId ?? null,
        roleTarget: params.roleTarget ?? null,
        title: params.title,
        message: params.message,
        category: params.category ?? 'GENERAL',
      })
      .returning();

    if (ioInstance && inserted) {
      if (params.userId) {
        ioInstance.to(`user:${params.userId}`).emit('notification:new', inserted);
      } else if (params.roleTarget) {
        ioInstance.to(`role:${params.roleTarget}`).emit('notification:new', inserted);
      } else {
        ioInstance.emit('notification:new', inserted);
      }
    }
  } catch (err) {
    console.error('Notification insert failed:', err);
  }
}

export function emitRealtimeEvent(
  event: string,
  payload: unknown,
  room?: string
): void {
  if (!ioInstance) return;
  if (room) {
    ioInstance.to(room).emit(event, payload);
  } else {
    ioInstance.emit(event, payload);
  }
}
