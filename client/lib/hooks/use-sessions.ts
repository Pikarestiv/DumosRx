import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { apiClient } from "@/lib/api/client";

export function useSessions() {
  return useQuery({
    ...queryKeys.account.sessions(),
    queryFn: () => apiClient.getSessions(),
  });
}

export function useRevokeSessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.revokeSession(id),
    onSuccess: () => {
      void queryClient.invalidateQueries(queryKeys.account.sessions());
    },
  });
}

export function useRenameSessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => apiClient.renameSession(id, name),
    onSuccess: () => {
      void queryClient.invalidateQueries(queryKeys.account.sessions());
    },
  });
}

export function useRevokeAllSessionsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiClient.revokeAllSessions(),
    onSuccess: () => {
      void queryClient.invalidateQueries(queryKeys.account.sessions());
    },
  });
}

export function useGenerateRelinkCodeMutation() {
  return useMutation({
    mutationFn: (storeId: string) => apiClient.generateRelinkCode(storeId),
  });
}
