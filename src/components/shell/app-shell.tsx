'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { KeyRound, LogOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PushPrompt } from '@/components/notifications/push-prompt';
import { BackupBanner } from '@/components/team/ops-backup';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Avatar } from '@/components/ui/display';
import { useSession } from '@/lib/auth/session';
import { ROLE_LABEL, useFlowRole } from '@/lib/flow/role';
import { useShiftStatus } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import { Logo } from './logo';
import { MainMenu } from './main-menu';
import { TopBar } from './top-bar';

const iconButton = 'grid h-[34px] w-[30px] shrink-0 place-items-center rounded-md text-side-text hover:bg-side-box hover:text-side-active focus-visible:outline-[3px] focus-visible:outline-amber';

/** ADR 0102: the menu and the top bar around every logged-in page. On a phone the menu opens as a drawer. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useSession();
  const { role, loading } = useFlowRole();
  // Logging out ends a Sales member's shift and frees their profiles (ADR 0060), so ask first while on shift.
  const onShift = useShiftStatus() === 'on';
  const [askLogout, setAskLogout] = useState(false);
  const logOut = () => (onShift ? setAskLogout(true) : void logout());
  // The order page, Messages and chat use the whole window; they place their own edges.
  const path = usePathname() ?? '';
  const wide = path.startsWith('/chat') || path.startsWith('/orders/') || path === '/messages' || path === '/direct-clients/chats';
  // Messages has its own search and the bell beside its title, so on a wide screen it goes without the top bar.
  // ADR 0140: the Direct Clients chats are laid out the same way.
  const ownBar = path === '/messages' || path === '/direct-clients/chats';

  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    drawer.current?.querySelector<HTMLElement>('a, button')?.focus();
    const opener = menuButton.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      opener?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // --shell-top is the top bar's height and --shell-banner that of the banners above a page, so a page that fills the
  // window ends at its bottom edge: h-[calc(100dvh-var(--shell-top)-var(--shell-banner,0px))].
  const banners = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = banners.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(() => document.documentElement.style.setProperty('--shell-banner', `${el.offsetHeight}px`));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  return (
    <div className={cn('min-h-dvh bg-page [--shell-top:63px] min-[861px]:flex min-[861px]:[--shell-top:71px]', ownBar && 'min-[1100px]:[--shell-top:0px]')}>
      {open && <button type="button" aria-label="Close menu" tabIndex={-1} onClick={close} className="fixed inset-0 z-30 bg-veil min-[861px]:hidden" />}
      <aside
        ref={drawer}
        id="main-menu"
        className={cn(
          'side-theme fixed inset-y-0 left-0 z-30 flex h-dvh w-[264px] shrink-0 flex-col overflow-y-auto bg-side px-3 pt-5 pb-3.5 transition-[transform,visibility] duration-200',
          'min-[861px]:visible min-[861px]:sticky min-[861px]:top-0 min-[861px]:z-auto min-[861px]:w-[236px] min-[861px]:translate-x-0',
          !open && 'invisible -translate-x-full',
        )}
      >
        <div className="flex items-center gap-2.5 px-2.5 pb-[22px] text-[17px] font-semibold text-side-active">
          <Logo />
          STA PORTAL
        </div>
        {loading ? <div className="flex-1" /> : <MainMenu role={role} onNavigate={close} />}
        <div className="mt-3.5 flex items-center gap-[7px] border-t border-side-line px-1 pt-3.5">
          <Avatar name={user?.name ?? '?'} />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[13.5px] leading-tight font-semibold [overflow-wrap:anywhere] text-side-active">{user?.name}</p>
            {!loading && <p className="mt-0.5 text-[12px] leading-tight text-side-muted">{ROLE_LABEL[role]}</p>}
          </div>
          <Link href="/account" aria-label="Change password" title="Change password" onClick={close} className={iconButton}>
            <KeyRound aria-hidden strokeWidth={1.8} className="h-[18px] w-[18px]" />
          </Link>
          <button type="button" aria-label="Log out" title="Log out" onClick={logOut} className={iconButton}>
            <LogOut aria-hidden strokeWidth={1.8} className="h-[18px] w-[18px]" />
          </button>
        </div>
      </aside>
      {/* Banners sit in the content column, so they never push the full-height menu (and Log out) off the screen. */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className={cn('contents', ownBar && 'min-[1100px]:hidden')}>
          <TopBar role={role} menuOpen={open} onMenu={() => setOpen((v) => !v)} menuButton={menuButton} />
        </div>
        <div ref={banners}>
          <PushPrompt />
          <BackupBanner name={user?.name} />
        </div>
        <main className={cn('min-w-0 flex-1', !wide && 'w-full px-3.5 pt-[18px] pb-[60px] min-[861px]:px-8 min-[861px]:pt-[26px] min-[861px]:pb-[70px]')}>{children}</main>
      </div>
      {askLogout && (
        <Dialog title="Log out and end your shift?" onClose={() => setAskLogout(false)}>
          <p className="text-sm text-ink-2">Logging out ends your shift and releases the profiles you hold, so nobody is answering them until someone takes them.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAskLogout(false)}>
              Stay logged in
            </Button>
            <Button
              onClick={() => {
                setAskLogout(false);
                void logout();
              }}
            >
              Log out
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
