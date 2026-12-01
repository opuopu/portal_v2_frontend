'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Field } from '@/components/auth/field';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import { errorText, useDesignations, type OrgUnitNode } from '@/lib/org/org';
import { SelectField } from './select-field';

type Errors = Partial<Record<'fullName' | 'email' | 'employeeId' | 'unitId' | 'designationId', string>>;

export function InviteForm({ units }: { units: OrgUnitNode[] }) {
  const manageable = units.filter((u) => u.canManage && u.isActive);
  const designations = useDesignations();
  const queryClient = useQueryClient();
  const [v, setV] = useState({ fullName: '', email: '', employeeId: '', unitId: '', designationId: '' });
  const [errors, setErrors] = useState<Errors>({});
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));

  const invite = useMutation({
    mutationFn: () =>
      api.request('/invites', {
        method: 'POST',
        body: { ...v, fullName: v.fullName.trim(), email: v.email.trim(), employeeId: v.employeeId.trim() },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['org-tree'] }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Errors = {};
    if (!v.fullName.trim()) next.fullName = 'Enter their full name.';
    if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) next.email = 'Enter a work email, like name@company.com.';
    if (!v.employeeId.trim()) next.employeeId = 'Enter their employee ID.';
    if (!v.unitId) next.unitId = 'Pick the team they join.';
    if (!v.designationId) next.designationId = 'Pick a designation.';
    setErrors(next);
    if (Object.keys(next).length === 0) invite.mutate();
  };

  if (invite.isSuccess) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm">
          Invite sent to {v.email.trim()}. The link works for 48 hours.
        </p>
        <Button
          variant="outline"
          onClick={() => {
            invite.reset();
            setV((p) => ({ ...p, fullName: '', email: '', employeeId: '' }));
          }}
        >
          Invite another
        </Button>
      </div>
    );
  }

  if (manageable.length === 0) {
    return <p className="text-muted-foreground">You do not manage a unit, so you cannot invite anyone. Ask your Head.</p>;
  }

  // A 409 means the email or employee ID is taken; show it at the employee ID field.
  const serverError = invite.isError ? errorText(invite.error) : undefined;
  const conflict = invite.error instanceof ApiError && invite.error.status === 409;

  return (
    <form onSubmit={submit} noValidate className="max-w-md space-y-4">
      <Field id="fullName" label="Full name" value={v.fullName} onChange={set('fullName')} error={errors.fullName} autoComplete="off" />
      <Field id="email" type="email" label="Email" value={v.email} onChange={set('email')} error={errors.email} autoComplete="off" />
      <Field
        id="employeeId"
        label="Employee ID"
        value={v.employeeId}
        onChange={set('employeeId')}
        error={errors.employeeId ?? (conflict ? serverError : undefined)}
        autoComplete="off"
      />
      <SelectField
        id="unitId"
        label="Team"
        placeholder="Choose a team"
        value={v.unitId}
        onChange={set('unitId')}
        error={errors.unitId}
        options={manageable.map((u) => ({ value: u.id, label: u.name }))}
      />
      <SelectField
        id="designationId"
        label="Designation"
        placeholder="Choose a designation"
        value={v.designationId}
        onChange={set('designationId')}
        error={errors.designationId}
        options={(designations.data ?? []).map((d) => ({ value: d.id, label: d.name }))}
      />
      {serverError && !conflict && (
        <p role="alert" className="text-[13px] text-late-text">
          {serverError}
        </p>
      )}
      <Button type="submit" disabled={invite.isPending}>
        {invite.isPending ? 'Sending…' : 'Send invite'}
      </Button>
    </form>
  );
}
