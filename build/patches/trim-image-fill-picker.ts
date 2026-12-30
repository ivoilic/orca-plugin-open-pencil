import type { Patch } from '../scripts/patches.ts';

export const patch: Patch = {
  file: 'src/components/fill-picker/ImageFillPicker.vue',
  edits: [
    {
      find: `import type { StockPhotoResult } from '@open-pencil/core/tools'
`,
      replace: '',
    },
    {
      find: `import { downloadPhoto } from '@/app/editor/photos/download'
`,
      replace: '',
    },
    {
      find: `import type { PhotoService } from '@/app/editor/photos/search'
`,
      replace: '',
    },
    {
      find: `import { toast } from '@/app/shell/ui'
`,
      replace: '',
    },
    {
      find: `import PhotoPicker from '@/components/photo-picker/PhotoPicker.vue'
`,
      replace: '',
    },
    {
      find: `async function fillWithPhoto(photo: StockPhotoResult, service: PhotoService) {
  try {
    fillWith((await downloadPhoto(service, photo)).bytes)
  } catch {
    toast.error(pickerMessages.value.insertPhotoFailed)
  }
}

`,
      replace: '',
    },
    {
      find: `        <PhotoPicker :heading="pickerMessages.stockPhoto" @select="fillWithPhoto">
          <template #trigger>
            <AppButton
              size="sm"
              variant="outline"
              class="w-32 bg-panel"
              data-test-id="fill-picker-stock-photo"
            >
              <template #leading><icon-lucide-image-plus class="size-3" /></template>
              {{ pickerMessages.stockPhoto }}
            </AppButton>
          </template>
        </PhotoPicker>
`,
      replace: '',
    },
  ],
};
