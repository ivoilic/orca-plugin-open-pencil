import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/brand/BrandMark.vue',
  edits: [
    {
      find: "import type { BrandMarkProps } from './types'\n",
      replace: `import appIcon from '../../../public/brand/app-icon.svg?url'
import markDark from '../../../public/brand/mark-dark.svg?url'
import markMicroDark from '../../../public/brand/mark-micro-dark.svg?url'
import markMicro from '../../../public/brand/mark-micro.svg?url'
import markMonoDark from '../../../public/brand/mark-mono-dark.svg?url'
import markMono from '../../../public/brand/mark-mono.svg?url'
import mark from '../../../public/brand/mark.svg?url'

import type { BrandMarkProps } from './types'
`,
    },
    {
      find: `const sources = {
  mark: 'mark',
  micro: 'mark-micro',
  mono: 'mark-mono',
  'app-icon': 'app-icon'
} as const
const source = computed(() => {
  // The ivory tile owns its background and always uses the light palette.
  const suffix = variant !== 'app-icon' && appearance === 'dark' ? '-dark' : ''
  return \`/brand/\${sources[variant]}\${suffix}.svg\`
})`,
      replace: `const sources = {
  mark: { light: mark, dark: markDark },
  micro: { light: markMicro, dark: markMicroDark },
  mono: { light: markMono, dark: markMonoDark },
  // The ivory tile owns its background and always uses the light palette.
  'app-icon': { light: appIcon, dark: appIcon }
} as const
const source = computed(() => sources[variant][appearance])`,
    },
  ],
};
