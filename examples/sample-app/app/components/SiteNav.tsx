/**
 * Điều hướng chính kèm submenu thuần CSS (hover + focus-within).
 * Không dùng JS nên vẫn hoạt động trên route hydration: false (0B framework JS),
 * đồng thời bàn phím vẫn mở được submenu bằng focus.
 */
const SUBMENU_CSS = [
  '.velora-nav-list{display:flex;gap:1rem;list-style:none;margin:0;padding:0}',
  '.velora-nav a{text-decoration:none}',
  '.velora-nav a:hover,.velora-nav a:focus{text-decoration:underline}',
  '.velora-has-submenu{position:relative}',
  '.velora-submenu{display:none;position:absolute;top:100%;left:0;min-width:15rem;list-style:none;margin:0;padding:.5rem;background:#fff;border:1px solid #ddd;box-shadow:0 8px 24px rgba(0,0,0,.12);z-index:10}',
  '.velora-has-submenu:hover .velora-submenu,.velora-has-submenu:focus-within .velora-submenu{display:block}',
  '.velora-submenu a{display:block;padding:.375rem .5rem;white-space:nowrap}',
].join('\n');

interface SubmenuItem {
  readonly href: string;
  readonly label: string;
}

const PAGE_SUBMENU: readonly SubmenuItem[] = [
  { href: '/', label: 'Task Board (zero-JS)' },
  { href: '/interactive', label: 'Bộ đếm (hydration)' },
];

const API_SUBMENU: readonly SubmenuItem[] = [
  { href: '/api/health', label: 'GET /api/health' },
  { href: '/api/tasks', label: 'GET /api/tasks (cần đăng nhập)' },
  { href: '/api/admin', label: 'GET /api/admin (admin)' },
];

function SubmenuGroup({ href, label, items }: { href: string; label: string; items: readonly SubmenuItem[] }) {
  return (
    <li className="velora-has-submenu">
      <a href={href} aria-haspopup="true">
        {label} ▾
      </a>
      <ul className="velora-submenu">
        {items.map((item) => (
          <li key={item.href}>
            <a href={item.href}>{item.label}</a>
          </li>
        ))}
      </ul>
    </li>
  );
}

export function SiteNav() {
  return (
    <nav className="velora-nav" aria-label="Điều hướng chính">
      <style>{SUBMENU_CSS}</style>
      <ul className="velora-nav-list">
        <li>
          <a href="/">Trang chủ</a>
        </li>
        <SubmenuGroup href="/interactive" label="Trang mẫu" items={PAGE_SUBMENU} />
        <SubmenuGroup href="/api/health" label="API" items={API_SUBMENU} />
      </ul>
    </nav>
  );
}
