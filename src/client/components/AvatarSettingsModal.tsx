import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Modal } from 'antd';
import { RotateCcw, Save } from 'lucide-react';
import Cropper, { type Area } from 'react-easy-crop';

import type { AuthUser } from '@/shared/types';
import { api } from '../api/client';

const OUTPUT_SIZE = 256;
const MAX_OUTPUT_SIZE = 512 * 1024;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('无法读取这张图片'));
    image.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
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

async function createAvatarFile(imageSrc: string, crop: Area): Promise<File> {
  const image = await loadImage(imageSrc);
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('这张图片暂时无法处理，请换一张再试');

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

  let blob = await canvasToBlob(canvas, 'image/webp', 0.84);
  let extension = 'webp';
  if (blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', 0.86);
    extension = 'jpg';
  }
  if (blob.size > MAX_OUTPUT_SIZE) throw new Error('头像文件仍然过大，请换一张图片再试');
  return new File([blob], `avatar.${extension}`, { type: blob.type });
}

export default function AvatarSettingsModal({
  file,
  user,
  onClose,
  onUpdated,
}: {
  file: File;
  user: AuthUser;
  onClose: () => void;
  onUpdated: (user: AuthUser) => void;
}) {
  const { message } = App.useApp();
  const imageSrc = useMemo(() => URL.createObjectURL(file), [file]);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedArea, setCroppedArea] = useState<Area | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => URL.revokeObjectURL(imageSrc), [imageSrc]);

  const saveAvatar = async () => {
    if (!croppedArea || saving) return;
    setSaving(true);
    setError(null);
    try {
      const avatarFile = await createAvatarFile(imageSrc, croppedArea);
      const response = await api.uploadAccountAvatar(avatarFile);
      onUpdated(response.user);
      message.success('头像已更新');
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : '头像上传失败');
    } finally {
      setSaving(false);
    }
  };

  const resetAvatar = async () => {
    if (resetting) return;
    setResetting(true);
    setError(null);
    try {
      const response = await api.resetAccountAvatar();
      onUpdated(response.user);
      message.success('已恢复默认头像');
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : '恢复默认头像失败');
    } finally {
      setResetting(false);
    }
  };

  const busy = saving || resetting;

  return (
    <Modal
      centered
      open
      title="设置头像"
      width={480}
      rootClassName="swan-avatar-modal swan-safe-modal"
      closable={!busy}
      keyboard={!busy}
      maskClosable={!busy}
      onCancel={onClose}
      footer={
        <div className="swan-avatar-modal-footer">
          {user.avatarSource === 'custom' ? (
            <Button
              type="text"
              icon={<RotateCcw aria-hidden="true" size={15} strokeWidth={1.8} />}
              loading={resetting}
              disabled={saving}
              onClick={() => void resetAvatar()}
            >
              恢复默认头像
            </Button>
          ) : (
            <span />
          )}
          <span className="swan-avatar-modal-actions">
            <Button disabled={busy} onClick={onClose}>
              取消
            </Button>
            <Button
              type="primary"
              icon={<Save aria-hidden="true" size={15} strokeWidth={1.8} />}
              loading={saving}
              disabled={!croppedArea || resetting}
              onClick={() => void saveAvatar()}
            >
              保存头像
            </Button>
          </span>
        </div>
      }
    >
      <p className="swan-avatar-modal-copy">拖动图片调整位置，滚动或使用滑块缩放。</p>
      <div className="swan-avatar-crop">
        <Cropper
          image={imageSrc}
          crop={crop}
          zoom={zoom}
          aspect={1}
          cropShape="round"
          showGrid={false}
          minZoom={1}
          maxZoom={3}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_, pixels) => setCroppedArea(pixels)}
        />
      </div>
      <div className="swan-avatar-zoom">
        <span>缩放</span>
        <input
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={zoom}
          aria-label="头像缩放"
          onChange={(event) => setZoom(Number(event.currentTarget.value))}
        />
        <output>{Math.round(zoom * 100)}%</output>
      </div>
      {error && <Alert type="error" showIcon title={error} className="swan-avatar-error" />}
    </Modal>
  );
}
