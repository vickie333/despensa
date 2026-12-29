import type { ReactElement } from 'react';

/** Screen options that show our own buttons on the right of the native header. */
export function headerRightOptions(buttons: ReactElement) {
  return {
    headerRight: () => buttons,
    // iOS 26 draws a glass capsule behind header buttons, which clips our own round ones.
    unstable_headerRightItems: () => [{ type: 'custom' as const, element: buttons, hidesSharedBackground: true }],
  };
}
