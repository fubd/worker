import { AVATAR_VARIANT_SIZES, type AvatarVariantSize } from '@/shared/avatar';

const MAX_VARIANT_FILE_SIZE = 512 * 1024;

interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AvatarVariantFile {
  size: AvatarVariantSize;
  file: File;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('无法读取这张图片'));
    image.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('头像暂时无法处理，请换一张图片再试'));
      },
      type,
      quality,
    );
  });
}

async function renderVariant(
  image: HTMLImageElement,
  crop: CropArea,
  size: AvatarVariantSize,
  type: string,
  quality: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('这张图片暂时无法处理，请换一张再试');

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, size, size);
  return canvasToBlob(canvas, type, quality);
}

export async function createAvatarVariantFiles(
  imageSrc: string,
  crop: CropArea,
): Promise<AvatarVariantFile[]> {
  const image = await loadImage(imageSrc);
  const webpBlobs = await Promise.all(
    AVATAR_VARIANT_SIZES.map((size) => renderVariant(image, crop, size, 'image/webp', 0.84)),
  );

  const useWebp = webpBlobs.every((blob) => blob.type === 'image/webp');
  const blobs = useWebp
    ? webpBlobs
    : await Promise.all(
        AVATAR_VARIANT_SIZES.map((size) => renderVariant(image, crop, size, 'image/jpeg', 0.86)),
      );
  const extension = useWebp ? 'webp' : 'jpg';

  return AVATAR_VARIANT_SIZES.map((size, index) => {
    const blob = blobs[index];
    if (!blob) throw new Error('头像暂时无法处理，请换一张图片再试');
    if (blob.size > MAX_VARIANT_FILE_SIZE) {
      throw new Error('头像文件仍然过大，请换一张图片再试');
    }
    return {
      size,
      file: new File([blob], `avatar-${size}.${extension}`, { type: blob.type }),
    };
  });
}
