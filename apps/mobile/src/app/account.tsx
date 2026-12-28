import { useNetInfo } from '@react-native-community/netinfo';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';

import type { AccountEmails, AccountFailure, AccountProfile } from '@/account/account-types';
import {
  deleteNotice,
  DeletionView,
  differentAccountAlert,
  LinkedView,
  MergingView,
  ProgressView,
  signInNotice,
  SignInView,
  unsyncedAlert,
} from '@/components/account-views';
import { showAlert } from '@/components/show-alert';
import { useBlockAndroidBack } from '@/hooks/use-block-android-back';
import { useAppStore } from '@/state/store';

export default function AccountScreen() {
  const { state, busy } = useAppStore((s) => s.account);
  const isCombining = state === 'merging' && busy;
  useBlockAndroidBack(isCombining);
  useDismissDeletionFailureOnLeave();
  return (
    <>
      <Stack.Screen options={{ headerBackVisible: !isCombining, gestureEnabled: !isCombining }} />
      <AccountContent />
    </>
  );
}

/** A failed deletion stays on screen until the user retries or leaves. */
function useDismissDeletionFailureOnLeave() {
  useEffect(
    () => () => {
      const { account, dismissDeletionFailure } = useAppStore.getState();
      if (account.state === 'linked') void dismissDeletionFailure();
    },
    [],
  );
}

function AccountContent() {
  const { state, profile, busy, deletionFailed } = useAppStore((s) => s.account);
  const retryAccount = useAppStore((s) => s.retryAccount);

  // One branch for both, so `Deletion` stays mounted when a retry moves between the two states.
  if (state === 'deleting' || (state === 'linked' && deletionFailed)) return <Deletion />;
  if (state === 'linked') return <Linked profile={profile} />;
  if (state === 'merging') return <MergingView attemptFailed={!busy} onRetry={() => void retryAccount()} />;
  if (state === 'leaving') return <ProgressView title="Signing out" />;
  return <SignIn state={state} />;
}

/** A deletion that is running, or one that stalled or failed. */
function Deletion() {
  const isDeletingAccount = useAppStore((s) => s.isDeletingAccount);
  const isDeletionRunning = useAppStore((s) => s.account.isDeletionRunning);
  const deleteAccount = useAppStore((s) => s.deleteAccount);
  const [failure, setFailure] = useState<AccountFailure | null>(null);

  const retry = async () => {
    setFailure(null);
    const result = await deleteAccount();
    if (!result.ok) setFailure(result.reason);
  };

  return (
    <DeletionView
      attemptFailed={!isDeletingAccount}
      notice={failure ? deleteNotice(failure) : null}
      stillRunning={isDeletionRunning}
      onRetry={() => void retry()}
    />
  );
}

/** Resolves false when the alert is cancelled or dismissed, so the sign-in always ends. */
function confirmCombine(emails: AccountEmails): Promise<boolean> {
  const { title, message } = differentAccountAlert(emails);
  return new Promise((resolve) => {
    showAlert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Combine', onPress: () => resolve(true) },
      ],
      // Android: lets Back or a tap outside close the alert, which counts as Cancel.
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Signs out, asking first when some changes would be lost. */
function useSignOut() {
  const signOut = useAppStore((s) => s.signOut);
  const [isSigningOut, setSigningOut] = useState(false);

  const leave = async (discardUnsynced: boolean) => {
    setSigningOut(true);
    const result = await signOut({ discardUnsynced });
    setSigningOut(false);
    if (result.status !== 'unsynced') return;

    const { title, message } = unsyncedAlert(result);
    showAlert(title, message, [
      { text: 'Stay signed in', style: 'cancel' },
      { text: 'Sign out anyway', style: 'destructive', onPress: () => void leave(true) },
    ]);
  };

  return { isSigningOut, requestSignOut: () => void leave(false) };
}

function SignIn({ state }: { state: 'guest' | 'connecting' | 'expired' }) {
  const signInWithGoogle = useAppStore((s) => s.signInWithGoogle);
  const hasStoredProfile = useAppStore((s) => s.account.profile !== null);
  const isBusy = useAppStore((s) => s.account.busy);
  const { isSigningOut, requestSignOut } = useSignOut();
  const [failure, setFailure] = useState<AccountFailure | null>(null);
  // `connecting` keeps the view the user started from. A screen opened during it has only
  // the stored profile to tell which one that was.
  const [variant, setVariant] = useState<'guest' | 'expired'>(hasStoredProfile ? 'expired' : 'guest');
  if (state !== 'connecting' && state !== variant) setVariant(state);

  const signIn = async () => {
    setFailure(null);
    const result = await signInWithGoogle({ confirmCombine });
    if (!result.ok) setFailure(result.reason);
  };

  return (
    <SignInView
      variant={variant}
      notice={failure ? signInNotice(failure) : null}
      loading={state === 'connecting'}
      onContinue={() => void signIn()}
      signOut={{ loading: isSigningOut, disabled: isBusy, onPress: requestSignOut }}
    />
  );
}

function Linked({ profile }: { profile: AccountProfile | null }) {
  const pantryCount = useAppStore((s) => s.pantry.length);
  const listCount = useAppStore((s) => s.shopping.length);
  const unsyncedCount = useAppStore((s) => s.sync.pending + s.sync.failed);
  const { isConnected } = useNetInfo();
  const { isSigningOut, requestSignOut } = useSignOut();

  return (
    <LinkedView
      profile={profile}
      pantryCount={pantryCount}
      listCount={listCount}
      unsyncedCount={unsyncedCount}
      online={isConnected !== false}
      signingOut={isSigningOut}
      onSignOut={requestSignOut}
      onDelete={() => router.push('/delete-account')}
    />
  );
}
