import { useEffect, useState } from 'react';
import { App, Avatar, Button, Input, Modal, Select } from 'antd';
import { Search, Trash2, UserPlus, UsersRound } from 'lucide-react';

import type { PublicId } from '@/shared/ids';
import type {
  AssignableDocumentRole,
  DocumentMember,
  FolderMember,
  PublicUserProfile,
} from '@/shared/types';
import { api } from '../api/client';

const ROLE_OPTIONS: Array<{ value: AssignableDocumentRole; label: string }> = [
  { value: 'editor', label: '可编辑' },
  { value: 'commenter', label: '可评论' },
  { value: 'viewer', label: '仅查看' },
];

export default function DocumentMembersModal({
  target,
  open,
  onClose,
}: {
  target:
    | { kind: 'document'; id: PublicId; name: string }
    | { kind: 'folder'; id: PublicId; name: string };
  open: boolean;
  onClose: () => void;
}) {
  const { message, modal } = App.useApp();
  const [items, setItems] = useState<Array<DocumentMember | FolderMember>>([]);
  const [loading, setLoading] = useState(false);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<AssignableDocumentRole>('viewer');
  const [lookup, setLookup] = useState<PublicUserProfile | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busyUsername, setBusyUsername] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    const request =
      target.kind === 'folder'
        ? api.listFolderMembers(target.id, { signal: controller.signal })
        : api.listDocumentMembers(target.id, { signal: controller.signal });
    request
      .then(({ items: nextItems }) => setItems(nextItems))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          message.error(error instanceof Error ? error.message : '成员加载失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [message, open, target.id, target.kind]);

  const findUser = async () => {
    const value = username.trim();
    if (!value || lookingUp) return;
    setLookingUp(true);
    try {
      const result = await api.lookupUser(value);
      setLookup(result.user);
      if (!result.user) message.warning('没有找到这个账号');
    } catch (error) {
      setLookup(null);
      message.error(error instanceof Error ? error.message : '账号查询失败');
    } finally {
      setLookingUp(false);
    }
  };

  const addMember = async () => {
    const targetUsername = lookup?.username ?? username.trim();
    if (!targetUsername || adding) return;
    setAdding(true);
    try {
      const member =
        target.kind === 'folder'
          ? await api.addFolderMember(target.id, { username: targetUsername, role })
          : await api.addDocumentMember(target.id, { username: targetUsername, role });
      setItems((current) => [...current, member]);
      setUsername('');
      setLookup(null);
      setRole('viewer');
      message.success('成员已添加');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '成员添加失败');
    } finally {
      setAdding(false);
    }
  };

  const changeRole = async (member: DocumentMember, nextRole: AssignableDocumentRole) => {
    if (busyUsername) return;
    setBusyUsername(member.user.username);
    try {
      const updated =
        target.kind === 'folder'
          ? await api.updateFolderMemberRole(target.id, member.user.username, nextRole)
          : await api.updateDocumentMemberRole(target.id, member.user.username, nextRole);
      setItems((current) =>
        current.map((item) => (item.user.username === updated.user.username ? updated : item)),
      );
      message.success('权限已更新');
    } catch (error) {
      message.error(error instanceof Error ? error.message : '权限更新失败');
    } finally {
      setBusyUsername(null);
    }
  };

  const removeMember = (member: DocumentMember) => {
    if (busyUsername) return;
    modal.confirm({
      title: `移除 ${member.user.name}？`,
      content:
        target.kind === 'folder'
          ? '移除后，对方会立即失去这个分组及其后代内容的访问权限。'
          : '移除后，对方会立即失去这篇文档的访问权限。',
      okText: '移除成员',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setBusyUsername(member.user.username);
        try {
          if (target.kind === 'folder') {
            await api.removeFolderMember(target.id, member.user.username);
          } else {
            await api.removeDocumentMember(target.id, member.user.username);
          }
          setItems((current) =>
            current.filter((item) => item.user.username !== member.user.username),
          );
          message.success('成员已移除');
        } catch (error) {
          message.error(error instanceof Error ? error.message : '移除成员失败');
        } finally {
          setBusyUsername(null);
        }
      },
    });
  };

  return (
    <Modal
      open={open}
      title={
        <span className="swan-members-title">
          <UsersRound className="swan-icon-tone-blue" aria-hidden="true" size={18} />
          {target.kind === 'folder' ? '分组共享' : '文档成员'}
        </span>
      }
      width={620}
      centered
      footer={null}
      destroyOnHidden
      className="swan-safe-modal swan-members-modal"
      onCancel={onClose}
    >
      <div className="swan-members-shell">
        <div className="swan-members-invite">
          <div className="swan-members-invite-copy">
            <strong>添加已注册账号</strong>
            <span>
              {target.kind === 'folder'
                ? `成员会继承「${target.name}」及其后代内容的访问权限。`
                : '成员会立即获得访问权限，不会发送邮件邀请。'}
            </span>
          </div>
          <div className="swan-members-invite-row">
            <Input
              value={username}
              prefix={<Search aria-hidden="true" size={15} strokeWidth={1.8} />}
              placeholder="输入账号名"
              onChange={(event) => {
                setUsername(event.target.value);
                setLookup(null);
              }}
              onBlur={() => {
                if (username.trim() && !lookup) void findUser();
              }}
              onPressEnter={() => void (lookup ? addMember() : findUser())}
            />
            <Select
              value={role}
              options={ROLE_OPTIONS}
              popupMatchSelectWidth={false}
              onChange={setRole}
            />
            <Button
              type="primary"
              loading={adding || lookingUp}
              disabled={!username.trim()}
              icon={<UserPlus aria-hidden="true" size={15} strokeWidth={1.8} />}
              onClick={() => void (lookup ? addMember() : findUser())}
            >
              {lookup ? '添加' : '查找'}
            </Button>
          </div>
          {lookup && (
            <div className="swan-members-lookup">
              <Avatar src={lookup.avatarUrl || undefined} size={28}>
                {lookup.name.slice(0, 1)}
              </Avatar>
              <span>
                <strong>{lookup.name}</strong>
                <small>@{lookup.username}</small>
              </span>
            </div>
          )}
        </div>

        <div className="swan-members-list" aria-busy={loading || undefined}>
          {loading ? (
            <div className="swan-members-state">正在加载成员…</div>
          ) : (
            items.map((member) => {
              const owner = member.role === 'owner';
              return (
                <div className="swan-member-row" key={member.user.username}>
                  <Avatar src={member.user.avatarUrl || undefined} size={34}>
                    {member.user.name.slice(0, 1)}
                  </Avatar>
                  <span className="swan-member-copy">
                    <strong>{member.user.name}</strong>
                    <small>@{member.user.username}</small>
                  </span>
                  {owner ? (
                    <span className="swan-member-owner">所有者</span>
                  ) : (
                    <>
                      <Select
                        size="small"
                        value={member.role as AssignableDocumentRole}
                        options={ROLE_OPTIONS}
                        loading={busyUsername === member.user.username}
                        disabled={busyUsername !== null}
                        popupMatchSelectWidth={false}
                        onChange={(nextRole) => void changeRole(member, nextRole)}
                      />
                      <Button
                        danger
                        type="text"
                        size="small"
                        loading={busyUsername === member.user.username}
                        icon={
                          <Trash2
                            className="swan-icon-tone-danger"
                            aria-hidden="true"
                            size={15}
                            strokeWidth={1.8}
                          />
                        }
                        aria-label={`移除 ${member.user.name}`}
                        onClick={() => removeMember(member)}
                      />
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
