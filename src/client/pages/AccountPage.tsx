import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Form, Input, Progress } from 'antd';
import {
  ArrowLeft,
  AtSign,
  BellRing,
  Camera,
  CheckCircle2,
  Cloud,
  Database,
  HardDrive,
  KeyRound,
  LockKeyhole,
  LogOut,
  Mail,
  RotateCcw,
  Save,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { Link, useOutletContext } from 'react-router';

import { BRAND } from '@/shared/brand';
import { AVATAR_INPUT_BYTES_LIMIT, DISPLAY_NAME_MAX_LENGTH } from '@/shared/limits';
import type { AccountSummaryResponse, AuthUser } from '@/shared/types';
import { api, ApiError } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { invalidateDocsRouteCache } from '../docs-loader';
import { BrandMark } from '../components/BrandMark';
import { GithubIcon, GoogleIcon } from '../components/BrandIcons';
import { UserAvatar } from '../components/UserAvatar';
import { NotificationSettingsPanel } from '../components/sidebar/NotificationSettingsPanel';
import { errorMessage } from '../errors';
import { formatBytes } from '../format';
import { restoreLocationHash } from '../hash-navigation';
import type { WorkspaceOutletContext } from '../layouts/workspace-context';

const AvatarSettingsModal = lazy(
  () => import(/* webpackChunkName: "avatar-settings" */ '../components/AvatarSettingsModal'),
);
const AVATAR_INPUT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ACCOUNT_SECTIONS = [
  { id: 'profile', label: '个人资料' },
  { id: 'security', label: '登录与安全' },
  { id: 'notifications', label: '通知设置' },
  { id: 'usage', label: '存储与使用情况' },
  { id: 'recovery', label: '账号恢复' },
] as const;

interface ProfileValues {
  displayName: string;
}

function accountLabel(user: AuthUser): string {
  if (user.username) return `@${user.username}`;
  return user.email ?? '未绑定邮箱';
}

function loginMethodCount(user: AuthUser): number {
  return Number(user.hasPassword) + user.linkedProviders.length;
}

function AccountHeader() {
  return (
    <header className="swan-account-header">
      <Link className="swan-account-brand" to="/">
        <BrandMark size={38} />
        <span>
          <strong>{BRAND.name}</strong>
          <small>{BRAND.tagline}</small>
        </span>
      </Link>
      <Link className="swan-account-back" to="/docs">
        <ArrowLeft aria-hidden="true" size={16} strokeWidth={1.8} />
        返回文档
      </Link>
    </header>
  );
}

function AccountSectionNav({
  activeId,
  onSelect,
}: {
  activeId?: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <nav className="swan-account-nav" aria-label="账号设置">
      {ACCOUNT_SECTIONS.map((section) => (
        <a
          key={section.id}
          href={`#${section.id}`}
          className={activeId === section.id ? 'is-active' : undefined}
          aria-current={activeId === section.id ? 'location' : undefined}
          onClick={() => onSelect?.(section.id)}
        >
          {section.label}
        </a>
      ))}
    </nav>
  );
}

function AccountLoadingShell() {
  const [showStatus, setShowStatus] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setShowStatus(true), 180);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="swan-account-page">
      <AccountHeader />
      <main className="swan-account-main">
        <section className="swan-account-hero">
          <span className="swan-account-avatar is-static" aria-hidden="true">
            <UserRound size={28} strokeWidth={1.6} />
          </span>
          <div className="swan-account-hero-copy">
            <span className="swan-account-eyebrow">私人账号</span>
            <h1>账号设置</h1>
            {showStatus && <p>正在读取你的账号信息</p>}
          </div>
        </section>
        <div className="swan-account-layout">
          <AccountSectionNav />
          <div className="swan-account-content">
            <section className="swan-account-card">
              <div className="swan-account-card-head">
                <span className="swan-account-card-icon is-profile">
                  <UserRound aria-hidden="true" size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <h2>个人资料</h2>
                  <p>显示名称会显示在文档、评论和协作成员列表中。</p>
                </div>
              </div>
              {showStatus && <p className="swan-account-static-status">正在读取账号资料…</p>}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function AccountPage() {
  const { user } = useAuth();
  return (
    <App>
      <AccountPageContent user={user} />
    </App>
  );
}

function AccountPageContent({ user }: { user: AuthUser | null }) {
  const { message, modal } = App.useApp();
  const { status, hydrateUser, markUnauthenticated, refresh } = useAuth();
  const { openPasswordSettings, bindProvider, signOut } =
    useOutletContext<WorkspaceOutletContext>();
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryUnavailable, setSummaryUnavailable] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [resettingAvatar, setResettingAvatar] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('profile');
  const [recoveryRemaining, setRecoveryRemaining] = useState<number | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [recoveryGenerating, setRecoveryGenerating] = useState(false);
  const [summary, setSummary] = useState<AccountSummaryResponse | null>(null);
  const [profileUpdate, setProfileUpdate] = useState(0);
  const bootstrappedUserId = useRef<number | null>(null);
  const userId = user?.id;
  const hasInitialUser = Boolean(user);

  useEffect(() => {
    let cancelled = false;
    // 直接访问 /account 时没有独立 loader，首次由账号摘要补全会话用户；
    // userId 随之变化而重跑时复用这次摘要，不再重复请求。
    if (userId && bootstrappedUserId.current === userId) {
      bootstrappedUserId.current = null;
      return;
    }
    setSummary(null);
    setSummaryUnavailable(false);
    setSummaryLoading(true);
    void api
      .getAccountSummary()
      .then((next) => {
        if (cancelled) return;
        if (!userId) {
          bootstrappedUserId.current = next.user.id;
          setSummary(next);
          setSummaryLoading(false);
          hydrateUser(next.user);
          return;
        }
        if (next.user.id !== userId) {
          setSummaryLoading(false);
          return;
        }
        setSummary(next);
        // 已有会话用户时只补全使用量，不让迟到的摘要覆盖刚更新的显示名称或头像。
        setSummaryLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          markUnauthenticated();
          return;
        }
        setSummaryUnavailable(true);
        setSummaryLoading(false);
        void refresh();
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateUser, userId, markUnauthenticated, refresh]);

  useEffect(() => {
    if (!userId || profileUpdate === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const version = profileUpdate;
    const syncUsage = async (attempt: number) => {
      if (cancelled || version !== profileUpdate || attempt > 3) return;
      timer = setTimeout(
        async () => {
          try {
            const next = await api.getAccountSummary();
            if (cancelled || version !== profileUpdate) return;
            setSummary(next);
            setSummaryUnavailable(false);
          } catch {
            void syncUsage(attempt + 1);
          }
        },
        200 * (attempt + 1),
      );
    };
    void syncUsage(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [profileUpdate, userId]);

  useEffect(() => {
    if (status !== 'authenticated' || !userId) return;
    const frame = window.requestAnimationFrame(() => restoreLocationHash());
    return () => window.cancelAnimationFrame(frame);
  }, [status, userId]);

  useEffect(() => {
    if (userId === undefined) return;
    const controller = new AbortController();
    api
      .getRecoveryCodeStatus({ signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setRecoveryRemaining(result.remaining);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRecoveryRemaining(null);
      });
    return () => controller.abort();
  }, [userId]);

  useEffect(() => {
    if (!hasInitialUser) return;
    const sections = ACCOUNT_SECTIONS.map((section) => document.getElementById(section.id)).filter(
      (section): section is HTMLElement => section !== null,
    );
    if (sections.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
        if (visible[0]) setActiveSection(visible[0].target.id);
      },
      { rootMargin: '-96px 0px -55% 0px', threshold: 0 },
    );
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  }, [hasInitialUser]);

  if (status === 'loading' || !user) return <AccountLoadingShell />;

  const methods = loginMethodCount(user);
  const usage = summary?.usage ?? null;
  const documentUsed = usage ? usage.documents.active + usage.documents.trash : 0;
  const documentPercent = usage
    ? Math.min(100, Math.round((documentUsed / usage.documents.limit) * 100))
    : 0;
  const attachmentPercent = usage
    ? Math.min(100, Math.round((usage.attachments.bytes / usage.attachments.limitBytes) * 100))
    : 0;

  const submitProfile = async (values: ProfileValues) => {
    setSavingProfile(true);
    try {
      const response = await api.updateAccountProfile({ displayName: values.displayName });
      hydrateUser(response.user);
      invalidateDocsRouteCache();
      setProfileUpdate((value) => value + 1);
      message.success('显示名称已更新');
    } catch (error) {
      message.error(errorMessage(error, '显示名称保存失败'));
    } finally {
      setSavingProfile(false);
    }
  };

  const generateRecoveryCodes = () => {
    if (recoveryGenerating) return;
    const run = async () => {
      setRecoveryGenerating(true);
      try {
        const result = await api.generateRecoveryCodes();
        setRecoveryCodes(result.codes);
        setRecoveryRemaining(result.remaining);
        message.success('新的恢复码已生成');
      } catch (error) {
        message.error(errorMessage(error, '恢复码生成失败'));
      } finally {
        setRecoveryGenerating(false);
      }
    };
    if (recoveryRemaining && recoveryRemaining > 0) {
      modal.confirm({
        title: '重新生成恢复码？',
        content: '旧的恢复码会立即失效，请确认你已经保存了新的恢复码。',
        okText: '重新生成',
        cancelText: '取消',
        onOk: run,
      });
      return;
    }
    void run();
  };

  const copyRecoveryCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      message.success('恢复码已复制');
    } catch {
      message.error('复制失败，请手动选择并保存');
    }
  };

  const selectAvatar = (file: File | undefined) => {
    if (!file) return;
    if (!AVATAR_INPUT_TYPES.has(file.type)) {
      message.error('请选择 JPG、PNG 或 WebP 图片');
      return;
    }
    if (file.size > AVATAR_INPUT_BYTES_LIMIT) {
      message.error('图片不能超过 8 MB');
      return;
    }
    setAvatarFile(file);
  };

  const resetAvatar = async () => {
    if (resettingAvatar) return;
    setResettingAvatar(true);
    try {
      const response = await api.resetAccountAvatar();
      hydrateUser(response.user);
      invalidateDocsRouteCache();
      setProfileUpdate((value) => value + 1);
      message.success('已恢复默认头像');
    } catch (error) {
      message.error(errorMessage(error, '恢复默认头像失败'));
    } finally {
      setResettingAvatar(false);
    }
  };

  return (
    <div className="swan-account-page">
      <AccountHeader />

      <main className="swan-account-main">
        <section className="swan-account-hero">
          <input
            className="swan-account-avatar-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="选择头像图片"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              selectAvatar(file);
            }}
          />
          <button
            type="button"
            className="swan-account-avatar-button"
            aria-label="更换头像"
            title="更换头像"
            onClick={() =>
              document.querySelector<HTMLInputElement>('.swan-account-avatar-input')?.click()
            }
          >
            <UserAvatar user={user} size={76} className="swan-account-avatar" />
            <span className="swan-account-avatar-edit" aria-hidden="true">
              <Camera size={15} strokeWidth={2} />
            </span>
          </button>
          <div className="swan-account-hero-copy">
            <span className="swan-account-eyebrow">私人账号</span>
            <h1>{user.name}</h1>
            <p>
              {accountLabel(user)}
              <span aria-hidden="true">·</span>
              {methods} 种登录方式
            </p>
            {user.avatarSource === 'custom' && (
              <button
                type="button"
                className="swan-account-avatar-reset"
                disabled={resettingAvatar}
                onClick={() => void resetAvatar()}
              >
                <RotateCcw aria-hidden="true" size={13} strokeWidth={1.8} />
                {resettingAvatar ? '正在恢复…' : '恢复默认头像'}
              </button>
            )}
          </div>
          <Button
            className="swan-account-signout"
            icon={<LogOut className="swan-icon-tone-rose" size={15} strokeWidth={1.8} />}
            onClick={() => void signOut()}
          >
            退出登录
          </Button>
        </section>

        <div className="swan-account-layout">
          <AccountSectionNav activeId={activeSection} onSelect={setActiveSection} />

          <div className="swan-account-content">
            <section id="profile" className="swan-account-card">
              <div className="swan-account-card-head">
                <span className="swan-account-card-icon is-profile">
                  <UserRound aria-hidden="true" size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <h2>个人资料</h2>
                  <p>显示名称会显示在文档、评论和协作成员列表中。</p>
                </div>
              </div>

              <Form<ProfileValues>
                key={user.id}
                layout="vertical"
                requiredMark={false}
                initialValues={{ displayName: user.name }}
                onFinish={(values) => void submitProfile(values)}
              >
                <Form.Item
                  name="displayName"
                  label="显示名称"
                  rules={[
                    { required: true, whitespace: true, message: '请输入显示名称' },
                    {
                      max: DISPLAY_NAME_MAX_LENGTH,
                      message: `显示名称不能超过 ${DISPLAY_NAME_MAX_LENGTH} 个字符`,
                    },
                  ]}
                >
                  <Input
                    maxLength={DISPLAY_NAME_MAX_LENGTH}
                    showCount
                    prefix={<AtSign size={15} strokeWidth={1.8} />}
                  />
                </Form.Item>
                <div className="swan-account-profile-actions">
                  <span>账号名和邮箱用于登录，当前版本暂不支持修改。</span>
                  <Button
                    type="primary"
                    htmlType="submit"
                    loading={savingProfile}
                    icon={<Save aria-hidden="true" size={15} strokeWidth={1.8} />}
                  >
                    保存资料
                  </Button>
                </div>
              </Form>

              <dl className="swan-account-fields">
                <div>
                  <dt>账号名</dt>
                  <dd>{user.username ? `@${user.username}` : '未设置'}</dd>
                </div>
                <div>
                  <dt>已验证邮箱</dt>
                  <dd>{user.email ?? '尚未绑定'}</dd>
                </div>
              </dl>
            </section>

            <section id="security" className="swan-account-card">
              <div className="swan-account-card-head">
                <span className="swan-account-card-icon is-security">
                  <ShieldCheck aria-hidden="true" size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <h2>登录与安全</h2>
                  <p>三种登录方式都会进入同一个雨燕账号，文档不会分散。</p>
                </div>
              </div>

              <div className="swan-account-method-list">
                <div className="swan-account-method">
                  <span className="swan-account-method-icon is-password">
                    <KeyRound aria-hidden="true" size={17} strokeWidth={1.8} />
                  </span>
                  <div>
                    <strong>账号密码</strong>
                    <small>{user.hasPassword ? '已设置登录密码' : '尚未设置登录密码'}</small>
                  </div>
                  <Button size="small" onClick={openPasswordSettings}>
                    {user.hasPassword ? '修改密码' : '设置密码'}
                  </Button>
                </div>

                <div className="swan-account-method">
                  <span className="swan-account-method-icon is-google">
                    <GoogleIcon size={18} />
                  </span>
                  <div>
                    <strong>Google</strong>
                    <small>
                      {user.linkedProviders.includes('google')
                        ? '已验证并绑定'
                        : '可用于登录和找回账号'}
                    </small>
                  </div>
                  {user.linkedProviders.includes('google') ? (
                    <span className="swan-account-linked">
                      <CheckCircle2 aria-hidden="true" size={14} strokeWidth={1.9} />
                      已绑定
                    </span>
                  ) : (
                    <Button size="small" onClick={() => bindProvider('google')}>
                      绑定
                    </Button>
                  )}
                </div>

                <div className="swan-account-method">
                  <span className="swan-account-method-icon is-github">
                    <GithubIcon size={18} />
                  </span>
                  <div>
                    <strong>GitHub</strong>
                    <small>
                      {user.linkedProviders.includes('github')
                        ? '已验证并绑定'
                        : '可用于登录和找回账号'}
                    </small>
                  </div>
                  {user.linkedProviders.includes('github') ? (
                    <span className="swan-account-linked">
                      <CheckCircle2 aria-hidden="true" size={14} strokeWidth={1.9} />
                      已绑定
                    </span>
                  ) : (
                    <Button size="small" onClick={() => bindProvider('github')}>
                      绑定
                    </Button>
                  )}
                </div>
              </div>
            </section>

            <section id="notifications" className="swan-account-card">
              <div className="swan-account-card-head">
                <span className="swan-account-card-icon is-notifications">
                  <BellRing aria-hidden="true" size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <h2>通知设置</h2>
                  <p>选择哪些协作动态需要提醒，邀请始终会送达。</p>
                </div>
              </div>
              <NotificationSettingsPanel />
            </section>

            <section id="usage" className="swan-account-card">
              <div className="swan-account-card-head">
                <span className="swan-account-card-icon is-usage">
                  <Database aria-hidden="true" size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <h2>存储与使用情况</h2>
                  <p>回收站中的文档仍计入文档数量上限，永久删除后才会释放。</p>
                </div>
              </div>

              {summaryUnavailable && (
                <Alert
                  type="warning"
                  showIcon
                  title="使用情况暂时无法更新，账号资料仍可保存"
                  className="swan-account-alert"
                />
              )}

              <div className="swan-account-usage-grid" aria-busy={summaryLoading}>
                <div className="swan-account-usage-card">
                  <span>
                    <Database className="swan-icon-tone-blue" size={17} strokeWidth={1.8} />
                    文档
                  </span>
                  <strong>
                    {usage ? documentUsed : '—'}
                    <small> / {usage?.documents.limit ?? '—'}</small>
                  </strong>
                  <Progress
                    percent={documentPercent}
                    showInfo={false}
                    strokeColor="#4f7fe8"
                    trailColor="#edf1f7"
                  />
                  <p>
                    {usage
                      ? `${usage.documents.active} 篇使用中，${usage.documents.trash} 篇在回收站`
                      : summaryLoading
                        ? '正在读取使用情况'
                        : '暂时无法读取'}
                  </p>
                </div>

                <div className="swan-account-usage-card">
                  <span>
                    <HardDrive className="swan-icon-tone-teal" size={17} strokeWidth={1.8} />
                    附件
                  </span>
                  <strong>
                    {usage ? formatBytes(usage.attachments.bytes) : '—'}
                    <small> / {usage ? formatBytes(usage.attachments.limitBytes) : '—'}</small>
                  </strong>
                  <Progress
                    percent={attachmentPercent}
                    showInfo={false}
                    strokeColor="#2f9b94"
                    trailColor="#edf1f7"
                  />
                  <p>
                    {usage
                      ? `${usage.attachments.count} 个文件，单个文件最大 10 MB`
                      : summaryLoading
                        ? '正在读取使用情况'
                        : '暂时无法读取'}
                  </p>
                </div>
              </div>
            </section>

            <section id="recovery" className="swan-account-card is-recovery">
              <div className="swan-account-card-head">
                <span className="swan-account-card-icon is-recovery">
                  <LockKeyhole aria-hidden="true" size={18} strokeWidth={1.8} />
                </span>
                <div>
                  <h2>账号恢复</h2>
                  <p>支持一次性恢复码重置密码，也可以绑定 Google 或 GitHub 作为备用登录方式。</p>
                </div>
              </div>
              <div className="swan-account-recovery">
                <p>
                  <Mail aria-hidden="true" size={16} strokeWidth={1.8} />
                  账号名和密码目前不支持通过邮件验证码或邮件重置。
                </p>
                <p>
                  <Cloud aria-hidden="true" size={16} strokeWidth={1.8} />
                  绑定 Google 或 GitHub 后，可以用对应账号重新登录。
                </p>
                <p>
                  <ShieldCheck aria-hidden="true" size={16} strokeWidth={1.8} />
                  如果忘记密码且没有绑定 Google 或 GitHub，可以使用一次性恢复码重置密码。
                </p>
                <div className="swan-recovery-panel">
                  <div className="swan-recovery-panel-head">
                    <div>
                      <strong>一次性恢复码</strong>
                      <span>
                        {recoveryRemaining === null
                          ? '正在读取恢复码状态'
                          : recoveryRemaining > 0
                            ? `当前可用 ${recoveryRemaining} 个，每个只能使用一次`
                            : '尚未生成恢复码'}
                      </span>
                    </div>
                    <Button
                      size="small"
                      loading={recoveryGenerating}
                      onClick={generateRecoveryCodes}
                    >
                      {recoveryRemaining && recoveryRemaining > 0 ? '重新生成' : '生成恢复码'}
                    </Button>
                  </div>
                  {recoveryCodes.length > 0 && (
                    <div className="swan-recovery-codes">
                      <p>请立即保存以下恢复码，关闭或刷新后不会再次显示：</p>
                      <div className="swan-recovery-code-list">
                        {recoveryCodes.map((code) => (
                          <code key={code}>{code}</code>
                        ))}
                      </div>
                      <div className="swan-recovery-code-actions">
                        <Button
                          size="small"
                          type="primary"
                          onClick={() => void copyRecoveryCodes()}
                        >
                          复制全部
                        </Button>
                        <Button size="small" onClick={() => setRecoveryCodes([])}>
                          我已保存
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
      {avatarFile && (
        <Suspense fallback={null}>
          <AvatarSettingsModal
            file={avatarFile}
            user={user}
            onClose={() => setAvatarFile(null)}
            onUpdated={(nextUser) => {
              hydrateUser(nextUser);
              invalidateDocsRouteCache();
              setProfileUpdate((value) => value + 1);
              if (nextUser.id !== userId) return;
              setAvatarFile(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
