import { create } from 'zustand';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { unregisterPushToken } from './push';
import { getDeviceId } from './deviceId';

interface AuthState {
  session: Session | null;
  user: User | null;
  providerProfile: any | null;
  gender: string | null;
  initialized: boolean;
  setSession: (session: Session | null) => void;
  loadProfile: () => Promise<void>;
  setGender: (gender: string) => Promise<void>;
  initialize: () => Promise<void>;
  signOut: () => Promise<void>;
}

async function ensureProvider(userId: string, fullName: string): Promise<boolean> {
  const { error } = await supabase.rpc('ensure_provider_account', {
    p_full_name: fullName,
    p_category_id: 2,
  });
  if (error) {
    console.warn('Erro ao garantir perfil do mestre:', error.message);
    return false;
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle();

  return profile?.role === 'provider';
}

async function ensureReferral(userId: string, code: string | null | undefined) {
  const referralCode = String(code || '').trim().toUpperCase();
  if (!referralCode) return;

  const { data: referrer } = await supabase
    .from('profiles')
    .select('id')
    .eq('referral_code', referralCode)
    .maybeSingle();

  if (!referrer?.id || referrer.id === userId) return;

  await supabase
    .from('referrals')
    .upsert(
      { referrer_id: referrer.id, referred_id: userId },
      { onConflict: 'referred_id', ignoreDuplicates: true }
    );

  await supabase.from('profiles').update({ referred_by: referrer.id }).eq('id', userId);
}

async function ensureTermsAcceptance(userId: string, metadata: any) {
  const versionId = Number(metadata?.terms_version_id);
  if (!Number.isFinite(versionId) || versionId <= 0) return;
  await supabase.from('terms_acceptances').upsert(
    {
      profile_id: userId,
      terms_version_id: versionId,
      email_opt_in: Boolean(metadata?.email_opt_in),
    },
    { onConflict: 'profile_id,terms_version_id', ignoreDuplicates: true }
  );
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  user: null,
  providerProfile: null,
  gender: null,
  initialized: false,
  setSession: (session) => {
    set({ session, user: session?.user || null });
    get().loadProfile();
  },
  loadProfile: async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const authUser = session?.user;
      if (!authUser?.id) {
        set({ providerProfile: null, gender: null });
        return;
      }
      const fullName = String(
        authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'Mestre'
      );
      const isProvider = await ensureProvider(authUser.id, fullName);
      if (!isProvider) {
        set({ providerProfile: null, gender: null });
        return;
      }
      await ensureReferral(authUser.id, authUser.user_metadata?.referral_code);
      await ensureTermsAcceptance(authUser.id, authUser.user_metadata);
      const { data: provider } = await supabase
        .from('provider_profiles')
        .select('*, categories:primary_category_id(id, name, slug)')
        .eq('profile_id', authUser.id)
        .maybeSingle();
      const { data: profRow } = await supabase
        .from('profiles')
        .select('gender')
        .eq('id', authUser.id)
        .maybeSingle();
      set({ providerProfile: provider || null, gender: (profRow as any)?.gender || null });
    } catch (e) {
      console.warn('Erro ao carregar perfil do mestre:', e);
      set({ providerProfile: null });
    }
  },
  setGender: async (gender: string) => {
    const userId = get().user?.id;
    if (!userId) return;
    const { error } = await supabase.from('profiles').update({ gender }).eq('id', userId);
    if (error) throw error;
    set({ gender });
  },
  initialize: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    set({ session, user: session?.user || null, initialized: true });
    await get().loadProfile();
    supabase.auth.onAuthStateChange(async (_event, session) => {
      set({ session, user: session?.user || null });
      await get().loadProfile();
    });
  },
  signOut: async () => {
    try {
      const providerId = get().providerProfile?.profile_id;
      if (providerId) {
        const deviceId = await getDeviceId();
        await supabase.rpc('provider_release_device', {
          p_provider: providerId,
          p_device_id: deviceId,
          // Terminar sessão não desliga o mestre: só o botão Online o faz.
          p_go_offline: false,
        });
      }
    } catch (e) {
      console.warn('Erro ao libertar dispositivo:', e);
    }
    await unregisterPushToken();
    await supabase.auth.signOut();
    set({ session: null, user: null, providerProfile: null, gender: null });
  },
}));
