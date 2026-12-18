import { useEffect } from 'react';
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import api from '../services/api';
import { firebaseAuth, firebaseDb } from '../services/firebase';
import { normalizeRole } from '../services/authRoles';
import { useAuthStore } from '../store/useAuthStore';

export interface ProjectRecord {
  id: string | number;
  name: string;
  description: string;
  status: string;
  priority: string;
  budget: number;
  spent: number;
  deadline: string;
  isFavorite: boolean;
  colorLabel?: string;
  membersCount?: number;
  ownerId?: number;
  ownerUid?: string;
  memberUids?: string[];
  organizationId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export const projectsQueryKey = (uid: string | number | null | undefined, orgId: string | null | undefined) =>
  ['projects', String(uid || ''), String(orgId || '')] as const;

export function upsertProjectInCache(
  queryClient: QueryClient,
  uid: string | number | null | undefined,
  orgId: string | null | undefined,
  project: ProjectRecord
) {
  if (!uid || !orgId || !project?.id) return;
  const key = projectsQueryKey(uid, orgId);
  queryClient.setQueryData<ProjectRecord[]>(key, (previous = []) => [
    project,
    ...previous.filter((p) => String(p.id) !== String(project.id)),
  ]);
}

export function removeProjectFromCache(
  queryClient: QueryClient,
  uid: string | number | null | undefined,
  orgId: string | null | undefined,
  projectId: string | number
) {
  if (!uid || !orgId) return;
  const key = projectsQueryKey(uid, orgId);
  queryClient.setQueryData<ProjectRecord[]>(key, (previous = []) =>
    previous.filter((p) => String(p.id) !== String(projectId))
  );
}

export function useProjectsQuery() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const activeOrganizationId = useAuthStore((s) => s.activeOrganizationId);
  const activeOrgRole = useAuthStore((s) => s.activeOrgRole);
  const orgMemberships = useAuthStore((s) => s.orgMemberships);

  const verifiedUid = String((user as any)?.firebaseUid || user?.uid || user?.id || '');
  const verifiedOrgId = String(activeOrganizationId || user?.organizationId || '').trim();
  const membership = orgMemberships.find((m) => m.organizationId === verifiedOrgId);
  const isMembershipValid =
    !membership ||
    ((membership as any).active !== false && String(membership.status || 'active').toLowerCase() === 'active');

  const canFetchProjects = Boolean(token && user && verifiedUid && verifiedOrgId && isMembershipValid);
  const key = projectsQueryKey(verifiedUid, verifiedOrgId);

  const result = useQuery<ProjectRecord[]>({
    queryKey: key,
    enabled: canFetchProjects,
    staleTime: 30_000,
    gcTime: 10 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const response = await api.get('/api/projects');
      if (!Array.isArray(response.data)) {
        throw new Error('Invalid projects response from server');
      }
      return response.data;
    },
  });

  // Scoped Firestore realtime listener for instant multi-device sync
  useEffect(() => {
    const fbUid = firebaseAuth?.currentUser?.uid;
    if (!canFetchProjects || !firebaseDb || !fbUid || !verifiedOrgId) return;

    const effectiveRole = normalizeRole(activeOrgRole || user?.role);
    const projectsQuery = query(
      collection(firebaseDb, 'projects'),
      where('organizationId', '==', verifiedOrgId)
    );

    const unsubscribe = onSnapshot(
      projectsQuery,
      (snapshot) => {
        const docs: ProjectRecord[] = [];
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data() || {};
          const userEmail = String(user?.email || '').trim().toLowerCase();
          const isAccessible =
            effectiveRole === 'ROLE_ADMIN' ||
            String(raw.ownerUid || '') === fbUid ||
            (userEmail !== '' && String((raw as any).owner?.email || '').trim().toLowerCase() === userEmail) ||
            (user?.id !== undefined && Number(raw.ownerId) === Number(user.id)) ||
            (Array.isArray(raw.memberUids) && raw.memberUids.map(String).includes(fbUid));

          if (isAccessible) {
            const createdAt = raw.createdAt?.toDate
              ? raw.createdAt.toDate().toISOString()
              : typeof raw.createdAt === 'string'
                ? raw.createdAt
                : new Date(0).toISOString();
            docs.push({
              ...(raw as ProjectRecord),
              id: docSnap.id,
              createdAt,
            });
          }
        });

        docs.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        queryClient.setQueryData<ProjectRecord[]>(key, docs);
      },
      () => {
        // Fallback silently to API query when Firestore client auth is unavailable (e.g. local JWT mode)
      }
    );

    return () => unsubscribe();
  }, [canFetchProjects, verifiedOrgId, activeOrgRole, user?.id, user?.role, queryClient, verifiedUid]);

  // Android / browser foreground & reconnect revalidation
  useEffect(() => {
    if (!canFetchProjects) return;
    const revalidate = () => {
      if (document.visibilityState === 'visible') {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    };
    const onOnline = () => {
      void queryClient.invalidateQueries({ queryKey: key });
    };
    document.addEventListener('visibilitychange', revalidate);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', revalidate);
      window.removeEventListener('online', onOnline);
    };
  }, [canFetchProjects, queryClient, verifiedUid, verifiedOrgId]);

  return {
    projects: result.data ?? [],
    isInitialLoading: result.isLoading && !result.data,
    isFetching: result.isFetching,
    isError: result.isError,
    error: result.error,
    refetch: result.refetch,
    canFetchProjects,
    verifiedUid,
    verifiedOrgId,
  };
}
