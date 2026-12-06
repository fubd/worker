import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, Modal } from 'antd';
import { RotateCcw, Save } from 'lucide-react';
import Cropper, { type Area } from 'react-easy-crop';

import type { AuthUser } from '@/shared/types';
import { api } from '../api/client';
import { createAvatarVariantFiles } from '../image-variants';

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
      const avatarVariants = await createAvatarVariantFiles(imageSrc, croppedArea);
      const response = await api.uploadAccountAvatar(avatarVariants);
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
