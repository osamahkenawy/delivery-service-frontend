import { createContext } from 'react';

// Defined in its own module to avoid the circular-import TDZ that occurs
// when pages do `import { AuthContext } from '../App'` while App.jsx in
// turn imports those pages. Rollup/Vite production chunking re-orders the
// graph and surfaces the cycle as
//   "Cannot access 'AuthContext' before initialization".
// Keeping the context here breaks the cycle.
export const AuthContext = createContext(null);
