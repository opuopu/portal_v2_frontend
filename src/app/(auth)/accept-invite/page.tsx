import { AuthCard } from '@/components/auth/auth-card';
import { TokenPasswordForm } from '@/components/auth/token-password-form';

export default function AcceptInvitePage() {
  return (
    <AuthCard>
    <TokenPasswordForm
      path="/invites/accept"
      title="Welcome. Set your password"
      submitLabel="Set password"
      doneMessage="Your password is set. You can log in now."
      retry={{ href: '/login', label: 'Ask the person who invited you for a new link' }}
    />
    </AuthCard>
  );
}
