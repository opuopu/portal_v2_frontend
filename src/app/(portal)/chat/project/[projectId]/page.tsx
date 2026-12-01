'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';

/** Opens a project's chat group from a project id, so the Issues sheet and My Projects can link to it. */
export default function ProjectGroupPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const group = useQuery({ queryKey: ['project-group', projectId], queryFn: () => api.request<{ id: string }>(`/conversations/project/${projectId}`), retry: false });
  useEffect(() => {
    if (group.data) router.replace(`/chat/${group.data.id}`);
  }, [group.data, router]);
  if (group.isError) {
    return (
      <div className="p-6">
        <p role="alert" className="text-[15px]">
          This project has no chat group you can open. It may not be created yet, or you are not a member.
        </p>
        <Link href="/chat" className="mt-3 inline-block underline underline-offset-4">
          Back to chats
        </Link>
      </div>
    );
  }
  return <p className="p-6 text-sm text-muted-foreground">Opening the group…</p>;
}
