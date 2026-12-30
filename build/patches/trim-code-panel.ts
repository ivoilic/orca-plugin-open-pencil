import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/CodePanel.vue',
  edits: [
    {
      find: `  if (source.value === 'design-jsx') return code.value.noSelectionDesignJSX
`,
      replace: '',
    },
    {
      find: `function writeJSX() {
  composing.value = true
}
`,
      replace: '',
    },
    {
      find: 'const codeReadOnly = computed(() => readOnly.value || !resolveEditorProfile(store.state).edits)',
      replace: `const codeReadOnly = computed(
  () => readOnly.value || source.value === 'design-jsx' || !resolveEditorProfile(store.state).edits
)`,
    },
    {
      find: '{{ readOnly ? code.generatedReadOnly : statusText }}',
      replace: "{{ readOnly || source === 'design-jsx' ? code.generatedReadOnly : statusText }}",
    },
    {
      find: `      <template v-if="source === 'design-jsx'" #action>
        <AppButton color="neutral" variant="soft" size="xs" @click="writeJSX">
          <icon-lucide-pencil class="size-3" />
          {{ code.writeJSX }}
        </AppButton>
      </template>
`,
      replace: '',
    },
  ],
};
