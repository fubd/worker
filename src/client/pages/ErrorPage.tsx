import { Button, Result } from 'antd';
import { House, RefreshCw } from 'lucide-react';
import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router';

/**
 * 路由级错误边界：页面渲染/加载抛错时兜底，避免白屏。
 */
export default function ErrorPage() {
  const error = useRouteError();
  const navigate = useNavigate();

  const isResponse = isRouteErrorResponse(error);
  const status = isResponse ? error.status : 500;
  const title = status === 404 ? '页面不存在' : status >= 500 ? '页面暂时无法打开' : '请求没有完成';
  const subTitle =
    status === 404
      ? '这个页面不存在，或者已经被移动到别处了。'
      : '刷新页面可以重试。如果问题持续，请稍后再来。';

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 560 }}>
        <Result
          status={status === 404 ? '404' : 'error'}
          title={title}
          subTitle={subTitle}
          extra={[
            <Button
              key="reload"
              type="primary"
              icon={<RefreshCw aria-hidden="true" size={15} strokeWidth={1.8} />}
              onClick={() => window.location.reload()}
            >
              刷新
            </Button>,
            <Button
              key="home"
              icon={<House aria-hidden="true" size={15} strokeWidth={1.8} />}
              onClick={() => navigate('/')}
            >
              返回首页
            </Button>,
          ]}
        />
      </div>
    </div>
  );
}
