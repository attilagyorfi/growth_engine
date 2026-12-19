/**
 * G2A Growth Engine – DataContext
 * Helyi értesítések (nincs DB). A leads-adat a G0 takarítással megszűnt.
 */

import { createContext, useContext, useState, useCallback, ReactNode } from "react";

// ─── Types ────────────────────────────────────────────────────────────────────

export type EmailStatus = "draft" | "approved" | "sent" | "opened" | "replied" | "bounced";
export type InboundCategory = "interested" | "not_interested" | "question" | "meeting_request" | "out_of_office" | "unsubscribe" | "other";
export type ContentStatus = "draft" | "approved" | "scheduled" | "published" | "rejected";

export type ContentPost = {
  id: string;
  profileId: string;
  title: string;
  platform: "linkedin" | "facebook" | "instagram" | "twitter" | "tiktok";
  content: string;
  imageUrl?: string;
  imagePrompt?: string;
  hashtags?: string[];
  status: ContentStatus;
  scheduledAt?: Date | string;
  publishedAt?: Date | string;
  pillar?: string;
  weekNumber?: number;
  createdAt?: Date | string;
};

export type Notification = {
  id: string;
  type: "email_reply" | "approval_needed" | "scheduled" | "info";
  title: string;
  message: string;
  time: string;
  read: boolean;
  link?: string;
};

// ─── Context ──────────────────────────────────────────────────────────────────

type DataContextType = {
  // Notifications (local only)
  notifications: Notification[];
  setNotifications: (updater: Notification[] | ((prev: Notification[]) => Notification[])) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  unreadCount: number;
};

const DataContext = createContext<DataContextType | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  // ─── Notifications (local only, no DB) ────────────────────────────────────────────────────────
  const [notifications, setNotificationsState] = useState<Notification[]>([]);

  const setNotifications = useCallback((updater: Notification[] | ((prev: Notification[]) => Notification[])) => {
    setNotificationsState(prev => typeof updater === "function" ? updater(prev) : updater);
  }, []);

  const markNotificationRead = useCallback((id: string) => {
    setNotificationsState(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotificationsState(prev => prev.map(n => ({ ...n, read: true })));
  }, []);

  const unreadCount = notifications.filter(n => !n.read).length;

  return (
    <DataContext.Provider value={{
      notifications, setNotifications,
      markNotificationRead, markAllNotificationsRead, unreadCount,
    }}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used within DataProvider");
  return ctx;
}
