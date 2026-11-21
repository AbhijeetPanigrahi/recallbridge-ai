'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  type AuthUser,
  fetchCurrentUser,
  loginWithGoogle,
  loginWithDemo,
  switchUserRole,
  logout as apiLogout,
  getAuthToken,
  getCachedUser,
} from '@/lib/api';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with';
              shape?: 'rectangular' | 'pill' | 'circle';
              width?: number;
            }
          ) => void;
          prompt: () => void;
        };
      };
    };
  }
}

type AuthContextType = {
  user: AuthUser | null;
  loading: boolean;
  loginGoogle: (idToken: string, role?: string) => Promise<void>;
  loginDemoUser: (role?: 'primary_user' | 'caregiver', name?: string, email?: string) => Promise<void>;
  switchRole: (role: 'primary_user' | 'caregiver') => Promise<void>;
  logout: () => void;
  showLoginModal: boolean;
  setShowLoginModal: (show: boolean) => void;
};

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  loginGoogle: async () => {},
  loginDemoUser: async () => {},
  switchRole: async () => {},
  logout: () => {},
  showLoginModal: false,
  setShowLoginModal: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getCachedUser());
  const [loading, setLoading] = useState(true);
  const [showLoginModal, setShowLoginModal] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const token = getAuthToken();
      if (token) {
        const u = await fetchCurrentUser();
        setUser(u);
      } else {
        setUser(null);
      }
    } catch {
      // If token expired or network issue, maintain cached user or null
      const cached = getCachedUser();
      if (!cached) setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // Load Google Identity Services script
  useEffect(() => {
    const existingScript = document.getElementById('google-jssdk');
    if (!existingScript) {
      const script = document.createElement('script');
      script.id = 'google-jssdk';
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.body.appendChild(script);
    }
  }, []);

  const loginGoogle = async (idToken: string, role: string = 'primary_user') => {
    setLoading(true);
    try {
      const resp = await loginWithGoogle(idToken, role);
      setUser(resp.user);
      setShowLoginModal(false);
    } finally {
      setLoading(false);
    }
  };

  const loginDemoUser = async (role: 'primary_user' | 'caregiver' = 'primary_user', name = 'Demo User', email = 'demo@recallbridge.local') => {
    setLoading(true);
    try {
      const resp = await loginWithDemo(role, name, email);
      setUser(resp.user);
      setShowLoginModal(false);
    } finally {
      setLoading(false);
    }
  };

  const switchRole = async (role: 'primary_user' | 'caregiver') => {
    const resp = await switchUserRole(role);
    setUser(resp.user);
  };

  const logout = () => {
    apiLogout();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        loginGoogle,
        loginDemoUser,
        switchRole,
        logout,
        showLoginModal,
        setShowLoginModal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
