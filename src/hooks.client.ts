import { config } from 'zod/v4/core';

// Use the interpreter without Zod probing Function() under the script policy.
config({ jitless: true });
