import React, { createContext, useContext, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  useGetCurrentUser,
  getGetCurrentUserQueryKey,
  login as loginApi,
  logout as logoutApi,
  type CurrentUser,
  type LoginInput,
} from "@workspace/api-client-react";

export type { CurrentUser };
type LoginBody = LoginInput;

type AuthContextValue = {
  user: CurrentUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (body: LoginBody) => Promise<CurrentUser>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();

  const { data, isLoading } = useGetCurrentUser({
    query: {
      retry: false,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  });

  const user = data ?? null;

  const login = useCallback(
    async (body: LoginBody) => {
      const result = await loginApi(body);
      queryClient.setQueryData(getGetCurrentUserQueryKey(), result);
      return result;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } finally {
      queryClient.setQueryData(getGetCurrentUserQueryKey(), undefined);
      queryClient.clear();
      setLocation("/login");
    }
  }, [queryClient, setLocation]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
