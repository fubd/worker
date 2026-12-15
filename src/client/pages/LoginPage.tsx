import { useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { ArrowLeft, ArrowRight, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';

import { BRAND } from '@/shared/brand';
import { useAuth } from '../auth/AuthProvider';
import { BrandMark } from '../components/BrandMark';
import { GithubIcon, GoogleIcon } from '../components/BrandIcons';
import { errorMessage } from '../errors';

interface LoginValues {
  identifier: string;
  password: string;
}

interface RegisterValues {
  username: string;
  password: string;
  confirmation: string;
}

interface RecoverValues {
  username: string;
  recoveryCode: string;
  password: string;
  confirmation: string;
}

type AuthMode = 'login' | 'register' | 'recover';

const enableSpeedInsights = import.meta.env.PROD;

function authErrorMessage(value: string | null): string | null {
  if (value === 'denied') return '未能确认这个账号的已验证邮箱，请换一种登录方式。';
  if (value === 'cancelled') return '登录已取消，你可以重新尝试。';
  if (value === 'unavailable') return '这种登录方式暂时不可用，请稍后重试。';
  if (value === 'identity_in_use') return '这个登录方式已经绑定了其他雨燕账号。';
  if (value === 'bind_required') return '请先登录，再绑定新的登录方式。';
  return null;
}

function LoginIllustration() {
  return (
    <div className="swan-login-art" aria-hidden="true">
      <div className="swan-login-sheet">
        <span>TODAY / PRIVATE</span>
        <strong>继续上次的那句话</strong>
        <i />
        <i />
        <i />
      </div>
      <svg viewBox="0 0 440 230" fill="none">
        <path
          d="M8 203C80 168 111 91 186 112C250 130 263 198 326 157C374 126 399 72 431 49"
          stroke="#8CB6EF"
          strokeWidth="1.5"
          strokeDasharray="5 9"
          strokeLinecap="round"
        />
        <path
          transform="translate(330 101) scale(.62)"
          d="M0 24C15 8 30 6 42 15C50 11 61 11 71 16C61 20 54 26 51 34C43 30 37 31 32 37L24 50L22 36C14 30 7 27 0 24Z"
          fill="#2F6FE8"
        />
      </svg>
    </div>
  );
}

export default function LoginPage() {
  const { status, user, signIn, register, signInWithPassword, recoverWithCode } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState<AuthMode>(() =>
    searchParams.get('mode') === 'register' ? 'register' : 'login',
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [identifierDraft, setIdentifierDraft] = useState('');
  const authNotice = authErrorMessage(searchParams.get('auth'));
  const registrationUsername = identifierDraft.includes('@') ? '' : identifierDraft;

  if (status === 'authenticated' && user) return <Navigate to="/docs" replace />;

  const changeMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setFormError(null);
  };

  const submitLogin = async (values: LoginValues) => {
    setSubmitting(true);
    setFormError(null);
    try {
      await signInWithPassword(values.identifier, values.password);
      navigate('/docs', { replace: true });
    } catch (error) {
      setFormError(errorMessage(error, '登录失败，请稍后重试'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitRegister = async (values: RegisterValues) => {
    setSubmitting(true);
    setFormError(null);
    try {
      await register({
        username: values.username,
        password: values.password,
      });
      navigate('/docs', { replace: true });
    } catch (error) {
      setFormError(errorMessage(error, '注册失败，请稍后重试'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitRecover = async (values: RecoverValues) => {
    setSubmitting(true);
    setFormError(null);
    try {
      await recoverWithCode({
        username: values.username,
        recoveryCode: values.recoveryCode,
        password: values.password,
      });
      navigate('/docs', { replace: true });
    } catch (error) {
      setFormError(errorMessage(error, '重置密码失败，请检查恢复码后重试'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="swan-login">
      <header className="swan-public-header">
        <a className="swan-public-brand" href="/" aria-label="返回雨燕首页">
          <BrandMark size={36} />
          <span>
            <strong>{BRAND.name}</strong>
            <small>{BRAND.tagline}</small>
          </span>
        </a>
        <a className="swan-login-back" href="/">
          <ArrowLeft aria-hidden="true" size={16} strokeWidth={1.8} />
          返回首页
        </a>
      </header>

      <main className="swan-login-main">
        <section className="swan-login-story">
          <span className="swan-public-eyebrow">私人入口</span>
          <h1>回到你的文字</h1>
          <p>登录后继续上次停下的地方。Google、GitHub 和账号密码可以关联到同一个雨燕账号。</p>
          <LoginIllustration />
        </section>

        <section className="swan-login-panel">
          <div className="swan-login-card">
            <span className="swan-public-eyebrow">
              {mode === 'login' ? '登录雨燕' : mode === 'register' ? '创建雨燕账号' : '账号恢复'}
            </span>
            <h2>
              {mode === 'login' ? '继续写作' : mode === 'register' ? '从名字开始' : '重置登录密码'}
            </h2>
            <p className="swan-login-intro">
              {mode === 'login'
                ? '使用账号名或已验证邮箱登录，回到你的文字。'
                : mode === 'register'
                  ? '先设置账号名和密码开始写作，之后可以绑定 Google 或 GitHub。'
                  : '使用账号设置中生成的一次性恢复码重置密码。'}
            </p>
            {authNotice && <Alert type="warning" showIcon title={authNotice} />}
            {formError && <Alert type="error" showIcon title={formError} />}
            {mode === 'login' ? (
              <Form<LoginValues>
                key="login"
                className="swan-login-form"
                initialValues={{ identifier: identifierDraft }}
                layout="vertical"
                requiredMark={false}
                onValuesChange={(changed) => {
                  if (typeof changed.identifier === 'string') {
                    setIdentifierDraft(changed.identifier);
                  }
                }}
                onFinish={(values) => void submitLogin(values)}
              >
                <Form.Item
                  name="identifier"
                  label="账号名或邮箱"
                  rules={[{ required: true, message: '请输入账号名或邮箱' }]}
                >
                  <Input
                    size="large"
                    prefix={<UserRound aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="username"
                    placeholder="账号名或 you@example.com"
                  />
                </Form.Item>
                <Form.Item
                  name="password"
                  label="密码"
                  rules={[{ required: true, message: '请输入密码' }]}
                >
                  <Input.Password
                    size="large"
                    prefix={<LockKeyhole aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="current-password"
                    placeholder="输入登录密码"
                  />
                </Form.Item>
                <Button type="primary" size="large" htmlType="submit" loading={submitting} block>
                  进入雨燕
                  <ArrowRight aria-hidden="true" size={16} strokeWidth={1.8} />
                </Button>
                <p className="swan-login-switch">
                  还没有账号？
                  <button type="button" onClick={() => changeMode('register')}>
                    创建账号
                  </button>
                </p>
                <p className="swan-login-switch">
                  忘记密码？
                  <button type="button" onClick={() => changeMode('recover')}>
                    使用恢复码重置
                  </button>
                </p>
              </Form>
            ) : mode === 'register' ? (
              <Form<RegisterValues>
                key="register"
                className="swan-login-form"
                initialValues={{ username: registrationUsername }}
                layout="vertical"
                requiredMark={false}
                onValuesChange={(changed) => {
                  if (typeof changed.username === 'string') {
                    setIdentifierDraft(changed.username);
                  }
                }}
                onFinish={(values) => void submitRegister(values)}
              >
                <Form.Item
                  name="username"
                  label="账号名"
                  normalize={(value: string) => value.trim().toLowerCase()}
                  rules={[
                    { required: true, message: '请输入账号名' },
                    {
                      pattern: /^[\p{L}\p{N}](?:[\p{L}\p{N}_-]{1,30})[\p{L}\p{N}]$/u,
                      message: '需要 3–32 个字符，以文字或数字开头和结尾',
                    },
                  ]}
                >
                  <Input
                    size="large"
                    prefix={<UserRound aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="username"
                    placeholder="例如 yuyan_writer"
                  />
                </Form.Item>
                <Form.Item
                  name="password"
                  label="密码"
                  rules={[
                    { required: true, message: '请输入密码' },
                    { min: 10, message: '密码至少需要 10 个字符' },
                    { max: 128, message: '密码不能超过 128 个字符' },
                  ]}
                >
                  <Input.Password
                    size="large"
                    prefix={<LockKeyhole aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="new-password"
                    placeholder="至少 10 个字符"
                  />
                </Form.Item>
                <Form.Item
                  name="confirmation"
                  label="确认密码"
                  dependencies={['password']}
                  rules={[
                    { required: true, message: '请再次输入密码' },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        return !value || getFieldValue('password') === value
                          ? Promise.resolve()
                          : Promise.reject(new Error('两次输入的密码不一致'));
                      },
                    }),
                  ]}
                >
                  <Input.Password
                    size="large"
                    prefix={<LockKeyhole aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="new-password"
                    placeholder="再次输入密码"
                  />
                </Form.Item>
                <Button type="primary" size="large" htmlType="submit" loading={submitting} block>
                  创建并进入
                  <ArrowRight aria-hidden="true" size={16} strokeWidth={1.8} />
                </Button>
                <p className="swan-login-switch">
                  已经有账号？
                  <button type="button" onClick={() => changeMode('login')}>
                    返回登录
                  </button>
                </p>
              </Form>
            ) : (
              <Form<RecoverValues>
                key="recover"
                className="swan-login-form"
                layout="vertical"
                requiredMark={false}
                initialValues={{ username: registrationUsername }}
                onFinish={(values) => void submitRecover(values)}
              >
                <Form.Item
                  name="username"
                  label="账号名"
                  normalize={(value: string) => value.trim().toLowerCase()}
                  rules={[
                    { required: true, message: '请输入账号名' },
                    {
                      pattern: /^[\p{L}\p{N}](?:[\p{L}\p{N}_-]{1,30})[\p{L}\p{N}]$/u,
                      message: '需要 3–32 个字符，以文字或数字开头和结尾',
                    },
                  ]}
                >
                  <Input
                    size="large"
                    prefix={<UserRound aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="username"
                    placeholder="例如 yuyan_writer"
                  />
                </Form.Item>
                <Form.Item
                  name="recoveryCode"
                  label="恢复码"
                  rules={[{ required: true, message: '请输入恢复码' }]}
                >
                  <Input
                    size="large"
                    prefix={<ShieldCheck aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="one-time-code"
                    placeholder="例如 ABCDE-FGHIJ"
                  />
                </Form.Item>
                <Form.Item
                  name="password"
                  label="新密码"
                  rules={[
                    { required: true, message: '请输入新密码' },
                    { min: 10, message: '密码至少需要 10 个字符' },
                    { max: 128, message: '密码不能超过 128 个字符' },
                  ]}
                >
                  <Input.Password
                    size="large"
                    prefix={<LockKeyhole aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="new-password"
                    placeholder="至少 10 个字符"
                  />
                </Form.Item>
                <Form.Item
                  name="confirmation"
                  label="确认新密码"
                  dependencies={['password']}
                  rules={[
                    { required: true, message: '请再次输入新密码' },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        return !value || getFieldValue('password') === value
                          ? Promise.resolve()
                          : Promise.reject(new Error('两次输入的密码不一致'));
                      },
                    }),
                  ]}
                >
                  <Input.Password
                    size="large"
                    prefix={<LockKeyhole aria-hidden="true" size={16} strokeWidth={1.8} />}
                    autoComplete="new-password"
                    placeholder="再次输入新密码"
                  />
                </Form.Item>
                <Button type="primary" size="large" htmlType="submit" loading={submitting} block>
                  重置密码并进入
                  <ArrowRight aria-hidden="true" size={16} strokeWidth={1.8} />
                </Button>
                <p className="swan-login-switch">
                  想起密码了？
                  <button type="button" onClick={() => changeMode('login')}>
                    返回登录
                  </button>
                </p>
              </Form>
            )}
            <div className="swan-login-divider">
              <span>或使用已验证邮箱</span>
            </div>
            <div className="swan-login-social">
              <Button size="large" icon={<GoogleIcon />} onClick={() => signIn('google')}>
                Google
              </Button>
              <Button size="large" icon={<GithubIcon />} onClick={() => signIn('github')}>
                GitHub
              </Button>
            </div>
            <p className="swan-login-hint">
              <ShieldCheck aria-hidden="true" size={14} strokeWidth={1.8} />
              账号名和密码目前不支持邮件找回。请在账号设置中生成一次性恢复码，或绑定 Google / GitHub
              作为备用登录方式。
            </p>
          </div>
        </section>
      </main>
      {enableSpeedInsights && <SpeedInsights route="/login" />}
    </div>
  );
}
