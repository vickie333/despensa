/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories must use require */
import 'react-native-gesture-handler/jestSetup';

/**
 * Reanimated 4 / Worklets need their native runtime, which Jest doesn't have.
 * Components only use a small part of the API, so it is replaced by plain
 * React Native: animations jump straight to their end value.
 */
jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  const builder = { duration: () => builder, delay: () => builder };
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (value: unknown) => ({ value }),
    useAnimatedStyle: (factory: () => object) => factory(),
    withTiming: (value: unknown) => value,
    FadeIn: builder,
  };
});

/** Swipe gestures are covered by the Maestro flow; here the actions render inline. */
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const React = require('react');
  const Swipeable = React.forwardRef(
    (
      props: { children: React.ReactNode; renderLeftActions?: () => React.ReactNode; renderRightActions?: () => React.ReactNode },
      ref: React.Ref<unknown>,
    ) => {
      React.useImperativeHandle(ref, () => ({ close: () => {}, openLeft: () => {}, openRight: () => {}, reset: () => {} }));
      return React.createElement(React.Fragment, null, props.renderLeftActions?.(), props.children, props.renderRightActions?.());
    },
  );
  Swipeable.displayName = 'MockSwipeable';
  return { __esModule: true, default: Swipeable };
});

jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);

/**
 * React Native Firebase needs its native modules, which Jest doesn't have. Only
 * src/sync/{firebase,firebase-session,firestore-remote,firebase-account}.ts import it. Their logic is
 * tested through firestore-mapping.ts and FakeRemote instead.
 */
jest.mock('@react-native-firebase/app', () => ({}));
jest.mock('@react-native-firebase/auth', () => ({}));
jest.mock('@react-native-firebase/firestore', () => ({}));

/** Native module too. Only src/account/google-identity.ts imports it. */
jest.mock('@react-native-google-signin/google-signin', () => ({}));
