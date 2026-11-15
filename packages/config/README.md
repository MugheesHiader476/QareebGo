# @qareebgo/config

Shared code-style presets for every QareebGo package (roadmap task 0.3).

| Preset                                   | Use it from                             |
| ---------------------------------------- | --------------------------------------- |
| `@qareebgo/config/eslint/base`           | Library packages (`packages/*`)         |
| `@qareebgo/config/eslint/node`           | API / worker (`apps/api`)               |
| `@qareebgo/config/eslint/next`           | Next.js apps (`apps/admin`, `apps/web`) |
| `@qareebgo/config/prettier`              | Root `prettier.config.mjs` (whole repo) |
| `@qareebgo/config/tsconfig/library.json` | Library packages built with tsup        |
| `@qareebgo/config/tsconfig/node.json`    | API / worker                            |
| `@qareebgo/config/tsconfig/nextjs.json`  | Next.js apps                            |

The mobile app (task 1.10) uses Expo's own ESLint config (`eslint-config-expo`) plus `sharedRules`
from `eslint/base.mjs`, and extends `expo/tsconfig.base` — Expo needs its own settings.

Example `eslint.config.mjs`:

```js
import config from '@qareebgo/config/eslint/base';
export default config;
```
