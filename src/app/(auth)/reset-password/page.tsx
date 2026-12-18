import { AuthCard } from '@/components/auth/auth-card';
import { TokenPasswordForm } from '@/components/auth/token-password-form';

export default function ResetPasswordPage() {
  return (
    <AuthCard>
    <TokenPasswordForm
      path="/auth/password-reset/confirm"
      title="Choose a new password"
      submitLabel="Save password"
      doneMessage="Your password is changed. Log in with the new one."
      retry={{ href: '/forgot-password', label: 'Get a new reset link' }}
    />
    </AuthCard>
  );
}
