import { util } from '@kit.ArkTS';
import { fileIo } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { LedgerError } from '../core/LedgerCore';

// A one-shot picker grant only. Re-encode pixels to strip EXIF/GPS and
// never copy the identity file into the workspace drive, drafts or cache.
export async function chooseIdentity(active: () => boolean): Promise<string> {
  const picker = new photoAccessHelper.PhotoViewPicker();
  const result = await picker.select({ MIMEType: photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE, maxSelectNumber: 1 });
  if (!active() || !result.photoUris.length) return '';
  const file = await fileIo.open(result.photoUris[0], fileIo.OpenMode.READ_ONLY);
  try {
    const source = image.createImageSource(file.fd);
    try {
      const info = await source.getImageInfo();
      const scale = Math.min(1, 1920 / Math.max(info.size.width, info.size.height));
      const pixels = await source.createPixelMap({ desiredSize: {
        width: Math.max(1, Math.round(info.size.width * scale)), height: Math.max(1, Math.round(info.size.height * scale))
      } });
      try {
        const packer = image.createImagePacker();
        try {
          for (const quality of [89, 76, 62]) {
            if (!active()) return '';
            const jpg = await packer.packToData(pixels, { format: 'image/jpeg', quality: quality, needsPackProperties: false, needsPackGPS: false });
            if (jpg.byteLength <= 1536 * 1024 && active()) {
              return 'data:image/jpeg;base64,' + new util.Base64Helper().encodeToStringSync(new Uint8Array(jpg));
            }
          }
          throw new LedgerError('照片仍大于 1.5 MB，请裁去多余背景后重选。');
        } finally { await packer.release(); }
      } finally { await pixels.release(); }
    } finally { await source.release(); }
  } finally { await fileIo.close(file); }
}
