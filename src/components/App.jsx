import { AuthGate } from './AuthGate';

// Shared state (make-shared-state-hook, see src/state/sharedState.js) needs no
// provider, so the app is just its shell.
export function App() {
  return <AuthGate />;
}
