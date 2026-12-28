import { router, Stack } from 'expo-router';
import { useState } from 'react';

import type { AccountFailure } from '@/account/account-types';
import { DeleteAccountView, deleteNotice } from '@/components/account-views';
import { useBlockAndroidBack } from '@/hooks/use-block-android-back';
import { useAppStore } from '@/state/store';

export default function DeleteAccountScreen() {
  const pantryCount = useAppStore((s) => s.pantry.length);
  const listCount = useAppStore((s) => s.shopping.length);
  const deleteAccount = useAppStore((s) => s.deleteAccount);
  const [failure, setFailure] = useState<AccountFailure | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  // Leaving now would hide how the deletion ended.
  useBlockAndroidBack(isDeleting);

  const confirmDelete = async () => {
    setFailure(null);
    setDeleting(true);
    const result = await deleteAccount();
    setDeleting(false);
    if (result.ok) router.dismissTo('/');
    else setFailure(result.reason);
  };

  return (
    <>
      <Stack.Screen options={{ headerBackVisible: !isDeleting, gestureEnabled: !isDeleting }} />
      <DeleteAccountView
        pantryCount={pantryCount}
        listCount={listCount}
        notice={failure ? deleteNotice(failure) : null}
        deleting={isDeleting}
        onDelete={() => void confirmDelete()}
        onKeep={() => router.back()}
      />
    </>
  );
}
