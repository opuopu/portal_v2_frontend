import { AuthGate } from '@/components/auth-gate';
import { ChatNotifier } from '@/components/chat/chat-notifier';
import { RefusedFilesDialog } from '@/components/files/refused-files-dialog';
import { NotificationsProvider } from '@/components/notifications/notifications-provider';
import { KamSyncWarning } from '@/components/work/kam-parts';
import { AppShell } from '@/components/shell/app-shell';
import { ShiftLanding } from '@/components/shifts/shift-card';
import { CHAT_ENABLED } from '@/lib/env';

// The logged-in app. Without a session the gate sends the person to login.
export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGate>
      <NotificationsProvider>
        {/* ADR 0052: no chat notifier while chat is hidden. */}
        {CHAT_ENABLED && <ChatNotifier />}
        <AppShell>
          <KamSyncWarning />
          <ShiftLanding />
          {children}
        </AppShell>
        {/* ADR 0113: one popup for any file over 3 MB or not an image or PDF. */}
        <RefusedFilesDialog />
      </NotificationsProvider>
    </AuthGate>
  );
}
